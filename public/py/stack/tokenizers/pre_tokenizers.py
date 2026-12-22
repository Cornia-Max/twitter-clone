import unicodedata

from ._part import Chain, Part, builder
from ._text import (BEHAVIORS, BYTE_CHAR, byte_chars, compile_regex, cut, is_punctuation, pattern_of, rebuilt, span, split)

__all__ = ['PreTokenizer', 'BertPreTokenizer', 'ByteLevel', 'CharDelimiterSplit', 'Digits', 'FixedLength', 'Metaspace',
           'Punctuation', 'Sequence', 'Split', 'UnicodeScripts', 'Whitespace', 'WhitespaceSplit']

GPT2 = r"'(?:[sdmt]|ll|ve|re)| ?\p{L}+| ?\p{N}+| ?[^\s\p{L}\p{N}]+|\s+(?!\S)|\s+"


class PreTokenizer(Part):
    def apply(self, pieces):
        """Pieces in, smaller pieces out."""
        return pieces

    def pre_tokenize_str(self, sequence):
        return [(piece[0], span(piece, 0, len(piece[0]))) for piece in self.apply([(sequence, 0, None)])]

    def pre_tokenize(self, pretok):
        pretok.pieces = self.apply(pretok.pieces)

    @staticmethod
    def custom(pretok):
        return _Custom(pretok)


class ByteLevel(PreTokenizer):
    FIELDS = (('add_prefix_space', True), ('trim_offsets', True), ('use_regex', True))

    @staticmethod
    def alphabet():
        return list(BYTE_CHAR.values())

    def apply(self, pieces):
        out = []
        find = compile_regex(GPT2).finditer
        for piece in pieces:
            if self.add_prefix_space and not piece[0].startswith(' '):
                piece = prefixed(piece, ' ')
            words = [cut(piece, *m.span()) for m in find(piece[0])] if self.use_regex else [piece]
            for word in words:
                chars = byte_chars(word[0])
                out.append((chars, *word[1:]) if len(chars) == len(word[0]) else
                           rebuilt(word, [(byte_chars(c), i, i + 1) for i, c in enumerate(word[0])]))
        return out


def prefixed(piece, text):
    """`text` in front, attributed to the first character."""
    first = span(piece, 0, 1) if piece[0] else (piece[1], piece[1])
    rest = rebuilt(piece, [(piece[0], 0, len(piece[0]))])[2] if piece[0] else []
    return text + piece[0], piece[1], [first] * len(text) + rest


def _by_regex(pattern, behavior):
    find = compile_regex(pattern).finditer

    def apply(self, pieces):
        return [new for piece in pieces for new in split(piece, [m.span() for m in find(piece[0])], behavior)]
    return apply


class Whitespace(PreTokenizer):
    apply = _by_regex(r'\s+|(?<=\w)(?=[^\w\s])|(?<=[^\w\s])(?=\w)', 'Removed')


class WhitespaceSplit(PreTokenizer):
    apply = _by_regex(r'\s+', 'Removed')


def _characters(text, test):
    return [(i, i + 1) for i, c in enumerate(text) if test(c)]


class BertPreTokenizer(PreTokenizer):
    def apply(self, pieces):
        out = []
        for piece in WhitespaceSplit().apply(pieces):
            out += split(piece, _characters(piece[0], is_punctuation), 'Isolated')
        return out


class Punctuation(PreTokenizer):
    FIELDS = (('behavior', 'isolated'),)

    def setup(self):
        self.behavior = BEHAVIORS.get(self.behavior, self.behavior)

    def apply(self, pieces):
        return [new for piece in pieces for new in split(piece, _characters(piece[0], is_punctuation), self.behavior)]


class Digits(PreTokenizer):
    FIELDS = (('individual_digits', False),)

    def apply(self, pieces):
        behavior = 'Isolated' if self.individual_digits else 'Contiguous'
        return [new for piece in pieces for new in split(piece, _characters(piece[0], str.isnumeric), behavior)]


class CharDelimiterSplit(PreTokenizer):
    FIELDS = (('delimiter',),)

    def apply(self, pieces):
        return [new for piece in pieces for new in split(piece, _characters(piece[0], self.delimiter.__eq__), 'Removed')]


class Split(PreTokenizer):
    FIELDS = (('pattern',), ('behavior',), ('invert', False))

    def setup(self):
        self._pattern, self.pattern = pattern_of(self.pattern)
        self.behavior = BEHAVIORS.get(self.behavior, self.behavior)

    def apply(self, pieces):
        out = []
        for piece in pieces:
            matches = [m.span() for m in self._pattern.finditer(piece[0])]
            if self.invert:
                gaps, at = [], 0
                for first, last in matches:
                    if first > at:
                        gaps.append((at, first))
                    at = last
                matches = gaps + ([(at, len(piece[0]))] if at < len(piece[0]) else [])
            out += split(piece, matches, self.behavior)
        return out


class Metaspace(PreTokenizer):
    FIELDS = (('replacement', '▁'), ('prepend_scheme', 'always'), ('split', True))

    @classmethod
    def restore(cls, saved):
        scheme = saved.get('prepend_scheme') or ('always' if saved.get('add_prefix_space', True) else 'never')
        return cls(saved.get('replacement', '▁'), scheme, saved.get('split', True))

    def apply(self, pieces):
        out = []
        for piece in pieces:
            text = piece[0].replace(' ', self.replacement)
            piece = text, *piece[1:]
            if not text.startswith(self.replacement) and (self.prepend_scheme == 'always' or
                                                          self.prepend_scheme == 'first' and piece[1] == 0):
                piece = prefixed(piece, self.replacement)
            if self.split:
                out += split(piece, _characters(piece[0], self.replacement.__eq__), 'MergedWithNext')
            else:
                out.append(piece)
        return out


class FixedLength(PreTokenizer):
    FIELDS = (('length', 5),)

    def apply(self, pieces):
        return [cut(p, i, min(i + self.length, len(p[0]))) for p in pieces for i in range(0, len(p[0]), self.length)]


class UnicodeScripts(PreTokenizer):
    def apply(self, pieces):
        def script(c):
            name = unicodedata.name(c, '').partition(' ')[0]
            return 'Han' if name in ('HIRAGANA', 'KATAKANA', 'CJK') else name
        out = []
        for piece in pieces:
            at, previous = 0, None
            for i, c in enumerate(piece[0]):
                now = None if c.isspace() or not c.isalpha() else script(c)
                if now and previous and now != previous:
                    out.append(cut(piece, at, i))
                    at = i
                previous = now or previous
            out.append(cut(piece, at, len(piece[0])))
        return out


class _Custom(PreTokenizer):
    def __init__(self, pretok):
        self._own = pretok

    def state(self):
        raise Exception('Custom PreTokenizer cannot be serialized')

    def apply(self, pieces):
        from . import PreTokenizedString
        text = PreTokenizedString(''.join(p[0] for p in pieces), pieces)
        self._own.pre_tokenize(text)
        return text.pieces


class Sequence(Chain, PreTokenizer):
    KEY = 'pretokenizers'

    def apply(self, pieces):
        for part in self.parts:
            pieces = part.apply(pieces)
        return pieces


build = builder([BertPreTokenizer, ByteLevel, CharDelimiterSplit, Digits, FixedLength, Metaspace, Punctuation, Sequence, Split,
                 UnicodeScripts, Whitespace, WhitespaceSplit])
Sequence.build = staticmethod(build)
