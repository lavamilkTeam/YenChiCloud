"""Package only the verified Nitro output and a content manifest."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tarfile
import io

root = Path('.output')
sha = subprocess.check_output(['git', 'rev-parse', 'HEAD'], text=True).strip()
files = {}
with tarfile.open(sys.argv[1], 'w:gz') as archive:
    for path in sorted(root.rglob('*')):
        if path.is_symlink():
            raise ValueError('Symlinks are not deployable')
        if not path.is_file():
            continue
        name = path.as_posix()
        files[name] = hashlib.sha256(path.read_bytes()).hexdigest()
        archive.add(path, arcname=name, recursive=False)
    body = json.dumps({'commit': sha, 'files': files}, sort_keys=True).encode()
    info = tarfile.TarInfo('release.json')
    info.size = len(body)
    archive.addfile(info, io.BytesIO(body))
