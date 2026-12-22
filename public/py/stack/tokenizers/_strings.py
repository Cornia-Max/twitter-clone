"""The objects handed to custom normalizers and pre-tokenizers."""
from . import normalizers
from ._text import BEHAVIORS, cut, pattern_of, per_character, rebuilt, span, split


class NormalizedString:
    def __init__(self, sequence, piece=None):
        self._original, self.piece = sequence, piece or (sequence, 0, None)

    normalized = property(lambda self: self.piece[0])
    original = property(lambda self: self._original)

    def __str__(self):
        return self.piece[0]

    def __repr__(self):
        return f'NormalizedString(original="{self._original}", normalized="{self.piece[0]}")'

    def _part(name, *options):
        def apply(self):
            self.piece = getattr(normalizers, name)(*options).apply(self.piece)
        return apply

    nfc, nfd, nfkc, nfkd = _part('NFC'), _part('NFD'), _part('NFKC'), _part('NFKD')
    lowercase, strip = _part('Lowercase'), _part('Strip')
    lstrip, rstrip = _part('Strip', True, False), _part('Strip', False, True)
    del _part

    def uppercase(self):
        self.piece = per_character(self.piece, str.upper)

    def prepend(self, s):
        self.piece = normalizers.Prepend(s).apply(self.piece)

    def append(self, s):
        text, base, spans = rebuilt(self.piece, [(self.piece[0], 0, len(self.piece[0]))])
        self.piece = text + s, base, spans + [spans[-1] if spans else (0, 0)] * len(s)

    def clear(self):
        self.piece = '', self.piece[1], []

    def filter(self, func):
        self.piece = per_character(self.piece, lambda c: c if func(c) else '')

    def map(self, func):
        self.piece = per_character(self.piece, func)

    def for_each(self, func):
        for c in self.piece[0]:
            func(c)

    def replace(self, pattern, content):
        self.piece = normalizers.Replace(pattern, content).apply(self.piece)

    def slice(self, range):
        first, last, _ = (range if isinstance(range, slice) else slice(*range)).indices(len(self.piece[0]))
        return NormalizedString(self.piece[0][first:last], cut(self.piece, first, last)) if first < last else None

    def __getitem__(self, range):
        return self.slice(slice(range, range + 1) if isinstance(range, int) else range)

    def split(self, pattern, behavior):
        behavior = getattr(behavior, 'value', behavior)
        matches = [m.span() for m in pattern_of(pattern)[0].finditer(self.piece[0])]
        return [NormalizedString(p[0], p) for p in split(self.piece, matches, BEHAVIORS[behavior])]


class PreTokenizedString:
    def __init__(self, sequence, pieces=None):
        self._sequence, self.pieces, self._tokens = sequence, pieces or [(sequence, 0, None)], {}

    def split(self, func):
        out = []
        for i, piece in enumerate(self.pieces):
            out += [new.piece if isinstance(new, NormalizedString) else new for new in
                    func(i, NormalizedString(piece[0], piece)) if new is not None]
        self.pieces = [piece for piece in out if piece[0]]

    def normalize(self, func):
        for i, piece in enumerate(self.pieces):
            text = NormalizedString(piece[0], piece)
            func(text)
            self.pieces[i] = text.piece

    def tokenize(self, func):
        for i, piece in enumerate(self.pieces):
            self._tokens[i] = func(piece[0])

    def get_splits(self, offset_referential='original', offset_type='char'):
        return [(piece[0], span(piece, 0, len(piece[0])), self._tokens.get(i)) for i, piece in enumerate(self.pieces)]

    def to_encoding(self, type_id=0, word_idx=None):
        from ._encoding import Encoding
        out = Encoding(tokens=[], offsets=[], words=[], seqs=[])
        for i, piece in enumerate(self.pieces):
            if i not in self._tokens:
                raise Exception('Split has not been tokenized, call `PreTokenizedString::tokenize` first')
            for token in self._tokens[i]:
                out.ids.append(token.id)
                out._tokens.append(token.value)
                out._offsets.append(span(piece, *token.offsets))
                out._words.append(i if word_idx is None else word_idx)
        n = len(out.ids)
        out.type_ids, out.special_tokens_mask, out.attention_mask, out._seqs = [type_id] * n, [0] * n, [1] * n, [0] * n
        return out
