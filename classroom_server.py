"""Serve the public classroom bundle, without exposing local study databases."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit


class ClassroomHandler(SimpleHTTPRequestHandler):
    def list_directory(self, path):
        self.send_error(404)

    def do_GET(self):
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

    def end_headers(self):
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
