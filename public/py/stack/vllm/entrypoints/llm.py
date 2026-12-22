import itertools
import logging
import sys
import time

import torch
from tqdm import tqdm

from vllm.outputs import CompletionOutput, RequestOutput
from vllm.sampling_params import SamplingParams


def _log(where, text):
    print(f'INFO {time.strftime("%m-%d %H:%M:%S")} [{where}] {text}', file=sys.stderr, flush=True)


class LLM:
    def __init__(self, model, tokenizer=None, tokenizer_mode='auto', trust_remote_code=False, tensor_parallel_size=1,
                 dtype='auto', quantization=None, revision=None, seed=0, gpu_memory_utilization=0.9, max_model_len=None,
                 enforce_eager=False, **_):
        from transformers import AutoConfig, AutoModelForCausalLM, AutoTokenizer
        if not torch.cuda.is_available():
            raise RuntimeError('Failed to infer device type, please set the environment variable `VLLM_LOGGING_LEVEL=DEBUG` to turn '
                               'on verbose logging to help debug the issue.')
        if tensor_parallel_size > torch.cuda.device_count():
            raise ValueError(f'World size ({tensor_parallel_size}) is larger than the number of available GPUs '
                             f'({torch.cuda.device_count()}) in this node.')
        config = AutoConfig.from_pretrained(model, revision=revision, trust_remote_code=trust_remote_code)
        longest = getattr(config.get_text_config(), 'max_position_embeddings', 2048)
        if max_model_len and max_model_len > longest:
            raise ValueError(f'User-specified max_model_len ({max_model_len}) is greater than the derived max_model_len '
                             f'(max_position_embeddings={longest} or model_max_length=None in model\'s config.json).')
        self.max_model_len, self.model_name = max_model_len or longest, model
        _log('model.py', f'Resolved architecture: {(config.architectures or ["?"])[0]}')
        _log('model.py', f'Using max model len {self.max_model_len}')
        kind = getattr(config, 'dtype', None) or torch.bfloat16
        kind = getattr(torch, dtype) if isinstance(dtype, str) and dtype != 'auto' else kind if dtype == 'auto' else dtype
        if kind is torch.float32:
            kind = torch.bfloat16
        self._tokenizer = AutoTokenizer.from_pretrained(tokenizer or model, revision=revision, trust_remote_code=trust_remote_code)
        started, before = time.time(), torch.cuda.memory_allocated()
        options = {'device_map': 'auto'} if tensor_parallel_size > 1 else {'device_map': {'': 0}}
        level = logging.getLogger('transformers').level
        self._model = AutoModelForCausalLM.from_pretrained(model, revision=revision, dtype=kind,
                                                           trust_remote_code=trust_remote_code, **options).eval()
        logging.getLogger('transformers').setLevel(level)
        used = torch.cuda.memory_allocated() - before
        _log('gpu_model_runner.py', f'Model loading took {used / 2 ** 30:.4f} GiB and {time.time() - started:.6f} seconds')
        text = config.get_text_config()
        width = getattr(text, 'head_dim', None) or text.hidden_size // text.num_attention_heads
        per_token = 2 * text.num_hidden_layers * (getattr(text, 'num_key_value_heads', None) or text.num_attention_heads) * \
            width * kind.itemsize
        total = torch.cuda.get_device_properties(0).total_memory * tensor_parallel_size
        room = int(total * gpu_memory_utilization) - used
        if room <= 0:
            raise ValueError('No available memory for the cache blocks. Try increasing `gpu_memory_utilization` when initializing the '
                             'engine.')
        tokens = room // per_token // 16 * 16
        _log('kv_cache_utils.py', f'GPU KV cache size: {tokens:,} tokens')
        _log('kv_cache_utils.py', f'Maximum concurrency for {self.max_model_len:,} tokens per request: '
                                  f'{tokens / self.max_model_len:.2f}x')
        if tokens < self.max_model_len:
            raise ValueError(f'To serve at least one request with the model\'s max seq len ({self.max_model_len}), '
                             f'({self.max_model_len * per_token / 2 ** 30:.2f} GiB KV cache is needed, which is larger than the '
                             f'available KV cache memory ({room / 2 ** 30:.2f} GiB). Try increasing `gpu_memory_utilization` or '
                             'decreasing `max_model_len` when initializing the engine.')
        cards = range(tensor_parallel_size)
        self._cache = [torch.empty(room // tensor_parallel_size, dtype=torch.uint8, device=f'cuda:{i}') for i in cards]
        self._ids = itertools.count()
        self._seed = seed

    def get_tokenizer(self):
        return self._tokenizer

    def get_default_sampling_params(self):
        kept = {k: v for k, v in self._model.generation_config.to_dict().items() if v is not None and
                k in ('temperature', 'top_p', 'top_k', 'repetition_penalty')}
        return SamplingParams(**kept)

    def _prompt(self, prompt):
        if isinstance(prompt, dict):
            if 'prompt_token_ids' in prompt:
                return prompt.get('prompt'), list(prompt['prompt_token_ids'])
            prompt = prompt['prompt']
        if isinstance(prompt, (list, tuple)):
            return None, list(prompt)
        return prompt, self._tokenizer(prompt)['input_ids']

    def _run(self, text, ids, params):
        if len(ids) > self.max_model_len:
            raise ValueError(f'The decoder prompt (length {len(ids)}) is longer than the maximum model length of '
                             f'{self.max_model_len}. Make sure that `max_model_len` is no smaller than the number of text tokens.')
        room = self.max_model_len - len(ids)
        sampled = params.temperature > 1e-5
        options = {'do_sample': sampled}
        if sampled:
            options |= {'temperature': params.temperature, 'top_p': params.top_p, 'top_k': max(params.top_k, 0)}
            options |= {'min_p': params.min_p} if params.min_p else {}
        else:
            options |= {'temperature': None, 'top_p': None, 'top_k': None}
        ends = [] if params.ignore_eos else self._model.generation_config.eos_token_id
        ends = [ends] if isinstance(ends, int) else list(ends or [])
        ends += params.stop_token_ids
        with torch.no_grad():
            out = self._model.generate(
                torch.tensor([ids], device='cuda:0'), attention_mask=torch.ones(1, len(ids), dtype=torch.long, device='cuda:0'),
                max_new_tokens=min(params.max_tokens or room, room), min_new_tokens=params.min_tokens or None,
                num_return_sequences=params.n, repetition_penalty=params.repetition_penalty, eos_token_id=ends or None,
                pad_token_id=self._tokenizer.pad_token_id or (ends or [0])[0], use_cache=True, output_scores=True,
                return_dict_in_generate=True, **({'stop_strings': params.stop, 'tokenizer': self._tokenizer} if params.stop else {}),
                **options)
            scores = self._model.compute_transition_scores(out.sequences, out.scores, normalize_logits=True)
        return [self._completion(i, row[len(ids):].tolist(), line.tolist(), ends, params)
                for i, (row, line) in enumerate(zip(out.sequences, scores))]

    def _completion(self, index, tokens, scores, ends, params):
        end = next((i for i, token in enumerate(tokens) if token in ends), None)
        reason, stop = 'length', None
        if end is not None:
            stop = tokens[end] if tokens[end] in params.stop_token_ids else None
            tokens, scores, reason = tokens[:end + 1], scores[:end + 1], 'stop'
        text = self._tokenizer.decode(tokens, skip_special_tokens=params.skip_special_tokens)
        found = [(text.find(s), s) for s in params.stop if s in text]
        if found:
            at, stop = min(found)
            text, reason = text[:at + len(stop)] if params.include_stop_str_in_output else text[:at], 'stop'
        total = float(sum(scores)) if params.logprobs is not None else None
        kept = [{token: score} for token, score in zip(tokens, scores)] if params.logprobs is not None else None
        return CompletionOutput(index, text, tokens, total, kept, reason, stop)

    def generate(self, prompts, sampling_params=None, use_tqdm=True, lora_request=None, **_):
        single = isinstance(prompts, (str, dict)) or isinstance(prompts, (list, tuple)) and prompts and isinstance(prompts[0], int)
        prompts = [prompts] if single else list(prompts)
        params = sampling_params or self.get_default_sampling_params()
        params = list(params) if isinstance(params, (list, tuple)) else [params] * len(prompts)
        if len(params) != len(prompts):
            raise ValueError('The lengths of prompts and params must be the same.')
        results, started, read, written = [], time.time(), 0, 0
        torch.manual_seed(self._seed if params and params[0].seed is None else params[0].seed) if params else None
        bar = tqdm(total=len(prompts), desc='Processed prompts', dynamic_ncols=True, disable=not use_tqdm,
                   postfix='est. speed input: 0.00 toks/s, output: 0.00 toks/s')
        for prompt, wanted in zip(prompts, params):
            text, ids = self._prompt(prompt)
            outputs = self._run(text, ids, wanted)
            read, written = read + len(ids), written + sum(len(o.token_ids) for o in outputs)
            results.append(RequestOutput(str(next(self._ids)), text, ids, None, outputs, True))
            spent = max(time.time() - started, 1e-6)
            bar.postfix = f'est. speed input: {read / spent:.2f} toks/s, output: {written / spent:.2f} toks/s'
            bar.update()
        bar.close()
        return results

    def chat(self, messages, sampling_params=None, use_tqdm=True, lora_request=None, chat_template=None,
             add_generation_prompt=True, **options):
        many = messages and isinstance(messages[0], list)
        prompts = [{'prompt_token_ids': self._tokenizer.apply_chat_template(
            talk, chat_template=chat_template, add_generation_prompt=add_generation_prompt, tokenize=True, return_dict=False,
            **(options.get('chat_template_kwargs') or {}))} for talk in (messages if many else [messages])]
        results = self.generate(prompts, sampling_params, use_tqdm)
        for result in results:
            result.prompt = self._tokenizer.decode(result.prompt_token_ids)
        return results

    def sleep(self, level=1):
        self._cache = []

    def wake_up(self, tags=None):
        return None
