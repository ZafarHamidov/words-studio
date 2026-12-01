"""Build output must never overlap the code or word data being copied."""
from pathlib import Path
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
from build_pages import build, validate_output


class BuildOutputTests(unittest.TestCase):
    def test_build_refuses_source_directories_before_writing_any_files(self):
        for path in (ROOT, ROOT.parent, ROOT / 'classroom', ROOT / 'classroom/output', ROOT / 'data', ROOT / 'scripts/output'):
            with self.assertRaises(ValueError, msg=str(path)):
                build(path)

    def test_generated_site_and_explicit_temporary_output_are_allowed(self):
        self.assertEqual(validate_output(ROOT / '_site'), ROOT / '_site')
        with tempfile.TemporaryDirectory() as folder:
            self.assertEqual(validate_output(Path(folder)), Path(folder).resolve())


if __name__ == '__main__':
    unittest.main()
