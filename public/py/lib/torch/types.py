"""torch.types: names for annotations."""
from builtins import bool as _bool, bytes as _bytes, complex as _complex, float as _float, int as _int, str as _str  # noqa: F401
from typing import Any, Sequence, Union

from ._dtypes import Size, device as _device, dtype as _dtype  # noqa: F401
from ._tensor import Tensor

Device = Union[_device, _str, _int, None]
Number = Union[_int, _float, _bool]
SymInt = _int
_TensorOrTensors = _TensorOrTensorsOrGradEdge = Union[Tensor, Sequence[Tensor]]
_size = Union[Size, list[_int], tuple[_int, ...]]
_dispatchkey = _layout = _qscheme = Storage = Any
