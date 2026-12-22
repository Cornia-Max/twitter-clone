"""Parametrizations: a parameter computed from others every time it is read."""
import torch

from ..modules.container import ModuleDict, ModuleList
from ..modules.module import Module
from ..parameter import Parameter


class ParametrizationList(ModuleList):
    def __init__(self, modules, original, unsafe=False):
        super().__init__(modules)
        self.unsafe = unsafe
        with torch.no_grad():
            value = original
            for module in reversed(list(self)):
                if hasattr(module, 'right_inverse'):
                    value = module.right_inverse(value)
        self.is_tensor = isinstance(value, torch.Tensor)
        if self.is_tensor:
            self.original = Parameter(value.detach(), original.requires_grad)
        else:
            self.ntensors = len(value)
            for i, part in enumerate(value):
                self.register_parameter(f'original{i}', Parameter(part.detach(), original.requires_grad))

    def forward(self):
        chain = list(self)
        value = chain[0](self.original) if self.is_tensor else chain[0](
            *(getattr(self, f'original{i}') for i in range(self.ntensors)))
        for module in chain[1:]:
            value = module(value)
        return value


def register_parametrization(module, tensor_name, parametrization, *, unsafe=False):
    parametrization.train(module.training)
    if is_parametrized(module, tensor_name):
        module.parametrizations[tensor_name].append(parametrization)
        return module
    if tensor_name not in module._parameters and tensor_name not in module._buffers:
        raise ValueError(f"Module '{module}' does not have a parameter, a buffer, or a parametrized element with name "
                         f"'{tensor_name}'")
    original = getattr(module, tensor_name)
    if not is_parametrized(module):
        base = type(module)
        module.__class__ = type(f'Parametrized{base.__name__}', (base,), {'_plain': base, '__module__': base.__module__})
        module.parametrizations = ModuleDict()
    module._parameters.pop(tensor_name, None)
    module._buffers.pop(tensor_name, None)
    module.parametrizations[tensor_name] = ParametrizationList([parametrization], original, unsafe)
    setattr(type(module), tensor_name, property(lambda self: self.parametrizations[tensor_name]()))
    return module


def is_parametrized(module, tensor_name=None):
    known = module._modules.get('parametrizations')
    return known is not None and (len(known) > 0 if tensor_name is None else tensor_name in known)


def remove_parametrizations(module, tensor_name, leave_parametrized=True):
    if not is_parametrized(module, tensor_name):
        raise ValueError(f'Module {module} does not have a parametrization on {tensor_name}')
    chain = module.parametrizations[tensor_name]
    with torch.no_grad():
        value = chain().detach() if leave_parametrized else chain.original.detach()
    delattr(type(module), tensor_name)
    del module.parametrizations._modules[tensor_name]
    module.register_parameter(tensor_name, Parameter(value))
    if not len(module.parametrizations):
        del module._modules['parametrizations']
        module.__class__ = type(module)._plain
    return module


def type_before_parametrizations(module):
    return type(module)._plain if is_parametrized(module) else type(module)
