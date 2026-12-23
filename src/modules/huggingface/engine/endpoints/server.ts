/**
 * The program inside a container of ours. It loads what is in the repository, the way the real one does (a handler.py of
 * its own, else a pipeline of transformers), and answers with what comes out of the weights.
 */
export const SERVER = `import json, os, sys, time, traceback
import _mirror

ROOT = '/workspace/repository'
os.chdir(ROOT)
sys.path.insert(0, ROOT)
TASK = os.environ.get('HF_TASK') or None


def log(text, level='INFO'):
    print(f"{time.strftime('%Y-%m-%d %H:%M:%S')} | {level:5} | {text}", flush=True)


def plain(value):
    if hasattr(value, 'tolist'):
        return value.tolist()
    if hasattr(value, 'item'):
        return value.item()
    if isinstance(value, (set, tuple)):
        return list(value)
    return str(value)


class Bad(Exception):
    pass


class Streamer:
    """Text as it is made, word by word."""

    def __init__(self, tokenizer, event):
        self.tokenizer, self.event, self.ids, self.sent, self.first = tokenizer, event, [], 0, True

    def put(self, value):
        if self.first:
            self.first = False
            return
        self.ids += value.reshape(-1).tolist()
        text = self.tokenizer.decode(self.ids, skip_special_tokens=True)
        if text.endswith('\\ufffd'):
            return
        if len(text) > self.sent:
            _mirror.call('endpoint.emit', {'id': self.event, 'text': text[self.sent:]})
            self.sent = len(text)

    def end(self):
        pass


def load():
    if os.path.exists('handler.py'):
        log('Found custom handler.py')
        from handler import EndpointHandler
        handler = EndpointHandler(ROOT)

        def ask(event):
            if 'inputs' not in event['body']:
                raise Bad(f"Body needs to provide a inputs key, received: {json.dumps(event['body'])[:200]}")
            return handler(event['body'])
        return None, ask
    import torch
    from transformers import pipeline
    log(f'Loading {os.environ.get("HF_MODEL_ID")} for {TASK}')
    own = {}
    if os.path.exists('config.json'):
        with open('config.json') as file:
            if json.load(file).get('auto_map'):
                # Whoever runs this put the code there or chose the repository.
                own['trust_remote_code'] = True
                log('The code of the model comes with the repository (trust_remote_code)')
    pipe = pipeline(TASK, model=ROOT, tokenizer=ROOT if os.path.exists('tokenizer.json') or os.path.exists('tokenizer_config.json') or os.path.exists('vocab.txt') else None, **own)
    count = sum(p.numel() for p in pipe.model.parameters())
    log(f'{type(pipe.model).__name__}, {count:,} parameters, {pipe.model.dtype}')

    def generate(event):
        body = event['body']
        tokenizer, model = pipe.tokenizer, pipe.model
        if event['kind'] == 'chat':
            if not getattr(tokenizer, 'chat_template', None):
                raise Bad('This model has no chat template, so it cannot chat. Use /v1/completions or send "inputs".')
            ids = tokenizer.apply_chat_template(body['messages'], add_generation_prompt=True, return_tensors='pt', return_dict=True)
        else:
            ids = tokenizer(body['prompt'], return_tensors='pt')
        given = ids['input_ids'].shape[-1]
        room = getattr(model.config, 'max_position_embeddings', None) or getattr(model.config, 'n_positions', None) or 4096
        if own and getattr(model.config, 'use_cache', True) is False:
            # It reads the last part of the text anew for every token, so the text may be longer than what it can see.
            room += given + 4096
        if given >= room:
            raise Bad(f'The input has {given} tokens. This model takes at most {room}.')
        most = max(1, min(int(body.get('max_tokens') or 128), room - given))
        heat = body.get('temperature')
        options = {'max_new_tokens': most}
        if heat is None:
            pass
        elif float(heat) <= 0:
            options['do_sample'] = False
        else:
            options.update(do_sample=True, temperature=float(heat))
        if body.get('top_p') is not None and options.get('do_sample'):
            options['top_p'] = float(body['top_p'])
        if body.get('seed') is not None:
            torch.manual_seed(int(body['seed']))
        if event.get('stream'):
            options['streamer'] = Streamer(tokenizer, event['id'])
        ids = {key: ids[key] for key in ('input_ids', 'attention_mask') if key in ids}
        with torch.no_grad():
            out = model.generate(**ids, **options)
        made = out[0][given:]
        return {'text': tokenizer.decode(made, skip_special_tokens=True), 'tokensIn': given, 'tokensOut': int(len(made)),
                'finish': 'length' if len(made) >= most else 'stop'}

    def answer(event):
        if event['kind'] != 'inputs':
            if not getattr(pipe, 'tokenizer', None) or not hasattr(pipe.model, 'generate') or TASK not in ('text-generation', 'text2text-generation'):
                raise Bad(f'This model does {TASK}. Send it "inputs" instead of a conversation.')
            return generate(event)
        body = event['body']
        given, options = body['inputs'], dict(body.get('parameters') or {})
        if TASK == 'text-generation':
            options = {key: value for key, value in options.items() if value is not None and key not in ('details', 'stream', 'decoder_input_details', 'watermark', 'truncate', 'stop')}
            return pipe(given, **options)
        if TASK == 'question-answering' and isinstance(given, dict):
            return pipe(**given, **options)
        if TASK == 'text-classification':
            options.setdefault('top_k', None)
            out = pipe(given, **options)
            return out if out and isinstance(out[0], list) else [out]
        return pipe(given, **options)

    return pipe, answer


try:
    started = time.time()
    _, answer = load()
    log(f'Application startup complete after {time.time() - started:.1f}s')
except BaseException as error:
    traceback.print_exc()
    log('Application startup failed. Exiting.', 'ERROR')
    _mirror.call('endpoint.failed', {'error': f'{type(error).__name__}: {error}'[:600]})
    sys.exit(3)

_mirror.call('endpoint.ready', {})
while True:
    event = _mirror.call('endpoint.next')
    if event is None:
        break
    began = time.time()
    try:
        value = json.loads(json.dumps(answer(event), default=plain))
        _mirror.call('endpoint.done', {'id': event['id'], 'value': value, 'ms': int((time.time() - began) * 1000)})
    except Bad as error:
        _mirror.call('endpoint.done', {'id': event['id'], 'error': str(error), 'status': 422})
    except Exception as error:
        traceback.print_exc()
        _mirror.call('endpoint.done', {'id': event['id'], 'error': f'{type(error).__name__}: {error}'[:600], 'status': 500})
`;
