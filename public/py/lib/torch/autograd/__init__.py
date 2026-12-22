from .._autograd import (backward, enable_grad, grad_of as _grad_of, inference_mode, no_grad,  # noqa: F401
                         set_grad_enabled)
from .._tensor import Tensor as Variable  # noqa: F401
from .function import Function  # noqa: F401
from .gradcheck import gradcheck, gradgradcheck  # noqa: F401
from . import forward_ad, functional, graph, profiler  # noqa: F401
from .profiler import detect_anomaly, set_detect_anomaly  # noqa: F401


def grad(outputs, inputs, grad_outputs=None, retain_graph=None, create_graph=False, allow_unused=None, is_grads_batched=False,
         materialize_grads=False):
    return _grad_of(outputs, inputs, grad_outputs, retain_graph, create_graph,
                    materialize_grads if allow_unused is None else allow_unused, materialize_grads)
