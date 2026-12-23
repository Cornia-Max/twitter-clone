"""Runs code: scripts the way `python file.py` does, statements of the REPL, notebook cells."""
import atexit
import builtins
import functools
import gc
import io
from json import dumps, loads  # Its own: a program may replace what is in the module.
import linecache
import os
import re
import signal
import sys
import time
import traceback
import types
import warnings

import _mirror
from _mirror import _finder, _patches

TICK = 63
_baseline_modules = frozenset()
_baseline_warnings = []
_environment = {}
_options = {}
_main = types.ModuleType('__main__')
_RECURSION = 1000
_limit = [_RECURSION]
_started = [False]


def boot():
    global _baseline_modules, _baseline_warnings
    _finder.install()
    _patches.install()
    signal.signal(TICK, _tick)
    _baseline_modules = frozenset(sys.modules)
    # Of matplotlib's build for the browser, about its own code.
    warnings.filterwarnings('ignore', r'The [xy] parameter as float was deprecated in Matplotlib 3\.10')
    _baseline_warnings = list(warnings.filters)


def wanted(code, folder):
    return _finder.wanted(code, folder or os.getcwd())


def loaded(names):
    _finder.loaded(names.to_py())


_reported = [0.0]


def _report_gpu():
    torch = sys.modules.get('torch')
    if time.monotonic() - _reported[0] < 1 or not hasattr(torch, '_sim'):
        return
    _reported[0] = time.monotonic()
    usage = torch._sim.usage()
    if usage:
        _mirror.tell('gpu.usage', usage)


def _tick(number, frame):
    """Several times a second during long runs: lets messages in (Ctrl-C, changed files) and output out."""
    from _mirror_js import tick
    if _mirror.can_wait():
        try:
            _mirror.wait(_mirror._nap, 0)
        except SystemError:
            pass  # JavaScript is on the stack below this frame, so it cannot be put aside. The next tick can.
    _report_gpu()
    tick()


def bind(config):
    _mirror._host.clear()
    _mirror._host.update(loads(config))
    host = _mirror._host
    _environment.clear()
    _environment.update(host['env'])
    os.environ.clear()
    os.environ.update(_environment)
    os.makedirs(host['env'].get('HOME', '/root'), exist_ok=True)
    os.makedirs('/tmp', exist_ok=True)
    _enter(host['cwd'])
    # Termux keeps everything below its own directory and says so in PREFIX.
    prefix = host['env'].get('PREFIX', '/usr')
    sys._base_executable = f'{prefix}/bin/python3'
    sys.base_prefix = sys.base_exec_prefix = prefix
    venv = host.get('venv')
    sys.executable = f'{venv}/bin/python3' if venv else sys._base_executable
    sys.prefix = sys.exec_prefix = venv or prefix
    _finder.set_packages(host['pip'])
    _fresh_main()


def packages(text):
    """Something was installed or removed since this process started."""
    news = loads(text)
    _mirror._host.update(news)
    _finder.set_packages(news['pip'])
    if 'torch.version' in sys.modules:
        sys.modules['torch.version']._read()
        sys.modules['torch'].__version__ = sys.modules['torch.version'].__version__


def _enter(directory):
    try:
        os.chdir(directory)
    except OSError:
        os.makedirs(directory, exist_ok=True)
        os.chdir(directory)


def _fresh_main():
    global _main
    _main = types.ModuleType('__main__')
    _main.__builtins__ = builtins
    _main.__annotations__ = {}
    sys.modules['__main__'] = _main


# ---------------------------------------------------------------------------------------------------- streams


class Stdout(io.TextIOWrapper):
    """File descriptor 1 or 2 with the buffering CPython picks: by line, or not at all for stderr."""

    def __init__(self, number, tty):
        super().__init__(io.FileIO(number, 'w', closefd=False), encoding='utf-8', errors='backslashreplace',
                         line_buffering=True, write_through=number == 2)
        self._tty = tty
        self.mode = 'w'

    @property
    def name(self):
        return '<stdout>' if self.fileno() == 1 else '<stderr>'

    def isatty(self):
        return self._tty

    def close(self):
        self.flush()


class Stdin(io.TextIOBase):
    """Lines typed by the player, or whatever the shell pipes in."""
    encoding = 'utf-8'
    errors = 'strict'
    name = '<stdin>'
    mode = 'r'

    def __init__(self, tty):
        self._tty = tty
        self._rest = ''
        self._ended = False

    @property
    def buffer(self):
        return io.BytesIO(self.read().encode())

    def fileno(self):
        return 0

    def isatty(self):
        return self._tty

    def readable(self):
        return True

    def _fill(self):
        if self._ended:
            return False
        try:
            self._rest += ask('') + '\n'
            return True
        except EOFError:
            self._ended = True
            return False

    def readline(self, size=-1):
        while '\n' not in self._rest and self._fill():
            pass
        end = self._rest.find('\n') + 1 or len(self._rest)
        if 0 <= size < end:
            end = size
        line, self._rest = self._rest[:end], self._rest[end:]
        return line

    def read(self, size=-1):
        while (size is None or size < 0 or len(self._rest) < size) and self._fill():
            pass
        end = len(self._rest) if size is None or size < 0 else size
        text, self._rest = self._rest[:end], self._rest[end:]
        return text


def ask(prompt, secret=False):
    """One line from the player. Raises EOFError at the end of input."""
    for stream in (sys.stdout, sys.stderr):
        stream.flush()
    if not _options.get('interactive', True):
        raise RuntimeError('raw_input was called, but this frontend does not support input requests.')
    try:
        return _mirror.call('input', {'prompt': str(prompt), 'secret': secret})
    except _mirror.HostError as error:
        if 'EOF' in str(error):
            raise EOFError('EOF when reading a line') from None
        raise


def _streams(tty):
    sys.stdout = sys.__stdout__ = Stdout(1, tty)
    sys.stderr = sys.__stderr__ = Stdout(2, tty)
    sys.stdin = sys.__stdin__ = Stdin(tty)


# ------------------------------------------------------------------------------------------------- tracebacks

_STDLIB = '/lib/python314.zip/'
_PACKAGES = '/lib/python3.14/site-packages/'
_SITE = '/usr/local/lib/python3.14/dist-packages/'


def ordinary_path(text):
    """Where these files are on a Linux machine."""
    text = text.replace(_STDLIB, '/usr/lib/python3.14/').replace(' ' + _PACKAGES, f' {_SITE}')
    if sys.prefix == '/usr':
        return text
    text = text.replace(_SITE, f'{sys.prefix}/lib/python3.14/site-packages/')
    return text.replace(' /usr/lib/python3.14/', f' {sys.base_prefix}/lib/python3.14/')


def _hidden(filename):
    if '/_mirror/' in filename or '/_stack/' in filename or filename.startswith(_STDLIB + '_pyodide') or '/pyodide/' in filename:
        return True
    head, _, tail = filename.rpartition('/')
    return '/dist-packages/torch' in head and tail.startswith('_') and tail != '__init__.py'


def _clean(report, seen=None):
    """Drops the frames that belong to this runtime from a TracebackException and everything chained to it."""
    seen = set() if seen is None else seen
    if report is None or id(report) in seen:
        return report
    seen.add(id(report))
    kept = []
    for frame in report.stack:
        if _hidden(frame.filename):
            continue
        frame.line  # Looked up by the real file name, before it is changed.
        frame.filename = ordinary_path(' ' + frame.filename)[1:]
        kept.append(frame)
    report.stack[:] = kept
    _clean(report.__cause__, seen)
    _clean(report.__context__, seen)
    for inner in getattr(report, 'exceptions', None) or ():
        _clean(inner, seen)
    return report


def format_error(error, colorize=False):
    report = _clean(traceback.TracebackException.from_exception(error))
    return ''.join(report.format(colorize=colorize))


def _describe(error):
    return ''.join(traceback.format_exception_only(error)).strip().split('\n')[-1]


def _show(error, hook):
    """What the interpreter does with an exception nobody caught."""
    sys.last_exc, sys.last_type, sys.last_value, sys.last_traceback = error, type(error), error, error.__traceback__
    if sys.excepthook is not hook:
        try:
            sys.excepthook(type(error), error, error.__traceback__)
            return
        except Exception as inner:
            _mirror.emit('error', text='Error in sys.excepthook:\n' + format_error(inner) + '\nOriginal exception was:\n' + format_error(error))
            return
    _mirror.emit('error', text=format_error(error, colorize=_options.get('colors', False)),
                 data={'ename': type(error).__name__, 'evalue': str(error)})


def _remember_source(filename, code):
    if filename.startswith('<'):
        lines = [line + '\n' for line in code.split('\n')]
        linecache.cache[filename] = (len(code), None, lines, filename)
    else:
        linecache.checkcache(filename)


# --------------------------------------------------------------------------------------------------- programs


def _program_modules():
    from pathlib import PurePosixPath
    libraries = ('/usr/', '/lib/', '<frozen', 'built-in')
    for name, module in list(sys.modules.items()):
        if name in _baseline_modules:
            continue
        origin = getattr(module, '__file__', None) or getattr(getattr(module, '__spec__', None), 'origin', None)
        if origin is None:
            paths = list(getattr(module, '__path__', []) or [])
            origin = paths[0] if paths else 'built-in'  # Made by a library, like the empty corners of torch.
        if not str(PurePosixPath(origin)).startswith(libraries):
            yield name


def changed_libraries():
    """Did the program put functions of its own into a library? Such an interpreter is of no use to the next program."""
    from types import FunctionType
    own = set(_program_modules())
    spaces = {id(sys.modules[name].__dict__) for name in own if hasattr(sys.modules[name], '__dict__')}

    def foreign(value):  # The names of the program itself are gone by now.
        return type(value) is FunctionType and (not value.__globals__ or id(value.__globals__) in spaces)

    for name, module in list(sys.modules.items()):
        names = getattr(module, '__dict__', None)
        if module is _main or name in own or type(names) is not dict:
            continue
        for value in list(names.values()):
            if foreign(value) or isinstance(value, type) and any(map(foreign, list(value.__dict__.values()))):
                return True
    return False


def _forget_program():
    """Leaves the interpreter as if it had just started: the player's modules, seeds, handlers and settings go."""
    for name in list(_program_modules()):
        del sys.modules[name]
    warnings.filters[:] = _baseline_warnings
    warnings.onceregistry.clear()
    for module in list(sys.modules.values()):
        registry = getattr(module, '__dict__', {}).get('__warningregistry__')
        if registry:
            registry.clear()
    if 'random' in sys.modules:
        sys.modules['random'].seed()
    if 'numpy' in sys.modules:
        numpy = sys.modules['numpy']
        numpy.random.seed()
        numpy.seterr(all='warn', under='ignore')
        numpy.set_printoptions(edgeitems=3, infstr='inf', linewidth=75, nanstr='nan', precision=8, suppress=False,
                               threshold=1000, formatter=None)
    if 'matplotlib' in sys.modules:
        import matplotlib
        matplotlib.rcdefaults()
        if 'matplotlib.pyplot' in sys.modules:
            sys.modules['matplotlib.pyplot'].close('all')
    if 'logging' in sys.modules:
        logging = sys.modules['logging']
        logging.root.handlers.clear()
        logging.root.setLevel(logging.WARNING)
        logging.root.manager.loggerDict.clear()
        logging.disable(logging.NOTSET)
    if 'torch' in sys.modules:
        reset = getattr(sys.modules['torch'], '_reset_process', None)
        if reset:
            reset()
    _patches._real_signal(signal.SIGINT, signal.default_int_handler)
    for number in (signal.SIGTERM, signal.SIGHUP, signal.SIGUSR1, signal.SIGUSR2, signal.SIGQUIT, signal.SIGALRM):
        _patches._real_signal(number, signal.SIG_DFL)
    sys.setrecursionlimit(_RECURSION)
    gc.collect()


def _entry(function):
    """
    For what the worker calls. Pyodide puts the remaining recursion depth back when such a call ends, but not the limit it
    was counted from, so a limit that changed inside would leave the wrong depth behind.
    """
    @functools.wraps(function)
    def entered(*args):
        sys.setrecursionlimit(_limit[0])
        try:
            return function(*args)
        finally:
            _limit[0] = sys.getrecursionlimit()
            sys.setrecursionlimit(_RECURSION)
    return entered


def _program(code, request):
    """Runs a file like `python file.py`; the names of the session, if it has any, are there again afterwards."""
    global _main
    session, path, limit = _main, list(sys.path), sys.getrecursionlimit()
    try:
        return _script(code, request)
    finally:
        sys.setrecursionlimit(limit)
        _main = session
        sys.modules['__main__'] = session
        sys.path[:] = path


def _script(code, request):
    filename = request['filename']
    hook = sys.excepthook = sys.__excepthook__
    _forget_program()
    _fresh_main()
    names = _main.__dict__
    names['__cached__'] = None
    if not filename.startswith('<'):
        names['__file__'] = filename
    sys.argv = list(request.get('argv') or [filename])
    sys.orig_argv = [sys.executable, *sys.argv]
    first = os.path.dirname(filename) if not filename.startswith('<') else ('' if request.get('argv', [''])[0] in ('-c', '-') else os.getcwd())
    _finder.program_path(first)
    result = {'ok': True}
    kept = list(_patches._staying)
    try:
        exec(compile(code, filename, 'exec', dont_inherit=True), names)
    except SystemExit as stop:
        result = _exit(stop)
        if isinstance(stop, _patches.Leave):
            atexit._clear()
            _patches.end_threads(kept)
    except BaseException as error:
        _show(error, hook)
        result = {'ok': False, 'error': _describe(error), 'exitCode': 130 if isinstance(error, KeyboardInterrupt) else 1}
    try:
        _patches.join_threads()
        atexit._run_exitfuncs()
    except BaseException as error:
        _show(error, hook)
    atexit._clear()
    _patches.end_threads(kept)
    names.clear()
    return result


def _exit(stop):
    code = stop.code
    if code is None or (isinstance(code, int) and code & 255 == 0):
        return {'ok': True, 'exitCode': 0}
    if not isinstance(code, int):
        print(code, file=sys.stderr)
        code = 1
    return {'ok': False, 'error': f'SystemExit: {code}', 'exitCode': code & 255}


def _display(value):
    if value is None:
        return
    builtins._ = None
    _mirror.emit('result', text=repr(value))
    builtins._ = value


def _parts(code, filename):
    """Since 3.13 the prompt takes a pasted block: all of it runs, and what the last line is worth is shown."""
    import ast
    try:
        body = ast.parse(code, filename).body
    except (SyntaxError, ValueError):
        body = []
    if len(body) < 2:
        return [(code, 'single')]
    return [(ast.Module(body[:-1], []), 'exec'), (ast.Interactive(body[-1:]), 'single')]


def _statement(code, request):
    """One input of the REPL, or anything else that shares this session's names."""
    filename = request['filename']
    hook = sys.excepthook = sys.__excepthook__
    sys.displayhook = _display
    if '' not in sys.path:
        sys.path.insert(0, '')
    single = filename == '<stdin>'
    flags = 0x2000  # ast.PyCF_ALLOW_TOP_LEVEL_AWAIT
    try:
        for part, how in _parts(code, filename) if single else [(code, 'exec')]:
            value = eval(compile(part, filename, how, flags=flags, dont_inherit=True), _main.__dict__)
            if isinstance(value, types.CoroutineType):
                _patches.wait_for(value)
        return {'ok': True}
    except SystemExit as stop:
        # Also a clean exit ends the session, so it is not reported as success.
        return {'error': 'SystemExit: 0', **_exit(stop), 'ok': False}
    except BaseException as error:
        _show(error, hook)
        return {'ok': False, 'error': _describe(error), 'exitCode': 130 if isinstance(error, KeyboardInterrupt) else 1}


@_entry
def run(text):
    request = loads(text)
    code = request['code']
    filename = request.setdefault('filename', '<cell>')
    script = request.get('fresh')
    tty = request.get('tty')
    _options.clear()
    _options.update(interactive=request.get('interactive', True), tty=tty, colors=bool(tty))
    cell = not script and (request.get('mode') == 'notebook' or filename.startswith('<ipython') or
                           filename == '<cell>')
    _mirror.process.update(pid=request.get('pid'), ppid=request.get('ppid'))
    if script or not _started[0]:
        # A session keeps the directory and environment its own code has changed.
        os.environ.clear()
        os.environ.update(request['env'] if request.get('env') is not None else _environment)
        if request.get('cwd'):
            _enter(request['cwd'])
        _started[0] = not script
    _streams(bool(tty))
    try:
        if cell:
            from _mirror import _notebook
            result = _notebook.run_cell(code, request, _main)
        else:
            _remember_source(filename, code)
            result = _program(code, request) if script else _statement(code, request)
    finally:
        for stream in (sys.stdout, sys.stderr):
            try:
                stream.flush()
            except Exception:
                pass
    return dumps(result)


@_entry
def prepare():
    """Loads what the first notebook cell needs, before it is run."""
    _streams(False)
    from _mirror import _notebook
    _notebook.shell(_main)


@_entry
def complete(code, cursor):
    from _mirror import _notebook
    return dumps(_notebook.complete(code, cursor, _main))


@_entry
def inspect(code, cursor):
    from _mirror import _notebook
    return dumps(_notebook.inspect(code, cursor, _main))


@_entry
def is_complete(code):
    from _mirror import _notebook
    return dumps(_notebook.is_complete(code, _main))
