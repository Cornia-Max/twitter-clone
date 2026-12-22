class Encoding:
    """
    What a text became. Only ids, type ids and masks are made at once; `_detail` gives the same encoding with tokens, offsets
    and words when somebody asks for them.
    """
    _detail = None
    trimmed = False

    def __init__(self, ids=(), types=(), special=(), attention=None, tokens=None, offsets=None, words=None, seqs=None):
        self.ids, self.type_ids, self.special_tokens_mask = list(ids), list(types), list(special)
        self.attention_mask = [1] * len(self.ids) if attention is None else attention
        self._tokens, self._offsets, self._words, self._seqs = tokens, offsets, words, seqs
        self.overflowing = []

    def _column(name):
        def read(self):
            column = getattr(self, name)
            if column is None:
                full = self._detail()
                for own in ('_tokens', '_offsets', '_words', '_seqs'):
                    setattr(self, own, getattr(full, own))
                column = getattr(self, name)
            return column if column is not None else []
        return read

    tokens = property(_column('_tokens'))
    offsets = property(_column('_offsets'))
    word_ids = property(_column('_words'))
    words = word_ids
    sequence_ids = property(_column('_seqs'))
    del _column

    @property
    def n_sequences(self):
        return max(1, len({s for s in self.sequence_ids if s is not None}))

    def __len__(self):
        return len(self.ids)

    def __repr__(self):
        return (f'Encoding(num_tokens={len(self.ids)}, attributes=[ids, type_ids, tokens, offsets, attention_mask, '
                'special_tokens_mask, overflowing])')

    def __getstate__(self):
        return {'ids': self.ids, 'types': self.type_ids, 'special': self.special_tokens_mask, 'attention': self.attention_mask,
                'tokens': self.tokens, 'offsets': self.offsets, 'words': self.word_ids, 'seqs': self.sequence_ids,
                'overflowing': self.overflowing}

    def __setstate__(self, state):
        overflowing = state.pop('overflowing')
        self.__init__(**state)
        self.overflowing = overflowing

    def _columns(self):
        return [self.ids, self.type_ids, self.special_tokens_mask, self.attention_mask,
                self._tokens, self._offsets, self._words, self._seqs]

    def part(self, first, last):
        return Encoding(*(c if c is None else c[first:last] for c in self._columns()))

    @staticmethod
    def merge(encodings, growing_offsets=True):
        out = Encoding(tokens=[], offsets=[], words=[], seqs=[])
        shift = 0
        for i, e in enumerate(encodings):
            out.ids += e.ids
            out.type_ids += e.type_ids
            out.special_tokens_mask += e.special_tokens_mask
            out.attention_mask += e.attention_mask
            out._tokens += e.tokens
            out._offsets += [(a + shift, b + shift) for a, b in e.offsets]
            out._words += e.word_ids
            out._seqs += e.sequence_ids
            if growing_offsets and e.offsets:
                shift = out._offsets[-1][1]
        return out

    def set_sequence_id(self, sequence_id):
        self._seqs = [sequence_id] * len(self.ids)

    def truncate(self, max_length, stride=0, direction='right'):
        if len(self.ids) <= max_length:
            return
        if max_length == 0:
            whole = self.part(0, len(self.ids))
            self._take(self.part(0, 0))
            self.overflowing = [whole]
            return
        if stride >= max_length:
            raise ValueError('assertion failed: stride < max_len')
        size, step = len(self.ids), max_length - stride
        if direction.lower() == 'right':
            ranges = [(i, min(i + max_length, size)) for i in range(0, size, step)]
            last = next(i for i, r in enumerate(ranges) if r[1] >= size)
        else:
            ranges = [(max(0, i - max_length), i) for i in range(size, 0, -step)]
            last = next(i for i, r in enumerate(ranges) if r[0] == 0)
        parts = [self.part(*r) for r in ranges[:last + 1]]
        self._take(parts[0])
        self.overflowing = parts[1:]

    def _take(self, other):
        (self.ids, self.type_ids, self.special_tokens_mask, self.attention_mask,
         self._tokens, self._offsets, self._words, self._seqs) = other._columns()

    def pad(self, length, direction='right', pad_id=0, pad_type_id=0, pad_token='[PAD]'):
        for other in self.overflowing:
            other.pad(length, direction, pad_id, pad_type_id, pad_token)
        n = length - len(self.ids)
        if n <= 0:
            return
        fills = (pad_id, pad_type_id, 1, 0, pad_token, (0, 0), None, None)
        left = direction.lower() == 'left'
        columns = [c if c is None else [fill] * n + c if left else c + [fill] * n
                   for c, fill in zip(self._columns(), fills)]
        (self.ids, self.type_ids, self.special_tokens_mask, self.attention_mask,
         self._tokens, self._offsets, self._words, self._seqs) = columns

    # -- positions -------------------------------------------------------------------------------------------------------
    def _of(self, sequence):
        return [i for i, s in enumerate(self.sequence_ids) if s == sequence]

    def char_to_token(self, char_pos, sequence_index=0):
        return next((i for i in self._of(sequence_index) if self.offsets[i][0] <= char_pos < self.offsets[i][1]), None)

    def char_to_word(self, char_pos, sequence_index=0):
        token = self.char_to_token(char_pos, sequence_index)
        return None if token is None else self.word_ids[token]

    def token_to_sequence(self, token_index):
        return self.sequence_ids[token_index] if token_index < len(self.ids) else None

    def token_to_chars(self, token_index):
        return self.offsets[token_index] if self.token_to_sequence(token_index) is not None else None

    def token_to_word(self, token_index):
        return self.word_ids[token_index] if token_index < len(self.ids) else None

    def word_to_tokens(self, word_index, sequence_index=0):
        found = [i for i in self._of(sequence_index) if self.word_ids[i] == word_index]
        return (found[0], found[-1] + 1) if found else None

    def word_to_chars(self, word_index, sequence_index=0):
        found = self.word_to_tokens(word_index, sequence_index)
        return found and (self.offsets[found[0]][0], self.offsets[found[1] - 1][1])
