"""Forced-command receiver; installed separately, never replaced by an artifact."""
import fcntl
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import subprocess
import sys
import tarfile
import tempfile
import time
import urllib.request
import urllib.error

ROOT = Path('/opt/lavamilk-manage')


def unpack(archive, stage, sha):
    names = set()
    size = 0
    with tarfile.open(archive, 'r:gz') as tar:
        for item in tar:
            path = PurePosixPath(item.name)
            if not item.isfile() or path.is_absolute() or '..' in path.parts or item.name in names:
                raise ValueError('Invalid artifact member')
            if item.name != 'release.json' and not item.name.startswith('.output/'):
                raise ValueError('Invalid artifact path')
            size += item.size
            if size > 200 * 1024 * 1024 or len(names) > 20000:
                raise ValueError('Artifact too large')
            names.add(item.name)
            target = stage / item.name
            target.parent.mkdir(parents=True, exist_ok=True)
            with target.open('wb') as output:
                output.write(tar.extractfile(item).read())
            target.chmod(0o644)
    manifest = json.loads((stage / 'release.json').read_text())
    if manifest['commit'] != sha or set(manifest['files']) != names - {'release.json'}:
        raise ValueError('Invalid manifest')
    for name, digest in manifest['files'].items():
        if hashlib.sha256((stage / name).read_bytes()).hexdigest() != digest:
            raise ValueError('Checksum mismatch')
    if not (stage / '.output/server/index.mjs').is_file():
        raise ValueError('Missing server')


def activate(target, root=ROOT):
    temporary = root / 'next'
    temporary.unlink(missing_ok=True)
    temporary.symlink_to(target)
    temporary.replace(root / 'current')


def verify(root=ROOT):
    origin = (root / 'public-origin').read_text().strip()
    for _ in range(30):
        try:
            request = urllib.request.Request('http://127.0.0.1:3100/api/ready', headers={'Host': origin.split('://', 1)[1]})
            with urllib.request.urlopen(request, timeout=3) as response:
                if json.load(response).get('status') != 'ok':
                    raise ValueError('Unhealthy')
            # The configured database must be usable, and anonymous inventory denied.
            request = urllib.request.Request('http://127.0.0.1:3100/api/auth/session', headers={'Host': origin.split('://', 1)[1]})
            with urllib.request.urlopen(request, timeout=3) as response:
                if json.load(response).get('authenticated') is not False:
                    raise ValueError('Anonymous session must be denied')
            request = urllib.request.Request('http://127.0.0.1:3100/api/inventory', headers={'Host': origin.split('://', 1)[1]})
            try:
                urllib.request.urlopen(request, timeout=3)
                raise ValueError('Anonymous inventory must be denied')
            except urllib.error.HTTPError as error:
                if error.code != 401:
                    raise
            return
        except Exception:
            time.sleep(1)
    raise RuntimeError('Health check failed')


def publish(stage, root=ROOT):
    old = (root / 'current').resolve() if (root / 'current').exists() else None
    activate(stage, root)
    try:
        subprocess.run(['systemctl', 'restart', 'lavamilk-manage'], check=True)
        verify(root)
    except BaseException:
        if old:
            activate(old, root)
            subprocess.run(['systemctl', 'restart', 'lavamilk-manage'], check=True)
            verify(root)
        raise


def main():
    match = re.fullmatch(r'deploy ([0-9a-f]{40}) ([1-9][0-9]*)', os.environ.get('SSH_ORIGINAL_COMMAND', ''))
    if not match:
        raise ValueError('Expected deploy COMMIT RUN_NUMBER')
    sha, number = match.group(1), int(match.group(2))
    ROOT.mkdir(parents=True, exist_ok=True)
    with (ROOT / 'deploy.lock').open('w') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        record = ROOT / 'deployed.json'
        if record.exists() and json.loads(record.read_text())['run'] >= number:
            raise ValueError('Stale deployment')
        with tempfile.TemporaryDirectory(dir=ROOT) as temporary:
            archive = Path(temporary) / 'release.tar.gz'
            with archive.open('wb') as output:
                received = 0
                while chunk := sys.stdin.buffer.read(65536):
                    received += len(chunk)
                    if received > 100 * 1024 * 1024:
                        raise ValueError('Upload too large')
                    output.write(chunk)
            releases = ROOT / 'releases'
            releases.mkdir(exist_ok=True)
            stage = releases / f'{number}-{sha}-{time.time_ns()}'
            stage.mkdir()
            unpack(archive, stage, sha)
            publish(stage)
            pending = ROOT / 'deployed.next.json'
            pending.write_text(json.dumps({'commit': sha, 'run': number, 'time': int(time.time())}))
            pending.replace(record)
    print('Deployed', sha)


if __name__ == '__main__':
    main()
