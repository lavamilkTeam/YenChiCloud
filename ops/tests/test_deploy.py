import hashlib
import importlib.util
import io
import json
from pathlib import Path
import tarfile
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('deployment', Path(__file__).parents[1] / 'deploy.py')
deployment = importlib.util.module_from_spec(spec)
spec.loader.exec_module(deployment)


class DeploymentTests(unittest.TestCase):
    def test_manifest_and_path_validation(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            for bad in [False, True]:
                archive = root / f'{bad}.tar.gz'
                name = '../outside' if bad else '.output/server/index.mjs'
                content = b'export {}'
                manifest = json.dumps({'commit': 'a' * 40, 'files': {name: hashlib.sha256(content).hexdigest()}}).encode()
                with tarfile.open(archive, 'w:gz') as tar:
                    for filename, body in [(name, content), ('release.json', manifest)]:
                        info = tarfile.TarInfo(filename); info.size = len(body)
                        tar.addfile(info, io.BytesIO(body))
                stage = root / str(bad); stage.mkdir()
                if bad:
                    with self.assertRaisesRegex(ValueError, 'Invalid artifact'):
                        deployment.unpack(archive, stage, 'a' * 40)
                else:
                    deployment.unpack(archive, stage, 'a' * 40)
                    self.assertEqual((stage / name).read_bytes(), content)

    def test_failed_health_check_restores_previous_release(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            old, new = root / 'old', root / 'new'
            old.mkdir(); new.mkdir()
            (root / 'current').symlink_to(old)
            with patch.object(deployment.subprocess, 'run') as run, patch.object(deployment, 'verify', side_effect=[RuntimeError('unhealthy'), None]):
                with self.assertRaisesRegex(RuntimeError, 'unhealthy'):
                    deployment.publish(new, root)
                self.assertEqual((root / 'current').resolve(), old.resolve())
                self.assertEqual(run.call_count, 2)
