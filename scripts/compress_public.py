"""Precompress public text assets once during the build."""
import argparse
import gzip
from pathlib import Path

TEXT_TYPES = {'.html', '.css', '.js', '.json', '.svg'}


def compress_public(directory: Path):
    for path in directory.rglob('*'):
        if not path.is_file() or path.suffix not in TEXT_TYPES:
            continue
        content = path.read_bytes()
        compressed = gzip.compress(content, compresslevel=9, mtime=0)
        target = path.with_name(path.name + '.gz')
        if len(content) > 200 and len(compressed) < len(content):
            target.write_bytes(compressed)
        else:
            target.unlink(missing_ok=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--directory', type=Path, required=True)
    compress_public(parser.parse_args().directory)
