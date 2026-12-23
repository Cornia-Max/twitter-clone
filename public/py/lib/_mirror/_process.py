"""Other programs: subprocess, os.system and the "!cmd" of notebooks run in the machine's own shell."""
import errno
import io
import os
import shlex
import signal
import subprocess
import sys
import time

import _mirror


def command_line(args, shell=False):
    if isinstance(args, (str, bytes, os.PathLike)):
        line = os.fsdecode(args)
        return line if shell else shlex.quote(line)
    words = [os.fsdecode(a) for a in args]
    return words[0] if shell else shlex.join(_as_module(words))


def _as_module(words):
    """`python .../dist-packages/a/b.py`: installed packages are inside the interpreter, not on the disk the shell sees."""
    from _mirror._finder import SITE
    if len(words) > 1 and words[0] == sys.executable and words[1].startswith(SITE + '/') and words[1].endswith('.py'):
        name = words[1][len(SITE) + 1:-3].removesuffix('/__main__').replace('/', '.')
        return [words[0], '-m', name, *words[2:]]
    return words


def _start(line, cwd=None, env=None, stdin=None, terminal=None):
    return _mirror.call('shell.start', {'line': line, 'cwd': os.path.abspath(cwd or os.getcwd()),
                                        'env': dict(os.environ if env is None else env), 'stdin': stdin,
                                        'terminal': terminal, 'pid': os.getpid()})


def _read(pid, wait_ms=1000):
    """{'out': text, 'err': text, 'code': int or None}"""
    result = _mirror.call('shell.read', {'pid': pid, 'ms': wait_ms}) or {'out': '', 'err': '', 'code': None}
    if result['code'] is not None and result.get('pip') is not None:
        from _mirror import _finder
        _mirror._host['added'] = result.get('added', [])
        _finder.set_packages(result['pip'])
    return result


def run_streaming(line):
    """Runs a command line on the current output, like os.system. Returns the exit code."""
    pid = _start(line, terminal=True)
    for stream in (sys.stdout, sys.stderr):
        stream.flush()
    try:
        while True:
            result = _read(pid)
            if result['out']:
                sys.stdout.write(result['out'])
                sys.stdout.flush()
            if result['err']:
                sys.stderr.write(result['err'])
                sys.stderr.flush()
            if result['code'] is not None:
                return result['code']
    except KeyboardInterrupt:
        _mirror.call('shell.signal', {'pid': pid, 'signal': 2})
        raise


class _Pipe(io.RawIOBase):
    """What the process writes, read as it comes."""

    def __init__(self, process, key):
        self._process = process
        self._key = key
        self._data = b''

    def readable(self):
        return True

    def readinto(self, buffer):
        while not self._data and self._process.returncode is None:
            self._process._pump()
            self._data = self._process._take(self._key)
        self._data = self._data or self._process._take(self._key)
        size = min(len(buffer), len(self._data))
        buffer[:size] = self._data[:size]
        self._data = self._data[size:]
        return size


class _Input(io.BytesIO):
    """Handed to the process as a whole when the program closes it."""

    def __init__(self, process):
        super().__init__()
        self._process = process

    def close(self):
        if not self.closed:
            self._process._launch(self.getvalue())
        super().close()


class Popen:
    def __init__(self, args, bufsize=-1, executable=None, stdin=None, stdout=None, stderr=None, preexec_fn=None,
                 close_fds=True, shell=False, cwd=None, env=None, universal_newlines=None, startupinfo=None,
                 creationflags=0, restore_signals=True, start_new_session=False, pass_fds=(), *, user=None,
                 group=None, extra_groups=None, encoding=None, errors=None, text=None, umask=-1, pipesize=-1,
                 process_group=None):
        self.args = args
        self.returncode = None
        self.pid = None
        self.text_mode = bool(encoding or errors or text or universal_newlines)
        self._line = command_line(args, shell)
        self._cwd, self._env = cwd, env
        self._targets = {'out': stdout, 'err': stdout if stderr == subprocess.STDOUT else stderr}
        self._merged = stderr == subprocess.STDOUT
        self._buffers = {'out': b'', 'err': b''}
        if cwd is not None and not os.path.isdir(cwd):
            raise FileNotFoundError(errno.ENOENT, 'No such file or directory', os.fspath(cwd))
        if not shell:
            name = os.fsdecode(args if isinstance(args, (str, bytes, os.PathLike)) else args[0])
            if not _mirror.call('shell.which', {'name': name, 'cwd': os.path.abspath(cwd or os.getcwd()),
                                                'path': (env or os.environ).get('PATH')}):
                raise FileNotFoundError(errno.ENOENT, 'No such file or directory', name)

        def wrap(raw):
            stream = io.BufferedReader(raw)
            return io.TextIOWrapper(stream, encoding=encoding or 'utf-8', errors=errors) if self.text_mode else stream
        self.stdout = wrap(_Pipe(self, 'out')) if stdout == subprocess.PIPE else None
        self.stderr = wrap(_Pipe(self, 'err')) if stderr == subprocess.PIPE else None
        self.stdin = None
        if stdin == subprocess.PIPE:
            self.stdin = _Input(self)
            if self.text_mode:
                self.stdin = io.TextIOWrapper(self.stdin, encoding=encoding or 'utf-8', write_through=True)
        else:
            data = b'' if stdin == subprocess.DEVNULL else None
            if hasattr(stdin, 'read'):
                data = stdin.read()
                data = data.encode() if isinstance(data, str) else data
            self._launch(data)

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        for stream in (self.stdout, self.stderr, self.stdin):
            if stream:
                stream.close()
        self.wait()

    def __repr__(self):
        return f'<Popen: returncode: {self.returncode} args: {self.args!r}>'

    def _launch(self, data):
        if self.pid is None:
            for stream in (sys.stdout, sys.stderr):
                stream.flush()
            self.pid = _start(self._line, self._cwd, self._env, None if data is None else data.decode('utf-8', 'replace'))

    def _take(self, key):
        data, self._buffers[key] = self._buffers[key], b''
        return data

    def _deliver(self, key, text):
        if not text:
            return
        if key == 'err' and self._merged:
            key = 'out'
        target = self._targets[key]
        if target == subprocess.PIPE:
            self._buffers[key] += text.encode()
        elif target is None:
            stream = sys.stdout if key == 'out' else sys.stderr
            stream.write(text)
            stream.flush()
        elif target != subprocess.DEVNULL:
            number = target if isinstance(target, int) else None
            if number is None:
                target.flush()
                number = target.fileno()
            os.write(number, text.encode())

    def _pump(self, wait_ms=1000):
        if self.returncode is not None:
            return
        self._launch(None)
        result = _read(self.pid, wait_ms)
        self._deliver('out', result['out'])
        self._deliver('err', result['err'])
        self.returncode = result['code']

    def poll(self):
        self._pump(0)
        return self.returncode

    def wait(self, timeout=None):
        end = None if timeout is None else time.monotonic() + timeout
        while self.returncode is None:
            left = 1.0 if end is None else end - time.monotonic()
            if left <= 0:
                raise subprocess.TimeoutExpired(self.args, timeout)
            self._pump(int(min(left, 1.0) * 1000))
        return self.returncode

    def communicate(self, input=None, timeout=None):
        if self.stdin:
            if input:
                self.stdin.write(input)
            self.stdin.close()
        self.wait(timeout)
        out = self.stdout.read() if self.stdout else None
        err = self.stderr.read() if self.stderr else None
        return out, err

    def send_signal(self, number):
        if self.returncode is None and self.pid is not None:
            _mirror.call('shell.signal', {'pid': self.pid, 'signal': int(number)})

    def terminate(self):
        self.send_signal(signal.SIGTERM)

    def kill(self):
        self.send_signal(signal.SIGKILL)


def _system(command):
    return (run_streaming(command) & 255) << 8


def _popen(cmd, mode='r', buffering=-1):
    process = Popen(cmd, shell=True, text=True, **({'stdout': subprocess.PIPE} if mode == 'r' else {'stdin': subprocess.PIPE}))
    stream = process.stdout if mode == 'r' else process.stdin

    class Wrapped:
        def close(self):
            stream.close()
            code = process.wait()
            return (code << 8) or None

        def __enter__(self):
            return self

        def __exit__(self, *exc):
            self.close()

        def __iter__(self):
            return iter(stream)

        def __getattr__(self, name):
            return getattr(stream, name)
    return Wrapped()


def _which(name, mode=1, path=None):
    return _mirror.call('shell.which', {'name': os.fspath(name), 'cwd': os.getcwd(), 'path': path or os.environ.get('PATH')})


def install():
    import shutil
    subprocess.Popen = Popen
    subprocess._can_fork_exec = True
    os.system = _system
    os.popen = _popen
    os.kill = lambda pid, number: (signal.raise_signal(number) if pid == os.getpid() else
                                   _mirror.call('shell.signal', {'pid': pid, 'signal': int(number)}))
    shutil.which = _which
