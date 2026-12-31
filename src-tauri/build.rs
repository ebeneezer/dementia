fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        println!("cargo:rerun-if-changed=src/camera.m");
        println!("cargo:rerun-if-changed=src/biometry.m");
        cc::Build::new()
            .file("src/biometry.m")
            .file("src/camera.m")
            .flag("-fobjc-arc")
            .flag("-fblocks")
            .compile("dementia_camera");
        for name in [
            "AVFoundation",
            "Foundation",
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
