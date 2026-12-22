import torch

from .. import functional as F
from ..modules.module import Module
from . import parametrize


class _WeightNorm(Module):
    def __init__(self, dim=0):
        super().__init__()
        self.dim = -1 if dim is None else dim

    def _norm(self, v):
        return v.norm(2, [d for d in range(v.dim()) if d != self.dim % v.dim()], keepdim=True)

    def forward(self, g, v):
        return v * (g / self._norm(v))

    def right_inverse(self, weight):
        return self._norm(weight), weight


class _SpectralNorm(Module):
    def __init__(self, weight, n_power_iterations=1, dim=0, eps=1e-12):
        super().__init__()
        self.dim, self.eps, self.n_power_iterations = dim, eps, n_power_iterations
        flat = self._flat(weight)
        self.register_buffer('_u', F.normalize(torch.randn(flat.shape[0]), dim=0, eps=eps))
        self.register_buffer('_v', F.normalize(flat.t() @ self._u, dim=0, eps=eps))
        self._power(flat, 15)

    def _flat(self, weight):
        return weight.movedim(self.dim, 0).flatten(1)

    @torch.no_grad()
    def _power(self, flat, n):
        for _ in range(n):
            self._u = F.normalize(flat @ self._v, dim=0, eps=self.eps)
            self._v = F.normalize(flat.t() @ self._u, dim=0, eps=self.eps)

    def forward(self, weight):
        flat = self._flat(weight)
        if self.training:
            self._power(flat.detach(), self.n_power_iterations)
        return weight / torch.dot(self._u, flat @ self._v)

    def right_inverse(self, value):
        return value


class _Orthogonal(Module):
    def forward(self, X):
        wide = X.shape[-2] < X.shape[-1]
        A = X.mT if wide else X
        n, k = A.shape[-2:]
        square = torch.cat([A, A.new_zeros(n, n - k)], -1).tril() if k < n else A.tril()
        skew = square - square.mT
        eye = torch.eye(n, dtype=X.dtype, device=X.device)
        Q = torch.linalg.solve(eye + skew / 2, eye - skew / 2)[..., :k]
        return Q.mT if wide else Q


def weight_norm(module, name='weight', dim=0):
    return parametrize.register_parametrization(module, name, _WeightNorm(dim), unsafe=True)


def spectral_norm(module, name='weight', n_power_iterations=1, eps=1e-12, dim=None):
    if dim is None:
        dim = 1 if isinstance(module, (torch.nn.ConvTranspose1d, torch.nn.ConvTranspose2d)) else 0
    return parametrize.register_parametrization(module, name, _SpectralNorm(getattr(module, name), n_power_iterations, dim, eps))


def orthogonal(module, name='weight', orthogonal_map=None, *, use_trivialization=True):
    return parametrize.register_parametrization(module, name, _Orthogonal(), unsafe=True)
