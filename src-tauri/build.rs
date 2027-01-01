use std::{env, path::PathBuf, process::Command};

fn compile_touch_id() -> PathBuf {
    let arch = match env::var("CARGO_CFG_TARGET_ARCH").unwrap().as_str() {
        "aarch64" => "arm64",
        "x86_64" => "x86_64",
        _ => panic!("unsupported macOS architecture"),
    };
    let object = PathBuf::from(env::var_os("OUT_DIR").unwrap()).join("TouchID.o");
    let status = Command::new("xcrun")
        .args([
            "--sdk",
            "macosx",
            "swiftc",
            "-parse-as-library",
            "-O",
            "-emit-object",
            "-target",
        ])
        .arg(format!("{arch}-apple-macosx11.0"))
        .args(["src/TouchID.swift", "-o"])
        .arg(&object)
        .status()
        .expect("swiftc");
    assert!(status.success(), "Touch ID compilation failed");
    let path = |args: &[&str]| {
        let output = Command::new("xcrun").args(args).output().unwrap();
        assert!(output.status.success());
        PathBuf::from(String::from_utf8(output.stdout).unwrap().trim())
    };
    let swift = path(&["--find", "swiftc"]);
    let libs = swift
        .parent()
        .unwrap()
        .parent()
        .unwrap()
        .join("lib/swift/macosx");
    let sdk = path(&["--sdk", "macosx", "--show-sdk-path"]);
    println!("cargo:rustc-link-search=native={}", libs.display());
    println!(
        "cargo:rustc-link-search=native={}/usr/lib/swift",
        sdk.display()
    );
    println!("cargo:rustc-link-arg=-Wl,-rpath,/usr/lib/swift");
    object
}

fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        println!("cargo:rerun-if-changed=src/camera.m");
        println!("cargo:rerun-if-changed=src/biometry.m");
        println!("cargo:rerun-if-changed=src/TouchID.swift");
        println!("cargo:rerun-if-changed=src/TouchIDPrompt.m");
        println!("cargo:rustc-link-arg=-Wl,-weak_framework,LocalAuthenticationEmbeddedUI");
        cc::Build::new()
            .object(compile_touch_id())
            .file("src/biometry.m")
            .file("src/TouchIDPrompt.m")
            .file("src/camera.m")
            .flag("-fobjc-arc")
            .flag("-fblocks")
            .compile("dementia_camera");
        for name in [
            "AppKit",
            "QuartzCore",
            "AVFoundation",
            "Foundation",
            "CryptoKit",
            "Security",
            "LocalAuthentication",
            "CoreMedia",
            "CoreVideo",
            "CoreImage",
            "CoreGraphics",
            "ImageIO",
        ] {
            println!("cargo:rustc-link-lib=framework={name}");
        }
    }
    tauri_build::build()
}
