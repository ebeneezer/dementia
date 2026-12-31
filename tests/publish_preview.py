"""Offline checks for the combined GitHub preview. Run with python3 -B tests/publish_preview.py."""
import hashlib
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import github_preview as github


class WindowsPreview(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.file = Path(directory.name) / 'Dementia-Windows-x64.exe'
        self.file.write_bytes(b'installer fixture')
        self.run = dict(path='.github/workflows/windows.yml', head_branch='ci/windows-tranche-3-5',
                        conclusion='success', head_sha='win')
        self.release = dict(draft=False, prerelease=True, name='Dementia 0.3.8 · Windows x64 preview',
                            body='<!-- windows-run:54:2 -->',
                            assets=[dict(name=self.file.name, state='uploaded',
                                         digest='sha256:' + hashlib.sha256(self.file.read_bytes()).hexdigest())])
        responses = {'/releases/tags/windows-preview': self.release,
                     '/actions/runs/54/attempts/2': self.run,
                     '/git/ref/tags/windows-preview': {'object': {'sha': 'win'}}}
        self.enterContext(patch.object(github, 'api', side_effect=responses.__getitem__))
        self.command = self.enterContext(patch.object(github.subprocess, 'run'))

    def verify(self):
        github.verify_windows(self.file, '0.3.8', 'common')

    def test_matching_installer(self):
        self.verify()
        self.command.assert_called_once_with(['git', 'merge-base', '--is-ancestor', 'common', 'win'], check=True)

    def test_different_build_or_failed_run(self):
        for target, key, value in [(self.release, 'name', 'older'), (self.release, 'draft', True),
                                   (self.run, 'conclusion', 'failure'), (self.run, 'head_sha', 'old'),
                                   (self.run, 'head_branch', 'other')]:
            with self.subTest(key=key), patch.dict(target, {key: value}), self.assertRaises(RuntimeError):
                self.verify()
        self.command.assert_not_called()

    def test_missing_common_commit(self):
        self.command.side_effect = subprocess.CalledProcessError(1, 'merge-base')
        with self.assertRaises(subprocess.CalledProcessError):
            self.verify()

    def test_replaced_installer(self):
        self.file.write_bytes(b'other')
        with self.assertRaises(RuntimeError):
            self.verify()


if __name__ == '__main__':
    unittest.main()
