#!/usr/bin/env python3
"""Builds what every artifact of the app ships, once, from named commits, into ``dist/stage``:

    scripts/stage.py --entelia <checkout> --sel <checkout> [--only wheels,engine,ui] [--out DIR]

    wheels/               the SDK, SEL's packages and ``entelia_runtime``
    requirements.txt      every third-party distribution they need, pinned with hashes
    third-party/          those distributions, so that an installation needs no network
    bin/entelia-server    the Engine, built on an old glibc (2.31) so that it runs on newer ones
    ui/                   the UI bundle
    definitions/          the standard system
    release.lock          the commits, the hash of every file above, the platform

The server image and the desktop installer are made from this folder alone. Sources come from
``git archive`` of each checkout's HEAD: what is not committed is not shipped. Needs ``uv``, ``npm``
and ``docker``."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import platform
import shutil
import subprocess
import tarfile
from pathlib import Path

APP = Path(__file__).resolve().parent.parent
PYTHON = "3.12"
RUST_IMAGE = "rust:1-bullseye"
EXTRAS = {"entelia-workspace": "s3", "entelia-sandbox": "s3"}


def run(*args: object, cwd: Path | None = None, env: dict | None = None) -> str:
    done = subprocess.run([str(a) for a in args], cwd=cwd, text=True, stdout=subprocess.PIPE, env={**os.environ, **(env or {})})
    if done.returncode:
        raise SystemExit(f"failed: {' '.join(map(str, args))}\n{done.stdout[-3000:]}")
    return done.stdout.strip()


def export(checkout: Path, to: Path, *paths: str) -> str:
    """``checkout``'s HEAD, without anything uncommitted; the commit."""
    shutil.rmtree(to, ignore_errors=True)
    to.mkdir(parents=True)
    archive = to.with_suffix(".tar")
    run("git", "-C", checkout, "archive", "--format=tar", "-o", archive.resolve(), "HEAD", *paths)
    with tarfile.open(archive) as t:
        t.extractall(to, filter="data")
    archive.unlink()
    return run("git", "-C", checkout, "rev-parse", "HEAD")


def wheels(src: Path, out: Path) -> None:
    shutil.rmtree(out / "wheels", ignore_errors=True)
    projects = [src / "entelia" / "sdk" / "python", src / "sel" / "std", *sorted((src / "sel" / "packages").iterdir()),
                src / "app" / "common" / "runtime"]
    for p in projects:
        if (p / "pyproject.toml").exists():
            run("uv", "build", "-q", "--wheel", "--out-dir", out / "wheels", p)
    for extra in (out / "wheels").glob("[.]*"):
        extra.unlink()
    own = {w.name.split("-")[0].replace("_", "-"): w for w in sorted((out / "wheels").glob("*.whl"))}
    wanted = "".join(f"{n}[{EXTRAS[n]}] @ {w.as_uri()}\n" if n in EXTRAS else f"{n} @ {w.as_uri()}\n" for n, w in own.items())
    found = subprocess.run(["uv", "pip", "compile", "-q", "-", "--python-version", PYTHON, "--generate-hashes", "--no-header",
                            "--no-annotate", "--only-binary", ":all:", *(x for n in own for x in ("--no-emit-package", n))],
                           input=wanted, text=True, capture_output=True)
    if found.returncode:
        raise SystemExit(found.stderr)
    lines = [ln for ln in found.stdout.splitlines() if not ln.startswith("#")]
    (out / "requirements.txt").write_text("\n".join(lines) + "\n")
    shutil.rmtree(out / "third-party", ignore_errors=True)
    # wheels for the same old glibc as the Engine's, not for the machine that builds
    run("uvx", "--python", PYTHON, "pip", "download", "-q", "--only-binary", ":all:", "--require-hashes", "--no-deps",
        "--python-version", PYTHON, "--implementation", "cp", "--abi", "cp312", "--abi", "abi3", "--abi", "none",
        *(x for t in ("2_28", "2_17", "2014", "2_12", "2_5") for x in
          ("--platform", f"manylinux{'' if t == '2014' else '_'}{t}_{platform.machine()}")),
        "-r", out / "requirements.txt", "-d", out / "third-party")


def engine(src: Path, out: Path, cache: Path) -> None:
    for d in ("registry", "target"):
        (cache / d).mkdir(parents=True, exist_ok=True)
    run("docker", "run", "--rm", "--memory", "8g", "--user", f"{os.getuid()}:{os.getgid()}", "-e", "CARGO_HOME=/cargo",
        "-e", "CARGO_TARGET_DIR=/target", "-v", f"{src / 'entelia'}:/src:ro", "-v", f"{cache / 'registry'}:/cargo",
        "-v", f"{cache / 'target'}:/target", "-w", "/src", RUST_IMAGE,
        "/usr/local/cargo/bin/cargo", "build", "-q", "--release", "--locked", "-p", "entelia-server", "--bin", "entelia-server")
    (out / "bin").mkdir(exist_ok=True)
    shutil.copy2(cache / "target" / "release" / "entelia-server", out / "bin" / "entelia-server")


def ui(src: Path, out: Path) -> None:
    run("npm", "ci", "--no-audit", "--no-fund", cwd=src / "app" / "ui")
    run("npm", "run", "build", cwd=src / "app" / "ui")
    shutil.rmtree(out / "ui", ignore_errors=True)
    shutil.copytree(src / "app" / "ui" / "dist", out / "ui")


def main() -> None:
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("--entelia", type=Path, required=True)
    a.add_argument("--sel", type=Path, required=True)
    a.add_argument("--out", type=Path, default=APP / "dist" / "stage")
    a.add_argument("--only", default="wheels,engine,ui")
    args = a.parse_args()
    out, cache = args.out.resolve(), Path(os.environ.get("XDG_CACHE_HOME", Path.home() / ".cache")) / "entelia-stage"
    out.mkdir(parents=True, exist_ok=True)
    src = out.parent / "src"
    commits = {"entelia": export(args.entelia, src / "entelia"), "entelia-sel": export(args.sel, src / "sel"),
               "entelia-app": export(APP, src / "app")}
    steps = args.only.split(",")
    if "wheels" in steps:
        wheels(src, out)
    if "engine" in steps:
        engine(src, out, cache)
    if "ui" in steps:
        ui(src, out)
    shutil.rmtree(out / "definitions", ignore_errors=True)
    shutil.copytree(src / "sel" / "definitions", out / "definitions")
    files = {p.relative_to(out).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
             for p in sorted(out.rglob("*")) if p.is_file() and p.name != "release.lock"}
    (out / "release.lock").write_text(json.dumps({
        "commits": commits, "python": PYTHON, "platform": f"{platform.system().lower()}-{platform.machine()}",
        "glibc": "2.31", "files": files}, indent=1) + "\n")
    print(f"{out}: {len(files)} files, {commits}")


if __name__ == "__main__":
    main()
