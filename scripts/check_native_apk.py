#!/usr/bin/env python3
"""Reject APKs with missing or incompatible gxcore native dependencies."""
import re
import subprocess
import sys
import tempfile
from pathlib import Path
from zipfile import ZipFile

# Public Android NDK libraries available at the app's minimum API (28).
SYSTEM = {
    "libandroid.so", "liblog.so", "libdl.so", "libm.so", "libc.so",
    "libz.so", "libEGL.so", "libGLESv1_CM.so", "libGLESv2.so",
    "libGLESv3.so", "libjnigraphics.so", "libOpenSLES.so", "libOpenMAXAL.so",
    "libmediandk.so", "libcamera2ndk.so", "libvulkan.so", "libnativewindow.so",
    "libaaudio.so", "libneuralnetworks.so", "libsync.so",
}
PREFIX = "lib/arm64-v8a/"
GXCORE = PREFIX + "libgxcore.so"


def check(apk):
    with ZipFile(apk) as archive, tempfile.TemporaryDirectory() as directory:
        names = archive.namelist()
        pending = [("libgxcore.so", "launcher")]
        visited = set()
        while pending:
            library, parent = pending.pop()
            if library in visited:
                continue
            entry = PREFIX + library
            if names.count(entry) != 1:
                raise ValueError(f"{apk}: {parent} requires exactly one ARM64 {library}")
            path = Path(directory) / library
            path.write_bytes(archive.read(entry))
            header = subprocess.check_output(["readelf", "-h", str(path)], text=True)
            if not re.search(r"Machine:\s+AArch64\b", header) or not re.search(r"Type:\s+DYN\b", header):
                raise ValueError(f"{apk}: {library} is not an AArch64 shared object")
            if library == "libgxcore.so":
                symbols = subprocess.check_output(["readelf", "--dyn-syms", "--wide", str(path)], text=True)
                if not any(re.search(r"\b(?:FUNC|NOTYPE)\s+(?:GLOBAL|WEAK)\s+(?:DEFAULT|PROTECTED)\s+(?!UND\b)\S+\s+JNI_OnLoad(?:@\S+)?$", line.strip()) for line in symbols.splitlines()):
                    raise ValueError(f"{apk}: gxcore missing exported JNI_OnLoad")
                segments = subprocess.check_output(["readelf", "-lW", str(path)], text=True)
                loads = [line.split() for line in segments.splitlines() if line.strip().startswith("LOAD ")]
                if not loads or any(int(fields[-1], 16) < 16384 or (int(fields[1], 16) - int(fields[2], 16)) % 16384 for fields in loads):
                    raise ValueError(f"{apk}: gxcore has incompatible 16 KB LOAD segments")
            dynamic = subprocess.check_output(["readelf", "-d", str(path)], text=True)
            needed = set(re.findall(r"\(NEEDED\).*?\[([^\]]+)\]", dynamic))
            if library == "libgxcore.so" and not needed:
                raise ValueError(f"{apk}: gxcore has no readable DT_NEEDED entries")
            visited.add(library)
            for dependency in sorted(needed - SYSTEM):
                if not re.fullmatch(r"[A-Za-z0-9_.+-]+\.so(?:\.[0-9]+)*", dependency):
                    raise ValueError(f"{apk}: {library} has unsupported dependency {dependency!r}")
                pending.append((dependency, library))
        print(f"{apk}: gxcore dependency graph verified: {', '.join(sorted(visited))}")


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
