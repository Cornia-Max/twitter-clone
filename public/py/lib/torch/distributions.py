import math

import torch
from ._tensor import Tensor


def _pair(*values):
    out = [torch.as_tensor(v, dtype=torch.get_default_dtype()) if not isinstance(v, Tensor) else v for v in values]
    return torch.broadcast_tensors(*out) if len(out) > 1 else out


class Distribution:
    has_rsample = False

    def __init__(self, batch_shape=(), event_shape=(), validate_args=None):
        self._batch, self._event = torch.Size(batch_shape), torch.Size(event_shape)

    batch_shape = property(lambda self: self._batch)
    event_shape = property(lambda self: self._event)
    stddev = property(lambda self: self.variance.sqrt())

    def _shape(self, sample_shape=()):
        return torch.Size((*sample_shape, *self._batch, *self._event))

    def sample(self, sample_shape=()):
        with torch.no_grad():
            return self.rsample(sample_shape)

    def sample_n(self, n):
        return self.sample((n,))

    def perplexity(self):
        return self.entropy().exp()

    def __repr__(self):
        shown = ', '.join(f'{k}: {v if v.numel() == 1 else v.size()}' for k, v in self.__dict__.items()
                          if isinstance(v, Tensor) and not k.startswith('_'))
        return f'{type(self).__name__}({shown})'


class Normal(Distribution):
    has_rsample = True

    def __init__(self, loc, scale, validate_args=None):
        self.loc, self.scale = _pair(loc, scale)
        if not self.scale._abs and not (self.scale > 0).all():
            raise ValueError(f'Expected parameter scale ({type(self.scale).__name__} of shape {tuple(self.scale.shape)}) of '
                             f'distribution {self!r} to satisfy the constraint GreaterThan(lower_bound=0.0), but found '
                             f'invalid values:\n{self.scale}')
        super().__init__(self.loc._s)

    mean = mode = property(lambda self: self.loc)
    variance = property(lambda self: self.scale ** 2)

    def rsample(self, sample_shape=()):
        shape = self._shape(sample_shape)
        return self.loc + torch.randn(shape, dtype=self.loc.dtype, device=self.loc.device) * self.scale

    def log_prob(self, value):
        return -((value - self.loc) ** 2) / (2 * self.variance) - self.scale.log() - math.log(math.sqrt(2 * math.pi))

    def entropy(self):
        return 0.5 + 0.5 * math.log(2 * math.pi) + torch.log(self.scale)

    def cdf(self, value):
        return 0.5 * (1 + torch.erf((value - self.loc) / self.scale / math.sqrt(2)))

    def icdf(self, value):
        return self.loc + self.scale * torch.erfinv(2 * value - 1) * math.sqrt(2)


class LogNormal(Normal):
    mean = property(lambda self: (self.loc + self.scale ** 2 / 2).exp())

    def rsample(self, sample_shape=()):
        return super().rsample(sample_shape).exp()

    def log_prob(self, value):
        return super().log_prob(value.log()) - value.log()


class Uniform(Distribution):
    has_rsample = True

    def __init__(self, low, high, validate_args=None):
        self.low, self.high = _pair(low, high)
        super().__init__(self.low._s)

    mean = property(lambda self: (self.high + self.low) / 2)
    variance = property(lambda self: (self.high - self.low) ** 2 / 12)

    def rsample(self, sample_shape=()):
        return self.low + torch.rand(self._shape(sample_shape), dtype=self.low.dtype) * (self.high - self.low)

    def log_prob(self, value):
        inside = (value >= self.low) & (value < self.high)
        return torch.where(inside, -torch.log(self.high - self.low), float('-inf'))

    def entropy(self):
        return torch.log(self.high - self.low)


class Exponential(Distribution):
    has_rsample = True

    def __init__(self, rate, validate_args=None):
        self.rate, = _pair(rate)
        super().__init__(self.rate._s)

    mean = property(lambda self: 1 / self.rate)
    variance = property(lambda self: self.rate ** -2)

    def rsample(self, sample_shape=()):
        return torch.empty(self._shape(sample_shape), dtype=self.rate.dtype).exponential_() / self.rate

    def log_prob(self, value):
        return self.rate.log() - self.rate * value

    def entropy(self):
        return 1 - self.rate.log()


class _Discrete(Distribution):
    def __init__(self, probs, logits, last):
        if (probs is None) == (logits is None):
            raise ValueError('Either `probs` or `logits` must be specified, but not both.')
        self._given = 'probs' if logits is None else 'logits'
        value = _pair(probs if logits is None else logits)[0]
        if last:
            value = value / value.sum(-1, keepdim=True) if logits is None else value - value.logsumexp(-1, keepdim=True)
        self._value, self._last = value, last
        super().__init__(value._s[:-1] if last else value._s)

    @property
    def probs(self):
        if self._given == 'probs':
            return self._value
        return torch.softmax(self._value, -1) if self._last else torch.sigmoid(self._value)

    @property
    def logits(self):
        if self._given == 'logits':
            return self._value
        p = self._value.clamp(1.1920929e-07, 1 - 1.1920929e-07)
        return p.log() if self._last else p.log() - (1 - p).log()

    def __repr__(self):
        v = self._value
        shown = f'{self._given}: {v if v.numel() == 1 else v.size()}'
        if self._last and self._given == 'logits':
            shown = f'probs: {v.size()}, {shown}'
        return f'{type(self).__name__}({shown})'


class Bernoulli(_Discrete):
    def __init__(self, probs=None, logits=None, validate_args=None):
        super().__init__(probs, logits, False)

    mean = property(lambda self: self.probs)
    variance = property(lambda self: self.probs * (1 - self.probs))

    def sample(self, sample_shape=()):
        with torch.no_grad():
            return torch.bernoulli(self.probs.expand(self._shape(sample_shape)))

    def log_prob(self, value):
        return -torch.nn.functional.binary_cross_entropy_with_logits(self.logits.expand(value._s), value, reduction='none')

    def entropy(self):
        return torch.nn.functional.binary_cross_entropy_with_logits(self.logits, self.probs, reduction='none')


class Categorical(_Discrete):
    def __init__(self, probs=None, logits=None, validate_args=None):
        super().__init__(probs, logits, True)
        self._num_events = self._value._s[-1]

    mode = property(lambda self: self.probs.argmax(-1))

    def sample(self, sample_shape=()):
        n = math.prod(sample_shape)
        with torch.no_grad():
            flat = self.probs.reshape(-1, self._num_events)
            return torch.multinomial(flat, n, True).T.reshape(self._shape(sample_shape))

    def log_prob(self, value):
        value = value.long().unsqueeze(-1)
        value, logits = torch.broadcast_tensors(value, self.logits)
        return logits.gather(-1, value[..., :1]).squeeze(-1)

    def entropy(self):
        return -(self.logits.clamp(min=torch.finfo(self._value.dtype).min) * self.probs).sum(-1)


class Independent(Distribution):
    def __init__(self, base_distribution, reinterpreted_batch_ndims, validate_args=None):
        self.base_dist, self.n = base_distribution, reinterpreted_batch_ndims
        shape = base_distribution._batch
        cut = len(shape) - self.n
        super().__init__(shape[:cut], (*shape[cut:], *base_distribution._event))

    mean = property(lambda self: self.base_dist.mean)
    variance = property(lambda self: self.base_dist.variance)

    def rsample(self, sample_shape=()):
        return self.base_dist.rsample(sample_shape)

    def sample(self, sample_shape=()):
        return self.base_dist.sample(sample_shape)

    def log_prob(self, value):
        return self.base_dist.log_prob(value).sum(tuple(range(-self.n, 0)))

    def entropy(self):
        return self.base_dist.entropy().sum(tuple(range(-self.n, 0)))


class MultivariateNormal(Distribution):
    has_rsample = True

    def __init__(self, loc, covariance_matrix=None, precision_matrix=None, scale_tril=None, validate_args=None):
        self.loc = loc
        if covariance_matrix is None and scale_tril is None:
            covariance_matrix = torch.linalg.inv(precision_matrix)
        self.scale_tril = torch.linalg.cholesky(covariance_matrix) if scale_tril is None else scale_tril
        self.covariance_matrix = self.scale_tril @ self.scale_tril.mT
        super().__init__(loc._s[:-1], loc._s[-1:])

    mean = property(lambda self: self.loc)
    variance = property(lambda self: self.covariance_matrix.diagonal(dim1=-2, dim2=-1))

    def rsample(self, sample_shape=()):
        noise = torch.randn(self._shape(sample_shape), dtype=self.loc.dtype)
        return self.loc + (self.scale_tril @ noise.unsqueeze(-1)).squeeze(-1)

    def log_prob(self, value):
        d = torch.linalg.solve_triangular(self.scale_tril, (value - self.loc).unsqueeze(-1), upper=False).squeeze(-1)
        half = self.scale_tril.diagonal(dim1=-2, dim2=-1).log().sum(-1)
        return -0.5 * (self.loc._s[-1] * math.log(2 * math.pi) + (d * d).sum(-1)) - half

    def entropy(self):
        half = self.scale_tril.diagonal(dim1=-2, dim2=-1).log().sum(-1)
        return 0.5 * self.loc._s[-1] * (1 + math.log(2 * math.pi)) + half


def kl_divergence(p, q):
    if isinstance(p, Independent):
        return kl_divergence(p.base_dist, q.base_dist).sum(tuple(range(-p.n, 0)))
    if isinstance(p, Normal) and isinstance(q, Normal):
        ratio = (p.scale / q.scale) ** 2
        return 0.5 * (ratio + ((p.loc - q.loc) / q.scale) ** 2 - 1 - ratio.log())
    if isinstance(p, Categorical) and isinstance(q, Categorical):
        return (p.probs * (p.logits - q.logits)).sum(-1)
    if isinstance(p, Bernoulli) and isinstance(q, Bernoulli):
        a, b = p.probs, q.probs
        return torch.xlogy(a, a / b) + torch.xlogy(1 - a, (1 - a) / (1 - b))
    raise NotImplementedError(f'No KL(p || q) is implemented for p type {type(p).__name__} and q type {type(q).__name__}')
