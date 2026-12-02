// ONE desktop: one Tauri window around the ONE web app (the deployed URL when built with ONE_URL,
// otherwise the bundled web build in local mode). It adds what a browser can't:
//   1. Obsidian mirror writes straight into the vault folder (no permission prompt each session).
//   2. A focus nudge: during focus, a blocklisted window in front brings ONE back with an overlay.
//   3. A tray icon and Ctrl+Alt+O to open ONE from anywhere.
// The page reaches these through `window.oneDesktop` (BRIDGE_JS) and nothing else.

mod blocker;
mod vault;

use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::ipc::CapabilityBuilder;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::webview::NewWindowResponse;
use tauri::window::Color;
use tauri::{AppHandle, Manager, State, Url, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use tauri_plugin_notification::NotificationExt;

/// The deployed ONE URL, fixed at build time (`ONE_URL=https://... pnpm desktop:build`).
const ONE_URL: Option<&str> = option_env!("ONE_URL");
const COMMANDS: [&str; 8] = ["status", "pick", "write", "blocklist", "focus", "release", "dismiss", "toast"];
/// A forgotten session stops nudging after this long.
const MAX_FOCUS_MS: u64 = 4 * 60 * 60 * 1000;
/// Time to close the tab after "Close it" before the next nudge.
const COOLDOWN_MS: u64 = 20 * 1000;
const POLL: Duration = Duration::from_millis(1500);
/// Hosts the main window may navigate to (sign-in flows). Everything else opens in the browser.
const AUTH_HOSTS: [&str; 2] = ["accounts.google.com", "supabase.co"];

const BRIDGE_JS: &str = r#"
(() => {
  if (window.oneDesktop) return;
  const call = (cmd, args) => window.__TAURI_INTERNALS__.invoke(cmd, args || {});
  window.oneDesktop = {
    status: () => call("status"),
    pickFolder: () => call("pick"),
    writeFile: (_root, rel, content) => call("write", { rel, content }),
    setBlocklist: (items) => call("blocklist", { items }),
    focus: (label) => call("focus", { label }),
    release: () => call("release"),
    dismiss: (minutes) => call("dismiss", { minutes }),
    toast: (title, body) => call("toast", { title, body }),
  };
})();
"#;

#[derive(Serialize, Deserialize, Clone)]
#[serde(default)]
struct Config {
    vault: Option<String>,
    blocklist: Vec<String>,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            vault: None,
            blocklist: blocker::DEFAULT_BLOCKLIST.iter().map(|s| s.to_string()).collect(),
        }
    }
}

#[derive(Default)]
struct Focus {
    active: bool,
    label: String,
    started: u64,
    snooze_until: u64,
    last_nudge: u64,
}

struct Desk {
    config: Mutex<Config>,
    focus: Mutex<Focus>,
    path: PathBuf,
}

impl Desk {
    fn config(&self) -> Config {
        self.config.lock().unwrap().clone()
    }
    fn update(&self, f: impl FnOnce(&mut Config)) -> Result<Config, String> {
        let mut c = self.config.lock().unwrap();
        f(&mut c);
        if let Some(dir) = self.path.parent() {
            std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        let json = serde_json::to_string_pretty(&*c).map_err(|e| e.to_string())?;
        std::fs::write(&self.path, json).map_err(|e| e.to_string())?;
        Ok(c.clone())
    }
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn load(path: &Path) -> Config {
    std::fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

#[derive(Serialize)]
struct Status {
    version: String,
    url: Option<String>,
    vault: Option<String>,
    blocklist: Vec<String>,
    focus: bool,
}

#[tauri::command]
fn status(app: AppHandle, desk: State<'_, Desk>) -> Status {
    let c = desk.config();
    Status {
        version: app.package_info().version.to_string(),
        url: remote_url().map(|u| u.to_string()),
        vault: c.vault,
        blocklist: c.blocklist,
        focus: desk.focus.lock().unwrap().active,
    }
}

/// Native folder picker. Async so the dialog never blocks the main thread.
#[tauri::command]
async fn pick(app: AppHandle, desk: State<'_, Desk>) -> Result<Option<String>, String> {
    let Some(fp) = app
        .dialog()
        .file()
        .set_title("Pick your Obsidian vault folder")
        .blocking_pick_folder()
    else {
        return Ok(None);
    };
    let path = fp.into_path().map_err(|e| e.to_string())?;
    let s = path.to_string_lossy().to_string();
    desk.update(|c| c.vault = Some(s.clone()))?;
    Ok(Some(s))
}

#[tauri::command]
async fn write(desk: State<'_, Desk>, rel: String, content: String) -> Result<(), String> {
    let root = desk
        .config()
        .vault
        .ok_or("No vault folder picked. Settings > Obsidian.")?;
    vault::write(Path::new(&root), &rel, &content)
}

#[tauri::command]
fn blocklist(desk: State<'_, Desk>, items: Vec<String>) -> Result<Vec<String>, String> {
    let items = blocker::normalize(items);
    Ok(desk.update(|c| c.blocklist = items)?.blocklist)
}

#[tauri::command]
fn focus(desk: State<'_, Desk>, label: String) {
    let mut f = desk.focus.lock().unwrap();
    if !f.active {
        f.started = now();
        f.snooze_until = 0;
        f.last_nudge = 0;
    }
    f.active = true;
    f.label = label.chars().take(80).collect();
}

#[tauri::command]
fn release(app: AppHandle, desk: State<'_, Desk>) {
    desk.focus.lock().unwrap().active = false;
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.set_always_on_top(false);
    }
}

/// The overlay was answered. 0 = "close it" (short cooldown), n = snooze n minutes (max 15).
#[tauri::command]
fn dismiss(app: AppHandle, desk: State<'_, Desk>, minutes: u32) {
    {
        let mut f = desk.focus.lock().unwrap();
        let t = now();
        f.last_nudge = t;
        f.snooze_until = t + u64::from(minutes.min(15)) * 60 * 1000;
    }
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.set_always_on_top(false);
    }
}

/// Windows pop-up for a ONE notification (Claude or a reminder) while the window is hidden in the tray.
#[tauri::command]
fn toast(app: AppHandle, title: String, body: String) -> Result<(), String> {
    let title: String = title.chars().take(120).collect();
    let body: String = body.chars().take(400).collect();
    app.notification()
        .builder()
        .title(title)
        .body(body)
        .show()
        .map_err(|e| e.to_string())
}

fn nudge(app: &AppHandle, site: &str, label: &str) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_always_on_top(true);
        let _ = w.set_focus();
        let payload = serde_json::json!({ "site": site.trim(), "label": label });
        let _ = w.eval(format!("window.__oneNudge && window.__oneNudge({payload})"));
    }
}

/// Background watcher. Reads only the foreground window title, only while focus is on.
fn watch(app: AppHandle) {
    std::thread::spawn(move || loop {
        std::thread::sleep(POLL);
        let desk = app.state::<Desk>();
        let hit = {
            let mut f = desk.focus.lock().unwrap();
            let t = now();
            if !f.active {
                continue;
            }
            if t.saturating_sub(f.started) > MAX_FOCUS_MS {
                f.active = false;
                continue;
            }
            if t < f.snooze_until || t.saturating_sub(f.last_nudge) < COOLDOWN_MS {
                continue;
            }
            let Some((pid, title)) = blocker::foreground() else {
                continue;
            };
            if pid == std::process::id() {
                continue;
            }
            let list = desk.config().blocklist;
            match blocker::matches(&title, &list) {
                Some(k) => {
                    f.last_nudge = t;
                    Some((k.to_string(), f.label.clone()))
                }
                None => None,
            }
        };
        if let Some((site, label)) = hit {
            nudge(&app, &site, &label);
        }
    });
}

fn remote_url() -> Option<Url> {
    let raw = ONE_URL?.trim();
    let url: Url = raw.parse().ok()?;
    let local = matches!(url.host_str(), Some("localhost") | Some("127.0.0.1"));
    (url.scheme() == "https" || local).then_some(url)
}

/// Grants the bridge commands to the main window: on the bundled build, and on the deployed
/// origin when there is one. No core or plugin permissions are granted to the page.
fn bridge_capability(url: Option<&Url>) -> CapabilityBuilder {
    let mut cap = CapabilityBuilder::new("one-bridge").window("main");
    for c in COMMANDS {
        cap = cap.permission(format!("allow-{c}"));
    }
    if let Some(u) = url {
        cap = cap.remote(u.origin().ascii_serialization());
    }
    cap
}

fn allowed_navigation(url: &Url, home: Option<&Url>) -> bool {
    if matches!(url.scheme(), "tauri" | "about" | "data" | "blob") {
        return true;
    }
    let host = url.host_str().unwrap_or("");
    if host == "tauri.localhost" {
        return true;
    }
    if let Some(h) = home {
        if url.origin() == h.origin() {
            return true;
        }
    }
    AUTH_HOSTS
        .iter()
        .any(|a| host == *a || host.ends_with(&format!(".{a}")))
}

pub fn run() {
    tauri::Builder::default()
        // Must be first: a second launch focuses the running window instead.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show_main(app)))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .invoke_handler(tauri::generate_handler![
            status, pick, write, blocklist, focus, release, dismiss, toast
        ])
        .setup(|app| {
            let path = app.path().app_config_dir()?.join("desktop.json");
            app.manage(Desk {
                config: Mutex::new(load(&path)),
                focus: Mutex::new(Focus::default()),
                path,
            });

            let home = remote_url();
            app.add_capability(bridge_capability(home.as_ref()))?;
            let target = match &home {
                Some(u) => WebviewUrl::External(u.clone()),
                None => WebviewUrl::App("index.html".into()),
            };
            let nav_home = home.clone();
            let win = WebviewWindowBuilder::new(app, "main", target)
                .title("ONE")
                .inner_size(1440.0, 900.0)
                .min_inner_size(390.0, 600.0)
                .background_color(Color(0, 0, 0, 255))
                .initialization_script(BRIDGE_JS)
                .on_navigation(move |url| {
                    if allowed_navigation(url, nav_home.as_ref()) {
                        return true;
                    }
                    let _ = tauri_plugin_opener::open_url(url.as_str(), None::<&str>);
                    false
                })
                .on_new_window(|url, _features| {
                    let _ = tauri_plugin_opener::open_url(url.as_str(), None::<&str>);
                    NewWindowResponse::Deny
                })
                .build()?;

            // Closing the window hides it to the tray; Quit lives in the tray menu.
            let w = win.clone();
            win.on_window_event(move |e| {
                if let WindowEvent::CloseRequested { api, .. } = e {
                    api.prevent_close();
                    let _ = w.hide();
                }
            });

            let show = MenuItem::with_id(app, "show", "Open ONE", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &quit])?;
            let icon = app.default_window_icon().cloned().ok_or("missing app icon")?;
            TrayIconBuilder::with_id("one")
                .icon(icon)
                .tooltip("ONE (Ctrl+Alt+O)")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, e| match e.id.as_ref() {
                    "show" => show_main(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, e| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = e
                    {
                        show_main(tray.app_handle());
                    }
                })
                .build(app)?;

            // Another app may own Ctrl+Alt+O; ONE still runs without it.
            let shortcut = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyO);
            if let Err(e) = app.global_shortcut().on_shortcut(shortcut, |app, _s, ev| {
                if ev.state == ShortcutState::Pressed {
                    show_main(app);
                }
            }) {
                eprintln!("[one] Ctrl+Alt+O unavailable: {e}");
            }

            watch(app.handle().clone());
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running ONE desktop");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn navigation_stays_home_or_auth() {
        let home: Url = "https://one.example.app".parse().unwrap();
        let ok = |s: &str| allowed_navigation(&s.parse().unwrap(), Some(&home));
        assert!(ok("https://one.example.app/career/path?app=career"));
        assert!(ok("https://accounts.google.com/o/oauth2/v2/auth"));
        assert!(ok("https://abc.supabase.co/auth/v1/verify"));
        assert!(ok("http://tauri.localhost/index.html"));
        assert!(!ok("https://www.youtube.com/watch?v=x"));
        assert!(!ok("https://evilsupabase.co/"));
        assert!(!ok("https://one.example.app.evil.com/"));
    }

    #[test]
    fn config_defaults_and_partial_json() {
        let c: Config = serde_json::from_str(r#"{"vault":"D:/Vault"}"#).unwrap();
        assert_eq!(c.vault.as_deref(), Some("D:/Vault"));
        assert!(c.blocklist.contains(&"instagram".to_string()));
    }
}
