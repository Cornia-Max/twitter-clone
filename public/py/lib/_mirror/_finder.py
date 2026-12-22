"""
Imports. What is installed on the machine decides what can be imported; the code itself is fetched on first use: our own
packages (torch and friends) from this site, the rest from the Pyodide distribution or as real wheels from PyPI.
"""
import importlib
import importlib.machinery
import importlib.metadata
import io
import json
import os
import re
import sys
import zipfile

import _mirror

SITE = '/usr/local/lib/python3.14/dist-packages'
_LIBRARY = ('/lib/', '/usr/')
_ALIASES = {
    'dotenv': 'python-dotenv', 'git': 'gitpython', 'serial': 'pyserial', 'fitz': 'pymupdf', 'jwt': 'pyjwt',
    'magic': 'python-magic', 'docx': 'python-docx', 'pptx': 'python-pptx', 'telegram': 'python-telegram-bot',
    'discord': 'discord-py', 'slugify': 'python-slugify', 'Levenshtein': 'levenshtein', 'pkg_resources': 'setuptools',
    'huggingface_hub': 'huggingface-hub', 'rouge': 'rouge-score', 'lm_eval': 'lm-eval', 'umap': 'umap-learn',
    'attr': 'attrs', 'OpenSSL': 'pyopenssl', 'flash_attn': 'flash-attn', 'google': 'protobuf',
}
_FAMILIES = {'opencv-python': ('opencv-python-headless', 'opencv-contrib-python', 'opencv-contrib-python-headless'),
             'psycopg': ('psycopg-binary',)}
_pip = {}
_lock = {}
_providers = {}
_fetched = set()
_refused = {}


def normalize(name):
    return re.sub(r'[-_.]+', '-', name).lower()


def set_packages(pip):
    _pip.clear()
    _pip.update({normalize(name): version for name, version in pip.items()})
    _refused.clear()


def program_path(first):
    """sys.path[0] is the directory of the program, like in CPython."""
    keep = [p for p in sys.path if p.startswith(_LIBRARY)]
    extra = [p for p in os.environ.get('PYTHONPATH', '').split(':') if p]
    sys.path[:] = [first, *extra, *keep]
    importlib.invalidate_caches()


def _installed(dist):
    return dist in _pip or any(other in _pip for other in _FAMILIES.get(dist, ()))


def _asked_by_library():
    frame = sys._getframe(2)
    while frame:
        filename = frame.f_code.co_filename
        if not filename.startswith('<frozen importlib') and '/_mirror/_finder' not in filename:
            return filename.startswith((*_LIBRARY, '<frozen'))
        frame = frame.f_back
    return True


def _own(name):
    from _mirror_js import owns
    return owns(name)


class Gate(importlib.metadata.DistributionFinder):
    """First on the path: hides packages this interpreter has but the machine has not."""

    def find_spec(self, name, path=None, target=None):
        if path is not None or name.startswith('_') or name in sys.stdlib_module_names:
            return None
        dist = _ALIASES.get(name) or _providers.get(name) or (normalize(name) if _own(name) else None)
        if dist and not _installed(dist) and not _asked_by_library():
            raise ModuleNotFoundError(f'No module named {name!r}', name=name)
        return None

    def find_distributions(self, context=importlib.metadata.DistributionFinder.Context()):
        """Versions as pip lists them, whether or not the files were needed already."""
        wanted = normalize(context.name) if context.name else None
        for name, version in list(_pip.items()):
            if wanted in (None, name):
                yield Recorded(name, version)


class Recorded(importlib.metadata.Distribution):
    def __init__(self, name, version):
        self._text = f'Metadata-Version: 2.4\nName: {name}\nVersion: {version}\n'

    def read_text(self, filename):
        return self._text if filename in ('METADATA', 'PKG-INFO') else None

    def locate_file(self, path):
        return SITE + '/' + str(path)


class Fetcher:
    """Last on the path: gets a package that is installed on the machine but not in this interpreter yet."""

    def find_spec(self, name, path=None, target=None):
        if path is not None or '.' in name:
            return None
        if not _provide(name):
            return None
        importlib.invalidate_caches()
        return importlib.machinery.PathFinder.find_spec(name, sys.path)

    def invalidate_caches(self):
        pass


def _provide(name):
    if _own(name):
        if name in _fetched:
            return False
        _fetched.add(name)
        fetch_own(name)
        return True
    package = _providers.get(name)
    if package:
        if package in _fetched:
            return False
        load([package])
        return True
    dist = _ALIASES.get(name) or normalize(name)
    if name == 'ipywidgets' and _asked_by_library():
        return False  # Libraries look for it to draw progress bars, which _progress.py does here.
    if dist in _pip:
        return _wheel(dist)
    # Import names that differ from the project's name: look into what was installed by hand, newest first.
    if _asked_by_library():
        return False
    for other in reversed(_mirror.host().get('added', [])):
        other = normalize(other)
        if other not in _fetched and other not in _lock and not _own(other.replace('-', '_')) and _wheel(other):
            if importlib.machinery.PathFinder.find_spec(name, sys.path):
                return True
    return False


def fetch_own(name):
    import _mirror_js
    if _mirror.can_wait():
        _mirror.wait(_mirror_js.installOwn, name)
    else:
        _mirror_js.installOwnBlocking(name)


def _with_dependencies(names):
    out, queue = [], list(names)
    while queue:
        name = queue.pop()
        if name in out or name in _fetched or name not in _lock:
            continue
        out.append(name)
        queue += [normalize(d) for d in _lock[name]['depends']]
    return out


def load(names):
    """Packages of the Pyodide distribution, compiled for the browser."""
    import _mirror_js
    names = _with_dependencies(names)
    if not names:
        return
    if _mirror.can_wait():
        _mirror.wait(_mirror_js.loadPackages, _to_js(names))
    else:
        for name in names:
            url = _lock[name]['file']
            if '://' not in url:
                url = 'https://cdn.jsdelivr.net/pyodide/v314.0.8/full/' + url
            _unpack(_mirror_js.downloadBlocking(url).to_bytes(), '/lib/python3.14/site-packages')
    _fetched.update(names)
    importlib.invalidate_caches()


def _to_js(value):
    from pyodide.ffi import to_js
    return to_js(value)


def _unpack(data, where):
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        archive.extractall(where)


def _wheel(dist):
    """Installs a pure-Python wheel from PyPI. Compiled ones cannot run in a browser."""
    import _mirror_js
    if dist in _fetched:
        return False
    if dist in _refused:
        return False
    version = _pip.get(dist, '')
    _mirror_js.progress(f'Loading {dist}')
    try:
        path = f'{dist}/{version}/json' if version else f'{dist}/json'
        info = json.loads(_mirror_js.downloadBlocking(f'https://pypi.org/pypi/{path}').to_bytes())
        wheels = [f for f in info['urls'] if f['packagetype'] == 'bdist_wheel']
        fits = [f for f in wheels if re.search(r'-(py3|py2\.py3|py3\d*|cp3\d+)-none-any\.whl$', f['filename']) or
                'cp314-pyemscripten_2026_0_wasm32' in f['filename']]
        if not fits:
            _refused[dist] = True
            print(f'[mirrorworld] {dist} {version} contains compiled code and cannot be imported in the browser.',
                  file=sys.stderr)
            return False
        _unpack(_mirror_js.downloadBlocking(fits[0]['url']).to_bytes(), SITE)
    except Exception as error:
        reason = 'pypi.org cannot be reached' if 'XMLHttpRequest' in str(error) else error
        print(f'[mirrorworld] {dist} {version} could not be loaded: {reason}', file=sys.stderr)
        return False
    finally:
        _mirror_js.progress('')
    _fetched.add(dist)
    importlib.invalidate_caches()
    return True


def wanted(code, folder):
    """Compiled packages a program will import. Browsers that cannot pause Python need them before it starts."""
    import ast
    seen, names, queue = set(), set(), [(code, folder)]
    while queue:
        source, folder = queue.pop()
        try:
            tree = ast.parse(re.sub(r'(?m)^(\s*)[%!?].*$', r'\1pass', source))
        except (SyntaxError, ValueError):
            continue
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                found = [alias.name for alias in node.names]
            elif isinstance(node, ast.ImportFrom):
                found = [node.module or '']
            else:
                continue
            for name in found:
                local = os.path.join(folder, *name.split('.')) + '.py'
                if local not in seen and os.path.isfile(local):
                    seen.add(local)
                    with open(local, encoding='utf-8', errors='replace') as file:
                        queue.append((file.read(), folder))
                names.add(name.partition('.')[0])
    packages = {_providers[name] for name in names if name in _providers and _installed(_providers[name])}
    return _with_dependencies(packages)


def loaded(names):
    _fetched.update(names)
    importlib.invalidate_caches()


def install():
    import _mirror_js
    _lock.update(json.loads(_mirror_js.lock))
    for name, package in _lock.items():
        if name.endswith('-tests'):
            continue
        for module in package['imports']:
            _providers.setdefault(module.partition('.')[0], name)
    _fetched.update(['numpy', 'torch', '_mirror'])
    sys.meta_path.insert(0, Gate())
    sys.meta_path.append(Fetcher())
