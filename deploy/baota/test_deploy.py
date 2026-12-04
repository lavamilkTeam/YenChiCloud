import importlib.util
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("deploy", Path(__file__).with_name("yenchi-main-deploy.py"))
deploy = importlib.util.module_from_spec(spec)
spec.loader.exec_module(deploy)


class DeploymentPaths(unittest.TestCase):
    def test_bootstrap_switch_and_recovery_keep_both_baota_roots(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "releases"
            root.mkdir()
            web = Path(tmp) / "project/client/dist"
            new = root / ("a" * 40)
            for site in deploy.SITES:
                for path, text in [(web / site, "old"), (new / "web" / site, "new")]:
                    path.mkdir(parents=True)
                    (path / "index.html").write_text(text)
            with patch.multiple(deploy, ROOT=root, CURRENT=root / "current", WEB=web):
                deploy.bootstrap()
                deploy.bootstrap()
                deploy.link(new, deploy.CURRENT)
                for site in deploy.SITES:
                    self.assertEqual((web / site / "index.html").read_text(), "new")
                journal = root / "pending.json"
                deploy.write_json(journal, {"previous": str(root / "bootstrap"), "api_changed": False})
                deploy.recover([], journal)
                for site in deploy.SITES:
                    self.assertEqual((web / site / "index.html").read_text(), "old")
                self.assertFalse(journal.exists())


if __name__ == "__main__":
    unittest.main()
