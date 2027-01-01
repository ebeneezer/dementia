"""Offline regression checks for independent platform releases."""
import base64
import io
import plistlib
import struct
import sys
import zipfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'scripts'))
import publish_downloads as downloads


def manifest(build):
    return {key: {'build': build, 'name': f'Dementia-{build}{suffix}',
                  'size': 25, 'sha256': 'a'*64} for key, suffix in downloads.SUFFIX.items()}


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
