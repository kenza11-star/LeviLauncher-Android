#!/usr/bin/env python3
"""Reject APKs that would fail to dlopen gxcore due to missing native dependencies."""
import re
import subprocess
import sys
import tempfile
from pathlib import Path
from zipfile import ZipFile

SYSTEM = {"libandroid.so", "liblog.so", "libdl.so", "libm.so", "libc.so"}
PREFIX = "lib/arm64-v8a/"
GXCORE = PREFIX + "libgxcore.so"


def check(apk):
    with ZipFile(apk) as archive, tempfile.TemporaryDirectory() as directory:
        names = archive.namelist()
        if names.count(GXCORE) != 1:
            raise ValueError(f"{apk}: expected exactly one ARM64 libgxcore.so")
        core = Path(directory) / "libgxcore.so"
        core.write_bytes(archive.read(GXCORE))
        header = subprocess.check_output(["readelf", "-h", str(core)], text=True)
        if not re.search(r"Machine:\s+AArch64\b", header):
            raise ValueError(f"{apk}: gxcore is not AArch64")
        dynamic = subprocess.check_output(["readelf", "-d", str(core)], text=True)
        needed = set(re.findall(r"\(NEEDED\).*?\[([^\]]+)\]", dynamic))
        if not needed:
            raise ValueError(f"{apk}: gxcore has no readable DT_NEEDED entries")
        missing = sorted(lib for lib in needed - SYSTEM if PREFIX + lib not in names)
        if missing:
            raise ValueError(f"{apk}: gxcore missing native dependencies: {', '.join(missing)}")
        print(f"{apk}: gxcore dependencies verified: {', '.join(sorted(needed))}")


def main():
    root = Path(sys.argv[1])
    apks = [root] if root.is_file() else sorted(root.rglob("*.apk"))
    if not apks:
        raise ValueError(f"No APKs found in {root}")
    for apk in apks:
        check(apk)


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, subprocess.CalledProcessError) as error:
        sys.exit(str(error))
