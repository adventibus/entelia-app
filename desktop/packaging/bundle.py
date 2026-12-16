#!/usr/bin/env python3
"""Makes ``desktop/build/runtime`` from ``dist/stage`` (scripts/stage.py): a relocatable CPython with
every package installed, the Engine, the UI and the standard definition. Nothing is fetched but the
interpreter (python-build-standalone, through ``uv``)."""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path

DESKTOP = Path(__file__).resolve().parent.parent
STAGE = Path(os.environ.get("ENTELIA_STAGE", DESKTOP.parent / "dist" / "stage")).resolve()
OUT = DESKTOP / "build" / "runtime"
UNUSED = ("test", "idlelib", "tkinter", "turtledemo", "ensurepip", "lib2to3")


def main() -> None:
    lock = json.loads((STAGE / "release.lock").read_text())
    shutil.rmtree(OUT, ignore_errors=True)
    OUT.mkdir(parents=True)
    home = OUT.parent / "cpython"
    subprocess.run(["uv", "python", "install", "-q", "--no-bin", "--install-dir", home, lock["python"]], check=True)
    [found] = [p for p in home.glob(f"cpython-{lock['python']}*") if p.is_dir() and not p.is_symlink()]
    shutil.copytree(found, OUT / "python", symlinks=True)
    python = OUT / "python" / "bin" / "python3"
    for marker in (OUT / "python").rglob("EXTERNALLY-MANAGED"):
        marker.unlink()
    pip = [python, "-I", "-m", "pip", "install", "-q", "--no-index", "--no-compile", "--disable-pip-version-check"]
    subprocess.run([*pip, "--require-hashes", "--find-links", STAGE / "third-party", "-r", STAGE / "requirements.txt"], check=True)
    subprocess.run([*pip, "--no-deps", *sorted((STAGE / "wheels").glob("*.whl"))], check=True)
    subprocess.run([python, "-I", "-m", "pip", "check"], check=True)
    lib = OUT / "python" / "lib" / f"python{lock['python']}"
    for name in UNUSED:
        shutil.rmtree(lib / name, ignore_errors=True)
    # compiled now, checked by content: the app's folder is read-only to the person
    subprocess.run([python, "-I", "-m", "compileall", "-q", "--invalidation-mode", "unchecked-hash", lib], check=False)
    for part in ("bin", "ui", "definitions"):
        shutil.copytree(STAGE / part, OUT / part)
    shutil.copy2(STAGE / "release.lock", OUT / "release.lock")
    size = sum(p.stat().st_size for p in OUT.rglob("*") if p.is_file() and not p.is_symlink())
    print(f"{OUT}: {size >> 20} MiB")


if __name__ == "__main__":
    main()
