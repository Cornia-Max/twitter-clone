import contextlib
import sys
import types

from .. import _sim


class _Flags(types.ModuleType):
    """A backend module: settings that can be read and set."""

    def __init__(self, name, **values):
        super().__init__('torch.backends.' + name)
        self.__dict__.update(values)
        sys.modules[self.__name__] = self


def _toggle(module, name):
    module.__dict__[name] = [True]
    return lambda: module.__dict__[name][0], lambda enabled: module.__dict__[name].__setitem__(0, bool(enabled))


@contextlib.contextmanager
def _sdp_kernel(enable_flash=True, enable_math=True, enable_mem_efficient=True, enable_cudnn=True):
    yield


cudnn = _Flags('cudnn', enabled=True, benchmark=False, deterministic=False, allow_tf32=True,
               is_available=lambda: bool(_sim.machine()['gpus']), version=lambda: 91900 if _sim.machine()['gpus'] else None)
cuda = _Flags('cuda', is_built=lambda: True, sdp_kernel=_sdp_kernel, matmul=types.SimpleNamespace(allow_tf32=False))
for _kind in ('flash', 'mem_efficient', 'math', 'cudnn'):
    cuda.__dict__[f'{_kind}_sdp_enabled'], cuda.__dict__[f'enable_{_kind}_sdp'] = _toggle(cuda, f'_{_kind}')
mps = _Flags('mps', is_available=lambda: False, is_built=lambda: False)
mkl = _Flags('mkl', is_available=lambda: True)
mkldnn = _Flags('mkldnn', is_available=lambda: True, enabled=True)
openmp = _Flags('openmp', is_available=lambda: True)
xeon = _Flags('xeon')
cpu = _Flags('cpu', get_cpu_capability=lambda: 'AVX512')
opt_einsum = _Flags('opt_einsum', is_available=lambda: False, enabled=False, strategy=None)
quantized = _Flags('quantized', engine='x86', supported_engines=['qnnpack', 'none', 'onednn', 'x86', 'fbgemm'])
