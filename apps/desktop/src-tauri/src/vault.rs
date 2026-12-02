// Obsidian vault writes. The page never chooses the root: it is the folder Dharma picked in the
// native dialog, stored in desktop.json. The page only sends a relative `.md` path and the text.
use std::fs;
use std::path::{Component, Path, PathBuf};

/// Largest single file the mirror may write (a long journal is a few KB).
pub const MAX_BYTES: usize = 2 * 1024 * 1024;

/// Resolve `rel` inside `root`. Plain relative `.md` paths only: no `..`, no roots or drive
/// letters, no `:` (NTFS alternate data streams), nothing that could leave the vault.
pub fn resolve(root: &Path, rel: &str) -> Result<PathBuf, String> {
    let rel = rel.replace('\\', "/");
    if rel.is_empty() || rel.len() > 400 {
        return Err("Bad file path.".into());
    }
    if !rel.to_ascii_lowercase().ends_with(".md") {
        return Err("Only .md files go to the vault.".into());
    }
    let mut out = root.to_path_buf();
    let mut parts = 0;
    for c in Path::new(&rel).components() {
        match c {
            Component::Normal(s) => {
                let s = s.to_string_lossy();
                if s.contains(':') || s.trim().is_empty() {
                    return Err("Bad file path.".into());
                }
                out.push(s.as_ref());
                parts += 1;
            }
            _ => return Err("Path must stay inside the vault.".into()),
        }
    }
    if parts == 0 {
        return Err("Bad file path.".into());
    }
    Ok(out)
}

/// Write one file atomically (temp file, then rename over the old one).
pub fn write(root: &Path, rel: &str, content: &str) -> Result<(), String> {
    if content.len() > MAX_BYTES {
        return Err("File too large for the mirror.".into());
    }
    if !root.is_dir() {
        return Err("Vault folder is missing. Pick it again in Settings.".into());
    }
    let target = resolve(root, rel)?;
    if let Some(dir) = target.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let tmp = target.with_extension("md.one-tmp");
    fs::write(&tmp, content).map_err(|e| e.to_string())?;
    fs::rename(&tmp, &target).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        e.to_string()
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_plain_relative_markdown() {
        let root = Path::new("vault");
        assert_eq!(
            resolve(root, "Journal/2026-12-02.md").unwrap(),
            root.join("Journal").join("2026-12-02.md")
        );
        assert!(resolve(root, "Notes\\idea.md").is_ok());
    }

    #[test]
    fn rejects_escapes_and_odd_files() {
        let root = Path::new("vault");
        for bad in [
            "",
            "../x.md",
            "Journal/../../x.md",
            "/etc/x.md",
            "C:/x.md",
            "C:\\x.md",
            "a.md:stream",
            "notes.txt",
            "./",
            " /x.md",
        ] {
            assert!(resolve(root, bad).is_err(), "{bad} should be rejected");
        }
    }

    #[test]
    fn writes_and_replaces() {
        let dir = std::env::temp_dir().join(format!("one-vault-test-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        write(&dir, "Journal/day.md", "one").unwrap();
        write(&dir, "Journal/day.md", "two").unwrap();
        assert_eq!(fs::read_to_string(dir.join("Journal/day.md")).unwrap(), "two");
        assert!(!dir.join("Journal/day.md.one-tmp").exists());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn refuses_missing_root() {
        assert!(write(Path::new("no-such-vault-folder"), "a.md", "x").is_err());
    }
}
