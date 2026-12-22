import dataclasses


@dataclasses.dataclass
class CompletionOutput:
    index: int
    text: str
    token_ids: list
    cumulative_logprob: float = None
    logprobs: list = None
    finish_reason: str = None
    stop_reason: object = None
    lora_request: object = None

    def finished(self):
        return self.finish_reason is not None


@dataclasses.dataclass
class RequestOutput:
    request_id: str
    prompt: str
    prompt_token_ids: list
    prompt_logprobs: list
    outputs: list
    finished: bool
    metrics: object = None
    lora_request: object = None
    num_cached_tokens: int = 0
