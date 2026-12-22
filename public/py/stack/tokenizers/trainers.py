import heapq
import math
import sys
import time

from . import models

__all__ = ['Trainer', 'BpeTrainer', 'UnigramTrainer', 'WordLevelTrainer', 'WordPieceTrainer', 'for_model']


class _Bar:
    """The three progress lines of a training run."""

    def __init__(self, title, total, on):
        self.title, self.total, self.on = title, total, on and sys.stderr.isatty()
        self.start, self.last = time.time(), 0

    def show(self, done):
        now = time.time()
        if not self.on or now - self.last < 0.1 and done < self.total:
            return
        self.last = now
        share = done / self.total if self.total else 1
        spent = int(now - self.start)
        bar = '█' * int(share * 40) + '░' * (40 - int(share * 40))
        sys.stderr.write(f'\r[{spent // 3600:02}:{spent // 60 % 60:02}:{spent % 60:02}] {self.title:<30} {bar} '
                         f'{done:<8} / {self.total:>8}')
        if done >= self.total:
            sys.stderr.write('\n')
        sys.stderr.flush()


class Trainer:
    DEFAULTS = {'show_progress': True, 'special_tokens': ()}

    def __init__(self, **options):
        for name in options:
            if name not in self.DEFAULTS:
                raise TypeError(f"{type(self).__name__}.__new__() got an unexpected keyword argument '{name}'")
        self.__dict__.update(self.DEFAULTS | options)
        from . import AddedToken
        self.special_tokens = [AddedToken(t, special=True, normalized=False) if isinstance(t, str) else t
                               for t in self.special_tokens]
        for token in self.special_tokens:
            token.special = True

    def __repr__(self):
        rows = ', '.join(f'{k}={getattr(self, k)!r}' for k in self.DEFAULTS)
        return f'{type(self).__name__}({type(self).__name__}({rows}))'


class BpeTrainer(Trainer):
    DEFAULTS = {'min_frequency': 0, 'vocab_size': 30000, 'show_progress': True, 'progress_format': 'indicatif',
                'special_tokens': (), 'limit_alphabet': None, 'initial_alphabet': (), 'continuing_subword_prefix': None,
                'end_of_word_suffix': None, 'max_token_length': None}

    def train_model(self, counts, old):
        vocab, merges = self._learn(counts)
        keep = {name: getattr(old, name) for name in ('dropout', 'unk_token', 'fuse_unk', 'byte_fallback', 'ignore_merges')
                if hasattr(old, name)}
        return models.BPE(vocab, merges, continuing_subword_prefix=self.continuing_subword_prefix,
                          end_of_word_suffix=self.end_of_word_suffix, **keep)

    def _learn(self, counts):
        vocab = {}
        for token in self.special_tokens:
            vocab.setdefault(token.content, len(vocab))
        letters = {c[0]: math.inf for c in self.initial_alphabet if c}
        for word, n in counts.items():
            for c in word:
                letters[c] = letters.get(c, 0) + n
        if self.limit_alphabet and len(letters) > self.limit_alphabet:
            letters = dict(sorted(letters.items(), key=lambda kv: -kv[1])[:self.limit_alphabet])
        for c in sorted(letters):
            vocab.setdefault(c, len(vocab))
        prefix, suffix = self.continuing_subword_prefix or '', self.end_of_word_suffix or ''
        words, weights = [], []
        bar = _Bar('Tokenize words', len(counts), self.show_progress)
        for done, (word, n) in enumerate(counts.items(), 1):
            symbols, last = [], len(word) - 1
            for i, c in enumerate(word):
                if c in letters:
                    symbols.append(vocab.setdefault((prefix if i else '') + c + (suffix if i == last else ''), len(vocab)))
            words.append(symbols)
            weights.append(n)
            bar.show(done)
        names = list(vocab)
        pairs, where = {}, {}
        bar = _Bar('Count pairs', len(words), self.show_progress)
        for w, symbols in enumerate(words):
            for pair in zip(symbols, symbols[1:]):
                pairs[pair] = pairs.get(pair, 0) + weights[w]
                where.setdefault(pair, set()).add(w)
            bar.show(w + 1)
        queue = [(-n, pair) for pair, n in pairs.items() if n > 0]
        heapq.heapify(queue)
        merges = []
        bar = _Bar('Compute merges', self.vocab_size, self.show_progress)
        while queue and len(names) < self.vocab_size:
            n, pair = heapq.heappop(queue)
            now = pairs.get(pair, 0)
            if -n != now:
                if now > 0:
                    heapq.heappush(queue, (-now, pair))
                continue
            if now < 1 or now < self.min_frequency:
                break
            left, right = names[pair[0]], names[pair[1]]
            token = left + (right[len(prefix):] if prefix and right.startswith(prefix) else right)
            if self.max_token_length and len(token) > self.max_token_length:
                pairs[pair] = 0
                continue
            new = vocab.get(token)
            if new is None:
                new = vocab[token] = len(names)
                names.append(token)
            merges.append((left, right))
            changed = set()
            for w in where.pop(pair):
                symbols, weight, i = words[w], weights[w], 0
                while i < len(symbols) - 1:
                    if (symbols[i], symbols[i + 1]) != pair:
                        i += 1
                        continue
                    if i:
                        before = symbols[i - 1]
                        pairs[before, pair[0]] = pairs.get((before, pair[0]), 0) - weight
                        pairs[before, new] = pairs.get((before, new), 0) + weight
                        where.setdefault((before, new), set()).add(w)
                        changed.add((before, new))
                    if i + 2 < len(symbols):
                        after = symbols[i + 2]
                        pairs[pair[1], after] = pairs.get((pair[1], after), 0) - weight
                        pairs[new, after] = pairs.get((new, after), 0) + weight
                        where.setdefault((new, after), set()).add(w)
                        changed.add((new, after))
                    symbols[i:i + 2] = [new]
                    i += 1
            pairs[pair] = 0
            for one in changed:
                if pairs[one] > 0:
                    heapq.heappush(queue, (-pairs[one], one))
            bar.show(len(names))
        bar.show(self.vocab_size)
        return vocab, merges


class WordPieceTrainer(BpeTrainer):
    DEFAULTS = BpeTrainer.DEFAULTS | {'continuing_subword_prefix': '##'}

    def train_model(self, counts, old):
        vocab, _ = self._learn(counts)
        return models.WordPiece(vocab, getattr(old, 'unk_token', '[UNK]'), self.continuing_subword_prefix or '##')


class WordLevelTrainer(Trainer):
    DEFAULTS = {'min_frequency': 0, 'vocab_size': 30000, 'show_progress': True, 'special_tokens': ()}

    def train_model(self, counts, old):
        order = sorted((-n, word) for word, n in counts.items() if n >= self.min_frequency)
        vocab = {}
        for word in [*(t.content for t in self.special_tokens), *(word for _, word in order)]:
            if len(vocab) < self.vocab_size:
                vocab.setdefault(word, len(vocab))
        return models.WordLevel(vocab, getattr(old, 'unk_token', None) or '<unk>')


class UnigramTrainer(Trainer):
    """Starts from the most useful substrings and drops the least useful of them between rounds of expectation maximisation."""
    DEFAULTS = {'show_progress': True, 'vocab_size': 8000, 'n_sub_iterations': 2, 'shrinking_factor': 0.75,
                'special_tokens': (), 'initial_alphabet': (), 'unk_token': None, 'max_piece_length': 16}

    def train_model(self, counts, old):
        letters = {c[0]: 1 for c in self.initial_alphabet if c}
        parts = {}
        for word, n in counts.items():
            for c in word:
                letters[c] = letters.get(c, 0) + n
            for i in range(len(word)):
                for j in range(i + 2, min(len(word), i + self.max_piece_length) + 1):
                    parts[word[i:j]] = parts.get(word[i:j], 0) + n
        special = [t.content for t in self.special_tokens]
        if self.unk_token and self.unk_token not in special:
            special.insert(0, self.unk_token)
        target = max(self.vocab_size - len(special), len(letters))
        seeds = heapq.nlargest(max(target * 3, 20000), ((n * len(p), p) for p, n in parts.items() if n > 1))
        scores = _normal({**letters, **{p: s for s, p in seeds}})
        while True:
            for _ in range(self.n_sub_iterations):
                expected = _expect(counts, scores, self.max_piece_length)
                scores = _normal({p: max(expected.get(p, 0.0), 1e-6 if p in letters else 0.0) for p in scores})
            if len(scores) <= target:
                break
            size = max(target, int(len(scores) * self.shrinking_factor))
            order = sorted(scores, key=lambda p: (p not in letters, -scores[p]))
            scores = {p: scores[p] for p in order[:size]}
        rows = [(token, 0.0) for token in special] + sorted(scores.items(), key=lambda kv: (-kv[1], kv[0]))
        unknown = special.index(self.unk_token) if self.unk_token else None
        return models.Unigram(rows, unknown)


def _normal(weights):
    weights = {p: w for p, w in weights.items() if w > 0}
    total = math.log(sum(weights.values()))
    return {p: math.log(w) - total for p, w in weights.items()}


def _add(a, b):
    return b if a == -math.inf else a + math.log1p(math.exp(b - a)) if a > b else b + math.log1p(math.exp(a - b))


def _expect(counts, scores, longest):
    """How often each piece is used, over all ways to cut the words."""
    out = {}
    for word, n in counts.items():
        size = len(word)
        forward, edges = [0.0] + [-math.inf] * size, []
        for i in range(size):
            if forward[i] == -math.inf:
                continue
            for j in range(i + 1, min(size, i + longest) + 1):
                score = scores.get(word[i:j])
                if score is not None:
                    forward[j] = _add(forward[j], forward[i] + score)
                    edges.append((i, j, score))
        if forward[size] == -math.inf:
            continue
        backward = [-math.inf] * size + [0.0]
        for i, j, score in reversed(edges):
            if backward[j] > -math.inf:
                share = forward[i] + score + backward[j] - forward[size]
                out[word[i:j]] = out.get(word[i:j], 0.0) + n * math.exp(share)
                backward[i] = _add(backward[i], score + backward[j])
    return out


def for_model(model):
    return {models.BPE: BpeTrainer, models.WordPiece: WordPieceTrainer, models.WordLevel: WordLevelTrainer,
            models.Unigram: UnigramTrainer}[type(model)]()
