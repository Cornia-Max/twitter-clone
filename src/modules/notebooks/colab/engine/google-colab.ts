/**
 * The `google.colab` package of a Colab machine, put in place before the first cell runs. The functions talk to the page
 * through host calls named `colab.…` (see `helpers.ts`).
 */
export const BOOT_FILE = '/usr/local/lib/python3.14/dist-packages/google/colab/_boot.py';

export const BOOT = `
def _colab_boot():
    import base64, builtins, importlib.machinery, os, sys, types
    import _mirror

    def ask(name, payload=None):
        return _mirror.call('colab.' + name, payload or {})

    package = types.ModuleType('google.colab', 'Colab-specific Python modules.')
    package.__path__ = []
    package.__version__ = '1.0.0'
    # transformers looks for this package with find_spec, which refuses a module without one.
    package.__spec__ = importlib.machinery.ModuleSpec('google.colab', None, is_package=True)

    def module(name, doc):
        made = types.ModuleType('google.colab.' + name, doc)
        made.__package__ = 'google.colab'
        made.__spec__ = importlib.machinery.ModuleSpec(made.__name__, None)
        setattr(package, name, made)
        sys.modules['google.colab.' + name] = made
        return made

    def public(where, function=None):
        def wrap(function):
            function.__module__ = where.__name__
            function.__qualname__ = function.__name__
            setattr(where, function.__name__, function)
            return function
        return wrap(function) if function else wrap

    # ---------------------------------------------------------------- drive
    drive = module('drive', 'Colab-specific Google Drive integration.')

    @public(drive)
    def mount(mountpoint, force_remount=False, timeout_ms=120000, readonly=False):
        """Mount your Google Drive at the specified mountpoint path."""
        point = os.path.abspath(mountpoint)
        if not point.startswith('/content/'):
            raise ValueError('Mountpoint must be in a directory under /content.')
        if ' ' in point:
            raise ValueError('Mountpoint must not contain a space.')
        try:
            state = ask('mount', {'path': point, 'force': bool(force_remount)})
        except _mirror.HostError as error:
            raise ValueError(str(error)) from None
        if state == 'already':
            print(f'Drive already mounted at {mountpoint}; to attempt to forcibly remount, call '
                  f'drive.mount("{mountpoint}", force_remount=True).')
        else:
            print(f'Mounted at {mountpoint}')

    @public(drive)
    def flush_and_unmount(timeout_ms=86400000):
        """Unmount Google Drive and flush any outstanding writes to it."""
        if not ask('unmount'):
            print('Drive not mounted, so nothing to flush and unmount.')

    # ---------------------------------------------------------------- files
    files = module('files', 'Colab-specific file helpers.')

    @public(files)
    def upload(target_dir=''):
        """Render a widget to upload local (to the browser) files to the kernel."""
        uploaded = {}
        for item in ask('upload') or []:
            data = base64.b64decode(item['data'])
            path, (stem, extension) = item['name'], os.path.splitext(item['name'])
            number = 0
            while os.path.exists(os.path.join(target_dir, path)):
                number += 1
                path = f'{stem} ({number}){extension}'
            if target_dir:
                os.makedirs(target_dir, exist_ok=True)
            with open(os.path.join(target_dir, path), 'wb') as handle:
                handle.write(data)
            uploaded[path] = data
            print(f'Saving {item["name"]} to {os.path.join(target_dir, path)}')
        return uploaded

    @public(files)
    def upload_file(filename):
        """Upload one file and save it as the given name."""
        items = ask('upload', {'single': True}) or []
        if items:
            with open(filename, 'wb') as handle:
                handle.write(base64.b64decode(items[0]['data']))
        return filename if items else None

    @public(files)
    def download(filename):
        """Downloads the file to the user's local disk via a browser download action."""
        if not os.path.exists(filename):
            raise FileNotFoundError(f'Cannot find file: {filename}')
        with open(filename, 'rb') as handle:
            data = base64.b64encode(handle.read()).decode()
        ask('download', {'name': os.path.basename(filename), 'data': data})

    @public(files)
    def view(filepath):
        """Opens a file in the Colab file viewer."""
        ask('view', {'path': os.path.abspath(filepath)})

    # ------------------------------------------------------------- userdata
    userdata = module('userdata', 'API to access user secrets.')

    class SecretNotFoundError(Exception):
        def __init__(self, name):
            super().__init__(f'Secret {name} does not exist.')

    class NotebookAccessError(Exception):
        def __init__(self, name):
            super().__init__(f'Notebook does not have access to secret {name}')

    class TimeoutException(Exception):
        pass

    for error in (SecretNotFoundError, NotebookAccessError, TimeoutException):
        error.__module__, error.__qualname__ = userdata.__name__, error.__name__
        setattr(userdata, error.__name__, error)

    @public(userdata)
    def get(key):
        """Fetches the specified secret for the current user. It must exist and the notebook must have access."""
        answer = ask('secret', {'name': str(key)})
        if answer['state'] == 'missing':
            raise SecretNotFoundError(key)
        if answer['state'] == 'denied':
            raise NotebookAccessError(key)
        return answer['value']

    # --------------------------------------------------------- output, patches
    output = module('output', 'Colab-specific output helpers.')

    @public(output)
    def clear(wait=False, output_tags=()):
        """Clear the output of the current cell."""
        from IPython.display import clear_output
        clear_output(wait=wait)

    patches = module('patches', 'Patches for libraries that need a window.')

    @public(patches)
    def cv2_imshow(a):
        """A replacement for cv2.imshow() for use in Jupyter notebooks."""
        import numpy as np
        from IPython.display import display
        from PIL import Image
        picture = np.asarray(a).clip(0, 255).astype('uint8')
        if picture.ndim == 3:
            picture = picture[..., [2, 1, 0, 3][:picture.shape[2]]]
        display(Image.fromarray(picture))

    sys.modules['google.colab'] = package
    os.environ.setdefault('COLAB_RELEASE_TAG', 'release-colab')
    os.environ.setdefault('COLAB_GPU', '1' if os.path.exists('/dev/nvidia0') else '')

_colab_boot()
del _colab_boot
`;

/** Names, types and short values of what the notebook has defined, as one line of JSON. */
export const INSPECT_FILE = '/usr/local/lib/python3.14/dist-packages/google/colab/_inspector.py';
export const INSPECT = `
def _colab_variables():
    import json, sys, types
    skip = {'In', 'Out', 'exit', 'quit', 'get_ipython', 'open'}
    found = []
    for name, value in list(globals().items()):
        if name.startswith('_') or name in skip or isinstance(value, types.ModuleType):
            continue
        kind = type(value)
        shape = ''
        try:
            if isinstance(value, type) or callable(value) and not hasattr(value, 'shape') and not hasattr(value, 'parameters'):
                text = str(getattr(value, '__qualname__', name))
                try:
                    import inspect
                    text = ('class ' if isinstance(value, type) else 'def ') + name + ('' if isinstance(value, type) else str(inspect.signature(value)))
                except Exception:
                    pass
            else:
                dims = getattr(value, 'shape', None)
                if isinstance(dims, tuple):
                    shape = str(tuple(int(d) for d in dims))
                elif hasattr(value, '__len__'):
                    shape = f'{len(value)} item' + ('' if len(value) == 1 else 's') if not isinstance(value, str) else f'{len(value)} chars'
                if isinstance(value, (list, tuple, set, frozenset, dict, range)) and len(value) > 40:
                    import itertools
                    text = repr(type(value)(itertools.islice(value.items() if isinstance(value, dict) else value, 12)) if not isinstance(value, range) else value)[:-1] + ', …'
                elif isinstance(value, (str, bytes)) and len(value) > 300:
                    text = repr(value[:300]) + '…'
                elif kind.__module__.startswith('torch.nn'):
                    text = f'{sum(p.numel() for p in value.parameters()):,} parameters'
                else:
                    text = ' '.join(repr(value).split())
        except Exception as error:
            text = f'<{type(error).__name__}>'
        columns = None
        if kind.__name__ == 'DataFrame':
            columns = [[str(c), str(t)] for c, t in list(value.dtypes.items())[:60]]
        found.append({'name': name, 'type': kind.__name__, 'shape': shape, 'value': text[:300], 'columns': columns})
    sys.stdout.write(json.dumps(found))
_colab_variables()
del _colab_variables
`;
