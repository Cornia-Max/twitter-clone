"""Notebook cells run in a real IPython shell; what it displays goes to the page as Jupyter mime bundles."""
import base64
import builtins
from json import dumps, loads  # Its own: a program may replace what is in the module.
import os
import sys

import _mirror

_shell = None


def _bundle(data):
    """JSON-safe copy: bytes as base64, everything else as text."""
    out = {}
    for mime, value in data.items():
        if isinstance(value, bytes):
            value = base64.b64encode(value).decode()
        elif not isinstance(value, str):
            value = dumps(value)
        out[mime] = value
    return out


def _make():
    os.environ.setdefault('MPLBACKEND', 'module://matplotlib_inline.backend_inline')
    from IPython.core.displayhook import DisplayHook
    from IPython.core.displaypub import DisplayPublisher
    from IPython.core.interactiveshell import InteractiveShell
    from _mirror._kernel import ordinary_path

    class Results(DisplayHook):
        def write_output_prompt(self):
            pass

        def write_format_data(self, format_dict, md_dict=None):
            text = format_dict.get('text/plain', '')
            if self.shell.in_terminal:
                text = f'\x1b[31mOut[\x1b[1m{self.prompt_count}\x1b[0;31m]: \x1b[0m{text}'
            _mirror.emit('result', text=text, data=_bundle(format_dict))

        def finish_displayhook(self):
            pass

    class Displays(DisplayPublisher):
        def publish(self, data, metadata=None, source=None, *, transient=None, update=False, **kwargs):
            display_id = (transient or {}).get('display_id')
            extra = {'displayId': display_id} if display_id else {}
            if update:
                extra['update'] = True
            _mirror.emit('display', text=data.get('text/plain', ''), data=_bundle(data), **extra)

        def clear_output(self, wait=False):
            _mirror.emit('clear', wait=bool(wait))

    class Shell(InteractiveShell):
        displayhook_class = Results
        display_pub_class = Displays
        in_terminal = False

        def init_history(self):
            from IPython.core.history import HistoryManager
            self.history_manager = HistoryManager(shell=self, parent=self, hist_file=':memory:', enabled=False)

        def init_sys_modules(self):
            pass

        def init_io(self):
            pass

        def enable_gui(self, gui=None):
            pass

        def system(self, command):
            code = _run(self.var_expand(command, depth=1))
            self.user_ns['_exit_code'] = code

        system_raw = system_piped = system

        def getoutput(self, command, split=True, depth=0):
            import subprocess
            from IPython.utils.text import LSString, SList
            process = subprocess.run(self.var_expand(command, depth=depth + 1), shell=True, text=True,
                                     stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
            text = process.stdout
            return SList(text.splitlines()) if split else LSString(text)

        def _showtraceback(self, etype, evalue, stb):
            lines = stb if isinstance(stb, list) else [stb]
            text = ordinary_path('\n'.join(lines).replace('m/lib/', 'm /lib/')).replace('m /usr/', 'm/usr/')
            _mirror.emit('error', text=text, data={'ename': etype.__name__, 'evalue': str(evalue)})

        def ask_exit(self):
            self.exit_now = True

    return Shell


def _run(command):
    from _mirror._process import run_streaming
    return run_streaming(command)


def shell(main):
    global _shell
    if _shell is None:
        cls = _make()
        cls.clear_instance()
        _shell = cls.instance(user_module=main, colors='neutral')
        _shell.config['IPKernelApp'] = type(_shell.config)()  # How libraries tell a notebook from a terminal.
        builtins.get_ipython = _shell.get_ipython
        builtins.display = __import__('IPython.display', fromlist=['display']).display
        _hide_runtime(_shell)
        _register_progress_bars()
    return _shell


def _hide_runtime(ip):
    """Tracebacks start in the cell, and skip the inside of our packages."""
    from IPython.core import ultratb
    from _mirror._kernel import _hidden
    records = ultratb.VerboseTB.get_records

    def get_records(self, etb, number_of_lines_of_context, tb_offset):
        while etb is not None and _hidden(etb.tb_frame.f_code.co_filename):
            etb = etb.tb_next
        return [r for r in records(self, etb, number_of_lines_of_context, tb_offset)
                if not _hidden(getattr(r, 'filename', None) or '')] if etb is not None else []
    ultratb.VerboseTB.get_records = get_records


def _register_progress_bars():
    from _mirror import _progress
    _progress.install()


def run_cell(code, request, main):
    ip = shell(main)
    ip.in_terminal = request['filename'].startswith('<ipython-')
    ip.exit_now = False
    ip.colors = 'linux' if ip.in_terminal else 'neutral'
    if ip.in_terminal:
        os.environ.pop('MPLBACKEND', None)
    from _mirror._patches import wait_for
    sys.displayhook = ip.displayhook
    if not code.strip():
        return {'ok': True}
    try:
        transformed, failure = ip.transform_cell(code), None
    except Exception:
        transformed, failure = code, sys.exc_info()
    result = wait_for(ip.run_cell_async(code, store_history=True, transformed_cell=transformed,
                                        preprocessing_exc_tuple=failure))
    ip.events.trigger('post_execute')
    ip.events.trigger('post_run_cell', result)
    count = result.execution_count or ip.execution_count
    if ip.exit_now:
        return {'ok': False, 'error': 'SystemExit: 0', 'exitCode': 0, 'executionCount': count}
    error = result.error_before_exec or result.error_in_exec
    if error is None:
        return {'ok': True, 'executionCount': count}
    text = f'{type(error).__name__}: {error}' if str(error) else type(error).__name__
    return {'ok': False, 'error': text, 'executionCount': count}


def complete(code, cursor, main):
    ip = shell(main)
    from IPython.core.completer import provisionalcompleter
    with provisionalcompleter():
        found = list(ip.Completer.completions(code, cursor))
    if not found:
        return {'matches': [], 'start': cursor, 'end': cursor}
    start, end = min(c.start for c in found), max(c.end for c in found)
    matches = []
    for c in found:
        text = code[start:c.start] + c.text + code[c.end:end]
        if all(m['text'] != text for m in matches):
            matches.append({'text': text, 'type': c.type or ''})
    return {'matches': matches[:200], 'start': start, 'end': end}


def inspect(code, cursor, main):
    ip = shell(main)
    from IPython.utils.tokenutil import token_at_cursor
    name = token_at_cursor(code, cursor)
    try:
        data = ip.object_inspect_mime(name, detail_level=0)
    except KeyError:
        return None
    return {'name': name, 'data': _bundle(data)}


def is_complete(code, main):
    status, indent = shell(main).check_complete(code)
    return {'status': status, 'indent': ' ' * (indent or 0)}
