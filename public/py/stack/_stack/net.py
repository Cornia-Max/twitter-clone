"""
Bytes from the real Hugging Face Hub, which answers browsers directly. Only reads, and never with the player's token: that
one belongs to this world.
"""
import json
import re
import socket
import sys
import time

import _mirror

HOSTS = ('huggingface.co', 'hf.co', 'datasets-server.huggingface.co', 'www.huggingface.co')
#: Weights up to this size are downloaded for real, bigger ones when a small enough part of them is computed.
EAGER_BYTES = 600e6
#: Files that are fetched whole on first use and kept in the browser's cache.
WHOLE_BYTES = 1.3e9
_CACHE = 'mirrorworld-hub'
_PASSED_ON = ('range', 'accept')
_blobs = {}

try:
    import js
except ImportError:
    js = None


def offline(host='huggingface.co'):
    return socket.gaierror(-3, 'Temporary failure in name resolution')


def fetch(url, method='GET', headers=None):
    """(status, headers, bytes) of a real address. Waits as long as the Hub asks for when it is asked too often."""
    for attempt in (1, 2):
        status, found, body = _fetch(url, method, headers)
        if status != 429:
            break
        wait = re.search(r'\bt=(\d+)', found.get('ratelimit', ''))
        seconds = min(int(wait[1]) + 1 if wait else 60, 301)
        print(f'Rate limited. Waiting {seconds}s before retry [Retry {attempt}/2].', file=sys.stderr, flush=True)
        time.sleep(seconds)
    return status, found, body


def _fetch(url, method, headers):
    headers = {k: v for k, v in (headers or {}).items() if k.lower() in _PASSED_ON}
    if js is None:
        return _fetch_natively(url, method, headers)
    if _mirror.can_wait():
        from pyodide.ffi import to_js
        options = to_js({'method': method, 'headers': headers, 'credentials': 'omit'}, dict_converter=js.Object.fromEntries)
        try:
            answer = _mirror.wait(js.fetch, url, options)
            body = _mirror.wait(answer.arrayBuffer).to_bytes()
        except Exception as error:
            if type(error).__name__ != 'JsException':
                raise
            raise offline() from None
        found = {k: v for k, v in (pair.to_py() for pair in js.Array.from_(answer.headers.entries()))}
        return answer.status, found, body
    request = js.XMLHttpRequest.new()
    request.open(method, url, False)
    request.responseType = 'arraybuffer'
    for name, value in headers.items():
        request.setRequestHeader(name, value)
    try:
        request.send()
    except Exception:
        raise offline() from None
    lines = (line.partition(':') for line in (request.getAllResponseHeaders() or '').split('\r\n') if line)
    body = request.response.to_bytes() if request.response else b''
    return request.status, {k.lower(): v.strip() for k, _, v in lines}, body


def _fetch_natively(url, method, headers):
    """Outside the browser, where the tests run."""
    import urllib.error
    import urllib.request
    request = urllib.request.Request(url, method=method, headers={'User-Agent': 'python', **headers})
    try:
        with urllib.request.urlopen(request, timeout=50) as answer:
            return answer.status, {k.lower(): v for k, v in answer.headers.items()}, answer.read()
    except urllib.error.HTTPError as error:
        return error.code, {k.lower(): v for k, v in error.headers.items()}, error.read()


def get_json(url):
    status, _, body = fetch(url)
    return json.loads(body) if status == 200 else None


# -- large files ----------------------------------------------------------------------------------------------------------


def download(url, size, advance=None):
    """Keeps the whole file ready in the browser. `advance(bytes)` hears of what has arrived."""
    if url in _blobs:
        if advance:
            advance(size)
        return
    if js is None or not _mirror.can_wait():
        return
    cache = _open_cache()
    if cache:
        hit = _mirror.wait(cache.match, url)
        if hit:
            _blobs[url] = _mirror.wait(hit.blob)
            if advance:
                advance(size)
            return
    try:
        answer = _mirror.wait(js.fetch, url)
        reader = answer.body.getReader()
        parts, waiting = js.Array.new(), 0
        while True:
            step = _mirror.wait(reader.read)
            if step.done:
                break
            parts.push(step.value)
            waiting += step.value.length
            if advance and waiting > 4e6:
                advance(waiting)
                waiting = 0
        if advance and waiting:
            advance(waiting)
    except Exception as error:
        if type(error).__name__ != 'JsException':
            raise
        raise offline() from None
    blob = _blobs[url] = js.Blob.new(parts)
    if cache:
        try:
            _make_room(cache)
            _mirror.wait(cache.put, url, js.Response.new(blob))
        except Exception:
            pass  # The browser grants no more storage: it will be downloaded again next time.


def forget(url):
    """The file is on the disk now."""
    _blobs.pop(url, None)


def _open_cache():
    try:
        return _mirror.wait(js.caches.open, _CACHE)
    except Exception:
        return None


def _make_room(cache, keep=3):
    """A handful of small models is worth keeping, not a whole Hub."""
    known = _mirror.wait(cache.keys)
    for entry in [known[i] for i in range(known.length)][:max(0, known.length - keep)]:
        _mirror.wait(cache.delete, entry)


def read(url, start, size, whole):
    """A part of a remote file whose length is `whole`."""
    if url not in _blobs and whole <= WHOLE_BYTES and js is not None and _mirror.can_wait():
        from _mirror_js import progress
        name, done = url.rpartition('/')[2], [0]

        def advance(count):
            done[0] += count
            progress(f'Downloading {name} ({done[0] / 1e6:,.0f} of {whole / 1e6:,.0f} MB)')
        try:
            download(url, whole, advance)
        finally:
            progress('')
    blob = _blobs.get(url)
    if blob is not None:
        return js.FileReaderSync.new().readAsArrayBuffer(blob.slice(start, start + size)).to_bytes()
    parts = []
    for at in range(start, start + size, 1 << 25):
        end = min(at + (1 << 25), start + size) - 1
        status, _, body = fetch(url, headers={'range': f'bytes={at}-{end}'})
        if status not in (200, 206):
            raise OSError(f'{url} answered {status}')
        parts.append(body[at:end + 1] if status == 200 else body)
    return b''.join(parts)
