"""Offline regression checks for independent platform releases."""
import base64
import contextlib
import io
import json
import plistlib
import struct
import sys
import tempfile
import urllib.response
import zipfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'scripts'))
import publish_downloads as downloads
import web_preview


def manifest(build):
    return {key: {'build': build, 'name': f'Dementia-{build}{suffix}',
                  'size': 25, 'sha256': 'a'*64} for key, suffix in downloads.SUFFIX.items()}


class WebDeploymentTests(unittest.TestCase):
    def setUp(self):
        root = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(contextlib.chdir(root))
        Path('artifacts').mkdir()
        Path('dist/assets').mkdir(parents=True)
        Path('dist/index.html').write_bytes(b'old')
        Path('dist/assets/lazy-12345678.js').write_bytes(b'old module')
        self.release = Path('Test-Build-5002')
        self.release.mkdir()
        self.archive = self.release/'web.zip'
        with zipfile.ZipFile(self.archive, 'w') as z:
            z.writestr('index.html', b'new')
            z.writestr('assets/index-87654321.js', b'script')
            z.writestr('sw.js', b'new worker')
        self.record = downloads.candidate('web', 5002, self.archive)
        self.enterContext(patch.object(downloads,'read_manifest',return_value=('sha',{'web':self.record})))
        self.fetch = self.enterContext(patch.object(downloads,'fetch',return_value=json.dumps({'web':self.record})))
        self.enterContext(patch.object(web_preview.ssl,'create_default_context'))
        self.probe = self.enterContext(patch.object(web_preview.subprocess,'run'))
        self.serve = self.enterContext(patch.object(web_preview.urllib.request,'urlopen',side_effect=self.response))

    def response(self, url, **kwargs):
        name = url.split(':4174/')[1] or 'index.html'
        data = (Path('dist')/name).read_bytes()
        return urllib.response.addinfourl(io.BytesIO(data), {}, url, 200)

    def install(self):
        downloads.update_web_app(self.release, 5002, self.archive)

    def test_web_release_updates_running_app_and_preserves_old_tabs(self):
        self.install()
        self.assertEqual(Path('dist/index.html').read_bytes(), b'new')
        self.assertEqual(Path('dist/assets/lazy-12345678.js').read_bytes(), b'old module')
        self.assertEqual(self.serve.call_count, 4)
        self.probe.assert_called_once_with(['node','tests/web-live.mjs','5002'], check=True)

    def test_newer_release_does_not_get_downgraded(self):
        self.fetch.return_value = json.dumps(manifest(5003))
        with self.assertRaisesRegex(RuntimeError,'no longer current'):
            self.install()
        self.assertEqual(Path('dist/index.html').read_bytes(), b'old')
        self.serve.assert_not_called()

    def test_old_worker_or_wrong_browser_version_rolls_back(self):
        def stale(url, **kwargs):
            if url.endswith('/sw.js'):
                return urllib.response.addinfourl(io.BytesIO(b'old worker'), {}, url, 200)
            return self.response(url)
        self.serve.side_effect = stale
        with self.assertRaisesRegex(RuntimeError,'sw.js'):
            self.install()
        self.assertEqual(Path('dist/index.html').read_bytes(), b'old')
        self.probe.assert_not_called()
        self.serve.side_effect = self.response
        self.probe.side_effect = RuntimeError('wrong version')
        with self.assertRaisesRegex(RuntimeError,'wrong version'):
            self.install()
        self.assertEqual(Path('dist/index.html').read_bytes(), b'old')


class DownloadTests(unittest.TestCase):
    def test_first_ios_release_and_independent_updates(self):
        old = manifest(4016)
        ipa = old.pop('ios')
        self.assertEqual(downloads.merge(old, {'ios': ipa}), manifest(4016))
        partial = downloads.merge(old, {'web': manifest(4017)['web']})
        self.assertNotIn('ios', partial)
        self.assertEqual(downloads.merge(partial, {'ios': ipa})['web']['build'], 4017)
        with self.assertRaises(RuntimeError):
            downloads.merge({'android': old['android']}, {'ios': ipa})
        with self.assertRaises(RuntimeError):
            downloads.merge(old, {'unknown': ipa})

    def test_ios_device_only(self):
        def package(platform=2, profile=False, build='4016'):
            data = io.BytesIO()
            base = 'Payload/Dementia.app/'
            info = dict(CFBundleIdentifier='io.github.ebeneezer.dementia',
                        CFBundleVersion=build, CFBundleShortVersionString='0.4.16',
                        CFBundleExecutable='Dementia', CFBundleSupportedPlatforms=['iPhoneOS'],
                        UIDeviceFamily=[1, 2], NSFaceIDUsageDescription='Face ID',
                        NSCameraUsageDescription='Camera', NSMicrophoneUsageDescription='Audio',
                        NSPhotoLibraryUsageDescription='Photo')
            with zipfile.ZipFile(data, 'w') as archive:
                archive.writestr(base+'Info.plist', plistlib.dumps(info))
                archive.writestr(base+'Assets.car', b'icon')
                archive.writestr(base+'Dementia', struct.pack('<14I', 0xfeedfacf,0x100000c,0,2,
                                                             1,24,0,0,0x32,24,platform,0,0,0))
                if profile:
                    archive.writestr(base+'embedded.mobileprovision', b'private')
            return data
        self.assertEqual(downloads.check_ipa(package()), 4016)
        for wrong in [package(platform=7), package(profile=True), package(build='4015')]:
            with self.assertRaises(RuntimeError):
                downloads.check_ipa(wrong)

    def test_ios_template_migration(self):
        old = {'sha': '900b4cae3b90ebcf6bd802861af387c1e22d62bc', 'content': ''}
        with patch.object(downloads,'api',return_value=old) as api:
            downloads.enable_ios_page()
            args = api.call_args.args
            self.assertEqual(args[0], '/contents/index.html')
            self.assertIn('sha='+old['sha'], args)
            content, = [a[8:] for a in args if a.startswith('content=')]
            self.assertIn(b"'-iOS.ipa'",base64.b64decode(content))
        with patch.object(downloads,'api',return_value=dict(old,content=content)) as api:
            downloads.enable_ios_page()
            api.assert_called_once()
        with patch.object(downloads,'api',return_value=dict(old,sha='concurrent')), self.assertRaises(RuntimeError):
            downloads.enable_ios_page()

    def test_out_of_order(self):
        old, new = manifest(4001), manifest(4002)
        partial = downloads.merge(old, {'android': new['android']})
        self.assertEqual(partial['mac'], old['mac'])
        self.assertEqual(partial['android'], new['android'])
        self.assertEqual(downloads.merge(partial, old), partial)
        self.assertEqual(downloads.merge(partial, new), new)

    def test_no_replacing_existing_build(self):
        current = manifest(4002)
        with self.assertRaises(RuntimeError):
            downloads.merge(current, {'android': dict(current['android'], sha256='b'*64)})

    def test_failed_public_download_does_not_change_list(self):
        old = manifest(4001)
        apk = Path(__file__)
        record = downloads.candidate('android',4002,apk)
        remote = dict(tag_name='builds',prerelease=True,draft=False,
                      assets=[dict(name=record['name'],state='uploaded',size=record['size'],
                                   digest='sha256:'+record['sha256'])])
        with patch.object(downloads,'api',side_effect=[{'id':downloads.REPO_ID},remote]), \
             patch.object(downloads,'read_manifest',return_value=('sha',old)), \
             patch.object(downloads,'fetch',return_value=b'wrong file'), \
             patch.object(downloads,'promote') as promote:
            with self.assertRaisesRegex(RuntimeError,'Download mismatch'):
                downloads.publish(4002,{'android':apk})
            promote.assert_not_called()


if __name__ == '__main__':
    unittest.main()
