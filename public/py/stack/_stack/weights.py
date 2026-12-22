"""
safetensors for the torch of this browser. A model that is too big to be computed is stored as its real header, followed by a
description of where each tensor comes from instead of the numbers: from a file on the Hub, from a random generator, or from a
training run that nobody computed. The disk counts the size the file would have had.
"""
import json
import os
import struct

import numpy as np

import _mirror
from _stack import net

MARK = b'\n#mirrorworld-described\n'
#: Weights a program holds in memory are written out for real up to this size.
REAL_BYTES = 1.3e9
_NAMES = {'BOOL': 'bool', 'U8': 'uint8', 'I8': 'int8', 'I16': 'int16', 'U16': 'uint16', 'I32': 'int32', 'U32': 'uint32',
          'I64': 'int64', 'U64': 'uint64', 'F16': 'float16', 'BF16': 'bfloat16', 'F32': 'float32', 'F64': 'float64',
          'F8_E4M3': 'float8_e4m3fn', 'F8_E5M2': 'float8_e5m2', 'C64': 'complex64'}
_CODES = {name: code for code, name in _NAMES.items()}


def _torch():
    import torch
    return torch


def decode(data, code, shape):
    """Bytes of a file as the array torch keeps for this dtype."""
    if code == 'BF16':
        array = (np.frombuffer(data, np.uint16).astype(np.uint32) << 16).view(np.float32)
    elif code == 'F16':
        array = np.frombuffer(data, np.float16).astype(np.float32)
    else:
        array = np.frombuffer(bytearray(data), np.dtype({'BOOL': 'bool', 'F8_E4M3': 'uint8', 'F8_E5M2': 'uint8'}.get(
            code) or _NAMES[code]))
    return array.reshape(shape)


# -- tensors that live in a file ------------------------------------------------------------------------------------------


def teach_recipes(torch):
    """A Recipe of kind 'file': `a` is (address or path, first byte, number of bytes, dtype code, size of the file)."""
    from torch._tensor import Recipe
    if getattr(Recipe, '_reads_files', False):
        return
    make, rms = Recipe.make, Recipe.rms

    def make_from_file(self, shape):
        if self.kind != 'file':
            return make(self, shape)
        where, start, size, code, whole = self.a
        if where.startswith('https://'):
            data = net.read(where, start, size, whole)
        else:
            with open(where, 'rb') as file:
                file.seek(start)
                data = file.read(size)
        array = decode(data, code, shape)
        if self.scale != 1:
            array = array * array.dtype.type(self.scale)
        if array.dtype != self.dt.np:
            array = array.astype(self.dt.np)
        return array if self.dt.name == _NAMES[code] or not self.dt.half else torch._dtypes.round_half(array, self.dt)

    Recipe.make = make_from_file
    Recipe.rms = lambda self: 0.02 if self.kind == 'file' else rms(self)
    Recipe._reads_files = True


def file_recipe(torch, where, start, size, code, whole, shape):
    from torch._tensor import Recipe
    return Recipe('file', tuple(shape), getattr(torch, _NAMES[code]), (where, start, size, code, whole))


def is_real(t):
    """Is this a described tensor whose file is small enough to be read?"""
    return t._lz is not None and (t._lz.kind != 'file' or t._lz.a[4] <= REAL_BYTES)


# -- reading --------------------------------------------------------------------------------------------------------------


class SafetensorError(Exception):
    pass


def read_header(path):
    """(header, first byte of the data, description or None)"""
    size = os.path.getsize(path)
    with open(path, 'rb') as file:
        head = file.read(8)
        if len(head) < 8:
            raise SafetensorError('Error while deserializing header: header too small')
        length = struct.unpack('<Q', head)[0]
        if length > 100_000_000:
            raise SafetensorError('Error while deserializing header: header too large')
        text = file.read(length)
        if len(text) < length:
            raise SafetensorError('Error while deserializing header: invalid header length')
        try:
            header = json.loads(text)
        except ValueError:
            raise SafetensorError('Error while deserializing header: invalid JSON in header') from None
        if file.read(len(MARK)) == MARK:
            line = file.readline()
            return header, 8 + length, json.loads(line) | {'at': file.tell()}
    end = max((entry['data_offsets'][1] for name, entry in header.items() if name != '__metadata__'), default=0)
    if size < 8 + length + end:
        raise SafetensorError('Error while deserializing header: incomplete metadata, file not fully covered')
    return header, 8 + length, None


class Slice:
    def __init__(self, load, entry):
        self._load, self._entry = load, entry

    def get_shape(self):
        return list(self._entry['shape'])

    def get_dtype(self):
        return self._entry['dtype']

    def __getitem__(self, index):
        tensor = self._load()
        return tensor if index is Ellipsis or index == slice(None) else tensor[index]


class SafeOpen:
    """safe_open(..., framework='pt')"""

    def __init__(self, filename, framework='pt', device='cpu', **_):
        self._path = os.path.abspath(os.fspath(filename))
        self._device = device
        if not os.path.isfile(self._path):
            raise FileNotFoundError(f'No such file or directory: "{filename}"')
        header, self._start, self._about = read_header(self._path)
        self._metadata = header.pop('__metadata__', None)
        self._header = header

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        pass

    def keys(self):
        return sorted(self._header)

    def offset_keys(self):
        return sorted(self._header, key=lambda name: self._header[name]['data_offsets'][0])

    def metadata(self):
        return self._metadata

    def _entry(self, name):
        if name not in self._header:
            raise SafetensorError(f'File does not contain tensor {name}')
        return self._header[name]

    def get_slice(self, name):
        return Slice(lambda: self.get_tensor(name), self._entry(name))

    def get_tensor(self, name):
        torch = _torch()
        teach_recipes(torch)
        entry = self._entry(name)
        first, last = entry['data_offsets']
        shape, code = tuple(entry['shape']), entry['dtype']
        dt = getattr(torch, _NAMES[code])
        device = torch.device(self._device if self._device not in (None, 'auto') else 'cpu')
        about = self._about
        if about is None:
            with open(self._path, 'rb') as file:
                file.seek(self._start + first)
                array = decode(file.read(last - first), code, shape)
            return torch._tensor.wrap(array, dt).to(device)
        if about.get('source'):
            recipe = file_recipe(torch, about['source'], self._start + first, last - first, code, about['size'], shape)
            tensor = torch._tensor.lazy(recipe, torch.device('cpu'))
            tensor._abs = True
            return tensor.to(device) if device.type != 'cpu' else tensor
        return self._described(torch, about['tensors'][name], about['at'], dt, shape, code).to(device)

    def _described(self, torch, about, at, dt, shape, code):
        from torch._tensor import Recipe, abstract, lazy
        kind = about['kind']
        if kind == 'data':
            with open(self._path, 'rb') as file:
                file.seek(at + about['start'])
                return torch._tensor.wrap(decode(file.read(about['size']), code, shape), dt)
        cpu = torch.device('cpu')
        if kind == 'unknown':
            return abstract(shape, dt, cpu)
        if kind == 'file':
            recipe = file_recipe(torch, *about['a'], shape).copy(dt)
        elif kind == 'const':
            recipe = Recipe('const', shape, dt, about['a'])
        else:
            recipe = Recipe(kind, shape, dt, about['a'], about['b'], torch.Generator().manual_seed(about['seed']))
        tensor = lazy(recipe, cpu)
        tensor._abs = True
        return tensor


def load_file(filename, device='cpu', **_):
    with SafeOpen(filename, device=device) as file:
        return {name: file.get_tensor(name) for name in file.offset_keys()}


def load(data):
    """Tensors from the bytes of a file."""
    torch = _torch()
    length = struct.unpack('<Q', data[:8])[0]
    header = json.loads(data[8:8 + length])
    out = {}
    for name, entry in header.items():
        if name != '__metadata__':
            first, last = entry['data_offsets']
            out[name] = torch._tensor.wrap(decode(data[8 + length + first:8 + length + last], entry['dtype'], entry['shape']),
                                           getattr(torch, _NAMES[entry['dtype']]))
    return out


# -- writing --------------------------------------------------------------------------------------------------------------


def _header(tensors, metadata):
    """The order Rust's safetensors writes: bigger alignment first, then by name."""
    order = sorted(tensors, key=lambda name: (-tensors[name].dtype.itemsize, name))
    header, at = {}, 0
    if metadata is not None:
        header['__metadata__'] = {str(k): str(v) for k, v in metadata.items()}
    for name in order:
        t = tensors[name]
        size = t.numel() * t.dtype.itemsize
        header[name] = {'dtype': _CODES[t.dtype.name], 'shape': list(t._s), 'data_offsets': [at, at + size]}
        at += size
    text = json.dumps(header, separators=(',', ':'), ensure_ascii=False).encode()
    text += b' ' * (-len(text) % 8)
    return order, struct.pack('<Q', len(text)) + text, at


def _raw(t):
    from torch._serialize import _disk
    array = np.ascontiguousarray(t.detach().cpu()._a)
    return _disk(array, t.dtype).tobytes()


def _describe(name, t):
    """How a tensor without numbers came to be."""
    recipe = t._lz
    if recipe is None:
        return {'kind': 'unknown'}
    if recipe.kind == 'file' and recipe.scale == 1:
        return {'kind': 'file', 'a': list(recipe.a)}
    if recipe.kind == 'const':
        return {'kind': 'const', 'a': float(recipe.a * recipe.scale)}
    if recipe.kind in ('normal', 'uniform'):
        return {'kind': recipe.kind, 'a': float(recipe.a), 'b': float(recipe.b), 'seed': sum(map(ord, name))}
    return {'kind': 'unknown'}


def _check(tensors):
    torch = _torch()
    if not isinstance(tensors, dict):
        raise ValueError(f'Expected a dict of [str, torch.Tensor] but received {type(tensors)}')
    shared = {}
    for name, t in tensors.items():
        if not isinstance(t, torch.Tensor):
            raise ValueError(f'Key `{name}` is invalid, expected torch.Tensor but received {type(t)}')
        if t.numel() and t.device.type != 'meta':
            shared.setdefault(storage_id(t), set()).add(name)
    failing = [names for names in shared.values() if len(names) > 1]
    if failing:
        raise RuntimeError(f'''
            Some tensors share memory, this will lead to duplicate memory on disk and potential differences when loading them again: {failing}.
            A potential way to correctly save your model is to use `save_model`.
            More information at https://huggingface.co/docs/safetensors/torch_shared_tensors
            ''')  # noqa: E501


def storage_id(t):
    """Tensors with the same number are the same memory."""
    if t._abs or '_a' not in t.__dict__:
        return id(t._st) if t._st is not None else id(t._lz) if t._lz is not None else id(t)
    root = t._a
    while isinstance(root.base, np.ndarray):
        root = root.base
    return root.ctypes.data


def save(tensors, metadata=None):
    _check(tensors)
    order, head, _ = _header(tensors, metadata)
    return b''.join([head, *(_raw(tensors[name]) for name in order)])


def save_file(tensors, filename, metadata=None, **_):
    _check(tensors)
    torch = _torch()
    path = os.path.abspath(os.fspath(filename))
    order, head, total = _header(tensors, metadata)
    for device in {t.device for t in tensors.values() if t.device.type == 'cuda'}:
        torch.cuda.synchronize(device)
    if not any(t._abs for t in tensors.values()) and total <= REAL_BYTES:
        with open(path, 'wb') as file:
            file.write(head)
            for name in order:
                file.write(_raw(tensors[name]))
        return
    about, parts, at = {}, [], 0
    for name in order:
        t = tensors[name]
        if t._abs or t.numel() * t.dtype.itemsize > 64e6:
            about[name] = _describe(name, t)
        else:
            data = _raw(t)
            about[name] = {'kind': 'data', 'start': at, 'size': len(data)}
            parts.append(data)
            at += len(data)
    with open(path, 'wb') as file:
        file.write(head + MARK + json.dumps({'tensors': about}).encode() + b'\n' + b''.join(parts))
    nominal(path, len(head) + total)
    # A network volume writes about a gigabyte per second.
    torch._sim.time.sleep(min(total / 1.2e9, 90))


def nominal(path, size):
    """The disk counts `size` bytes for this file."""
    SIZES[os.path.realpath(path)] = size
    _mirror.call('fs.nominal', {'path': path, 'size': size})


#: Nominal sizes this process knows, by real path.
SIZES = {}


def nominal_size(path):
    """How big a file is meant to be."""
    path = os.path.realpath(path)
    if path in SIZES:
        return SIZES[path]
    size = os.path.getsize(path)
    if path.endswith('.safetensors') and size > 8:
        try:
            header, start, about = read_header(path)
        except SafetensorError:
            return size
        if about is not None:
            return start + max((e['data_offsets'][1] for name, e in header.items() if name != '__metadata__'), default=0)
    return size


def _model_tensors(model):
    kept, removed, seen = {}, {}, {}
    for name, t in model.state_dict().items():
        mark = storage_id(t), t._s
        if mark in seen:
            removed[name] = seen[mark]
        else:
            seen[mark] = name
            kept[name] = t
    return kept, removed


def save_model(model, filename, metadata=None, force_contiguous=True):
    kept, removed = _model_tensors(model)
    metadata = {**(metadata or {}), **{name: original for name, original in removed.items()}}
    save_file(kept, filename, metadata or None)


def load_model(model, filename, strict=True, device='cpu'):
    state = load_file(filename, device)
    _, removed = _model_tensors(model)
    missing, unexpected = model.load_state_dict(state, strict=False)
    missing = [name for name in missing if name not in removed]
    if strict and (missing or unexpected):
        lines = [f'Error(s) in loading state_dict for {type(model).__name__}:']
        if missing:
            lines.append('    Missing key(s) in state_dict: ' + ', '.join(f'"{k}"' for k in sorted(missing)))
        if unexpected:
            lines.append('    Unexpected key(s) in state_dict: ' + ', '.join(f'"{k}"' for k in sorted(unexpected)))
        raise RuntimeError('\n'.join(lines))
    return set(missing), list(unexpected)


# -- in place of the compiled package -------------------------------------------------------------------------------------


def adjust(module):
    if module.__name__ == 'safetensors':
        native = module.safe_open

        def safe_open(filename, framework='pt', device='cpu', **options):
            if framework in ('pt', 'torch', 'pytorch'):
                return SafeOpen(filename, framework, device)
            return native(filename, framework, device, **options)
        module.safe_open = safe_open
        return
    module.safe_open = SafeOpen
    for function in (save_file, load_file, save, load, save_model, load_model):
        setattr(module, function.__name__, function)
    module._TYPES = {code: getattr(_torch(), name) for code, name in _NAMES.items() if hasattr(_torch(), name)}
