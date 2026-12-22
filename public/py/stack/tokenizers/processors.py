from ._part import Chain, Part, builder

__all__ = ['PostProcessor', 'BertProcessing', 'ByteLevel', 'RobertaProcessing', 'Sequence', 'TemplateProcessing']


class PostProcessor(Part):
    def num_special_tokens_to_add(self, is_pair):
        return 0

    def adjust(self, encoding):
        """Offsets that leave out the space in front of a word."""
        return encoding

    def layout(self, pair):
        """[(which encoding or None, type id, special ids, special tokens)]"""
        return [(0, 0, None, None)] + ([(1, 1, None, None)] if pair else [])

    def process(self, encoding, pair=None, add_special_tokens=True):
        from . import assemble
        return assemble(self, encoding, pair, add_special_tokens)


def _trim(encoding, prefix):
    if encoding.trimmed or encoding._offsets is None:
        return encoding
    encoding.trimmed = True
    offsets = []
    for i, (token, (first, last)) in enumerate(zip(encoding._tokens, encoding._offsets)):
        left = len(token) - len(token.lstrip('\u0120 '))
        right = len(token) - len(token.rstrip('\u0120 '))
        if left == 1 and prefix and (i == 0 or first == 0):
            left = 0
        first = min(first + left, last)
        offsets.append((first, max(last - right, first) if last >= right else last))
    encoding._offsets = offsets
    return encoding


class ByteLevel(PostProcessor):
    FIELDS = (('add_prefix_space', True), ('trim_offsets', True), ('use_regex', True))

    def adjust(self, encoding):
        return _trim(encoding, self.add_prefix_space) if self.trim_offsets else encoding


class BertProcessing(PostProcessor):
    FIELDS = (('sep',), ('cls',))
    RENAMED = {'cls_token': 'cls'}

    def setup(self):
        self.sep, self.cls = tuple(self.sep), tuple(self.cls)

    def num_special_tokens_to_add(self, is_pair):
        return 3 if is_pair else 2

    def layout(self, pair):
        cls, sep = ([self.cls[1]], [self.cls[0]]), ([self.sep[1]], [self.sep[0]])
        return [(None, 0, *cls), (0, 0, None, None), (None, 0, *sep)] + (
            [(1, 1, None, None), (None, 1, *sep)] if pair else [])


class RobertaProcessing(BertProcessing):
    FIELDS = (('sep',), ('cls',), ('trim_offsets', True), ('add_prefix_space', True))

    def num_special_tokens_to_add(self, is_pair):
        return 4 if is_pair else 2

    def adjust(self, encoding):
        return _trim(encoding, self.add_prefix_space) if self.trim_offsets else encoding

    def layout(self, pair):
        cls, sep = ([self.cls[1]], [self.cls[0]]), ([self.sep[1]], [self.sep[0]])
        return [(None, 0, *cls), (0, 0, None, None), (None, 0, *sep)] + (
            [(None, 0, *sep), (1, 0, None, None), (None, 0, *sep)] if pair else [])


def _template(value):
    """'[CLS]:0 $A:0 [SEP]:0' or its pieces, as saved."""
    out = []
    for piece in value.split() if isinstance(value, str) else value:
        if isinstance(piece, dict):
            out.append(piece)
            continue
        name, _, kind = piece.partition(':') if ':' in piece and piece.rpartition(':')[2].isdigit() else (piece, '', '')
        if ':' in piece and kind.isdigit():
            name = piece.rpartition(':')[0]
            kind = piece.rpartition(':')[2]
        number = int(kind) if kind else 0
        if name.startswith('$'):
            which = name[1:]
            if which.isdigit():
                which, number = 'A', int(which)
            if which.upper() not in ('', 'A', 'B'):
                raise ValueError('Cannot build Piece')
            out.append({'Sequence': {'id': which.upper() or 'A', 'type_id': number}})
        else:
            out.append({'SpecialToken': {'id': name, 'type_id': number}})
    return out


class TemplateProcessing(PostProcessor):
    FIELDS = (('single', '$0'), ('pair', '$A:0 $B:1'), ('special_tokens', ()))

    def setup(self):
        self.single, self.pair = _template(self.single), _template(self.pair)
        known = self.special_tokens
        if not isinstance(known, dict):
            entries = {}
            for item in known:
                if isinstance(item, dict):
                    entries[item['id']] = item
                else:
                    a, b = item
                    token, number = (a, b) if isinstance(a, str) else (b, a)
                    entries[token] = {'id': token, 'ids': [number], 'tokens': [token]}
            known = entries
        self.special_tokens = dict(sorted(known.items()))
        for piece in [*self.single, *self.pair]:
            token = piece.get('SpecialToken')
            if token and token['id'] not in self.special_tokens:
                raise ValueError('Missing SpecialToken(s) with id(s) `{' + token['id'] + '}`')

    def num_special_tokens_to_add(self, is_pair):
        return sum(len(self.special_tokens[p['SpecialToken']['id']]['ids']) for p in (self.pair if is_pair else self.single)
                   if 'SpecialToken' in p)

    def layout(self, pair):
        out = []
        for piece in self.pair if pair else self.single:
            kind, about = next(iter(piece.items()))
            if kind == 'Sequence':
                out.append(('AB'.index(about['id']), about['type_id'], None, None))
            else:
                special = self.special_tokens[about['id']]
                out.append((None, about['type_id'], special['ids'], special['tokens']))
        return out


class Sequence(Chain, PostProcessor):
    KEY = 'processors'

    def num_special_tokens_to_add(self, is_pair):
        return sum(p.num_special_tokens_to_add(is_pair) for p in self.parts)

    def adjust(self, encoding):
        for part in self.parts:
            encoding = part.adjust(encoding)
        return encoding

    def layout(self, pair):
        for part in self.parts:
            if part.num_special_tokens_to_add(bool(pair)) or isinstance(part, TemplateProcessing):
                return part.layout(pair)
        return super().layout(pair)


build = builder([BertProcessing, ByteLevel, RobertaProcessing, Sequence, TemplateProcessing])
Sequence.build = staticmethod(build)
