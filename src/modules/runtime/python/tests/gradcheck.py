"""Compares gradients of the backward pass with finite differences, in double precision."""
import json
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, sys.argv[1])
import torch  # noqa: E402
import torch.nn.functional as F  # noqa: E402

torch.manual_seed(0)


def rand(*shape, positive=False):
    x = torch.rand(*shape, dtype=torch.float64) + 0.2 if positive else torch.randn(*shape, dtype=torch.float64)
    return x.requires_grad_()


index = torch.tensor([[0, 2], [1, 1]])
target = torch.tensor([1, 0, 3])
CASES = {
    'matmul': (lambda a, b: a @ b, rand(3, 4), rand(4, 2)),
    'batched matmul': (lambda a, b: a @ b, rand(2, 3, 4), rand(4, 5)),
    'einsum': (lambda a, b: torch.einsum('bij,bjk->bik', a, b), rand(2, 3, 4), rand(2, 4, 3)),
    'broadcast': (lambda a, b: a * b + a / (b * b + 1), rand(3, 1), rand(1, 4)),
    'softmax': (lambda a: F.softmax(a, -1) * torch.arange(5.0, dtype=torch.float64), rand(2, 5)),
    'log_softmax': (lambda a: F.log_softmax(a, 0), rand(4, 3)),
    'layer_norm': (lambda a, w, b: F.layer_norm(a, (4,), w, b), rand(3, 4), rand(4), rand(4)),
    'group_norm': (lambda a: F.group_norm(a, 2), rand(2, 4, 3)),
    'batch_norm': (lambda a: F.batch_norm(a, None, None, training=True), rand(5, 3)),
    'gelu': (F.gelu, rand(6)),
    'silu': (F.silu, rand(6)),
    'cross_entropy': (lambda a: F.cross_entropy(a, target, label_smoothing=0.1), rand(3, 4)),
    'conv2d': (lambda x, w, b: F.conv2d(x, w, b, stride=2, padding=1), rand(2, 2, 5, 5), rand(3, 2, 3, 3), rand(3)),
    'grouped conv1d': (lambda x, w: F.conv1d(x, w, groups=2), rand(1, 4, 6), rand(4, 2, 3)),
    'conv_transpose2d': (lambda x, w: F.conv_transpose2d(x, w, stride=2), rand(1, 2, 3, 3), rand(2, 1, 2, 2)),
    'max_pool2d': (lambda x: F.max_pool2d(x, 2), rand(1, 1, 4, 4)),
    'avg_pool2d': (lambda x: F.avg_pool2d(x, 3, stride=1, padding=1), rand(1, 1, 4, 4)),
    'attention': (lambda q, k, v: F.scaled_dot_product_attention(q, k, v, is_causal=True), rand(1, 2, 3, 4), rand(1, 2, 3, 4),
                  rand(1, 2, 3, 4)),
    'embedding': (lambda w: F.embedding(index, w), rand(3, 4)),
    'gather': (lambda a: a.gather(1, index), rand(2, 3)),
    'index_put': (lambda a, b: a.index_put((torch.tensor([0, 1]),), b, accumulate=True), rand(3, 2), rand(2, 2)),
    'cat and split': (lambda a, b: torch.cat([a, b], 1).split(2, 1)[1], rand(2, 3), rand(2, 1)),
    'std': (lambda a: a.std(0), rand(4, 3)),
    'prod': (lambda a: a.prod(1), rand(2, 3)),
    'cumsum': (lambda a: a.cumsum(0), rand(4)),
    'logsumexp': (lambda a: a.logsumexp(1), rand(2, 3)),
    'norm': (lambda a: a.norm(dim=1), rand(3, 4)),
    'pow': (lambda a, b: a ** b, rand(4, positive=True), rand(4)),
    'inverse': (lambda a: torch.linalg.inv(a @ a.T + torch.eye(3, dtype=torch.float64)), rand(3, 3)),
    'cholesky': (lambda a: torch.linalg.cholesky(a @ a.T + torch.eye(3, dtype=torch.float64)), rand(3, 3)),
    'interpolate': (lambda x: F.interpolate(x, scale_factor=2, mode='bilinear'), rand(1, 1, 3, 3)),
    'where and clamp': (lambda a: torch.where(a > 0, a.clamp(max=0.5), a * a), rand(8)),
}
failed = {}
for name, (function, *inputs) in CASES.items():
    try:
        torch.autograd.gradcheck(function, tuple(inputs))
    except Exception as error:
        failed[name] = str(error)[:300]
print(json.dumps({'cases': len(CASES), 'failures': failed}))
