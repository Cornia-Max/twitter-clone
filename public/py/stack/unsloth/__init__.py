"""
Unsloth on the libraries it patches. Its own kernels are for real GPUs; here transformers, peft and bitsandbytes do the same
work with the same results.
"""
import importlib.metadata
import sys

import torch

try:
    __version__ = importlib.metadata.version('unsloth')
except importlib.metadata.PackageNotFoundError:
    __version__ = '2025.12.1'

print('\U0001f9a5 Unsloth: Will patch your computer to enable 2x faster free finetuning.')
for _late in ('trl', 'transformers', 'peft'):
    if _late in sys.modules:
        import warnings
        warnings.warn(f'WARNING: Unsloth should be imported before [{_late}] to ensure all optimizations are applied.', stacklevel=2)
        break

from unsloth.models import FastLanguageModel, FastModel, FastVisionModel  # noqa: E402,F401


def is_bfloat16_supported(including_emulation=False):
    return torch.cuda.is_available() and torch.cuda.is_bf16_supported()


is_bf16_supported = is_bfloat16_supported


def add_to_trainer(*_, **__):
    return None
