//! Screenshots: copy what is on screen (ink included) to the clipboard and,
//! optionally, to a PNG in the user's Pictures folder.

use std::fs::{File, OpenOptions};
use std::io::{BufWriter, ErrorKind};
use std::path::{Path, PathBuf};

use windows::Win32::Graphics::Gdi::{
    BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC, GetDIBits,
    ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, CAPTUREBLT, DIB_RGB_COLORS,
    SRCCOPY,
};
use windows::Win32::System::SystemInformation::GetLocalTime;

use crate::overlay::Rect;

/// Read a rectangle of the desktop as RGBA pixels.
pub fn grab(area: Rect) -> Result<Vec<u8>, String> {
    if area.w <= 0 || area.h <= 0 {
        return Err("The selected area is empty.".into());
    }
    unsafe {
        let screen = GetDC(None);
        let memory = CreateCompatibleDC(Some(screen));
        let bitmap = CreateCompatibleBitmap(screen, area.w, area.h);
        let before = SelectObject(memory, bitmap.into());

        let copied =
            BitBlt(memory, 0, 0, area.w, area.h, Some(screen), area.x, area.y, SRCCOPY | CAPTUREBLT);

        // GetDIBits needs the bitmap to be free of any device context.
        SelectObject(memory, before);

        let mut info = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: area.w,
                biHeight: -area.h, // top-down
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };
        let mut pixels = vec![0u8; area.w as usize * area.h as usize * 4];
        let rows = GetDIBits(
            memory,
            bitmap,
            0,
            area.h as u32,
            Some(pixels.as_mut_ptr() as *mut _),
            &mut info,
            DIB_RGB_COLORS,
        );

        let _ = DeleteObject(bitmap.into());
        let _ = DeleteDC(memory);
        ReleaseDC(None, screen);

        copied.map_err(|e| format!("Windows refused the screen capture ({e})."))?;
        if rows == 0 {
            return Err("Windows returned an empty screen capture.".into());
        }
        for px in pixels.chunks_exact_mut(4) {
            px.swap(0, 2); // BGRA -> RGBA
            px[3] = 255;
        }
        Ok(pixels)
    }
}

pub fn copy_to_clipboard(area: Rect, rgba: &[u8]) -> Result<(), String> {
    arboard::Clipboard::new()
        .and_then(|mut c| {
            c.set_image(arboard::ImageData {
                width: area.w as usize,
                height: area.h as usize,
                bytes: rgba.into(),
            })
        })
        .map_err(|e| format!("Could not copy the screenshot ({e})."))
}

pub fn save_png(folder: &Path, area: Rect, rgba: &[u8]) -> Result<PathBuf, String> {
    let fail = |e: &dyn std::fmt::Display| format!("Could not save the screenshot ({e}).");
    std::fs::create_dir_all(folder).map_err(|e| fail(&e))?;

    let t = unsafe { GetLocalTime() };
    let stem = format!(
        "Nib {:04}-{:02}-{:02} {:02}.{:02}.{:02}",
        t.wYear, t.wMonth, t.wDay, t.wHour, t.wMinute, t.wSecond
    );
    let (path, file) = create_new(folder, &stem).map_err(|e| fail(&e))?;
    if let Err(e) = write_png(file, area, rgba) {
        // Half a picture (a full disk, say) is no use to anyone.
        let _ = std::fs::remove_file(&path);
        return Err(fail(&e));
    }
    Ok(path)
}

/// Make a file that was not there before. Two shots within one second must not
/// overwrite each other.
fn create_new(folder: &Path, stem: &str) -> std::io::Result<(PathBuf, File)> {
    let mut n = 1;
    loop {
        let path = folder.join(if n == 1 { format!("{stem}.png") } else { format!("{stem} ({n}).png") });
        match OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(file) => return Ok((path, file)),
            Err(e) if e.kind() == ErrorKind::AlreadyExists => n += 1,
            Err(e) => return Err(e),
        }
    }
}

fn write_png(file: File, area: Rect, rgba: &[u8]) -> Result<(), png::EncodingError> {
    let mut out = BufWriter::new(file);
    let mut encoder = png::Encoder::new(&mut out, area.w as u32, area.h as u32);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    let mut writer = encoder.write_header()?;
    writer.write_image_data(rgba)?;
    writer.finish()?;
    // Dropping a BufWriter would keep quiet about a last write that failed.
    std::io::Write::flush(&mut out)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shots_in_the_same_second_get_files_of_their_own() {
        let folder = std::env::temp_dir().join(format!("nib-test-{}", std::process::id()));
        let area = Rect { x: 0, y: 0, w: 2, h: 1 };
        let pixels = [255, 0, 0, 255, 0, 255, 0, 255];
        let paths: Vec<_> = (0..3).map(|_| save_png(&folder, area, &pixels).unwrap()).collect();
        assert!(paths[0] != paths[1] && paths[1] != paths[2] && paths[0] != paths[2]);

        let mut reader = png::Decoder::new(File::open(&paths[2]).unwrap()).read_info().unwrap();
        let mut back = vec![0; reader.output_buffer_size()];
        reader.next_frame(&mut back).unwrap();
        assert_eq!(back, pixels);

        // Too few pixels: an error, and nothing left behind.
        assert!(save_png(&folder, area, &pixels[..4]).is_err());
        assert_eq!(std::fs::read_dir(&folder).unwrap().count(), 3);
        std::fs::remove_dir_all(&folder).unwrap();
    }
}
