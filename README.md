<img src="assets/Dementia-App-Icon-Transparent-1024.png" width="92" alt="Dementia app icon">

# Dementia

Dementia is a free, offline-first notes app for **macOS, Windows, Android, iOS and the web**. Write on one device, add a photo or scan from another, and keep editing when you lose your connection. Each device keeps a local copy. Linked devices sync changes with end-to-end encryption.

[Deutsche Anleitung](README.de.md) · [Latest builds](https://ebeneezer.github.io/dementia/) · [Report an issue](https://github.com/ebeneezer/dementia/issues) · [Contribute](#contributing)

## Try the preview

**[Download Dementia for Android, iOS, Mac, Windows and the web](https://ebeneezer.github.io/dementia/)**

Bookmark this page in your regular browser. It always lists the latest verified build for each platform. The build number appears on the page and in the filename. Downloads come directly from GitHub without signing in. The page refreshes when you return to it. Each build covers Android, iOS, macOS, Windows and Web. Versions may differ briefly while platform tests finish.

Use test data and keep your local data and keys when upgrading. Install the Android ARM64 preview over the previous version. The unsigned iPhone and iPad IPA requires iOS or iPadOS 18 or later and a matching Apple signing identity and provisioning profile. The Apple Silicon app is ad hoc signed and has not been notarized. The unsigned Windows x64 installer requires WebView2. Serve the extracted web archive at the root of an HTTPS site or on localhost and keep the same browser profile and origin after upgrades.

## Working with notes

**Dementia** opens system verification automatically for [note and folder locks](referenzen/Sperren-4003.md) on supported devices. Keep the generated lock code separate from the device. It covers all locks created with biometrics on that device. With system verification off, choose an independent password of at least 12 characters. Neither passwords nor lock codes can be reset. Unlocking a folder leaves independently locked notes closed. Use a separate test library and update every linked device first. Build 3010 cannot read locked entries.

- **Choose how to unlock notes and folders.** Open **List Options (…)** above the notes list. Face ID, Touch ID, Windows Hello or biometrics are on by default in the installed app. In a Mac browser with WebAuthn, **Use Touch ID on this device** is on by default unless you previously disabled it. Other browsers offer **Use Passkey on this device**. The browser manages the passkey and the system prompt. The setting applies to every note and folder on this device. While it is on, cancelling or failing a check leaves the item locked without a password prompt. On macOS 12 or later, press Escape or click outside the Touch ID prompt to dismiss it. Turn off system verification to enter an existing password or recovery code. This keeps your device credentials for later use.
- **Update all linked devices to build 5003 or later before locking or unlocking.** Earlier clients cannot read the new title field. Folder names and the first line of note text remain visible up to 256 characters. Put confidential details below the title. Titles of older locked items appear after the first successful unlock.
- **Lock a note or folder.** Locking a note keeps its folder selected. Locking a subfolder hides its contents, including the titles of items inside it, and keeps that subfolder selected. In both cases the parent folders stay open. To close every open lock on this device, choose **Lock Now** in **List Options**.
- **Browse folders on the web.** In a wide browser window, use the arrow above the note list to switch to folders. Choose **All Notes** to see notes from across your folders. Select **Pin Folder Sidebar** to keep both lists visible. The browser remembers this setting.
- **Write and organize.** Mix formatted text, checklists, tables and attachments in one note. Filter folders by their contents, open a folder to see matching notes in its subfolders, then clear the search to see everything again.
- **Drop files at the cursor.** Place the cursor in a note or table cell. Drag one or more files onto the note, anywhere inside the gold outline. The files appear together at the cursor. Undo removes the group in one step. Audio clips show a play symbol and supported videos show a still frame in both the note and the note list.
- **Add a photo from your phone.** Open the same note on a linked phone, place the cursor and tap the paperclip. Choose **Take Photo** or **Choose Photo or Video**. The attachment appears on your other devices after sync. You can also insert a photo into a table cell.
- **Use the Mac camera.** Choose **Take Photo** or **Record Video** from the paperclip menu. The preview opens beside the paperclip and uses the built-in camera even when a USB webcam is connected. Choose **Retake** or **Insert**. Press Escape or click outside the preview to cancel. You can still attach existing files on a Mac without a built-in camera.
- **Scan paper.** Choose **Scan Document**, adjust the corners and combine pages into a PDF. Use **Scan Text** to recognize printed text, correct it and insert it at the cursor.
- **Select an attachment.** A vertical toolbar appears beside its yellow outline. Preview, rename, save, share where supported, or remove the attachment. Rotate images and PDFs in the note without changing the original. Update all linked devices to build 5010 or later before rotating. Older versions cannot read notes with saved rotations.
- **Resize a preview in the note.** Use the diagonal arrows to switch one image, PDF or video poster between small and large. Reopening the note restores the default size. The eye opens the detailed viewer.
- **Export a note.** Choose Markdown or PDF. These exports are unencrypted.
- **Empty Trash.** Clear any search, open **Trash** and choose **Empty**. Check the number of notes and folders, including subfolders, before selecting **Delete Permanently**. Locked items and their parent folders stay in Trash.

Dementia follows your device or browser language settings and supports English and German. Text recognition runs locally. The first use downloads about 9 MB of [Tesseract language data](public/ocr-licenses.html) for English, French, German and Spanish. Subsequent scans work offline while the models are cached.

## Import Microsoft OneNote

On Mac, iPhone, iPad, Android, Windows or the web, open a note list and choose **List Options (…) → Import Notes … → Open Files …**.

If OneDrive supplied a ZIP, unzip it first. Select the section files (`.one`) together. Press **⌘A** on Mac or **Ctrl+A** on Windows to select all files in the current folder. Dementia skips the table of contents (`.onetoc2`). In the combined preview, choose **Back** to change the section selection. You can also open a notebook package (`.onepkg`) directly.

Choose one destination for all sections. To keep them separate, name a new top-level folder (default **OneNote**). You can also select an existing private destination or choose **Top Level**. Check any warnings before importing. A repeat import skips existing copies even if you changed the destination. Retry missing attachments or reopen the source after a restart. The preview supports up to 256 MB per package (including its uncompressed contents) and 128 MB per attachment. The 256 MB limit also applies to standalone sections on Android, iOS and the web.

**Sign in with Microsoft** is available on Windows and macOS. It requires your own public [Entra desktop application ID](https://learn.microsoft.com/en-us/entra/identity-platform/scenario-desktop-app-configuration), a mobile and desktop redirect URI of `http://localhost` and delegated [Notes.Read](https://learn.microsoft.com/en-us/graph/api/page-get?view=graph-rest-1.0). Optionally set `VITE_ONENOTE_CLIENT_ID` at build time. Local files work without sign-in.

**Web-only OneNote access** · For a readable `.one` file, choose **Open Files …**. For a password-protected section, select the lock message in [OneNote for the web](https://support.microsoft.com/en-us/onenote/onenote-for-web-help-and-learning/unlock-password-protected-sections-in-onenote-for-the-web) and enter the password there. This unlocks the browser view temporarily. Dementia cannot import encrypted sections directly. You can copy visible content one page at a time into new notes. Download [embedded files](https://learn.microsoft.com/en-us/office365/servicedescriptions/office-online-service-description/onenote-online) and add them separately. Check the formatting and lock the copies in Dementia.

**Password-protected sections** require an export without the section password. Unlocking a section in OneNote is temporary. On Mac, unlock the section, then [Control-click its tab → Password Protection → Remove Password](https://support.microsoft.com/en-us/onenote/onenote-for-mac-help-and-learning/protect-notes-with-a-password-in-onenote-for-mac). This also removes the section protection on OneDrive. Check who can access the notebook first. Wait for sync, download a fresh export and restore the password in OneNote. After importing, use **Lock** on the folder in Dementia. Delete unprotected exports, including the ZIP.

To keep the original section protected, unlock it and [copy the selected pages together into a temporary section in a private notebook](https://support.microsoft.com/en-us/onenote/onenote-for-mac-help-and-learning/move-or-copy-notes-in-onenote-for-mac). Those copies sync without a section password. Remove the temporary section and export afterward.

Dementia uses [onenote_parser 2.1.1 and macros (source)](https://github.com/msiemens/onenote.rs/tree/10dc1644ebfb12d057bbe8a47513e0757cf05e8b) with a [patch for missing outline timestamps](public/onenote-source.txt) under [MPL 2.0](https://www.mozilla.org/MPL/2.0/).

## Apple Notes, Obsidian and other sources

Select the source in **List Options (…) → Import Notes … → Source**. The built-in [Obsidian Importer](https://github.com/obsidianmd/obsidian-importer) works without installing Obsidian or creating an account.

- **Apple Notes** is available in the Mac app. Let iCloud download notes and attachments to your Mac first. Choose **Open Apple Notes …** and confirm the suggested `group.com.apple.notes` folder. Dementia reads the local data, skipping locked notes. No Apple data export is needed.
- **Obsidian / Markdown** accepts a folder with notes and attachments or individual files. On devices without folder selection, use a ZIP archive.
- **Evernote** reads ENEX files. Other sources include Google Keep, Notion, Bear, Apple Journal, Samsung Notes, Logseq, Roam Research, TextBundle, Tomboy/Gnote, CSV and HTML.

Check the preview, choose a destination and select **Import**. The file converters run locally. Each selection is limited to 256 MB including decompressed data and 10,000 files. Keep the originals until you have checked your copies and attachments.

Use the mouse to drag notes and folders onto a destination folder. Hover over a collapsed folder to expand it. Drag a subfolder onto **Top Level** to move it back to the root.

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

For iOS, use Xcode 26 and XcodeGen on Apple Silicon. See the [iPhone and iPad build steps](README.de.md#iphone-und-ipad). For macOS, install Xcode and run `npm run tauri -- build --bundles app`. For Android, use JDK 21, the Android SDK and NDK, and the ARM64 Rust target. The [native build guide in German](README.de.md#native-apps) includes exact commands and release checks.

## Contributing

Bug reports, translations, tests and pull requests are welcome. For a larger change, [open an issue](https://github.com/ebeneezer/dementia/issues/new) first so we can discuss the approach. Please write public issue and pull request descriptions in English when possible.

Include the build number, platform, steps to reproduce and what you expected to happen. Use synthetic examples. Keep personal notes, photos, access keys, device codes and recovery codes out of public reports and test fixtures.

Keep changes focused, include a regression test for bug fixes and describe which platforms you tested. The [architecture](ARCHITEKTUR.md), [roadmap](IMPLEMENTIERUNGSPLAN.md) and [preview test report](referenzen/Tranche-3-Pruefstand.md) are available in German.
