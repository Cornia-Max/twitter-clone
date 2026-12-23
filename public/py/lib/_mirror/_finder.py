"""
Imports. What is installed on the machine decides what can be imported; the code itself is fetched on first use: our own
packages (torch and friends) from this site, the rest from the Pyodide distribution or as real wheels from PyPI.
"""
import importlib
import importlib.machinery
import importlib.metadata
import importlib.util
import io
from json import dumps, loads  # Its own: a program may replace what is in the module.
import os
import re
import sys
import time
import zipfile

import _mirror

SITE = '/usr/local/lib/python3.14/dist-packages'
_LIBRARY = ('/lib/', '/usr/')
_ALIASES = {
    'dotenv': 'python-dotenv', 'git': 'gitpython', 'serial': 'pyserial', 'fitz': 'pymupdf', 'jwt': 'pyjwt',
    'magic': 'python-magic', 'docx': 'python-docx', 'pptx': 'python-pptx', 'telegram': 'python-telegram-bot',
    'discord': 'discord-py', 'slugify': 'python-slugify', 'Levenshtein': 'levenshtein', 'pkg_resources': 'setuptools',
    'huggingface_hub': 'huggingface-hub', 'rouge': 'rouge-score', 'lm_eval': 'lm-eval', 'umap': 'umap-learn',
    'markdown_it': 'markdown-it-py', 'attr': 'attrs', 'OpenSSL': 'pyopenssl', 'flash_attn': 'flash-attn',
    'google': 'protobuf',
}
_FAMILIES = {'opencv-python': ('opencv-python-headless', 'opencv-contrib-python', 'opencv-contrib-python-headless'),
             'psycopg': ('psycopg-binary',)}
_pip = {}
_lock = {}
_providers = {}
_fetched = set()
_refused = {}
#: (distribution, version) -> what PyPI says about it
_releases = {}
#: What the wheels loaded so far depend on: distribution -> version specifiers
_required = {}
#: The same by the library that needs it: distribution -> distributions
_needs = {}


def normalize(name):
    return re.sub(r'[-_.]+', '-', name).lower()


#: The Hugging Face libraries are the real ones from PyPI; public/py/stack/_stack connects them to this world.
_STACK = {'transformers', 'tokenizers', 'datasets', 'huggingface_hub', 'safetensors', 'accelerate', 'peft', 'trl', 'evaluate',
          'bitsandbytes', 'lm_eval', 'sentence_transformers', 'unsloth', 'vllm', 'wandb', 'tensorboard', 'tensorboardX',
          'gradio', 'diffusers', 'timm', 'torchvision'}


#: Imported by packages of the Pyodide distribution that do not declare them.
_NEEDED = {'pandas', 'pyarrow', 'requests', 'packaging', 'typing-extensions', 'pyyaml', 'tqdm', 'regex', 'setuptools', 'six'}

#: Libraries use these where they are, and do without them where they are not.
_CHOSEN = {'gradio', 'unsloth', 'vllm', 'wandb'}

#: Only Python files, but they are nothing without the compiled half of PyTorch.
_NO_USE = {'torchao', 'xformers', 'flash-attn', 'triton', 'apex'}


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


def _asking_library():
    """The distribution whose code is importing something."""
    frame = sys._getframe(2)
    while frame:
        filename = frame.f_code.co_filename
        if not filename.startswith('<frozen importlib') and '/_mirror/_finder' not in filename:
            return normalize(filename.removeprefix(SITE + '/').partition('/')[0]) if filename.startswith(SITE) else None
        frame = frame.f_back
    return None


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


def _folder_only(name):
    found = importlib.machinery.PathFinder.find_spec(name, sys.path)
    return found is not None and found.origin is None and found.submodule_search_locations is not None


class Hidden(ModuleNotFoundError):
    """This interpreter has it, the machine has not."""


Hidden.__name__ = Hidden.__qualname__ = 'ModuleNotFoundError'
Hidden.__module__ = 'builtins'


def _find_spec(name, package=None):
    """importlib.util.find_spec: 'not there' is an answer, not an error."""
    try:
        return _real_find_spec(name, package)
    except Hidden:
        return None


_real_find_spec = importlib.util.find_spec


class Gate(importlib.metadata.DistributionFinder):
    """First on the path: hides packages this interpreter has but the machine has not."""

    def find_spec(self, name, path=None, target=None):
        if path is not None or name.startswith('_') or name in sys.stdlib_module_names:
            return None
        dist = _ALIASES.get(name) or _providers.get(name) or (normalize(name) if _own(name) else None)
        if dist and not _installed(dist) and (name in _CHOSEN or not _asked_by_library()):
            raise Hidden(f'No module named {name!r}', name=name)
        if name in ('anyio', 'pyarrow'):
            import _stack
            _stack.install()
        elif name in _STACK:
            # These take a while to import. The terminal keeps the last name to tell what it waits for.
            import _mirror_js
            _mirror_js.progress(f'Loading {name}')
            _mirror_js.progress('')
            import _stack
            _stack.install()
        # A plain folder of that name, like the ./wandb of an earlier run, must not hide a package that is not here yet.
        if _folder_only(name):
            _provide(name)
            importlib.invalidate_caches()
        # Its finder sits behind this one, but an import that has already begun does not see a finder that is new.
        return sys.modules['_stack'].Adjuster().find_spec(name) if '_stack' in sys.modules else None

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


def _optional(package):
    """Libraries look for dozens of packages they could work with; only what the machine has is worth loading."""
    return package not in _pip and package not in _required and package not in _NEEDED


def _provide(name):
    if _own(name):
        if name in _fetched:
            return False
        _fetched.add(name)
        fetch_own(name)
        return True
    package = _providers.get(name)
    if package:
        if package in _fetched or '_stack' in sys.modules and _optional(package) and _asked_by_library():
            return False
        load([package])
        return True
    dist = _ALIASES.get(name) or normalize(name)
    if name == 'ipywidgets' and _asked_by_library():
        return False  # Libraries look for it to draw progress bars, which _progress.py does here.
    if dist in _pip or dist in _required and _asked_by_library():
        return _wheel(dist)
    if _asked_by_library():
        # What a dependency brings along is known once that dependency is here.
        for other in _needs.get(_asking_library(), ()):
            if dist not in _required and other not in _lock and other not in _fetched and _wheel(other):
                if importlib.machinery.PathFinder.find_spec(name, sys.path):
                    return True
        return dist in _required and dist not in _fetched and _wheel(dist)
    # Import names that differ from the project's name: ask what was installed by hand, newest first.
    for other in reversed(_mirror.host().get('added', [])):
        other = normalize(other)
        if other in _pip and other not in _fetched and other not in _lock and name in _modules(other):
            return _wheel(other)
    return False


def _modules(dist):
    try:
        return (_release(dist, _pip[dist].partition('+')[0]) or {}).get('modules') or ()
    except Exception:
        return ()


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
            _unpack(_download(url), '/lib/python3.14/site-packages')
    _fetched.update(names)
    importlib.invalidate_caches()


def _to_js(value):
    from pyodide.ffi import to_js
    return to_js(value)


def _unpack(data, where):
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        archive.extractall(where)
        _note_requirements(archive)


def _note_requirements(archive):
    """Libraries may import what they depend on even where the machine's package list leaves it out."""
    name = next((n for n in archive.namelist() if n.endswith('.dist-info/METADATA')), None)
    if not name:
        return
    needs = _needs.setdefault(normalize(name.partition('-')[0]), [])
    for line in archive.read(name).decode('utf-8', 'replace').partition('\n\n')[0].splitlines():
        found = re.match(r'Requires-Dist: ([\w.-]+)(?:\[[^\]]*\])?\s*\(?([^;)]*)\)?\s*(;.*)?$', line)
        if found and not re.search(r'extra|== "emscripten"', found[3] or ''):
            _required.setdefault(normalize(found[1]), found[2].strip())
            needs.append(normalize(found[1]))


def _ask(what, **query):
    """What this site's reader of PyPI knows: the same source pip has here."""
    from urllib.parse import urlencode
    return loads(_download(f'/api/mirror/pypi/{what}?{urlencode(query)}'))


def _release(dist, version):
    key = dist, version
    if key not in _releases:
        _releases[key] = _ask('release', name=dist, version=version)
    return _releases[key]


def _newest(dist, specifiers):
    """The newest release that satisfies what the library asked for."""
    from packaging.specifiers import SpecifierSet
    from packaging.version import InvalidVersion, Version
    allowed, found = SpecifierSet(specifiers), []
    for text in (_ask('project', name=dist) or {'versions': []})['versions']:
        try:
            if Version(text) in allowed:
                found.append(Version(text))
        except InvalidVersion:
            continue
    return str(max(found)) if found else None


def _download(url):
    """Mobile connections drop now and then. One lost file must not look like a library that is not installed."""
    import _mirror_js
    for wait in (0.5, 2, None):
        try:
            return _mirror_js.downloadBlocking(url).to_bytes()
        except Exception as error:
            # An answer such as 404 will be the same the next time.
            if wait is None or re.search(r': 4\d\d$', str(error).strip()):
                raise
            time.sleep(wait)


def _unpack_source(data, where):
    """A project that only publishes its source. Without compiled parts that is all there is to install."""
    import tarfile
    with tarfile.open(fileobj=io.BytesIO(data)) as archive:
        files = [m for m in archive.getmembers() if m.isfile()]
        if any(m.name.endswith(('.c', '.cc', '.cpp', '.pyx', '.rs', '.f90')) for m in files):
            return False
        inner = [(m, m.name.partition('/')[2]) for m in files]
        if any(name.startswith('src/') and name.endswith('.py') for _, name in inner):
            inner = [(m, name[4:]) for m, name in inner if name.startswith('src/')]
        packages = {name.partition('/')[0] for _, name in inner if name.count('/') == 1 and name.endswith('/__init__.py')}
        for member, name in inner:
            top, slash, _ = name.partition('/')
            if top in packages if slash else top.endswith('.py') and top not in ('setup.py', 'conftest.py'):
                path = os.path.join(where, *(part for part in name.split('/') if part not in ('..', '')))
                os.makedirs(os.path.dirname(path), exist_ok=True)
                with open(path, 'wb') as file:
                    file.write(archive.extractfile(member).read())
    return True


def _wheel(dist):
    """Installs a pure-Python wheel from PyPI. Compiled ones cannot run in a browser."""
    import _mirror_js
    if dist in _fetched or dist in _refused:
        return False
    version = _pip.get(dist, '').partition('+')[0]
    # Libraries try things they can do without. Only what a program itself imports is worth a message.
    quiet = '_stack' in sys.modules and _asked_by_library()
    _mirror_js.progress(f'Loading {dist}')
    try:
        version = version or _newest(dist, _required.get(dist, ''))
        file = _release(dist, version) if version else None
        name = file['filename'] if file else ''
        if dist in _NO_USE:
            name = ''
        if name.endswith('-none-any.whl'):
            _unpack(_download(file['url']), SITE)
        elif name.endswith('.tar.gz') and _unpack_source(_download(file['url']), SITE):
            pass
        elif not (dist in _STACK and _stacked(dist, version)):
            _refused[dist] = True
            if not quiet:
                print(f'[mirrorworld] {dist} {version or ""} works on compiled code and cannot be imported in the browser.',
                      file=sys.stderr)
            return False
    except Exception as error:
        reason = error
        if str(error).strip().endswith(': no answer'):
            found = re.search(r'https://([\w.-]+)', str(error))
            reason = (f'this device cannot reach {found[1] if found else "files.pythonhosted.org"}. '
                      'Check the connection, switch off a VPN or an ad blocker, then run the command again.')
        # What is installed on the machine is there: the reason has to be told, whoever asked for it.
        if not quiet or dist in _pip:
            print(f'[mirrorworld] {dist} {version} could not be loaded: {reason}', file=sys.stderr)
        return False
    finally:
        _mirror_js.progress('')
    _fetched.add(dist)
    importlib.invalidate_caches()
    return True


def _stacked(dist, version):
    """The Python part of a wheel whose compiled part public/py/stack replaces."""
    from _stack import wheels
    return wheels.install(dist, version, SITE)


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
    _lock.update(loads(_mirror_js.lock))
    for name, package in _lock.items():
        if name.endswith('-tests'):
            continue
        for module in package['imports']:
            _providers.setdefault(module.partition('.')[0], name)
    _fetched.update(['numpy', 'torch', '_mirror'])
    importlib.util.find_spec = _find_spec
    sys.meta_path.insert(0, Gate())
    sys.meta_path.append(Fetcher())
