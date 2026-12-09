// swift-tools-version:5.3

import PackageDescription

// The name is the crate name: `tauri_utils::build::link_apple_library` links the static library
// under it. `../.tauri/tauri-api` is copied there by the build script of tauri-plugin.
let package = Package(
  name: "tauri-plugin-sysradio-media",
  platforms: [
    .iOS("16.0")
  ],
  products: [
    .library(
      name: "tauri-plugin-sysradio-media",
      type: .static,
      targets: ["tauri-plugin-sysradio-media"])
  ],
  dependencies: [
    .package(name: "Tauri", path: "../.tauri/tauri-api")
  ],
  targets: [
    .target(
      name: "tauri-plugin-sysradio-media",
      dependencies: [
        .byName(name: "Tauri")
      ],
      path: "Sources"),
    .testTarget(
      name: "MediaLogicTests",
      dependencies: ["tauri-plugin-sysradio-media"],
      path: "Tests"),
  ]
)
