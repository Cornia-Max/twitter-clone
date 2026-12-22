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
