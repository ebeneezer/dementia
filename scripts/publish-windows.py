"""Publish the tested x64 installer without changing the three-platform Latest release."""
import hashlib
import os
from pathlib import Path
import re
import subprocess
import tempfile

from github_preview import REPO, api

TAG = 'windows-preview'
FILE = 'Dementia-Windows-x64.exe'
BASE = f'https://github.com/{REPO}'
URL = f'{BASE}/releases/download/{TAG}'


def prepare(folder):
    installer, = folder.glob('Dementia_*_x64-setup.exe')
    version = re.fullmatch(r'Dementia_([0-9]+\.[0-9]+\.[0-9]+)_x64-setup\.exe', installer.name)[1]
    digest = hashlib.sha256(installer.read_bytes()).hexdigest()
    if (folder/'SHA256SUMS').read_text().strip() != f'{digest}  {installer.name}':
        raise ValueError('Windows installer checksum mismatch')
    installer.rename(folder/FILE)
    (folder/'SHA256SUMS').write_text(f'{digest}  {FILE}\n')
    return version


def rename(asset, name):
    api(f"/releases/assets/{asset['id']}", '--method', 'PATCH', '-f', f'name={name}')


def publish(folder, version, run, attempt, commit):
    release = api(f'/releases/tags/{TAG}')
    if release['draft'] or not release['prerelease'] or release['tag_name'] != TAG:
        raise ValueError('Expected the dedicated Windows prerelease')
    previous = re.search(r'<!-- windows-run:(\d+):(\d+) -->', release['body'])
    if (run, attempt) <= tuple(map(int, previous.groups())):
        print('The current Windows preview is already up to date.')
        return

    # Stage and verify both assets before replacing any working link.
    names = ('SHA256SUMS', FILE)
    current = {a['name']: a for a in release['assets']}
    suffix = f'.{run}-{attempt}'
    for name in names:
        (folder/name).rename(folder/(name+suffix))
    subprocess.run(['gh', 'release', 'upload', TAG, '-R', REPO,
                    *(folder/(name+suffix) for name in names)], check=True)
    assets = {a['name']: a for a in api(f'/releases/tags/{TAG}')['assets']}
    for name in names:
        staged = assets[name+suffix]
        digest = hashlib.sha256((folder/(name+suffix)).read_bytes()).hexdigest()
        if staged['state'] != 'uploaded' or staged['digest'] != 'sha256:'+digest:
            raise ValueError('Windows upload verification failed')

    body = (f'[Download Dementia for Windows x64]({URL}/{FILE}) · [SHA-256]({URL}/SHA256SUMS)\n\n'
            'Unsigned preview installer. Use test data. Requires WebView2.\n\n'
            f'[Windows build and installation tests]({BASE}/actions/runs/{run}) · '
            f'[Source]({BASE}/commit/{commit})\n\n<!-- windows-run:{run}:{attempt} -->')
    undo = []
    try:
        for name in names:
            rename(current[name], name+'.prior'+suffix)
            undo.append((current[name], name))
            rename(assets[name+suffix], name)
            undo.append((assets[name+suffix], name+suffix))
        api(f"/releases/{release['id']}", '--method', 'PATCH', '-f', 'make_latest=false',
            '-f', f'name=Dementia {version} · Windows x64 preview', '-f', f'body={body}')
    except Exception:
        for asset, name in reversed(undo):
            rename(asset, name)
        raise
    for name in names:
        subprocess.run(['gh', 'api', '--method', 'DELETE',
                        f"repos/{REPO}/releases/assets/{current[name]['id']}"], check=True)
    api(f'/git/refs/tags/{TAG}', '--method', 'PATCH', '-f', f'sha={commit}', '-F', 'force=false')
    print(f'{URL}/{FILE}')


if __name__ == '__main__':
    if os.environ['GITHUB_REPOSITORY'] != REPO or os.environ['GITHUB_REF'] != 'refs/heads/ci/windows-tranche-3-5':
        raise ValueError('Wrong Windows publication branch')
    run = int(os.environ['GITHUB_RUN_ID'])
    with tempfile.TemporaryDirectory() as directory:
        folder = Path(directory)
        subprocess.run(['gh', 'run', 'download', str(run), '-R', REPO,
                        '-n', 'Dementia-Windows-x64', '-D', folder], check=True)
        publish(folder, prepare(folder), run, int(os.environ['GITHUB_RUN_ATTEMPT']), os.environ['GITHUB_SHA'])
