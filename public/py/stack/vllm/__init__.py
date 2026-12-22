"""vLLM's offline interface. Models that fit into the browser generate for real, through transformers."""
import importlib.metadata

from vllm.entrypoints.llm import LLM  # noqa: F401
from vllm.outputs import CompletionOutput, RequestOutput  # noqa: F401
from vllm.sampling_params import SamplingParams  # noqa: F401

try:
    __version__ = importlib.metadata.version('vllm')
except importlib.metadata.PackageNotFoundError:
    __version__ = '0.13.0'
