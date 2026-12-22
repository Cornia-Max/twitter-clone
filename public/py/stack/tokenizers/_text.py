"""
Text on its way through a tokenizer. A piece is `(text, base, spans)`: where `spans` is None, character i came from
character base + i of the input; otherwise from the range spans[i].
"""
import re
import unicodedata

import regex


def span(piece, first, last):
    """The range of the input that the characters first..last of a piece came from."""
    text, base, spans = piece
    if spans is None:
        return base + first, base + last
    if first >= last:
        at = spans[first][0] if first < len(spans) else spans[-1][1] if spans else base
        return at, at
    return spans[first][0], spans[last - 1][1]


def cut(piece, first, last):
    text, base, spans = piece
    return text[first:last], base + first if spans is None else base, None if spans is None else spans[first:last]


def spans_of(piece):
    text, base, spans = piece
    return [(base + i, base + i + 1) for i in range(len(text))] if spans is None else spans


def rebuilt(piece, parts):
    """A piece from (new text, first, last) parts of an old one."""
    old = piece[2]
    text, spans = [], []
    for new, first, last in parts:
        if not new:
            continue
        text.append(new)
        if len(new) == last - first:
            spans += old[first:last] if old is not None else [(piece[1] + i, piece[1] + i + 1) for i in range(first, last)]
        else:
            spans += [span(piece, first, last)] * len(new)
    return ''.join(text), piece[1], spans


def per_character(piece, change):
    """Applies `change` to every character; identical text keeps its piece."""
    parts, same = [], True
    for i, c in enumerate(piece[0]):
        new = change(c)
        same = same and new == c
        parts.append((new, i, i + 1))
    return piece if same else rebuilt(piece, parts)


def unicode_form(piece, form):
    text = piece[0]
    if text.isascii() or unicodedata.is_normalized(form, text):
        return piece
    whole = unicodedata.normalize(form, text)
    parts, i = [], 0
    while i < len(text):
        end = i + 1
        while end < len(text) and (unicodedata.combining(text[end]) or '\u1160' <= text[end] <= '\u11ff'):
            end += 1
        at = i
        for c in unicodedata.normalize(form, text[i:end]):
            at = max(at, text.find(c, i, end))
            parts.append((c, at, at + 1))
        i = end
    if ''.join(p[0] for p in parts) != whole:
        parts = [(whole, 0, len(text))]
    return rebuilt(piece, parts)


class Regex:
    def __init__(self, pattern):
        self.pattern = pattern
        self.compiled = compile_regex(pattern)

    def __repr__(self):
        return f'Regex("{self.pattern}")'


_compiled = {}


def compile_regex(pattern):
    found = _compiled.get(pattern)
    if found is None:
        try:
            found = regex.compile(pattern)
        except regex.error as error:
            raise Exception(f'Oniguruma error: {error}') from None
        _compiled[pattern] = found
    return found


def pattern_of(value):
    """(compiled pattern, its JSON) from a string, a Regex or saved JSON."""
    if isinstance(value, dict):
        kind, text = next(iter(value.items()))
        return (compile_regex(text) if kind == 'Regex' else re.compile(re.escape(text))), value
    if isinstance(value, Regex):
        return value.compiled, {'Regex': value.pattern}
    return re.compile(re.escape(value)), {'String': value}


BEHAVIORS = {'removed': 'Removed', 'isolated': 'Isolated', 'merged_with_previous': 'MergedWithPrevious',
             'merged_with_next': 'MergedWithNext', 'contiguous': 'Contiguous'}


def split(piece, matches, behavior):
    """Pieces between and of the matched ranges, put together the way `behavior` says."""
    text = piece[0]
    runs, at = [], 0
    for first, last in matches:
        if first > at:
            runs.append((at, first, False))
        if last > first:
            runs.append((first, last, True))
        at = max(at, last)
    if at < len(text):
        runs.append((at, len(text), False))
    if len(runs) == 1 and behavior != 'Removed':
        return [piece]
    out = []
    if behavior == 'Removed':
        out = [(a, b) for a, b, hit in runs if not hit]
    elif behavior == 'Isolated':
        out = [(a, b) for a, b, _ in runs]
    elif behavior == 'Contiguous':
        previous = None
        for a, b, hit in runs:
            if out and hit == previous:
                out[-1] = out[-1][0], b
            else:
                out.append((a, b))
            previous = hit
    elif behavior == 'MergedWithPrevious':
        previous = False
        for a, b, hit in runs:
            if hit and not previous and out:
                out[-1] = out[-1][0], b
            else:
                out.append((a, b))
            previous = hit
    else:
        previous = False
        for a, b, hit in reversed(runs):
            if hit and not previous and out:
                out[-1] = a, out[-1][1]
            else:
                out.append((a, b))
            previous = hit
        out.reverse()
    return [cut(piece, a, b) for a, b in out if b > a]


def is_punctuation(c):
    return c in '!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~' or unicodedata.category(c)[0] == 'P'


def is_chinese(c):
    n = ord(c)
    return (0x4E00 <= n <= 0x9FFF or 0x3400 <= n <= 0x4DBF or 0x20000 <= n <= 0x2A6DF or 0x2A700 <= n <= 0x2B73F or
            0x2B740 <= n <= 0x2B81F or 0x2B920 <= n <= 0x2CEAF or 0xF900 <= n <= 0xFAFF or 0x2F800 <= n <= 0x2FA1F)


def _byte_table():
    """GPT-2's printable stand-ins for the 256 bytes."""
    kept = [*range(33, 127), *range(161, 173), *range(174, 256)]
    table, extra = {}, 0
    for b in range(256):
        if b in kept:
            table[b] = chr(b)
        else:
            table[b] = chr(256 + extra)
            extra += 1
    return table


BYTE_CHAR = _byte_table()
CHAR_BYTE = {c: b for b, c in BYTE_CHAR.items()}
_LATIN = bytes(range(256)).decode('latin-1')
_TO_CHARS = str.maketrans({c: BYTE_CHAR[ord(c)] for c in _LATIN})


def byte_chars(text):
    """Every byte of the UTF-8 text as one printable character."""
    return text.encode('utf-8', 'surrogatepass').decode('latin-1').translate(_TO_CHARS)
