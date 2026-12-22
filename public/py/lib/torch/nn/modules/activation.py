import torch
from .module import Module
from .linear import NonDynamicallyQuantizableLinear
from .. import functional as F
from ..init import constant_, xavier_normal_, xavier_uniform_
from ..parameter import Parameter


def _simple(name, fn, inplace=False, **defaults):
    """An activation module with positional options, e.g. LeakyReLU(negative_slope=0.01, inplace=False)."""
    names = list(defaults)

    def __init__(self, *args, **kwargs):
        Module.__init__(self)
        values = dict(defaults)
        if inplace:
            values['inplace'] = False
        unknown = set(kwargs) - set(values)
        if unknown:
            raise TypeError(f"{name}.__init__() got an unexpected keyword argument '{unknown.pop()}'")
        values.update(zip([*names, *(['inplace'] if inplace else [])], args))
        values.update(kwargs)
        for key, value in values.items():
            setattr(self, key, value)

    def forward(self, input):
        return fn(self, input)

    def extra_repr(self):
        parts = [f'{k}={getattr(self, k)!r}' for k in names]
        if inplace and self.inplace:
            parts.append('inplace=True')
        return ', '.join(parts)

    return type(name, (Module,), {'__init__': __init__, 'forward': forward, 'extra_repr': extra_repr,
                                  '__module__': 'torch.nn.modules.activation'})


ReLU = _simple('ReLU', lambda s, x: F.relu(x, s.inplace), inplace=True)
ReLU6 = _simple('ReLU6', lambda s, x: F.relu6(x), inplace=True)
GELU = _simple('GELU', lambda s, x: F.gelu(x, approximate=s.approximate), approximate='none')
SiLU = _simple('SiLU', lambda s, x: F.silu(x, s.inplace), inplace=True)
Mish = _simple('Mish', lambda s, x: F.mish(x), inplace=True)
Sigmoid = _simple('Sigmoid', lambda s, x: torch.sigmoid(x))
Tanh = _simple('Tanh', lambda s, x: torch.tanh(x))
LeakyReLU = _simple('LeakyReLU', lambda s, x: F.leaky_relu(x, s.negative_slope, s.inplace), inplace=True, negative_slope=0.01)
ELU = _simple('ELU', lambda s, x: F.elu(x, s.alpha), inplace=True, alpha=1.0)
CELU = _simple('CELU', lambda s, x: F.celu(x, s.alpha), inplace=True, alpha=1.0)
SELU = _simple('SELU', lambda s, x: F.selu(x), inplace=True)
Hardtanh = _simple('Hardtanh', lambda s, x: F.hardtanh(x, s.min_val, s.max_val), inplace=True, min_val=-1.0, max_val=1.0)
Hardsigmoid = _simple('Hardsigmoid', lambda s, x: F.hardsigmoid(x), inplace=True)
Hardswish = _simple('Hardswish', lambda s, x: F.hardswish(x), inplace=True)
Hardshrink = _simple('Hardshrink', lambda s, x: F.hardshrink(x, s.lambd), lambd=0.5)
Softshrink = _simple('Softshrink', lambda s, x: F.softshrink(x, s.lambd), lambd=0.5)
Softplus = _simple('Softplus', lambda s, x: F.softplus(x, s.beta, s.threshold), beta=1.0, threshold=20.0)
Softsign = _simple('Softsign', lambda s, x: F.softsign(x))
Tanhshrink = _simple('Tanhshrink', lambda s, x: F.tanhshrink(x))
LogSigmoid = _simple('LogSigmoid', lambda s, x: F.logsigmoid(x))
Threshold = _simple('Threshold', lambda s, x: F.threshold(x, s.threshold, s.value), threshold=0.0, value=0.0)
GLU = _simple('GLU', lambda s, x: F.glu(x, s.dim), dim=-1)
Softmax = _simple('Softmax', lambda s, x: F.softmax(x, s.dim), dim=None)
LogSoftmax = _simple('LogSoftmax', lambda s, x: F.log_softmax(x, s.dim), dim=None)
Softmin = _simple('Softmin', lambda s, x: F.softmin(x, s.dim), dim=None)
RReLU = _simple('RReLU', lambda s, x: F.rrelu(x, s.lower, s.upper, s.training), inplace=True, lower=1.0 / 8, upper=1.0 / 3)


class Softmax2d(Module):
    def forward(self, input):
        return F.softmax(input, -3)


class PReLU(Module):
    def __init__(self, num_parameters=1, init=0.25, device=None, dtype=None):
        super().__init__()
        self.num_parameters = num_parameters
        self.weight = Parameter(torch.full((num_parameters,), float(init), device=device, dtype=dtype))

    def forward(self, input):
        return F.prelu(input, self.weight)

    def extra_repr(self):
        return f'num_parameters={self.num_parameters}'


class MultiheadAttention(Module):
    def __init__(self, embed_dim, num_heads, dropout=0.0, bias=True, add_bias_kv=False, add_zero_attn=False, kdim=None,
                 vdim=None, batch_first=False, device=None, dtype=None):
        super().__init__()
        if embed_dim <= 0 or num_heads <= 0:
            raise ValueError(f'embed_dim and num_heads must be greater than 0, got embed_dim={embed_dim} and '
                             f'num_heads={num_heads} instead')
        self.embed_dim, self.num_heads, self.dropout, self.batch_first = embed_dim, num_heads, dropout, batch_first
        self.kdim, self.vdim = kdim or embed_dim, vdim or embed_dim
        self._qkv_same_embed_dim = self.kdim == embed_dim and self.vdim == embed_dim
        self.head_dim = embed_dim // num_heads
        if self.head_dim * num_heads != embed_dim:
            raise AssertionError('embed_dim must be divisible by num_heads')
        how = {'device': device, 'dtype': dtype}
        if self._qkv_same_embed_dim:
            self.in_proj_weight = Parameter(torch.empty(3 * embed_dim, embed_dim, **how))
            for name in ('q_proj_weight', 'k_proj_weight', 'v_proj_weight'):
                self.register_parameter(name, None)
        else:
            self.q_proj_weight = Parameter(torch.empty(embed_dim, embed_dim, **how))
            self.k_proj_weight = Parameter(torch.empty(embed_dim, self.kdim, **how))
            self.v_proj_weight = Parameter(torch.empty(embed_dim, self.vdim, **how))
            self.register_parameter('in_proj_weight', None)
        if bias:
            self.in_proj_bias = Parameter(torch.empty(3 * embed_dim, **how))
        else:
            self.register_parameter('in_proj_bias', None)
        self.out_proj = NonDynamicallyQuantizableLinear(embed_dim, embed_dim, bias=bias, **how)
        self.add_zero_attn = add_zero_attn
        self.bias_k = Parameter(torch.empty(1, 1, embed_dim, **how)) if add_bias_kv else None
        self.bias_v = Parameter(torch.empty(1, 1, embed_dim, **how)) if add_bias_kv else None
        self._reset_parameters()

    def _reset_parameters(self):
        if self._qkv_same_embed_dim:
            xavier_uniform_(self.in_proj_weight)
        else:
            for weight in (self.q_proj_weight, self.k_proj_weight, self.v_proj_weight):
                xavier_uniform_(weight)
        if self.in_proj_bias is not None:
            constant_(self.in_proj_bias, 0.0)
            constant_(self.out_proj.bias, 0.0)
        if self.bias_k is not None:
            xavier_normal_(self.bias_k)
            xavier_normal_(self.bias_v)

    def forward(self, query, key, value, key_padding_mask=None, need_weights=True, attn_mask=None,
                average_attn_weights=True, is_causal=False):
        batched = query.dim() == 3
        if not batched:
            query, key, value = (t.unsqueeze(0) for t in (query, key, value))
            key_padding_mask = None if key_padding_mask is None else key_padding_mask.unsqueeze(0)
        elif not self.batch_first:
            query, key, value = (t.transpose(0, 1) for t in (query, key, value))
        n, tgt, e = query._s
        if e != self.embed_dim:
            raise AssertionError(f'was expecting embedding dimension of {self.embed_dim}, but got {e}')
        bias = (None,) * 3 if self.in_proj_bias is None else self.in_proj_bias.chunk(3)
        weights = self.in_proj_weight.chunk(3) if self._qkv_same_embed_dim else (
            self.q_proj_weight, self.k_proj_weight, self.v_proj_weight)
        q, k, v = (F.linear(t, w, b) for t, w, b in zip((query, key, value), weights, bias))
        if self.bias_k is not None:
            k, v = torch.cat([k, self.bias_k.expand(n, 1, e)], 1), torch.cat([v, self.bias_v.expand(n, 1, e)], 1)
        src = k._s[1]
        q, k, v = (t.reshape(n, -1, self.num_heads, self.head_dim).transpose(1, 2) for t in (q, k, v))

        mask = None
        if attn_mask is not None:
            if attn_mask.dtype is torch.bool:
                attn_mask = torch.zeros(attn_mask._s, dtype=q.dtype, device=q.device).masked_fill(attn_mask, float('-inf'))
            mask = attn_mask.reshape(n, self.num_heads, tgt, src) if attn_mask.dim() == 3 else attn_mask
        if key_padding_mask is not None:
            if key_padding_mask.dtype is torch.bool:
                key_padding_mask = torch.zeros(key_padding_mask._s, dtype=q.dtype, device=q.device).masked_fill(
                    key_padding_mask, float('-inf'))
            padding = key_padding_mask.reshape(n, 1, 1, src)
            mask = padding if mask is None else mask + padding
        p = self.dropout if self.training else 0.0
        if need_weights:
            scores = q @ k.transpose(-2, -1) / self.head_dim ** 0.5
            if mask is not None:
                scores = scores + mask
            attn = F.softmax(scores, -1)
            out = F.dropout(attn, p) @ v if p else attn @ v
        else:
            attn, out = None, F.scaled_dot_product_attention(q, k, v, mask, p, is_causal and mask is None)
        out = self.out_proj(out.permute(2, 0, 1, 3).reshape(tgt, n, e))
        if attn is not None and average_attn_weights:
            attn = attn.mean(1)
        if not batched:
            return out.squeeze(1), None if attn is None else attn.squeeze(0)
        return out.transpose(0, 1) if self.batch_first else out, attn
