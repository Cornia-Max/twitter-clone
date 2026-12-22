import asyncio
import copy
import json
import re

import regex

from . import decoders, models, normalizers, pre_tokenizers, processors
from ._encoding import Encoding
from ._part import _fields, show
from ._text import compile_regex, cut, span


class AddedToken:
    def __init__(self, content=None, *, single_word=False, lstrip=False, rstrip=False, normalized=None, special=False):
        self.content = content or ''
        self.single_word, self.lstrip, self.rstrip, self.special = single_word, lstrip, rstrip, special
        self.normalized = not special if normalized is None else normalized

    def __getstate__(self):
        return {'content': self.content, 'single_word': self.single_word, 'lstrip': self.lstrip, 'rstrip': self.rstrip,
                'normalized': self.normalized, 'special': self.special}

    def __setstate__(self, state):
        self.__dict__.update(state)

    def __eq__(self, other):
        return isinstance(other, AddedToken) and self.content == other.content

    def __hash__(self):
        return hash(self.content)

    def __str__(self):
        return self.content

    def __repr__(self):
        return (f'AddedToken({show(self.content)}, rstrip={self.rstrip}, lstrip={self.lstrip}, '
                f'single_word={self.single_word}, normalized={self.normalized}, special={self.special})')


def _boundary(text, at):
    """True unless a word character stands at this position."""
    return not 0 <= at < len(text) or not re.match(r'\w', text[at])


class _Finder:
    """Finds added tokens in a text, the longest first."""

    def __init__(self, tokens):
        self.known = {content: token for content, token in tokens if content}
        order = sorted(self.known, key=len, reverse=True)
        self.find = re.compile('|'.join(map(re.escape, order))).finditer if order else lambda text: ()

    def parts(self, piece):
        """[(piece, AddedToken or None)]"""
        text, out, at = piece[0], [], 0
        for match in self.find(text):
            token = self.known[match.group()]
            first, last = match.span()
            if first < at or token.single_word and not (_boundary(text, first - 1) and _boundary(text, last)):
                continue
            if token.lstrip:
                first = max(at, len(text[:first].rstrip()))
            if token.rstrip:
                last += len(text[last:]) - len(text[last:].lstrip())
            if first > at:
                out.append((cut(piece, at, first), None))
            out.append((cut(piece, first, last), token))
            at = last
        if at < len(text):
            out.append((cut(piece, at, len(text)) if at else piece, None))
        return out


def _layout(processor, pair):
    return processor.layout(pair) if processor else processors.PostProcessor().layout(pair)


def assemble(processor, encoding, pair=None, add_special_tokens=True):
    """The final encoding: special tokens around the sequences."""
    if processor:
        for e in (encoding, pair):
            for one in ([e, *e.overflowing] if e else ()):
                processor.adjust(one)
    layout = _layout(processor, pair is not None)
    sources = (encoding, pair)

    def join(*chosen):
        out = Encoding()
        detailed = all(e is None or e._tokens is not None for e in chosen)
        if detailed:
            out._tokens, out._offsets, out._words, out._seqs = [], [], [], []
        for which, kind, ids, tokens in layout:
            if which is None:
                if not add_special_tokens:
                    continue
                n = len(ids)
                out.ids += ids
                out.special_tokens_mask += [1] * n
                rest = tokens, [(0, 0)] * n, [None] * n, [None] * n
            else:
                e = chosen[which]
                n = len(e.ids)
                out.ids += e.ids
                out.special_tokens_mask += e.special_tokens_mask
                rest = e._tokens, e._offsets, e._words, [which] * n
            out.type_ids += [kind] * n
            if detailed:
                for name, column in zip(('_tokens', '_offsets', '_words', '_seqs'), rest):
                    getattr(out, name).extend(column)
        out.attention_mask = [1] * len(out.ids)
        return out

    result = join(*sources)
    over = [join(o, pair) for o in encoding.overflowing] if pair is None else [
        join(o, p) for o in encoding.overflowing for p in (pair, *pair.overflowing)] + [
        join(encoding, p) for p in pair.overflowing]
    result.overflowing = over
    return result


def _pair_lengths(first, second, limit):
    """How many tokens of each sequence stay with 'longest_first'."""
    low, high = sorted((first, second))
    high = low if low > limit else max(low, limit - low)
    if low + high > limit:
        low = limit // 2
        high = low + limit % 2
    return (low, high) if first <= second else (high, low)


class Tokenizer:
    def __init__(self, model):
        self._normalizer = self._pre_tokenizer = self._post_processor = self._decoder = None
        self._truncation = self._padding = None
        self._added = {}            # id -> AddedToken
        self._added_ids = {}        # content -> id
        self._special_as_text = False
        self.model = model

    # -- parts -----------------------------------------------------------------------------------------------------------
    def _part(name, build):
        def read(self):
            return getattr(self, name)

        def write(self, value):
            setattr(self, name, build(value))
            self._changed()
        return property(read, write)

    model = _part('_model', lambda value: value)
    normalizer = _part('_normalizer', lambda value: value)
    pre_tokenizer = _part('_pre_tokenizer', lambda value: value)
    post_processor = _part('_post_processor', lambda value: value)
    decoder = _part('_decoder', lambda value: value)
    del _part

    @property
    def encode_special_tokens(self):
        return self._special_as_text

    @encode_special_tokens.setter
    def encode_special_tokens(self, value):
        self._special_as_text = value
        self._changed()

    def _changed(self):
        self._finders = None
        self._words = {}
        self._find_words = self._word_pattern()

    def _word_pattern(self):
        """The regular expression that cuts a text into words for a byte-level tokenizer, so that words can be looked up."""
        part = self._pre_tokenizer
        if type(part) is pre_tokenizers.ByteLevel and part.use_regex and not part.add_prefix_space:
            return compile_regex(pre_tokenizers.GPT2).findall
        if type(part) is pre_tokenizers.Sequence and len(part) == 2:
            first, last = part.parts
            if type(first) is pre_tokenizers.Split and 'Regex' in first.pattern and not first.invert and \
                    first.behavior == 'Isolated' and type(last) is pre_tokenizers.ByteLevel and not last.use_regex and \
                    not last.add_prefix_space:
                pattern = first.pattern['Regex']
                return first._pattern.findall if not regex.compile(pattern).groups else None
        return None

    # -- added tokens ----------------------------------------------------------------------------------------------------
    def _add(self, tokens, special):
        count = 0
        for token in tokens:
            if isinstance(token, str):
                token = AddedToken(token, special=special, normalized=not special)
            elif isinstance(token, AddedToken):
                token = copy.copy(token)
                token.special = token.special or special
            else:
                raise TypeError('Input must be a List[Union[str, AddedToken]]')
            if not token.content or token.content in self._added_ids and vars(self._added[
                    self._added_ids[token.content]]) == vars(token):
                continue
            number = self.token_to_id(token.content)
            if number is None:
                size = self._model.get_vocab_size()
                top = max(self._added, default=-1)
                number = top + 1 if top >= size or not size else size
                if number in self._added:
                    number = top + 1
            self._added[number] = token
            self._added_ids[token.content] = number
            count += 1
        self._changed()
        return count

    def add_tokens(self, tokens):
        return self._add(tokens, False)

    def add_special_tokens(self, tokens):
        return self._add(tokens, True)

    def get_added_tokens_decoder(self):
        return dict(sorted(self._added.items()))

    def _find_added(self):
        if self._finders is None:
            raw, normal = [], []
            for token in self._added.values():
                if token.special and self._special_as_text:
                    continue
                if token.normalized and self._normalizer:
                    normal.append((self._normalizer.normalize_str(token.content), token))
                elif token.normalized:
                    normal.append((token.content, token))
                else:
                    raw.append((token.content, token))
            self._finders = _Finder(raw), _Finder(normal)
        return self._finders

    # -- vocabulary ------------------------------------------------------------------------------------------------------
    def token_to_id(self, token):
        found = self._added_ids.get(token)
        return self._model.token_to_id(token) if found is None else found

    def id_to_token(self, id):
        token = self._added.get(id)
        return self._model.id_to_token(id) if token is None else token.content

    def get_vocab(self, with_added_tokens=True):
        return {**self._model.get_vocab(), **(self._added_ids if with_added_tokens else {})}

    def get_vocab_size(self, with_added_tokens=True):
        size = self._model.get_vocab_size()
        return size + sum(self._model.token_to_id(t) is None for t in self._added_ids) if with_added_tokens else size

    def num_special_tokens_to_add(self, is_pair):
        return self._post_processor.num_special_tokens_to_add(is_pair) if self._post_processor else 0

    # -- encoding --------------------------------------------------------------------------------------------------------
    def _pieces(self, text):
        """[(piece, AddedToken or None)] of normalized text."""
        raw, normal = self._find_added()
        for piece, token in raw.parts((text, 0, None)):
            if token is not None:
                yield piece, token
                continue
            if self._normalizer:
                piece = self._normalizer.apply(piece)
            yield from normal.parts(piece)

    def _ids(self, text):
        ids, words, model = [], self._words, self._model
        for piece, token in self._pieces(text):
            if token is not None:
                ids.append(self._added_ids[token.content])
                continue
            if self._find_words:
                found = self._find_words(piece[0])
                if sum(map(len, found)) == len(piece[0]):
                    for word in found:
                        known = words.get(word)
                        if known is None:
                            known = words[word] = model.ids(pre_tokenizers.byte_chars(word))
                        ids += known
                    continue
            for part in self._pre_tokenizer.apply([piece]) if self._pre_tokenizer else [piece]:
                ids += model.ids(part[0])
        if len(words) > 300_000:
            words.clear()
        return Encoding(ids, [0] * len(ids), [0] * len(ids))

    def _full(self, text, word=None):
        ids, tokens, offsets, words = [], [], [], []
        count = 0
        for piece, token in self._pieces(text):
            if token is not None:
                ids.append(self._added_ids[token.content])
                tokens.append(piece[0])
                offsets.append(span(piece, 0, len(piece[0])))
                words.append(count if word is None else word)
                count += 1
                continue
            for part in self._pre_tokenizer.apply([piece]) if self._pre_tokenizer else [piece]:
                if not part[0]:
                    continue
                for number, first, last in self._model.split(part[0]):
                    ids.append(number)
                    tokens.append(self._model.name(number, part[0][first:last]))
                    offsets.append(span(part, first, last))
                    words.append(count if word is None else word)
                count += 1
        n = len(ids)
        return Encoding(ids, [0] * n, [0] * n, None, tokens, offsets, words, [0] * n)

    def _one(self, sequence, pretokenized, detailed):
        if not pretokenized:
            if not isinstance(sequence, str):
                raise TypeError('TextInputSequence must be str')
            return self._full(sequence) if detailed else self._ids(sequence)
        if isinstance(sequence, str) or not all(isinstance(word, str) for word in sequence):
            raise TypeError('PreTokenizedInputSequence must be Union[List[str], Tuple[str]]')
        parts = [self._full(word, i) if detailed else self._ids(word) for i, word in enumerate(sequence)]
        if detailed:
            return Encoding.merge(parts, growing_offsets=False)
        ids = [i for part in parts for i in part.ids]
        return Encoding(ids, [0] * len(ids), [0] * len(ids))

    def _run(self, sequence, pair, pretokenized, special, detailed):
        first = self._one(sequence, pretokenized, detailed)
        second = None if pair is None else self._one(pair, pretokenized, detailed)
        cutting = self._truncation
        if cutting:
            limit = cutting['max_length'] - (self.num_special_tokens_to_add(pair is not None) if special else 0)
            limit = max(limit, 0)
            sizes = len(first), len(second) if second else 0
            if sum(sizes) > limit:
                how = cutting['strategy']
                if how == 'longest_first':
                    keep = _pair_lengths(*sizes, limit) if second else (limit, 0)
                else:
                    side = 0 if how == 'only_first' else 1
                    if side and not second:
                        raise Exception('Truncation error: Second sequence not provided')
                    over = sum(sizes) - limit
                    if sizes[side] <= over:
                        raise Exception('Truncation error: Sequence to truncate too short to respect the provided max_length')
                    keep = [*sizes]
                    keep[side] -= over
                first.truncate(keep[0], cutting['stride'], cutting['direction'])
                if second:
                    second.truncate(keep[1], cutting['stride'], cutting['direction'])
        return assemble(self._post_processor, first, second, special)

    def _encode(self, sequence, pair, pretokenized, special):
        if getattr(self._model, 'dropout', None):
            return self._run(sequence, pair, pretokenized, special, True)
        encoding, settings = self._run(sequence, pair, pretokenized, special, False), self._truncation
        kept = []

        def full():
            if not kept:
                now, self._truncation = self._truncation, settings
                try:
                    kept.append(self._run(sequence, pair, pretokenized, special, True))
                finally:
                    self._truncation = now
            return kept[0]

        def give(i, own):
            source, padded = full() if i is None else full().overflowing[i], own._pads
            if padded:
                source = source.part(0, len(source))
                source.pad(*padded)
            return source
        for i, one in enumerate([encoding, *encoding.overflowing]):
            one._pads = None
            one._detail = lambda i=i - 1 if i else None, own=one: give(i, own)
        return encoding

    def _pad(self, encodings):
        how = self._padding
        if not how or not encodings:
            return encodings
        length = how['length'] if how['length'] is not None else max(map(len, encodings))
        step = how['pad_to_multiple_of']
        if step and length % step:
            length += step - length % step
        options = length, how['direction'], how['pad_id'], how['pad_type_id'], how['pad_token']
        for encoding in encodings:
            encoding.pad(*options)
            for one in (encoding, *encoding.overflowing):
                one._pads = options
        return encodings

    def encode(self, sequence, pair=None, is_pretokenized=False, add_special_tokens=True):
        return self._pad([self._encode(sequence, pair, is_pretokenized, add_special_tokens)])[0]

    def encode_batch(self, input, is_pretokenized=False, add_special_tokens=True):
        if isinstance(input, str) or not hasattr(input, '__len__'):
            raise TypeError(f"argument 'input': '{type(input).__name__}' object is not an instance of 'Sequence'")
        out = []
        for item in input:
            pair = None
            if is_pretokenized:
                if len(item) == 2 and not isinstance(item[0], str):
                    item, pair = item
            elif isinstance(item, (tuple, list)) and len(item) == 2:
                item, pair = item
            elif not isinstance(item, str):
                raise TypeError('TextEncodeInput must be Union[TextInputSequence, Tuple[InputSequence, InputSequence]]')
            out.append(self._encode(item, pair, is_pretokenized, add_special_tokens))
        return self._pad(out)

    encode_batch_fast = encode_batch

    async def async_encode(self, *args, **kwargs):
        await asyncio.sleep(0)
        return self.encode(*args, **kwargs)

    async def async_encode_batch(self, *args, **kwargs):
        await asyncio.sleep(0)
        return self.encode_batch(*args, **kwargs)

    async_encode_batch_fast = async_encode_batch

    def post_process(self, encoding, pair=None, add_special_tokens=True):
        return self._pad([assemble(self._post_processor, encoding, pair, add_special_tokens)])[0]

    # -- decoding --------------------------------------------------------------------------------------------------------
    def decode(self, ids, skip_special_tokens=True):
        tokens, added, name = [], self._added, self._model.id_to_token
        for number in ids:
            token = added.get(number)
            if token is not None:
                if not (skip_special_tokens and token.special):
                    tokens.append(token.content)
                continue
            token = name(number)
            if token is not None:
                tokens.append(token)
        return self._decoder.decode(tokens) if self._decoder else ' '.join(tokens)

    def decode_batch(self, sequences, skip_special_tokens=True):
        return [self.decode(ids, skip_special_tokens) for ids in sequences]

    async def async_decode_batch(self, sequences, skip_special_tokens=True):
        await asyncio.sleep(0)
        return self.decode_batch(sequences, skip_special_tokens)

    # -- padding and truncation ------------------------------------------------------------------------------------------
    @property
    def padding(self):
        return self._padding and dict(self._padding)

    @property
    def truncation(self):
        return self._truncation and dict(self._truncation)

    def enable_padding(self, *, direction='right', pad_id=0, pad_type_id=0, pad_token='[PAD]', length=None,
                       pad_to_multiple_of=None):
        self._padding = {'length': length, 'pad_to_multiple_of': pad_to_multiple_of, 'pad_id': pad_id, 'pad_token': pad_token,
                         'pad_type_id': pad_type_id, 'direction': direction}

    def no_padding(self):
        self._padding = None

    def enable_truncation(self, max_length, stride=0, strategy='longest_first', direction='right'):
        added = self.num_special_tokens_to_add(False)
        if max_length and stride >= max(max_length - added, 0):
            raise Exception(f'tokenizer stride set to {stride}, which is greater than or equal to its effective max length of '
                            f'{max(max_length - added, 0)} (= {max_length} original max length - {added} added special tokens), ')
        self._truncation = {'max_length': max_length, 'stride': stride, 'strategy': strategy, 'direction': direction}

    def no_truncation(self):
        self._truncation = None

    # -- files -----------------------------------------------------------------------------------------------------------
    def _state(self):
        cutting, padding = self._truncation, self._padding
        parts = self._normalizer, self._pre_tokenizer, self._post_processor, self._decoder
        return {
            'version': '1.0',
            'truncation': cutting and {
                'direction': cutting['direction'].capitalize(), 'max_length': cutting['max_length'],
                'strategy': ''.join(w.capitalize() for w in cutting['strategy'].split('_')), 'stride': cutting['stride']},
            'padding': padding and {
                'strategy': 'BatchLongest' if padding['length'] is None else {'Fixed': padding['length']},
                'direction': padding['direction'].capitalize(), 'pad_to_multiple_of': padding['pad_to_multiple_of'],
                'pad_id': padding['pad_id'], 'pad_type_id': padding['pad_type_id'], 'pad_token': padding['pad_token']},
            'added_tokens': [{'id': i, **t.__getstate__()} for i, t in sorted(self._added.items())],
            **dict(zip(('normalizer', 'pre_tokenizer', 'post_processor', 'decoder'), (p and p.state() for p in parts))),
            'model': self._model.state()}

    def to_str(self, pretty=False):
        return json.dumps(self._state(), ensure_ascii=False, **({'indent': 2} if pretty else {'separators': (',', ':')}))

    def save(self, path, pretty=True):
        with open(path, 'w', encoding='utf-8') as file:
            file.write(self.to_str(pretty))

    @staticmethod
    def from_str(json_text):
        try:
            saved = json.loads(json_text)
        except ValueError as error:
            raise Exception(str(error)) from None
        tokenizer = Tokenizer(models.build(saved['model']))
        tokenizer._normalizer = normalizers.build(saved.get('normalizer'))
        tokenizer._pre_tokenizer = pre_tokenizers.build(saved.get('pre_tokenizer'))
        tokenizer._post_processor = processors.build(saved.get('post_processor'))
        tokenizer._decoder = decoders.build(saved.get('decoder'))
        for entry in saved.get('added_tokens') or ():
            entry = dict(entry)
            number = entry.pop('id')
            tokenizer._added[number] = AddedToken(**entry)
            tokenizer._added_ids[entry['content']] = number
        cutting, padding = saved.get('truncation'), saved.get('padding')
        if cutting:
            strategy = re.sub(r'(?<!^)(?=[A-Z])', '_', cutting['strategy']).lower()
            tokenizer._truncation = {'max_length': cutting['max_length'], 'stride': cutting['stride'], 'strategy': strategy,
                                     'direction': cutting.get('direction', 'Right').lower()}
        if padding:
            how = padding['strategy']
            tokenizer.enable_padding(direction=padding['direction'].lower(), pad_id=padding['pad_id'],
                                     pad_type_id=padding['pad_type_id'], pad_token=padding['pad_token'],
                                     length=how['Fixed'] if isinstance(how, dict) else None,
                                     pad_to_multiple_of=padding.get('pad_to_multiple_of'))
        tokenizer._changed()
        return tokenizer

    @staticmethod
    def from_buffer(buffer):
        return Tokenizer.from_str(bytes(buffer).decode())

    @staticmethod
    def from_file(path):
        with open(path, encoding='utf-8') as file:
            return Tokenizer.from_str(file.read())

    @staticmethod
    def from_pretrained(identifier, revision='main', token=None):
        from huggingface_hub import hf_hub_download
        return Tokenizer.from_file(hf_hub_download(identifier, 'tokenizer.json', revision=revision, token=token))

    def __getstate__(self):
        return self.to_str().encode()

    def __setstate__(self, state):
        self.__dict__.update(Tokenizer.from_buffer(state).__dict__)

    def __reduce__(self):
        return Tokenizer.from_buffer, (self.__getstate__(),)

    def __deepcopy__(self, memo):
        new = object.__new__(Tokenizer)
        new.__dict__.update(self.__dict__)
        new._added = {i: copy.copy(token) for i, token in self._added.items()}
        new._added_ids = dict(self._added_ids)
        for name in ('_normalizer', '_pre_tokenizer', '_post_processor', '_decoder', '_model'):
            setattr(new, name, copy.deepcopy(getattr(self, name), memo))
        new._changed()
        return new

    def __repr__(self):
        return self._shown(None)

    def __str__(self):
        return self._shown(5)

    def _shown(self, limit):
        state = self._state()
        model, order = state.pop('model'), ('version', 'truncation', 'padding', 'added_tokens')
        state = {k: state[k] for k in (*order, *(k for k in state if k not in order))} | {'model': model}
        return f'Tokenizer({_fields(state, limit)})'

    # -- training --------------------------------------------------------------------------------------------------------
    def train_from_iterator(self, iterator, trainer=None, length=None):
        from . import trainers
        trainer = trainer or trainers.for_model(self._model)

        def texts(source):
            for item in source:
                if isinstance(item, str):
                    yield item
                else:
                    yield from item
        counts = {}
        for text in texts(iterator):
            piece = text, 0, None
            if self._normalizer:
                piece = self._normalizer.apply(piece)
            for part in self._pre_tokenizer.apply([piece]) if self._pre_tokenizer else [piece]:
                counts[part[0]] = counts.get(part[0], 0) + 1
        counts.pop('', None)
        self.model = trainer.train_model(counts, self._model)
        self.add_special_tokens(trainer.special_tokens)

    def train(self, files, trainer=None):
        def lines():
            for name in [files] if isinstance(files, str) else files:
                with open(name, encoding='utf-8') as file:
                    yield from file
        self.train_from_iterator(lines(), trainer)

