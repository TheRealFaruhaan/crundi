fn main() {
    // The app links no CEF (only crundi-browser-host does, crates/browser-host).
    // Its own folder stays on its library path, for what is staged beside it.
    #[cfg(target_os = "linux")]
    println!("cargo:rustc-link-arg-bins=-Wl,-rpath,$ORIGIN");
    // A Windows debug build's main thread gets 8 MB of stack, as Linux gives
    // the same build: the linker's default 1 MB overflows on its first frame
    // ("thread 'main' has overflowed its stack", the VM, 29 Dec; card
    // 038561955345065e). (The target's, not this script's host: the PC
    // cross-builds, tools/build-windows.sh.) Release builds keep the default.
    let var = |k: &str| std::env::var(k).unwrap_or_default();
    if var("CARGO_CFG_TARGET_OS") == "windows" && var("CARGO_CFG_TARGET_ENV") == "msvc" && var("PROFILE") == "debug" {
        println!("cargo:rustc-link-arg-bins=/STACK:8388608");
    }
    // Crundi's icon on the .exe (the taskbar, Explorer, Alt+Tab).
    #[cfg(windows)]
    {
        println!("cargo:rerun-if-changed=assets/icon.ico");
        let mut r = winresource::WindowsResource::new();
        r.set_icon("assets/icon.ico");
        // Crundi's version (the repo's package.json), not this crate's 0.1.0:
        // Windows shows it in Properties, the Event Viewer and the installer.
        println!("cargo:rerun-if-changed=../../../package.json");
        let pkg = std::fs::read_to_string("../../../package.json").unwrap_or_default();
        let ver = pkg.split("\"version\"").nth(1).and_then(|t| t.split('"').nth(1)).unwrap_or("0.0.0").to_string();
        let nums: Vec<u64> = ver.split(|c| c == '.' || c == '-').filter_map(|x| x.parse().ok()).chain(std::iter::repeat(0)).take(4).collect();
        let packed = (nums[0] << 48) | (nums[1] << 32) | (nums[2] << 16) | nums[3];
        r.set_version_info(winresource::VersionInfo::FILEVERSION, packed);
        r.set_version_info(winresource::VersionInfo::PRODUCTVERSION, packed);
        r.set("FileVersion", &ver);
        r.set("ProductVersion", &ver);
        r.set("ProductName", "Crundi");
        r.set("FileDescription", "Crundi");
        if let Err(e) = r.compile() { println!("cargo:warning=no icon on the .exe: {e}"); }
    }
}
