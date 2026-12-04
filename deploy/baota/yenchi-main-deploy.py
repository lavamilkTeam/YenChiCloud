"""Fetch a verified main release and activate it from the BaoTa scheduled task."""
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tarfile
import tempfile
import time

REPO = "lavamilkTeam/YenChiCloud"
PROJECT = Path("/www/yenchi-cloud")
ROOT = Path("/www/yenchi-cloud-releases")
CURRENT = ROOT / "current"
WEB = PROJECT / "client/dist"
COMPOSE_FILE = "/www/server/panel/data/compose/yenchi-cloud/docker-compose.yaml"
CONTAINER = "yenchi-cloud-api"
SITES = {"user": "amseok.cn", "admin": "admin.amseok.cn"}


def output(*args):
    return subprocess.check_output(args, universal_newlines=True).strip()


def curl(url, *args):
    return output("curl", "-fsSL", "--retry", "2", "--connect-timeout", "10",
                  "--max-time", "180", "--proto", "=https", "--proto-redir", "=https",
                  *args, url)


def main_sha():
    ref = json.loads(curl("https://api.github.com/repos/" + REPO + "/git/ref/heads/main"))
    sha = ref["object"]["sha"]
    if not re.fullmatch("[0-9a-f]{40}", sha):
        raise ValueError("Invalid main revision")
    return sha


def write_json(path, data):
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(data) + "\n")
    os.replace(str(tmp), str(path))


def link(target, path):
    tmp = path.with_name(path.name + ".next")
    if tmp.is_symlink():
        tmp.unlink()
    tmp.symlink_to(target)
    os.replace(str(tmp), str(path))


def unpack(archive, target, digest):
    if hashlib.sha256(archive.read_bytes()).hexdigest() != digest:
        raise ValueError("Release checksum mismatch: " + archive.name)
    target.mkdir()
    with tarfile.open(str(archive)) as tar:
        for member in tar:
            name = Path(member.name)
            if name.is_absolute() or ".." in name.parts or not (member.isfile() or member.isdir()):
                raise ValueError("Invalid release member: " + member.name)
            dest = target / name
            if member.isdir():
                dest.mkdir(parents=True, exist_ok=True)
            else:
                dest.parent.mkdir(parents=True, exist_ok=True)
                with tar.extractfile(member) as src, dest.open("wb") as dst:
                    shutil.copyfileobj(src, dst)
                dest.chmod(0o755 if member.mode & 0o111 else 0o644)


def stage(sha, url, sums):
    release = ROOT / sha
    if release.is_dir():
        if json.loads((release / "checksums.json").read_text()) != sums:
            raise ValueError("Published checksums changed for " + sha)
        return release
    with tempfile.TemporaryDirectory(dir=str(ROOT)) as tmp:
        temp = Path(tmp)
        staged = temp / "release"
        staged.mkdir(mode=0o755)
        for name in ("api", "web"):
            archive = temp / (name + ".tgz")
            curl(url + archive.name, "-o", str(archive))
            unpack(archive, staged / name, sums[archive.name])
        shutil.copyfile(str(PROJECT / "Dockerfile"), str(staged / "api/Dockerfile"))
        version = json.loads((staged / "api/package.json").read_text())["version"]
        write_json(staged / "api/version.json", {"version": version, "commit": sha})
        for site in SITES:
            root = staged / "web" / site
            if not (root / "index.html").is_file():
                raise ValueError("Missing frontend entry: " + site)
            # Keep the preceding release's own hashed chunks for already-open tabs.
            assets = root / "assets"
            previous = WEB / site / "assets"
            manifest = site + "-assets.json"
            write_json(staged / manifest, [p.name for p in assets.iterdir() if p.is_file()])
            old_manifest = CURRENT / manifest
            names = json.loads(old_manifest.read_text()) if old_manifest.is_file() else os.listdir(str(previous))
            for name in names:
                if (previous / name).is_file() and not (assets / name).exists():
                    os.link(str(previous / name), str(assets / name))
            write_json(root / "deployment.json", {"commit": sha})
        write_json(staged / "checksums.json", sums)
        staged.rename(release)
    return release


def bootstrap():
    backup = ROOT / "bootstrap"
    backup.mkdir(exist_ok=True)
    if not CURRENT.is_symlink():
        link(backup, CURRENT)
    if WEB.is_symlink():
        if os.readlink(str(WEB)) != str(CURRENT / "web"):
            raise RuntimeError("Unexpected website target")
        return
    if WEB.is_dir():
        WEB.rename(backup / "web")
    try:
        link(CURRENT / "web", WEB)
    except BaseException:
        if not WEB.exists():
            (backup / "web").rename(WEB)
        raise


def wait_healthy(image):
    for _ in range(60):
        state = output("docker", "inspect", "-f", "{{.Image}} {{.State.Health.Status}}", CONTAINER)
        if state == image + " healthy":
            return
        time.sleep(2)
    raise RuntimeError("API health check timed out")


def compose_command():
    cmd = ["docker", "compose"]
    if subprocess.call(cmd + ["version"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL):
        cmd = ["docker-compose"]
    return cmd + ["-p", "yenchi-cloud", "-f", COMPOSE_FILE]


def replace_api(compose, image, tag):
    subprocess.check_call(["docker", "tag", image, tag])
    subprocess.check_call(compose + ["up", "-d", "--no-build", "--force-recreate", "api"])
    wait_healthy(image)


def recover(compose, journal):
    data = json.loads(journal.read_text())
    link(Path(data["previous"]), CURRENT)
    if data["api_changed"]:
        replace_api(compose, data["image"], data["tag"])
    journal.unlink()
    print("Previous deployment restored", flush=True)


def deploy():
    journal = ROOT / "pending.json"
    compose = compose_command()
    if journal.exists():
        recover(compose, journal)
    sha = main_sha()
    if CURRENT.is_symlink() and CURRENT.resolve().name == sha and WEB.exists():
        return
    url = "https://github.com/" + REPO + "/releases/download/deploy-" + sha + "/"
    manifest = output("curl", "-sSL", "--connect-timeout", "10", "--max-time", "30",
                      "--proto", "=https", "--proto-redir", "=https", "-w", "\n%{http_code}", url + "SHA256SUMS")
    body, code = manifest.rsplit("\n", 1)
    if code == "404":  # This main revision has not passed CI and been published yet.
        return
    if code != "200":
        raise RuntimeError("Release lookup returned HTTP " + code)
    sums = {name: digest for digest, name in re.findall(r"^([0-9a-f]{64})  (api\.tgz|web\.tgz)$", body, re.M)}
    if set(sums) != {"api.tgz", "web.tgz"}:
        raise ValueError("Incomplete release manifest")
    release = stage(sha, url, sums)
    bootstrap()
    previous = CURRENT.resolve()
    tag = output(*compose, "config", "--images").splitlines()
    if len(tag) != 1 or not tag[0].startswith("yenchi-cloud-api:"):
        raise RuntimeError("Unexpected image in BaoTa project")
    tag = tag[0]
    old_image = output("docker", "inspect", "-f", "{{.Image}}", CONTAINER)
    prior_sums = previous / "checksums.json"
    api_changed = not prior_sums.exists() or json.loads(prior_sums.read_text())["api.tgz"] != sums["api.tgz"]
    image = old_image
    if api_changed:
        print("Building API for " + sha, flush=True)
        subprocess.check_call(["docker", "build", "-t", "yenchi-cloud-api:" + sha, str(release / "api")])
        image = output("docker", "image", "inspect", "-f", "{{.Id}}", "yenchi-cloud-api:" + sha)
    if main_sha() != sha:
        return
    write_json(journal, {"previous": str(previous), "image": old_image, "tag": tag, "api_changed": api_changed})
    try:
        if api_changed:
            replace_api(compose, image, tag)
        else:
            wait_healthy(image)
        link(release, CURRENT)
        for domain in SITES.values():
            flags = ("--resolve", domain + ":443:127.0.0.1")
            if json.loads(curl("https://" + domain + "/deployment.json", *flags)).get("commit") != sha:
                raise RuntimeError("Frontend revision mismatch: " + domain)
            if json.loads(curl("https://" + domain + "/api/health", *flags)).get("status") != "ok":
                raise RuntimeError("API unavailable on " + domain)
        subprocess.check_call(["docker", "tag", image, "yenchi-cloud-api:production"])
    except BaseException:
        recover(compose, journal)
        raise
    journal.unlink()
    print("Deployed " + sha, flush=True)
    for directory in ROOT.iterdir():
        if re.fullmatch("[0-9a-f]{40}", directory.name) and directory not in (release, previous):
            shutil.rmtree(str(directory))
            subprocess.run(["docker", "image", "rm", "yenchi-cloud-api:" + directory.name],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


if __name__ == "__main__":
    ROOT.mkdir(mode=0o755, exist_ok=True)
    with (ROOT / "deploy.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise SystemExit(0)
        deploy()
