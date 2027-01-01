"""Atomic deployment to the existing Web app. Caller holds artifacts/.publish.lock."""
import ctypes
import hashlib
import os
import re
import shutil
import ssl
import subprocess
import urllib.request
from pathlib import Path


def exchange(a, b):
    # Both files stay accessible during the exchange. Retain the old copy
    # until all HTTPS responses and checksums have been checked.
    if ctypes.CDLL(None, use_errno=True).renameat2(-100, os.fsencode(a), -100, os.fsencode(b), 2):
        raise OSError(ctypes.get_errno(), 'renameat2')


def install(release, tmp, build, web, files, packages=None):
    packages = packages or {}
    base = 'https://dev.ts.mraus.de:4174/'
    tls = ssl.create_default_context(cafile=str(Path.home()/'.local/state/dementia/preview/dev.ts.mraus.de.pem'))
    shutil.copytree(web, tmp/'dist')
    # Already running tabs may still need lazy modules from their old build.
    for f in Path('dist/assets').iterdir():
        target = tmp/'dist/assets'/f.name
        if not target.exists() and f.is_file() and not f.is_symlink() and re.fullmatch(r'[\w.-]+-[\w-]{8}\.(?:m?js|css|wasm)',f.name):
            shutil.copyfile(f,target)
    for name,src in packages.items():
        shutil.copyfile(src,tmp/name)
    changed = []
    try:
        for name in [*packages, 'dist']:
            path = Path('dist') if name == 'dist' else Path('artifacts') / name
            exchange(tmp/name,path)
            changed.append((tmp/name,path))
        with (release/('downloads.log' if packages else 'web-live.log')).open('w') as log:
            for name,path in {'':web/'index.html',**files,**packages}.items():
                with urllib.request.urlopen(base+name,context=tls,timeout=30) as resp:
                    if resp.status != 200 or resp.geturl() != base+name:
                        raise RuntimeError('Unexpected response for '+name)
                    digest = hashlib.sha256(resp.read()).hexdigest()
                    if digest != hashlib.sha256(path.read_bytes()).hexdigest():
                        raise RuntimeError('Abweichende Datei '+name)
                    print(digest,base+name,file=log)
        subprocess.run(['node', 'tests/web-live.mjs', str(build)], check=True)
    except BaseException:
        for source,target in reversed(changed):
            exchange(source,target)
        raise
