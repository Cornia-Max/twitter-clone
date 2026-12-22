from ._math import ELEMENTWISE as _E, logsumexp, round_ as round  # noqa: F401
from ._nnops import log_softmax, softmax  # noqa: F401

expit, erf, erfc, erfinv = _E['sigmoid'], _E['erf'], _E['erfc'], _E['erfinv']
logit, digamma, psi, gammaln = _E['logit'], _E['digamma'], _E['digamma'], _E['lgamma']
exp2, expm1, log1p, sinc = _E['exp2'], _E['expm1'], _E['log1p'], _E['sinc']


def xlogy(input, other):
    from . import xlogy as fn
    return fn(input, other)


def entr(input):
    return -xlogy(input, input)


def ndtr(input):
    return 0.5 * erfc(-input / 2 ** 0.5)
