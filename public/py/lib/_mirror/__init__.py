"""
The way out of the interpreter. Everything a program needs from its machine goes through here:

    import _mirror
    _mirror.call('net.fetch', {'url': 'https://pypi.org/simple/'})   # waits, returns the reply
    _mirror.machine()                                                # GPUs, cores, memory of the machine

Handlers are registered on the page with registerPythonHost(name, handler).
"""
import errno
from json import dumps, loads  # Its own: a program may replace what is in the module.
import os
import signal
import time

try:
    from _mirror_js import (buried as _buried, call as _call, callBlocking as _call_blocking, emit as _emit, flush as _flush,
                            jspi as _jspi, kernels, nap as _nap, napBlocking as _nap_blocking, push as push_files)
    from pyodide.ffi import can_run_sync, run_sync
except ImportError:
    kernels = None
    _jspi = False

_host = {}
_browser_loop = None


def wait(function, *args):
    """Calls a JavaScript function and suspends Python until its promise settles; the browser's own event loop runs meanwhile."""
    from asyncio import _get_running_loop, _set_running_loop
    loop = _get_running_loop()
    _set_running_loop(_browser_loop)
    try:
        return run_sync(function(*args))
    finally:
        _set_running_loop(loop)


def can_wait():
    """Not inside a callback from compiled code that reached Python through JavaScript: such a stack cannot be put aside."""
    return _jspi and can_run_sync() and not _buried()


class HostError(RuntimeError):
    """The page could not do what was asked. `code` is a machine-readable reason when there is one."""

    def __init__(self, message, code=None):
        super().__init__(message)
        self.code = code


def _interrupted():
    signal.raise_signal(signal.SIGINT)


def call(name, payload=None):
    text = dumps(payload)
    if name.startswith(('fs.', 'shell.')):
        push_files()
    if can_wait():
        reply = wait(_call, name, text)
    elif _jspi:
        raise HostError(f'{name} is not possible inside a callback from JavaScript')
    else:
        reply = _call_blocking(name, text)
    reply = loads(reply)
    if reply.get('interrupted'):
        _interrupted()
        return None
    if reply.get('code') == 'ENOSPC':
        raise OSError(errno.ENOSPC, os.strerror(errno.ENOSPC))
    if 'error' in reply:
        raise HostError(reply['error'], reply.get('code'))
    return reply.get('value')


def tell(name, payload):
    """Like call, for news nobody waits for."""
    if not _jspi:
        call(name, payload)
        return
    from asyncio import _get_running_loop, _set_running_loop
    loop = _get_running_loop()
    _set_running_loop(_browser_loop)
    try:
        _call(name, dumps(payload))
    finally:
        _set_running_loop(loop)


def nap(seconds):
    """Blocks like time.sleep. A signal ends it when its handler raises something; Ctrl-C does."""
    end = time.monotonic() + seconds
    while True:
        ms = max(0, end - time.monotonic()) * 1000
        number = wait(_nap, ms) if can_wait() else _nap_blocking(ms)
        if not number:
            return
        signal.raise_signal(number)


def emit(kind, **output):
    """Rich output: kind is 'result', 'display', 'error' or 'clear'."""
    import sys
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.flush()
        except Exception:
            pass
    _emit(kind, dumps(output))


def flush():
    _flush()


def machine():
    """{'gpus': [{'name', 'vram_gb', 'tflops', 'mem_bw_gbs'}], 'vcpus': 8, 'ram_gb': 62, ...}"""
    return _host.get('machine', {})


#: Process ids of the program that runs, when it has a process of its own.
process = {}


def host():
    return _host
