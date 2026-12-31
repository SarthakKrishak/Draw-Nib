//! If the page dies (out of memory, a graphics driver fault), Windows is left
//! with a window over the whole desktop that takes every click and does nothing
//! with it. Let go of the mouse at once, then bring the page back.

use tauri::{Manager, WebviewWindow};
use webview2_com::Microsoft::Web::WebView2::Win32::{
    COREWEBVIEW2_PROCESS_FAILED_KIND, COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED,
    COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED,
};
use webview2_com::ProcessFailedEventHandler;

use crate::overlay::Overlay;

pub fn watch(window: &WebviewWindow) -> tauri::Result<()> {
    let app = window.app_handle().clone();
    window.with_webview(move |webview| {
        let handler = ProcessFailedEventHandler::create(Box::new(move |view, args| {
            let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
            if let Some(args) = args {
                unsafe { args.ProcessFailedKind(&mut kind)? };
            }
            if kind == COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED {
                app.state::<Overlay>().set_capture(false, false);
                if let Some(view) = view {
                    unsafe { view.Reload()? };
                }
            } else if kind == COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED {
                // Nothing is left to load a page in, so start over completely.
                app.state::<Overlay>().set_capture(false, false);
                app.request_restart();
            }
            Ok(())
        }));
        let mut token = 0;
        let added = unsafe {
            webview.controller().CoreWebView2().and_then(|view| view.add_ProcessFailed(&handler, &mut token))
        };
        if let Err(e) = added {
            eprintln!("[nib] cannot watch for page crashes: {e}");
        }
    })
}
