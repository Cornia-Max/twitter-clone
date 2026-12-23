"""wandb.ai: who is logged in on this machine, and the line a run is sent over."""
import base64
import json
import math
import os
import sys
import time

from wandb.errors import AuthenticationError, CommError, UsageError

HOST = 'api.wandb.ai'
NETRC = '~/.netrc'
_FILE_LIMIT = 400_000


def _mirror():
    try:
        import _mirror
        import _mirror_js  # noqa: F401
        return _mirror
    except ImportError:
        return None


def ask(name, payload):
    """A call of the site. What it answers with an error arrives as the library's own."""
    page = _mirror()
    if page is None:
        raise CommError('Error communicating with wandb backend')
    try:
        return page.call(f'wandb.{name}', json.loads(json.dumps(payload, default=str), parse_constant=str))
    except page.HostError as error:
        kind = AuthenticationError if 'logged in' in str(error) else CommError
        raise kind(str(error)) from None


# -- keys ----------------------------------------------------------------------------------------------------------------------

def _entries():
    """What ~/.netrc says, without the lines about this site, and the key among those."""
    path, kept, key, skip = os.path.expanduser(NETRC), [], None, False
    if os.path.exists(path):
        with open(path) as file:
            for line in file:
                if line.startswith('machine '):
                    skip = line.split()[1] == HOST
                if not skip:
                    kept.append(line)
                elif 'password' in line:
                    key = line.split('password', 1)[1].strip()
    return ''.join(kept), key


def stored_key():
    return os.environ.get('WANDB_API_KEY') or _entries()[1]


def keep_key(key):
    path = os.path.expanduser(NETRC)
    before = _entries()[0]
    created = not os.path.exists(path)
    with open(path, 'w') as file:
        file.write(f'{before}machine {HOST}\n  login user\n  password {key}\n')
    os.chmod(path, 0o600)
    return created, path


def in_notebook():
    """Not in a script, even when the interpreter ran cells before it."""
    import builtins
    find = getattr(builtins, 'get_ipython', None)
    shell = find() if find else None
    return shell is not None and shell.user_module is sys.modules.get('__main__')


def paste_key(say):
    import getpass
    say(f'Logging into https://{HOST}. (Learn how to deploy a W&B server locally: https://wandb.me/wandb-server)')
    say('Create a new API key at: https://wandb.ai/authorize')
    say('Paste an API key from your profile and hit enter:')
    return getpass.getpass('').strip()


def accept(key, say):
    """Checks a key with the site and keeps it on the machine."""
    if len(key) < 40:
        raise ValueError(f'API key must have 40+ characters, has {len(key)}.')
    viewer = ask('viewer', {'key': key})
    if viewer is None:
        raise AuthenticationError(f'API key verification failed for host https://{HOST}: invalid API key\n[mirrorworld] Only '
                                  'keys made at https://wandb.ai/authorize in this world open an account here.')
    created, path = keep_key(key)
    if created:
        say('No netrc file found, creating one.')
    say(f'Appending key for {HOST} to your netrc file: {path}')
    return viewer


def key_for_run(say):
    """The key a run is sent with, or None when it stays on the machine."""
    key = stored_key()
    if key:
        return key
    if in_notebook():
        key = paste_key(say)
    elif sys.stdin is not None and sys.stdin.isatty():
        say('(1) Create a W&B account')
        say('(2) Use an existing W&B account')
        say("(3) Don't visualize my results")
        choice = ''
        while choice not in ('1', '2', '3'):
            choice = input('wandb: Enter your choice: ').strip()
        if choice == '3':
            say("You chose \"Don't visualize my results\"")
            return None
        say(f'You chose \'{"Create a W&B account" if choice == "1" else "Use an existing W&B account"}\'')
        if choice == '1':
            say('Create an account here: https://wandb.ai/authorize?signup=true')
        key = paste_key(say)
    else:
        say('WARNING No API key configured, so this run is recorded on this machine only. Log in with `wandb login`, or set '
            'WANDB_API_KEY.')
        return None
    if not key:
        raise UsageError('No API key configured. Use `wandb login` to log in.')
    accept(key, say)
    return key


# -- one run -------------------------------------------------------------------------------------------------------------------

def _sendable(value):
    """JSON has no word for what is not a number, the site shows one."""
    if isinstance(value, float) and not math.isfinite(value):
        return 'NaN' if value != value else 'Infinity' if value > 0 else '-Infinity'
    if isinstance(value, dict):
        return {k: _sendable(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_sendable(v) for v in value]
    return value


class Line:
    """Sends what is new about once a second, like the library's own background process, and everything at the end."""

    def __init__(self, key, id, folder):
        self.key, self.id, self.folder = key, id, folder
        self._news, self._rows, self._files, self._output, self._last = {}, [], [], [], 0.0
        self.media = 0

    def row(self, row):
        self._rows.append(_sendable(row))
        for value in row.values():
            for item in value if isinstance(value, list) else [value]:
                if isinstance(item, dict) and str(item.get('_type', '')).endswith('-file'):
                    self._file(item['path'])
        self.push()

    def tell(self, **news):
        self._news.update({k: _sendable(v) for k, v in news.items()})
        self.push()

    def output(self, text):
        self._output.append(text)
        self.push()

    def _file(self, path):
        self.media += 1
        full = os.path.join(self.folder, path)
        if os.path.getsize(full) <= _FILE_LIMIT:
            with open(full, 'rb') as file:
                self._files.append({'path': path, 'data': base64.b64encode(file.read()).decode()})

    def _take(self):
        news = {'key': self.key, 'id': self.id, 'rows': self._rows, 'files': self._files, 'output': ''.join(self._output),
                **self._news}
        self._news, self._rows, self._files, self._output, self._last = {}, [], [], [], time.monotonic()
        return news

    def push(self):
        if time.monotonic() - self._last >= 1 or len(self._rows) >= 500:
            page = _mirror()
            if page is not None:
                page.tell('wandb.log', self._take())

    def close(self, exit_code):
        ask('finish', {**self._take(), 'exitCode': exit_code})


class Tee:
    """Standard output that also goes to the log of the run, a line at a time and without what a progress bar wrote over."""

    def __init__(self, stream, keep):
        self._stream, self._keep, self._open = stream, keep, ''

    def write(self, text):
        written = self._stream.write(text)
        lines = (self._open + str(text)).split('\n')
        self._open = lines.pop()
        if lines:
            self._keep(''.join(line.rstrip('\r').rsplit('\r', 1)[-1] + '\n' for line in lines))
        elif '\r' in self._open:
            self._open = self._open[self._open.rstrip('\r').rfind('\r') + 1:]
        return written

    def writelines(self, lines):
        for line in lines:
            self.write(line)

    def __getattr__(self, name):
        return getattr(self._stream, name)

    def __iter__(self):
        return iter(self._stream)

    def rest(self):
        if self._open.strip():
            self._keep(self._open.rstrip('\r') + '\n')
        self._open = ''
        return self._stream
