//! The native half of the overlay.
//!
//! Nib is a single transparent window stretched over every monitor. Windows
//! only knows "this window takes the mouse" or "this window ignores the mouse",
//! so a small watcher thread flips that switch: while you are drawing, the
//! window takes everything; while you are using your apps, it takes the mouse
//! only when the cursor is over a piece of Nib's own interface.
//!
//! All style changes go through this module. Tauri's own window setters rebuild
//! the style bits from scratch and would drop the ones set here.

use std::sync::atomic::{AtomicBool, AtomicIsize, Ordering::SeqCst};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};
use windows::core::{w, BOOL};
use windows::Win32::Foundation::{HANDLE, HWND, LPARAM, POINT, RECT};
use windows::Win32::Graphics::Gdi::{
    EnumDisplayMonitors, GetMonitorInfoW, HDC, HMONITOR, MONITORINFO,
};
use windows::Win32::UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    GetAsyncKeyState, VK_LBUTTON, VK_MBUTTON, VK_RBUTTON,
};
use windows::Win32::UI::WindowsAndMessaging::{
    GetClassNameW, GetCursorPos, GetForegroundWindow, GetWindowLongPtrW, GetWindowRect,
    GetWindowThreadProcessId, IsIconic, IsWindow, IsWindowVisible, SetForegroundWindow, SetLayeredWindowAttributes, SetPropW,
    SetWindowLongPtrW, SetWindowPos, ShowWindow, GWL_EXSTYLE, HWND_TOPMOST, LWA_ALPHA,
    MONITORINFOF_PRIMARY, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
    SW_SHOWNOACTIVATE, WS_EX_APPWINDOW, WS_EX_LAYERED, WS_EX_TOOLWINDOW, WS_EX_TRANSPARENT,
};

/// A rectangle in physical pixels.
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}

impl Rect {
    fn contains(&self, x: i32, y: i32) -> bool {
        x >= self.x && y >= self.y && x < self.x + self.w && y < self.y + self.h
    }

    fn from_win(r: RECT) -> Self {
        Rect { x: r.left, y: r.top, w: r.right - r.left, h: r.bottom - r.top }
    }

    /// The part of this rectangle that lies inside another one.
    pub fn clamp_to(self, outer: Rect) -> Self {
        let x = self.x.max(outer.x);
        let y = self.y.max(outer.y);
        let right = self.x.saturating_add(self.w).min(outer.x + outer.w);
        let bottom = self.y.saturating_add(self.h).min(outer.y + outer.h);
        Rect { x, y, w: right.saturating_sub(x).max(0), h: bottom.saturating_sub(y).max(0) }
    }

    pub fn offset(self, dx: i32, dy: i32) -> Self {
        Rect { x: self.x.saturating_add(dx), y: self.y.saturating_add(dy), ..self }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Monitor {
    /// Full bounds, relative to the top-left corner of the overlay window.
    pub bounds: Rect,
    /// Bounds without the taskbar, relative to the overlay window.
    pub work: Rect,
    pub scale: f64,
    pub primary: bool,
}

/// Where the overlay sits on the virtual desktop and which monitors it covers.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct Layout {
    pub desktop: Rect,
    pub monitors: Vec<Monitor>,
}

#[derive(Default)]
pub struct Overlay {
    hwnd: AtomicIsize,
    /// The page wants every click (drawing, or a menu is open).
    capture: AtomicBool,
    /// Stream the cursor position to the page (for the cursor halo).
    follow_cursor: AtomicBool,
    /// The last app window that had focus, so it can be given back.
    previous: AtomicIsize,
    /// Interface rectangles that stay clickable, relative to the window.
    hot: Mutex<Vec<Rect>>,
    layout: Mutex<Layout>,
}

impl Overlay {
    fn window(&self) -> HWND {
        HWND(self.hwnd.load(SeqCst) as *mut _)
    }

    pub fn is_attached(&self) -> bool {
        self.hwnd.load(SeqCst) != 0
    }

    /// Whether the window accepts the mouse right now. Windows is asked every
    /// time, because it is the only one that knows for certain.
    fn is_interactive(&self) -> bool {
        let style = unsafe { GetWindowLongPtrW(self.window(), GWL_EXSTYLE) };
        style & WS_EX_TRANSPARENT.0 as isize == 0
    }

    pub fn layout(&self) -> Layout {
        self.layout.lock().unwrap().clone()
    }

    pub fn set_hot_areas(&self, areas: Vec<Rect>) {
        *self.hot.lock().unwrap() = areas;
    }

    pub fn set_follow_cursor(&self, on: bool) {
        self.follow_cursor.store(on, SeqCst);
    }

    /// Take over the window created by Tauri, reveal it, and start watching the
    /// mouse.
    pub fn attach(&self, app: AppHandle, hwnd: HWND) {
        self.hwnd.store(hwnd.0 as isize, SeqCst);
        unsafe {
            // Windows treats a monitor-sized window as a full-screen app, which
            // hides the taskbar and mutes notifications. This opts out.
            let _ = SetPropW(hwnd, w!("NonRudeHWND"), Some(HANDLE(1 as *mut _)));
        }
        self.apply_style(false);
        self.apply_layout(&app);
        unsafe {
            // Tauri's own `show` would take the keyboard away from the app in use.
            let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
        }
        std::thread::spawn(move || watch(app));
    }

    fn apply_style(&self, interactive: bool) {
        let hwnd = self.window();
        unsafe {
            let old = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            let mut style = old;
            // Tool windows stay out of Alt+Tab. They are also skipped by
            // Chromium's occlusion check; without this, Chrome, Edge and every
            // Electron app think they are covered and stop repainting.
            style |= (WS_EX_TOOLWINDOW.0 | WS_EX_LAYERED.0) as isize;
            style &= !(WS_EX_APPWINDOW.0 as isize);
            if interactive {
                style &= !(WS_EX_TRANSPARENT.0 as isize);
            } else {
                style |= WS_EX_TRANSPARENT.0 as isize;
            }
            if style != old {
                SetWindowLongPtrW(hwnd, GWL_EXSTYLE, style);
                let _ = SetLayeredWindowAttributes(
                    hwnd,
                    windows::Win32::Foundation::COLORREF(0),
                    255,
                    LWA_ALPHA,
                );
            }
        }
    }

    /// Stretch the window over the whole virtual desktop. Returns true when the
    /// monitors changed since the last call.
    fn apply_layout(&self, app: &AppHandle) -> bool {
        let next = read_layout();
        if next.monitors.is_empty() {
            return false; // e.g. mid-way through a display switch
        }
        let hwnd = self.window();
        let d = next.desktop;
        unsafe {
            let mut now = RECT::default();
            let _ = GetWindowRect(hwnd, &mut now);
            // Crossing monitors with different scaling makes Windows (and the
            // window library) rescale the window, so check the real rectangle
            // rather than trusting that an earlier call stuck.
            if Rect::from_win(now) != d {
                let _ = SetWindowPos(
                    hwnd,
                    Some(HWND_TOPMOST),
                    d.x,
                    d.y,
                    d.w,
                    d.h,
                    SWP_NOACTIVATE | SWP_FRAMECHANGED,
                );
            }
        }
        let mut current = self.layout.lock().unwrap();
        if *current != next {
            *current = next.clone();
            drop(current);
            let _ = app.emit("layout", next);
            return true;
        }
        false
    }

    pub fn raise(&self) {
        unsafe {
            let _ = SetWindowPos(
                self.window(),
                Some(HWND_TOPMOST),
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
            );
        }
    }

    /// Switch between "take every click" and "only the interface is clickable".
    pub fn set_capture(&self, on: bool, focus: bool) {
        self.capture.store(on, SeqCst);
        if on {
            self.apply_style(true);
            self.raise();
            if focus {
                self.remember_foreground();
                unsafe {
                    let _ = SetForegroundWindow(self.window());
                }
            }
        } else {
            let over = self.cursor_over_interface();
            self.apply_style(over);
        }
    }

    /// Note which app is in front. Returns true when it is a different one.
    fn remember_foreground(&self) -> bool {
        let current = unsafe { GetForegroundWindow() };
        if current.is_invalid() || current == self.window() || is_shell_or_own(current) {
            return false;
        }
        self.previous.swap(current.0 as isize, SeqCst) != current.0 as isize
    }

    /// Give the keyboard back to the app the user was in before.
    pub fn release_focus(&self) {
        unsafe {
            if GetForegroundWindow() != self.window() {
                return;
            }
            let previous = HWND(self.previous.load(SeqCst) as *mut _);
            if !previous.is_invalid()
                && IsWindow(Some(previous)).as_bool()
                && IsWindowVisible(previous).as_bool()
                && !IsIconic(previous).as_bool()
            {
                let _ = SetForegroundWindow(previous);
            }
        }
    }

    fn cursor(&self) -> Option<(i32, i32)> {
        let mut p = POINT::default();
        unsafe { GetCursorPos(&mut p) }.ok()?;
        let d = self.layout.lock().unwrap().desktop;
        Some((p.x - d.x, p.y - d.y))
    }

    fn cursor_over_interface(&self) -> bool {
        match self.cursor() {
            Some((x, y)) => self.hot.lock().unwrap().iter().any(|r| r.contains(x, y)),
            None => false,
        }
    }
}

/// The taskbar, the tray flyout and Nib's own helper windows are never a place
/// to return the keyboard to.
fn is_shell_or_own(hwnd: HWND) -> bool {
    let mut pid = 0u32;
    unsafe { GetWindowThreadProcessId(hwnd, Some(&mut pid)) };
    if pid == std::process::id() {
        return true;
    }
    let mut name = [0u16; 64];
    let len = unsafe { GetClassNameW(hwnd, &mut name) }.max(0) as usize;
    matches!(
        String::from_utf16_lossy(&name[..len]).as_str(),
        "Shell_TrayWnd"
            | "Shell_SecondaryTrayWnd"
            | "NotifyIconOverflowWindow"
            | "TopLevelWindowForOverflowXamlIsland"
            | "XamlExplorerHostIslandWindow"
    )
}

fn mouse_button_down() -> bool {
    [VK_LBUTTON, VK_RBUTTON, VK_MBUTTON]
        .iter()
        .any(|k| unsafe { GetAsyncKeyState(k.0 as i32) } as u16 & 0x8000 != 0)
}

fn watch(app: AppHandle) {
    let overlay = app.state::<Overlay>();
    let mut last_check = Instant::now();
    let mut last_move = Instant::now();
    let mut last_cursor = None;
    let mut told = None;

    loop {
        let capture = overlay.capture.load(SeqCst);
        let follow = overlay.follow_cursor.load(SeqCst);

        if capture {
            // Drawing may have begun just as the lines below decided to let the
            // mouse through. Left like that, every click would miss Nib.
            if !overlay.is_interactive() {
                overlay.apply_style(true);
            }
        } else {
            let over = overlay.cursor_over_interface();
            // Never flip in the middle of a drag: a window being dragged under
            // the toolbar must keep receiving its mouse events, and so must we.
            if over != overlay.is_interactive() && !mouse_button_down() {
                overlay.apply_style(over);
                let _ = app.emit("hover", over);
            }
        }

        let cursor = overlay.cursor();
        if cursor != last_cursor {
            last_cursor = cursor;
            last_move = Instant::now();
        }
        if !follow || capture {
            // While Nib takes every click, the page sees the mouse by itself.
            // Afterwards, tell it at once, even if the mouse has not moved.
            told = None;
        } else if cursor != told {
            told = cursor;
            let _ = app.emit("cursor", cursor);
        }

        if last_check.elapsed() > Duration::from_millis(400) {
            last_check = Instant::now();
            overlay.apply_layout(&app);
            if overlay.remember_foreground() {
                // Another app came forward; it may be topmost as well.
                overlay.raise();
            }
        }

        // This runs all day, so look less often while the mouse lies still.
        let resting = last_move.elapsed() > Duration::from_millis(500);
        std::thread::sleep(Duration::from_millis(match (capture, resting, follow) {
            (true, ..) => 100,
            (_, true, _) => 40,
            (_, _, true) => 8,
            _ => 12,
        }));
    }
}

fn read_layout() -> Layout {
    unsafe extern "system" fn collect(m: HMONITOR, _: HDC, _: *mut RECT, out: LPARAM) -> BOOL {
        let list = &mut *(out.0 as *mut Vec<Monitor>);
        let mut info = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        if GetMonitorInfoW(m, &mut info).as_bool() {
            let (mut dx, mut dy) = (96u32, 96u32);
            let _ = GetDpiForMonitor(m, MDT_EFFECTIVE_DPI, &mut dx, &mut dy);
            list.push(Monitor {
                bounds: Rect::from_win(info.rcMonitor),
                work: Rect::from_win(info.rcWork),
                scale: dx as f64 / 96.0,
                primary: info.dwFlags & MONITORINFOF_PRIMARY != 0,
            });
        }
        BOOL(1)
    }

    let mut monitors: Vec<Monitor> = Vec::new();
    unsafe {
        let _ = EnumDisplayMonitors(
            None,
            None,
            Some(collect),
            LPARAM(&mut monitors as *mut _ as isize),
        );
    }
    layout_from(monitors)
}

/// Compute the bounding desktop and make every monitor relative to it.
fn layout_from(mut monitors: Vec<Monitor>) -> Layout {
    let Some(first) = monitors.first() else { return Layout::default() };
    let b = first.bounds;
    let (mut x0, mut y0, mut x1, mut y1) = (b.x, b.y, b.x + b.w, b.y + b.h);
    for m in &monitors {
        x0 = x0.min(m.bounds.x);
        y0 = y0.min(m.bounds.y);
        x1 = x1.max(m.bounds.x + m.bounds.w);
        y1 = y1.max(m.bounds.y + m.bounds.h);
    }
    for m in &mut monitors {
        m.bounds = m.bounds.offset(-x0, -y0);
        m.work = m.work.offset(-x0, -y0);
    }
    Layout { desktop: Rect { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, monitors }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn monitor(x: i32, y: i32, w: i32, h: i32) -> Monitor {
        let bounds = Rect { x, y, w, h };
        Monitor { bounds, work: Rect { h: h - 48, ..bounds }, scale: 1.0, primary: x == 0 }
    }

    #[test]
    fn a_monitor_left_of_the_primary_shifts_the_origin() {
        let l = layout_from(vec![monitor(0, 0, 1920, 1080), monitor(-1360, 200, 1360, 768)]);
        assert_eq!(l.desktop, Rect { x: -1360, y: 0, w: 3280, h: 1080 });
        assert_eq!(l.monitors[0].bounds.x, 1360);
        assert_eq!(l.monitors[1].bounds, Rect { x: 0, y: 200, w: 1360, h: 768 });
        assert_eq!(l.monitors[1].work.h, 720);
    }

    #[test]
    fn no_monitors_is_an_empty_layout() {
        assert!(layout_from(vec![]).monitors.is_empty());
    }

    #[test]
    fn a_screenshot_never_reaches_past_the_desktop() {
        let desktop = Rect { x: -1360, y: 0, w: 3280, h: 1080 };
        let inside = Rect { x: -100, y: 10, w: 300, h: 200 };
        assert_eq!(inside.clamp_to(desktop), inside);
        assert_eq!(Rect { x: 0, y: 0, w: 1921, h: 1081 }.clamp_to(desktop), Rect { x: 0, y: 0, w: 1920, h: 1080 });
        assert_eq!(Rect { x: 5000, y: 0, w: 10, h: 10 }.clamp_to(desktop).w, 0);
        assert_eq!(Rect { x: 0, y: 0, w: i32::MAX, h: i32::MAX }.clamp_to(desktop).w, 1920);
    }

    #[test]
    fn rect_edges() {
        let r = Rect { x: 10, y: 10, w: 5, h: 5 };
        assert!(r.contains(10, 10) && r.contains(14, 14));
        assert!(!r.contains(15, 10) && !r.contains(9, 10));
    }
}
