"""
Weights of a network somebody designed alone are only numbers: transformers cannot know how they belong together. On the Hub
one adds what is missing: config.json with `auto_map`, modeling_<name>.py, a tokenizer. This module does the mechanical part
of it. The definitions are copied from the training script word for word, the glue between them and transformers comes from
whoever has read the script, and nothing counts before the weights were loaded into it, every tensor in its place.

`main()` runs in a container of its own and takes its orders from the page: `peek` says what is in the repository, `make`
writes the files and tries them.
"""
import ast
import builtins
import importlib
import io
import json
import math
import os
import pickle
import re
import shutil
import symtable
import sys
import time
import traceback
from collections import OrderedDict
from collections.abc import Mapping

ROOT = '/workspace/repository'
MADE = '/workspace/made'
#: Characters of code that are handed over. More costs money and says little.
MUCH = 60_000


class Problem(Exception):
    """Something the next attempt can do better."""


# -- weights --------------------------------------------------------------------------------------------------------------


class _Stub:
    """Stands for an object of a class that only the training script knows."""

    def __init__(self, *args, **kwargs):
        pass

    def __setstate__(self, state):
        self.__dict__.update(state if isinstance(state, dict) else {})


class _Unpickler(pickle.Unpickler):
    def find_class(self, module, name):
        try:
            return super().find_class(module, name)
        except (AttributeError, ImportError):
            return type(name, (_Stub,), {})


class _AnyPickle:
    """`pickle` for files with whole objects in them."""
    __name__ = 'pickle'
    Unpickler = _Unpickler
    UnpicklingError = pickle.UnpicklingError

    @staticmethod
    def load(file, **options):
        return _Unpickler(file, **options).load()

    @staticmethod
    def loads(data, **options):
        return _Unpickler(io.BytesIO(data), **options).load()


def _inside(module, prefix=''):
    """The tensors of a module that was saved as a whole."""
    out = OrderedDict()
    fields = module.__dict__
    hidden = fields.get('_non_persistent_buffers_set') or ()
    for group in ('_parameters', '_buffers'):
        for name, value in (fields.get(group) or {}).items():
            if value is not None and not (group == '_buffers' and name in hidden):
                out[prefix + name] = value
    for name, child in (fields.get('_modules') or {}).items():
        if child is not None:
            out.update(_inside(child, f'{prefix}{name}.'))
    return out


def state_in(value):
    """(keys that lead there, tensors by name): the largest set of named tensors in what a script saved."""
    import torch
    best = [0, [], None]

    def walk(value, path):
        if hasattr(value, '__dict__') and '_modules' in value.__dict__:
            value = _inside(value)
        if not isinstance(value, Mapping):
            return
        named = OrderedDict((name, one) for name, one in value.items() if isinstance(name, str) and isinstance(one, torch.Tensor))
        size = sum(one.numel() for one in named.values())
        if named and size > best[0] and len(named) * 2 > len(value):
            best[:] = [size, path, named]
        if len(path) < 3:
            for name, one in value.items():
                if not isinstance(one, torch.Tensor):
                    walk(one, [*path, str(name)])
    walk(value, [])
    return best[1], best[2]


def _number(path):
    return [int(n) for n in re.findall(r'\d+', path)]


def choose(paths):
    """The file with the finished model. Loose files at the top come first, then the last checkpoint."""
    def rank(path):
        name = path.rsplit('/', 1)[-1]
        return (path.count('/'), {'model.safetensors': 0, 'pytorch_model.bin': 1}.get(name, 2),
                not re.search(r'final|best|last', path), [-n for n in _number(path)], path)
    return sorted(paths, key=rank)[0]


def read(path):
    """(keys that lead to it, tensors by name, what else is in the file)"""
    import torch
    shards = re.sub(r'-\d{5}-of-(\d{5})\.', r'-*-of-\1.', path)
    if path.endswith('.safetensors'):
        from safetensors.torch import load_file
        import glob
        state = OrderedDict()
        for one in sorted(glob.glob(shards)) if shards != path else [path]:
            state.update(load_file(one))
        return [], state, {}
    try:
        value = torch.load(path, map_location='cpu', weights_only=False)
    except (AttributeError, ImportError):
        value = torch.load(path, map_location='cpu', weights_only=False, pickle_module=_AnyPickle)
    keys, state = state_in(value)
    if state is None:
        raise Problem(f'{os.path.basename(path)} has no named tensors in it.')
    rest = {}
    if keys and isinstance(value, Mapping):
        rest = {str(name): one for name, one in value.items() if str(name) != keys[0]}
    return keys, state, rest


def short(value, room=1500):
    """What a checkpoint says about itself besides its tensors, without the state of the optimizer."""
    import torch

    def plain(one, depth=0):
        if isinstance(one, torch.Tensor):
            return f'<tensor {tuple(one.shape)}>'
        if hasattr(one, '__dict__') and not isinstance(one, type):
            one = one.__dict__
        if isinstance(one, Mapping):
            return {str(k): plain(v, depth + 1) for k, v in list(one.items())[:60]} if depth < 3 else '...'
        if isinstance(one, (list, tuple, set)):
            few = [plain(v, depth + 1) for v in list(one)[:300]]
            return few if len(few) == len(one) else [*few, '...']
        return one if isinstance(one, (int, float, bool, str, type(None))) else str(one)[:100]
    out = {}
    for name, one in value.items():
        if re.search(r'optim|sched|scaler|rng', name):
            continue
        text = json.dumps(plain(one), default=str)
        out[name] = text if len(text) <= room else text[:room] + '...'
    return out


def listing(state):
    """The tensors in few lines: layers that repeat stand once."""
    groups = OrderedDict()
    for name, tensor in state.items():
        key = re.sub(r'(^|\.)\d+(?=\.)', r'\1#', name), tuple(tensor.shape), str(tensor.dtype)
        groups.setdefault(key, []).append(name)
    return [f'{names[0]}{f" ... {names[-1]} ({len(names)} of them)" if len(names) > 1 else ""} {list(shape)} {dtype[6:]}'
            for (_, shape, dtype), names in groups.items()]


def wrapped(state):
    """torch.compile and DistributedDataParallel put a name of their own in front of every tensor."""
    for prefix in ('module._orig_mod.', '_orig_mod.module.', '_orig_mod.', 'module.'):
        if state and all(name.startswith(prefix) for name in state):
            return prefix
    return ''


# -- code -----------------------------------------------------------------------------------------------------------------


def programs(path, text):
    """[(name, Python code)] in a file: itself, the cells of a notebook, or what a shell script writes with <<EOF."""
    if path.endswith('.py'):
        return [(path, text)]
    if path.endswith('.ipynb'):
        cells = [c for c in json.loads(text).get('cells', []) if c.get('cell_type') == 'code']
        code = '\n\n'.join(''.join(c.get('source', [])) for c in cells)
        return [(path, re.sub(r'^([ \t]*)[%!].*$', r'\1pass', code, flags=re.M))]
    out = []
    for match in re.finditer(r'^[^\n]*<<-?\s*([\'"]?)(\w+)\1([^\n]*)\n(.*?)^\s*\2\s*$', text, re.M | re.S):
        if re.search(r'^\s*(import|from)\s+\w+', match[4], re.M):
            name = re.search(r'([\w./-]+\.py)\b', match[0].split('\n', 1)[0])
            out.append((name[1].rsplit('/', 1)[-1] if name else f'{path}_{len(out) + 1}.py', match[4]))
    if not out and re.search(r'^\s*(import|from)\s+\w+', text, re.M):
        out.append((path, text))
    return out


def _globals(code):
    """(names a piece of code takes from around it, names it binds there)"""
    table = symtable.symtable(code, 'code', 'exec')
    used, bound = set(), set()
    for symbol in table.get_symbols():
        if symbol.is_assigned() or symbol.is_imported() or symbol.is_namespace():
            bound.add(symbol.get_name())
        if symbol.is_referenced():
            used.add(symbol.get_name())

    def inner(table):
        for symbol in table.get_symbols():
            if symbol.is_global() and symbol.is_referenced():
                used.add(symbol.get_name())
        for child in table.get_children():
            inner(child)
    for child in table.get_children():
        inner(child)
    for node in ast.walk(ast.parse(code)):
        for note in (getattr(node, 'annotation', None), getattr(node, 'returns', None)):
            for one in ast.walk(note) if note is not None else ():
                if isinstance(one, ast.Name):
                    used.add(one.id)
                elif isinstance(one, ast.Constant) and isinstance(one.value, str) and one.value.isidentifier():
                    used.add(one.value)
    return used, bound


#: What a line at the top of a script may call and still mean the same when somebody only loads the model.
_HARMLESS = {'dict', 'list', 'tuple', 'set', 'sorted', 'len', 'range', 'int', 'float', 'str', 'bool', 'max', 'min', 'round', 'abs',
             'sum', 'zip', 'enumerate', 'map', 'filter', 'getLogger', 'getenv', 'get', 'join', 'is_available', 'device', 'compile', 'sqrt', 'log', 'pi',
             'namedtuple', 'TypeVar', 'tensor', 'partial', 'chr', 'ord', 'split', 'strip', 'is_bf16_supported', 'items',
             'keys', 'values', 'dataclass', 'field', 'lower', 'upper', 'replace', 'arange', 'encode', 'decode', 'device_count'}


class Source:
    """One file of code as a list of statements that can be taken one by one."""

    def __init__(self, path, text):
        self.path, self.text = path, text
        #: Code that was only pasted has no name anybody would know.
        self.title = 'the training script' if path.startswith('pasted-') else path
        self.module = path.rsplit('/', 1)[-1].removesuffix('.py')
        lines = text.split('\n')
        self.parts, self.binds = [], {}
        for node in ast.parse(text).body:
            if isinstance(node, ast.If) and '__name__' in ast.unparse(node.test):
                continue
            first = min([node.lineno, *(d.lineno for d in getattr(node, 'decorator_list', []))])
            code = '\n'.join(lines[first - 1:node.end_lineno])
            if isinstance(node, ast.ImportFrom) and node.module == '__future__':
                continue
            used, bound = _globals(code) if code.strip() else (set(), set())
            self.parts.append({'node': node, 'line': first, 'code': code, 'used': used, 'binds': bound})
            for name in bound:
                self.binds.setdefault(name, []).append(len(self.parts) - 1)

    @property
    def future(self):
        return bool(re.search(r'^from __future__ import .*annotations', self.text, re.M))

    def problem(self, part):
        """Why this line cannot run while somebody only loads the model."""
        node = part['node']
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef, ast.Import, ast.ImportFrom, ast.Try)):
            return None
        for one in ast.walk(node):
            if isinstance(one, ast.Attribute) and one.attr == 'argv':
                return 'it reads the command line'
            if isinstance(one, ast.Call):
                name = one.func.attr if isinstance(one.func, ast.Attribute) else getattr(one.func, 'id', '')
                if name not in _HARMLESS:
                    return f'it calls {name or "something"}()'
        return f'it has {len(part["code"]):,} characters' if len(part['code']) > 20_000 else None


def sources_of(files):
    out = []
    for path, text in files:
        try:
            for name, code in programs(path, text):
                out.append(Source(name, code))
        except (SyntaxError, ValueError) as error:
            print(f'{path} cannot be read as Python: {error}')
    return out


def _is_module(part):
    return isinstance(part['node'], ast.ClassDef) and re.search(r'^class \w+\(.*\b(Module|nn\.\w+|\w*Block|\w*Layer)\b', part['code'], re.M)


def main_source(sources, state):
    """The file that builds the network: it has the words the tensors are named with."""
    words = {word for name in state for word in name.split('.') if not word.isdigit() and len(word) > 1}

    def score(source):
        known = sum(1 for word in words if re.search(rf'\b{re.escape(word)}\b', source.text))
        return known + 3 * sum(1 for part in source.parts if _is_module(part))
    return max(sources, key=score, default=None)


def take(sources, first, wanted, given=(), anything=False):
    """The statements `wanted` names stand for, with everything these need, in the order of the files."""
    by_module = {source.module: source for source in sources}
    chosen, missing, seen = {}, [], set()

    def find(name, source, asked):
        if (name, source.path) in seen or name in given:
            return
        seen.add((name, source.path))
        if name not in source.binds:
            other = next((one for one in sources if any(not isinstance(one.parts[i]['node'], (ast.Import, ast.ImportFrom))
                                                        for i in one.binds.get(name, ()))), None)
            if asked and other:
                find(name, other, True)
            elif asked and not hasattr(builtins, name):
                missing.append(name)
            return
        for index in source.binds[name]:
            part = source.parts[index]
            node = part['node']
            if isinstance(node, ast.ImportFrom) and (node.module or '').split('.')[-1] in by_module:
                there = by_module[(node.module or '').split('.')[-1]]
                for alias in node.names:
                    if (alias.asname or alias.name) == name:
                        find(alias.name, there, True)
                        if alias.asname and alias.asname != alias.name:
                            chosen[(1, source.path, index)] = f'{alias.asname} = {alias.name}'
                continue
            why = None if anything else source.problem(part)
            if why:
                line = part['code'].split('\n')[0][:120]
                raise Problem(f'`{name}` comes from line {part["line"]} of {source.path}, `{line}`. That line belongs to the '
                              f'training and cannot run when the model is only loaded ({why}). Give `{name}` its fixed value in `constants`.')
            chosen[(0 if source is not first else 1, source.path, index)] = part['code'] if not isinstance(
                node, (ast.Import, ast.ImportFrom)) else node
            for other in part['used'] - part['binds']:
                find(other, source, False)
    for name in sorted(wanted):
        find(name, first, True)
    imports, code = [], []
    for key in sorted(chosen):
        value = chosen[key]
        if isinstance(value, str):
            code.append(value)
        else:
            line = ast.unparse(value)
            if line not in imports:
                imports.append(line)
    return imports, code, missing


def outline(sources, state):
    """The code for whoever reads it: all of it, or of a long program what the model and its text are made with."""
    if sum(len(source.text) for source in sources) <= MUCH:
        return '\n\n'.join(f'# ===== {source.path}\n{source.text}' for source in sources)
    first = main_source(sources, state)
    ranked = [first, *(source for source in sources if source is not first)]
    out, left = [], MUCH
    for source in ranked:
        wanted = {name for part in source.parts for name in part['binds']
                  if _is_module(part) or re.search(r'token|vocab|encod|decod|config|args|param|preset|chars|stoi|itos', name, re.I)}
        lines, others = [], []
        for part in source.parts:
            code = part['code']
            if part['binds'] & wanted and len(code) < 12_000 or isinstance(part['node'], (ast.Import, ast.ImportFrom)):
                if len(code) < left:
                    lines.append(code)
                    left -= len(code)
                    continue
            others += sorted(part['binds'])
        lines += [m[0].strip()[:200] for m in re.finditer(r'^.*add_argument\(.*$', source.text, re.M)
                  if m[0] not in '\n'.join(lines)][:120]
        if lines:
            out.append(f'# ===== {source.path}, only the parts about the model and its text. It also defines: '
                       f'{", ".join(others[:200])}\n' + '\n'.join(lines))
        if left < 2000:
            break
    return '\n\n'.join(out)[:MUCH + 20_000]


# -- the files --------------------------------------------------------------------------------------------------------------


def _function(name, args, body):
    body = (body or '').strip('\n')
    lines = body.split('\n')
    depth = min((len(line) - len(line.lstrip()) for line in lines if line.strip()), default=0)
    code = f'def {name}({args}):\n' + '\n'.join('    ' + line[depth:] if line.strip() else '' for line in lines)
    try:
        ast.parse(code)
    except SyntaxError as error:
        raise Problem(f'The body of `{name}({args})` is not valid Python: {error.msg} in line {(error.lineno or 2) - 1}: '
                      f'{(error.text or "").strip()}') from None
    if not re.search(r'\breturn\b', body):
        raise Problem(f'The body of `{name}({args})` returns nothing.')
    return code


def _without_own_imports(code, sources):
    """`from model import GPT` of a file in the repository: transformers fetches one file and would look for a package `model`."""
    ours = {source.module for source in sources}
    lines = code.split('\n')
    for node in sorted((n for n in ast.walk(ast.parse(code)) if isinstance(n, (ast.Import, ast.ImportFrom))),
                       key=lambda n: -n.lineno):
        if isinstance(node, ast.Import):
            whole = [alias.name for alias in node.names if alias.name.split('.')[0] in ours]
            if whole:
                raise Problem(f'`import {whole[0]}` finds nothing on another machine. Everything {whole[0]}.py defines is copied by '
                              'its name: use the names directly, without importing them.')
        elif node.level or (node.module or '').split('.')[-1] in ours:
            again = '; '.join(f'{alias.asname} = {alias.name}' for alias in node.names if alias.asname not in (None, alias.name))
            line = lines[node.lineno - 1]
            lines[node.lineno - 1:node.end_lineno] = [f'{line[:node.col_offset]}{again or "pass"}']
    return re.sub(r'^\s*pass\n(?=\s*\S)', '', '\n'.join(lines), flags=re.M)


def _module(about, sources, first, constants, functions, given, header):
    """A Python file: imports, constants, what was copied, and the functions that were written for it."""
    functions = [_without_own_imports(one, sources) for one in functions]
    constants = (constants or '').strip()
    try:
        constants = _without_own_imports(constants, sources)
        fixed = _globals(constants)[1] if constants else set()
    except SyntaxError as error:
        raise Problem(f'`constants` is not valid Python: {error}') from None
    wanted = _globals('\n\n'.join(functions))[0] | (_globals(constants)[0] if constants else set())
    imports, code, missing = take(sources, first, wanted, {*given, *fixed})
    unknown = [name for name in missing if name not in given]
    if unknown:
        raise Problem(f'{", ".join(f"`{name}`" for name in unknown)}: neither defined in the script nor in `constants`. '
                      'Import what you need inside the function.')
    copied = '\n\n\n'.join(code)
    top = 'from __future__ import annotations\n\n' if any(source.future for source in sources) else ''
    return '\n'.join(filter(None, [
        f'"""{about}"""', top.rstrip() and '\n' + top.rstrip(), '', *imports, header, '',
        constants and f'# Fixed in the training run.\n{constants}\n',
        copied and f'\n# ---- From {first.title}, unchanged ----\n\n{copied}\n\n\n# ---- For transformers ----',
        '\n', '\n\n\n'.join(functions)])) + '\n'


MODEL = '''

class {config}(PretrainedConfig):
    model_type = "{kind}"


class {model}(PreTrainedModel, GenerationMixin):
    config_class = {config}
    base_model_prefix = "{prefix}"
    main_input_name = "input_ids"

    def __init__(self, config):
        super().__init__(config)
        # Tables that are not in the weights (positions, masks) are worked out here, so they need real memory.
        with torch.device("cpu"):
            network = build(config)
{place}
        shared = {{}}
        for name, value in self.named_parameters(remove_duplicate=False):
            shared.setdefault(id(value), []).append(name)
        self._shared = [names for names in shared.values() if len(names) > 1]
        self.post_init()

    def _init_weights(self, module):
        """Everything comes from the weights."""

    def tie_weights(self, missing_keys=None, **kwargs):
        for names in getattr(self, "_shared", []):
            source = next((name for name in names if name not in (missing_keys or ())), names[0])
            value = self.get_parameter(source)
            for name in names:
                if name != source:
                    owner, _, last = name.rpartition(".")
                    setattr(self.get_submodule(owner), last, value)
                    if missing_keys is not None:
                        missing_keys.discard(name)

    def forward(self, input_ids=None, attention_mask=None, labels=None, **kwargs):
        logits = logits_of(self.{path}, input_ids)
        loss = None
        if labels is not None:
            loss = torch.nn.functional.cross_entropy(
                logits[:, :-1].float().reshape(-1, logits.size(-1)), labels[:, 1:].reshape(-1), ignore_index=-100
            )
        return CausalLMOutput(loss=loss, logits=logits)

    def prepare_inputs_for_generation(self, input_ids, **kwargs):
        # Without a cache every step reads the text again, as much of it as the model can see.
        return {{"input_ids": input_ids[:, -self.config.max_position_embeddings:]}}
'''

TOKENIZER = '''

class {name}(PreTrainedTokenizer):
    """The tokenizer of the training script. A token is written as its number."""

    vocab_files_names = {{"vocab_file": "vocab.json"}}
    model_input_names = ["input_ids", "attention_mask"]

    def __init__(self, vocab_file, size={size}, **kwargs):
        with open(vocab_file, encoding="utf-8") as file:
            self.data = json.load(file)
        self.size = size
        super().__init__(size=size, **kwargs)

    @property
    def vocab_size(self):
        return self.size

    def get_vocab(self):
        return {{f"<{{i}}>": i for i in range(self.size)}}

    def _tokenize(self, text, **kwargs):
        return [f"<{{int(i)}}>" for i in encode(text, self.data)]

    def _convert_token_to_id(self, token):
        return int(token[1:-1]) if re.fullmatch(r"<\\d+>", token) else None

    def _convert_id_to_token(self, index):
        return f"<{{index}}>"

    def convert_tokens_to_string(self, tokens):
        return decode([int(token[1:-1]) for token in tokens if re.fullmatch(r"<\\d+>", token)], self.data)

    def save_vocabulary(self, save_directory, filename_prefix=None):
        path = os.path.join(save_directory, (filename_prefix + "-" if filename_prefix else "") + "vocab.json")
        with open(path, "w", encoding="utf-8") as file:
            json.dump(self.data, file, ensure_ascii=False)
        return (path,)
'''

HANDLER = '''

class EndpointHandler:
    def __init__(self, path=""):
        self.model = build(None)
        self.model.load_state_dict(weights(path or os.path.dirname(os.path.abspath(__file__))))
        self.model.eval()

    def __call__(self, data):
        with torch.no_grad():
            return answer(self.model, data["inputs"])
'''


class Maker:
    def __init__(self):
        self.given = set()

    # What is there ------------------------------------------------------------------------------------------------------

    def peek(self, event):
        os.chdir(ROOT)
        # Only from inside the repository: what somebody else wrote there says nothing about this container.
        self.given = {os.path.relpath(os.path.join(at, name), ROOT) for at, _, names in os.walk(ROOT) for name in names}
        self.weights = choose(event['weights'])
        self.keys, self.state, rest = read(self.weights)
        self.wrap = wrapped(self.state)
        files = []
        for path in event['code']:
            with open(path, encoding='utf-8', errors='replace') as file:
                files.append((path, file.read()))
        files += [(f'pasted-{i + 1}.py', text) for i, text in enumerate(event.get('pasted') or [])]
        self.sources = sources_of(files)
        self.first = main_source(self.sources, self.state)
        builds = bool(self.first and any(_is_module(part) for part in self.first.parts))
        texts = {}
        for path in event.get('texts') or []:
            with open(path, encoding='utf-8', errors='replace') as file:
                texts[path] = file.read(3000)
        return {
            'weights': self.weights, 'keys': self.keys, 'wrap': self.wrap, 'tensors': listing(self.state),
            'count': len(self.state), 'params': sum(t.numel() for t in self.state.values()),
            'rest': short(rest), 'code': outline(self.sources, self.state) if self.sources else '',
            'files': [source.path for source in self.sources], 'first': self.first.path if self.first else None,
            'builds': builds, 'texts': texts,
        }

    # What is made of it -------------------------------------------------------------------------------------------------

    def put(self, path, text):
        for base in (ROOT, MADE):
            os.makedirs(os.path.dirname(os.path.join(base, path)) or base, exist_ok=True)
            with open(os.path.join(base, path), 'w', encoding='utf-8') as file:
                file.write(text)
        self.made.append(path)

    def clear(self):
        for path in getattr(self, 'made', []):
            for base in (ROOT, MADE):
                target = os.path.join(base, path)
                if os.path.exists(target) and (base == MADE or path not in self.given):
                    os.remove(target)
        for name in [n for n in sys.modules if n.startswith('transformers_modules')]:
            del sys.modules[name]
        shutil.rmtree(os.path.expanduser('~/.cache/huggingface/modules'), ignore_errors=True)
        shutil.rmtree(MADE, ignore_errors=True)
        os.makedirs(MADE)
        self.made = []

    def make(self, event):
        began = time.time()
        os.chdir(ROOT)
        self.clear()
        plan = event['plan']
        self.title = re.sub(r'\W', '', plan['name']) or 'Own'
        if not self.title[0].isalpha():
            self.title = 'M' + self.title
        self.kind = re.sub(r'\W+', '_', plan['name'].lower()).strip('_') or 'own'
        out = self.words(plan, event['config']) if plan['kind'] == 'text' else self.handler(plan)
        out['seconds'] = time.time() - began
        out['files'] = []
        for path in dict.fromkeys(self.made):
            text = None
            if not path.endswith('.safetensors'):
                with open(path, encoding='utf-8') as file:
                    text = file.read()
            out['files'].append({'path': path, 'size': os.path.getsize(path), 'text': text if text is None or len(text) < 200_000 else None,
                                 'changed': path in self.given})
        return out

    def words(self, plan, before):
        import torch
        config, model, module = f'{self.title}Config', f'{self.title}ForCausalLM', f'modeling_{self.kind}'
        taken = {name for source in self.sources for name in source.binds}
        if config in taken or model in taken:
            config, model = f'Hub{config}', f'Hub{model}'
        direct = self.weights in ('model.safetensors', 'pytorch_model.bin') or re.fullmatch(r'model-\d+-of-\d+\.safetensors', self.weights)
        converts = not direct or bool(self.keys) or (self.wrap and self.weights == 'pytorch_model.bin')
        path = (self.wrap if self.wrap and not converts else 'network.').rstrip('.').split('.')
        place = ['        self.network = network'] if path == ['network'] else [
            *(f'        self.{".".join(path[:i + 1])} = torch.nn.Module()' for i in range(len(path) - 1)),
            f'        self.{".".join(path)} = network']
        header = ('import torch\nfrom transformers import GenerationMixin, PretrainedConfig, PreTrainedModel\n'
                  'from transformers.modeling_outputs import CausalLMOutput')
        ours = {'torch', 'GenerationMixin', 'PretrainedConfig', 'PreTrainedModel', 'CausalLMOutput', 'build', 'logits_of'}
        text = _module(
            f'{self.title} for transformers. How the network is built comes from {self.first.title}; the weights are those of the repository.',
            self.sources, self.first, plan['constants'],
            [_function('build', 'config', plan['build']), _function('logits_of', 'network, input_ids', plan['logits'])], ours, header)
        text = text.rstrip() + '\n' + MODEL.format(config=config, model=model, kind=self.kind, prefix='network' if path == ['network'] else '',
                                                   place='\n'.join(place), path='.'.join(path))
        self.put(f'{module}.py', text)
        try:
            values = json.loads(plan['config'] or '{}')
            assert isinstance(values, dict)
        except (ValueError, AssertionError):
            raise Problem('`config` is not a JSON object.') from None
        see = int(plan['context'] or 0) or 4096
        stop, begin = plan['stop_token'], plan['start_token']
        settings = {**before, **values, 'architectures': [model], 'model_type': self.kind,
                    'auto_map': {'AutoConfig': f'{module}.{config}', 'AutoModelForCausalLM': f'{module}.{model}'},
                    'max_position_embeddings': see, 'use_cache': False,
                    'dtype': str(next(t for t in self.state.values() if t.is_floating_point()).dtype)[6:]}
        vocab = settings['vocab_size'] = self.width(module, config, settings)
        settings['bos_token_id'] = begin if begin >= 0 else None
        settings['eos_token_id'] = stop if stop >= 0 else None
        settings['pad_token_id'] = max(0, stop)
        self.tokens(plan, vocab, begin, stop, settings)
        self.put('config.json', json.dumps(settings, indent=2) + '\n')
        writes = {'do_sample': True, 'temperature': 0.8, 'top_k': min(40, vocab), 'use_cache': False, 'pad_token_id': settings['pad_token_id']}
        writes |= {key: settings[key] for key in ('bos_token_id', 'eos_token_id') if settings[key] is not None}
        self.put('generation_config.json', json.dumps(writes, indent=2) + '\n')
        if converts:
            self.convert()
        return self.try_words(plan, vocab, see, torch)

    def width(self, module, config, settings):
        """How many tokens the network tells apart. It says so itself: a shape in the file could be anything."""
        import torch
        for name in [n for n in sys.modules if n == module]:
            del sys.modules[name]
        sys.path.insert(0, ROOT)
        try:
            here = importlib.import_module(module)
            network = here.build(getattr(here, config)(**{key: value for key, value in settings.items() if key != 'dtype'}))
            with torch.no_grad():
                logits = here.logits_of(network.eval(), torch.zeros(1, 2, dtype=torch.long))
        finally:
            sys.path.remove(ROOT)
        if not hasattr(logits, 'dim') or logits.dim() != 3 or logits.shape[0] != 1:
            shape = tuple(logits.shape) if hasattr(logits, 'shape') else type(logits).__name__
            raise Problem(f'`logits_of` returned {shape} for two tokens, wanted is the shape (1, 2 or 1, vocabulary).')
        return logits.shape[-1]

    def convert(self):
        """The same numbers under the names the network has, in the file transformers looks for."""
        from safetensors.torch import save_file
        state = {name[len(self.wrap):]: value.detach().clone().contiguous() for name, value in self.state.items()}
        for base in (ROOT, MADE):
            save_file(state, os.path.join(base, 'model.safetensors'), metadata={'format': 'pt'})
        self.made.append('model.safetensors')

    def tokens(self, plan, vocab, begin, stop, settings):
        kind = plan['tokenizer']
        options = {'clean_up_tokenization_spaces': False, 'model_max_length': settings['max_position_embeddings']}
        if kind == 'file':
            where = next((p for p in sorted(self.given, key=lambda p: p.count('/')) if p.rsplit('/', 1)[-1] == 'tokenizer.json'), None)
            if not where:
                raise Problem('There is no tokenizer.json in the repository. Say another kind of tokenizer.')
            from tokenizers import Tokenizer
            try:
                made = Tokenizer.from_file(where)
            except Exception as error:
                raise Problem(f'{where} is not a file of the tokenizers library ({error}). Use "characters" or "script".') from None
            if where != 'tokenizer.json':
                with open(where, encoding='utf-8') as file:
                    self.put('tokenizer.json', file.read())
            size = made.get_vocab_size()
            name = {i: token for token, i in made.get_vocab(True).items()}
            options |= {key: name[i] for key, i in (('bos_token', begin), ('eos_token', stop)) if i in name}
            if 'tokenizer_config.json' not in self.given:
                self.put('tokenizer_config.json', json.dumps({'tokenizer_class': 'PreTrainedTokenizerFast', **options}, indent=2) + '\n')
            return self.fits(size, vocab, 'tokenizer.json')
        if kind == 'pretrained':
            from transformers import AutoTokenizer
            try:
                made = AutoTokenizer.from_pretrained(plan['tokenizer_id'])
            except Exception as error:
                raise Problem(f'The tokenizer {plan["tokenizer_id"]!r} cannot be loaded from the Hub: {str(error)[:300]}') from None
            made.model_max_length = settings['max_position_embeddings']
            made.save_pretrained(MADE)
            for path in os.listdir(MADE):
                if path not in self.made:
                    shutil.copy(os.path.join(MADE, path), os.path.join(ROOT, path))
                    self.made.append(path)
            return self.fits(len(made), vocab, plan['tokenizer_id'])
        if kind == 'bytes':
            return self.pieces(self.letters(vocab, begin, stop), vocab, begin, stop, options, True)
        data = self.vocabulary(plan)
        if kind == 'characters':
            chars = list(data) if isinstance(data, str) else data
            if isinstance(chars, dict):
                chars = [c for c, _ in sorted(chars.items(), key=lambda pair: int(pair[1]))]
            if not isinstance(chars, list) or not all(isinstance(c, str) for c in chars) or len(set(chars)) != len(chars):
                raise Problem('`vocabulary` has to return the list of the characters (each one once) in the order of their numbers.')
            self.fits(len(chars), vocab, 'the vocabulary', exact=True)
            return self.pieces(chars, vocab, begin, stop, options, False)
        # A tokenizer of its own.
        header = 'import json\nimport os\nimport re\n\nfrom transformers import PreTrainedTokenizer'
        text = _module(f'The tokenizer {self.title} was trained with, for transformers.', self.sources, self.first, plan['constants'],
                              [_function('encode', 'text, data', plan['encode']), _function('decode', 'ids, data', plan['decode'])],
                              {'json', 'os', 're', 'PreTrainedTokenizer', 'encode', 'decode'}, header)
        self.put(f'tokenization_{self.kind}.py', text.rstrip() + '\n' + TOKENIZER.format(name=f'{self.title}Tokenizer', size=vocab))
        self.put('vocab.json', json.dumps(data, ensure_ascii=False) + '\n')
        options |= {key: f'<{i}>' for key, i in (('bos_token', begin), ('eos_token', stop)) if i >= 0}
        self.put('tokenizer_config.json', json.dumps({
            'tokenizer_class': f'{self.title}Tokenizer', 'size': vocab,
            'auto_map': {'AutoTokenizer': [f'tokenization_{self.kind}.{self.title}Tokenizer', None]}, **options}, indent=2) + '\n')

    @staticmethod
    def letters(vocab, begin, stop):
        """Bytes the way the tokenizers library writes them; numbers behind them are marks of the script."""
        kept = [*range(33, 127), *range(161, 173), *range(174, 256)]
        names, extra = {}, 0
        for byte in range(256):
            names[byte] = chr(byte) if byte in kept else chr(256 + extra)
            extra += byte not in kept
        if vocab < 256:
            raise Problem(f'A tokenizer of bytes needs 256 numbers, the network knows {vocab}.')
        return [*(names[i] for i in range(256)), *(f'<|{i}|>' for i in range(256, vocab))]

    def fits(self, size, vocab, what, exact=False):
        if size > vocab or exact and size != vocab:
            raise Problem(f'{what} has {size:,} entries, but the network was trained with {vocab:,}. So it is not the one of the training.')

    def pieces(self, names, vocab, begin, stop, options, raw):
        """A tokenizer.json whose tokens are single characters: a BPE without a single merge."""
        from tokenizers import Tokenizer, decoders, models, pre_tokenizers, processors
        made = Tokenizer(models.BPE(vocab={name: i for i, name in enumerate(names)}, merges=[]))
        if raw:
            made.pre_tokenizer = pre_tokenizers.ByteLevel(add_prefix_space=False)
            made.decoder = decoders.ByteLevel()
        else:
            made.decoder = decoders.Fuse()
        marks = {i: names[i] for i in (begin, stop) if 0 <= i < len(names)}
        if raw and marks:
            made.add_special_tokens(sorted(set(marks.values())))
        if begin in marks:
            made.post_processor = processors.TemplateProcessing(single=f'{marks[begin]} $A', special_tokens=[(marks[begin], begin)])
        self.put('tokenizer.json', made.to_str(True) + '\n')
        if raw:
            options |= {key: marks[i] for key, i in (('bos_token', begin), ('eos_token', stop)) if i in marks}
        self.put('tokenizer_config.json', json.dumps({'tokenizer_class': 'PreTrainedTokenizerFast', **options}, indent=2) + '\n')

    def vocabulary(self, plan):
        """Runs once, here: what it needs may be fetched, as the training script fetched it."""
        body = (plan['vocabulary'] or '').strip()
        if not body:
            return {}
        code = _function('vocabulary', '', body)
        imports, copied, missing = take(self.sources, self.first, _globals(code)[0], anything=True)
        space = {'__name__': 'vocabulary'}
        exec('import json, math, os, re\nimport torch', space)
        try:
            fixed = plan['constants'] or ''
            exec(compile('\n'.join([*imports, *copied, fixed, code]), 'vocabulary', 'exec'), space)
            data = space['vocabulary']()
            return json.loads(json.dumps(data, default=lambda one: one.tolist() if hasattr(one, 'tolist') else list(one)))
        except Exception as error:
            raise Problem(f'`vocabulary` failed: {_last(error)}') from None

    # Does it work -------------------------------------------------------------------------------------------------------

    def try_words(self, plan, vocab, see, torch):
        from transformers import AutoModelForCausalLM, AutoTokenizer
        model, report = AutoModelForCausalLM.from_pretrained(ROOT, trust_remote_code=True, output_loading_info=True)
        missing = sorted(set(report['missing_keys']))
        unexpected = sorted(set(report['unexpected_keys']))
        wrong = [str(one) for one in report.get('mismatched_keys') or []]
        if missing or unexpected or wrong:
            parts = [f'{title}: {", ".join(names[:12])}{" ..." if len(names) > 12 else ""}' for title, names in (
                ('in the network but not in the weights', missing), ('in the weights but not in the network', unexpected),
                ('of another shape', wrong)) if names]
            raise Problem('The weights do not fit the network. ' + '; '.join(parts))
        model.eval()
        self.same(model)
        tokenizer = AutoTokenizer.from_pretrained(ROOT, trust_remote_code=True)
        sample = (plan['sample'] or 'Once upon a time').strip('\n')
        ids = tokenizer(sample, return_tensors='pt')['input_ids'][:, :min(see, 64)]
        if ids.shape[-1] < 2:
            raise Problem(f'The tokenizer makes {ids.shape[-1]} tokens of {sample[:80]!r}.')
        if int(ids.max()) >= vocab:
            raise Problem(f'The tokenizer gives the number {int(ids.max())}, the network knows {vocab}.')
        back = tokenizer.decode(ids[0], skip_special_tokens=True)
        with torch.no_grad():
            logits = model(ids).logits
            if logits.dim() != 3 or logits.shape[0] != 1 or logits.shape[-1] < vocab:
                raise Problem(f'`logits_of` returned the shape {tuple(logits.shape)}, wanted is (1, {ids.shape[-1]} or 1, {vocab}).')
            if logits.shape[1] == ids.shape[-1]:
                loss = torch.nn.functional.cross_entropy(logits[0, :-1].float(), ids[0, 1:]).item()
            else:
                # It only gives the last position, so every word is asked for on its own.
                some = [torch.nn.functional.cross_entropy(model(ids[:, :i]).logits[:, -1].float(), ids[:, i]).item()
                        for i in range(1, min(ids.shape[-1], 25))]
                loss = sum(some) / len(some)
        words = sample.split(' ')
        prompt = ' '.join(words[:max(1, min(4, len(words) // 2))])
        torch.manual_seed(1)
        given = tokenizer(prompt, return_tensors='pt')['input_ids']
        with torch.no_grad():
            made = model.generate(given, max_new_tokens=48)
        return {'kind': 'text', 'params': sum(p.numel() for p in model.parameters()), 'tensors': len(self.state), 'loss': loss,
                'chance': math.log(vocab), 'sample': sample[:200], 'back': back[:200], 'prompt': prompt,
                'text': tokenizer.decode(made[0][given.shape[-1]:], skip_special_tokens=True)}

    def same(self, model):
        """What answers are the numbers of the file, and nothing else."""
        import torch
        now = model.state_dict()
        for name, value in self.state.items():
            name = name[len(self.wrap):]
            # `norm.weight` is also the end of `layers.0.norm.weight`: the one that is meant has nothing but our prefix in front.
            there = min((key for key in now if key == name or key.endswith('.' + name)), key=len, default=None)
            if there is None or now[there].shape != value.shape or not torch.equal(now[there].float(), value.float()):
                raise Problem(f'After loading, `{name}` does not hold the numbers of the file.')

    def handler(self, plan):
        if len(self.weights.split('/')) > 1 or self.weights.endswith('.safetensors'):
            read_it = f'from safetensors.torch import load_file\n\n    state = load_file(os.path.join(path, {self.weights!r}))' if self.weights.endswith(
                '.safetensors') else f'state = torch.load(os.path.join(path, {self.weights!r}), map_location="cpu")'
        else:
            read_it = f'state = torch.load(os.path.join(path, {self.weights!r}), map_location="cpu")'
        read_it += ''.join(f'[{key!r}]' for key in self.keys)
        strip = f'{{name.removeprefix({self.wrap!r}): value for name, value in state.items()}}' if self.wrap else 'state'
        text = _module(
            f'{self.title} behind an address: takes {{"inputs": ...}} and answers with what the weights compute.',
            self.sources, self.first, plan['constants'],
            [_function('build', 'config', plan['build']), f'def weights(path):\n    {read_it}\n    return {strip}',
             _function('answer', 'network, inputs', plan['answer'])],
            {'os', 'torch', 'build', 'weights', 'answer'}, 'import os\n\nimport torch')
        self.put('handler.py', text.replace('# ---- For transformers ----', '# ---- For the endpoint ----').rstrip() + '\n' + HANDLER)
        try:
            example = json.loads(plan['example'])
        except ValueError:
            raise Problem('`example` is not JSON.') from None
        for name in [n for n in sys.modules if n == 'handler']:
            del sys.modules[name]
        sys.path.insert(0, ROOT)
        try:
            from handler import EndpointHandler
            one = EndpointHandler(ROOT)
            value = json.loads(json.dumps(one({'inputs': example}), default=lambda v: v.tolist() if hasattr(v, 'tolist') else str(v)))
        finally:
            sys.path.remove(ROOT)
        return {'kind': 'other', 'params': sum(p.numel() for p in one.model.parameters()), 'tensors': len(self.state),
                'prompt': json.dumps({'inputs': example}), 'text': json.dumps(value)[:2000]}


def _last(error):
    """The end of the story, with the lines of our files in it."""
    lines = traceback.format_exception(type(error), error, error.__traceback__)
    frames = [line for line in lines if re.search(r'modeling_|tokenization_|handler\.py|vocabulary', line)]
    return (''.join(frames[-6:]) + lines[-1]).strip()[-2500:]


def main():
    import _mirror
    maker = Maker()
    warm = False
    while True:
        event = _mirror.call('endpoint.next')
        if event is None:
            return
        try:
            value = getattr(maker, event['kind'])(event['body'])
            _mirror.call('endpoint.done', {'id': event['id'], 'value': json.loads(json.dumps(value, default=str))})
        except Problem as error:
            print(f'Not yet: {error}', flush=True)
            _mirror.call('endpoint.done', {'id': event['id'], 'error': str(error), 'status': 422})
        except Exception as error:
            traceback.print_exc()
            _mirror.call('endpoint.done', {'id': event['id'], 'error': _last(error), 'status': 500})
        if not warm:
            # Somebody reads the code meanwhile. transformers takes a while to load, so it starts now.
            warm = True
            try:
                import transformers.models.auto.modeling_auto  # noqa: F401
            except ImportError:
                pass
