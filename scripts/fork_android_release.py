#!/usr/bin/env python3
"""Build and publish the explicitly requested, signed fork APK; never replace releases."""
import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import time
import urllib.parse
import urllib.request
import zipfile

REPOSITORY = 'monstercablecar/aurboda'
BRANCH = 'feat/foghouse-customizations'
CHANNEL = f'https://github.com/{REPOSITORY}/releases/latest/download/version.json'
ROOT = Path(__file__).resolve().parent.parent
ASSETS = {'aurboda.apk', 'version.json', 'release-metadata.json', 'SHA256SUMS.txt'}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def run(*args, **kwargs):
    return subprocess.check_output(args, text=True, **kwargs).strip()


def api(path, method='GET', data=None, missing=False):
    command = ['gh', 'api', '--method', method, path]
    if data is not None:
        command += ['--input', '-']
    result = subprocess.run(command, input=json.dumps(data) if data is not None else None,
                            text=True, capture_output=True)
    value = json.loads(result.stdout or '{}')
    if result.returncode:
        if missing and str(value.get('status')) == '404':
            return None
        raise ValueError(f'GitHub API refused {method} {path}: HTTP {value.get("status", "unknown")}')
    return value


def config():
    value = json.loads((ROOT / '.github/fork-android-release.json').read_text())
    require(type(value.get('version_code')) is int and 0 < value['version_code'] <= 2100000000,
            'Version code must be an integer between 1 and 2100000000')
    require(re.fullmatch(r'[0-9a-f]{64}', value.get('certificate_sha256', '')) is not None,
            'A pinned release certificate is required')
    return value


def identity(cfg):
    code = cfg['version_code']
    return f'1.0.{code}', f'fork-android-v1.0.{code}'


def validate_context(repository, ref, commit, branch_head, clean):
    require(repository == REPOSITORY and ref == f'refs/heads/{BRANCH}', 'Wrong release repository or branch')
    require(re.fullmatch(r'[0-9a-f]{40}', commit) is not None and commit == branch_head,
            'Release must use the exact current public customization-branch head')
    require(clean, 'Release checkout must be clean')


def check_releases(releases, code, tag, commit, tag_object):
    published = []
    draft = None
    for release in releases:
        match = re.fullmatch(r'fork-android-v1\.0\.(\d+)', release['tag_name'])
        if match and not release['draft']:
            published.append(int(match[1]))
        if release['tag_name'] == tag:
            require(release['draft'], 'Published releases are immutable; choose a new version code')
            require(release['target_commitish'] == commit, 'Existing draft belongs to different source')
            draft = release
    require(not published or code > max(published), 'Version code must increase beyond every published fork APK')
    if tag_object is not None:
        require(draft is not None and tag_object == {'type': 'commit', 'sha': commit},
                'Existing release tag is not this resumable draft')
    return draft


def release_state(cfg, commit):
    releases = []
    page = 1
    while True:
        batch = api(f'repos/{REPOSITORY}/releases?per_page=100&page={page}')
        releases.extend(batch)
        if len(batch) < 100:
            break
        page += 1
    _, tag = identity(cfg)
    ref = api(f'repos/{REPOSITORY}/git/ref/tags/{tag}', missing=True)
    obj = None if ref is None else {k: ref['object'][k] for k in ['type', 'sha']}
    return check_releases(releases, cfg['version_code'], tag, commit, obj)


def checks_ready(checks):
    for name in ['CI Gate', 'Full-history secret scan']:
        matching = [c for c in checks if c['name'] == name and c['app']['slug'] == 'github-actions']
        if not matching:
            return False
        latest = max(matching, key=lambda c: c['id'])
        if latest['status'] != 'completed':
            return False
        require(latest['conclusion'] == 'success', f'Current-head {name} did not pass')
    return True


def preflight(cfg, wait=False):
    commit = run('git', '-C', str(ROOT), 'rev-parse', 'HEAD')
    head = api(f'repos/{REPOSITORY}/branches/{urllib.parse.quote(BRANCH, safe="")}')['commit']['sha']
    validate_context(os.environ.get('GITHUB_REPOSITORY', REPOSITORY),
                     os.environ.get('GITHUB_REF', f'refs/heads/{BRANCH}'), commit, head,
                     not run('git', '-C', str(ROOT), 'status', '--porcelain'))
    if 'GITHUB_SHA' in os.environ:
        require(os.environ['GITHUB_SHA'] == commit, 'Workflow SHA differs from checkout')
    require(run('git', '-C', str(ROOT), 'remote', 'get-url', 'origin') in
            [f'https://github.com/{REPOSITORY}', f'https://github.com/{REPOSITORY}.git'],
            'Release checkout must come from the public fork')
    release_state(cfg, commit)
    deadline = time.monotonic() + (5400 if wait else 0)
    while True:
        checks = api(f'repos/{REPOSITORY}/commits/{commit}/check-runs?per_page=100')['check_runs']
        if checks_ready(checks):
            break
        require(time.monotonic() < deadline, 'Current-head CI Gate is pending')
        time.sleep(15)
    return commit


def signing_inputs(env):
    names = ['FORK_ANDROID_KEYSTORE_BASE64', 'FORK_ANDROID_KEYSTORE_PASSWORD', 'FORK_ANDROID_KEY_PASSWORD']
    require(all(env.get(name) for name in names), 'Fork signing secrets are missing')
    try:
        key = base64.b64decode(env[names[0]], validate=True)
    except Exception as error:
        raise ValueError('Invalid encoded signing keystore') from error
    require(bool(key), 'Empty signing keystore')
    return key, env[names[1]], env[names[2]]


def configure_signing():
    key, store_password, key_password = signing_inputs(os.environ)
    os.umask(0o077)
    directory = Path(os.environ['RUNNER_TEMP'])
    keystore = directory / 'fork-release.jks'
    keystore.write_bytes(key)
    keystore.chmod(0o600)
    def escape(value):
        return value.replace('\\', '\\\\').replace('\n', '\\n').replace('\r', '\\r').replace('=', '\\=').replace(':', '\\:')
    values = {'sdk.dir': os.environ['ANDROID_HOME'], 'KEYSTORE_FILE': str(keystore),
              'KEYSTORE_PASSWORD': store_password, 'KEY_ALIAS': 'aurboda-fork', 'KEY_PASSWORD': key_password}
    path = ROOT / 'apps/android/local.properties'
    path.write_text(''.join(f'{name}={escape(value)}\n' for name, value in values.items()))
    path.chmod(0o600)


def validate_apk_report(certificates, badging, cfg):
    signers = re.findall(r'Signer #\d+ certificate SHA-256 digest: ([0-9a-f]+)', certificates)
    require(signers == [cfg['certificate_sha256']], 'APK signing certificate differs from the pinned fork key')
    version, _ = identity(cfg)
    match = re.search(r"^package: name='([^']+)' versionCode='([^']+)' versionName='([^']+)'", badging)
    require(match is not None and match.groups() == ('net.aurboda', str(cfg['version_code']), version),
            'APK package or version mismatch')
    require('application-debuggable' not in badging, 'Debug APKs cannot be published')


def audit_apk(path, cfg, commit):
    sdk = Path(os.environ['ANDROID_HOME']) / 'build-tools' / '36.0.0'
    certificates = run(str(sdk / 'apksigner'), 'verify', '--print-certs', str(path))
    badging = run(str(sdk / 'aapt'), 'dump', 'badging', str(path))
    validate_apk_report(certificates, badging, cfg)
    with zipfile.ZipFile(path) as archive:
        names = archive.namelist()
        require(not any(n.lower().endswith(('.jks', '.keystore', '.env', 'local.properties', '.pem', '.p12', '.sqlite', '.db', '.dump', '.bak', '.apk')) for n in names),
                'Private build material found in APK')
        require(len(names) == len(set(names)), 'Duplicate APK entries')
        require(not any('/.env.' in '/' + n.lower() or n.startswith(('shared_prefs/', 'databases/')) for n in names),
                'Runtime state found in APK')
        dex_parts = []
        credential = re.compile(rb'(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,}|-----BEGIN [A-Z ]*PRIVATE KEY-----[\r\n]+[A-Za-z0-9+/=\r\n]{64,})')
        for name in names:
            content = archive.read(name)
            require(not re.search(rb'https?://[^/\s"<>]{1,255}/api/admin/android-updates/version\.json', content),
                    'Private update origin found in APK')
            require(credential.search(content) is None, 'Potential embedded credential found in APK')
            if re.fullmatch(r'classes\d*\.dex', name):
                dex_parts.append(content)
        dex = b'\n'.join(dex_parts)
        require(CHANNEL.encode() in dex, 'Fork update channel is missing from compiled APK')
        require(commit.encode() in dex, 'Release source commit is missing from compiled APK')


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def prepare_assets(cfg, directory, commit):
    apk = directory / 'aurboda.apk'
    audit_apk(apk, cfg, commit)
    version, tag = identity(cfg)
    manifest = {'versionCode': cfg['version_code'], 'versionName': version,
                'downloadUrl': f'https://github.com/{REPOSITORY}/releases/download/{tag}/aurboda.apk',
                'releaseNotes': 'Health Connect sync recovery, Android Usage Access and verified updates from this fork.'}
    metadata = {'repository': REPOSITORY, 'commit': commit, 'package': 'net.aurboda',
                'versionCode': cfg['version_code'], 'certificateSha256': cfg['certificate_sha256'],
                'apkSha256': digest(apk), 'updateManifestUrl': CHANNEL}
    (directory / 'version.json').write_text(json.dumps(manifest, indent=2) + '\n')
    (directory / 'release-metadata.json').write_text(json.dumps(metadata, indent=2) + '\n')
    (directory / 'SHA256SUMS.txt').write_text(''.join(f'{digest(directory / name)}  {name}\n'
                                                   for name in sorted(ASSETS - {'SHA256SUMS.txt'})))


def check_asset_set(existing, expected):
    require(set(existing) <= ASSETS, 'Unexpected assets in draft; refusing publication')
    for name, data in existing.items():
        require(data == expected[name], f'Draft asset differs: {name}; resume with the original verified build artifact')


def publish(cfg, directory, commit):
    require(set(p.name for p in directory.iterdir()) == ASSETS, 'Release bundle must contain only the four verified assets')
    expected = {name: (directory / name).read_bytes() for name in ASSETS}
    with tempfile.TemporaryDirectory() as temp:
        verify = Path(temp)
        (verify / 'aurboda.apk').write_bytes(expected['aurboda.apk'])
        prepare_assets(cfg, verify, commit)
        require(all((verify / n).read_bytes() == expected[n] for n in ASSETS), 'Release metadata or checksums differ from APK/source')
    draft = release_state(cfg, commit)
    version, tag = identity(cfg)
    if draft is None:
        notes = (ROOT / 'docs/fork-android-release-notes.md').read_text()
        draft = api(f'repos/{REPOSITORY}/releases', 'POST', {'tag_name': tag, 'target_commitish': commit,
                    'name': f'Aurboda fork {version}', 'body': notes, 'draft': True, 'prerelease': False})
    assets = api(f'repos/{REPOSITORY}/releases/{draft["id"]}/assets?per_page=100')
    with tempfile.TemporaryDirectory() as temp:
        existing = {}
        for asset in assets:
            require(asset['name'] in ASSETS, 'Unexpected draft asset')
            subprocess.run(['gh', 'release', 'download', tag, '--repo', REPOSITORY,
                            '--pattern', asset['name'], '--dir', temp], check=True)
            existing[asset['name']] = (Path(temp) / asset['name']).read_bytes()
        check_asset_set(existing, expected)
    for name in sorted(ASSETS - existing.keys()):
        subprocess.run(['gh', 'release', 'upload', tag, str(directory / name), '--repo', REPOSITORY], check=True)
    with tempfile.TemporaryDirectory() as temp:
        subprocess.run(['gh', 'release', 'download', tag, '--repo', REPOSITORY, '--dir', temp], check=True)
        require({p.name for p in Path(temp).iterdir()} == ASSETS, 'Draft asset inventory differs')
        require(all((Path(temp) / name).read_bytes() == data for name, data in expected.items()), 'Uploaded draft assets differ')
    require(preflight(cfg) == commit, 'Release source changed during asset upload')
    api(f'repos/{REPOSITORY}/releases/{draft["id"]}', 'PATCH', {'draft': False, 'make_latest': 'true'})
    with tempfile.TemporaryDirectory() as temp:
        for name, data in expected.items():
            url = f'https://github.com/{REPOSITORY}/releases/download/{tag}/{name}'
            with urllib.request.urlopen(url, timeout=90) as response:
                downloaded = response.read()
            require(downloaded == data, f'Published asset differs: {name}')
            (Path(temp) / name).write_bytes(downloaded)
        audit_apk(Path(temp) / 'aurboda.apk', cfg, commit)
    print(f'Published and verified https://github.com/{REPOSITORY}/releases/tag/{tag}')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('command', choices=['preflight', 'configure-signing', 'prepare', 'publish'])
    parser.add_argument('--wait', action='store_true')
    parser.add_argument('--directory', type=Path)
    args = parser.parse_args()
    cfg = config()
    if args.command == 'configure-signing':
        configure_signing()
        return
    commit = preflight(cfg, args.wait)
    if args.command == 'preflight':
        print(f'Approved public source {commit}, version {identity(cfg)[0]}')
    else:
        require(args.directory is not None, 'Release artifact directory is required')
        if args.command == 'prepare':
            prepare_assets(cfg, args.directory, commit)
        else:
            publish(cfg, args.directory, commit)


if __name__ == '__main__':
    main()
