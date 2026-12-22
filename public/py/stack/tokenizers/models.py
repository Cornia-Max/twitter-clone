import heapq
import json
import math
import os
import random

from ._part import Part, builder

__all__ = ['Model', 'BPE', 'Unigram', 'WordLevel', 'WordPiece']


class Token:
    def __init__(self, id, value, offsets):
        self.id, self.value, self.offsets = id, value, offsets

    def as_tuple(self):
        return self.id, self.value, self.offsets


class Model(Part):
    """`split(word)` gives [(id, first character, last character)]."""

    def __deepcopy__(self, memo):
        """The vocabulary never changes in place, so copies share it."""
        new = object.__new__(type(self))
        new.__dict__.update(self.__dict__)
        return new

    def tokenize(self, sequence):
        return [Token(i, self.name(i, sequence[a:b]), (a, b)) for i, a, b in self.split(sequence)]

    def ids(self, word):
        return [i for i, _, _ in self.split(word)]

    def name(self, id, text):
        """The token as an encoding shows it, for a piece of text it stands for."""
        return self.id_to_token(id)

    def token_to_id(self, token):
        return self.vocab.get(token)

    def id_to_token(self, id):
        if self._names is None:
            self._names = {i: token for token, i in self.vocab.items()}
        return self._names.get(id)

    def get_vocab(self):
        return self.vocab

    def get_vocab_size(self):
        return len(self.vocab)

    def _changed(self):
        self._names = None
        self._cache = {}

    def _write(self, folder, name, text):
        path = os.path.join(folder, name)
        with open(path, 'w', encoding='utf-8') as file:
            file.write(text)
        return path


class BPE(Model):
    FIELDS = (('vocab', None), ('merges', None), ('cache_capacity', None), ('dropout', None), ('unk_token', None),
              ('continuing_subword_prefix', None), ('end_of_word_suffix', None), ('fuse_unk', False),
              ('byte_fallback', False), ('ignore_merges', False))

    def setup(self):
        if (self.vocab is None) != (self.merges is None):
            raise ValueError('`vocab` and `merges` must be both specified')
        if isinstance(self.vocab, str):
            self.vocab, self.merges = self.read_file(self.vocab, self.merges)
        self.vocab = self.vocab if self.vocab is not None else {}
        self._set_merges(self.merges or [])
        self._changed()

    def _set_merges(self, merges):
        """(left, right) ids -> (rank, id of the result)."""
        self._table = table = {}
        vocab, skip = self.vocab, len(self.continuing_subword_prefix or '')
        self.merges = merges
        for rank, merge in enumerate(merges):
            left, right = merge.split(' ', 1) if type(merge) is str else merge
            try:
                table[vocab[left], vocab[right]] = rank, vocab[left + (right[skip:] if skip else right)]
            except KeyError as error:
                raise Exception(f'Error while initializing BPE: Token `{error.args[0]}` out of vocabulary') from None

    def state(self):
        return {'type': 'BPE', 'dropout': self.dropout, 'unk_token': self.unk_token,
                'continuing_subword_prefix': self.continuing_subword_prefix, 'end_of_word_suffix': self.end_of_word_suffix,
                'fuse_unk': self.fuse_unk, 'byte_fallback': self.byte_fallback, 'ignore_merges': self.ignore_merges,
                'vocab': dict(sorted(self.vocab.items(), key=lambda kv: kv[1])),
                'merges': [m.split(' ', 1) if type(m) is str else list(m) for m in self.merges]}

    @staticmethod
    def read_file(vocab, merges):
        with open(vocab, encoding='utf-8') as file:
            table = json.load(file)
        with open(merges, encoding='utf-8') as file:
            rows = [tuple(line.rstrip('\n').split(' ')) for line in file if line.strip() and not line.startswith('#version')]
        return table, rows

    @classmethod
    def from_file(cls, vocab, merges, **options):
        return cls(*cls.read_file(vocab, merges), **options)

    def ids(self, word):
        found = self._cache.get(word)
        if found is None:
            found = [i for i, _, _ in self._merge(word)]
            if not self.dropout and len(word) < 256:
                if len(self._cache) > 200_000:
                    self._cache.clear()
                self._cache[word] = found
        return found

    def split(self, word):
        return self._merge(word)

    def _symbols(self, word):
        vocab, out, last = self.vocab, [], len(word) - 1
        prefix, suffix = self.continuing_subword_prefix or '', self.end_of_word_suffix or ''
        for i, c in enumerate(word):
            token = (prefix if i else '') + c + (suffix if i == last else '')
            number = vocab.get(token)
            if number is not None:
                out.append([number, i, i + 1])
                continue
            if self.byte_fallback:
                codes = [vocab.get(f'<0x{b:02X}>') for b in token.encode('utf-8', 'surrogatepass')]
                if None not in codes:
                    out += [[code, i, i + 1] for code in codes]
                    continue
            if self.unk_token is not None:
                unknown = vocab.get(self.unk_token)
                if unknown is None:
                    raise Exception(f'Unk token `{self.unk_token}` not found in the vocabulary')
                if self.fuse_unk and out and out[-1][0] == unknown and out[-1][2] == i:
                    out[-1][2] = i + 1
                else:
                    out.append([unknown, i, i + 1])
        return out

    def _merge(self, word):
        if not word:
            return []
        if self.ignore_merges and word in self.vocab:
            return [(self.vocab[word], 0, len(word))]
        parts, table, dropout = self._symbols(word), self._table, self.dropout
        if len(parts) < 24:
            while len(parts) > 1:
                best = None
                for i in range(len(parts) - 1):
                    found = table.get((parts[i][0], parts[i + 1][0]))
                    if found and (best is None or found[0] < best[0]) and not (dropout and random.random() < dropout):
                        best = found[0], i, found[1]
                if best is None:
                    break
                _, i, new = best
                parts[i:i + 2] = [[new, parts[i][1], parts[i + 1][2]]]
            return parts
        # Long words: a queue of merges over a linked list.
        after = list(range(1, len(parts))) + [-1]
        before = list(range(-1, len(parts) - 1))
        queue = []
        for i in range(len(parts) - 1):
            found = table.get((parts[i][0], parts[i + 1][0]))
            if found:
                queue.append((found[0], i, found[1]))
        heapq.heapify(queue)
        while queue:
            rank, i, new = heapq.heappop(queue)
            j = after[i]
            if parts[i] is None or j < 0:
                continue
            found = table.get((parts[i][0], parts[j][0]))
            if not found or found[0] != rank or found[1] != new or dropout and random.random() < dropout:
                continue
            parts[i] = [new, parts[i][1], parts[j][2]]
            parts[j] = None
            after[i] = k = after[j]
            if k >= 0:
                before[k] = i
                found = table.get((new, parts[k][0]))
                if found:
                    heapq.heappush(queue, (found[0], i, found[1]))
            h = before[i]
            if h >= 0:
                found = table.get((parts[h][0], new))
                if found:
                    heapq.heappush(queue, (found[0], h, found[1]))
        return [p for p in parts if p is not None]

    def save(self, folder, prefix=None, name=None):
        prefix = prefix or name
        stem = f'{prefix}-' if prefix else ''
        state = self.state()
        rows = '#version: 0.2\n' + ''.join(f'{a} {b}\n' for a, b in state['merges'])
        return [self._write(folder, f'{stem}vocab.json', json.dumps(state['vocab'], ensure_ascii=False, separators=(',', ':'))),
                self._write(folder, f'{stem}merges.txt', rows)]


class WordPiece(Model):
    FIELDS = (('vocab', None), ('unk_token', '[UNK]'), ('continuing_subword_prefix', '##'), ('max_input_chars_per_word', 100))

    def setup(self):
        if isinstance(self.vocab, str):
            self.vocab = self.read_file(self.vocab)
        self.vocab = self.vocab or {}
        self._changed()

    def state(self):
        state = super().state()
        return state | {'vocab': state.pop('vocab')}

    @staticmethod
    def read_file(vocab):
        with open(vocab, encoding='utf-8') as file:
            return {line.rstrip('\n'): i for i, line in enumerate(file)}

    @classmethod
    def from_file(cls, vocab, **options):
        return cls(cls.read_file(vocab), **options)

    def ids(self, word):
        found = self._cache.get(word)
        if found is None:
            found = self._cache[word] = [i for i, _, _ in self.split(word)]
        return found

    def split(self, word):
        vocab = self.vocab
        if len(word) <= self.max_input_chars_per_word:
            out, at = [], 0
            while at < len(word):
                end = len(word)
                while end > at:
                    found = vocab.get((self.continuing_subword_prefix if at else '') + word[at:end])
                    if found is not None:
                        break
                    end -= 1
                else:
                    break
                out.append((found, at, end))
                at = end
            else:
                return out
        if self.unk_token not in vocab:
            raise Exception('WordPiece error: Missing [UNK] token from the vocabulary')
        return [(vocab[self.unk_token], 0, len(word))]

    def save(self, folder, prefix=None, name=None):
        prefix = prefix or name
        rows = ''.join(f'{t}\n' for t, _ in sorted(self.vocab.items(), key=lambda kv: kv[1]))
        return [self._write(folder, f'{prefix}-vocab.txt' if prefix else 'vocab.txt', rows)]


class WordLevel(Model):
    FIELDS = (('vocab', None), ('unk_token', '<unk>'))

    def setup(self):
        if isinstance(self.vocab, str):
            self.vocab = self.read_file(self.vocab)
        self.vocab = self.vocab or {}
        self._changed()

    @staticmethod
    def read_file(vocab):
        with open(vocab, encoding='utf-8') as file:
            return json.load(file)

    @classmethod
    def from_file(cls, vocab, unk_token=None):
        return cls(cls.read_file(vocab), unk_token)

    def split(self, word):
        found = self.vocab.get(word, self.vocab.get(self.unk_token))
        if found is None:
            raise Exception('WordLevel error: Missing [UNK] token from the vocabulary')
        return [(found, 0, len(word))]

    def save(self, folder, prefix=None, name=None):
        prefix = prefix or name
        return [self._write(folder, f'{prefix}-vocab.json' if prefix else 'vocab.json', json.dumps(self.vocab,
                                                                                                 ensure_ascii=False))]


class Unigram(Model):
    FIELDS = (('vocab', None), ('unk_id', None), ('byte_fallback', False))

    def setup(self):
        self._scores = [(token, float(score)) for token, score in self.vocab or []]
        self.vocab = {token: i for i, (token, _) in enumerate(self._scores)}
        self._longest = max(map(len, self.vocab), default=0)
        self._lowest = min((score for _, score in self._scores), default=0.0) - 10
        self._changed()

    def state(self):
        return {'type': 'Unigram', 'unk_id': self.unk_id, 'vocab': [list(pair) for pair in self._scores],
                'byte_fallback': self.byte_fallback}

    def name(self, id, text):
        return text if id == self.unk_id else self.id_to_token(id)

    def ids(self, word):
        found = self._cache.get(word)
        if found is None:
            found = [i for i, _, _ in self.split(word)]
            if len(word) < 64:
                self._cache[word] = found
        return found

    def split(self, word):
        size, vocab, scores = len(word), self.vocab, self._scores
        best = [0.0] + [-math.inf] * size
        back = [None] * (size + 1)
        for i in range(size):
            single = False
            for j in range(i + 1, min(size, i + self._longest) + 1):
                number = vocab.get(word[i:j])
                if number is None:
                    continue
                single = single or j == i + 1
                score = best[i] + scores[number][1]
                if score > best[j]:
                    best[j], back[j] = score, (i, number)
            if not single and best[i] + self._lowest > best[i + 1]:
                best[i + 1], back[i + 1] = best[i] + self._lowest, (i, None)
        out, at = [], size
        while at > 0:
            first, number = back[at]
            out.append((number, first, at))
            at = first
        out.reverse()
        return self._unknowns(word, out)

    def _unknowns(self, word, parts):
        out, i = [], 0
        while i < len(parts):
            number, first, last = parts[i]
            if number is not None:
                out.append(parts[i])
                i += 1
                continue
            while i + 1 < len(parts) and parts[i + 1][0] is None:
                i += 1
                last = parts[i][2]
            i += 1
            codes = [self.vocab.get(f'<0x{b:02X}>') for b in word[first:last].encode()] if self.byte_fallback else [None]
            if None not in codes:
                out += [(code, first, last) for code in codes]
            elif self.unk_id is None:
                raise Exception('Encountered an unknown token but `unk_id` is missing')
            else:
                out.append((self.unk_id, first, last))
        return out

    def save(self, folder, prefix=None, name=None):
        prefix = prefix or name
        return [self._write(folder, f'{prefix}-unigram.json' if prefix else 'unigram.json', json.dumps(self.state(),
                                                                                                     ensure_ascii=False))]


_known = builder([BPE, Unigram, WordLevel, WordPiece])


def build(saved):
    if isinstance(saved, dict) and 'type' not in saved:
        kind = 'BPE' if 'merges' in saved else 'Unigram' if isinstance(saved.get('vocab'), list) else 'WordPiece' if \
            'continuing_subword_prefix' in saved else 'WordLevel'
        saved = {'type': kind, **saved}
    return _known(saved)
