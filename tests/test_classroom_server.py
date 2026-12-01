"""Check the public server's transport contract without opening a browser."""
import gzip
import http.client
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
import tempfile
from threading import Thread
import unittest

from classroom_server import ClassroomHandler


class QuietHandler(ClassroomHandler):
    def log_message(self, *_):
        pass


class PublicServerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory()
        root = Path(cls.temp.name)
        cls.content = b'{"words":["academic","abstract"]}' * 100
        (root / 'deck.json').write_bytes(cls.content)
        (root / 'deck.json.gz').write_bytes(gzip.compress(cls.content, mtime=0))
        (root / 'classroom').mkdir()
        (root / 'classroom/index.html').write_text('<h1>Words</h1>', encoding='utf-8')
        for name in ('.env', 'words.db', 'backup.sqlite3', 'classroom_server.py', 'schema.sql', 'words.db.gz'):
            (root / name).write_text('private fixture', encoding='utf-8')
        (root / '.git').mkdir()
        (root / '.git/config').write_text('private fixture', encoding='utf-8')
        (root / 'classroom/app.js').write_text('const greeting="A little progress · every day";', encoding='utf-8')
        cls.server = ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietHandler, directory=cls.temp.name))
        cls.thread = Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join()
        cls.temp.cleanup()

    def request(self, path, headers=None, method='GET'):
        connection = http.client.HTTPConnection(*self.server.server_address, timeout=5)
        connection.request(method, path, headers=headers or {})
        response = connection.getresponse()
        result = response.status, response.headers, response.read()
        connection.close()
        return result

    def test_compressed_assets_decode_to_the_original_with_correct_type_and_size(self):
        status, headers, body = self.request('/deck.json?v=2', {'Accept-Encoding': 'br, gzip'})
        self.assertEqual(status, 200)
        self.assertEqual(headers['Content-Encoding'], 'gzip')
        self.assertEqual(headers['Content-Type'], 'application/json')
        self.assertEqual(int(headers['Content-Length']), len(body))
        self.assertEqual(gzip.decompress(body), self.content)
        self.assertEqual(headers['Vary'], 'Accept-Encoding')

    def test_clients_can_request_identity_or_disable_gzip(self):
        for encoding in ('identity', 'gzip;q=0', '*;q=1,gzip;q=0'):
            status, headers, body = self.request('/deck.json', {'Accept-Encoding': encoding})
            self.assertEqual(status, 200)
            self.assertNotIn('Content-Encoding', headers)
            self.assertEqual(body, self.content)

    def test_head_and_conditional_requests_work_for_compressed_assets(self):
        _, headers, body = self.request('/deck.json', {'Accept-Encoding': 'gzip;q=0.8'}, method='HEAD')
        self.assertEqual(body, b'')
        self.assertEqual(headers['Content-Encoding'], 'gzip')
        status, _, body = self.request('/deck.json', {'Accept-Encoding': 'gzip', 'If-Modified-Since': headers['Last-Modified']})
        self.assertEqual((status, body), (304, b''))

    def test_health_redirect_and_private_paths_keep_their_contract(self):
        status, headers, body = self.request('/api/health', {'Accept-Encoding': 'gzip'})
        self.assertEqual(status, 200)
        self.assertNotIn('Content-Encoding', headers)
        self.assertIn(b'"status":"ok"', body)
        status, headers, _ = self.request('/?join=ABC')
        self.assertEqual(status, 302)
        self.assertEqual(headers['Location'], '/classroom/?join=ABC')
        for path in ('/missing/', '/.env', '/words.db'):
            self.assertEqual(self.request(path)[0], 404)

    def test_private_files_are_blocked_even_if_accidentally_present_in_the_public_folder(self):
        for path in ('/.env', '/%2eenv', '/.git/config', '/%2egit/config', '/words.db', '/backup.sqlite3', '/schema.sql', '/classroom_server.py', '/words.db.gz'):
            self.assertEqual(self.request(path)[0], 404, path)

    def test_text_assets_declare_utf8_for_names_and_dictionary_punctuation(self):
        status, headers, body = self.request('/classroom/app.js')
        self.assertEqual(status, 200)
        self.assertIn('charset=utf-8', headers['Content-Type'])
        self.assertIn('·', body.decode('utf-8'))

    def test_symlinks_cannot_serve_a_file_outside_the_public_folder(self):
        with tempfile.TemporaryDirectory() as outside:
            target = Path(outside) / 'private.txt'
            target.write_text('private fixture', encoding='utf-8')
            link = Path(self.temp.name) / 'outside.txt'
            try:
                link.symlink_to(target)
            except OSError:
                self.skipTest('This Windows account cannot create symlinks; Linux CI also runs this check.')
            try:
                self.assertEqual(self.request('/outside.txt')[0], 404)
            finally:
                link.unlink()

    def test_private_file_aliases_are_blocked_and_compression_falls_back_safely(self):
        root = Path(self.temp.name)
        alias = root / 'public-name.txt'
        compressed = root / 'plain.json.gz'
        (root / 'plain.json').write_bytes(self.content)
        try:
            alias.symlink_to(root / '.env')
            compressed.symlink_to(root / '.env')
        except OSError:
            alias.unlink(missing_ok=True)
            self.skipTest('This account cannot create symlinks; Linux CI also runs this check.')
        try:
            self.assertEqual(self.request('/public-name.txt')[0], 404)
            status, headers, body = self.request('/plain.json', {'Accept-Encoding': 'gzip'})
            self.assertEqual(status, 200)
            self.assertNotIn('Content-Encoding', headers)
            self.assertEqual(body, self.content)
        finally:
            alias.unlink(missing_ok=True)
            compressed.unlink(missing_ok=True)

    def test_a_broken_compressed_alias_falls_back_to_the_original_asset(self):
        root = Path(self.temp.name)
        (root / 'loop.json').write_bytes(self.content)
        compressed = root / 'loop.json.gz'
        try:
            compressed.symlink_to(compressed)
        except OSError:
            self.skipTest('This account cannot create symlinks; Linux CI also runs this check.')
        try:
            status, headers, body = self.request('/loop.json', {'Accept-Encoding':'gzip'})
            self.assertEqual(status, 200)
            self.assertNotIn('Content-Encoding', headers)
            self.assertEqual(body, self.content)
        finally:
            compressed.unlink(missing_ok=True)


if __name__ == '__main__':
    unittest.main()
