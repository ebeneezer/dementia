"""Keep the three public /releases/latest/download/ links on the same build."""
import hashlib
import json
import re
import shutil
import subprocess


REPO = 'ebeneezer/dementia'
REPO_ID = 1516479781


def api(path, *args):
    return json.loads(subprocess.check_output(
        ['gh', 'api', 'repos/' + REPO + path, *args], text=True))


def verify(release, expected):
    files = {f['name']: f.get('digest') for f in release['assets'] if f['state'] == 'uploaded'}
    if files != expected:
        raise RuntimeError('Unvollständige oder abweichende GitHub-Pakete')


def prepare(directory, build, version, log, mac, apk, web):
    match = re.search(r'git log -1 --format=%H[^\n]*\n[^\n]*?\b([0-9a-f]{40})\b', log)
    repo = api('')
    if not match or repo.get('id') != REPO_ID or repo.get('full_name') != REPO or repo.get('visibility') != 'public':
        raise RuntimeError('Mac-Commit oder öffentliches Ziel-Repository nicht bestätigt')
    commit = match[1]
    tag = f'build-{build}'
    latest = api('/releases/latest')
    last = re.fullmatch(r'build-(\d+)', latest['tag_name'])
    if not last or int(last[1]) > build:
        raise RuntimeError('Aktueller GitHub-Release darf nicht zurückgesetzt werden')

    directory.mkdir()
    files = {'Dementia-Mac.zip': mac, 'Dementia-Web.zip': web, 'Dementia.apk': apk}
    for name, source in files.items():
        shutil.copyfile(source, directory/name)
    checksums = {name: hashlib.sha256((directory/name).read_bytes()).hexdigest() for name in files}
    sums = directory/'SHA256SUMS'
    sums.write_text(''.join(f'{digest}  {name}\n' for name, digest in checksums.items()))
    checksums[sums.name] = hashlib.sha256(sums.read_bytes()).hexdigest()
    expected = {name: 'sha256:' + digest for name, digest in checksums.items()}

    release = next((r for r in api('/releases?per_page=100') if r['tag_name'] == tag), None)
    if release is None:
        release = api('/releases', '-f', 'tag_name=' + tag, '-f', 'target_commitish=' + commit,
                      '-F', 'draft=true', '-f', f'name=Dementia {version} · Preview build {build}',
                      '-f', 'body=Preview for macOS (Apple Silicon), Android (ARM64) and the web. '
                      'Update all your devices and keep your local data and keys. '
                      'Please use test data during the preview.')
    if release['target_commitish'] != commit or release['prerelease']:
        raise RuntimeError('GitHub-Release gehört nicht zu diesem Programmstand')
    if release['draft']:
        present = {f['name'] for f in release['assets']}
        missing = [directory/name for name in expected if name not in present]
        if missing:
            subprocess.run(['gh', 'release', 'upload', tag, '-R', REPO, *missing], check=True)
            release = api(f"/releases/{release['id']}")
    verify(release, expected)
    return release, expected


def publish(release, expected):
    # A bad upload or a failed Dev check must leave the previous links intact.
    if release['draft']:
        api(f"/releases/{release['id']}", '--method', 'PATCH', '-F', 'draft=false',
            '-f', 'make_latest=true')
    current = api('/releases/latest')
    if current['id'] != release['id']:
        raise RuntimeError('GitHub verweist noch auf einen anderen Build')
    verify(current, expected)
    print('GitHub-Downloads geprüft', current['html_url'])
