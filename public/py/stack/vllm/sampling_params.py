import dataclasses


@dataclasses.dataclass
class SamplingParams:
    n: int = 1
    best_of: int = None
    presence_penalty: float = 0.0
    frequency_penalty: float = 0.0
    repetition_penalty: float = 1.0
    temperature: float = 1.0
    top_p: float = 1.0
    top_k: int = 0
    min_p: float = 0.0
    seed: int = None
    stop: object = None
    stop_token_ids: list = None
    ignore_eos: bool = False
    max_tokens: int = 16
    min_tokens: int = 0
    logprobs: int = None
    prompt_logprobs: int = None
    skip_special_tokens: bool = True
    include_stop_str_in_output: bool = False

    def __post_init__(self):
        self.stop = [self.stop] if isinstance(self.stop, str) else list(self.stop or [])
        self.stop_token_ids = list(self.stop_token_ids or [])
        if self.n < 1:
            raise ValueError(f'n must be at least 1, got {self.n}.')
        if self.temperature < 0:
            raise ValueError(f'temperature must be non-negative, got {self.temperature}.')
        if not 0 < self.top_p <= 1:
            raise ValueError(f'top_p must be in (0, 1], got {self.top_p}.')
        if self.top_k < -1:
            raise ValueError(f'top_k must be 0 (disable), or at least 1, got {self.top_k}.')
        if self.max_tokens is not None and self.max_tokens < 1:
            raise ValueError(f'max_tokens must be at least 1, got {self.max_tokens}.')
