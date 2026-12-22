import itertools
from collections import OrderedDict, namedtuple

import torch
from ... import _abstract
from ..._autograd import G
from ..._dtypes import as_device, as_dtype
from ..._tensor import Tensor, abstract, alias
from ..parameter import Buffer, Parameter

_ids = itertools.count()


class _IncompatibleKeys(namedtuple('IncompatibleKeys', ['missing_keys', 'unexpected_keys'])):
    __slots__ = ()

    def __repr__(self):
        if not self.missing_keys and not self.unexpected_keys:
            return '<All keys matched successfully>'
        return super().__repr__()

    __str__ = __repr__


class RemovableHandle:
    def __init__(self, hooks):
        self.id, self.hooks = next(_ids), hooks

    def remove(self):
        self.hooks.pop(self.id, None)

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.remove()


def _addindent(text, spaces):
    lines = text.split('\n')
    return '\n'.join([lines[0]] + [spaces * ' ' + line for line in lines[1:]])


_global_forward_hooks = OrderedDict()
_global_forward_pre_hooks = OrderedDict()


class Module:
    dump_patches = False
    training: bool
    call_super_init = False
    _version = 1
    _compiled_call = None

    def __init__(self, *args, **kwargs):
        own = object.__setattr__
        own(self, 'training', True)
        own(self, '_parameters', {})
        own(self, '_buffers', {})
        own(self, '_non_persistent_buffers_set', set())
        own(self, '_modules', {})
        own(self, '_hooked', False)
        own(self, '_forward_hooks', OrderedDict())
        own(self, '_forward_pre_hooks', OrderedDict())
        own(self, '_forward_hooks_with_kwargs', set())
        own(self, '_forward_pre_hooks_with_kwargs', set())
        own(self, '_backward_hooks', OrderedDict())
        own(self, '_state_dict_hooks', OrderedDict())
        own(self, '_load_state_dict_pre_hooks', OrderedDict())
        own(self, '_load_state_dict_post_hooks', OrderedDict())

    def forward(self, *args, **kwargs):
        raise NotImplementedError(f'Module [{type(self).__name__}] is missing the required "forward" function')

    # -- calling ---------------------------------------------------------------------------------------------------------
    def _call_impl(self, *args, **kwargs):
        if self._compiled_call is not None:
            return self._compiled_call(*args, **kwargs)
        return self._enter_call(args, kwargs)

    __call__ = _call_impl

    def _enter_call(self, args, kwargs):
        if G.depth:
            if not self._hooked and not _global_forward_hooks:
                return self.forward(*args, **kwargs)
            return self._call_with_hooks(args, kwargs)
        G.depth = 1
        try:
            _abstract.enter(self, args, kwargs)
            if self._hooked or _global_forward_hooks:
                return self._call_with_hooks(args, kwargs)
            return self.forward(*args, **kwargs)
        finally:
            G.depth = 0

    def _call_with_hooks(self, args, kwargs):
        for key, hook in [*_global_forward_pre_hooks.items(), *self._forward_pre_hooks.items()]:
            if key in self._forward_pre_hooks_with_kwargs:
                new = hook(self, args, kwargs)
                if new is not None:
                    args, kwargs = new
            else:
                new = hook(self, args)
                if new is not None:
                    args = new if isinstance(new, tuple) else (new,)
        result = self.forward(*args, **kwargs)
        for key, hook in [*_global_forward_hooks.items(), *self._forward_hooks.items()]:
            new = hook(self, args, kwargs, result) if key in self._forward_hooks_with_kwargs else hook(self, args, result)
            if new is not None:
                result = new
        if self._backward_hooks:
            first = result if isinstance(result, Tensor) else next(
                (r for r in (result.values() if isinstance(result, dict) else result) if isinstance(r, Tensor)), None)
            if first is not None and first._fn is not None:
                self._watch_backward(args, first)
        return result

    def _watch_backward(self, args, result):
        source = next((a for a in args if isinstance(a, Tensor) and a.requires_grad), None)
        seen = {}

        def leaving(g):
            seen['out'] = g
            if source is None:
                return finish(None)

        def finish(g):
            for hook in list(self._backward_hooks.values()):
                new = hook(self, (g,), (seen.get('out'),))
                if new is not None:
                    return new[0] if isinstance(new, tuple) else new
        result.register_hook(leaving)
        if source is not None:
            source.register_hook(finish)

    def register_forward_hook(self, hook, *, prepend=False, with_kwargs=False, always_call=False):
        handle = RemovableHandle(self._forward_hooks)
        self._forward_hooks[handle.id] = hook
        object.__setattr__(self, '_hooked', True)
        if with_kwargs:
            self._forward_hooks_with_kwargs.add(handle.id)
        if prepend:
            self._forward_hooks.move_to_end(handle.id, last=False)
        return handle

    def register_forward_pre_hook(self, hook, *, prepend=False, with_kwargs=False):
        handle = RemovableHandle(self._forward_pre_hooks)
        self._forward_pre_hooks[handle.id] = hook
        object.__setattr__(self, '_hooked', True)
        if with_kwargs:
            self._forward_pre_hooks_with_kwargs.add(handle.id)
        if prepend:
            self._forward_pre_hooks.move_to_end(handle.id, last=False)
        return handle

    def register_full_backward_hook(self, hook, prepend=False):
        handle = RemovableHandle(self._backward_hooks)
        self._backward_hooks[handle.id] = hook
        object.__setattr__(self, '_hooked', True)
        return handle

    register_backward_hook = register_full_backward_hook

    def compile(self, *args, **kwargs):
        from ...compiler import compile_module
        compile_module(self)

    # -- registration ----------------------------------------------------------------------------------------------------
    def register_parameter(self, name, param):
        if '_parameters' not in self.__dict__:
            raise AttributeError('cannot assign parameter before Module.__init__() call')
        if not isinstance(name, str):
            raise TypeError(f'parameter name should be a string. Got {torch.typename(name)}')
        if '.' in name:
            raise KeyError('parameter name can\'t contain "."')
        if hasattr(self, name) and name not in self._parameters:
            raise KeyError(f"attribute '{name}' already exists")
        if param is not None and not isinstance(param, Parameter):
            raise TypeError(f"cannot assign '{torch.typename(param)}' object to parameter '{name}' "
                            '(torch.nn.Parameter or None required)')
        self._parameters[name] = param

    def register_buffer(self, name, tensor, persistent=True):
        if '_buffers' not in self.__dict__:
            raise AttributeError('cannot assign buffer before Module.__init__() call')
        if hasattr(self, name) and name not in self._buffers:
            raise KeyError(f"attribute '{name}' already exists")
        if tensor is not None and not isinstance(tensor, Tensor):
            raise TypeError(f"cannot assign '{torch.typename(tensor)}' object to buffer '{name}' "
                            '(torch Tensor or None required)')
        self._buffers[name] = tensor
        if persistent:
            self._non_persistent_buffers_set.discard(name)
        else:
            self._non_persistent_buffers_set.add(name)

    def add_module(self, name, module):
        if not isinstance(module, Module) and module is not None:
            raise TypeError(f'{torch.typename(module)} is not a Module subclass')
        if hasattr(self, name) and name not in self._modules:
            raise KeyError(f"attribute '{name}' already exists")
        if '.' in name:
            raise KeyError(f'module name can\'t contain ".", got: {name}')
        self._modules[name] = module

    register_module = add_module

    def __getattr__(self, name):
        own = self.__dict__
        for table in ('_parameters', '_buffers', '_modules'):
            if table in own and name in own[table]:
                return own[table][name]
        raise AttributeError(f"'{type(self).__name__}' object has no attribute '{name}'")

    def __setattr__(self, name, value):
        own = self.__dict__
        if isinstance(value, Parameter):
            if '_parameters' not in own:
                raise AttributeError('cannot assign parameters before Module.__init__() call')
            for table in (own, own['_buffers'], own['_modules']):
                table.pop(name, None)
            own['_parameters'][name] = value
            own.pop('_mw', None)
        elif isinstance(value, Module):
            if '_modules' not in own:
                raise AttributeError('cannot assign module before Module.__init__() call')
            for table in (own, own['_buffers'], own['_parameters']):
                table.pop(name, None)
            own['_modules'][name] = value
        elif '_parameters' in own and name in own['_parameters']:
            if value is not None:
                raise TypeError(f"cannot assign '{torch.typename(value)}' as parameter '{name}' (torch.nn.Parameter or None "
                                'expected)')
            own['_parameters'][name] = None
        elif '_modules' in own and name in own['_modules']:
            if value is not None:
                raise TypeError(f"cannot assign '{torch.typename(value)}' as child module '{name}' (torch.nn.Module or None "
                                'expected)')
            own['_modules'][name] = None
        elif isinstance(value, Buffer) or '_buffers' in own and name in own['_buffers']:
            if value is not None and not isinstance(value, Tensor):
                raise TypeError(f"cannot assign '{torch.typename(value)}' as buffer '{name}' (torch.nn.Buffer, torch.Tensor "
                                'or None expected)')
            own['_buffers'][name] = value
        else:
            object.__setattr__(self, name, value)

    def __delattr__(self, name):
        for table in (self._parameters, self._buffers, self._modules):
            if name in table:
                del table[name]
                return
        object.__delattr__(self, name)

    def __dir__(self):
        keys = set(dir(type(self))) | set(self.__dict__) | set(self._parameters) | set(self._modules) | set(self._buffers)
        return sorted(k for k in keys if not k[:1].isdigit())

    # -- walking ---------------------------------------------------------------------------------------------------------
    def named_modules(self, memo=None, prefix='', remove_duplicate=True):
        memo = set() if memo is None else memo
        if self not in memo:
            if remove_duplicate:
                memo.add(self)
            yield prefix, self
            for name, module in self._modules.items():
                if module is not None:
                    yield from module.named_modules(memo, prefix + ('.' if prefix else '') + name, remove_duplicate)

    def modules(self):
        for _, module in self.named_modules():
            yield module

    def named_children(self):
        memo = set()
        for name, module in self._modules.items():
            if module is not None and module not in memo:
                memo.add(module)
                yield name, module

    def children(self):
        for _, module in self.named_children():
            yield module

    def _named(self, table, prefix, recurse, remove_duplicate=True):
        memo = set()
        pairs = self.named_modules(prefix=prefix, remove_duplicate=remove_duplicate) if recurse else [(prefix, self)]
        for path, module in pairs:
            for name, value in getattr(module, table).items():
                if value is None or id(value) in memo:
                    continue
                if remove_duplicate:
                    memo.add(id(value))
                yield path + ('.' if path else '') + name, value

    def named_parameters(self, prefix='', recurse=True, remove_duplicate=True):
        yield from self._named('_parameters', prefix, recurse, remove_duplicate)

    def parameters(self, recurse=True):
        for _, param in self._named('_parameters', '', recurse):
            yield param

    def named_buffers(self, prefix='', recurse=True, remove_duplicate=True):
        yield from self._named('_buffers', prefix, recurse, remove_duplicate)

    def buffers(self, recurse=True):
        for _, buffer in self._named('_buffers', '', recurse):
            yield buffer

    def get_submodule(self, target):
        module = self
        for part in target.split('.') if target else []:
            if not hasattr(module, part):
                raise AttributeError(f'{type(module).__name__} has no attribute `{part}`')
            module = getattr(module, part)
            if not isinstance(module, Module):
                raise AttributeError(f'`{part}` is not an nn.Module')
        return module

    def set_submodule(self, target, module, strict=False):
        path, _, name = target.rpartition('.')
        setattr(self.get_submodule(path), name, module)

    def get_parameter(self, target):
        path, _, name = target.rpartition('.')
        return getattr(self.get_submodule(path), name)

    get_buffer = get_parameter

    def apply(self, fn):
        for module in self.children():
            module.apply(fn)
        fn(self)
        return self

    # -- moving and casting ------------------------------------------------------------------------------------------------
    def _apply(self, fn, recurse=True):
        for module in self.children():
            module._apply(fn)
        self.__dict__.pop('_mw', None)
        for table in (self._parameters, self._buffers):
            for key, value in table.items():
                if value is None:
                    continue
                with torch.no_grad():
                    new = fn(value)
                    if new is not value:
                        value.data = new
                    if value.grad is not None:
                        value.grad = fn(value.grad)
        return self

    def to(self, *args, **kwargs):
        device, dtype, non_blocking, memory_format = None, None, False, kwargs.get('memory_format')
        for arg in list(args) + [kwargs.get('device'), kwargs.get('dtype'), kwargs.get('tensor')]:
            if arg is None or isinstance(arg, bool):
                continue
            if isinstance(arg, torch.dtype):
                dtype = arg
            elif isinstance(arg, Tensor):
                device, dtype = arg.device, arg.dtype
            else:
                device = as_device(arg)
        if dtype is not None and dtype.kind < 2:
            raise TypeError(f'nn.Module.to only accepts floating point or complex dtypes, but got desired dtype={dtype}')

        def convert(t):
            if t._abs and t.device.type == 'meta' and device is not None and device.type != 'meta':
                raise NotImplementedError('Cannot copy out of meta tensor; no data! Please use torch.nn.Module.to_empty() '
                                          'instead of torch.nn.Module.to() when moving module from meta to a different device.')
            return t.to(device=device, dtype=dtype if t.dtype.kind >= 2 else None)
        return self._apply(convert)

    def to_empty(self, *, device, recurse=True):
        return self._apply(lambda t: torch.empty_like(t, device=device))

    def cuda(self, device=None):
        return self.to('cuda' if device is None else device)

    def cpu(self):
        return self.to('cpu')

    def type(self, dst_type):
        return self._apply(lambda t: t.type(dst_type))

    def _cast(self, dtype):
        return self._apply(lambda t: t.to(dtype) if t.dtype.kind >= 2 else t)

    def float(self):
        return self._cast(torch.float32)

    def double(self):
        return self._cast(torch.float64)

    def half(self):
        return self._cast(torch.float16)

    def bfloat16(self):
        return self._cast(torch.bfloat16)

    def share_memory(self):
        return self

    # -- modes -------------------------------------------------------------------------------------------------------------
    def train(self, mode=True):
        if not isinstance(mode, bool):
            raise ValueError('training mode is expected to be boolean')
        self.training = mode
        for module in self.children():
            module.train(mode)
        return self

    def eval(self):
        return self.train(False)

    def requires_grad_(self, requires_grad=True):
        for p in self.parameters():
            p.requires_grad_(requires_grad)
        return self

    def zero_grad(self, set_to_none=True):
        for p in self.parameters():
            if p.grad is not None:
                if set_to_none:
                    p.grad = None
                else:
                    p.grad = p.grad.detach().zero_()

    # -- state --------------------------------------------------------------------------------------------------------------
    def _save_to_state_dict(self, destination, prefix, keep_vars):
        for name, param in self._parameters.items():
            if param is not None:
                destination[prefix + name] = param if keep_vars else param.detach()
        for name, buffer in self._buffers.items():
            if buffer is not None and name not in self._non_persistent_buffers_set:
                destination[prefix + name] = buffer if keep_vars else buffer.detach()

    def state_dict(self, *args, destination=None, prefix='', keep_vars=False):
        if destination is None:
            destination = OrderedDict()
            destination._metadata = OrderedDict()
        self._save_to_state_dict(destination, prefix, keep_vars)
        for name, module in self._modules.items():
            if module is not None:
                module.state_dict(destination=destination, prefix=prefix + name + '.', keep_vars=keep_vars)
        for hook in self._state_dict_hooks.values():
            result = hook(self, destination, prefix, {})
            if result is not None:
                destination = result
        return destination

    def _register_state_dict_hook(self, hook):
        handle = RemovableHandle(self._state_dict_hooks)
        self._state_dict_hooks[handle.id] = hook
        return handle

    register_state_dict_post_hook = _register_state_dict_hook

    def _register_load_state_dict_pre_hook(self, hook, with_module=False):
        handle = RemovableHandle(self._load_state_dict_pre_hooks)
        self._load_state_dict_pre_hooks[handle.id] = hook
        return handle

    def register_load_state_dict_post_hook(self, hook):
        handle = RemovableHandle(self._load_state_dict_post_hooks)
        self._load_state_dict_post_hooks[handle.id] = hook
        return handle

    def _load_from_state_dict(self, state_dict, prefix, local_metadata, strict, missing_keys, unexpected_keys, error_msgs):
        for hook in self._load_state_dict_pre_hooks.values():
            hook(state_dict, prefix, local_metadata, strict, missing_keys, unexpected_keys, error_msgs)
        assign = local_metadata.get('assign_to_params_buffers', False)
        own = {**self._parameters, **{k: v for k, v in self._buffers.items() if k not in self._non_persistent_buffers_set}}
        for name, target in own.items():
            key = prefix + name
            if target is None:
                continue
            if key not in state_dict:
                missing_keys.append(key)
                continue
            source = state_dict[key]
            if not isinstance(source, Tensor):
                error_msgs.append(f'While copying the parameter named "{key}", expected torch.Tensor or Tensor-like object '
                                  f'from checkpoint but received {type(source)}')
                continue
            if source._s != target._s:
                if not source._s and target._s == (1,):
                    source = source.reshape(1)
                else:
                    error_msgs.append(f'size mismatch for {key}: copying a param with shape {source.shape} from checkpoint, '
                                      f'the shape in current model is {target.shape}.')
                    continue
            with torch.no_grad():
                if assign:
                    setattr(self, name, Parameter(source, target._rg) if isinstance(target, Parameter) else source)
                else:
                    target.copy_(source)
        for key in state_dict:
            if key.startswith(prefix):
                rest = key[len(prefix):].split('.', 1)
                if len(rest) == 1 and rest[0] not in own and rest[0] not in self._modules or \
                        len(rest) > 1 and rest[0] not in self._modules:
                    unexpected_keys.append(key)

    def load_state_dict(self, state_dict, strict=True, assign=False):
        if not hasattr(state_dict, 'items'):
            raise TypeError(f'Expected state_dict to be dict-like, got {type(state_dict)}.')
        missing, unexpected, errors = [], [], []
        table = OrderedDict(state_dict)

        def load(module, prefix=''):
            module.__dict__.pop('_mw', None)
            module._load_from_state_dict(table, prefix, {'assign_to_params_buffers': assign}, True, missing, unexpected,
                                         errors)
            for name, child in module._modules.items():
                if child is not None:
                    load(child, prefix + name + '.')
            for hook in module._load_state_dict_post_hooks.values():
                hook(module, _IncompatibleKeys(missing, unexpected))
        load(self)
        if strict:
            if unexpected:
                errors.insert(0, 'Unexpected key(s) in state_dict: {}. '.format(', '.join(f'"{k}"' for k in unexpected)))
            if missing:
                errors.insert(0, 'Missing key(s) in state_dict: {}. '.format(', '.join(f'"{k}"' for k in missing)))
        if errors:
            raise RuntimeError('Error(s) in loading state_dict for {}:\n\t{}'.format(type(self).__name__, '\n\t'.join(errors)))
        return _IncompatibleKeys(missing, unexpected)

    def __getstate__(self):
        state = self.__dict__.copy()
        state.pop('_mw', None)
        return state

    def __setstate__(self, state):
        self.__dict__.update(state)

    # -- printing ----------------------------------------------------------------------------------------------------------------
    def _get_name(self):
        return type(self).__name__

    def extra_repr(self):
        return ''

    def __repr__(self):
        extra = self.extra_repr()
        extra_lines = extra.split('\n') if extra else []
        child_lines = [f'({key}): ' + _addindent(repr(module), 2) for key, module in self._modules.items()]
        lines = extra_lines + child_lines
        text = self._get_name() + '('
        if lines:
            if len(extra_lines) == 1 and not child_lines:
                text += extra_lines[0]
            else:
                text += '\n  ' + '\n  '.join(lines) + '\n'
        return text + ')'
