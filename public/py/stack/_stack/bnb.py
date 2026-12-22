"""
bitsandbytes: its own Python code, with the kernels it has in compiled form written in numpy. Weights that exist are
quantized to exactly the bytes the library produces; described ones get the shape and size of the result.
"""
import sys
import types

import numpy as np

import torch
from torch import _abstract
from _stack import operators, unknown

_codes = {}
#: Numbers worked on at a time.
CHUNK = 1 << 22


def _code(quant_type):
    if quant_type not in _codes:
        from bitsandbytes.functional import get_4bit_type
        _codes[quant_type] = np.array(get_4bit_type(quant_type, device='cpu')._a, np.float32)
    return _codes[quant_type]


class _Library:
    """Stands where the shared object is loaded. Everything that would call into it has a kernel below."""
    compiled_with_cuda = True

    def __getattr__(self, name):
        def missing(*_):
            raise NotImplementedError(f'[mirrorworld] {name} of bitsandbytes has no counterpart here.')
        return missing


def prepare():
    """Runs before the package is imported."""
    operators.install()
    stub = types.ModuleType('bitsandbytes.cextension')
    stub.lib, stub.BNB_BACKEND, stub.HIP_ENVIRONMENT, stub.ROCM_GPU_ARCH = _Library(), 'CUDA', False, 'unknown'
    stub.ROCM_WARP_SIZE_64, stub.ErrorHandlerMockBNBNativeLibrary = False, _Library
    stub.get_cuda_bnb_library_path = lambda specs: f'libbitsandbytes_cuda{specs.cuda_version_string}.so'
    sys.modules[stub.__name__] = stub
    for backend in ('cuda', 'cpu'):
        name = f'bitsandbytes.backends.{backend}.ops'
        sys.modules[name] = types.ModuleType(name)


def _array(t):
    return t.detach()._a


def _new(array, dtype, device):
    return torch._tensor.wrap(array, dtype, device)


def _scales(flat, blocksize):
    whole = len(flat) // blocksize * blocksize
    parts = [np.abs(flat[:whole]).reshape(-1, blocksize).max(1)]
    if whole < len(flat):
        parts.append(np.abs(flat[whole:]).max(keepdims=True))
    return np.concatenate(parts).astype(np.float32)


def _scaled(flat, scales, blocksize):
    return np.clip(flat * np.repeat(1 / np.maximum(scales, 1e-38), blocksize)[:len(flat)], -1, 1)


def quantize_4bit(A, blocksize, quant_type, quant_storage):
    code = _code(quant_type)
    order = np.argsort(code, kind='stable')
    bounds = (code[order[:-1]] + code[order[1:]]) / 2
    flat = _array(A).reshape(-1)
    packed, scales = np.empty((len(flat) + 1) // 2, np.uint8), []
    for at in range(0, len(flat), CHUNK):
        part = flat[at:at + CHUNK].astype(np.float32, copy=False)
        scales.append(_scales(part, blocksize))
        q = order[np.searchsorted(bounds, _scaled(part, scales[-1], blocksize), side='left')].astype(np.uint8)
        if len(q) % 2:
            q = np.append(q, np.uint8(order[np.searchsorted(bounds, 0.0)]))
        packed[at // 2:at // 2 + len(q) // 2] = q[::2] << 4 | q[1::2]
    size = quant_storage.itemsize
    out = _new(np.pad(packed, (0, -len(packed) % size)), torch.uint8, A.device)
    if quant_storage is not torch.uint8:
        out = out.view(quant_storage)
    return out.unsqueeze(1), _new(np.concatenate(scales), torch.float32, A.device)


def dequantize_4bit(A, absmax, blocksize, quant_type, shape, dtype):
    if A.dtype is not torch.uint8:
        A = A.view(torch.uint8)
    code = _code(quant_type)
    pairs = np.stack([np.repeat(code, 16), np.tile(code, 16)], 1)
    packed, scales = _array(A).reshape(-1), _array(absmax).reshape(-1)
    n = int(np.prod(shape))
    out = np.empty(n, np.float32)
    for at in range(0, n, CHUNK):
        end = min(n, at + CHUNK)
        part = pairs[packed[at // 2:(end + 1) // 2]].reshape(-1)[:end - at]
        whole = len(part) // blocksize * blocksize
        first = at // blocksize
        part[:whole].reshape(-1, blocksize)[...] *= scales[first:first + whole // blocksize, None]
        part[whole:] *= scales[first + whole // blocksize:first + whole // blocksize + 1]
        out[at:end] = part
    return _new(out.reshape(tuple(shape)), torch.float32, A.device).to(dtype)


def optimizer_update_8bit_blockwise(name, g, p, state1, state2, beta1, beta2, beta3, alpha, eps, step, lr, qmap1, qmap2, absmax1,
                                    absmax2, weight_decay=0.0, gnorm_scale=1.0, skip_zeros=False):
    """The optimizers whose moments are kept in 8 bits, block by block."""
    grad = _array(g).reshape(-1) * np.float32(gnorm_scale)
    values = _array(p).reshape(-1).astype(np.float32)

    def read(state, scales, code):
        flat = _array(state).reshape(-1)
        return _array(code)[flat] * np.repeat(_array(scales).reshape(-1), 256)[:len(flat)]

    def write(state, scales, code, new):
        table = _array(code)
        top = _scales(new, 256)
        _array(scales).reshape(-1)[:len(top)] = top
        bounds = (table[:-1] + table[1:]) / 2
        _array(state).reshape(-1)[:] = np.searchsorted(bounds, _scaled(new, top, 256), side='left')
    if name == 'ademamix':
        fast = read(state1[0], absmax1[0], qmap1) * beta1 + (1 - beta1) * grad
        slow = read(state1[1], absmax1[1], qmap1) * beta3 + (1 - beta3) * grad
        second = read(state2, absmax2, qmap2) * beta2 + (1 - beta2) * grad * grad
        if weight_decay:
            values *= 1 - lr * weight_decay
        values -= lr * (fast / (1 - beta1 ** step) + alpha * slow) / (np.sqrt(second) / np.sqrt(1 - beta2 ** step) + eps)
        write(state1[0], absmax1[0], qmap1, fast)
        write(state1[1], absmax1[1], qmap1, slow)
        write(state2, absmax2, qmap2, second)
        with torch.no_grad():
            p.copy_(_new(values.reshape(p.shape), torch.float32, p.device))
        return
    first = read(state1, absmax1, qmap1)
    if name in ('adam', 'lamb'):
        second = read(state2, absmax2, qmap2)
        first = first * beta1 + (1 - beta1) * grad
        second = second * beta2 + (1 - beta2) * grad * grad
        if weight_decay:
            values *= 1 - lr * weight_decay
        correct1, correct2 = 1 - beta1 ** step, np.sqrt(1 - beta2 ** step)
        values -= lr * correct2 / correct1 * first / (np.sqrt(second) + eps * correct2)
        write(state2, absmax2, qmap2, second)
    elif name == 'lion':
        if weight_decay:
            values *= 1 - lr * weight_decay
        values -= lr * np.sign(first * beta1 + (1 - beta1) * grad)
        first = first * beta2 + (1 - beta2) * grad
    else:
        if weight_decay:
            grad = grad + values * weight_decay
        if name == 'momentum':
            first = grad if step == 1 else first * beta1 + grad
            values -= lr * first
        else:
            first = first * beta1 + (1 - beta1) * grad * grad if name == 'rmsprop' else first + grad * grad
            values -= lr * grad / (np.sqrt(first) + eps)
    write(state1, absmax1, qmap1, first)
    with torch.no_grad():
        p.copy_(_new(values.reshape(p.shape), torch.float32, p.device))


def _elements(A, *_, **__):
    return 2 * A.numel(), 2 * A.nbytes


def _product(A, B, shape, *_, **__):
    return 2 * A.numel() * shape[0], A.nbytes + B.nbytes


def _int8_product(A, B, *_, **__):
    return 2 * A.numel() * B.shape[0], A.nbytes + B.nbytes


def _mixed(A, CA, CB, *_, **__):
    return 2 * A.numel() * CB.shape[0], A.nbytes + CB.nbytes


def _update(name, g, *_, **__):
    return 12 * g.numel(), 6 * g.nbytes


def _careful(update_step):
    """A step with a gradient nobody computed takes its time and leaves neither old nor new numbers behind."""
    def step(self, group, p, gindex, pindex):
        if not (p._abs or p.grad._abs):
            return update_step(self, group, p, gindex, pindex)
        state = self.state[p]
        state['step'] += 1
        torch._sim.on(p.device).run(12 * p.numel(), 6 * p.nbytes, 1)
        unknown.forget([p, *(value for name, value in state.items() if name not in ('step', 'qmap1', 'qmap2'))])
        return None
    return step


def _readable(weight):
    """Weights of a model on the Hub that is small enough to be computed are read now; others stay a description."""
    if weight._abs and weight._lz is not None and weight.device.type != 'meta':
        from _stack import weights
        if weights.is_real(weight):
            return _new(_abstract.realise(weight).astype(weight.dtype.np, copy=False), weight.dtype, weight.device)
        with torch.no_grad():
            return _abstract.view(weight, weight._s, None)
    return weight


def adjust(module):
    """Runs after the package was imported."""
    table = operators.operator
    table('bitsandbytes::quantize_4bit').kernels['default'] = quantize_4bit
    table('bitsandbytes::dequantize_4bit').kernels['default'] = dequantize_4bit
    table('bitsandbytes::optimizer_update_8bit_blockwise').kernels['default'] = optimizer_update_8bit_blockwise
    for name, cost in (('quantize_4bit', _elements), ('dequantize_4bit', _elements), ('gemm_4bit', _product),
                       ('gemv_4bit', _product), ('int8_vectorwise_quant', _elements), ('int8_scaled_mm', _int8_product),
                       ('int8_mixed_scaled_mm', _mixed), ('optimizer_update_32bit', _update),
                       ('optimizer_update_8bit_blockwise', _update)):
        table(f'bitsandbytes::{name}').cost = cost
    for kind in vars(module.optim.optimizer).values():
        if isinstance(kind, type) and 'update_step' in vars(kind) and kind.__name__ != 'Optimizer8bit':
            kind.update_step = _careful(kind.update_step)
    functional = module.functional
    if 'optimizer_update_8bit_blockwise' not in dir(torch.ops.bitsandbytes) or \
            table('bitsandbytes::optimizer_update_8bit_blockwise').fake is None:
        functional.optimizer_update_8bit_blockwise = optimizer_update_8bit_blockwise  # Before 0.49 it called the library itself.
    quantize = functional.quantize_4bit
    vectorwise = functional.int8_vectorwise_quant

    def quantize_known(A, *args, **kwargs):
        return quantize(_readable(A), *args, **kwargs)

    def vectorwise_known(A, *args, **kwargs):
        return vectorwise(_readable(A), *args, **kwargs)
    functional.quantize_4bit, functional.int8_vectorwise_quant = quantize_known, vectorwise_known
    as_dict = functional.QuantState.as_dict

    def as_dict_reporting(self, packed=False):
        with unknown.reported():
            return as_dict(self, packed)
    functional.QuantState.as_dict = as_dict_reporting
