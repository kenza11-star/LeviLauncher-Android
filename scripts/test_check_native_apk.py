import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from zipfile import ZipFile

import check_native_apk as validator


class NativeApkTest(unittest.TestCase):
    def verify(self, libraries, dependencies, wrong_abi=()):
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


if __name__ == "__main__":
    unittest.main()
