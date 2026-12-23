"""
Sockets that speak HTTP with the simulated internet. Client libraries (http.client, urllib3, requests, httpx, aiohttp)
run unmodified: what they send is parsed here and answered by the page's network. Servers get the requests other programs
and browser windows make to this machine's ports.
"""
import asyncio
import base64
import errno
import io
import itertools
from json import dumps, loads  # Its own: a program may replace what is in the module.
import socket as _socket_module
import ssl
import sys
import threading
from http import HTTPStatus

import _mirror

_numbers = itertools.count(1000)
_LOCAL = ('', '0.0.0.0', '127.0.0.1', 'localhost', '::', '::1')
_ports = itertools.count(40960)

_FAILURES = {
    'ENOTFOUND': lambda host: _socket_module.gaierror(-2, 'Name or service not known'),
    'ERR_INTERNET_DISCONNECTED': lambda host: _socket_module.gaierror(-3, 'Temporary failure in name resolution'),
    'ECONNREFUSED': lambda host: ConnectionRefusedError(errno.ECONNREFUSED, 'Connection refused'),
    'ECONNRESET': lambda host: ConnectionResetError(errno.ECONNRESET, 'Connection reset by peer'),
    'ETIMEDOUT': lambda host: TimeoutError(errno.ETIMEDOUT, 'Connection timed out'),
    'EFBIG': lambda host: OSError(errno.EFBIG, f'The file on {host} is larger than the 64 MB Mirrorworld brings here'),
    'EPROTO': lambda host: ssl.SSLError(1, '[SSL: TLSV1_ALERT_INTERNAL_ERROR] tlsv1 alert internal error (_ssl.c:1032)'),
}


def _certificate_error(host, reason):
    error = ssl.SSLCertVerificationError(
        1, f'[SSL: CERTIFICATE_VERIFY_FAILED] certificate verify failed: {reason} (_ssl.c:1032)')
    error.verify_message = reason
    error.reason = 'CERTIFICATE_VERIFY_FAILED'
    return error


def _failure(error, host):
    if error.code == 'CERT_HAS_EXPIRED':
        return _certificate_error(host, 'certificate has expired')
    make = _FAILURES.get(error.code)
    return make(host) if make else ConnectionError(str(error))


def _resolve(host):
    if host in _LOCAL:
        return '127.0.0.1'
    if host.replace('.', '').isdigit():
        return host
    address = _mirror.call('net.resolve', {'host': host})
    if address is None:
        raise _socket_module.gaierror(-2, 'Name or service not known')
    return address


def _message(data):
    """Splits an HTTP message into its first line, headers and body once all of it is there."""
    end = data.find(b'\r\n\r\n')
    if end < 0:
        return None
    first, *lines = bytes(data[:end]).decode('latin-1').split('\r\n')
    headers = [(k.strip(), v.strip()) for k, _, v in (line.partition(':') for line in lines)]
    known = {k.lower(): v for k, v in headers}
    rest = data[end + 4:]
    if 'chunked' in known.get('transfer-encoding', '').lower():
        body = b''
        while True:
            at = rest.find(b'\r\n')
            if at < 0:
                return None
            size = int(bytes(rest[:at]).split(b';')[0], 16)
            if len(rest) < at + 4 + size:
                return None
            if not size:
                return first, headers, body, len(data) - len(rest) + at + 4
            body += bytes(rest[at + 2:at + 2 + size])
            rest = rest[at + 4 + size:]
    size = int(known.get('content-length', 0))
    if len(rest) < size:
        return None
    return first, headers, bytes(rest[:size]), end + 4 + size


def _pack(body):
    try:
        return {'body': body.decode('utf-8'), 'encoding': 'utf8'}
    except UnicodeDecodeError:
        return {'body': base64.b64encode(body).decode(), 'encoding': 'base64'}


def _unpack(message):
    text = message.get('body') or ''
    return base64.b64decode(text) if message.get('encoding') == 'base64' else text.encode()


def _answer_here(server, sent):
    """A program that asks its own server where it cannot stand aside for it."""
    connection = Socket()
    connection._peer, connection._name = ('127.0.0.1', next(_ports)), server.socket._name
    connection._inbox += sent
    connection._finish = lambda: None
    server.process_request(connection, connection._peer)
    return bytes(connection._sent)


def _exchange(sent, host, port, tls):
    """Answers one request: raw response bytes, how much of `sent` it used, and the stream that follows if any."""
    parsed = _message(sent)
    if parsed is None:
        return None
    first, headers, body, used = parsed
    if port in _background and _resolve(host) == '127.0.0.1' and not _mirror.can_wait():
        return _answer_here(_background[port], bytes(sent[:used])), used, None
    method, target, *_ = first.split(' ')
    names = {k.lower(): v for k, v in headers}
    name = names.get('host') or host
    if target.startswith('/'):
        plain = (tls and port == 443) or (not tls and port == 80)
        target = f'{"https" if tls else "http"}://{name if plain or ":" in name else f"{name}:{port}"}{target}'
    request = {'url': target, 'method': method, 'headers': {k.lower(): v for k, v in headers}, 'body': None}
    if body:
        request.update(_pack(body))
    try:
        answer = _mirror.call('net.fetch', request)
    except _mirror.HostError as error:
        raise _failure(error, host) from None
    if answer is None:
        raise ConnectionResetError(errno.ECONNRESET, 'Connection reset by peer')
    status = answer['status']
    content = _unpack(answer)
    try:
        reason = HTTPStatus(status).phrase
    except ValueError:
        reason = 'Unknown'
    lines = [f'HTTP/1.1 {status} {reason}']
    for key, value in (answer.get('headers') or {}).items():
        if key.lower() in ('content-encoding', 'transfer-encoding', 'connection'):
            continue
        if key.lower() == 'content-length' and method != 'HEAD':
            continue
        for part in str(value).split('\n'):
            lines.append(f'{key}: {part}')
    stream = answer.get('stream')
    if stream:
        lines.append('transfer-encoding: chunked')
    elif method != 'HEAD' and status not in (204, 304):
        lines.append(f'content-length: {len(content)}')
    else:
        content = b''
    return '\r\n'.join(lines).encode('latin-1', 'replace') + b'\r\n\r\n' + content, used, stream


class Socket(_socket_module.SocketType):
    """The part of socket.socket that HTTP clients and servers use."""

    def __init__(self, family=_socket_module.AF_INET, type=_socket_module.SOCK_STREAM, proto=0, fileno=None):
        self._family = _socket_module.AF_INET if family == -1 else family
        self._kind = _socket_module.SOCK_STREAM if type == -1 else type
        self._number = next(_numbers) if fileno is None else fileno
        self._timeout = _socket_module.getdefaulttimeout()
        self._peer = None
        self._name = ('0.0.0.0', 0)
        self._host = ''
        self._sent = bytearray()
        self._inbox = bytearray()
        self._request = None
        self._stream = None
        self._listening = False
        self._queued = None
        self._ended = False
        self._files = 0
        self._closing = False
        self.tls = False
        self.server_hostname = None

    family = property(lambda self: self._family)
    type = property(lambda self: self._kind)
    proto = property(lambda self: 0)
    timeout = property(lambda self: self._timeout)

    def __repr__(self):
        return f'<socket.socket fd={self._number}, family=2, type=1, proto=0, laddr={self._name}>'

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()

    def __del__(self):
        pass

    def fileno(self):
        return self._number

    def settimeout(self, value):
        self._timeout = value

    def gettimeout(self):
        return self._timeout

    def setblocking(self, flag):
        self._timeout = None if flag else 0.0

    def getblocking(self):
        return self._timeout != 0.0

    def setsockopt(self, *args):
        pass

    def getsockopt(self, level, option, size=0):
        return 0 if not size else b'\0' * size

    def set_inheritable(self, flag):
        pass

    def getsockname(self):
        return self._name

    def getpeername(self):
        if self._peer is None:
            raise OSError(errno.ENOTCONN, 'Transport endpoint is not connected')
        return self._peer

    def detach(self):
        return self._number

    # Client side

    def connect(self, address):
        host, port = address[0], address[1]
        ip = _resolve(host)
        try:
            _mirror.call('net.connect', {'host': self._host or host, 'port': port})
        except _mirror.HostError as error:
            raise _failure(error, host) from None
        self._peer = (ip, port)
        self._host = self._host or host
        self._name = ('172.17.0.2', next(_ports))

    def connect_ex(self, address):
        try:
            self.connect(address)
        except OSError as error:
            return error.errno or errno.ECONNREFUSED
        return 0

    def send(self, data, flags=0):
        if self._closing:
            raise OSError(errno.EBADF, 'Bad file descriptor')
        view = memoryview(data).cast('B')
        self._sent += view
        return len(view)

    def sendall(self, data, flags=0):
        self.send(data)

    def sendto(self, data, *rest):
        return len(data)

    def write(self, data):
        return self.send(data)

    def recv(self, size, flags=0):
        if not self._inbox and self._stream is not None:
            piece = _mirror.call('net.chunk', {'id': self._stream})
            if piece is None:
                self._stream = None
                self._inbox += b'0\r\n\r\n'
            else:
                piece = piece.encode()
                self._inbox += b'%x\r\n%s\r\n' % (len(piece), piece)
        elif not self._inbox and not self._request and self._sent:
            answer = _exchange(self._sent, self._host, self._peer[1], self.tls)
            if answer is None:
                raise TimeoutError('timed out')
            data, used, self._stream = answer
            del self._sent[:used]
            self._inbox += data
        data = bytes(self._inbox[:size])
        if not flags & 2:  # MSG_PEEK
            del self._inbox[:size]
        return data

    read = recv

    def recv_into(self, buffer, nbytes=0, flags=0):
        data = self.recv(nbytes or len(memoryview(buffer).cast('B')))
        memoryview(buffer).cast('B')[:len(data)] = data
        return len(data)

    def makefile(self, mode='r', buffering=None, *, encoding=None, errors=None, newline=None):
        raw = _Raw(self)
        self._files += 1
        if 'b' in mode and buffering == 0:
            return raw
        size = buffering if buffering and buffering > 0 else io.DEFAULT_BUFFER_SIZE
        if 'r' in mode and 'w' in mode:
            stream = io.BufferedRWPair(raw, raw, size)
        elif 'w' in mode:
            stream = io.BufferedWriter(raw, size)
        else:
            stream = io.BufferedReader(raw, size)
        return stream if 'b' in mode else io.TextIOWrapper(stream, encoding, errors, newline)

    def _release(self):
        self._files -= 1
        if self._closing and self._files <= 0:
            self._finish()

    def shutdown(self, how):
        if how != _socket_module.SHUT_RD:
            self._finish()

    def close(self):
        self._closing = True
        if self._files <= 0:
            self._finish()

    def _finish(self):
        """The server has written its whole answer."""
        if self._ended:
            return
        if self._listening:
            self._ended = True
            _mirror.call('net.unlisten', {'port': self._name[1]})
        elif self._request is not None and self._sent:
            self._ended = True
            respond(self._request, self._sent)

    # Server side

    def bind(self, address):
        self._name = (address[0], address[1] or next(_ports))

    def listen(self, backlog=128):
        if self._listening:
            return
        try:
            _mirror.call('net.listen', {'port': self._name[1]})
        except _mirror.HostError:
            raise OSError(errno.EADDRINUSE, 'Address already in use') from None
        self._listening = True

    def wait(self, seconds):
        """Whether a connection is there within that time."""
        if self._queued is None:
            self._queued = _mirror.call('net.accept', {'port': self._name[1], 'ms': int(seconds * 1000)})
        return self._queued is not None

    def accept(self):
        limit = self._timeout
        while not self.wait(1 if limit is None else min(limit, 1)):
            if limit is not None:
                if limit <= 1:
                    raise BlockingIOError(errno.EAGAIN, 'Resource temporarily unavailable') if not limit else TimeoutError('timed out')
                limit -= 1
        incoming, self._queued = self._queued, None
        connection = Socket()
        connection._peer = ('127.0.0.1', next(_ports))
        connection._name = self._name
        connection._request = incoming['id']
        connection._inbox += raw_request(incoming)
        return connection, connection._peer

    # What TLS wrappers ask for

    def version(self):
        return 'TLSv1.3' if self.tls else None

    def cipher(self):
        return ('TLS_AES_256_GCM_SHA384', 'TLSv1.3', 256)

    def selected_alpn_protocol(self):
        return 'http/1.1' if self.tls else None

    def getpeercert(self, binary_form=False):
        name = self.server_hostname or self._host
        if binary_form:
            return b''
        return {'subject': ((('commonName', name),),), 'subjectAltName': (('DNS', name),)}

    def do_handshake(self, block=False):
        pass

    def unwrap(self):
        return self

    def pending(self):
        return len(self._inbox)


class _Raw(io.RawIOBase):
    def __init__(self, sock):
        self._sock = sock

    def readable(self):
        return True

    def writable(self):
        return True

    def readinto(self, buffer):
        return self._sock.recv_into(buffer)

    def write(self, data):
        return self._sock.send(data)

    def fileno(self):
        return self._sock.fileno()

    def close(self):
        if not self.closed:
            super().close()
            self._sock._release()


def raw_request(incoming):
    body = _unpack(incoming)
    headers = {k.lower(): v for k, v in incoming['headers'].items()}
    headers.pop('transfer-encoding', None)
    headers['connection'] = 'close'
    if body or incoming['method'] in ('POST', 'PUT', 'PATCH'):
        headers['content-length'] = str(len(body))
    head = '\r\n'.join([f'{incoming["method"]} {incoming["target"]} HTTP/1.1', *(f'{k}: {v}' for k, v in headers.items())])
    return head.encode('latin-1', 'replace') + b'\r\n\r\n' + body


def respond(request, sent):
    head, _, body = bytes(sent).partition(b'\r\n\r\n')
    first, *lines = head.decode('latin-1').split('\r\n')
    headers = {}
    for line in lines:
        key, _, value = line.partition(':')
        key, value = key.strip().lower(), value.strip()
        headers[key] = f'{headers[key]}\n{value}' if key in headers else value
    if 'chunked' in headers.pop('transfer-encoding', ''):
        out = b''
        while body:
            size, _, body = body.partition(b'\r\n')
            length = int(size.split(b';')[0] or b'0', 16)
            if not length:
                break
            out += body[:length]
            body = body[length + 2:]
        body = out
    status = first.split(' ')[1] if ' ' in first else '502'
    _mirror.tell('net.respond', {'id': request, 'status': int(status), 'headers': headers, **_pack(body)})


def getaddrinfo(host, port, family=0, type=0, proto=0, flags=0):
    ip = _resolve(host.decode() if isinstance(host, bytes) else host or '127.0.0.1')
    number = {'http': 80, 'https': 443, None: 0}.get(port, port)
    _names[ip] = host
    return [(_socket_module.AF_INET, _socket_module.SOCK_STREAM, 6, '', (ip, int(number)))]


#: The name an address was looked up for: the page's network goes by names.
_names = {}


def create_connection(address, timeout=None, source_address=None, *, all_errors=False):
    sock = Socket()
    if isinstance(timeout, (int, float)):
        sock.settimeout(timeout)
    sock._host = address[0]
    sock.connect(address)
    return sock


def _wrap(context, sock, server_side=False, do_handshake_on_connect=True, suppress_ragged_eofs=True,
          server_hostname=None, session=None):
    sock.tls = True
    sock.server_hostname = server_hostname
    if server_hostname:
        sock._host = server_hostname
    return sock


def _connect_by_address(self, address):
    """Libraries that look the name up themselves connect to the number; the name is remembered."""
    self._host = self._host or _names.get(address[0], address[0])
    _plain_connect(self, address)


_plain_connect = Socket.connect
Socket.connect = _connect_by_address


# --------------------------------------------------------------------------------------------------------- asyncio


class Transport(asyncio.Transport):
    def __init__(self, loop, sock, protocol):
        super().__init__({'socket': sock, 'peername': sock._peer, 'sockname': sock._name})
        if sock.tls:
            self._extra['ssl_object'] = sock
        self._loop = loop
        self._sock = sock
        self._protocol = protocol
        self._closed = False
        self._scheduled = False
        self._paused = False

    def set_protocol(self, protocol):
        self._protocol = protocol

    def get_protocol(self):
        return self._protocol

    def is_closing(self):
        return self._closed

    def is_reading(self):
        return not self._paused

    def pause_reading(self):
        self._paused = True

    def resume_reading(self):
        self._paused = False
        self.pump()

    def get_write_buffer_size(self):
        return 0

    def set_write_buffer_limits(self, high=None, low=None):
        pass

    def write(self, data):
        self._sock.send(data)
        if self._sock._request is None:
            self.pump()

    def writelines(self, parts):
        for part in parts:
            self.write(part)

    def can_write_eof(self):
        return True

    def write_eof(self):
        """The answer to what was sent comes all the same, as from a server that waits for the end of the request."""

    def pump(self):
        if not self._scheduled:
            self._scheduled = True
            self._loop.call_soon(self._read)

    def _read(self):
        self._scheduled = False
        if self._closed or self._paused:
            return
        try:
            if (self._sock._request is None and self._sock._stream is None and not self._sock._inbox and
                    _message(self._sock._sent) is None):
                return
            data = self._sock.recv(1 << 30)
        except OSError as error:
            self._closed = True
            self._protocol.connection_lost(error)
            return
        if data:
            self._protocol.data_received(data)
            if self._sock._stream is not None or self._sock._inbox:
                self.pump()

    def close(self):
        if self._closed:
            return
        self._closed = True
        self._sock.close()
        self._loop.call_soon(self._protocol.connection_lost, None)

    abort = close


async def connect(loop, factory, host, port, tls, sock, server_hostname):
    if sock is None:
        sock = create_connection((host, port))
    if tls:
        context = tls if isinstance(tls, ssl.SSLContext) else ssl.create_default_context()
        _wrap(context, sock, server_hostname=server_hostname or host)
    protocol = factory()
    transport = Transport(loop, sock, protocol)
    protocol.connection_made(transport)
    return transport, protocol


class Server(asyncio.AbstractServer):
    def __init__(self, loop, sock, factory):
        self._loop = loop
        self.sockets = (sock,)
        self._factory = factory
        self._servers = getattr(getattr(loop, '_selector', None), 'serves', set())
        self._serving = True
        self._servers.add(self)
        self._task = loop.create_task(self._accept())

    async def _accept(self):
        sock, = self.sockets
        while self._serving:
            while sock.wait(0):
                connection, _ = sock.accept()
                protocol = self._factory()
                transport = Transport(self._loop, connection, protocol)
                protocol.connection_made(transport)
                transport.pump()
            await asyncio.sleep(0.03)

    def close(self):
        if self._serving:
            self._serving = False
            self._servers.discard(self)
            self.sockets[0].close()
            self.sockets = ()

    def is_serving(self):
        return self._serving

    def get_loop(self):
        return self._loop

    async def start_serving(self):
        pass

    async def serve_forever(self):
        try:
            while self._serving:
                await asyncio.sleep(3600)
        finally:
            self.close()

    async def wait_closed(self):
        pass


async def serve(loop, factory, host, port, sock):
    if sock is None:
        sock = Socket()
        sock.bind((host or '0.0.0.0', port or 0))
    sock.listen()
    return Server(loop, sock, factory)


class StaysUp(BaseException):
    """Leaves a thread whose server goes on answering between everything else the program does."""


#: Servers that were started in a thread, by their port.
_background = {}


async def _attend(server, port):
    while _background.get(port) is server:
        reply = loads(await _mirror._call('net.accept', dumps({'port': port, 'ms': 30_000})))
        if reply.get('value'):
            server.socket._queued = reply['value']
            server._handle_request_noblock()
        server.service_actions()


#: What ends the server of a thread, by the thread.
_ends = {}


def end_of(thread):
    end = _ends.pop(thread, None)
    if end:
        end()


def _on_browser_loop(function, *args):
    loop = asyncio._get_running_loop()
    asyncio._set_running_loop(_mirror._browser_loop)
    try:
        return function(*args)
    finally:
        asyncio._set_running_loop(loop)


def _ended(thread):
    from _mirror import _patches
    _ends.pop(thread, None)
    _patches.thread_ended(thread)


def keep_running(loop):
    """
    An event loop in a thread that has a server and nothing to do at the moment: the thread is left, and the loop is
    turned from here on whenever the program waits for something, until what it was started for is done.
    """
    thread, main, selector = threading.current_thread(), loop._main, loop._selector
    selector.steps = True

    def step():
        if thread not in _ends or loop.is_closed():
            return
        outer, outer_thread = asyncio._get_running_loop(), threading.current_thread
        asyncio._set_running_loop(loop)
        task = asyncio.tasks._swap_current_task(loop, None)
        threading.current_thread = threading.currentThread = lambda: thread
        loop._thread_id = threading.get_ident()
        try:
            loop._run_once()
        finally:
            loop._thread_id = None
            threading.current_thread = threading.currentThread = outer_thread
            asyncio.tasks._swap_current_task(loop, task)
            asyncio._set_running_loop(outer)
        if not (main.done() if main else loop._stopping):
            _on_browser_loop(_mirror._browser_loop.call_later, min(selector.pause, 0.05), step)
            return
        _ended(thread)
        if main and not main.cancelled() and main.exception():
            error = main.exception()
            threading.excepthook(threading.ExceptHookArgs([type(error), error, error.__traceback__, thread]))
        selector.steps = False
        end()

    def end():
        """What still waits in this loop stops without a word, as in a process that is gone."""
        import logging
        for server in list(selector.serves):
            server.close()
        loop.call_soon = loop.call_at = lambda *_, **__: asyncio.Handle(lambda: None, (), loop)
        errors, sys.stderr = sys.stderr, io.StringIO()
        disabled = logging.root.manager.disable
        logging.disable(logging.CRITICAL)
        try:
            for task in asyncio.all_tasks(loop):
                task._log_destroy_pending = False
                try:
                    task.get_coro().close()
                except BaseException:
                    pass
        finally:
            sys.stderr = errors
            logging.disable(disabled)
        loop.close()
    _ends[thread] = end
    _on_browser_loop(_mirror._browser_loop.call_later, 0, step)
    raise StaysUp


def _stay_up(server):
    port = server.socket._name[1]
    thread = threading.current_thread()
    _background[port] = server

    def shutdown():
        _background.pop(port, None)
        server.__dict__.pop('shutdown', None)
        server._BaseServer__is_shut_down.set()
        _ended(thread)

    def end():
        shutdown()
        server.socket.close()
    server.shutdown = shutdown
    _ends[thread] = end
    _on_browser_loop(lambda: _mirror._browser_loop.create_task(_attend(server, port)))
    raise StaysUp


def _serve_forever(self, poll_interval=0.5):
    """socketserver waits with select(), which knows nothing about these sockets."""
    if threading.current_thread() is not threading.main_thread():
        _stay_up(self)
    self._BaseServer__shutdown_request = False
    self._BaseServer__is_shut_down.clear()
    try:
        while not self._BaseServer__shutdown_request:
            if self.socket.wait(poll_interval):
                self._handle_request_noblock()
            self.service_actions()
    finally:
        self._BaseServer__shutdown_request = False
        self._BaseServer__is_shut_down.set()


def _socketpair(*_):
    raise NotImplementedError('socket.socketpair() is not available here: this Python runs in a browser and has no other '
                              'process to talk to.')


def install():
    _socket_module.socketpair = _socketpair
    _socket_module.socket = Socket
    _socket_module.create_connection = create_connection
    _socket_module.getaddrinfo = getaddrinfo
    _socket_module.gethostbyname = _resolve
    _socket_module.gethostname = lambda: _mirror.host().get('hostname', 'localhost')
    _socket_module.getfqdn = lambda name='': name or _socket_module.gethostname()
    _socket_module.has_ipv6 = False
    ssl.SSLContext.wrap_socket = _wrap
    # This OpenSSL was built without a certificate store; the paths are the ones of the machine.
    paths = ssl.DefaultVerifyPaths(None, None, 'SSL_CERT_FILE', '/usr/lib/ssl/cert.pem', 'SSL_CERT_DIR', '/usr/lib/ssl/certs')
    ssl.get_default_verify_paths = lambda: paths
    import socketserver
    socketserver.BaseServer.serve_forever = _serve_forever
    socketserver.ThreadingMixIn.process_request = socketserver.BaseServer.process_request
