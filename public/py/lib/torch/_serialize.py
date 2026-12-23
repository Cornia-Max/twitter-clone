"""
torch.save and torch.load in PyTorch's own zip format: files move between here and a real PyTorch in both directions.
Abstract tensors are stored as a description next to the usual entries; the file then stays small while the filesystem is
told the size it would have had.
"""
import io
import os
import pickle
import zipfile
from collections import OrderedDict

import numpy as np

from . import _sim
from ._dtypes import ALL, CPU, as_device, bfloat16, device as device_type, float16
from ._tensor import HUGE, Recipe, Tensor, abstract, count, wrap

DESCRIPTION = '.data/described.pkl'
UNKNOWN = object()


class _StorageType(type):
    pass


def storage_types():
    """torch.FloatStorage and friends, as named in checkpoints."""
    out = {}
    for dt in ALL.values():
        name = f'{dt.legacy}Storage'
        out[name] = _StorageType(name, (), {'dt': dt, '__module__': 'torch'})
    return out


STORAGES = storage_types()


# -- in memory: pickle, copy, multiprocessing ----------------------------------------------------------------------------------------
def reduce_tensor(t):
    from . import _utils
    if t._fn is not None:
        t = t.detach()
    if t._abs:
        return _utils._rebuild_from_state, (t._s, t.dtype, str(t.device), t._lz and _portable(t._lz), t._rg, False)
    return _utils._rebuild_device_tensor_from_numpy, (np.array(t._a), t.dtype, str(t.device), t._rg)


def reduce_parameter(p):
    from . import _utils
    if p._abs:
        return _utils._rebuild_from_state, (p._s, p.dtype, str(p.device), p._lz and _portable(p._lz), p._rg, True)
    return _utils._rebuild_parameter, (p.detach(), p._rg, OrderedDict())


def _portable(recipe):
    new = recipe.copy()
    new.gen = None
    new.array = recipe.array
    return new


def _recipe_state(recipe):
    if recipe is None:
        return None
    p = _portable(recipe)
    return {name: getattr(p, name) for name in ('kind', 'a', 'b', 'shape', 'rng', 'scale', 'array')} | {'dt': p.dt.name}


def _recipe_from(saved):
    if saved is None:
        return None
    new = object.__new__(Recipe)
    for name in Recipe.__slots__:
        setattr(new, name, saved.get(name))
    new.dt = ALL[saved['dt']]
    return new


# -- writing -----------------------------------------------------------------------------------------------------------------------------
class _Ref:
    """Stands for a storage while pickling."""
    __slots__ = ('dt', 'key', 'where', 'size')

    def __init__(self, dt, key, where, size):
        self.dt, self.key, self.where, self.size = dt, key, where, size


def _disk(array, dt):
    if dt is float16:
        return array.astype(np.float16)
    if dt.half:
        return (array.astype(np.float32).view(np.uint32) >> 16).astype(np.uint16) if dt is bfloat16 else array
    return array


class _Pickler(pickle.Pickler):
    def __init__(self, out, protocol):
        super().__init__(out, protocol)
        self.storages, self.described, self.roots = [], {}, {}

    def persistent_id(self, obj):
        if type(obj) is _Ref:
            return 'storage', STORAGES[obj.dt.legacy + 'Storage'], obj.key, obj.where, obj.size
        return None

    def reducer_override(self, obj):
        if isinstance(obj, Tensor):
            from . import _utils
            from .nn.parameter import Parameter
            if isinstance(obj, Parameter):
                return _utils._rebuild_parameter, (obj.detach(), obj._rg, OrderedDict())
            if obj._fn is not None:
                obj = obj.detach()
            return _utils._rebuild_tensor_v2, (*self.locate(obj), obj._rg, OrderedDict())
        return NotImplemented

    def locate(self, t):
        """(storage, offset, size, stride) of a tensor's memory."""
        if t._abs and (t._lz is None or t._lz.array is None):
            # Values that were never computed are saved as that: whoever loads the file is told the same.
            mark = id(t._lz or t)
            ref = self.roots.get(mark)
            if ref is None:
                ref = self.roots[mark] = _Ref(t.dtype, str(len(self.storages)), str(t.device), t.numel())
                self.storages.append((ref, None, t))
                self.described[ref.key] = t
            return ref, 0, t._s, t.stride()
        a = t._lz.array.reshape(t._s) if t._abs else t._a
        root = a
        while isinstance(root.base, np.ndarray):
            root = root.base
        whole = root.dtype == a.dtype and (root.flags.c_contiguous or root.flags.f_contiguous) and all(
            s >= 0 for s in a.strides)
        if not whole:
            root = a = np.ascontiguousarray(a)
        mark = root.ctypes.data, root.nbytes, t.dtype.name
        ref = self.roots.get(mark)
        if ref is None:
            ref = self.roots[mark] = _Ref(t.dtype, str(len(self.storages)), str(t.device), root.size)
            self.storages.append((ref, root, t))
        offset = (a.ctypes.data - root.ctypes.data) // a.itemsize if a.size else 0
        return ref, offset, t._s, tuple(s // a.itemsize for s in a.strides)


def save(obj, f, *args, **options):
    try:
        _save(obj, f, *args, **options)
    except OSError as error:
        if 'No space left' not in str(error):
            raise
        raise RuntimeError('[enforce fail at inline_container.cc:778] . PytorchStreamWriter failed writing file data/0: file '
                           'write failed') from None


def _save(obj, f, pickle_module=pickle, pickle_protocol=2, _use_new_zipfile_serialization=True, **_):
    path = os.fspath(f) if isinstance(f, (str, os.PathLike)) else None
    if path is not None:
        folder = os.path.dirname(path)
        if folder and not os.path.isdir(folder):
            raise RuntimeError(f'Parent directory {folder} does not exist.')
    body = io.BytesIO()
    pickler = _Pickler(body, pickle_protocol)
    pickler.dump(obj)
    stem = os.path.splitext(os.path.basename(path))[0] if path else 'archive'
    for gpu in {t.device for _, _, t in pickler.storages if t.device.type == 'cuda'}:
        _sim.on(gpu).sync()

    nominal = 0
    with zipfile.ZipFile(path if path is not None else f, 'w', zipfile.ZIP_STORED) as z:
        def put(name, data):
            info = zipfile.ZipInfo(f'{stem}/{name}')
            _align(info, z)
            z.writestr(info, data)
        put('data.pkl', body.getvalue())
        put('.format_version', b'1')
        put('.storage_alignment', b'64')
        put('byteorder', b'little')
        for ref, root, t in pickler.storages:
            if root is None:
                nominal += t.nbytes
            else:
                flat = root.ravel('K') if root.flags.f_contiguous and not root.flags.c_contiguous else root.ravel()
                put(f'data/{ref.key}', _disk(flat, ref.dt).tobytes())
        if pickler.described:
            tensors = {}
            for key, t in pickler.described.items():
                tensors[key] = {'recipe': _recipe_state(t._lz)}
            put(DESCRIPTION, pickle.dumps({'tensors': tensors, 'bytes': nominal}))
        put('version', b'3\n')
        put('.data/serialization_id', b'%020d%020d' % (body.tell(), nominal))
    if path is None:
        return
    if nominal:
        if _sim._mirror is not None:
            size = nominal + os.path.getsize(path)
            _sim._mirror.call('fs.nominal', {'path': os.path.abspath(path), 'size': size})
        # A network volume writes about a gigabyte per second.
        _sim.time.sleep(min(nominal / 1.2e9, 90))


def _align(info, z):
    """Tensor data starts at multiples of 64 bytes, so that files can be memory mapped."""
    at = z.fp.tell() + 30 + len(info.filename.encode())
    gap = -(at + 4) % 64
    info.extra = b'FB' + gap.to_bytes(2, 'little') + b'Z' * gap


# -- reading ---------------------------------------------------------------------------------------------------------------------------
class _Loaded:
    """A storage being read."""

    def __init__(self, dt, where, size, data, described):
        self.dt, self.where, self.size = dt, where, size
        self.described = described
        self.array = None
        if data is not None:
            if dt is float16:
                self.array = np.frombuffer(data, np.float16).astype(np.float32)
            elif dt is bfloat16:
                self.array = (np.frombuffer(data, np.uint16).astype(np.uint32) << 16).view(np.float32)
            else:
                self.array = np.frombuffer(bytearray(data), dt.np)

    def cuda(self, index=0):
        self.where = as_device(f'cuda:{index}')
        return self

    def cpu(self):
        self.where = CPU
        return self

    device = property(lambda self: self.where)

    def tensor(self, offset, size, stride):
        if self.described is not None:
            t = abstract(size, self.dt, self.where)
            if self.described is UNKNOWN:
                return t
            t._lz = self.described
            t._abs = count(size) >= HUGE or tuple(size) != tuple(t._lz.shape)
            return t
        n = count(size)
        steps, step = [], 1
        for d in reversed(size):
            steps.append(step)
            step *= max(d, 1)
        a = self.array
        if tuple(reversed(steps)) == stride or n <= 1:
            a = a[offset:offset + n].reshape(size)
        else:
            a = np.lib.stride_tricks.as_strided(a[offset:], size, [s * a.itemsize for s in stride])
        return wrap(a, self.dt, self.where)


SAFE = {'collections.OrderedDict', 'collections.Counter', 'collections.defaultdict', 'builtins.set', 'builtins.complex',
        'builtins.bytearray', 'builtins.getattr', '_codecs.encode', 'torch._utils._rebuild_tensor',
        'torch._utils._rebuild_tensor_v2', 'torch._utils._rebuild_tensor_v3', 'torch._utils._rebuild_parameter',
        'torch._utils._rebuild_parameter_with_state', 'torch._utils._rebuild_device_tensor_from_numpy', 'torch.Size',
        'torch.device', 'torch.Tensor', 'torch.nn.parameter.Parameter', 'torch.dtype', 'torch._dtypes.dtype',
        'torch._dtypes._dtype_named'}
_allowed = set()


def add_safe_globals(items):
    _allowed.update(items)


def get_safe_globals():
    return list(_allowed)


def clear_safe_globals():
    _allowed.clear()


class safe_globals:
    def __init__(self, items):
        self.items = items

    def __enter__(self):
        self.before = set(_allowed)
        _allowed.update(self.items)

    def __exit__(self, *exc):
        _allowed.clear()
        _allowed.update(self.before)


REFUSED = '''Weights only load failed. This file can still be loaded, to do so you have two options, \x1b[1mdo those steps only if you trust the source of the checkpoint\x1b[0m. 
\t(1) In PyTorch 2.6, we changed the default value of the `weights_only` argument in `torch.load` from `False` to `True`. Re-running `torch.load` with `weights_only` set to `False` will likely succeed, but it can result in arbitrary code execution. Do it only if you got the file from a trusted source.
\t(2) Alternatively, to load with `weights_only=True` please check the recommended steps in the following error message.
\tWeightsUnpickler error: Unsupported global: GLOBAL {name} was not an allowed global by default. Please use `torch.serialization.add_safe_globals([{short}])` or the `torch.serialization.safe_globals([{short}])` context manager to allowlist this global if you trust this class/function.

Check the documentation of torch.load to learn more about types accepted by default with weights_only https://pytorch.org/docs/stable/generated/torch.load.html.'''  # noqa: E501,W291


class _Unpickler(pickle.Unpickler):
    def __init__(self, body, find, only_weights):
        super().__init__(body)
        self.find, self.only_weights = find, only_weights

    def persistent_load(self, saved):
        if saved[0] == 'module':
            return saved[1]
        _, storage, key, where, size, *view = saved
        if view and view[0] is not None:
            key, size = (key, view[0][1]), view[0][2]
        return self.find(storage.dt if isinstance(storage, _StorageType) else storage, key, where, size)

    def find_class(self, module, name):
        full = f'{module}.{name}'
        if module in ('torch', 'torch.storage') and name in STORAGES:
            return STORAGES[name]
        if self.only_weights and full not in SAFE and not (module == 'torch' and name in ALL):
            for item in _allowed:
                target, title = item if isinstance(item, tuple) else (item, f'{item.__module__}.{item.__qualname__}')
                if title == full:
                    return target
            raise pickle.UnpicklingError(REFUSED.format(name=full, short=name))
        return super().find_class(module, name)


def _mapper(map_location):
    if map_location is None:
        def move(loaded):
            return _check(as_device(loaded.where))
    elif isinstance(map_location, dict):
        def move(loaded):
            return _check(as_device(map_location.get(loaded.where, loaded.where)))
    elif isinstance(map_location, (str, device_type)):
        target = as_device(map_location)

        def move(loaded):
            return _check(target)
    else:
        def move(loaded):
            tag, loaded.where = loaded.where, CPU
            result = map_location(loaded, tag)
            return loaded.where if result is None else getattr(result, 'where', CPU)
    return move


def _check(dev):
    if dev.type == 'cuda' and not _sim.visible_gpus():
        raise RuntimeError('Attempting to deserialize object on a CUDA device but torch.cuda.is_available() is False. If you '
                           "are running on a CPU-only machine, please use torch.load with map_location=torch.device('cpu') "
                           'to map your storages to the CPU.')
    return dev


def load(f, map_location=None, pickle_module=pickle, *, weights_only=None, mmap=None, **_):
    only = weights_only if weights_only is not None else pickle_module is pickle
    named = isinstance(f, (str, os.PathLike))
    source = open(f, 'rb') if named else f
    try:
        head = source.read(4)
        source.seek(-len(head), 1)
        if head[:2] != b'PK':
            if not head:
                raise EOFError('Ran out of input')
            if head[:2] == b'\x80\x02':
                old = _read_old(source, _mapper(map_location), only)
                if old is not None:
                    return old[0]
            raise pickle.UnpicklingError(
                "Weights only load failed. In PyTorch 2.6, we changed the default value of the `weights_only` argument in "
                f"`torch.load` from `False` to `True`.\nPlease file an issue with the following so that we can make "
                f"`weights_only=True` compatible with your use case: WeightsUnpickler error: Unsupported operand "
                f'{head[0]}' if only else f"invalid load key, '{chr(head[0])}'.")
        try:
            z = zipfile.ZipFile(source)
        except zipfile.BadZipFile:
            raise RuntimeError('PytorchStreamReader failed reading zip archive: failed finding central directory') from None
        with z:
            return _read(z, _mapper(map_location), only)
    finally:
        if named:
            source.close()


def _read_old(f, move, only):
    """Files from before PyTorch 1.6: the object first, the numbers of all its storages after it. None: something else."""
    start = f.tell()
    if _Unpickler(f, None, only).load() != 0x1950a86a20f9469cfc6c:
        f.seek(start)
        return None
    if _Unpickler(f, None, only).load() != 1001:
        raise RuntimeError('Invalid protocol version')
    _Unpickler(f, None, only).load()
    begin, kinds, data, done = f.tell(), {}, {}, {}

    def describe(dt, key, where, size):
        root = key[0] if isinstance(key, tuple) else key
        kinds[root] = dt
        return _Loaded(dt, CPU, size, None, UNKNOWN)

    def find(dt, key, where, size):
        if key not in done:
            root, offset = key if isinstance(key, tuple) else (key, 0)
            width = dt.itemsize
            part = data[root] if root is key else memoryview(data[root])[offset * width:(offset + size) * width]
            done[key] = _Loaded(dt, where, size, part, None)
            done[key].where = move(done[key])
        return done[key]

    _Unpickler(f, describe, only).load()
    for key in _Unpickler(f, None, only).load():
        size = int.from_bytes(f.read(8), 'little')
        data[key] = f.read(size * kinds[key].itemsize)
    f.seek(begin)
    return (_Unpickler(f, find, only).load(),)


def _read(z, move, only):
    names = z.namelist()
    stem = next(n for n in names if n.endswith('/data.pkl'))[:-len('data.pkl')]
    described = {}
    if stem + DESCRIPTION in names:
        extra = pickle.loads(z.read(stem + DESCRIPTION))
        described = extra['tensors']
        _sim.time.sleep(min(extra['bytes'] / 2.5e9, 60))
    done = {}

    def find(dt, key, where, size):
        loaded = done.get(key)
        if loaded is None:
            about = described.get(key)
            if about is not None:
                about = _recipe_from(about['recipe']) or UNKNOWN
            loaded = done[key] = _Loaded(dt, where, size, None if about is not None else z.read(f'{stem}data/{key}'), about)
            loaded.where = move(loaded)
        return loaded

    return _Unpickler(io.BytesIO(z.read(stem + 'data.pkl')), find, only).load()
