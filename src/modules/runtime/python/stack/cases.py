"""Checks of public/py/stack that need no downloaded library. Prints {check: what went wrong or null} as JSON."""
import contextlib
import io
import json
import os
import sys
import tempfile
import traceback

sys.dont_write_bytecode = True
root = sys.argv[1]
sys.path[:0] = [root + '/lib', root + '/stack']
import torch  # noqa: E402
from _stack import torch_extra, unknown  # noqa: E402

torch_extra.adjust(torch)
unknown.guard(torch)
CHECKS = {}


def check(function):
    CHECKS[function.__name__] = function
    return function


def without_values(*shape):
    from torch._tensor import abstract
    return abstract(shape, torch.float32, torch.device('cpu'))


def refused(function):
    try:
        value = function()
    except torch.NotComputedError:
        return
    raise AssertionError(f'gave {value!r}')


@check
def unknown_values_stay_unknown():
    big = without_values(4)
    known = torch.ones(4)
    for made in (big + known, known * big, torch.where(known > 0, big, known), torch.stack([known, big]).sum()):
        assert unknown._is_unknown(made)
    total = torch.zeros(4)
    total[1:3] = big[:2]
    refused(lambda: total.sum().item())
    assert (known + 1).sum().item() == 8


@check
def a_step_with_an_unknown_gradient_leaves_no_old_numbers():
    for make in (torch.optim.AdamW, torch.optim.SGD, lambda p: torch.optim.SGD(p, momentum=0.9)):
        weight, known = torch.nn.Parameter(torch.ones(3)), torch.nn.Parameter(torch.ones(3))
        optimizer = make([weight, known])
        for gradient in (torch.ones(3), without_values(3)):
            weight.grad, known.grad = gradient, torch.ones(3)
            optimizer.step()
        refused(weight.tolist)
        for name, value in optimizer.state[weight].items():
            assert value == 2 if name == 'step' else unknown._is_unknown(value), name
        assert known.tolist()[0] < 1


@check
def trainers_read_not_computed_instead_of_a_number():
    loss = without_values()
    with unknown.reported():
        value = loss.item()
    assert isinstance(value, float) and value != value and str(value) == f'{value:.4f}' == 'not computed'
    assert unknown.plain([{'loss': value, 'step': 3}]) == [{'loss': None, 'step': 3}]
    refused(loss.item)


@check
def wandb_writes_the_run_to_disk():
    import wandb
    err = io.StringIO()
    with contextlib.redirect_stderr(err):
        run = wandb.init(project='demo', config={'lr': 0.1})
        for step in range(3):
            wandb.log({'loss': 1 / (step + 1), 'unknown': unknown.NotComputed()})
        wandb.log({'late': 1}, step=1)
        wandb.finish()
    with open(run.dir + '/wandb-history.jsonl') as file:
        rows = [json.loads(line) for line in file]
    assert [round(row['loss'], 3) for row in rows] == [1, 0.5, 0.333] and rows[0]['unknown'] is None
    with open(run.dir + '/wandb-summary.json') as file:
        assert json.load(file)['_step'] == 2
    with open(run.dir + '/config.yaml') as file:
        assert 'lr:\n  value: 0.1' in file.read()
    said = err.getvalue()
    assert 'recorded on this machine only' in said and 'loss █▃▁' in said and 'less than the current step' in said, said


@check
def wandb_is_silent_when_disabled():
    import wandb
    err = io.StringIO()
    with contextlib.redirect_stderr(err):
        with wandb.init(mode='disabled') as run:
            run.log({'a': 1})
    assert not err.getvalue() and run.summary['a'] == 1
    try:
        wandb.log({'a': 1})
    except wandb.Error as error:
        assert 'wandb.init()' in str(error)
    else:
        raise AssertionError('logged without a run')


class Rows(list):
    def map(self, function, batched, num_proc):
        columns = {name: [row[name] for row in self] for name in self[0]}
        new = function(columns)
        return Rows({**row, **{name: new[name][i] for name in new}} for i, row in enumerate(self))

    def filter(self, function):
        return Rows(filter(function, self))


@check
def unsloth_trains_on_answers_only():
    from types import SimpleNamespace
    from unsloth.chat_templates import train_on_responses_only

    def tokenizer(text, add_special_tokens):
        return {'input_ids': [ord(c) for c in text]}
    trainer = SimpleNamespace(train_dataset=Rows([{'input_ids': [ord(c) for c in 'U:hiA:yoU:okA:no']}]), eval_dataset=None)
    train_on_responses_only(trainer, instruction_part='U:', response_part='A:', tokenizer=tokenizer)
    labels = trainer.train_dataset[0]['labels']
    assert ''.join('.' if i == -100 else chr(i) for i in labels) == '......yo......no', labels


@check
def tokenizers_train_and_merge():
    from tokenizers import Tokenizer, models, pre_tokenizers, trainers
    tokenizer = Tokenizer(models.BPE(unk_token='[UNK]'))
    tokenizer.pre_tokenizer = pre_tokenizers.Whitespace()
    tokenizer.train_from_iterator(['low low low lower newest newest widest'],
                                  trainers.BpeTrainer(vocab_size=40, special_tokens=['[UNK]'], show_progress=False))
    out = tokenizer.encode('low newest?')
    assert out.tokens == ['low', 'newest', '[UNK]'] and out.offsets == [(0, 3), (4, 10), (10, 11)], (out.tokens, out.offsets)
    assert Tokenizer.from_str(tokenizer.to_str()).encode('widest').ids == tokenizer.encode('widest').ids


@check
def vllm_refuses_impossible_sampling():
    from vllm.sampling_params import SamplingParams
    assert SamplingParams(stop='x').stop == ['x']
    for wrong in ({'temperature': -1}, {'top_p': 0}, {'n': 0}, {'max_tokens': 0}):
        try:
            SamplingParams(**wrong)
        except ValueError:
            continue
        raise AssertionError(wrong)


OWN_MODEL = """import sys
import torch
import torch.nn as nn
WIDTH = int(sys.argv[1])
MEAN = torch.tensor([2.0, 4.0])
class Scale(nn.Module):
    def forward(self, x): return x / WIDTH
class Price(nn.Module):
    def __init__(self):
        super().__init__(); self.scale = Scale(); self.out = nn.Linear(2, 1)
    def forward(self, x): return self.out(self.scale(x - MEAN))
if __name__ == '__main__':
    print('trains')
"""


@check
def an_own_network_becomes_loadable_from_its_script():
    import _loadable
    folder = os.getcwd()
    _loadable.ROOT, _loadable.MADE = f'{folder}/repository', f'{folder}/made'
    os.makedirs(_loadable.ROOT)
    with open(f'{_loadable.ROOT}/train.py', 'w') as file:
        file.write(OWN_MODEL)
    weight, bias = torch.tensor([[3.0, 5.0]]), torch.tensor([1.0])
    torch.save({'model': {'_orig_mod.out.weight': weight, '_orig_mod.out.bias': bias}, 'step': 7}, f'{_loadable.ROOT}/last.pt')
    maker = _loadable.Maker()
    try:
        seen = maker.peek({'weights': ['last.pt'], 'code': ['train.py'], 'pasted': [], 'texts': []})
        assert (seen['weights'], seen['keys'], seen['wrap'], seen['count'], seen['builds']) == ('last.pt', ['model'], '_orig_mod.', 2, True), seen
        plan = {'kind': 'other', 'why': '', 'name': 'Price', 'constants': '', 'config': '{}', 'build': 'return Price()', 'logits': '',
                'context': 0, 'tokenizer': 'script', 'tokenizer_id': '', 'vocabulary': '', 'encode': '', 'decode': '', 'start_token': -1,
                'stop_token': -1, 'sample': '', 'answer': 'return {"price": network(torch.tensor([inputs])).item()}', 'example': '[4.0, 6.0]'}
        try:
            maker.make({'plan': plan, 'config': {}})
        except _loadable.Problem as problem:
            assert 'WIDTH' in str(problem) and 'constants' in str(problem), problem
        else:
            raise AssertionError('took a line that reads the arguments of the training')
        made = maker.make({'plan': plan | {'constants': 'WIDTH = 2', 'build': 'from train import (\n    Price as Net,\n)\nreturn Net()'}, 'config': {}})
        assert 'from train' not in made['files'][0]['text'], 'the file is loaded where there is no train.py'
        # (4-2)/2 * 3 + (6-4)/2 * 5 + 1
        assert json.loads(made['text']) == {'price': 9.0} and made['tensors'] == 2, made
        assert [file['path'] for file in made['files']] == ['handler.py'], made['files']
        maker.wrap, maker.state = '', {'norm.weight': bias}
        loaded = {'network.layers.0.norm.weight': weight, 'network.norm.weight': bias}
        maker.same(type('Loaded', (), {'state_dict': lambda self: loaded})())
        assert 'class Scale' in made['files'][0]['text'] and 'trains' not in made['files'][0]['text']
    finally:
        os.chdir(folder)


@check
def gpus_that_share_a_batch_each_give_a_loss():
    import warnings
    nn = torch.nn
    torch.manual_seed(0)
    network, batch, labels = nn.Linear(4, 3), torch.randn(6, 4), torch.tensor([0, 1, 2, 0, 1, 2])

    class Model(nn.Module):
        def __init__(self):
            super().__init__()
            self.inner = network

        def forward(self, x, y=None):
            out = self.inner(x)
            return {'logits': out, 'loss': nn.functional.cross_entropy(out, y, reduction='sum') / 6, 'cache': None}
    whole = Model()(batch, labels)
    with warnings.catch_warnings():
        warnings.simplefilter('ignore')
        shared = nn.DataParallel(Model(), device_ids=[0, 1])(batch, y=labels)
    # The Trainer takes the mean over the GPUs and multiplies by their number: with one loss for all it would show twice too much.
    assert shared['loss'].shape == (2,) and shared['cache'] is None
    assert abs(shared['loss'].mean().item() * 2 - whole['loss'].item()) < 1e-6
    assert (shared['logits'] - whole['logits']).abs().max().item() < 1e-6
    assert nn.DataParallel(Model(), device_ids=[0])(batch, labels)['loss'].dim() == 0


results = {}
with tempfile.TemporaryDirectory() as folder:
    os.chdir(folder)
    for name, function in CHECKS.items():
        try:
            with contextlib.redirect_stdout(io.StringIO()):
                function()
            results[name] = None
        except ModuleNotFoundError as error:
            # Not every machine has the packages that Pyodide brings along.
            if error.name not in ('regex', 'tqdm', 'yaml'):
                raise
            print(f'{name} needs {error.name}', file=sys.stderr)
        except Exception:
            results[name] = traceback.format_exc()[-1500:]
    os.chdir('/')
print(json.dumps(results))
