"""dtypes, devices and type promotion."""
import numpy as np

__all__ = ['dtype', 'device', 'layout', 'memory_format', 'Size', 'finfo', 'iinfo']


class dtype:
    __slots__ = ('name', 'np', 'itemsize', 'kind', 'rank', 'legacy', 'half', '__weakref__')
    __module__ = 'torch'

    def __init__(self, name, np_type, itemsize, kind, rank, legacy, half=False):
        self.name, self.np, self.itemsize, self.kind, self.rank = name, np.dtype(np_type), itemsize, kind, rank
        self.legacy, self.half = legacy, half

    def __repr__(self):
        return 'torch.' + self.name

    def __reduce__(self):
        return self.name

    def __copy__(self):
        return self

    def __deepcopy__(self, memo):
        return self

    is_floating_point = property(lambda self: self.kind == 2)
    is_complex = property(lambda self: self.kind == 3)
    is_signed = property(lambda self: self.name[0] != 'u' and self.kind != 0)

    def to_real(self):
        return {'complex64': float32, 'complex128': float64}.get(self.name, self)

    def to_complex(self):
        return complex128 if self is float64 else complex64


# kind: 0 bool, 1 integer, 2 float, 3 complex. Half precision is computed in float32 and rounded on conversion, because
# WebAssembly has no half-precision arithmetic.
bool_ = dtype('bool', np.bool_, 1, 0, 0, 'Bool')
uint8 = dtype('uint8', np.uint8, 1, 1, 1, 'Byte')
int8 = dtype('int8', np.int8, 1, 1, 1, 'Char')
int16 = dtype('int16', np.int16, 2, 1, 2, 'Short')
int32 = dtype('int32', np.int32, 4, 1, 3, 'Int')
int64 = dtype('int64', np.int64, 8, 1, 4, 'Long')
uint16 = dtype('uint16', np.uint16, 2, 1, 2, 'UInt16')
uint32 = dtype('uint32', np.uint32, 4, 1, 3, 'UInt32')
uint64 = dtype('uint64', np.uint64, 8, 1, 4, 'UInt64')
float16 = dtype('float16', np.float32, 2, 2, 1, 'Half', True)
bfloat16 = dtype('bfloat16', np.float32, 2, 2, 1, 'BFloat16', True)
float8_e4m3fn = dtype('float8_e4m3fn', np.float32, 1, 2, 0, 'Float8_e4m3fn', True)
float32 = dtype('float32', np.float32, 4, 2, 2, 'Float')
float64 = dtype('float64', np.float64, 8, 2, 3, 'Double')
complex64 = dtype('complex64', np.complex64, 8, 3, 2, 'ComplexFloat')
complex128 = dtype('complex128', np.complex128, 16, 3, 3, 'ComplexDouble')

ALL = {d.name: d for d in (bool_, uint8, int8, int16, int32, int64, uint16, uint32, uint64, float16, bfloat16,
                           float8_e4m3fn, float32, float64, complex64, complex128)}
ALIASES = {'half': float16, 'float': float32, 'double': float64, 'cfloat': complex64, 'cdouble': complex128,
           'short': int16, 'int': int32, 'long': int64}

_FROM_NP = {np.dtype(d.np): d for d in (bool_, uint8, int8, int16, int32, int64, uint16, uint32, uint64, float32, float64,
                                        complex64, complex128)}
_FROM_PY = {float: float32, int: int64, bool: bool_, complex: complex64}

_default = [float32]


def get_default_dtype():
    return _default[0]


def set_default_dtype(d):
    if not isinstance(d, dtype) or d.kind != 2:
        raise TypeError('only floating-point types are supported as the default type')
    _default[0] = d


def from_np(np_dtype):
    np_dtype = np.dtype(np_dtype)
    found = _FROM_NP.get(np_dtype) or _FROM_NP.get(np_dtype.newbyteorder('='))
    if found is None:
        if np_dtype == np.float16:
            return float16
        name = np_dtype.name if np_dtype.kind not in 'OSU' else {'O': 'numpy.object_', 'S': 'numpy.bytes_',
                                                                 'U': 'numpy.str_'}[np_dtype.kind]
        raise TypeError(f"can't convert np.ndarray of type {name}. The only supported types are: float64, float32, "
                        'float16, complex64, complex128, int64, int32, int16, int8, uint64, uint32, uint16, uint8, and bool.')
    return found


def as_dtype(d):
    if d is None or isinstance(d, dtype):
        return d
    if d in _FROM_PY:
        return _default[0] if d is float else _FROM_PY[d]
    if isinstance(d, str):
        raise TypeError(f"dtype must be torch.dtype (got str)")
    return from_np(d)


def round_half(array, d):
    """Rounds float32 storage to what the half type could hold."""
    if d is bfloat16:
        bits = array.astype(np.float32, copy=False).view(np.uint32)
        rounded = (bits + 0x7FFF + ((bits >> 16) & 1)) & 0xFFFF0000
        return np.where(np.isnan(array), np.float32(np.nan), rounded.view(np.float32))
    if d is float16:
        with np.errstate(over='ignore'):
            return array.astype(np.float16).astype(np.float32)
    return array


def cast(array, source, target):
    """Array of `source` as an array of `target`, sharing memory when nothing changes."""
    if source is target:
        return array
    if target.half and source not in (target,):
        return round_half(array.astype(np.float32, copy=False), target)
    if target.kind == 1 and source.kind >= 2:
        with np.errstate(invalid='ignore'):
            if source.kind == 3:
                array = array.real
            if target.itemsize < 8 and target.name != 'uint32':
                return np.nan_to_num(array, nan=0.0, posinf=0, neginf=0).astype(np.int64).astype(target.np)
            return array.astype(target.np)
    if source.kind == 3 and target.kind == 2:
        array = array.real
    return array.astype(target.np, copy=False)


def promote_types(a, b):
    if a is b:
        return a
    if a.kind != b.kind:
        hi, lo = (a, b) if a.kind > b.kind else (b, a)
        if hi.kind == 3 and lo is float64:
            return complex128
        return hi
    if a.kind == 1:
        if a.is_signed != b.is_signed:
            signed, unsigned = (a, b) if a.is_signed else (b, a)
            if signed.itemsize > unsigned.itemsize:
                return signed
            return {1: int16, 2: int32, 4: int64}.get(unsigned.itemsize, float32)
        return a if a.itemsize >= b.itemsize else b
    if a.half and b.half:
        return float32
    return a if a.itemsize >= b.itemsize else b


class device:
    __slots__ = ('type', 'index', '_cpu')
    __module__ = 'torch'
    _known = ('cpu', 'cuda', 'ipu', 'xpu', 'mkldnn', 'opengl', 'opencl', 'ideep', 'hip', 've', 'fpga', 'maia', 'lazy',
              'vulkan', 'mps', 'meta', 'hpu', 'mtia', 'privateuseone', 'xla')

    def __new__(cls, spec='cpu', index=None):
        if isinstance(spec, device):
            return spec
        self = object.__new__(cls)
        if isinstance(spec, int):
            spec, index = 'cuda', spec
        elif not isinstance(spec, str):
            raise TypeError(f"device(): argument 'type' (position 1) must be str, not {type(spec).__name__}")
        if ':' in spec:
            spec, _, number = spec.partition(':')
            if not number.isdigit():
                raise RuntimeError(f"Invalid device string: '{spec}:{number}'")
            index = int(number)
        if spec not in cls._known:
            raise RuntimeError(f"Expected one of {', '.join(cls._known[:-1])} device type at start of device string: {spec}")
        self.type, self.index, self._cpu = spec, index, spec == 'cpu'
        return self

    def __repr__(self):
        return f"device(type='{self.type}'" + (f', index={self.index})' if self.index is not None else ')')

    def __str__(self):
        return self.type if self.index is None else f'{self.type}:{self.index}'

    def __eq__(self, other):
        if self is other:
            return True
        return isinstance(other, device) and self.type == other.type and self.index == other.index

    def __hash__(self):
        return hash((self.type, self.index))

    def __reduce__(self):
        return device, (self.type, self.index)

    def __enter__(self):
        _device_stack.append(self)
        return self

    def __exit__(self, *exc):
        _device_stack.pop()


CPU = device('cpu')
_device_stack = []
_default_device = [None]


def get_default_device():
    return _device_stack[-1] if _device_stack else (_default_device[0] or CPU)


def set_default_device(d):
    _default_device[0] = None if d is None else as_device(d)


_devices = {'cpu': CPU}


def as_device(d):
    """Canonical device object: 'cuda' becomes the current GPU."""
    if d is None:
        return _device_stack[-1] if _device_stack else (_default_device[0] or CPU)
    if d is CPU:
        return d
    key = str(d) if not isinstance(d, int) else f'cuda:{d}'
    found = _devices.get(key)
    if found is None:
        found = device(d) if not isinstance(d, device) else d
        if found.type == 'cuda':
            from . import _sim
            found = device('cuda', _sim.check_device(found.index))
        elif found.type == 'mps':
            raise RuntimeError('The MPS backend is supported on MacOS 14.0+. Current OS version can be queried using `sw_vers`')
        elif found.type not in ('cpu', 'meta'):
            raise RuntimeError(f'Device type {found.type.upper()} is not supported for torch.Tensor on this build')
        elif found.type == 'cpu':
            found = CPU
        if key != 'cuda':
            _devices[key] = found
    return found


class layout:
    __module__ = 'torch'

    def __init__(self, name):
        self.name = name

    def __repr__(self):
        return 'torch.' + self.name


strided = layout('strided')
sparse_coo = layout('sparse_coo')
sparse_csr = layout('sparse_csr')


class memory_format(layout):
    __module__ = 'torch'


contiguous_format = memory_format('contiguous_format')
preserve_format = memory_format('preserve_format')
channels_last = memory_format('channels_last')
channels_last_3d = memory_format('channels_last_3d')


class Size(tuple):
    __slots__ = ()
    __module__ = 'torch'

    def numel(self):
        n = 1
        for d in self:
            n *= d
        return n

    def __repr__(self):
        return f'torch.Size([{", ".join(map(str, self))}])'

    __str__ = __repr__

    def __getitem__(self, key):
        got = tuple.__getitem__(self, key)
        return Size(got) if isinstance(key, slice) else got

    def __add__(self, other):
        return Size(tuple(self) + tuple(other))

    def __mul__(self, n):
        return Size(tuple(self) * n)

    def __reduce__(self):
        return Size, (tuple(self),)


class finfo:
    __module__ = 'torch'
    _half = {'float16': (0.0009765625, 65504.0, 6.103515625e-05, 5.960464477539063e-08, 0.001),
             'bfloat16': (0.0078125, 3.3895313892515355e+38, 1.1754943508222875e-38, 9.183549615799121e-41, 0.01),
             'float8_e4m3fn': (0.125, 448.0, 0.015625, 0.001953125, 1.0)}

    def __init__(self, d=None):
        d = d or _default[0]
        if d.kind < 2:
            raise TypeError(f'torch.finfo() requires a floating point input type. Use torch.iinfo to handle \'{d}\'')
        self.dtype, self.bits = d.name, d.itemsize * 8
        if d.half:
            self.eps, self.max, self.tiny, self.smallest_subnormal, self.resolution = self._half[d.name]
        else:
            info = np.finfo(d.np)
            self.eps, self.max, self.tiny = float(info.eps), float(info.max), float(info.tiny)
            self.smallest_subnormal, self.resolution = float(info.smallest_subnormal), float(info.resolution)
        self.min, self.smallest_normal = -self.max, self.tiny

    def __repr__(self):
        return (f'finfo(resolution={self.resolution:g}, min={self.min:g}, max={self.max:g}, eps={self.eps:g}, '
                f'smallest_normal={self.smallest_normal:g}, tiny={self.tiny:g}, dtype={self.dtype})')


class iinfo:
    __module__ = 'torch'

    def __init__(self, d):
        if d.kind != 1:
            raise TypeError(f"torch.iinfo() requires an integer input type. Use torch.finfo to handle '{d}'")
        info = np.iinfo(d.np)
        self.dtype, self.bits, self.min, self.max = d.name, d.itemsize * 8, int(info.min), int(info.max)

    def __repr__(self):
        return f'iinfo(min={self.min}, max={self.max}, dtype={self.dtype})'
