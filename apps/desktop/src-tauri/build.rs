fn main() {
    // Declaring the app's commands turns on the ACL for them: each one must be granted by a
    // capability (see `bridge_capability` in lib.rs). Remote pages get nothing else.
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "status",
            "pick",
            "write",
            "blocklist",
            "focus",
            "release",
            "dismiss",
            "toast",
        ]),
    ))
    .expect("failed to run tauri-build");
}
