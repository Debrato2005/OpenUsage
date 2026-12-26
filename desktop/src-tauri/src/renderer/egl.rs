//! One-shot helper. The process exits immediately after the probe, releasing the
//! display, GBM allocation and EGL image together, even on driver failure.
use super::Devices;
use std::{
    ffi::{CStr, c_char, c_void},
    os::fd::AsRawFd,
    ptr::{null, null_mut},
};

type Handle = *mut c_void;
type QueryDisplay = unsafe extern "C" fn(Handle, i32, *mut Handle) -> u32;
type QueryDevice = unsafe extern "C" fn(Handle, i32) -> *const c_char;

#[link(name = "wayland-client")]
unsafe extern "C" {
    fn wl_display_connect(name: *const c_char) -> Handle;
}

#[link(name = "EGL")]
unsafe extern "C" {
    fn eglGetPlatformDisplay(platform: u32, native: Handle, attrs: *const isize) -> Handle;
    fn eglInitialize(display: Handle, major: *mut i32, minor: *mut i32) -> u32;
    fn eglGetProcAddress(name: *const c_char) -> *const c_void;
    fn eglCreateImage(
        display: Handle,
        context: Handle,
        target: u32,
        buffer: Handle,
        attrs: *const isize,
    ) -> Handle;
}

#[link(name = "libgbm.so.1", kind = "dylib", modifiers = "+verbatim")]
unsafe extern "C" {
    fn gbm_create_device(fd: i32) -> Handle;
    fn gbm_bo_create(device: Handle, width: u32, height: u32, format: u32, flags: u32) -> Handle;
    fn gbm_bo_get_fd(bo: Handle) -> i32;
    fn gbm_bo_get_stride(bo: Handle) -> u32;
}

const EGL_PLATFORM_WAYLAND: u32 = 0x31d8;
const EGL_DEVICE_EXT: i32 = 0x322c;
const EGL_DRM_RENDER_NODE_FILE_EXT: i32 = 0x3377;
const EGL_LINUX_DMA_BUF_EXT: u32 = 0x3270;
const EGL_WIDTH: isize = 0x3057;
const EGL_HEIGHT: isize = 0x3056;
const EGL_LINUX_DRM_FOURCC_EXT: isize = 0x3271;
const EGL_DMA_BUF_PLANE0_FD_EXT: isize = 0x3272;
const EGL_DMA_BUF_PLANE0_OFFSET_EXT: isize = 0x3273;
const EGL_DMA_BUF_PLANE0_PITCH_EXT: isize = 0x3274;
const EGL_NONE: isize = 0x3038;

pub(super) fn probe(devices: &Devices<'_>) -> bool {
    // SAFETY: null selects WAYLAND_DISPLAY. Only initialized handles are
    // passed to EGL, and the connection lives through image creation.
    unsafe {
        let connection = wl_display_connect(null());
        if connection.is_null() {
            return false;
        }
        let display = eglGetPlatformDisplay(EGL_PLATFORM_WAYLAND, connection, null());
        if display.is_null() || eglInitialize(display, null_mut(), null_mut()) == 0 {
            return false;
        }
        let Some(name) = render_node(display) else {
            return devices.without_observation();
        };
        devices.check(&name, |file| import(display, file.as_raw_fd()))
    }
}

unsafe fn render_node(display: Handle) -> Option<String> {
    // SAFETY: these are the signatures from EGL_EXT_device_query. The
    // driver owns the returned NUL-terminated string for the display lifetime.
    unsafe {
        let query = eglGetProcAddress(c"eglQueryDisplayAttribEXT".as_ptr());
        let string = eglGetProcAddress(c"eglQueryDeviceStringEXT".as_ptr());
        if query.is_null() || string.is_null() {
            return None;
        }
        let query = std::mem::transmute::<*const c_void, QueryDisplay>(query);
        let string = std::mem::transmute::<*const c_void, QueryDevice>(string);
        let mut device = null_mut();
        if query(display, EGL_DEVICE_EXT, &mut device) == 0 || device.is_null() {
            return None;
        }
        let path = string(device, EGL_DRM_RENDER_NODE_FILE_EXT);
        if path.is_null() {
            return None;
        }
        Some(
            CStr::from_ptr(path)
                .to_str()
                .ok()?
                .strip_prefix("/dev/dri/")?
                .to_owned(),
        )
    }
}

unsafe fn import(display: Handle, fd: i32) -> bool {
    const ARGB8888: u32 = u32::from_le_bytes(*b"AR24");
    const GBM_BO_USE_LINEAR: u32 = 1 << 4;
    // SAFETY: the device FD stays open throughout. A linear single-plane
    // allocation has offset zero and needs no vendor-specific modifier.
    unsafe {
        let gbm = gbm_create_device(fd);
        if gbm.is_null() {
            return false;
        }
        let bo = gbm_bo_create(gbm, 64, 64, ARGB8888, GBM_BO_USE_LINEAR);
        if bo.is_null() {
            return false;
        }
        let dma_buf = gbm_bo_get_fd(bo);
        if dma_buf < 0 {
            return false;
        }
        #[rustfmt::skip]
        let attrs = [
            EGL_WIDTH, 64, EGL_HEIGHT, 64,
            EGL_LINUX_DRM_FOURCC_EXT, ARGB8888 as isize,
            EGL_DMA_BUF_PLANE0_FD_EXT, dma_buf as isize,
            EGL_DMA_BUF_PLANE0_OFFSET_EXT, 0,
            EGL_DMA_BUF_PLANE0_PITCH_EXT, gbm_bo_get_stride(bo) as isize,
            EGL_NONE,
        ];
        !eglCreateImage(
            display,
            null_mut(),
            EGL_LINUX_DMA_BUF_EXT,
            null_mut(),
            attrs.as_ptr(),
        )
        .is_null()
    }
}
