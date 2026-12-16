import base64
import json
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
import zipfile
from unittest.mock import patch

import fork_android_release as release


class ReleaseControls(unittest.TestCase):
    commit = 'a' * 40
    cfg = {'version_code': 1000001, 'certificate_sha256': 'b' * 64}

    def test_missing_tag_accepts_real_github_string_status_only_when_allowed(self):
        response = SimpleNamespace(returncode=1, stdout=json.dumps({'message': 'Not Found', 'status': '404'}))
        with patch.object(release.subprocess, 'run', return_value=response):
            self.assertIsNone(release.api('repos/example/git/ref/tags/new', missing=True))
            with self.assertRaises(ValueError):
                release.api('repos/example/git/ref/tags/new')
        for status in ['403', '500']:
            response.stdout = json.dumps({'status': status})
            with patch.object(release.subprocess, 'run', return_value=response):
                with self.assertRaises(ValueError):
                    release.api('repos/example/git/ref/tags/new', missing=True)

    def test_only_exact_public_branch_head_and_clean_checkout(self):
        args = [release.REPOSITORY, 'refs/heads/' + release.BRANCH, self.commit, self.commit, True]
        release.validate_context(*args)
        for index, value in [(0, 'other/aurboda'), (1, 'refs/pull/1/merge'), (2, 'b' * 40), (4, False)]:
            bad = args.copy()
            bad[index] = value
            with self.assertRaises(ValueError):
                release.validate_context(*bad)

    def test_ci_and_secret_scan_must_both_pass_on_latest_runs(self):
        def check(name, ident=1, status='completed', conclusion='success'):
            return dict(name=name, id=ident, status=status, conclusion=conclusion, app={'slug': 'github-actions'})
        good = [check('CI Gate'), check('Full-history secret scan')]
        self.assertTrue(release.checks_ready(good))
        self.assertFalse(release.checks_ready(good[:1]))
        self.assertFalse(release.checks_ready(good + [check('CI Gate', 2, 'in_progress', None)]))
        with self.assertRaises(ValueError):
            release.checks_ready(good + [check('Full-history secret scan', 2, conclusion='failure')])

    def test_invalid_codes_and_certificate_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / '.github').mkdir()
            with patch.object(release, 'ROOT', root):
                for code in [0, -1, 2100000001, True, '1000001', 1.2]:
                    (root / '.github/fork-android-release.json').write_text(json.dumps({**self.cfg, 'version_code': code}))
                    with self.assertRaises(ValueError):
                        release.config()
                (root / '.github/fork-android-release.json').write_text(json.dumps({**self.cfg, 'certificate_sha256': ''}))
                with self.assertRaises(ValueError):
                    release.config()

    def test_missing_or_invalid_signing_material_rejected(self):
        for env in [{}, {'FORK_ANDROID_KEYSTORE_BASE64': 'bad', 'FORK_ANDROID_KEYSTORE_PASSWORD': 'x', 'FORK_ANDROID_KEY_PASSWORD': 'x'}]:
            with self.assertRaises(ValueError):
                release.signing_inputs(env)
        encoded = base64.b64encode(b'synthetic-keystore').decode()
        self.assertEqual(release.signing_inputs({'FORK_ANDROID_KEYSTORE_BASE64': encoded,
            'FORK_ANDROID_KEYSTORE_PASSWORD': 'test', 'FORK_ANDROID_KEY_PASSWORD': 'test'}), (b'synthetic-keystore', 'test', 'test'))

    def test_codes_must_increase_across_all_published_releases(self):
        published = [{'tag_name': 'fork-android-v1.0.1000002', 'draft': False}]
        for code in [1, 1000002]:
            with self.assertRaises(ValueError):
                release.check_releases(published, code, f'fork-android-v1.0.{code}', self.commit, None)
        self.assertIsNone(release.check_releases(published, 1000003, 'fork-android-v1.0.1000003', self.commit, None))

    def test_published_release_and_unowned_tag_cannot_be_replaced(self):
        _, tag = release.identity(self.cfg)
        with self.assertRaises(ValueError):
            release.check_releases([{'tag_name': tag, 'draft': False}], self.cfg['version_code'], tag, self.commit, None)
        with self.assertRaises(ValueError):
            release.check_releases([], self.cfg['version_code'], tag, self.commit, {'type': 'commit', 'sha': self.commit})

    def test_interrupted_draft_requires_same_commit(self):
        _, tag = release.identity(self.cfg)
        draft = {'tag_name': tag, 'draft': True, 'target_commitish': self.commit}
        self.assertEqual(release.check_releases([draft], self.cfg['version_code'], tag, self.commit, None), draft)
        for wrong in ['b' * 40, release.BRANCH]:
            with self.assertRaises(ValueError):
                release.check_releases([{**draft, 'target_commitish': wrong}], self.cfg['version_code'], tag, self.commit, None)

    def test_draft_assets_must_match_without_overwriting(self):
        expected = {name: name.encode() for name in release.ASSETS}
        release.check_asset_set({'aurboda.apk': expected['aurboda.apk']}, expected)
        with self.assertRaises(ValueError):
            release.check_asset_set({'aurboda.apk': b'different'}, expected)
        with self.assertRaises(ValueError):
            release.check_asset_set({'private.jks': b'bad'}, expected)

    def test_apk_certificate_package_version_and_debuggable_are_checked(self):
        cert = 'Signer #1 certificate SHA-256 digest: ' + self.cfg['certificate_sha256']
        badge = "package: name='net.aurboda' versionCode='1000001' versionName='1.0.1000001'"
        release.validate_apk_report(cert, badge, self.cfg)
        for wrong_cert, wrong_badge in [(cert.replace('b', 'c'), badge), (cert, badge.replace('net.aurboda', 'net.other')),
                (cert, badge.replace("versionCode='1000001'", "versionCode='1000002'")), (cert, badge + '\napplication-debuggable'),
                ('', badge), (cert, badge.replace('1.0.1000001', '1.0.1000002'))]:
            with self.assertRaises(ValueError):
                release.validate_apk_report(wrong_cert, wrong_badge, self.cfg)

    def test_apk_contents_require_channel_source_and_no_private_material(self):
        cert = 'Signer #1 certificate SHA-256 digest: ' + self.cfg['certificate_sha256']
        badge = "package: name='net.aurboda' versionCode='1000001' versionName='1.0.1000001'"
        good = {'classes.dex': (release.CHANNEL + self.commit).encode()}
        cases = [good, {'classes.dex': self.commit.encode()}, {'classes.dex': release.CHANNEL.encode()},
                 {**good, 'assets/config.json': ('ghp_' + 'A' * 36).encode()}, {**good, 'secret.jks': b'private'},
                 {**good, 'assets/account.db': b'synthetic'}, {**good, 'assets/.env.production': b'synthetic'},
                 {**good, 'classes2.dex': b'https://server.example/api/admin/android-updates/version.json'}]
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'test.apk'
            for index, contents in enumerate(cases):
                with zipfile.ZipFile(path, 'w') as archive:
                    for name, data in contents.items():
                        archive.writestr(name, data)
                with patch.dict('os.environ', {'ANDROID_HOME': '/unused'}), patch.object(release, 'run', side_effect=[cert, badge]):
                    if index == 0:
                        release.audit_apk(path, self.cfg, self.commit)
                    else:
                        with self.assertRaises(ValueError):
                            release.audit_apk(path, self.cfg, self.commit)

    def test_manifest_uses_immutable_apk_url_and_binds_source(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / 'aurboda.apk').write_bytes(b'synthetic-apk')
            with patch.object(release, 'audit_apk'):
                release.prepare_assets(self.cfg, root, self.commit)
            manifest = json.loads((root / 'version.json').read_text())
            metadata = json.loads((root / 'release-metadata.json').read_text())
            self.assertEqual(manifest['downloadUrl'], 'https://github.com/monstercablecar/aurboda/releases/download/fork-android-v1.0.1000001/aurboda.apk')
            self.assertEqual(metadata['commit'], self.commit)
            self.assertEqual(metadata['apkSha256'], release.digest(root / 'aurboda.apk'))
            self.assertEqual({p.name for p in root.iterdir()}, release.ASSETS)

    def test_tampered_bundle_refuses_before_github_mutation(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / 'aurboda.apk').write_bytes(b'synthetic-apk')
            with patch.object(release, 'audit_apk'):
                release.prepare_assets(self.cfg, root, self.commit)
                (root / 'version.json').write_text('{}')
                with patch.object(release, 'api') as api:
                    with self.assertRaises(ValueError):
                        release.publish(self.cfg, root, self.commit)
                    api.assert_not_called()


if __name__ == '__main__':
    unittest.main()
