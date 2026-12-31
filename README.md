<img src="assets/Dementia-App-Icon-Transparent-1024.png" width="92" alt="Dementia app icon">

# Dementia

Dementia is a free, offline-first notes app for **macOS, Windows, Android and the web**. Write on one device, add a photo or scan from another, and keep editing when you lose your connection. Each device keeps a local copy. Linked devices sync changes with end-to-end encryption.

[Deutsche Anleitung](README.de.md) · [Latest release](https://github.com/ebeneezer/dementia/releases/latest) · [Report an issue](https://github.com/ebeneezer/dementia/issues) · [Contribute](#contributing)

## Try the preview

**Use test data.** The app is in active development. The download links below follow the latest published build. Keep your local data and keys when upgrading.

| Platform | Download | Installation |
| --- | --- | --- |
| Windows | [Dementia-Windows-x64.exe](https://github.com/ebeneezer/dementia/releases/download/windows-preview/Dementia-Windows-x64.exe) | Unsigned x64 installer with WebView2. This link follows the latest tested Windows prerelease. |
| macOS | [Dementia-Mac.zip](https://github.com/ebeneezer/dementia/releases/latest/download/Dementia-Mac.zip) | Apple Silicon. Quit Dementia, unzip the archive and move the app to Applications. This preview is ad hoc signed and has not been notarized. |
| Windows | [Dementia-Windows-x64.exe](https://github.com/ebeneezer/dementia/releases/latest/download/Dementia-Windows-x64.exe) | Unsigned x64 installer. Requires WebView2. The [rolling preview](https://github.com/ebeneezer/dementia/releases/tag/windows-preview) may receive updates between releases. |
| Android | [Dementia.apk](https://github.com/ebeneezer/dementia/releases/latest/download/Dementia.apk?download=1) | ARM64 debug build. Install it over the previous version to keep your notes. |
| Web | [Dementia-Web.zip](https://github.com/ebeneezer/dementia/releases/latest/download/Dementia-Web.zip) | Serve the extracted files at the root of an HTTPS site or on localhost. Use the same browser profile and origin after updates. |

[SHA-256 checksums](https://github.com/ebeneezer/dementia/releases/latest/download/SHA256SUMS) · [All releases](https://github.com/ebeneezer/dementia/releases)

## Working with notes

**[Preview build 4001](https://github.com/ebeneezer/dementia/releases/tag/build-4001)** opens system verification automatically for [note and folder locks](referenzen/Sperren-4001.md) on supported devices. Keep the generated lock code separate from the device. It covers all locks created with biometrics on that device. You can also choose an independent password of at least 12 characters. New locks in the browser require a password. Neither passwords nor lock codes can be reset. Unlocking a folder leaves independently locked notes closed. Use a separate test library and update every linked device first. Build 3010 cannot read locked entries.

- **Write and organize.** Mix formatted text, checklists, tables and attachments in one note. Filter folders by their contents, open a folder to see matching notes in its subfolders, then clear the search to see everything again.
- **Drop files at the cursor.** Place the cursor in a note or table cell. Drag one or more files onto the note, anywhere inside the gold outline. The files appear together at the cursor. Undo removes the group in one step. Audio clips show a play symbol and supported videos show a still frame in both the note and the note list.
- **Add a photo from your phone.** Open the same note on a linked phone, place the cursor and tap the paperclip. Choose **Take Photo** or **Choose Photo or Video**. The attachment appears on your other devices after sync. You can also insert a photo into a table cell.
- **Use the Mac camera.** Choose **Take Photo** or **Record Video** from the paperclip menu. The preview opens beside the paperclip and uses the built-in camera even when a USB webcam is connected. Choose **Retake** or **Insert**. Press Escape or click outside the preview to cancel. You can still attach existing files on a Mac without a built-in camera.
- **Scan paper.** Choose **Scan Document**, adjust the corners and combine pages into a PDF. Use **Scan Text** to recognize printed text, correct it and insert it at the cursor.
- **Keep the originals.** Open an attachment to view, rename or save it. Scroll through text files and multi-page PDFs directly in the viewer. On Android, choose **Share → Save to Device** to keep a copy. Export individual notes as Markdown or PDF. These exports are unencrypted.

Dementia follows your device or browser language settings and supports English and German. Text recognition runs locally. The first use downloads about 9 MB of [Tesseract language data](public/ocr-licenses.html) for English, French, German and Spanish. Subsequent scans work offline while the models are cached.

## Share a note or folder

[Build 3009](https://github.com/ebeneezer/dementia/releases/tag/build-3009) enables sharing on all four clients. To try it yourself, use two independent Dementia Cloud libraries with test data. A second browser profile works. Paired devices share one identity.

1. The recipient opens **Shared with Me** in the folder list and copies **My Contact Code**. This code starts with `D3.`. Keep device and recovery codes private.
2. The owner chooses **Share Note** or **Share Folder**, selects **Invite Someone** and pastes the contact code. The default is **View Only**. **Can Edit** covers text and formatting. A shared folder includes its subfolders and new notes.
3. The recipient accepts the invitation under **Shared with Me**. Keep an owner's device online to relay edits to the original and other recipients.

The owner can choose **Remove Access** for one person or **Stop Sharing** for everyone with direct access. Access through a shared parent folder is managed on that folder. Offline clients apply revocation when they reconnect. Previously exported copies remain with their recipients.

## Sync and recovery

Pair only your own devices. Pairing grants access to the entire library.

[Build 3010](https://github.com/ebeneezer/dementia/releases/tag/build-3010) allocates cloud storage when you first edit or share a library. Pairing uses the existing library. The preview has no fixed library count or per-library storage quota. You can work offline or configure your own S3-compatible storage.

1. In the folder view, open **Sync** on both devices.
2. On the device with your notes, choose **Add Device**. On the other device, choose **Scan Code** and scan the QR code. A manual code is available under **Without Camera**.
3. Confirm **Allow Access** on the first device. Store the recovery code separately and keep device codes private.

**Preview retention.** After **30 days** without a read or change reported by any linked device, the preview service deletes the entire cloud library, including attachments, trash and grants. Background polling does not extend the deadline. Offline activity counts when the device reconnects. Local copies remain. A recovery code cannot bring back a deleted library. If your cloud copy has expired, use **Save Local Copy as New Library …** on the device with the most complete copy.

**Back up the whole library.** Let all devices finish syncing. When the current device shows **Synced**, open **List Options → Create Backup …** and choose a password of at least 12 characters. The encrypted `.dementia` file includes folders, notes, original attachments and trash. Changes still waiting on another device are absent. Keep the password separate from the file.

**Restore a backup.** In an empty, unlinked profile, choose **List Options → Restore Backup …**. Select the file, enter its password and choose **Verify**. Review the counts before choosing **Restore**. Your restored library starts out local. A cloud recovery code cannot unlock a backup file.

## Build and test

The React and TypeScript editor is shared across platforms. The [Rust core](crates/core/src/lib.rs) runs natively in [Tauri](src-tauri/) and compiles to WebAssembly for browsers. The [sync service](server/) is separate.

Use a fresh checkout with stable Rust, Cargo, npm and Node.js 20.19+ on the 20.x line or 22.12+ on later lines.

```sh
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.131 --locked
npm ci
npm run build
npm run preview
```

Open the localhost URL printed by Vite. Load the app once before trying an offline restart. To run the Rust tests, browser interoperability checks and Chromium suite, use the following commands in an isolated checkout. The build replaces `dist/`.

```sh
npx playwright install chromium
npm test
npm run test:sharing
```

Windows x64 is in testing on [the Windows branch](https://github.com/ebeneezer/dementia/tree/ci/windows-tranche-3-5). With MSVC, the Windows SDK and WebView2, run `npm run tauri -- build --ci --bundles nsis -- --locked`. The [Windows test report](referenzen/Windows-Pruefstand.md) covers the unsigned installer, checksum and remaining device checks.

For macOS, install Xcode and run `npm run tauri -- build --bundles app`. For Android, use JDK 21, the Android SDK and NDK, and the ARM64 Rust target. The [native build guide in German](README.de.md#native-apps) includes exact commands and release checks.

## Contributing

Bug reports, translations, tests and pull requests are welcome. For a larger change, [open an issue](https://github.com/ebeneezer/dementia/issues/new) first so we can discuss the approach. Please write public issue and pull request descriptions in English when possible.

Include the build number, platform, steps to reproduce and what you expected to happen. Use synthetic examples. Keep personal notes, photos, access keys, device codes and recovery codes out of public reports and test fixtures.

Keep changes focused, include a regression test for bug fixes and describe which platforms you tested. The [architecture](ARCHITEKTUR.md), [roadmap](IMPLEMENTIERUNGSPLAN.md) and [preview test report](referenzen/Tranche-3-Pruefstand.md) are available in German.
