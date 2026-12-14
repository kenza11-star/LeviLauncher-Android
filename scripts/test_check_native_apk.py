import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from zipfile import ZipFile

import check_native_apk as validator


class NativeApkTest(unittest.TestCase):
    def verify(self, libraries, dependencies, wrong_abi=(), jni=True, alignment="0x4000"):
        with tempfile.TemporaryDirectory() as directory:
            apk = Path(directory) / "test.apk"
            with ZipFile(apk, "w") as archive:
                for library in libraries:
                    archive.writestr(validator.PREFIX + library, library.encode())

            def readelf(command, text):
                name = Path(command[-1]).name
                if command[1] == "-h":
                    machine = "ARM" if name in wrong_abi else "AArch64"
                    return f"Machine: {machine}\nType: DYN (Shared object file)"
                if command[1] == "--dyn-syms":
                    return "  7: 0000000000012340 64 FUNC GLOBAL DEFAULT 12 JNI_OnLoad" if jni else "  7: 0000000000000000 0 FUNC GLOBAL DEFAULT UND JNI_OnLoad"
                if command[1] == "-lW":
                    return f"  LOAD 0x000000 0x000000 0x000000 0x001000 0x001000 R E {alignment}"
                return "\n".join(f"(NEEDED) Shared library: [{dep}]" for dep in dependencies.get(name, ()))

            with patch.object(validator.subprocess, "check_output", side_effect=readelf):
                validator.check(apk)

    def test_missing_transitive_dependency(self):
        with self.assertRaisesRegex(ValueError, "libmiddle.so requires exactly one ARM64 libleaf.so"):
            self.verify(["libgxcore.so", "libmiddle.so"], {
                "libgxcore.so": ["libmiddle.so"], "libmiddle.so": ["libleaf.so"]})

    def test_wrong_abi_in_transitive_dependency(self):
        with self.assertRaisesRegex(ValueError, "libmiddle.so is not an AArch64 shared object"):
            self.verify(["libgxcore.so", "libmiddle.so"], {
                "libgxcore.so": ["libmiddle.so"]}, wrong_abi=["libmiddle.so"])

    def test_valid_graph_with_cycle_and_system_library(self):
        self.verify(["libgxcore.so", "libmiddle.so"], {
            "libgxcore.so": ["libmiddle.so", "libc.so"], "libmiddle.so": ["libgxcore.so", "liblog.so"]})

    def test_missing_jni_entrypoint(self):
        with self.assertRaisesRegex(ValueError, "gxcore missing exported JNI_OnLoad"):
            self.verify(["libgxcore.so"], {"libgxcore.so": ["libc.so"]}, jni=False)

    def test_incompatible_page_alignment(self):
        with self.assertRaisesRegex(ValueError, "gxcore has incompatible 16 KB LOAD segments"):
            self.verify(["libgxcore.so"], {"libgxcore.so": ["libc.so"]}, alignment="0x1000")


if __name__ == "__main__":
    unittest.main()
