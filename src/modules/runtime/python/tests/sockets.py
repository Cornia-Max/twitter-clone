"""The standard library's HTTP client and server on our sockets, with a page that is played by this file."""
import json
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, sys.argv[1])
import _mirror  # noqa: E402

seen = []
incoming = [{'id': 7, 'method': 'POST', 'target': '/echo?x=1', 'headers': {'Host': 'localhost:8000'}, 'body': 'ping'}]
chunks = ['data: a\n\n', 'data: b\n\n']


def call(name, payload=None):
    seen.append((name, payload))
    if name == 'net.resolve':
        return None if payload['host'].endswith('.invalid') else '93.184.216.34'
    if name == 'net.connect' and payload['port'] == 81:
        raise _mirror.HostError('refused', 'ECONNREFUSED')
    if name == 'net.fetch':
        if payload['url'].endswith('/stream'):
            return {'status': 200, 'headers': {'content-type': 'text/event-stream'}, 'stream': 3}
        return {'status': 404 if 'missing' in payload['url'] else 200, 'body': 'aGkA/w==', 'encoding': 'base64',
                'headers': {'content-type': 'application/octet-stream', 'set-cookie': 'a=1\nb=2', 'content-encoding': 'br'}}
    if name == 'net.chunk':
        return chunks.pop(0) if chunks else None
    if name == 'net.accept':
        return incoming.pop(0) if incoming else None
    return None


_mirror.call = call
from _mirror import _sockets  # noqa: E402

_sockets.install()
import http.client  # noqa: E402
import http.server  # noqa: E402
import urllib.error  # noqa: E402
import urllib.request  # noqa: E402

result = {}
connection = http.client.HTTPSConnection('example.com')
for _ in range(2):
    connection.request('PUT', '/file?q=a%20b', body=b'\x00\xff', headers={'X-Test': 'yes'})
    answer = connection.getresponse()
    result['body'] = list(answer.read())
result['cookies'] = answer.headers.get_all('set-cookie')
result['request'] = next(p for n, p in seen if n == 'net.fetch')
result['stream'] = urllib.request.urlopen('http://example.com/stream').read().decode()


def failure(url):
    try:
        urllib.request.urlopen(url)
    except urllib.error.URLError as error:
        return str(error)


result['failures'] = [failure(u) for u in ('http://nope.invalid/', 'http://example.com:81/', 'http://example.com/missing')]


class Echo(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        body = self.rfile.read(int(self.headers['content-length']))
        self.send_response(201)
        self.send_header('Content-Type', 'text/plain')
        self.end_headers()
        self.wfile.write(self.path.encode() + b' ' + body)

    def log_message(self, *args):
        pass


with http.server.HTTPServer(('0.0.0.0', 8000), Echo) as server:
    server.handle_request() if server.socket.wait(0) else None
result['answered'] = next(p for n, p in seen if n == 'net.respond')
result['unlistened'] = ('net.unlisten', {'port': 8000}) in seen
print(json.dumps(result))
