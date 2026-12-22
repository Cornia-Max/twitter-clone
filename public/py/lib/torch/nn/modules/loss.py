from .module import Module
from .. import functional as F


class _Loss(Module):
    """Holds the options of a functional loss and passes them on."""
    fn = None
    options = {}

    def __init__(self, *args, size_average=None, reduce=None, **kwargs):
        super().__init__()
        values = {**self.options, 'reduction': 'mean'}
        for name, value in zip(self.options, args):
            values[name] = value
        for name, value in kwargs.items():
            if name not in values:
                raise TypeError(f"{type(self).__name__}.__init__() got an unexpected keyword argument '{name}'")
            values[name] = value
        if reduce is False:
            values['reduction'] = 'none'
        elif size_average is False:
            values['reduction'] = 'sum'
        object.__setattr__(self, '_names', list(values))
        for name, value in values.items():
            if name in ('weight', 'pos_weight'):
                self.register_buffer(name, value)
            else:
                setattr(self, name, value)

    def forward(self, *inputs):
        return type(self).fn(*inputs, **{name: getattr(self, name) for name in self._names})


def _make(name, fn, **options):
    return type(name, (_Loss,), {'fn': staticmethod(fn), 'options': options, '__module__': __name__})


CrossEntropyLoss = _make('CrossEntropyLoss', F.cross_entropy, weight=None, ignore_index=-100, label_smoothing=0.0)
NLLLoss = _make('NLLLoss', F.nll_loss, weight=None, ignore_index=-100)
MSELoss = _make('MSELoss', F.mse_loss)
L1Loss = _make('L1Loss', F.l1_loss)
SmoothL1Loss = _make('SmoothL1Loss', F.smooth_l1_loss, beta=1.0)
HuberLoss = _make('HuberLoss', F.huber_loss, delta=1.0)
BCELoss = _make('BCELoss', F.binary_cross_entropy, weight=None)
BCEWithLogitsLoss = _make('BCEWithLogitsLoss', F.binary_cross_entropy_with_logits, weight=None, pos_weight=None)
KLDivLoss = _make('KLDivLoss', F.kl_div, log_target=False)
PoissonNLLLoss = _make('PoissonNLLLoss', F.poisson_nll_loss, log_input=True, full=False, eps=1e-8)
GaussianNLLLoss = _make('GaussianNLLLoss', F.gaussian_nll_loss, full=False, eps=1e-6)
HingeEmbeddingLoss = _make('HingeEmbeddingLoss', F.hinge_embedding_loss, margin=1.0)
MarginRankingLoss = _make('MarginRankingLoss', F.margin_ranking_loss, margin=0.0)
SoftMarginLoss = _make('SoftMarginLoss', F.soft_margin_loss)
MultiMarginLoss = _make('MultiMarginLoss', F.multi_margin_loss, p=1, margin=1.0, weight=None)
CosineEmbeddingLoss = _make('CosineEmbeddingLoss', F.cosine_embedding_loss, margin=0.0)
TripletMarginLoss = _make('TripletMarginLoss', F.triplet_margin_loss, margin=1.0, p=2.0, eps=1e-6, swap=False)
CTCLoss = _make('CTCLoss', F.ctc_loss, blank=0, zero_infinity=False)
