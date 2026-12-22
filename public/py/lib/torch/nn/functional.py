import math

import torch
from .. import _nnops as _n
from .._math import ELEMENTWISE, exp, sigmoid, tanh  # noqa: F401
from .._nnops import (conv, cross_entropy, dropout as _dropout, gelu, interpolate, layer_norm, linear, log_softmax, mse_loss,
                      named, nll_loss, pad, reduce_loss, relu as _relu, relu6 as _relu6, rms_norm,
                      scaled_dot_product_attention, silu, softmax, softplus)
from .._tensor import Tensor, _dim


def relu(input, inplace=False):
    return input._assign(_relu(input)) if inplace else _relu(input)


def relu_(input):
    return relu(input, True)


def relu6(input, inplace=False):
    return _relu6(input)


def leaky_relu(input, negative_slope=0.01, inplace=False):
    y = _n.leaky_relu_(input, negative_slope)
    return input._assign(y) if inplace else y


def elu(input, alpha=1.0, inplace=False):
    return _n.elu_(input, alpha)


def selu(input, inplace=False):
    return _n.selu_(input)


def celu(input, alpha=1.0, inplace=False):
    return _n.celu_(input, alpha)


def hardtanh(input, min_val=-1.0, max_val=1.0, inplace=False):
    return _n.hardtanh_(input, min_val, max_val)


def hardsigmoid(input, inplace=False):
    return _n.hardsigmoid_(input)


def hardswish(input, inplace=False):
    return _n.hardswish_(input)


def hardshrink(input, lambd=0.5):
    return _n.hardshrink_(input, lambd)


def softshrink(input, lambd=0.5):
    return _n.softshrink_(input, lambd)


def threshold(input, threshold, value, inplace=False):
    return _n.threshold_(input, threshold, value)


def mish(input, inplace=False):
    return input * tanh(softplus(input))


def softsign(input):
    return input / (input.abs() + 1)


def tanhshrink(input):
    return input - tanh(input)


def logsigmoid(input):
    return named(-softplus(-input), 'LogSigmoidBackward0')


def softmin(input, dim=None, dtype=None):
    return softmax(-input, dim, dtype=dtype)


def prelu(input, weight):
    if weight.numel() > 1:
        weight = weight.reshape(1, -1, *[1] * (input.dim() - 2))
    return torch.where(input > 0, input, input * weight)


def rrelu(input, lower=1.0 / 8, upper=1.0 / 3, training=False, inplace=False):
    slope = torch.empty_like(input).uniform_(lower, upper) if training else (lower + upper) / 2
    return torch.where(input > 0, input, input * slope)


def glu(input, dim=-1):
    if input.size(dim) % 2:
        raise RuntimeError(f'Halving dimension must be even, but dimension {_dim(dim, input.dim())} is size {input.size(dim)}')
    a, b = input.chunk(2, dim)
    return a * sigmoid(b)


def gumbel_softmax(logits, tau=1, hard=False, eps=1e-10, dim=-1):
    noise = -torch.empty_like(logits).exponential_().log()
    y = softmax((logits + noise) / tau, dim)
    if not hard:
        return y
    index = y.max(dim, keepdim=True)[1]
    return torch.zeros_like(logits).scatter(dim, index, 1.0) - y.detach() + y


# -- dropout ---------------------------------------------------------------------------------------------------------------------
def dropout(input, p=0.5, training=True, inplace=False):
    return _dropout(input, p, training, inplace)


def alpha_dropout(input, p=0.5, training=False, inplace=False):
    if not training or p == 0:
        return input
    alpha = -1.7580993408473766
    a = ((1 - p) * (1 + p * alpha ** 2)) ** -0.5
    keep = torch.empty_like(input).bernoulli_(1 - p)
    return (input * keep + alpha * (1 - keep)) * a - alpha * a * p


def _channel_dropout(input, p, training, dims):
    lead = input.dim() - dims
    return _dropout(input, p, training, False, input._s[:lead] + (1,) * dims) if training else input


def dropout1d(input, p=0.5, training=True, inplace=False):
    return _channel_dropout(input, p, training, 1)


def dropout2d(input, p=0.5, training=True, inplace=False):
    return _channel_dropout(input, p, training, 2)


def dropout3d(input, p=0.5, training=True, inplace=False):
    return _channel_dropout(input, p, training, 3)


# -- layers ----------------------------------------------------------------------------------------------------------------------
def bilinear(input1, input2, weight, bias=None):
    y = torch.einsum('...i,kij,...j->...k', input1, weight, input2)
    return y if bias is None else y + bias


def embedding(input, weight, padding_idx=None, max_norm=None, norm_type=2.0, scale_grad_by_freq=False, sparse=False):
    if max_norm is not None:
        with torch.no_grad():
            norms = weight.norm(norm_type, 1, keepdim=True)
            weight.mul_((max_norm / (norms + 1e-7)).clamp(max=1.0))
    return _n.embedding(input, weight, padding_idx)


def one_hot(tensor, num_classes=-1):
    if tensor.dtype is not torch.int64:
        raise RuntimeError('one_hot is only applicable to index tensor of type LongTensor.')
    if num_classes == -1:
        num_classes = int(tensor.max()) + 1
    elif int(tensor.max()) >= num_classes:
        raise RuntimeError('Class values must be smaller than num_classes.')
    return torch.zeros(*tensor._s, num_classes, dtype=torch.int64, device=tensor.device).scatter(-1, tensor.unsqueeze(-1), 1)


def batch_norm(input, running_mean, running_var, weight=None, bias=None, training=False, momentum=0.1, eps=1e-5):
    return _n.batch_norm(input, running_mean, running_var, weight, bias, training, momentum, eps)


def group_norm(input, num_groups, weight=None, bias=None, eps=1e-5):
    return _n.group_norm(input, num_groups, weight, bias, eps)


def instance_norm(input, running_mean=None, running_var=None, weight=None, bias=None, use_input_stats=True, momentum=0.1,
                  eps=1e-5):
    return _n.group_norm(input, input._s[1], weight, bias, eps)


def local_response_norm(input, size, alpha=1e-4, beta=0.75, k=1.0):
    d = input.pow(2).unsqueeze(1)
    d = pad(d, (0, 0) * (input.dim() - 2) + (size // 2, (size - 1) // 2))
    d = avg_pool3d(d, (size, 1, 1), 1).squeeze(1)
    return input / (d * alpha + k).pow(beta)


def normalize(input, p=2.0, dim=1, eps=1e-12, out=None):
    return input / input.norm(p, dim, keepdim=True).clamp(min=eps).expand_as(input)


def conv1d(input, weight, bias=None, stride=1, padding=0, dilation=1, groups=1):
    return conv(input, weight, bias, stride, padding, dilation, groups, 1)


def conv2d(input, weight, bias=None, stride=1, padding=0, dilation=1, groups=1):
    return conv(input, weight, bias, stride, padding, dilation, groups, 2)


def conv3d(input, weight, bias=None, stride=1, padding=0, dilation=1, groups=1):
    return conv(input, weight, bias, stride, padding, dilation, groups, 3)


def conv_transpose1d(input, weight, bias=None, stride=1, padding=0, output_padding=0, groups=1, dilation=1):
    return _n.conv_transpose(input, weight, bias, stride, padding, output_padding, groups, dilation, 1)


def conv_transpose2d(input, weight, bias=None, stride=1, padding=0, output_padding=0, groups=1, dilation=1):
    return _n.conv_transpose(input, weight, bias, stride, padding, output_padding, groups, dilation, 2)


def conv_transpose3d(input, weight, bias=None, stride=1, padding=0, output_padding=0, groups=1, dilation=1):
    return _n.conv_transpose(input, weight, bias, stride, padding, output_padding, groups, dilation, 3)


def unfold(input, kernel_size, dilation=1, padding=0, stride=1):
    k, d, p, s = (_n._tuple(v, 2) for v in (kernel_size, dilation, padding, stride))
    x = pad(input, (p[1], p[1], p[0], p[0]))
    n, c = x._s[:2]
    windows = x.unfold(2, d[0] * (k[0] - 1) + 1, s[0]).unfold(3, d[1] * (k[1] - 1) + 1, s[1])[..., ::d[0], ::d[1]]
    return windows.permute(0, 1, 4, 5, 2, 3).reshape(n, c * k[0] * k[1], -1)


def fold(input, output_size, kernel_size, dilation=1, padding=0, stride=1):
    k, o = _n._tuple(kernel_size, 2), _n._tuple(output_size, 2)
    c = input._s[-2] // (k[0] * k[1])
    eye = torch.eye(c * k[0] * k[1]).reshape(c * k[0] * k[1], c, *k)
    d, p, s = (_n._tuple(v, 2) for v in (dilation, padding, stride))
    grid = [(o[i] + 2 * p[i] - d[i] * (k[i] - 1) - 1) // s[i] + 1 for i in range(2)]
    return conv_transpose2d(input.reshape(-1, input._s[-2], *grid), eye.to(input.dtype), None, stride, padding, 0, 1, dilation)


def _pool(n):
    def max_pool(input, kernel_size, stride=None, padding=0, dilation=1, ceil_mode=False, return_indices=False):
        return _n.max_pool(input, kernel_size, stride, padding, dilation, ceil_mode, return_indices, n)

    def avg_pool(input, kernel_size, stride=None, padding=0, ceil_mode=False, count_include_pad=True, divisor_override=None):
        return _n.avg_pool(input, kernel_size, stride, padding, ceil_mode, count_include_pad, divisor_override, n)

    def adaptive_avg(input, output_size):
        return _n.adaptive_pool(input, output_size, n, 'avg')

    def adaptive_max(input, output_size, return_indices=False):
        return _n.adaptive_pool(input, output_size, n, 'max')
    return max_pool, avg_pool, adaptive_avg, adaptive_max


max_pool1d, avg_pool1d, adaptive_avg_pool1d, adaptive_max_pool1d = _pool(1)
max_pool2d, avg_pool2d, adaptive_avg_pool2d, adaptive_max_pool2d = _pool(2)
max_pool3d, avg_pool3d, adaptive_avg_pool3d, adaptive_max_pool3d = _pool(3)


def lp_pool2d(input, norm_type, kernel_size, stride=None, ceil_mode=False):
    k = _n._tuple(kernel_size, 2)
    return (avg_pool2d(input.pow(norm_type), kernel_size, stride, 0, ceil_mode) * (k[0] * k[1])).pow(1 / norm_type)


def upsample(input, size=None, scale_factor=None, mode='nearest', align_corners=None):
    return interpolate(input, size, scale_factor, mode, align_corners)


def pixel_shuffle(input, r):
    *lead, c, h, w = input._s
    y = input.reshape(*lead, c // (r * r), r, r, h, w)
    n = len(lead)
    return y.permute(*range(n), n, n + 3, n + 1, n + 4, n + 2).reshape(*lead, c // (r * r), h * r, w * r)


def pixel_unshuffle(input, r):
    *lead, c, h, w = input._s
    y = input.reshape(*lead, c, h // r, r, w // r, r)
    n = len(lead)
    return y.permute(*range(n), n, n + 2, n + 4, n + 1, n + 3).reshape(*lead, c * r * r, h // r, w // r)


def affine_grid(theta, size, align_corners=False):
    n, _, h, w = size

    def axis(k):
        v = torch.linspace(-1, 1, k, dtype=theta.dtype)
        return v if align_corners else v * (k - 1) / k
    grid = torch.stack([axis(w).expand(h, w), axis(h).unsqueeze(1).expand(h, w), torch.ones(h, w, dtype=theta.dtype)], -1)
    return (grid.reshape(1, h * w, 3).to(theta.device) @ theta.transpose(1, 2)).reshape(n, h, w, 2)


def grid_sample(input, grid, mode='bilinear', padding_mode='zeros', align_corners=False):
    n, c, h, w = input._s
    x, y = grid[..., 0], grid[..., 1]
    ix = (x + 1) * (w - 1) / 2 if align_corners else ((x + 1) * w - 1) / 2
    iy = (y + 1) * (h - 1) / 2 if align_corners else ((y + 1) * h - 1) / 2
    if padding_mode == 'border':
        ix, iy = ix.clamp(0, w - 1), iy.clamp(0, h - 1)
    batch = torch.arange(n, device=input.device).reshape(n, 1, 1).expand(n, *grid._s[1:3])

    def corner(jx, jy):
        inside = ((jx >= 0) & (jx < w) & (jy >= 0) & (jy < h)).unsqueeze(1)
        v = input[batch, :, jy.clamp(0, h - 1).long(), jx.clamp(0, w - 1).long()].permute(0, 3, 1, 2)
        return v * inside
    if mode == 'nearest':
        return corner(ix.round(), iy.round())
    x0, y0 = ix.detach().floor(), iy.detach().floor()
    wx, wy = (ix - x0).unsqueeze(1), (iy - y0).unsqueeze(1)
    return (corner(x0, y0) * (1 - wx) * (1 - wy) + corner(x0 + 1, y0) * wx * (1 - wy) + corner(x0, y0 + 1) * (1 - wx) * wy
            + corner(x0 + 1, y0 + 1) * wx * wy)


# -- distances and losses ------------------------------------------------------------------------------------------------------------
def cosine_similarity(x1, x2, dim=1, eps=1e-8):
    n1, n2 = x1.norm(2, dim).clamp(min=eps), x2.norm(2, dim).clamp(min=eps)
    return (x1 * x2).sum(dim) / (n1 * n2)


def pairwise_distance(x1, x2, p=2.0, eps=1e-6, keepdim=False):
    return (x1 - x2 + eps).norm(p, -1, keepdim)


def _weighted(each, weight, reduction):
    return reduce_loss(each if weight is None else each * weight, reduction)


def _same_size(input, target, name):
    if input._s != target._s:
        import warnings
        warnings.warn(f'Using a target size ({target.shape}) that is different to the input size ({input.shape}). This will '
                      'likely lead to incorrect results due to broadcasting. Please ensure they have the same size.',
                      stacklevel=3)


def l1_loss(input, target, size_average=None, reduce=None, reduction='mean', weight=None):
    _same_size(input, target, 'l1_loss')
    return _weighted((input - target).abs(), weight, reduction)


def smooth_l1_loss(input, target, reduction='mean', beta=1.0, **_):
    if beta == 0:
        return l1_loss(input, target, reduction=reduction)
    _same_size(input, target, 'smooth_l1_loss')
    d = (input - target).abs()
    return named(reduce_loss(torch.where(d < beta, 0.5 * d * d / beta, d - 0.5 * beta), reduction), 'SmoothL1LossBackward0')


def huber_loss(input, target, reduction='mean', delta=1.0, weight=None):
    d = (input - target).abs()
    return named(_weighted(torch.where(d < delta, 0.5 * d * d, delta * (d - 0.5 * delta)), weight, reduction),
                 'HuberLossBackward0')


def binary_cross_entropy(input, target, weight=None, reduction='mean', **_):
    if input._s != target._s:
        raise ValueError(f'Using a target size ({target.shape}) that is different to the input size ({input.shape}) is '
                         'deprecated. Please ensure they have the same size.')
    if not input._abs and input.numel() and (float(input.detach().min()) < 0 or float(input.detach().max()) > 1):
        raise RuntimeError('all elements of input should be between 0 and 1')
    each = -(target * input.log().clamp(min=-100) + (1 - target) * (1 - input).log().clamp(min=-100))
    return named(_weighted(each, weight, reduction), 'BinaryCrossEntropyBackward0')


def binary_cross_entropy_with_logits(input, target, weight=None, reduction='mean', pos_weight=None, **_):
    if input._s != target._s:
        raise ValueError(f'Target size ({target.shape}) must be the same as input size ({input.shape})')
    if input._abs:
        return _n.AB.loss(_n.NllLossBackward0, input, input if reduction == 'none' else target, reduction)
    if pos_weight is None:
        each = (1 - target) * input + softplus(-input)
    else:
        each = (1 - target) * input + (1 + (pos_weight - 1) * target) * softplus(-input)
    return named(_weighted(each, weight, reduction), 'BinaryCrossEntropyWithLogitsBackward0')


def kl_div(input, target, size_average=None, reduce=None, reduction='mean', log_target=False):
    each = target.exp() * (target - input) if log_target else torch.xlogy(target, target) - target * input
    if reduction == 'batchmean':
        return each.sum() / input._s[0]
    return named(reduce_loss(each, reduction), 'KlDivBackward0')


def poisson_nll_loss(input, target, log_input=True, full=False, eps=1e-8, reduction='mean', **_):
    return reduce_loss(input.exp() - target * input if log_input else input - target * (input + eps).log(), reduction)


def gaussian_nll_loss(input, target, var, full=False, eps=1e-6, reduction='mean'):
    var = var.clamp(min=eps) if isinstance(var, Tensor) else max(var, eps)
    each = 0.5 * (torch.log(var) + (input - target) ** 2 / var) + (0.5 * math.log(2 * math.pi) if full else 0)
    return reduce_loss(each, reduction)


def hinge_embedding_loss(input, target, margin=1.0, reduction='mean', **_):
    return reduce_loss(torch.where(target == 1, input, (margin - input).clamp(min=0)), reduction)


def margin_ranking_loss(input1, input2, target, margin=0, reduction='mean', **_):
    return reduce_loss((-target * (input1 - input2) + margin).clamp(min=0), reduction)


def soft_margin_loss(input, target, reduction='mean', **_):
    return reduce_loss(torch.log1p(torch.exp(-target * input)), reduction)


def multi_margin_loss(input, target, p=1, margin=1.0, weight=None, reduction='mean', **_):
    rows = torch.arange(input._s[0])
    d = (margin - input[rows, target].unsqueeze(1) + input).clamp(min=0) ** p
    mask = torch.ones_like(d)
    mask[rows, target] = 0
    return reduce_loss((d * mask).sum(1) / input._s[1], reduction)


def cosine_embedding_loss(input1, input2, target, margin=0, reduction='mean', **_):
    c = cosine_similarity(input1, input2)
    return reduce_loss(torch.where(target == 1, 1 - c, (c - margin).clamp(min=0)), reduction)


def triplet_margin_loss(anchor, positive, negative, margin=1.0, p=2, eps=1e-6, swap=False, reduction='mean', **_):
    near, far = pairwise_distance(anchor, positive, p, eps), pairwise_distance(anchor, negative, p, eps)
    if swap:
        far = torch.minimum(far, pairwise_distance(positive, negative, p, eps))
    return reduce_loss((near - far + margin).clamp(min=0), reduction)


def multi_head_attention_forward(*args, **kwargs):
    raise NotImplementedError('use torch.nn.MultiheadAttention')


def ctc_loss(log_probs, targets, input_lengths, target_lengths, blank=0, reduction='mean', zero_infinity=False):
    losses, at = [], 0
    for b in range(log_probs._s[1]):
        t, n = int(input_lengths[b]), int(target_lengths[b])
        labels = (targets[b, :n] if targets.dim() == 2 else targets[at:at + n]).tolist()
        at += n
        ext = [blank]
        for label in labels:
            ext += [label, blank]
        lp = log_probs[:t, b][:, ext]
        neg = torch.full((1,), -1e30, dtype=lp.dtype)
        a = torch.cat([lp[0, :2], neg.expand(len(ext) - 2)]) if len(ext) > 1 else lp[0, :1]
        may_skip = torch.tensor([i > 1 and ext[i] != blank and ext[i] != ext[i - 2] for i in range(len(ext))])
        for s in range(1, t):
            one = torch.cat([neg, a[:-1]])
            two = torch.cat([neg, neg, a[:-2]])[:len(ext)]
            a = torch.logsumexp(torch.stack([a, one, torch.where(may_skip, two, neg)]), 0) + lp[s]
        loss = -torch.logsumexp(a[-2:], 0)
        losses.append(loss / max(n, 1) if reduction == 'mean' else loss)
    return reduce_loss(torch.stack(losses), reduction)
