"""The Tensor type: storage, creation, conversion and in-place updates. Operations live in _math, _shape and _nnops."""
import numbers
import sys

import numpy as np

from . import _rng, _sim
from ._autograd import ABS, G, Handle, Node, OUT, backward as _backward, edge, node_class, rec
from ._dtypes import (CPU, Size, _default, as_device, as_dtype, bool_, cast, device as _device_type, dtype as _dtype_type,
                      float32, float64, from_np, int32, int64, promote_types, round_half, strided)

ndarray = np.ndarray
_new = object.__new__
# On 32-bit WebAssembly numpy's default integer is 32 bits wide; everywhere PyTorch runs it is 64.
NARROW = np.dtype(int).itemsize == 4
LAZY = 1 << 15          # elements from which random and constant tensors are only described, not filled
HUGE = 1 << 26          # elements from which a tensor is never materialised in the browser


class Recipe:
    """How to fill a tensor that nobody has looked at yet. Shared by all aliases of its memory."""
    __slots__ = ('kind', 'a', 'b', 'shape', 'dt', 'rng', 'gen', 'array', 'scale')
    skipped = 0

    def __init__(self, kind, shape, dt, a=0.0, b=1.0, gen=None):
        self.kind, self.shape, self.dt, self.a, self.b = kind, shape, dt, a, b
        self.array, self.scale, self.gen, self.rng = None, 1.0, gen, None
        if kind in ('normal', 'uniform'):
            n = count(shape)
            self.rng = gen.clone_state()
            wide = 2 if dt is float64 else 1
            words = (_rng.randn_words(n) if kind == 'normal' else n) * wide
            # Later numbers are the ones PyTorch would draw, unless a model is so large that reaching them takes seconds.
            Recipe.skipped += words
            gen.skip(words if Recipe.skipped <= 150_000_000 else 624)

    def refill(self, other):
        self.kind, self.a, self.b, self.rng, self.gen, self.scale = (other.kind, other.a, other.b, other.rng, other.gen,
                                                                     1.0)

    def copy(self, dt=None):
        new = _new(Recipe)
        for name in Recipe.__slots__:
            setattr(new, name, getattr(self, name))
        new.array = None
        if dt is not None:
            new.dt = dt
        return new

    def fill(self):
        if self.array is None:
            self.array = self.make(self.shape)
        return self.array

    def make(self, shape):
        n, dt = count(shape), self.dt
        if self.kind == 'const':
            return np.full(shape, self.a * self.scale, dt.np) if self.a else np.zeros(shape, dt.np)
        gen = _new(_rng.Generator)
        gen._bits, gen._next = np.random.MT19937(), None
        gen.restore(self.rng)
        wide = dt is float64
        if self.kind == 'normal':
            array = _rng.randn(gen, n, wide)
            mean, factor = self.a * self.scale, self.b * self.scale
        else:
            array = _rng.rand(gen, n, wide)
            mean, factor = self.a * self.scale, (self.b - self.a) * self.scale
        if factor != 1:
            array *= array.dtype.type(factor)
        if mean:
            array += array.dtype.type(mean)
        array = array.reshape(shape)
        return round_half(array, dt) if dt.half else array

    def rms(self):
        if self.kind == 'const':
            return abs(self.a * self.scale)
        if self.kind == 'normal':
            return (self.a ** 2 + self.b ** 2) ** 0.5 * abs(self.scale)
        return ((self.a ** 2 + self.a * self.b + self.b ** 2) / 3) ** 0.5 * abs(self.scale)


def count(shape):
    n = 1
    for d in shape:
        n *= d
    return n


class _TensorMeta(type):
    def __instancecheck__(cls, obj):
        kind = cls.__dict__.get('_legacy')
        if kind is None:
            return type.__instancecheck__(cls, obj)
        return type.__instancecheck__(Tensor, obj) and obj.dtype is kind[0] and (obj.device.type == 'cuda') is kind[1]


class Tensor(metaclass=_TensorMeta):
    __module__ = 'torch'
    __array_priority__ = 1000
    __hash__ = object.__hash__

    # Defaults keep construction cheap: most tensors never set these.
    grad = None
    _fn = None              # node that produced it
    _oi = 0                 # which output of that node
    _rg = False             # requires_grad of a leaf
    _lf = None              # its AccumulateGrad node
    _abs = False            # abstract: has a shape and a cost, but no values
    _lz = None              # Recipe
    _st = None              # GPU memory block
    _vw = None              # (base, function from base array to this view)
    _hooks = None
    _post = None
    names = property(lambda self: (None,) * len(self._s))
    is_sparse = is_quantized = is_nested = is_mkldnn = is_sparse_csr = is_mps = is_xpu = is_xla = False
    layout = strided

    def __new__(cls, *args, device=None, dtype=None, requires_grad=False, **kwargs):
        if cls is not Tensor and '_legacy' not in cls.__dict__ and args and isinstance(args[0], Tensor):
            return alias(args[0], cls)
        kind = _default[0]
        if len(args) == 1 and not isinstance(args[0], (int, Size)):
            value = args[0]
            if isinstance(value, Tensor):
                return value.detach()
            t = tensor(value, dtype=kind, device=device)
        else:
            shape = args[0] if len(args) == 1 and isinstance(args[0], Size) else args
            t = empty(*shape, dtype=kind, device=device) if shape else empty(0, dtype=kind, device=device)
        return alias(t, cls) if cls is not Tensor else t

    def __getattr__(self, name):
        if name == '_a':
            if self._abs:
                try:
                    return np.ndarray(self._s, self.dtype.np, _zeros, 0, (0,) * len(self._s))
                except ValueError:  # Over 2 GB, which is as far as this processor counts. The shape is what matters.
                    return np.ndarray(self._s, np.int8, _zeros, 0, (0,) * len(self._s))
            if self._lz is not None:
                self._a = array = self._lz.fill()
                return array
        raise AttributeError(f"'{type(self).__name__}' object has no attribute '{name}'")

    # -- basic facts -----------------------------------------------------------------------------------------------------
    @property
    def shape(self):
        return Size(self._s)

    def size(self, dim=None):
        return Size(self._s) if dim is None else self._s[_dim(dim, len(self._s))]

    def dim(self):
        return len(self._s)

    ndimension = dim
    ndim = property(dim)

    def numel(self):
        return count(self._s)

    nelement = numel

    @property
    def nbytes(self):
        return count(self._s) * self.dtype.itemsize

    @property
    def itemsize(self):
        return self.dtype.itemsize

    def element_size(self):
        return self.dtype.itemsize

    is_cuda = property(lambda self: self.device.type == 'cuda')
    is_cpu = property(lambda self: self.device._cpu)
    is_meta = property(lambda self: self.device.type == 'meta')
    is_leaf = property(lambda self: self._fn is None)

    def get_device(self):
        return -1 if self.device._cpu else self.device.index or 0

    def is_floating_point(self):
        return self.dtype.kind == 2

    def is_complex(self):
        return self.dtype.kind == 3

    def is_signed(self):
        return self.dtype.is_signed

    def is_inference(self):
        return False

    def is_shared(self):
        return self.device.type == 'cuda'

    def is_pinned(self, device=None):
        return self.__dict__.get('_pinned', False)

    def pin_memory(self, device=None):
        if _sim.machine()['gpus']:
            t = alias(self)
            t._fn, t._oi, t._pinned = self._fn, self._oi, True
            return t
        return self

    def share_memory_(self):
        return self

    def is_contiguous(self, memory_format=None):
        return True if self._abs or '_a' not in self.__dict__ else bool(self._a.flags.c_contiguous)

    def contiguous(self, memory_format=None):
        if self.is_contiguous():
            return self
        return rec(wrap(np.ascontiguousarray(self._a), self.dtype, self.device), CloneBackward0, (self,))

    def stride(self, dim=None):
        if self._abs or '_a' not in self.__dict__:
            steps, step = [], 1
            for d in reversed(self._s):
                steps.append(step)
                step *= max(d, 1)
            steps = tuple(reversed(steps))
        else:
            steps = tuple(s // self._a.itemsize for s in self._a.strides)
        return steps if dim is None else steps[dim]

    strides = property(lambda self: self.stride())

    def storage_offset(self):
        if self._abs or self._a.base is None or not isinstance(self._a.base, ndarray):
            return 0
        return (self._a.ctypes.data - self._a.base.ctypes.data) // self._a.itemsize

    def data_ptr(self):
        return id(self._st or self) if self._abs else self._a.ctypes.data

    def untyped_storage(self):
        return Storage(self)

    def storage(self):
        return Storage(self, True)

    _typed_storage = storage

    # -- autograd --------------------------------------------------------------------------------------------------------
    @property
    def requires_grad(self):
        return self._rg or self._fn is not None

    @requires_grad.setter
    def requires_grad(self, value):
        if not value and self._fn is not None:
            raise RuntimeError('you can only change requires_grad flags of leaf variables. If you want to use a computed '
                               'variable in a subgraph that doesn\'t require differentiation use var_no_grad = var.detach().')
        if value and self.dtype.kind < 2:
            raise RuntimeError('only Tensors of floating point dtype can require gradients')
        self._rg = bool(value)

    def requires_grad_(self, requires_grad=True):
        self.requires_grad = requires_grad
        return self

    @property
    def grad_fn(self):
        return self._fn

    @property
    def output_nr(self):
        return self._oi

    def backward(self, gradient=None, retain_graph=None, create_graph=False, inputs=None):
        _backward([self], None if gradient is None else [gradient], retain_graph, create_graph, inputs)

    def register_hook(self, hook):
        if not self.requires_grad:
            raise RuntimeError('cannot register a hook on a tensor that doesn\'t require gradient')
        if self._fn is None:
            self._hooks = self._hooks if self._hooks is not None else []
            self._hooks.append(hook)
            return Handle(self._hooks, hook)
        shape, dt, dev = self._s, self.dtype, self.device

        def action(g):
            new = hook(g if isinstance(g, Tensor) else abstract(shape, dt, dev) if g is ABS else wrap(g, dt, dev))
            return g if new is None else new if isinstance(g, Tensor) else ABS if new._abs else new._a
        return self._capture(action)

    def register_post_accumulate_grad_hook(self, hook):
        self._post = (self._post or []) + [hook]
        return Handle(self._post, hook)

    def _capture(self, action):
        node = self._fn
        if node.captures is None:
            node.captures = []
        item = (self._oi, action)
        node.captures.append(item)
        return Handle(node.captures, item)

    def retain_grad(self):
        if self._fn is None or self.__dict__.get('retains_grad'):
            return
        import weakref
        self.retains_grad, ref, shape, dt, dev = True, weakref.ref(self), self._s, self.dtype, self.device

        def action(g):
            t = ref()
            if t is not None:
                new = g if isinstance(g, Tensor) else abstract(shape, dt, dev) if g is ABS else wrap(np.array(g), dt, dev)
                t.grad = new if t.grad is None else t.grad + new
            return g
        self._capture(action)

    def detach(self):
        return alias(self)

    def detach_(self):
        self._fn, self._oi, self._rg = None, 0, False
        return self

    @property
    def data(self):
        return alias(self)

    @data.setter
    def data(self, value):
        self.set_(value)

    def set_(self, value):
        for name in ('_a', '_lz', '_st', '_abs'):
            self.__dict__.pop(name, None)
        for name in ('_a', '_lz', '_st'):
            if value.__dict__.get(name) is not None:
                setattr(self, name, value.__dict__[name])
        self._abs, self._s, self.dtype, self.device = value._abs, value._s, value.dtype, value.device
        return self

    # -- conversion ------------------------------------------------------------------------------------------------------
    def _values(self):
        """Real numbers for this tensor, whatever it is, after waiting for the device."""
        if self._abs:
            from . import _abstract
            array = _abstract.realise(self)
        else:
            array = self._a
        if not self.device._cpu:
            _sim.on(self.device).sync()
        return round_half(array, self.dtype) if self.dtype.half else array

    def numpy(self, *, force=False):
        if force:
            return self.detach().cpu().numpy()
        if self.requires_grad:
            raise RuntimeError("Can't call numpy() on Tensor that requires grad. Use tensor.detach().numpy() instead.")
        if not self.device._cpu:
            raise TypeError(f"can't convert {self.device} device type tensor to numpy. Use Tensor.cpu() to copy the tensor "
                            'to host memory first.')
        if self.dtype.half:
            if self.dtype.name != 'float16':
                raise TypeError(f'Got unsupported ScalarType {self.dtype.legacy}')
            return self._values().astype(np.float16)
        return self._values()

    def __array__(self, dtype=None, copy=None):
        array = self.numpy()
        return array if dtype is None else array.astype(dtype, copy=False)

    def tolist(self):
        return self._values().tolist()

    def item(self):
        if self.numel() != 1:
            raise RuntimeError(f'a Tensor with {self.numel()} elements cannot be converted to Scalar')
        return self._values().item()

    def _scalar(self):
        return self.item()

    def __float__(self):
        return float(self.item())

    def __int__(self):
        return int(self.item())

    def __complex__(self):
        return complex(self.item())

    def __index__(self):
        if self.dtype.kind > 1 or self.numel() != 1:
            raise TypeError('only integer tensors of a single element can be converted to an index')
        return int(self.item())

    def __bool__(self):
        if self.numel() != 1:
            raise RuntimeError('Boolean value of Tensor with no values is ambiguous' if self.numel() == 0 else
                               'Boolean value of Tensor with more than one value is ambiguous')
        return bool(self.item())

    def __len__(self):
        if not self._s:
            raise TypeError('len() of a 0-d tensor')
        return self._s[0]

    def __iter__(self):
        if not self._s:
            raise TypeError('iteration over a 0-d tensor')
        return iter(self.unbind(0))

    def __contains__(self, value):
        return bool((self == value).any())

    def __format__(self, spec):
        return self.item().__format__(spec) if not self._s else object.__format__(self, spec)

    def __repr__(self, *, tensor_contents=None):
        from ._print import to_string
        return to_string(self)

    def to(self, *args, dtype=None, device=None, non_blocking=False, copy=False, memory_format=None):
        for arg in args:
            if arg is None or arg is True or arg is False:
                continue
            if isinstance(arg, _dtype_type):
                dtype = arg
            elif isinstance(arg, Tensor):
                dtype, device = arg.dtype, arg.device
            elif isinstance(arg, (str, int, _device_type)):
                device = arg
            else:
                dtype = as_dtype(arg)
        dt = self.dtype if dtype is None else as_dtype(dtype)
        dev = self.device if device is None else as_device(device)
        if dt is self.dtype and dev is self.device:
            return self.clone() if copy else self
        if self._abs:
            out = abstract(self._s, dt, dev, keep=self)
            gpu = _sim.on(dev if dev.type == 'cuda' else self.device)
            moved = dev is not self.device
            if moved and dev.type != 'meta':
                gpu.spend(self.nbytes / 12e9)
            if G.grad and (self._rg or self._fn is not None):
                from ._abstract import record
                record(out, ToCopyBackward0, (self,), gpu, 0, 0, ())
            return out
        if dev.type == 'meta':
            return abstract(self._s, dt, dev)
        if self._lz is not None and self._lz.array is None and dt.kind == 2 and not (G.grad and self.requires_grad):
            t = lazy(self._lz.copy(dt), dev)
            return t
        out = wrap(cast(self._a, self.dtype, dt), dt, dev)
        if dev is not self.device and out._a is self._a:
            # Moving between devices copies: later in-place changes must not travel back.
            out._a = self._a.copy()
        if self.device.type == 'cuda' and dev._cpu:
            _sim.on(self.device).sync()
        if dt.kind < 2:
            return out
        return rec(out, ToCopyBackward0, (self,), self.dtype.np)

    def type(self, dtype=None, non_blocking=False):
        if dtype is None:
            return f"torch.{'cuda.' if self.is_cuda else ''}{self.dtype.legacy}Tensor"
        if isinstance(dtype, str):
            name = dtype.replace('torch.', '').replace('cuda.', '').replace('Tensor', '')
            from ._dtypes import ALL
            dtype = next(d for d in ALL.values() if d.legacy == name)
        elif isinstance(dtype, _TensorMeta):
            dtype = dtype.__dict__['_legacy'][0]
        return self.to(dtype)

    def type_as(self, other):
        return self.to(other)

    def cpu(self, memory_format=None):
        return self.to(CPU)

    def cuda(self, device=None, non_blocking=False, memory_format=None):
        return self.to(as_device('cuda' if device is None else device))

    # -- in-place --------------------------------------------------------------------------------------------------------
    def _assign(self, new):
        """`self` takes the value of `new`: the general form of every in-place operation."""
        if new._s != self._s:
            raise RuntimeError(f'output with shape {list(self._s)} doesn\'t match the broadcast shape {list(new._s)}')
        if new.dtype is not self.dtype:
            if new.dtype.kind > self.dtype.kind:
                raise RuntimeError(f"result type {new.dtype.legacy} can't be cast to the desired output type "
                                   f'{self.dtype.legacy if self.dtype is not int64 else "Long"}')
            new = new.to(self.dtype)
        if G.grad and self._rg and self._fn is None:
            raise RuntimeError('a view of a leaf Variable that requires grad is being used in an in-place operation.'
                               if self._vw and self._vw[0]._rg else
                               'a leaf Variable that requires grad is being used in an in-place operation.')
        if self._abs or new._abs:
            if not self._abs:
                self._forget()
            self._abs, self._lz = True, None
            if G.grad:
                self._fn, self._oi = new._fn, new._oi
            return self
        tracked = G.grad and (new._fn is not None or self._fn is not None)
        if not tracked:
            np.copyto(self._a, new._a, casting='unsafe')
            return self
        if self._vw is not None and (self._vw[0]._fn is not None or self._vw[0]._rg or new._fn is not None):
            base, view = self._vw
            if G.grad and base._rg and base._fn is None:
                raise RuntimeError('a view of a leaf Variable that requires grad is being used in an in-place operation.')
            array = base._a.copy()
            view(array)[...] = new._a
            base._rebase(array, rec(wrap(array, base.dtype, base.device), CopySlices, (alias_graph(base), new), view))
            self._a = view(base._a)
            self._fn, self._oi = new._fn, new._oi
            return self
        self._rebase(new._a, new)
        return self

    def _forget(self):
        """Something that was never computed is written here: what this is a part of is not known any more either."""
        self.__dict__.pop('_a', None)
        if self._vw is not None and not self._vw[0]._abs:
            base = self._vw[0]
            base.__dict__.pop('_a', None)
            base._abs, base._lz = True, None

    def _rebase(self, array, source):
        if self._fn is None and not np.may_share_memory(self._a, array):
            np.copyto(self._a, array, casting='unsafe')
        else:
            self._a = np.array(array) if array.base is not None or not array.flags.writeable else array
        self._fn, self._oi = source._fn, source._oi

    def _direct(self):
        """True when an in-place update may simply write to memory."""
        return not self._abs and not (G.grad and (self._rg or self._fn is not None))

    def copy_(self, src, non_blocking=False):
        if not isinstance(src, Tensor):
            src = tensor(src)
        if self._direct() and not src._abs and not (G.grad and src.requires_grad):
            if src._s != self._s and np.broadcast_shapes(src._s, self._s) != self._s:
                raise RuntimeError(f'The size of tensor a ({self._s[-1] if self._s else 1}) must match the size of tensor b '
                                   f'({src._s[-1]}) at non-singleton dimension {len(self._s) - 1}')
            np.copyto(self._a, cast(src._a, src.dtype, self.dtype), casting='unsafe')
            return self
        if not G.grad and (src._abs or self._abs):
            # Loading a checkpoint into a model: the parameter becomes what the checkpoint holds.
            if src._abs:
                self._forget()
                self._lz, self._abs = src._lz, True
            else:
                self._abs, self._lz, self._a = False, None, np.array(np.broadcast_to(src._a, self._s), self.dtype.np)
            return self
        if src._s != self._s:
            src = src.expand(self._s)
        out = src.to(dtype=self.dtype, device=self.device)
        return self._assign(out.clone() if out is src else out)

    def fill_(self, value):
        if isinstance(value, Tensor):
            value = value.item()
        if self._direct():
            if self._lz is not None and self._lz.array is None:
                self._lz.refill(Recipe('const', self._s, self.dtype, value))
            else:
                self._a[...] = value
            return self
        if self._abs and not (G.grad and self.requires_grad):
            self._lz = Recipe('const', self._s, self.dtype, value)
            return self
        return self._assign(full(self._s, value, dtype=self.dtype, device=self.device))

    def zero_(self):
        return self.fill_(0)

    def _random_(self, kind, a, b, generator):
        if G.grad and self._rg and self._fn is None:
            raise RuntimeError('a leaf Variable that requires grad is being used in an in-place operation.')
        gen = generator or _rng.default(self.device)
        n = self.numel()
        if self._lz is not None and self._lz.array is None and n >= 16:
            self._lz.refill(Recipe(kind, self._s, self.dtype, a, b, gen))
            return self
        if self._abs:
            self._lz = Recipe(kind, self._s, self.dtype, a, b, gen)
            return self
        wide = self.dtype is float64
        if kind == 'normal':
            values = _rng.randn(gen, n, wide) * b + a
        else:
            values = _rng.rand(gen, n, wide) * (b - a) + a
        values = values.reshape(self._s)
        self._a[...] = round_half(values, self.dtype) if self.dtype.half else values
        return self

    def normal_(self, mean=0, std=1, *, generator=None):
        if std < 0:
            raise RuntimeError(f'normal expects std >= 0.0, but found std {std}')
        return self._random_('normal', float(mean), float(std), generator)

    def uniform_(self, a=0, b=1, *, generator=None, **ends):
        return self._random_('uniform', float(ends.get('from', a)), float(ends.get('to', b)), generator)

    def random_(self, low=0, to=None, *, generator=None):
        if to is None:
            low, to = 0, low or (1 << 24 if self.dtype is float32 else np.iinfo(self.dtype.np).max)
        self._a[...] = _rng.randint(generator or _rng.default(self.device), low, to, self.numel()).reshape(self._s)
        return self

    def bernoulli_(self, p=0.5, *, generator=None):
        gen, n = generator or _rng.default(self.device), self.numel()
        p = p._a.astype(np.float32).ravel() if isinstance(p, Tensor) else p
        if not self._abs:
            self._a[...] = _rng.bernoulli(gen, p, n).reshape(self._s)
        return self

    def exponential_(self, lambd=1, *, generator=None):
        if not self._abs:
            self._a[...] = _rng.exponential(generator or _rng.default(self.device), self.numel(), lambd).reshape(self._s)
        return self

    def cauchy_(self, median=0, sigma=1, *, generator=None):
        u = _rng.rand(generator or _rng.default(self.device), self.numel(), True).reshape(self._s)
        self._a[...] = median + sigma * np.tan(np.pi * (u - 0.5))
        return self

    def __deepcopy__(self, memo):
        if id(self) in memo:
            return memo[id(self)]
        if self._fn is not None:
            raise RuntimeError('Only Tensors created explicitly by the user (graph leaves) support the deepcopy protocol at '
                               'the moment.  If you were attempting to deepcopy a module, this may be because of a '
                               'torch.nn.utils.weight_norm usage, see https://github.com/pytorch/pytorch/pull/103001')
        new = duplicate(self, type(self))
        new._rg = self._rg
        if self.grad is not None:
            new.grad = duplicate(self.grad)
        for key, value in self.__dict__.items():
            if key not in _OWN:
                import copy
                setattr(new, key, copy.deepcopy(value, memo))
        memo[id(self)] = new
        return new

    def __copy__(self):
        new = alias(self, type(self))
        new._rg = self._rg
        return new

    def __reduce_ex__(self, protocol):
        from ._serialize import reduce_tensor
        return reduce_tensor(self)

    def __dir__(self):
        return [n for n in set(dir(type(self))) | set(self.__dict__) if not n.startswith('_') or n.startswith('__')]


_OWN = {'_a', '_s', 'dtype', 'device', 'grad', '_fn', '_oi', '_rg', '_lf', '_abs', '_lz', '_st', '_vw',
        '_hooks', '_post', 'retains_grad', '_pinned'}
_zeros = bytes(16)


class Storage:
    """What untyped_storage() returns: enough to compare, measure and serialise."""
    __module__ = 'torch'

    def __init__(self, t, typed=False):
        self._t, self._typed = t, typed
        self.device = t.device
        self.dtype = t.dtype

    def _root(self):
        array = self._t._a
        while isinstance(array.base, ndarray):
            array = array.base
        return array

    def data_ptr(self):
        return self._t.data_ptr() if self._t._abs else self._root().ctypes.data

    _cdata = property(data_ptr)

    def nbytes(self):
        if self._t._abs:
            return self._t.nbytes
        return self._root().size * self._t.dtype.itemsize

    def size(self):
        return self.nbytes() // (self._t.dtype.itemsize if self._typed else 1)

    __len__ = size

    def tolist(self):
        return self._root().ravel().tolist()

    def __getitem__(self, i):
        return self._root().ravel()[i].item()

    def __repr__(self):
        rows = '\n'.join(f' {v}' for v in self.tolist()[:1000])
        return (f'{rows}\n[torch.storage.TypedStorage(dtype={self.dtype}, device={self.device}) of size {self.size()}]')


# -- construction ------------------------------------------------------------------------------------------------------------
def wrap(a, dt=None, dev=CPU):
    if type(a) is not ndarray:
        a = np.asarray(a)
    t = _new(Tensor)
    t._a = a
    t._s = a.shape
    t.dtype = dt or from_np(a.dtype)
    t.device = dev
    if dev._cpu:
        return t
    if dev.type == 'cuda':
        t._st = _sim.Block(_sim.on(dev), a.size * t.dtype.itemsize)
    return t


def abstract(shape, dt, dev, keep=None):
    """A tensor without values. `keep` hands over how another one is described."""
    t = _new(Tensor)
    t._s, t.dtype, t.device, t._abs = tuple(shape), dt, dev, True
    if dev.type == 'cuda':
        t._st = _sim.Block(_sim.on(dev), count(t._s) * dt.itemsize)
    if keep is not None:
        t._lz = keep._lz
    return t


def lazy(recipe, dev):
    t = _new(Tensor)
    t._s, t.dtype, t.device, t._lz = recipe.shape, recipe.dt, dev, recipe
    if count(recipe.shape) >= HUGE or dev.type == 'meta':
        t._abs = True
    if dev.type == 'cuda':
        t._st = _sim.Block(_sim.on(dev), count(recipe.shape) * recipe.dt.itemsize)
    return t


def alias(t, cls=Tensor):
    """Same memory, no history."""
    new = _new(cls)
    new._s, new.dtype, new.device = t._s, t.dtype, t.device
    own = t.__dict__
    if '_a' in own:
        new._a = own['_a']
    for name in ('_lz', '_st'):
        if own.get(name) is not None:
            setattr(new, name, own[name])
    if t._abs:
        new._abs = True
    return new


def alias_graph(t):
    new = alias(t)
    new._fn, new._oi, new._rg, new._lf = t._fn, t._oi, t._rg, t._lf
    return new


def duplicate(t, cls=Tensor):
    """Independent copy of the values, no history."""
    if t._abs:
        new = abstract(t._s, t.dtype, t.device, keep=t)
    elif t._lz is not None and t._lz.array is None:
        new = lazy(t._lz.copy(), t.device)
    else:
        new = wrap(t._a.copy(), t.dtype, t.device)
    return new if cls is Tensor else alias(new, cls)


def _dim(dim, nd):
    if dim < -max(nd, 1) or dim >= max(nd, 1):
        low = max(nd, 1)
        raise IndexError(f'Dimension out of range (expected to be in range of [{-low}, {low - 1}], but got {dim})')
    return dim + nd if dim < 0 and nd else max(dim, 0)


def _shape_args(shape):
    if len(shape) == 1 and not isinstance(shape[0], numbers.Integral) and not (isinstance(shape[0], Tensor)):
        shape = shape[0]
        if isinstance(shape, np.ndarray):
            shape = shape.tolist()
    out = []
    for d in shape:
        if not isinstance(d, (numbers.Integral, Tensor)):
            raise TypeError(f"empty(): argument 'size' (position 1) must be tuple of ints, but found element of type "
                            f'{type(d).__name__} at pos {len(out)}')
        d = int(d)
        if d < 0:
            raise RuntimeError(f'Trying to create tensor with negative dimension {d}: {list(map(int, shape))}')
        out.append(d)
    return tuple(out)


def _finish(t, requires_grad, out=None):
    if out is not None:
        out.set_(t)
        return out
    if requires_grad:
        t.requires_grad = True
    return t


def _filled(shape, value, dtype, device, requires_grad, out=None, **_):
    dt = as_dtype(dtype) or _default[0]
    dev = as_device(device)
    if count(shape) >= LAZY or dev.type == 'meta':
        return _finish(lazy(Recipe('const', shape, dt, value), dev), requires_grad, out)
    array = np.zeros(shape, dt.np) if value == 0 else np.full(shape, value, dt.np)
    return _finish(wrap(array, dt, dev), requires_grad, out)


def empty(*shape, size=None, dtype=None, device=None, requires_grad=False, out=None, **_):
    return _filled(_shape_args((size,) if size is not None else shape), 0, dtype, device, requires_grad, out)


def zeros(*shape, size=None, dtype=None, device=None, requires_grad=False, out=None, **_):
    return _filled(_shape_args((size,) if size is not None else shape), 0, dtype, device, requires_grad, out)


def ones(*shape, size=None, dtype=None, device=None, requires_grad=False, out=None, **_):
    return _filled(_shape_args((size,) if size is not None else shape), 1, dtype, device, requires_grad, out)


def full(size, fill_value, *, dtype=None, device=None, requires_grad=False, out=None, **_):
    if isinstance(fill_value, Tensor):
        fill_value = fill_value.item()
    if dtype is None:
        dtype = bool_ if isinstance(fill_value, bool) else int64 if isinstance(fill_value, int) else _default[0]
    size = (size,) if isinstance(size, numbers.Integral) else tuple(size)
    return _filled(_shape_args(size), fill_value, dtype, device, requires_grad, out)


def _like(t, dtype, device):
    return as_dtype(dtype) or t.dtype, t.device if device is None else as_device(device)


def _filled_like(t, value, dtype, device, requires_grad):
    dt, dev = _like(t, dtype, device)
    if t._abs:
        new = abstract(t._s, dt, dev)
        new._lz = Recipe('const', t._s, dt, value)
        return _finish(new, requires_grad)
    return _filled(t._s, value, dt, dev, requires_grad)


def zeros_like(t, *, dtype=None, device=None, requires_grad=False, memory_format=None, **_):
    return _filled_like(t, 0, dtype, device, requires_grad)


def ones_like(t, *, dtype=None, device=None, requires_grad=False, memory_format=None, **_):
    return _filled_like(t, 1, dtype, device, requires_grad)


def empty_like(t, *, dtype=None, device=None, requires_grad=False, memory_format=None, **_):
    return _filled_like(t, 0, dtype, device, requires_grad)


def full_like(t, fill_value, *, dtype=None, device=None, requires_grad=False, memory_format=None, **_):
    return _filled_like(t, fill_value, dtype, device, requires_grad)


def _random(kind, shape, a, b, dtype, device, generator, requires_grad, out=None):
    dt, dev = as_dtype(dtype) or _default[0], as_device(device)
    if dt.kind == 3:
        half = dt.to_real()
        real, imag = (_random(kind, shape, a, b, half, device, generator, False) for _ in range(2))
        return _finish(wrap(((real._a + 1j * imag._a) * 0.5 ** 0.5).astype(dt.np), dt, dev), requires_grad)
    if dt.kind != 2:
        raise RuntimeError(f'"{kind}_kernel_cpu" not implemented for \'{dt.legacy}\'')
    gen, n = generator or _rng.default(dev), count(shape)
    if n >= LAZY or dev.type == 'meta':
        return _finish(lazy(Recipe(kind, shape, dt, a, b, gen), dev), requires_grad, out)
    wide = dt is float64
    array = (_rng.randn if kind == 'normal' else _rng.rand)(gen, n, wide).reshape(shape)
    if kind == 'normal' and (b != 1 or a):
        array = array * b + a
    return _finish(wrap(round_half(array, dt) if dt.half else array, dt, dev), requires_grad, out)


def rand(*shape, size=None, generator=None, dtype=None, device=None, requires_grad=False, out=None, **_):
    shape = _shape_args((size,) if size is not None else shape)
    return _random('uniform', shape, 0.0, 1.0, dtype, device, generator, requires_grad, out)


def randn(*shape, size=None, generator=None, dtype=None, device=None, requires_grad=False, out=None, **_):
    shape = _shape_args((size,) if size is not None else shape)
    return _random('normal', shape, 0.0, 1.0, dtype, device, generator, requires_grad, out)


def rand_like(t, *, dtype=None, device=None, requires_grad=False, generator=None, memory_format=None, **_):
    dt, dev = _like(t, dtype, device)
    return abstract(t._s, dt, dev) if t._abs else _random('uniform', t._s, 0.0, 1.0, dt, dev, generator, requires_grad)


def randn_like(t, *, dtype=None, device=None, requires_grad=False, generator=None, memory_format=None, **_):
    dt, dev = _like(t, dtype, device)
    return abstract(t._s, dt, dev) if t._abs else _random('normal', t._s, 0.0, 1.0, dt, dev, generator, requires_grad)


def randint(low, high=None, size=None, *, generator=None, dtype=None, device=None, requires_grad=False, out=None, **_):
    if size is None:
        low, high, size = 0, low, high
    if high is None:
        low, high = 0, low
    low, high = int(low), int(high)
    if low >= high:
        raise RuntimeError(f'random_ expects \'from\' to be less than \'to\', but got from={low} >= to={high}')
    size = _shape_args((size,) if not isinstance(size, numbers.Integral) else (size,))
    dt, dev = as_dtype(dtype) or int64, as_device(device)
    array = _rng.randint(generator or _rng.default(dev), low, high, count(size)).reshape(size)
    return _finish(wrap(array.astype(dt.np, copy=False), dt, dev), requires_grad, out)


def randint_like(t, low, high=None, *, dtype=None, device=None, **_):
    dt, dev = _like(t, dtype, device)
    return randint(low, high, t._s, dtype=dt, device=dev) if high is not None else randint(low, t._s, dtype=dt, device=dev)


def randperm(n, *, generator=None, dtype=None, device=None, requires_grad=False, out=None, **_):
    dt, dev = as_dtype(dtype) or int64, as_device(device)
    return _finish(wrap(_rng.randperm(generator or _rng.default(dev), n).astype(dt.np), dt, dev), requires_grad, out)


def normal(mean=0.0, std=1.0, size=None, *, generator=None, dtype=None, device=None, out=None, **_):
    if size is not None:
        return _random('normal', _shape_args((size,)), float(mean), float(std), dtype, device, generator, False, out)
    like = mean if isinstance(mean, Tensor) else std
    shape = np.broadcast_shapes(getattr(mean, '_s', ()), getattr(std, '_s', ()))
    noise = _random('normal', shape, 0.0, 1.0, like.dtype, like.device, generator, False)
    return noise * std + mean


def bernoulli(t, p=None, *, generator=None, out=None):
    if t._abs:
        return abstract(t._s, t.dtype, t.device)
    gen, n = generator or _rng.default(t.device), t.numel()
    p = t._a.ravel().astype(np.float32) if p is None else p
    return wrap(_rng.bernoulli(gen, p, n).reshape(t._s).astype(t.dtype.np), t.dtype, t.device)


def arange(start, end=None, step=1, *, dtype=None, device=None, requires_grad=False, out=None, **_):
    if end is None:
        start, end = 0, start
    start, end, step = (v.item() if isinstance(v, (Tensor, np.generic)) else v for v in (start, end, step))
    whole = all(isinstance(v, int) for v in (start, end, step))
    if step == 0:
        raise RuntimeError('step must be nonzero')
    if (end - start) * step < 0:
        raise RuntimeError('upper bound and lower bound inconsistent with step sign')
    dt = as_dtype(dtype) or (int64 if whole else _default[0])
    if whole:
        array = np.arange(start, end, step, dtype=np.int64).astype(dt.np)
    else:
        n = int(np.ceil((end - start) / step))
        array = (start + step * np.arange(n, dtype=np.float64)).astype(dt.np)
    return _finish(wrap(array, dt, as_device(device)), requires_grad, out)


def range_(start, end=None, step=1, **kwargs):
    if end is None:
        start, end = 0, start
    return arange(start, end + step, step, dtype=kwargs.pop('dtype', None) or _default[0], **kwargs)


def linspace(start, end, steps, *, dtype=None, device=None, requires_grad=False, out=None, **_):
    dt = as_dtype(dtype) or _default[0]
    return _finish(wrap(np.linspace(float(start), float(end), int(steps)).astype(dt.np), dt, as_device(device)),
                   requires_grad, out)


def logspace(start, end, steps, base=10.0, *, dtype=None, device=None, requires_grad=False, **_):
    dt = as_dtype(dtype) or _default[0]
    return _finish(wrap(np.logspace(float(start), float(end), int(steps), base=base).astype(dt.np), dt, as_device(device)),
                   requires_grad)


def eye(n, m=None, *, dtype=None, device=None, requires_grad=False, out=None, **_):
    dt = as_dtype(dtype) or _default[0]
    return _finish(wrap(np.eye(n, m, dtype=dt.np), dt, as_device(device)), requires_grad, out)


def _plain(data):
    if isinstance(data, Tensor):
        return data.tolist()
    if isinstance(data, (list, tuple)):
        return [_plain(d) for d in data]
    return data


def _check_nested(data, depth=0):
    if isinstance(data, str):
        raise TypeError(f"new(): invalid data type 'str'")
    if not isinstance(data, (list, tuple)) or not data:
        return
    first = len(data[0]) if isinstance(data[0], (list, tuple)) else None
    for item in data:
        length = len(item) if isinstance(item, (list, tuple)) else None
        if length != first:
            if first is None or length is None:
                raise TypeError('not a sequence')
            raise ValueError(f'expected sequence of length {first} at dim {depth + 1} (got {length})')
        _check_nested(item, depth + 1)


def _array_of(data, dt):
    """(array, dtype) for anything tensor() accepts."""
    if isinstance(data, np.generic):
        data = np.asarray(data)
    if isinstance(data, ndarray):
        found = from_np(data.dtype)
        if NARROW and found is int32:
            found = int64
        if found.half:
            return data.astype(np.float32), dt or found
        target = dt or found
        return cast(data, found, target).astype(target.np, copy=False), target
    if isinstance(data, (list, tuple)):
        if any(isinstance(d, (Tensor, ndarray)) or isinstance(d, (list, tuple)) for d in data):
            data = _plain([d.tolist() if isinstance(d, ndarray) else d for d in data])
        elif data and isinstance(data[0], np.generic):
            data = [d.item() if isinstance(d, np.generic) else d for d in data]
        try:
            array = np.array(data)
        except (ValueError, OverflowError):
            _check_nested(data)
            raise
        if array.dtype.kind in 'OUS':
            _check_nested(data)
            if array.dtype.kind in 'US':
                raise ValueError(f"too many dimensions 'str'")
            raise RuntimeError(f'Could not infer dtype of {type(np.ravel(array)[0]).__name__}')
        if array.size == 0:
            return array.astype((dt or _default[0]).np), dt or _default[0]
    elif isinstance(data, numbers.Number):
        array = np.array(data)
    elif hasattr(data, '__array__'):
        return _array_of(np.asarray(data), dt)
    elif hasattr(data, '__iter__') and hasattr(data, '__len__'):
        return _array_of(list(data), dt)
    else:
        raise RuntimeError(f'Could not infer dtype of {type(data).__name__}')
    kind = array.dtype.kind
    natural = {'b': bool_, 'i': int64, 'u': int64, 'f': _default[0]}.get(kind) or \
        promote_types(from_np(array.dtype), _default[0].to_complex()) if kind != 'c' else _default[0].to_complex()
    target = dt or natural
    if kind == 'f' and target.kind == 1:
        with np.errstate(invalid='ignore'):
            return array.astype(target.np), target
    array = array.astype(target.np)
    return (round_half(array, target) if target.half else array), target


def tensor(data, *, dtype=None, device=None, requires_grad=False, pin_memory=False):
    dt = as_dtype(dtype)
    if isinstance(data, Tensor):
        import warnings
        warnings.warn('To copy construct from a tensor, it is recommended to use sourceTensor.detach().clone() or '
                      'sourceTensor.detach().clone().requires_grad_(True), rather than torch.tensor(sourceTensor).',
                      stacklevel=2)
        out = duplicate(data).to(dtype=dt, device=device)
        return _finish(out, requires_grad)
    array, dt = _array_of(data, dt)
    if isinstance(data, ndarray) and np.may_share_memory(array, data):
        array = array.copy()
    return _finish(wrap(array, dt, as_device(device)), requires_grad)


def from_numpy(array):
    if not isinstance(array, ndarray):
        raise TypeError(f'expected np.ndarray (got {type(array).__name__})')
    dt = from_np(array.dtype)
    if any(s < 0 for s in array.strides):
        raise ValueError('At least one stride in the given numpy array is negative, and tensors with negative strides are not '
                         'currently supported. (You can probably work around this by making a copy of your array  with '
                         'array.copy().) ')
    if NARROW and dt is int32:
        return wrap(array.astype(np.int64), int64)
    if dt.half:
        return wrap(array.astype(np.float32), dt)
    return wrap(np.asarray(array), dt)


def as_tensor(data, dtype=None, device=None):
    if isinstance(data, Tensor):
        return data.to(dtype=as_dtype(dtype), device=device)
    if isinstance(data, ndarray):
        return from_numpy(data).to(dtype=as_dtype(dtype), device=as_device(device))
    return tensor(data, dtype=dtype, device=device)


asarray = as_tensor


def frombuffer(buffer, *, dtype, count=-1, offset=0, requires_grad=False):
    if dtype.half:
        if dtype.name == 'float16':
            array = np.frombuffer(buffer, np.float16, count, offset).astype(np.float32)
        else:
            array = (np.frombuffer(buffer, np.uint16, count, offset).astype(np.uint32) << 16).view(np.float32)
    else:
        array = np.frombuffer(buffer, dtype.np, count, offset)
    return _finish(wrap(array, dtype), requires_grad)


def complex_(real, imag):
    dt = real.dtype.to_complex()
    return wrap((real._a + 1j * imag._a).astype(dt.np), dt, real.device)


# -- nodes that belong to this file --------------------------------------------------------------------------------------------
def _to_bw(node, g, source_np):
    return g.astype(source_np, copy=False) if isinstance(g, ndarray) else g.to(from_np(source_np))


def _copy_slices(node, g, view):
    if isinstance(g, Tensor):
        rest = duplicate(g)
        view(rest._a)[...] = 0
        return rest, wrap(view(g._a).copy(), g.dtype, g.device)
    rest = g.copy()
    view(rest)[...] = 0
    return rest, view(g).copy()


ToCopyBackward0 = node_class('ToCopyBackward0', _to_bw)
CloneBackward0 = node_class('CloneBackward0', lambda node, g: g)
CopySlices = node_class('CopySlices', _copy_slices)


def clone(t, *, memory_format=None):
    if t._abs:
        from ._abstract import record
        out = abstract(t._s, t.dtype, t.device, keep=t)
        return record(out, CloneBackward0, (t,), _sim.on(t.device), 0, t.nbytes, ()) if t.device.type != 'meta' else out
    if t._lz is not None and t._lz.array is None and not t.requires_grad:
        return lazy(t._lz.copy(), t.device)
    return rec(wrap(t._a.copy(), t.dtype, t.device), CloneBackward0, (t,))


Tensor.clone = clone


def new_tensor(self, data, *, dtype=None, device=None, requires_grad=False):
    return tensor(data, dtype=dtype or (self.dtype if not isinstance(data, Tensor) else None),
                  device=self.device if device is None else device, requires_grad=requires_grad)


def _new_method(make):
    def method(self, *shape, dtype=None, device=None, requires_grad=False, **_):
        return make(*shape, dtype=dtype or self.dtype, device=self.device if device is None else device,
                    requires_grad=requires_grad)
    return method


Tensor.new_tensor = new_tensor
Tensor.new_zeros = _new_method(zeros)
Tensor.new_ones = _new_method(ones)
Tensor.new_empty = _new_method(empty)
Tensor.new_full = _new_method(full)
Tensor.new = lambda self, *args: empty(*args, dtype=self.dtype, device=self.device) if all(
    isinstance(a, int) for a in args) else tensor(*args, dtype=self.dtype, device=self.device)


def _caster(dt):
    def method(self, memory_format=None):
        return self.to(dt)
    return method


from ._dtypes import ALL as _ALL, ALIASES as _ALIASES  # noqa: E402

for _name, _dt in {'float': float32, 'double': float64, 'half': _ALIASES['half'], 'bfloat16': _ALL['bfloat16'],
                   'long': int64, 'int': int32, 'short': _ALIASES['short'], 'char': _ALL['int8'], 'byte': _ALL['uint8'],
                   'bool': bool_, 'cfloat': _ALIASES['cfloat'], 'cdouble': _ALIASES['cdouble']}.items():
    setattr(Tensor, _name, _caster(_dt))


def legacy_types():
    """torch.FloatTensor, torch.cuda.LongTensor, ..."""
    cpu, gpu = {}, {}
    for dt in _ALL.values():
        for table, on_gpu in ((cpu, False), (gpu, True)):
            def make(cls, *args, _dt=dt, _gpu=on_gpu):
                dev = 'cuda' if _gpu else 'cpu'
                if len(args) == 1 and not isinstance(args[0], (int, Size)):
                    return tensor(args[0], dtype=_dt, device=dev) if not isinstance(args[0], Tensor) else args[0].to(_dt)
                shape = args[0] if args and isinstance(args[0], Size) else args or (0,)
                return empty(*shape, dtype=_dt, device=dev)
            name = dt.legacy + 'Tensor'
            table[name] = _TensorMeta(name, (Tensor,), {'__new__': make, '_legacy': (dt, on_gpu),
                                                        '__module__': 'torch.cuda' if on_gpu else 'torch'})
    return cpu, gpu
