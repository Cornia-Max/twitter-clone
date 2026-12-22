"""
`transformers chat <model>` talks to a server that `transformers serve` runs in another shell. A phone has no room for the
model twice, so without a server the same program loads the model itself. The screen, the commands (!help, !set, !save)
and the way it generates are those of the library.
"""
import json
import types

_state = {'local': False, 'said': False}


class _Client:
    """The part of AsyncInferenceClient that the chat uses, answered by the model in this process."""

    def __init__(self, *_args, **_options):
        self._loaded = None

    async def __aenter__(self):
        return self

    async def __aexit__(self, *_):
        return None

    async def chat_completion(self, messages, model=None, extra_body=None, **_options):
        config = json.loads((extra_body or {}).get('generation_config') or '{}')
        return _answer(*load(model), messages, config)


_models = {}


def load(name):
    if name not in _models:
        import torch
        import transformers
        tokenizer = transformers.AutoTokenizer.from_pretrained(name)
        model = transformers.AutoModelForCausalLM.from_pretrained(name)
        _models[name] = model.to('cuda' if torch.cuda.is_available() else 'cpu').eval(), tokenizer
    return _models[name]


def _prompt(tokenizer, messages):
    if tokenizer.chat_template:
        return tokenizer.apply_chat_template(messages, add_generation_prompt=True, return_tensors='pt', return_dict=True)
    if not _state['said']:
        _state['said'] = True
        print('[mirrorworld] The tokenizer of this model has no chat template: it was not trained on conversations. It goes '
              'on writing from your text.\n')
    return tokenizer(messages[-1]['content'], return_tensors='pt')


async def _answer(model, tokenizer, messages, options):
    """One token per call of generate(), with the cache kept in between: what a streamer in a second thread would show."""
    import transformers
    known = {k: v for k, v in options.items() if v is not None and not k.startswith('_') and k != 'transformers_version'}
    limit = known.pop('max_new_tokens', None) or 256
    ids = _prompt(tokenizer, messages)['input_ids'].to(model.device)
    start, shown, cache = ids.shape[1], '', transformers.DynamicCache(config=model.config)
    ends = known.pop('eos_token_id', None) or model.generation_config.eos_token_id
    if ends is None:
        ends = tokenizer.eos_token_id
    ends = set(ends if isinstance(ends, list) else [ends])
    pad = tokenizer.pad_token_id if tokenizer.pad_token_id is not None else next(iter(ends))
    finish = 'length'
    room = getattr(model.config, 'max_position_embeddings', None)
    # The argument was renamed on the way.
    held = 'cache' if hasattr(transformers.generation.utils, 'ALL_CACHE_NAMES') else 'past_key_values'
    for _ in range(limit):
        if room and ids.shape[1] >= room:
            break
        made = model.generate(ids, max_new_tokens=1, return_dict_in_generate=True, pad_token_id=pad, **known,
                              **{held: cache})
        ids, cache = made.sequences, getattr(made, held)
        if ids[0, -1].item() in ends:
            finish = 'stop'
            break
        text = tokenizer.decode(ids[0, start:], skip_special_tokens=True)
        # Half a character waits for its other half.
        if len(text) > len(shown) and not text.endswith('\ufffd'):
            yield _chunk(text[len(shown):])
            shown = text
    yield _chunk('', finish)
    yield types.SimpleNamespace(choices=[], usage=types.SimpleNamespace(completion_tokens=ids.shape[1] - start))


def _chunk(text, finish=None):
    delta = types.SimpleNamespace(content=text)
    return types.SimpleNamespace(choices=[types.SimpleNamespace(delta=delta, finish_reason=finish)], usage=None)


def adjust(module):
    asked, client, shown = module.Chat.check_health, module.AsyncInferenceClient, module.RichInterface.print_model_load

    def check_health(url):
        try:
            return asked(url)
        except ValueError as error:
            if not str(error).startswith('No server'):
                raise
            _state['local'] = True
            return True

    def print_model_load(self, model):
        if not _state['local']:
            return shown(self, model)
        load(model)
        self._console.print()
        return None

    module.Chat.check_health = staticmethod(check_health)
    module.RichInterface.print_model_load = print_model_load
    module.AsyncInferenceClient = lambda *args, **options: (_Client if _state['local'] else client)(*args, **options)
