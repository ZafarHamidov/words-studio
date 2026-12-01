"""Serve the public classroom bundle, without exposing local study databases."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit, urlunsplit


def accepts_gzip(header):
    encodings = {}
    for value in header.lower().split(','):
        name, *parameters = value.strip().split(';')
        quality = 1.0
        for parameter in parameters:
            key, _, content = parameter.strip().partition('=')
            if key == 'q':
                try:
                    quality = float(content)
                except ValueError:
                    quality = 0.0
        encodings[name] = quality
    return encodings.get('gzip', encodings.get('*', 0)) > 0


def private_parts(parts):
    suffixes = ('.py', '.pyc', '.sql', '.db', '.db-wal', '.db-shm', '.sqlite', '.sqlite3', '.sqlite3-wal', '.sqlite3-shm')
    return any(part.startswith('.') or part.lower().removesuffix('.gz').endswith(suffixes) for part in parts)


class ClassroomHandler(SimpleHTTPRequestHandler):
    compressed = False

    def list_directory(self, path):
        self.send_error(404)

    def do_GET(self):
        self.compressed = False
        route = urlsplit(self.path)
        if route.path == '/api/health':
            body = b'{"status":"ok","edition":"classroom"}'
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            if self.command != 'HEAD':
                self.wfile.write(body)
        elif route.path == '/':
            self.send_response(302)
            self.send_header('Location', '/classroom/' + ('?' + route.query if route.query else ''))
            self.send_header('Content-Length', '0')
            self.end_headers()
        else:
            super().do_GET() if self.command != 'HEAD' else super().do_HEAD()

    def do_HEAD(self):
        self.do_GET()

    def send_head(self):
        self.compressed = False
        route = urlsplit(self.path)
        parts = unquote(route.path).replace('\\', '/').split('/')
        if private_parts(parts):
            self.send_error(404)
            return None
        root = Path(self.directory).resolve()
        try:
            source = Path(self.translate_path(route.path)).resolve()
        except (OSError, ValueError, RuntimeError):
            self.send_error(404)
            return None
        if not source.is_relative_to(root):
            self.send_error(404)
            return None
        if private_parts(source.relative_to(root).parts):
            self.send_error(404)
            return None
        compressed = source.with_name(source.name + '.gz')
        try:
            resolved_compressed = compressed.resolve()
            safe_compressed = resolved_compressed.is_relative_to(root) and not private_parts(resolved_compressed.relative_to(root).parts)
        except (OSError, ValueError, RuntimeError):
            safe_compressed = False
        if (source.suffix in {'.html', '.css', '.js', '.json', '.svg'}
                and source.is_file() and compressed.is_file() and safe_compressed
                and accepts_gzip(self.headers.get('Accept-Encoding', ''))):
            self.compressed = True
            original = self.path
            self.path = urlunsplit((route.scheme, route.netloc, route.path + '.gz', route.query, route.fragment))
            try:
                return super().send_head()
            finally:
                self.path = original
        return super().send_head()

    def guess_type(self, path):
        content_type = super().guess_type(path[:-3] if self.compressed and path.endswith('.gz') else path)
        if content_type.startswith('text/') or content_type in {'application/javascript', 'image/svg+xml'}:
            return content_type + '; charset=utf-8'
        return content_type

    def end_headers(self):
        self.send_header('Vary', 'Accept-Encoding')
        if self.compressed:
            self.send_header('Content-Encoding', 'gzip')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Referrer-Policy', 'no-referrer')
        self.send_header('X-Frame-Options', 'DENY')
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--host', default='0.0.0.0')
    parser.add_argument('--port', type=int, default=8080)
    parser.add_argument('--directory', type=Path, default=Path(__file__).parent / 'public')
    args = parser.parse_args()
    handler = partial(ClassroomHandler, directory=str(args.directory.resolve()))
    ThreadingHTTPServer((args.host, args.port), handler).serve_forever()
