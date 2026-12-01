"""Build an isolated interactive demo from the real classroom UI."""
import argparse
from pathlib import Path
import shutil

ROOT = Path(__file__).resolve().parents[1]


def build_demo(classroom_dir, output):
    output.mkdir(parents=True, exist_ok=True)
    for name in ('app.js', 'study-model.js', 'report-model.js', 'base.css', 'cloud.css', 'design.css', 'fonts.css', 'academic_words.json', 'favicon.svg'):
        source = classroom_dir / name
        if source.exists():
            shutil.copyfile(source, output / name)
    if (classroom_dir / 'fonts').exists():
        shutil.copytree(classroom_dir / 'fonts', output / 'fonts', dirs_exist_ok=True)
    html = (classroom_dir / 'index.html').read_text(encoding='utf-8')
    html = html.replace('Words · Your classroom', 'Words · Interactive design demo')
    html = html.replace('<script src="./config.js" defer></script><script src="./supabase.js" defer></script>', '<script src="./demo.js" defer></script>')
    html = html.replace('Learn the Academic Word List together. Private teacher and student accounts with shared classroom progress.', 'Explore Words with a fictional classroom. Try student and teacher views, practice, assignments, and reports without an account.')
    html = html.replace('<body>', '<body class="demo-mode">')
    html = html.replace('</head>', '<link rel="stylesheet" href="./demo.css"></head>')
    (output / 'index.html').write_text(html, encoding='utf-8')
    shutil.copyfile(ROOT / 'demo/adapter.js', output / 'demo.js')
    shutil.copyfile(ROOT / 'demo/demo.css', output / 'demo.css')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--classroom-dir', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    build_demo(args.classroom_dir, args.output)
