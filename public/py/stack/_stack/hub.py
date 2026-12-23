"""
huggingface.co for Python programs. Repositories of this world, accounts and tokens are answered by the page; what exists on
the real Hub is read there directly, without the player's token. Nothing is ever written to the real one.
"""
import base64
import functools
import json
import os
import re
import shutil
import sys
import time
import types
import urllib.parse

import _mirror
from _stack import net, weights

#: Files that have to be read completely, a table or a pickle, are downloaded up to this size.
FILE_BYTES = 300e6
_API = 'https://huggingface.co/api'
_json, _copies = {}, {}


# -- the real Hub ---------------------------------------------------------------------------------------------------------


def _api(path):
    """(status, parsed answer) of a GET on the real API, remembered while the program runs."""
    if path not in _json:
        status, headers, body = net.fetch(f'{_API}/{path}')
        value = json.loads(body) if status == 200 else None
        following = re.search(r'<([^>]+)>;\s*rel="next"', headers.get('link', ''))
        while following and isinstance(value, list):
            status, headers, body = net.fetch(following.group(1))
            if status != 200:
                break
            value += json.loads(body)
            following = re.search(r'<([^>]+)>;\s*rel="next"', headers.get('link', ''))
        _json[path] = status, value
    return _json[path]


def _quote(text):
    return urllib.parse.quote(text, safe='')


def _entry(kind, repo, revision, path):
    """What the real Hub knows about one file, or None."""
    folder = path.rpartition('/')[0]
    _, tree = _api(f'{kind}/{repo}/tree/{_quote(revision)}' + (f'/{urllib.parse.quote(folder)}' if folder else ''))
    return next((e for e in tree or () if e['path'] == path), None)


def _copy_of(kind, repo):
    """Files of a gated repository cannot be read without its owner's consent; many have a public copy."""
    if repo not in _copies:
        name = repo.rpartition('/')[2]
        names = [name, f'Meta-{name}', name.replace('Meta-', '')] if kind == 'models' else []
        found = next((f'unsloth/{n}' for n in dict.fromkeys(names) if _api(f'models/unsloth/{n}')[0] == 200), None)
        if found:
            print(f'[mirrorworld] {repo} is gated on the real Hub. Its files are read from the public copy {found}.',
                  file=sys.stderr)
        _copies[repo] = found
    return _copies[repo]


class Place:
    """A /resolve/ address on the real Hub."""

    def __init__(self, kind, repo, revision, path, gated):
        self.kind, self.repo, self.revision, self.path = kind, repo, revision, path
        if gated:
            copy = _copy_of(kind, repo)
            if copy:
                self.repo, self.revision = copy, 'main'
            self.closed = copy is None
        else:
            self.closed = False
        prefix = '' if kind == 'models' else f'{kind}/'
        self.url = f'https://huggingface.co/{prefix}{self.repo}/resolve/{_quote(self.revision)}/{urllib.parse.quote(path)}'

    def head(self):
        """The headers huggingface_hub asks for before it downloads. A browser never sees those of a redirect."""
        if self.closed:
            text = f'The files of {self.repo} are gated on the real Hub and there is no public copy.'
            return 403, {'x-error-code': 'GatedRepo', 'x-error-message': text}
        _, info = _api(f'{self.kind}/{self.repo}/revision/{_quote(self.revision)}')
        if info is None and _api(f'{self.kind}/{self.repo}')[1] is None:
            return 401, {'x-error-code': 'RepoNotFound', 'x-error-message': 'Invalid username or password.'}
        if info is None:
            return 404, {'x-error-code': 'RevisionNotFound', 'x-error-message': f'Invalid rev id: {self.revision}'}
        commit = {'x-repo-commit': info['sha']}
        entry = _entry(self.kind, self.repo, self.revision, self.path)
        if entry is None or entry['type'] != 'file':
            return 404, commit | {'x-error-code': 'EntryNotFound', 'x-error-message': 'Entry not found'}
        lfs = entry.get('lfs')
        etag = f'"{lfs["oid"] if lfs else entry["oid"]}"'
        headers = commit | {'etag': etag, 'content-length': str(entry['size']), 'accept-ranges': 'bytes'}
        if lfs:
            headers |= {'x-linked-etag': etag, 'x-linked-size': str(entry['size'])}
        return 200, headers


_RESOLVE = re.compile(r'^/(?:(datasets|spaces)/)?((?:[\w.-]+/)?[\w.-]+)/(?:resolve|raw)/([^/]+)/(.+)$')


def _place(url, gated=False):
    match = _RESOLVE.match(urllib.parse.urlsplit(url).path)
    if not match:
        return None
    kind, repo, revision, path = match.groups()
    return Place(kind or 'models', repo, urllib.parse.unquote(revision), urllib.parse.unquote(path), gated)


def _paths_info(url, body):
    """The one question that is asked with POST; the same is in the listings."""
    match = re.match(r'^/api/(\w+)/(.+)/paths-info/([^/]+)$', urllib.parse.urlsplit(url).path)
    kind, repo, revision = match.groups()
    paths = json.loads(body)['paths'] if body.lstrip().startswith('{') else urllib.parse.parse_qs(body).get('paths', [])
    found = (_entry(kind, repo, urllib.parse.unquote(revision), p.strip('/')) for p in ([paths] if isinstance(paths, str)
                                                                                       else paths))
    return [entry for entry in found if entry]


# -- requests -------------------------------------------------------------------------------------------------------------


def _token(headers):
    value = next((v for k, v in (headers or {}).items() if k.lower() == 'authorization'), '')
    return value.partition(' ')[2] or None


def _ask(url, method, headers, body=None):
    """The page's answer, or {'direct': True}."""
    if net.js is None:
        return {'direct': True}
    return _ask_page('hub.route', {'url': url, 'method': method, 'token': _token(headers), 'body': body})


def _ask_page(name, payload):
    return _call(name, payload)


def answer(request):
    """{'url', 'method', 'headers', 'body', 'encoding'} -> {'status', 'headers', 'body', 'encoding'}"""
    url, method = request['url'], request.get('method', 'GET')
    if urllib.parse.urlsplit(url).path.startswith('/api/telemetry'):
        return {'status': 200, 'headers': {}, 'body': ''}
    body = request.get('body')
    if body and request.get('encoding') == 'base64':
        body = base64.b64decode(body).decode('utf-8', 'replace')
    reply = _ask(url, method, request.get('headers'), body)
    if not reply.get('direct'):
        if reply.get('json') is not None:
            return {'status': reply['status'], 'headers': reply.get('headers'), 'body': json.dumps(reply['json'])}
        body, status, headers = reply.get('body', ''), reply['status'], reply.get('headers') or {}
        part = next((v for k, v in (request.get('headers') or {}).items() if k.lower() == 'range'), '')
        part = re.fullmatch(r'bytes=(\d+)-(\d*)', part)
        if part and status == 200 and method == 'GET':
            data = base64.b64decode(body)
            first, last = int(part[1]), min(int(part[2] or len(data)), len(data) - 1)
            body, status = base64.b64encode(data[first:last + 1]).decode(), 206
            headers = headers | {'content-range': f'bytes {first}-{last}/{len(data)}'}
        return {'status': status, 'headers': headers, 'body': body, 'encoding': 'base64'}
    if method == 'POST' and '/paths-info/' in url:
        return {'status': 200, 'headers': {'content-type': 'application/json'}, 'body': json.dumps(_paths_info(url, body))}
    place = _place(reply.get('url') or url, reply.get('gated'))
    # Changed in this world: the repository has a commit of its own, also where the file is still the real one.
    here = {'x-repo-commit': reply['commit']} if reply.get('commit') else {}
    if place and (method == 'HEAD' or place.closed):
        status, headers = place.head()
        headers = headers | here
        return {'status': status, 'headers': headers, 'body': ''}
    status, headers, data = net.fetch(place.url if place else url, method, request.get('headers'))
    if place and status == 404:
        headers = place.head()[1]
    headers = {**(headers or {}), **here}
    return {'status': status, 'headers': headers, 'body': base64.b64encode(data).decode(), 'encoding': 'base64'}


_call = _mirror.call


def _calls(name, payload=None):
    if name == 'net.fetch' and urllib.parse.urlsplit(payload['url']).hostname in net.HOSTS:
        return answer(payload)
    return _call(name, payload)


def install():
    if _mirror.call is not _calls:
        globals()['_call'] = _mirror.call
        _mirror.call = _calls


def _file_system(module):
    """pyarrow reads remote files from inside compiled code, where the page cannot be asked: that is done on opening."""
    File = module.HfFileSystemFile
    init, fetch_range = File.__init__, File._fetch_range

    @functools.wraps(init)
    def opened(self, *args, **kwargs):
        init(self, *args, **kwargs)
        self._bytes = self._place = None
        if net.js is None or 'r' not in self.mode or not hasattr(self.resolved_path, 'repo_id'):
            return
        url = self.url()
        reply = _ask(url, 'GET', self.fs._api._build_hf_headers())
        if reply.get('direct'):
            self._place = _place(reply.get('url') or url, reply.get('gated'))
        elif reply['status'] == 200:
            self._bytes = base64.b64decode(reply.get('body', ''))

    def _fetch_range(self, start, end):
        if self._bytes is not None:
            return self._bytes[start:end]
        if self._place is None or self._place.closed:
            return fetch_range(self, start, end)
        status, _, data = net.fetch(self._place.url, headers={'range': f'bytes={start}-{end - 1}'})
        if status not in (200, 206):
            raise OSError(f'{status} for url: {self._place.url}')
        return data[start:end] if status == 200 else data
    File.__init__, File._fetch_range = opened, _fetch_range


# -- downloads ------------------------------------------------------------------------------------------------------------


def _speed(up=False):
    """What the network of this machine moves per second."""
    phone = 'com.termux' in os.environ.get('PREFIX', '')
    return (5e6 if up else 11e6) if phone else (190e6 if up else 420e6)


def _bar(module, size, name, tqdm_class, given):
    if given is not None:
        return given
    kwargs = {'unit': 'B', 'unit_scale': True, 'total': size, 'initial': 0, 'desc': name}
    if tqdm_class is not None:
        try:
            return tqdm_class(**kwargs, name='huggingface_hub.http_get')
        except TypeError:
            return tqdm_class(**kwargs)
    from huggingface_hub.utils import tqdm
    return tqdm(**kwargs, name='huggingface_hub.http_get')


def _get(module, original):
    def http_get(url, temp_file, *, proxies=None, resume_size=0, headers=None, expected_size=None, displayed_filename=None,
                 tqdm_class=None, _nb_retries=5, _tqdm_bar=None, **_):
        place = _place(url) if urllib.parse.urlsplit(url).hostname in net.HOSTS else None
        if place is None:
            options = {'proxies': proxies} if proxies else {}
            return original(url, temp_file, resume_size=resume_size, headers=headers, expected_size=expected_size,
                            displayed_filename=displayed_filename, **options)
        name = displayed_filename or place.path
        name = f'(…){name[-40:]}' if len(name) > 40 else name
        reply = _ask(url, 'GET', headers)
        if not reply.get('direct'):
            if reply['status'] != 200:
                raise OSError(reply['headers'].get('x-error-message', f'{reply["status"]} for {url}'))
            data = base64.b64decode(reply.get('body') or '')
            size = int(reply['headers'].get('x-linked-size') or len(data))
            with _bar(module, size, name, tqdm_class, _tqdm_bar) as bar:
                _pass_time(bar, size)
            temp_file.write(data)
            if size != len(data):
                weights.SIZES[os.path.realpath(temp_file.name)] = size
            return None
        if reply.get('gated') or reply.get('url'):
            place = _place(reply.get('url') or url, reply.get('gated'))
        size = expected_size
        entry = None
        if size is None or place.path.endswith('.safetensors'):
            entry = _entry(place.kind, place.repo, place.revision, place.path)
            size = entry['size'] if entry else size
        if place.path.endswith('.safetensors') and size and size > 64e6:
            return _weights(module, place, size, temp_file, name, tqdm_class, _tqdm_bar)
        if size and size > FILE_BYTES:
            raise OSError(f'[mirrorworld] {place.path} of {place.repo} is {size / 1e9:.1f} GB. A browser cannot hold it. Datasets '
                          'of this size can be read with streaming=True.')
        with _bar(module, size, name, tqdm_class, _tqdm_bar) as bar:
            started = time.monotonic()
            if size and size > 8e6 and net.js is not None and _mirror.can_wait():
                net.download(place.url, size, bar.update)
                for at in range(0, size, 1 << 25):
                    temp_file.write(net.read(place.url, at, min(1 << 25, size - at), size))
                net.forget(place.url)
            else:
                status, _, data = net.fetch(place.url)
                if status != 200:
                    raise OSError(f'{status} for url: {place.url}')
                temp_file.write(data)
                bar.update(len(data))
            left = (size or 0) / _speed() - (time.monotonic() - started)
            if left > 0:
                time.sleep(left)
        return None
    return http_get


def _pass_time(bar, size, up=False):
    """The machine's network moves the bytes; the program waits as long as it would."""
    speed, started, done = _speed(up), time.monotonic(), 0
    while done < size:
        time.sleep(min(0.4, max((size - done) / speed, 0.001)))
        now = min(size, int((time.monotonic() - started) * speed))
        bar.update(now - done)
        done = now


def _weights(module, place, size, temp_file, name, tqdm_class, given):
    """The header of the file and where the rest is. Small models are downloaded as well, big ones are never computed."""
    status, _, head = net.fetch(place.url, headers={'range': 'bytes=0-7'})
    if status not in (200, 206):
        raise OSError(f'{status} for url: {place.url}')
    length = int.from_bytes(head[:8], 'little')
    text = net.fetch(place.url, headers={'range': f'bytes=8-{7 + length}'})[2][:length]
    with _bar(module, size, name, tqdm_class, given) as bar:
        if size <= net.EAGER_BYTES and net.js is not None and _mirror.can_wait():
            net.download(place.url, size, bar.update)
        else:
            _pass_time(bar, size)
    about = {'source': place.url, 'size': size}
    temp_file.write(head[:8] + text + weights.MARK + json.dumps(about).encode() + b'\n')
    weights.SIZES[os.path.realpath(temp_file.name)] = size


def _move(original):
    def _chmod_and_move(src, dst):
        size = weights.SIZES.pop(os.path.realpath(src), None)
        original(src, dst)
        if size is not None:
            weights.nominal(str(dst), size)
    return _chmod_and_move


# -- uploads --------------------------------------------------------------------------------------------------------------


_uploads = [0]


def _commit(module):
    def create_commit(self, repo_id, operations, *, commit_message, commit_description=None, token=None, repo_type=None,
                      revision=None, create_pr=None, num_threads=5, parent_commit=None, run_as_future=False, **_):
        if not commit_message:
            raise ValueError("`commit_message` can't be empty, please pass a value.")
        from huggingface_hub import _commit_api as kinds
        operations, repo_type = list(operations), repo_type or 'model'
        secret = (self._build_hf_headers(token=token).get('authorization') or '').partition(' ')[2]
        repo_id = str(repo_id)
        self.repo_info(repo_id, repo_type=repo_type, token=token)
        branch = None if revision in (None, 'main', 'refs/heads/main') else str(revision).removeprefix('refs/heads/')
        additions = [op for op in operations if isinstance(op, kinds.CommitOperationAdd)]
        removed = [op.path_in_repo.rstrip('/') for op in operations if isinstance(op, kinds.CommitOperationDelete)]
        if len(additions) + len(removed) < len(operations):
            raise ValueError('[mirrorworld] Files cannot be copied inside of a repository from Python here. Download and upload them.')
        try:
            _ask_page('hub.mayUpload', {'repoId': repo_id, 'type': repo_type, 'token': secret, 'createPr': bool(create_pr)})
        except _mirror.HostError as error:
            _refuse(str(error), repo_id, repo_type, 'preupload')
        _uploads[0] += 1
        home = os.environ.get('HF_HOME') or os.path.expanduser('~/.cache/huggingface')
        folder = f'{home}/.upload-{os.getpid()}-{_uploads[0]}'
        sizes, total = {}, 0
        for op in additions:
            target = os.path.join(folder, op.path_in_repo)
            os.makedirs(os.path.dirname(target), exist_ok=True)
            with op.as_file() as source, open(target, 'wb') as out:
                while chunk := source.read(1 << 24):
                    out.write(chunk)
                stored = out.tell()
            size = weights.nominal_size(target)
            if isinstance(op.path_or_fileobj, (str, os.PathLike)):
                size = max(size, weights.nominal_size(op.path_or_fileobj))
            total += size
            if size != stored:
                sizes[op.path_in_repo] = size
        large = [op.path_in_repo for op in additions if os.path.splitext(op.path_in_repo)[1] in _LARGE]
        if large:
            _show_upload(module, large, total)
        try:
            _mirror.push_files()
            done = _ask_page('hub.upload', {'repoId': repo_id, 'type': repo_type, 'dir': folder, 'message': commit_message,
                                           'token': secret, 'sizes': sizes, 'files': [op.path_in_repo for op in additions],
                                           'body': commit_description, 'branch': branch, 'createPr': bool(create_pr),
                                           'remove': removed})
        except _mirror.HostError as error:
            _refuse(str(error), repo_id, repo_type)
        finally:
            _remove(folder)
        prefix = '' if repo_type == 'model' else f'{repo_type}s/'
        return module.CommitInfo(commit_url=f'{self.endpoint}/{prefix}{repo_id}/commit/{done["oid"]}', commit_message=commit_message,
                                 commit_description=commit_description or '', oid=done['oid'], pr_url=done.get('pull'))
    return create_commit


_LARGE = {'.safetensors', '.bin', '.pt', '.pth', '.parquet', '.gguf', '.zip', '.arrow', '.h5', '.onnx', '.msgpack', '.model'}


def _show_upload(module, files, total):
    from huggingface_hub.utils import tqdm
    options = {'total': total, 'unit': 'B', 'unit_scale': True, 'unit_divisor': 1000, 'miniters': 1,
               'bar_format': '{l_bar}{bar}| {n_fmt:>5}B / {total_fmt:>5}B{postfix:>12}'}
    count = len(files)
    both = [tqdm(desc=f'Processing Files (0 / {count})'.ljust(30), position=0, **options),
            tqdm(desc='New Data Upload'.ljust(30), position=1, **options)]

    class Bars:
        @staticmethod
        def update(n):
            for bar in both:
                bar.set_postfix_str(f'{tqdm.format_sizeof(_speed(True))}B/s  ', refresh=False)
                bar.update(n)
    _pass_time(Bars, total, up=True)
    both[0].set_description(f'Processing Files ({count} / {count})'.ljust(30))
    for bar in both:
        bar.close()


def _remove(folder):
    shutil.rmtree(folder, ignore_errors=True)


def _refuse(text, repo_id, repo_type, step='commit'):
    import threading
    from huggingface_hub.errors import HfHubHTTPError
    status, _, message = text.partition(' ')
    status = int(status) if status.isdigit() else 400
    url = f'https://huggingface.co/api/{repo_type}s/{repo_id}/{step}/main'
    label = {401: 'Unauthorized', 403: 'Forbidden', 413: 'Payload Too Large'}.get(status, 'Bad Request')
    text = f'{status} Client Error: {label} for url: {url}\n\n{message}'
    if threading.current_thread() is not threading.main_thread():
        # A push in the background keeps its error to itself until somebody asks for the result, and few scripts do.
        print(f'[mirrorworld] A push to {repo_id} in the background failed: {status} {label}. {message}', file=sys.stderr, flush=True)
    answer = types.SimpleNamespace(status_code=status, headers={}, url=url, request=None)
    try:
        raise HfHubHTTPError(text, response=answer) from None
    except (TypeError, AttributeError):
        raise OSError(text) from None


# -- in place -------------------------------------------------------------------------------------------------------------


def _file_lock(module):
    # A lock that was refused its options is deleted without ever having had a state.
    delete = getattr(module.BaseFileLock, '__del__', None)
    if delete:
        module.BaseFileLock.__del__ = lambda self: delete(self) if hasattr(self, '_context') else None


def adjust(module):
    if module.__name__ == 'filelock._api':
        _file_lock(module)
        return
    if module.__name__.endswith('constants'):
        module.HF_HUB_DISABLE_XET = True  # hf-xet is compiled for servers. The same files come over plain HTTPS.
        module.HF_HUB_DISABLE_TELEMETRY = True  # It would be sent from a thread that never ends.
        return
    if module.__name__.endswith('hf_file_system'):
        _file_system(module)
        return
    if module.__name__.endswith('file_download'):
        module.http_get = _get(module, module.http_get)
        module._chmod_and_move = _move(module._chmod_and_move)
        return
    module.HfApi.create_commit = module.future_compatible(_commit(module))
    module.HfApi.preupload_lfs_files = lambda self, repo_id, additions, **_: None
    for name in ('create_commit', 'preupload_lfs_files'):
        setattr(module, name, getattr(module.api, name))
