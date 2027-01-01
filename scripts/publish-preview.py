"""Publish a verified preview on Dev and GitHub. See README.md."""
import argparse
import fcntl
import hashlib
import json
import os
import plistlib
import re
import subprocess
import tempfile
import zipfile
from pathlib import Path
import github_preview
import publish_downloads
import web_preview


def check(ok, message):
    if not ok:
        raise RuntimeError(message)


def sha(data):
    return hashlib.sha256(data).hexdigest()


os.umask(0o077)
lock = open('artifacts/.publish.lock', 'a')
fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('release', type=Path)
parser.add_argument('--windows', action='store_true', help='Include the tested Windows preview on GitHub')
args = parser.parse_args()
release = args.release
windows = release/'windows'/'Dementia-Windows-x64.exe' if args.windows else None
version = json.loads(Path('src-tauri/tauri.conf.json').read_text())['version']
major, minor, patch = map(int, version.split('.'))
build = major * 1000000 + minor * 1000 + patch
check(release.name.endswith('-Build-' + str(build)), 'Falsches Versionsverzeichnis')
web = release/'web'
mac = release/f'Dementia-{version}-Mac.zip'
apk = release/f'Dementia-{version}-arm64-debug.apk'
archive = release/f'Dementia-{version}-Web.zip'
app_id = 'io.github.ebeneezer.dementia'
tools = Path(os.environ['ANDROID_HOME'])/'build-tools/36.0.0'
signer = lambda path: re.search(r'Signer #1 certificate SHA-256 digest: (\w+)',
    subprocess.check_output([tools/'apksigner', 'verify', '--print-certs', path], text=True)).group(1)
info = subprocess.check_output([tools/'aapt', 'dump', 'badging', apk], text=True)
check(f"name='{app_id}' versionCode='{build}' versionName='{version}'" in info and
      "native-code: 'arm64-v8a'" in info, 'APK-Version')
check(signer(apk) == signer('artifacts/Dementia.apk'), 'Geänderte APK-Signatur')
# The browser tests cannot detect crashes before Android creates its WebView.
proof = release/'android-start.json'
check(proof.is_file(), 'APK-Update und Neustart zuerst mit tests/android-start.mjs prüfen')
android = json.loads(proof.read_text())
check(android.get('sha256') == sha(apk.read_bytes()) and android.get('build') == build and
      android.get('starts') == 2 and 0 < android.get('previous', 0) < build,
      'Kein passender Android-Starttest für dieses APK')
if build >= 4002:
    check(android.get('nativeLock') is True, 'Nativen Sperrdialog im installierten APK prüfen')
if build >= 3006:
    check(all(android.get(k) is True for k in ('gallery', 'ocr', 'cameraRetry')),
          'Android-Galerie, Kameraneustart und Texterkennung vor der Freigabe prüfen')
with zipfile.ZipFile(apk) as z:
    binary = z.read('lib/arm64-v8a/libdementia_app.so')
    check(all(f.name.encode() in binary for f in (web/'assets').iterdir()), 'APK-Webdateien')
with zipfile.ZipFile(mac) as z:
    p = plistlib.loads(z.read('Dementia.app/Contents/Info.plist'))
    check(p['CFBundleIdentifier'] == app_id and p['CFBundleShortVersionString'] == version, 'Mac-Version')
    binary = z.read('Dementia.app/Contents/MacOS/' + p['CFBundleExecutable'])
    log = (release/'mac-build.log').read_text()
    if build >= 3006:
        check('Mac-Signatur für Kamera und Audioeingang geprüft.' in log, 'Mac-Aufnahmerechte fehlen')
    check(sha(mac.read_bytes())+'  artifacts/Dementia-Mac.zip' in log, 'Mac-Prüfsumme')
    check(any(name.encode() in binary for name in re.findall(r'dist/assets/(index-[\w-]+\.js)', log)), 'Mac-Webdateien')
files = publish_downloads.web_archive(web, archive, build)
downloads = [mac, archive, apk]
if windows:
    downloads.append(windows)
(release/'SHA256SUMS').write_text(''.join(f'{sha(f.read_bytes())}  {f.relative_to(release)}\n' for f in downloads))
# Only the files swapped into place must share the live filesystem.
with tempfile.TemporaryDirectory(dir='artifacts') as directory, tempfile.TemporaryDirectory() as upload:
    tmp = Path(directory)
    github = github_preview.prepare(Path(upload)/'github', build, version, log, mac, apk, archive, windows)
    web_preview.install(release, tmp, build, web, files, {'Dementia-Mac.zip': mac, 'Dementia.apk': apk})
    github_preview.publish(*github)
    packages = {'android': apk, 'mac': mac, 'web': archive}
    if windows:
        packages['windows'] = windows
    publish_downloads.publish(build, packages)
print('Build',build,'über HTTPS geprüft,',len(files),'Webdateien sowie Startseite, Mac-ZIP und Android-APK')
