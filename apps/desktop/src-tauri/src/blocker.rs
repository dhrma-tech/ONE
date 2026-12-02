// Focus nudge. No hosts file, no admin rights, no networking changes: during a focus session ONE
// reads the title of the window in front (Windows only) and, if it contains a blocklisted
// keyword, brings itself back to the front with a full-screen "are you sure?" overlay.

/// Starting list. Browsers put the site name in the window title; X titles end with " / X".
pub const DEFAULT_BLOCKLIST: [&str; 6] = ["instagram", "youtube", "reddit", "netflix", "facebook", " / x"];
pub const MAX_ITEMS: usize = 40;

/// Lower-case, trimmed (except the deliberate " / x"), at least 3 characters, de-duplicated, capped.
pub fn normalize(items: Vec<String>) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for raw in items {
        let k = raw.to_lowercase();
        let k = if k.trim() == "/ x" { " / x".to_string() } else { k.trim().to_string() };
        if k.trim().chars().count() < 3 && k != " / x" {
            continue;
        }
        if k.chars().count() > 60 || out.contains(&k) {
            continue;
        }
        out.push(k);
        if out.len() == MAX_ITEMS {
            break;
        }
    }
    out
}

/// The first keyword found in the window title (case-insensitive).
pub fn matches<'a>(title: &str, blocklist: &'a [String]) -> Option<&'a str> {
    let t = title.to_lowercase();
    blocklist
        .iter()
        .map(String::as_str)
        .find(|k| !k.trim().is_empty() && t.contains(*k))
}

/// (process id, title) of the foreground window.
#[cfg(windows)]
pub fn foreground() -> Option<(u32, String)> {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, GetWindowTextW, GetWindowThreadProcessId,
    };
    // SAFETY: plain Win32 reads into a local buffer; a null HWND is checked first.
    unsafe {
        let hwnd = GetForegroundWindow();
        if hwnd.is_null() {
            return None;
        }
        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, &mut pid);
        let mut buf = [0u16; 512];
        let n = GetWindowTextW(hwnd, buf.as_mut_ptr(), buf.len() as i32);
        let title = if n > 0 { String::from_utf16_lossy(&buf[..n as usize]) } else { String::new() };
        Some((pid, title))
    }
}

#[cfg(not(windows))]
pub fn foreground() -> Option<(u32, String)> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    fn list() -> Vec<String> {
        normalize(DEFAULT_BLOCKLIST.iter().map(|s| s.to_string()).collect())
    }

    #[test]
    fn matches_browser_titles() {
        let l = list();
        assert_eq!(matches("Instagram - Google Chrome", &l), Some("instagram"));
        assert_eq!(matches("(3) Lo-fi beats - YouTube - Microsoft Edge", &l), Some("youtube"));
        assert_eq!(matches("Home / X - Google Chrome", &l), Some(" / x"));
        assert_eq!(matches("lib.rs - ONE - Visual Studio Code", &l), None);
        assert_eq!(matches("", &l), None);
    }

    #[test]
    fn normalizes_input() {
        let got = normalize(vec![
            " Reddit ".into(),
            "reddit".into(),
            "ab".into(),
            "/ X".into(),
            "".into(),
        ]);
        assert_eq!(got, vec!["reddit".to_string(), " / x".to_string()]);
        assert_eq!(normalize((0..100).map(|i| format!("site{i}")).collect()).len(), MAX_ITEMS);
    }
}
