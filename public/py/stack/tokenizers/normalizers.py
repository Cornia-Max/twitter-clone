import base64
import struct
import unicodedata

import regex

from ._part import Chain, Part, builder
from ._text import (byte_chars, is_chinese, pattern_of, per_character, rebuilt, unicode_form)

_CLUSTERS = regex.compile(r'\X').finditer

__all__ = ['Normalizer', 'BertNormalizer', 'NFD', 'NFKD', 'NFC', 'NFKC', 'Sequence', 'Lowercase', 'Strip', 'StripAccents',
           'Prepend', 'Replace', 'Nmt', 'Precompiled', 'ByteLevel', 'unicode_normalizer_from_str']


class Normalizer(Part):
    def apply(self, piece):
        """A piece in, a piece out."""
        return piece

    def normalize_str(self, sequence):
        return self.apply((sequence, 0, None))[0]

    def normalize(self, normalized):
        normalized.piece = self.apply(normalized.piece)

    @staticmethod
    def custom(normalizer):
        return _Custom(normalizer)


class NFC(Normalizer):
    def apply(self, piece):
        return unicode_form(piece, type(self).__name__)


class NFD(NFC):
    pass


class NFKC(NFC):
    pass


class NFKD(NFC):
    pass


class Lowercase(Normalizer):
    def apply(self, piece):
        lower = piece[0].lower()
        if lower == piece[0]:
            return piece
        if piece[2] is None and len(lower) == len(piece[0]):
            return lower, piece[1], None
        return per_character(piece, str.lower)


class Strip(Normalizer):
    FIELDS = (('left', True), ('right', True))

    def state(self):
        return {'type': 'Strip', 'strip_left': self.left, 'strip_right': self.right}

    @classmethod
    def restore(cls, saved):
        return cls(saved.get('strip_left', saved.get('left', True)), saved.get('strip_right', saved.get('right', True)))

    def apply(self, piece):
        text = piece[0]
        first = len(text) - len(text.lstrip()) if self.left else 0
        last = len(text.rstrip()) if self.right else len(text)
        return piece if first == 0 and last == len(text) else rebuilt(piece, [(text[first:last], first, max(first, last))])


class StripAccents(Normalizer):
    def apply(self, piece):
        return piece if piece[0].isascii() else per_character(piece, lambda c: '' if unicodedata.category(c) == 'Mn' else c)


class Prepend(Normalizer):
    FIELDS = (('prepend', '▁'),)

    def apply(self, piece):
        if not piece[0]:
            return piece
        text, spans = rebuilt(piece, [(piece[0], 0, len(piece[0]))])[::2]
        return self.prepend + text, piece[1], [spans[0]] * len(self.prepend) + spans


class Replace(Normalizer):
    FIELDS = (('pattern',), ('content',))

    def setup(self):
        self._pattern, self.pattern = pattern_of(self.pattern)

    def apply(self, piece):
        text = piece[0]
        only = self.pattern.get('String')
        if only is not None:
            if only not in text:
                return piece
            if piece[2] is None and len(only) == len(self.content):
                return text.replace(only, self.content), piece[1], None
        parts, at = [], 0
        for match in self._pattern.finditer(text):
            first, last = match.span()
            if last == first:
                continue
            parts += [(text[at:first], at, first), (self.content, first, last)]
            at = last
        return rebuilt(piece, [*parts, (text[at:], at, len(text))]) if parts else piece


class BertNormalizer(Normalizer):
    FIELDS = (('clean_text', True), ('handle_chinese_chars', True), ('strip_accents', None), ('lowercase', True))

    def apply(self, piece):
        if self.clean_text:
            piece = per_character(piece, self._clean)
        if self.handle_chinese_chars and not piece[0].isascii():
            piece = per_character(piece, lambda c: f' {c} ' if is_chinese(c) else c)
        if self.strip_accents if self.strip_accents is not None else self.lowercase:
            piece = StripAccents().apply(unicode_form(piece, 'NFD'))
        return Lowercase().apply(piece) if self.lowercase else piece

    @staticmethod
    def _clean(c):
        if c in '\t\n\r':
            return ' '
        if c == '\0' or c == '\ufffd' or unicodedata.category(c)[0] == 'C':
            return ''
        return ' ' if c.isspace() else c


class Nmt(Normalizer):
    def apply(self, piece):
        def change(c):
            n = ord(c)
            if n in range(0x1, 0x9) or n == 0xB or n in range(0xE, 0x20) or n in (0x7F, 0x8F, 0x9F):
                return ''
            blank = (0x9, 0xA, 0xC, 0xD, 0x1680, 0x200E, 0x200F, 0x2028, 0x2029, 0x2581, 0xFEFF, 0xFFFD)
            return ' ' if n in blank or 0x200B <= n <= 0x200D else c
        return per_character(piece, change)


class ByteLevel(Normalizer):
    def apply(self, piece):
        return per_character(piece, byte_chars)


class Precompiled(Normalizer):
    """SentencePiece's rules: a double-array trie over UTF-8 followed by the replacements."""
    FIELDS = (('precompiled_charsmap',),)

    def setup(self):
        raw = self.precompiled_charsmap
        self._raw = base64.b64decode(raw) if isinstance(raw, str) else bytes(raw)
        self.precompiled_charsmap = base64.b64encode(self._raw).decode()
        size = struct.unpack('<I', self._raw[:4])[0]
        self._trie = struct.unpack(f'<{size // 4}I', self._raw[4:4 + size])
        self._text = self._raw[4 + size:]
        self._known = {}

    def _find(self, key):
        found = self._known.get(key, self)
        if found is not self:
            return found
        trie, node, result = self._trie, 0, None
        unit = trie[0]
        node ^= (unit >> 10) << ((unit & (1 << 9)) >> 6)
        for byte in key.encode('utf-8', 'surrogatepass'):
            if not byte:
                break
            node ^= byte
            unit = trie[node] if node < len(trie) else 0
            if unit & ((1 << 31) | 0xFF) != byte:
                break
            node ^= (unit >> 10) << ((unit & (1 << 9)) >> 6)
            if unit >> 8 & 1:
                at = trie[node] & ((1 << 31) - 1)
                result = self._text[at:self._text.index(b'\0', at)].decode()
                break
        self._known[key] = result
        return result

    def apply(self, piece):
        text, parts, same = piece[0], [], True
        for match in _CLUSTERS(text):
            cluster, i = match.group(), match.start()
            whole = self._find(cluster) if len(cluster.encode('utf-8', 'surrogatepass')) < 6 else None
            for j, (c, new) in enumerate([(cluster, whole)] if whole is not None else [(c, self._find(c)) for c in cluster]):
                parts.append((c if new is None else new, i + j, i + j + 1))
                same = same and new in (None, c)
        return piece if same else rebuilt(piece, parts)


class _Custom(Normalizer):
    def __init__(self, normalizer):
        self._own = normalizer

    def state(self):
        raise Exception('Custom Normalizer cannot be serialized')

    def apply(self, piece):
        from . import NormalizedString
        text = NormalizedString(piece[0], piece)
        self._own.normalize(text)
        return text.piece


class Sequence(Chain, Normalizer):
    KEY = 'normalizers'

    def apply(self, piece):
        for part in self.parts:
            piece = part.apply(piece)
        return piece


build = builder([BertNormalizer, NFD, NFKD, NFC, NFKC, Sequence, Lowercase, Strip, StripAccents, Prepend, Replace, Nmt,
                 Precompiled, ByteLevel])
Sequence.build = staticmethod(build)
NORMALIZERS = {'nfc': NFC, 'nfd': NFD, 'nfkc': NFKC, 'nfkd': NFKD}


def unicode_normalizer_from_str(normalizer):
    if normalizer not in NORMALIZERS:
        raise ValueError(f'{normalizer} is not a known unicode normalizer. Available are {NORMALIZERS.keys()}')
    return NORMALIZERS[normalizer]()
