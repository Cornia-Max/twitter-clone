"""The corners of PyTorch that libraries import but a program on one browser never uses."""
import contextlib
import enum
import importlib.abc
import importlib.machinery
import sys
import types

#: Packages whose submodules may be missing. What is imported from them exists, and says so when it is used.
_OPEN = ('torch.distributed.', 'torch.nn.attention.', 'torch.fx', 'torch.export', 'torch.numa', 'torch.utils.', 'torch._dynamo',
         'torch.ao', 'torch.onnx', 'torch.quantization', 'torch.nn.parallel.', 'torch.multiprocessing.', 'torch.mps',
         'torch.xpu', 'torch.mtia', 'torch.npu', 'torch.accelerator', 'torch.overrides', 'torch.nested', 'torch.library',
         'torch.masked', 'torch.sparse', 'torch.distributions.', 'torch.package', 'torch._C', 'torch.backends.', 'torch.nn.intrinsic', 'torch.jit.', 'torch._custom_ops')


class _Missing(type):
    def __call__(cls, *args, **kwargs):
        if len(args) == 1 and not kwargs and isinstance(args[0], types.FunctionType):
            return args[0]  # Used as a decorator that would have told the compiler something.
        raise NotImplementedError(f'{cls.__module__}.{cls.__name__} is not part of the PyTorch that runs in this browser.')

    def __getitem__(cls, item):
        return cls  # In an annotation.

    def __getattr__(cls, name):
        if not name[:1].isupper():
            raise AttributeError(f'type object {cls.__name__!r} has no attribute {name!r}')
        member = _Missing(f'{cls.__name__}.{name}', (), {'__module__': cls.__module__})  # Of an enumeration.
        setattr(cls, name, member)
        return member


class Placement:
    """How a tensor would be spread over devices. Only named in tables here; nothing is ever spread."""

    def __init__(self, dim=None, **options):
        self.__dict__.update(options, dim=dim)

    def __repr__(self):
        return f'{type(self).__name__}({"" if self.dim is None else f"dim={self.dim}"})'

    def __eq__(self, other):
        return type(self) is type(other) and self.__dict__ == other.__dict__

    def __hash__(self):
        return hash((type(self), self.dim))

    def is_shard(self, dim=None):
        return isinstance(self, Shard) and dim in (None, self.dim)

    def is_replicate(self):
        return isinstance(self, Replicate)

    def is_partial(self):
        return isinstance(self, Partial)


class Replicate(Placement):
    pass


class Shard(Placement):
    pass


class _StridedShard(Shard):
    pass


class Partial(Placement):
    pass


_SMALL = {name: kind for name, kind in (('Placement', Placement), ('Replicate', Replicate), ('Shard', Shard),
                                        ('_StridedShard', _StridedShard), ('Partial', Partial))}


class Absent(types.ModuleType):
    __path__ = []

    def __getattr__(self, name):
        if name.startswith('__'):
            raise AttributeError(f'module {self.__name__!r} has no attribute {name!r}')
        value = _SMALL.get(name) or _Missing(name, (), {'__module__': self.__name__})
        setattr(self, name, value)
        return value


class Finder(importlib.abc.MetaPathFinder, importlib.abc.Loader):
    def find_spec(self, name, path=None, target=None):
        if name.startswith(_OPEN):
            return importlib.machinery.ModuleSpec(name, self, is_package=True)
        return None

    def create_module(self, spec):
        return Absent(spec.name)

    def exec_module(self, module):
        pass


# -- torch.utils._pytree: containers that libraries define themselves --------------------------------------------------------


def _extend_pytree(tree):
    known = {}
    flatten, unflatten = tree.tree_flatten, tree.tree_unflatten
    spec = tree.TreeSpec

    def register_pytree_node(cls, flatten_fn, unflatten_fn, *, serialized_type_name=None, **_):
        known[cls] = flatten_fn, unflatten_fn

    def tree_flatten(value, is_leaf=None):
        if type(value) not in known or is_leaf is not None and is_leaf(value):
            if not known or type(value) not in (dict, list, tuple):
                return flatten(value, is_leaf)
            # A plain container may hold registered ones.
            children = list(value.values()) if type(value) is dict else list(value)
            context = list(value) if type(value) is dict else None
            kind = type(value)
        else:
            children, context = known[type(value)][0](value)
            kind = type(value)
        leaves, specs = [], []
        for child in children:
            part, inner = tree_flatten(child, is_leaf)
            leaves += part
            specs.append(inner)
        return leaves, spec(kind, context, specs)

    def tree_unflatten(leaves, treespec):
        if isinstance(leaves, spec):
            leaves, treespec = treespec, leaves
        leaves = iter(leaves)

        def build(s):
            if s.type is None:
                return next(leaves)
            children = [build(c) for c in s.children_specs]
            if s.type in known:
                return known[s.type][1](children, s.context)
            if s.context is not None:
                return s.type(zip(s.context, children))
            return s.type(*children) if hasattr(s.type, '_fields') else s.type(children)
        return build(treespec)

    tree.register_pytree_node = tree._register_pytree_node = register_pytree_node
    tree.register_pytree_with_keys = lambda cls, flatten_fn, unflatten_fn, *_, **k: register_pytree_node(
        cls, flatten_fn, unflatten_fn)
    tree.tree_flatten, tree.tree_unflatten = tree_flatten, tree_unflatten
    tree._get_node_type = type
    # Only handed back to register_pytree_node.
    tree._dict_flatten_with_keys = tree._list_flatten_with_keys = tree._tuple_flatten_with_keys = None
    tree.SUPPORTED_NODES = known


# -- other devices, streams, operators -----------------------------------------------------------------------------------


def _device_module(name):
    """torch.xpu, torch.mps: known to every PyTorch, present on none of these machines."""
    module = types.ModuleType(f'torch.{name}')
    module.is_available = module.is_initialized = lambda: False
    module.device_count = lambda: 0
    module.empty_cache = module.synchronize = lambda *_: None
    module.manual_seed = module.manual_seed_all = lambda seed: None
    return module


def _accelerator(torch):
    module = types.ModuleType('torch.accelerator')
    cuda = torch.cuda
    module.is_available = cuda.is_available
    module.device_count = cuda.device_count
    module.current_accelerator = lambda check_available=False: torch.device('cuda') if cuda.is_available() else None
    module.current_device_index = module.current_device_idx = lambda: cuda.current_device() if cuda.is_available() else 0
    module.set_device_index = module.set_device_idx = cuda.set_device
    for name in ('synchronize', 'empty_cache', 'memory_allocated', 'max_memory_allocated', 'memory_reserved',
                 'max_memory_reserved', 'reset_peak_memory_stats', 'memory_stats'):
        setattr(module, name, getattr(cuda, name))
    return module


class _Operators:
    """torch.ops: libraries ask whether an operator exists; none of the optional ones do."""

    known = {}

    def __init__(self, path='torch.ops'):
        self.__dict__['_path'] = path

    def __getattr__(self, name):
        found = self.known.get(f'{self._path}.{name}')
        if found is not None:
            return found
        if name.startswith('__') or self._path != 'torch.ops':
            raise AttributeError(f"'_OpNamespace' '{self._path.rpartition('.')[2]}' object has no attribute '{name}'")
        return _Operators(f'{self._path}.{name}')

    def load_library(self, path):
        raise OSError(f'{path}: cannot open shared object file')


def _keep(op, function=None, /, **_):
    """torch.library.register_fake and its relatives: shapes and gradients follow from the function itself."""
    return function if function is not None else lambda f: f


class CustomOp:
    """torch.library.custom_op: the function itself. It is made of ordinary operators, which know their gradients."""

    def __init__(self, qualname, function):
        self._qualname, self._function = qualname, function
        _Operators.known['torch.ops.' + qualname.replace('::', '.')] = self

    def __call__(self, *args, **kwargs):
        return self._function(*args, **kwargs)

    def _keep(self, *args, **kwargs):
        return args[0] if args and callable(args[0]) else lambda function: function

    register_fake = register_kernel = register_autograd = register_vmap = register_torch_dispatch = _keep


def custom_op(qualname, func=None, /, **_):
    return CustomOp(qualname, func) if func is not None else lambda function: CustomOp(qualname, function)


def _set_optimizer_state(self, state):
    self.__dict__.update(state)
    for name in ('_optimizer_step_pre_hooks', '_optimizer_step_post_hooks'):
        self.__dict__.setdefault(name, {})
    self.defaults.setdefault('differentiable', False)


def _check(condition, message=None):
    if not condition:
        raise RuntimeError(message() if message else 'Expected cond to be True, but got False.')


def _parse_to(*args, **kwargs):
    """The arguments of Tensor.to(), sorted: device, dtype, non_blocking, memory_format."""
    import torch
    device, dtype, non_blocking = None, None, bool(kwargs.get('non_blocking'))
    for arg in (*args, kwargs.get('device'), kwargs.get('dtype'), kwargs.get('tensor'), kwargs.get('other')):
        if isinstance(arg, bool):
            non_blocking = arg
        elif isinstance(arg, torch.dtype):
            dtype = arg
        elif isinstance(arg, torch.Tensor):
            device, dtype = arg.device, arg.dtype
        elif arg is not None:
            device = torch.device(arg)
    return device, dtype, non_blocking, kwargs.get('memory_format')


def _make_subclass(cls, data, require_grad=False, **_):
    new = sys.modules['torch._tensor'].alias(data, cls)
    if require_grad:
        new._rg = True
    return new


class Stream:
    """A queue of work of its own. Kernels are already asynchronous here, so there is one queue."""

    def __init__(self, device=None, priority=0, **_):
        self.device = device

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        pass

    def wait_stream(self, stream):
        pass

    def wait_event(self, event):
        pass

    def synchronize(self):
        import torch
        if torch.cuda.is_available():
            torch.cuda.synchronize()

    def record_event(self, event=None):
        return event or Event()

    def query(self):
        return True


class Event:
    def __init__(self, *_, **__):
        pass

    def record(self, stream=None):
        pass

    def wait(self, stream=None):
        pass

    def query(self):
        return True

    synchronize = wait


def _functions(torch):
    """Functions defined in terms of what is there."""
    F = torch.nn.functional

    def baddbmm(input, batch1, batch2, *, beta=1, alpha=1, out=None):
        product = torch.bmm(batch1, batch2)
        product = product * alpha if alpha != 1 else product
        return product if beta == 0 else input * beta + product if beta != 1 else input + product

    def atleast_1d(*tensors):
        tensors = tensors[0] if len(tensors) == 1 and isinstance(tensors[0], (list, tuple)) else tensors
        out = tuple(t.reshape(1) if t.dim() == 0 else t for t in tensors)
        return out[0] if len(out) == 1 else out

    def nanstd(x, **options):
        keep = ~torch.isnan(x)
        return x[keep].std(**options)

    def logcumsumexp(x, dim):
        top = x.max(dim, keepdim=True).values
        return torch.log(torch.cumsum(torch.exp(x - top), dim)) + top

    def ldexp(x, other):
        return x * 2 ** other

    def embedding_bag(input, weight, offsets=None, mode='mean', per_sample_weights=None, padding_idx=None, **_):
        rows = F.embedding(input, weight)
        if per_sample_weights is not None:
            rows = rows * per_sample_weights.unsqueeze(-1)
        if input.dim() == 2:
            return {'mean': lambda: rows.mean(1), 'sum': lambda: rows.sum(1), 'max': lambda: rows.max(1).values}[mode]()
        ends = [*offsets.tolist()[1:], len(input)]
        parts = [rows[a:b] for a, b in zip(offsets.tolist(), ends)]
        empty = rows.new_zeros(rows.shape[-1])
        return torch.stack([empty if not len(p) else p.mean(0) if mode == 'mean' else p.sum(0) if mode == 'sum' else
                            p.max(0).values for p in parts])

    def svd_lowrank(A, q=6, niter=2, M=None):
        U, S, V = torch.linalg.svd(A if M is None else A - M, full_matrices=False)
        return U[..., :q], S[..., :q], V.mT[..., :q]

    return dict(baddbmm=baddbmm, atleast_1d=atleast_1d, nanstd=nanstd, logcumsumexp=logcumsumexp, ldexp=ldexp,
                svd_lowrank=svd_lowrank), dict(embedding_bag=embedding_bag)


def _constraints(torch):
    """torch.distributions.constraints: what the parameters of a distribution have to fulfil."""
    module = types.ModuleType('torch.distributions.constraints')

    def constraint(name, check, event_dim=0):
        setattr(module, name, types.SimpleNamespace(check=check, event_dim=event_dim, is_discrete=False,
                                                    __repr__=lambda: name))
    constraint('real', lambda x: x == x)
    constraint('positive', lambda x: x > 0)
    constraint('nonnegative', lambda x: x >= 0)
    constraint('unit_interval', lambda x: (x >= 0) & (x <= 1))
    constraint('simplex', lambda x: (x >= 0).all(-1) & ((x.sum(-1) - 1).abs() < 1e-6), 1)
    constraint('positive_definite', lambda x: (torch.linalg.eigvalsh(x) > 0).all(-1), 2)
    return module


def _checkpoint_policies(torch):
    """Selective checkpointing: which results are kept decides about memory only, so every policy recomputes everything."""
    policies = enum.Enum('CheckpointPolicy', ['MUST_SAVE', 'PREFER_SAVE', 'MUST_RECOMPUTE', 'PREFER_RECOMPUTE'], start=0)
    import torch.utils.checkpoint as checkpoint
    _missing(checkpoint, {
        'CheckpointPolicy': policies, 'SelectiveCheckpointContext': type('SelectiveCheckpointContext', (), {}),
        'create_selective_checkpoint_contexts': lambda policy_fn, allow_cache_entry_mutation=False: (
            contextlib.nullcontext(), contextlib.nullcontext()),
        'noop_context_fn': lambda: (contextlib.nullcontext(), contextlib.nullcontext()),
        'set_checkpoint_early_stop': lambda enable: contextlib.nullcontext()})


class SavedTensorsHooks:
    """Nothing is packed: this torch keeps what it saves for the backward pass where it is."""

    def __init__(self, pack_hook, unpack_hook):
        self.pack_hook, self.unpack_hook = pack_hook, unpack_hook

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        pass


def _custom_functions(torch):
    """
    torch.autograd.Function the way libraries use it: None among the results, no zeros for gradients that are missing when
    asked, gradients on the device they belong to.
    """
    from torch import _autograd
    from torch._tensor import Tensor, wrap
    from torch.autograd import function
    G, ABS, fill, apply = _autograd.G, _autograd.ABS, _autograd.fill, function.Function.apply.__func__

    def filled(node, buffer, create):
        return list(buffer) if getattr(node, 'materialize', True) is False else fill(node, buffer, create)

    def run(node, g, *_):
        many = g if node.nout > 1 else [g]
        create = any(isinstance(v, Tensor) for v in many)
        given = [v if v is None or isinstance(v, Tensor) else wrap(v, dt, dev)
                 for v, (_, dt, dev) in zip(many, node.meta['outs'])]
        slots = getattr(node, 'slots', None)
        if slots is not None:
            given = [None if i is None else given[i] for i in slots]
        before, G.grad = G.grad, create
        try:
            back = node.owner.backward if node.owner.backward is not function.Function.backward else node.owner.vjp
            result = back(node, *given)
        finally:
            G.grad = before
        result = result if isinstance(result, tuple) else (result,)
        if len(result) != len(node.places) and any(r is not None for r in result[len(node.places):]):
            raise RuntimeError(f'function {type(node).__name__} returned an incorrect number of gradients (expected '
                               f'{len(node.places)}, got {len(result)})')
        return tuple(None if value is None else value if create else ABS if value._abs else value._a
                     for place, value in zip(node.places, result) if place)

    def apply_any(cls, *args):
        result = apply(cls, *args)
        if isinstance(result, tuple) and any(r is None for r in result):
            node = next((r._fn for r in result if isinstance(r, Tensor) and type(r._fn) is cls._backward_cls), None)
            if node is not None:
                count = iter(range(len(result)))
                node.slots = [next(count) if isinstance(r, Tensor) else None for r in result]
        return result
    _autograd.fill, function._run = filled, run
    function.Function.apply = classmethod(apply_any)


def _buffers(torch):
    """`self.x = nn.Buffer(..., persistent=False)` stays out of the state dict."""
    Module, Buffer = torch.nn.Module, torch.nn.Buffer
    assign = Module.__setattr__

    def __setattr__(self, name, value):
        assign(self, name, value)
        if type(value) is Buffer:
            (self._non_persistent_buffers_set.discard if value.persistent else self._non_persistent_buffers_set.add)(name)
    Module.__setattr__ = __setattr__


def _attention(torch):
    """Rows whose keys are all masked, the padding of a batch, attend to nothing and give zeros."""
    F = torch.nn.functional
    plain = F.scaled_dot_product_attention

    def scaled_dot_product_attention(query, key, value, attn_mask=None, dropout_p=0.0, is_causal=False, *, scale=None,
                                     enable_gqa=False):
        empty = None
        if attn_mask is not None and not (attn_mask._abs or query._abs):
            hidden = ~attn_mask if attn_mask.dtype is torch.bool else attn_mask == float('-inf')
            empty = hidden.all(-1, keepdim=True)
            if empty.any():
                attn_mask = attn_mask | empty if attn_mask.dtype is torch.bool else attn_mask.masked_fill(empty, 0.0)
            else:
                empty = None
        out = plain(query, key, value, attn_mask, dropout_p, is_causal, scale=scale, enable_gqa=enable_gqa)
        return out if empty is None else out.masked_fill(empty, 0.0)
    F.scaled_dot_product_attention = scaled_dot_product_attention


def _missing(owner, values):
    for name, value in values.items():
        if not hasattr(owner, name):
            setattr(owner, name, value)


def _no_extra_state(self, *_):
    raise RuntimeError('Reached a code path in Module.get_extra_state() that should never be called.')


def adjust(torch):
    import torch.distributed.fsdp  # noqa: F401
    import torch.utils._pytree
    _extend_pytree(torch.utils._pytree)
    if not any(isinstance(f, Finder) for f in sys.meta_path):
        sys.meta_path.append(Finder())
    general, functional = _functions(torch)
    _missing(torch.nn.functional, functional)
    _missing(torch, general | {
        'accelerator': _accelerator(torch), 'xpu': _device_module('xpu'), 'mps': _device_module('mps'), 'Stream': Stream,
        'Event': Event, 'ops': _Operators(), 'classes': _Operators('torch.classes'),
        'get_device_module': lambda device=None: torch.cuda if torch.cuda.is_available() else types.ModuleType('torch.cpu'),
        'set_deterministic_debug_mode': lambda mode: None, 'get_deterministic_debug_mode': lambda: 0})
    for name in ('float8_e5m2', 'float8_e4m3fnuz', 'float8_e5m2fnuz', 'float8_e8m0fnu', 'float4_e2m1fn_x2'):
        _missing(torch, {name: torch._dtypes.dtype(name, 'float32', 1, 2, 0, name.capitalize(), True)})
    for size in range(1, 8):
        _missing(torch, {f'{sign}int{size}': torch._dtypes.dtype(f'{sign}int{size}', f'{sign}int8', 1, 1, 0,
                                                                 f'{sign.upper()}Int{size}') for sign in ('', 'u')})
    _missing(torch.distributions, {'constraints': _constraints(torch)})
    torch.distributions.__path__ = []
    for name in ('normal', 'log_normal', 'uniform', 'exponential', 'bernoulli', 'categorical', 'independent',
                 'multivariate_normal', 'distribution', 'kl'):
        sys.modules.setdefault(f'torch.distributions.{name}', torch.distributions)
    for name in ('accelerator', 'xpu', 'mps'):
        sys.modules.setdefault(f'torch.{name}', getattr(torch, name))
    _missing(torch.cuda, {'Stream': Stream, 'Event': Event, 'stream': lambda s: s or Stream(),
                          'current_stream': lambda device=None: Stream(device),
                          'default_stream': lambda device=None: Stream(device)})
    never = {name: lambda: False for name in ('is_exporting', 'is_compiling', 'is_dynamo_compiling')}
    _missing(torch.compiler, never | {'cudagraph_mark_step_begin': lambda: None})
    _missing(torch.nn.Module, {'get_extra_state': _no_extra_state, 'set_extra_state': _no_extra_state})
    _missing(sys.modules['torch.nn.modules.module'], {'_EXTRA_STATE_KEY_SUFFIX': '_extra_state'})
    for name in ('utils.hooks', 'distributed.tensor', 'distributed.device_mesh', 'distributed.checkpoint',
                 'nn.attention.flex_attention', 'fx', 'export', '_dynamo', 'library', '_C'):
        __import__(f'torch.{name}')
        parent, _, leaf = f'torch.{name}'.rpartition('.')
        setattr(sys.modules[parent], leaf, sys.modules[f'torch.{name}'])
    __import__('torch._dynamo.eval_frame')
    frame = torch._dynamo.eval_frame = sys.modules['torch._dynamo.eval_frame']
    frame.OptimizedModule = torch.compiler.OptimizedModule
    dispatch = __import__('torch.utils._python_dispatch', fromlist=['_python_dispatch'])
    dispatch.is_traceable_wrapper_subclass = lambda value: False
    library = sys.modules['torch.library']
    library.custom_op = custom_op
    library.register_fake = library.register_autograd = library.register_kernel = library.register_vmap = _keep
    sys.modules['torch.utils.hooks'].RemovableHandle = sys.modules['torch.nn.modules.module'].RemovableHandle
    _missing(torch.utils.data.RandomSampler, {'_num_samples': property(lambda self: self._n)})
    # Wrappers of an optimizer do not call its constructor.
    _missing(torch.optim.Optimizer, {'_optimizer_step_pre_hooks': {}, '_optimizer_step_post_hooks': {}})
    _checkpoint_policies(torch)
    import torch.autograd.graph
    torch.autograd.graph.saved_tensors_hooks = SavedTensorsHooks
    torch._C._get_privateuse1_backend_name = lambda: 'privateuseone'
    torch._check, torch._check_is_size = _check, lambda i, message=None, *, max=None: None
    triton = types.ModuleType('torch.utils._triton')
    triton.has_triton = triton.has_triton_package = triton.has_triton_tma = triton.has_triton_tma_device = lambda *_: False
    sys.modules[triton.__name__] = torch.utils._triton = triton
    torch.optim.Optimizer.__setstate__ = _set_optimizer_state
    torch._C._nn = types.SimpleNamespace(_parse_to=_parse_to)
    torch._C._has_xpu = False
    torch._C._get_tracing_state = lambda: None
    torch._C._log_api_usage_once = lambda event: None
    torch._C.DisableTorchFunctionSubclass = contextlib.nullcontext
    torch.fx.wrap = lambda function: function
    torch.jit.__path__ = []
    torch._shape_as_tensor = lambda x: torch.tensor(list(x.shape))
    __import__('torch._dynamo.utils')
    sys.modules['torch._dynamo.utils'].is_compile_supported = lambda device: False
    _custom_functions(torch)
    addmm = torch.addmm

    def addmm_any(input, mat1, mat2, *, beta=1, alpha=1, out_dtype=None, out=None):
        if out_dtype is not None:
            mat1, mat2 = mat1.to(out_dtype), mat2.to(out_dtype)
        result = addmm(input, mat1, mat2, beta=beta, alpha=alpha)
        return result if out is None else out.copy_(result)
    torch.addmm = addmm_any
    _buffers(torch)
    _attention(torch)
    torch.Tensor._make_subclass = staticmethod(_make_subclass)
    from _stack import unknown
    unknown.teach(torch)
