use std::ffi::c_void;
use tauri::ipc::Response;

extern "C" {
    fn dm_camera_open() -> i32;
    fn dm_camera_frame(
        token: i32,
        width: i32,
        out: *mut c_void,
        copy: extern "C" fn(*mut c_void, *const u8, usize),
    ) -> i32;
    fn dm_camera_close(token: i32);
}

fn status(code: i32) -> Result<i32, &'static str> {
    match code {
        -1 => Err("camera-missing"),
        -2 => Err("camera-denied"),
        n if n < 0 => Err("camera-unavailable"),
        n => Ok(n),
    }
}

#[tauri::command(async)]
pub fn camera_open() -> Result<i32, &'static str> {
    status(unsafe { dm_camera_open() })
}

#[tauri::command(async)]
pub fn camera_frame(token: i32, width: i32) -> Result<Response, &'static str> {
    // AVFoundation keeps the buffer alive for the duration of this synchronous call.
    extern "C" fn copy(out: *mut c_void, bytes: *const u8, len: usize) {
        unsafe {
            (*out.cast::<Vec<u8>>()).extend_from_slice(std::slice::from_raw_parts(bytes, len))
        }
    }
    let mut jpeg = Vec::<u8>::new();
    status(unsafe {
        dm_camera_frame(
            token,
            width.clamp(0, 1920),
            std::ptr::from_mut(&mut jpeg).cast(),
            copy,
        )
    })?;
    Ok(Response::new(jpeg))
}

#[tauri::command(async)]
pub fn camera_close(token: i32) {
    unsafe { dm_camera_close(token) }
}
