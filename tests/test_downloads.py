"""Offline regression checks for independent platform releases."""
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'scripts'))
import publish_downloads as downloads


def manifest(build):
    return {key: {'build': build, 'name': f'Dementia-{build}{suffix}',
                  'size': 25, 'sha256': 'a'*64} for key, suffix in downloads.SUFFIX.items()}


class DownloadTests(unittest.TestCase):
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
