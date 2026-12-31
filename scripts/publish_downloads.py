"""Publish verified, build-numbered packages to the permanent download page."""
import argparse
import base64
import hashlib
import json
import os
import plistlib
import zipfile
from pathlib import Path
import re
import shutil
import subprocess as sp
import tempfile
import time

from github_preview import REPO, REPO_ID, api, verify_windows

PAGE = 'https://ebeneezer.github.io/dementia/'
DATA = PAGE+'builds.json'
URL = f'https://github.com/{REPO}/releases/download/builds/'
MANIFEST = '/contents/builds.json'
SUFFIX = {'android': '.apk', 'mac': '-Mac.zip', 'windows': '-Windows-x64.exe', 'web': '-Web.zip'}


def require(ok, message):
    if not ok:
        raise RuntimeError(message)


def fetch(url):
    return sp.check_output(['curl', '-q', '--proto', '=https', '--proto-redir', '=https',
                            '-fsSL', '--retry', '3', '--retry-all-errors', '--max-time', '90', url])


def candidate(key, build, path):
    return dict(build=build, name=f'Dementia-{build}{SUFFIX[key]}', size=path.stat().st_size,
                sha256=hashlib.sha256(path.read_bytes()).hexdigest())


def merge(current, updates):
    require(set(current) == set(SUFFIX), 'Incomplete build list')
    result = current.copy()
    for key, entry in updates.items():
        previous = current[key]
        if entry['build'] < previous['build']:
            continue  # Another platform may finish an older release later.
        if entry['build'] == previous['build']:
            require(entry == previous, 'Build already used for a different file')
        result[key] = entry
    return result


def read_manifest():
    data = api(MANIFEST + '?ref=gh-pages')
    return data['sha'], json.loads(base64.b64decode(data['content']))


def promote(updates):
    # Compare-and-swap only the JSON. Parallel jobs must not discard one another.
    for attempt in range(5):
        sha, previous = read_manifest()
        merged = merge(previous, updates)
        if merged == previous:
            break
        encoded = base64.b64encode((json.dumps(merged, indent=2)+'\n').encode()).decode()
        try:
            api(MANIFEST, '--method', 'PUT', '-f', 'branch=gh-pages', '-f', 'sha='+sha,
                '-f', 'content='+encoded, '-f', 'message=Update verified downloads for '+', '.join(updates))
            break
        except sp.CalledProcessError:
            if attempt == 4 or read_manifest()[0] == sha:
                raise
            time.sleep(1)
    for _ in range(60):
        visible = json.loads(fetch(DATA+'?v='+str(time.time_ns())))
        if merge(visible, updates) == visible:
            print(PAGE, {k: v['build'] for k, v in visible.items()})
            return
        time.sleep(2)
    raise RuntimeError('Download page has not received the new builds')


def publish(build, paths):
    require(api('')['id'] == REPO_ID, 'Unexpected repository')
    release = api('/releases/tags/builds')
    require(release['tag_name'] == 'builds' and release['prerelease'] and not release['draft'],
            'Expected the separate public download area')
    updates = {key: candidate(key, build, path) for key, path in paths.items()}
    _, previous = read_manifest()
    merged = merge(previous, updates)
    assets = {a['name']: a for a in release['assets']}
    with tempfile.TemporaryDirectory() as directory:
        missing = []
        for key, entry in updates.items():
            if entry != merged[key]:
                continue
            if entry['name'] not in assets:
                dest = Path(directory)/entry['name']
                shutil.copyfile(paths[key], dest)
                missing.append(dest)
        if missing:
            sp.run(['gh','release','upload','builds','-R',REPO,*missing], check=True)
            assets = {a['name']: a for a in api('/releases/tags/builds')['assets']}
    for key, entry in updates.items():
        if entry != merged[key]:
            continue
        name = entry['name']
        asset = assets[name]
        require(asset['state'] == 'uploaded' and asset['digest'] == 'sha256:'+entry['sha256']
                and asset['size'] == entry['size'], 'Unexpected GitHub file '+name)
        require(fetch(URL+name) == paths[key].read_bytes(), 'Download mismatch '+name)
        print(name, 'verified')
    promote(updates)


def android(apk, run_id):
    # Allow Android to ship immediately after the installed upgrade test.
    run = api(f'/actions/runs/{run_id}')
    require(run['path'] == '.github/workflows/android-start.yml' and run['conclusion'] == 'success'
            and run['head_branch'] == 'ci/macos-tranche-1-5' and run['event'] == 'push'
            and run['head_repository']['id'] == REPO_ID, 'Missing trusted Android run')
    with tempfile.TemporaryDirectory() as directory:
        sp.run(['gh', 'run', 'download', str(run_id), '-R', REPO, '-n', 'android-start',
                '-D', directory], check=True)
        proof = json.loads((Path(directory)/'android-start.json').read_text())
    build = proof['build']
    require(build >= 4002 and 0 < proof['previous'] < build and proof['starts'] == 2 and
            all(proof.get(k) is True for k in ('nativeLock','gallery','ocr','cameraRetry')) and
            proof['sha256'] == hashlib.sha256(apk.read_bytes()).hexdigest(), 'Android proof mismatch')
    tools = Path(os.environ['ANDROID_HOME'])/'build-tools/36.0.0'
    info = sp.check_output([tools/'aapt', 'dump', 'badging', apk], text=True)
    require(f"name='io.github.ebeneezer.dementia' versionCode='{build}'" in info and
            "native-code: 'arm64-v8a'" in info, 'Wrong APK')
    def certificate(path):
        result = sp.check_output([tools/'apksigner','verify','--print-certs',path],text=True)
        return re.search(r'Signer #1 certificate SHA-256 digest: (\w+)',result)[1]
    require(certificate(apk) == certificate('artifacts/Dementia.apk'), 'Different signer')
    publish(build, {'android': apk})


def number(version):
    major, minor, patch = map(int, version.split('.'))
    return major * 1_000_000 + minor * 1_000 + patch


def mac(run_id):
    run = api(f'/actions/runs/{run_id}')
    require(run['path'] == '.github/workflows/macos.yml' and run['conclusion'] == 'success'
            and run['head_branch'] == 'ci/macos-tranche-1-5' and run['event'] in ('push','workflow_dispatch')
            and run['head_repository']['id'] == REPO_ID, 'Missing trusted Mac run')
    with tempfile.TemporaryDirectory() as directory:
        sp.run(['gh','run','download',str(run_id),'-R',REPO,'-n','Dementia-Mac',
                '-D',directory], check=True)
        path = Path(directory)/'Dementia-Mac.zip'
        with zipfile.ZipFile(path) as z:
            info = plistlib.loads(z.read('Dementia.app/Contents/Info.plist'))
        require(info['CFBundleIdentifier'] == 'io.github.ebeneezer.dementia', 'Wrong bundle')
        job, = [j for j in api(f'/actions/runs/{run_id}/jobs')['jobs'] if j['name'] == 'mac']
        log = sp.check_output(['gh','api',f"repos/{REPO}/actions/jobs/{job['id']}/logs"], text=True)
        require(hashlib.sha256(path.read_bytes()).hexdigest()+'  artifacts/Dementia-Mac.zip' in log
                and 'Zweiter Start mit demselben lokalen Bestand' in log
                and 'Mac-Signatur für Kamera und Audioeingang geprüft.' in log, 'Mac proof mismatch')
        publish(number(info['CFBundleShortVersionString']), {'mac': path})


def windows():
    preview = api('/releases/tags/windows-preview')
    version = re.fullmatch(r'Dementia ([0-9]+\.[0-9]+\.[0-9]+) · Windows x64 preview',preview['name'])[1]
    commit = api('/git/ref/tags/windows-preview')['object']['sha']
    with tempfile.TemporaryDirectory() as directory:
        path = Path(directory)/'Dementia-Windows-x64.exe'
        path.write_bytes(fetch(f'https://github.com/{REPO}/releases/download/windows-preview/{path.name}'))
        verify_windows(path,version,commit)
        publish(number(version), {'windows': path})


def web_archive(web, archive, build):
    html = (web/'index.html').read_text()
    js = web/re.search(r'src="/(assets/index-[\w-]+\.js)"', html)[1]
    require(f'`Build `,`{build}`' in js.read_text(), 'Web build number mismatch')
    files = {p.relative_to(web).as_posix():p for p in web.rglob('*') if p.is_file()}
    assets = json.loads(re.search(r'^const assets = (.+)$', (web/'sw.js').read_text(), re.M)[1])
    require(set(assets) == {'/'+f for f in files if f!='sw.js'} and
            not any(p.is_symlink() for p in files.values()), 'Invalid offline file list')
    with zipfile.ZipFile(archive, 'w', compression=zipfile.ZIP_DEFLATED) as z:
        for name,path in sorted(files.items()):
            z.write(path,name)
    return files


def web(directory):
    build = int(re.search(r'-Build-(\d+)$',directory.name)[1])
    previous = api('/releases/latest')['tag_name']
    require(re.fullmatch(r'build-[0-9]+',previous) and int(previous[6:]) < build,
            'Use the shared release flow for an already released build')
    with tempfile.TemporaryDirectory() as temp:
        old = Path(temp)/('Build-'+previous[6:])/'web'
        data = fetch(f'https://github.com/{REPO}/releases/download/{previous}/Dementia-Web.zip')
        path = Path(temp)/'previous.zip'
        path.write_bytes(data)
        with zipfile.ZipFile(path) as z:
            z.extractall(old)
        archive = Path(temp)/'Dementia-Web.zip'
        web_archive(directory/'web',archive,build)
        sp.run(['node','tests/upgrade.mjs',old,directory/'web'],check=True)
        publish(build, {'web': archive})


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument('--android-run', type=int)
    source.add_argument('--mac-run', type=int)
    source.add_argument('--windows', action='store_true')
    source.add_argument('--web', type=Path, metavar='BUILD_DIRECTORY')
    parser.add_argument('apk', type=Path, nargs='?')
    args = parser.parse_args()
    if bool(args.apk) != bool(args.android_run):
        parser.error('Only --android-run takes an APK path')
    if args.android_run:
        android(args.apk, args.android_run)
    elif args.mac_run:
        mac(args.mac_run)
    elif args.windows:
        windows()
    else:
        web(args.web)
