//! Keeps the display on while the stage is open in fullscreen and a station plays (desktop).
//! The page decides when (`wantsWake` in the frontend); this module only holds and releases
//! the system's request, once, however often the page asks.
//!
//! * Windows: `SetThreadExecutionState(ES_CONTINUOUS | ES_DISPLAY_REQUIRED)`. The state belongs
//!   to the calling thread, so every call runs on the main thread (see `shell::desktop`).
//! * macOS: an IOKit power assertion, `PreventUserIdleDisplaySleep`.
//! * Linux: none. The only way is the `org.freedesktop.ScreenSaver` D-Bus service, and a direct
//!   `zbus` dependency (pulled in today only through the media-key crate) is not worth it for a
//!   service many desktops do not offer; the screen then follows the desktop's own idle rules.

/// A way to ask the system to keep the display on. `acquire` may fail (`None`): the stage works
/// without it, the screen just dims as usual.
pub trait Inhibitor {
    type Handle;
    fn acquire(&mut self) -> Option<Self::Handle>;
    fn release(&mut self, handle: Self::Handle);
}

/// Holds at most one request; asking twice for the same state does nothing.
pub struct Awake<I: Inhibitor> {
    inhibitor: I,
    held: Option<I::Handle>,
}

impl<I: Inhibitor> Awake<I> {
    pub fn new(inhibitor: I) -> Self {
        Self {
            inhibitor,
            held: None,
        }
    }

    pub fn set(&mut self, on: bool) {
        match (on, self.held.take()) {
            (true, None) => self.held = self.inhibitor.acquire(),
            (true, held) => self.held = held,
            (false, Some(handle)) => self.inhibitor.release(handle),
            (false, None) => {}
        }
    }
}

impl<I: Inhibitor> Drop for Awake<I> {
    fn drop(&mut self) {
        self.set(false);
    }
}

/// The system's inhibitor of this platform.
#[cfg(windows)]
pub struct System;

#[cfg(windows)]
impl Inhibitor for System {
    type Handle = ();

    fn acquire(&mut self) -> Option<()> {
        use windows::Win32::System::Power::{
            SetThreadExecutionState, ES_CONTINUOUS, ES_DISPLAY_REQUIRED,
        };
        // SAFETY: plain call without pointers. The result is the previous state, which is 0 on a
        // thread that never set one, so it cannot tell success from failure: always count the
        // request as held, so that releasing always runs (releasing without a request is harmless).
        unsafe { SetThreadExecutionState(ES_CONTINUOUS | ES_DISPLAY_REQUIRED) };
        Some(())
    }

    fn release(&mut self, _handle: ()) {
        use windows::Win32::System::Power::{SetThreadExecutionState, ES_CONTINUOUS};
        // SAFETY: as above; `ES_CONTINUOUS` alone drops the display request.
        unsafe { SetThreadExecutionState(ES_CONTINUOUS) };
    }
}

#[cfg(target_os = "macos")]
pub struct System;

#[cfg(target_os = "macos")]
mod iokit {
    use std::ffi::{c_char, c_void, CString};

    type CfString = *const c_void;
    const UTF8: u32 = 0x0800_0100;
    /// `kIOPMAssertionLevelOn`
    const LEVEL_ON: u32 = 255;

    #[link(name = "CoreFoundation", kind = "framework")]
    extern "C" {
        fn CFStringCreateWithCString(
            alloc: *const c_void,
            bytes: *const c_char,
            encoding: u32,
        ) -> CfString;
        fn CFRelease(object: *const c_void);
    }

    #[link(name = "IOKit", kind = "framework")]
    extern "C" {
        fn IOPMAssertionCreateWithName(
            kind: CfString,
            level: u32,
            name: CfString,
            id: *mut u32,
        ) -> i32;
        fn IOPMAssertionRelease(id: u32) -> i32;
    }

    /// A CoreFoundation string, released when dropped.
    struct Text(CfString);

    impl Text {
        fn new(text: &str) -> Option<Self> {
            let c = CString::new(text).ok()?;
            // SAFETY: `c` is a valid NUL-terminated UTF-8 string for the duration of the call.
            let string = unsafe { CFStringCreateWithCString(std::ptr::null(), c.as_ptr(), UTF8) };
            (!string.is_null()).then_some(Self(string))
        }
    }

    impl Drop for Text {
        fn drop(&mut self) {
            // SAFETY: created by `CFStringCreateWithCString` above, released exactly once.
            unsafe { CFRelease(self.0) };
        }
    }

    /// `kIOPMAssertPreventUserIdleDisplaySleep`: the display does not dim or sleep when idle.
    pub fn create() -> Option<u32> {
        let kind = Text::new("PreventUserIdleDisplaySleep")?;
        let name = Text::new("SysRadio stage")?;
        let mut id = 0u32;
        // SAFETY: both strings live until the call returns; `id` is a valid out pointer.
        let status = unsafe { IOPMAssertionCreateWithName(kind.0, LEVEL_ON, name.0, &mut id) };
        (status == 0).then_some(id)
    }

    pub fn release(id: u32) {
        // SAFETY: `id` came from `create` and is released once.
        unsafe { IOPMAssertionRelease(id) };
    }
}

#[cfg(target_os = "macos")]
impl Inhibitor for System {
    type Handle = u32;

    fn acquire(&mut self) -> Option<u32> {
        iokit::create()
    }

    fn release(&mut self, handle: u32) {
        iokit::release(handle);
    }
}

/// Linux has no inhibitor here (see the module comment).
#[cfg(not(any(windows, target_os = "macos")))]
pub struct System;

#[cfg(not(any(windows, target_os = "macos")))]
impl Inhibitor for System {
    type Handle = ();

    fn acquire(&mut self) -> Option<()> {
        None
    }

    fn release(&mut self, _handle: ()) {}
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;
    use std::rc::Rc;

    #[derive(Default)]
    struct Log {
        acquired: u32,
        released: Vec<u32>,
    }

    struct Fake {
        log: Rc<RefCell<Log>>,
        fail: bool,
    }

    impl Inhibitor for Fake {
        type Handle = u32;

        fn acquire(&mut self) -> Option<u32> {
            if self.fail {
                return None;
            }
            let mut log = self.log.borrow_mut();
            log.acquired += 1;
            Some(log.acquired)
        }

        fn release(&mut self, handle: u32) {
            self.log.borrow_mut().released.push(handle);
        }
    }

    fn awake(fail: bool) -> (Awake<Fake>, Rc<RefCell<Log>>) {
        let log = Rc::new(RefCell::new(Log::default()));
        let awake = Awake::new(Fake {
            log: log.clone(),
            fail,
        });
        (awake, log)
    }

    #[test]
    fn toggling_twice_holds_one_assertion() {
        let (mut awake, log) = awake(false);
        awake.set(true);
        awake.set(true);
        assert_eq!(log.borrow().acquired, 1);
        assert!(log.borrow().released.is_empty());
    }

    #[test]
    fn release_is_idempotent() {
        let (mut awake, log) = awake(false);
        awake.set(false);
        assert!(log.borrow().released.is_empty());
        awake.set(true);
        awake.set(false);
        awake.set(false);
        assert_eq!(log.borrow().released, vec![1]);
    }

    #[test]
    fn a_new_request_follows_a_release() {
        let (mut awake, log) = awake(false);
        awake.set(true);
        awake.set(false);
        awake.set(true);
        assert_eq!(log.borrow().acquired, 2);
        awake.set(false);
        assert_eq!(log.borrow().released, vec![1, 2]);
    }

    #[test]
    fn a_refused_request_is_asked_for_again() {
        let (mut awake, log) = awake(true);
        awake.set(true);
        awake.set(true);
        awake.set(false);
        assert_eq!(log.borrow().acquired, 0);
        assert!(log.borrow().released.is_empty());
    }

    #[test]
    fn dropping_releases() {
        let (mut awake, log) = awake(false);
        awake.set(true);
        drop(awake);
        assert_eq!(log.borrow().released, vec![1]);
    }
}
