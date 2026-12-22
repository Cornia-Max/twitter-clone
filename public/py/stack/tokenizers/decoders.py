from ._part import Chain, Part, builder
from ._text import CHAR_BYTE, pattern_of

__all__ = ['DecodeStream', 'Decoder', 'BPEDecoder', 'ByteFallback', 'ByteLevel', 'CTC', 'Fuse', 'Metaspace', 'Replace',
           'Sequence', 'Strip', 'WordPiece']


class Decoder(Part):
    def chain(self, tokens):
        """Tokens in, pieces of text out."""
        return tokens

    def decode(self, tokens):
        return ''.join(self.chain(list(tokens)))

    @staticmethod
    def custom(decoder):
        return _Custom(decoder)


class ByteLevel(Decoder):
    def state(self):
        return {'type': 'ByteLevel', 'add_prefix_space': True, 'trim_offsets': True, 'use_regex': True}

    @classmethod
    def restore(cls, saved):
        return cls()

    def chain(self, tokens):
        out = bytearray()
        for token in tokens:
            try:
                out += bytes([CHAR_BYTE[c] for c in token])
            except KeyError:
                out += token.encode()
        return [out.decode('utf-8', 'replace')]


class Replace(Decoder):
    FIELDS = (('pattern',), ('content',))

    def setup(self):
        self._pattern, self.pattern = pattern_of(self.pattern)

    def chain(self, tokens):
        return [self._pattern.sub(lambda _: self.content, token) for token in tokens]


class ByteFallback(Decoder):
    def chain(self, tokens):
        out, waiting = [], bytearray()

        def flush():
            if waiting:
                try:
                    out.append(waiting.decode())
                except UnicodeDecodeError:
                    out.extend('\ufffd' * len(waiting))
                waiting.clear()
        for token in tokens:
            if len(token) == 6 and token.startswith('<0x') and token.endswith('>'):
                try:
                    waiting.append(int(token[3:5], 16))
                    continue
                except ValueError:
                    pass
            flush()
            out.append(token)
        flush()
        return out


class Fuse(Decoder):
    def chain(self, tokens):
        return [''.join(tokens)]


class Strip(Decoder):
    FIELDS = (('content', ' '), ('start', 0), ('stop', 0))
    RENAMED = {'left': 'start', 'right': 'stop'}

    def chain(self, tokens):
        out = []
        for token in tokens:
            first, last = 0, len(token)
            while first < min(self.start, len(token)) and token[first] == self.content:
                first += 1
            while last > 0 and len(token) - last < self.stop and token[last - 1] == self.content:
                last -= 1
            out.append(token[first:max(first, last)])
        return out


class Metaspace(Decoder):
    FIELDS = (('replacement', '▁'), ('prepend_scheme', 'always'), ('split', True))

    @classmethod
    def restore(cls, saved):
        scheme = saved.get('prepend_scheme') or ('always' if saved.get('add_prefix_space', True) else 'never')
        return cls(saved.get('replacement', '▁'), scheme, saved.get('split', True))

    def chain(self, tokens):
        out = []
        for i, token in enumerate(tokens):
            text = token.replace(self.replacement, ' ')
            out.append(text[1:] if i == 0 and self.prepend_scheme != 'never' and text.startswith(' ') else text)
        return out


def cleanup(text):
    for old, new in ((' .', '.'), (' ?', '?'), (' !', '!'), (' ,', ','), (" ' ", "'"), (" n't", "n't"), (" 'm", "'m"),
                     (' do not', " don't"), (" 's", "'s"), (" 've", "'ve"), (" 're", "'re")):
        text = text.replace(old, new)
    return text


class WordPiece(Decoder):
    FIELDS = (('prefix', '##'), ('cleanup', True))

    def chain(self, tokens):
        out = []
        for i, token in enumerate(tokens):
            if i:
                token = token.replace(self.prefix, '', 1) if token.startswith(self.prefix) else ' ' + token
            out.append(cleanup(token) if self.cleanup else token)
        return out


class BPEDecoder(Decoder):
    FIELDS = (('suffix', '</w>'),)

    def chain(self, tokens):
        last = len(tokens) - 1
        return [token.replace(self.suffix, '' if i == last else ' ') for i, token in enumerate(tokens)]


class CTC(Decoder):
    FIELDS = (('pad_token', '<pad>'), ('word_delimiter_token', '|'), ('cleanup', True))

    def chain(self, tokens):
        out = []
        for i, token in enumerate(tokens):
            if i and token == tokens[i - 1]:
                continue
            text = token.replace(self.pad_token, '')
            if self.cleanup:
                text = cleanup(text).replace(self.word_delimiter_token, ' ')
            if text:
                out.append(text)
        return out


class _Custom(Decoder):
    def __init__(self, decoder):
        self._own = decoder

    def chain(self, tokens):
        return self._own.decode_chain(tokens)


class Sequence(Chain, Decoder):
    KEY = 'decoders'

    def chain(self, tokens):
        for part in self.parts:
            tokens = part.chain(tokens)
        return tokens


build = builder([BPEDecoder, ByteFallback, ByteLevel, CTC, Fuse, Metaspace, Replace, Sequence, Strip, WordPiece])
Sequence.build = staticmethod(build)


class DecodeStream:
    """Turns ids into text one by one, holding back what is not a whole character yet."""

    def __init__(self, ids=None, skip_special_tokens=False):
        self._ids, self._skip = list(ids or []), skip_special_tokens
        self._prefix, self._at = '', 0
        self._read = 0

    def step(self, tokenizer, id):
        self._ids += [id] if isinstance(id, int) else list(id)
        if not self._prefix and self._at:
            self._prefix = tokenizer.decode(self._ids[:self._at], self._skip)
        text = tokenizer.decode(self._ids, self._skip)
        if len(text) > len(self._prefix) and not text.endswith('\ufffd'):
            new = text[len(self._prefix):]
            self._ids = self._ids[self._read:]
            self._prefix = tokenizer.decode(self._ids, self._skip)
            self._read = self._at = len(self._ids)
            return new
        return None
