"""
tokenizers, written in Python: the published package is compiled Rust, which this browser cannot load. Reads and writes the
same tokenizer.json, gives the same ids, offsets and errors, and remembers words it has seen to stay fast.
"""
from enum import Enum
from typing import List, Tuple, Union

from . import decoders, models, normalizers, pre_tokenizers, processors, trainers
from ._encoding import Encoding
from ._strings import NormalizedString, PreTokenizedString
from ._text import Regex
from ._tokenizer import AddedToken, Tokenizer, assemble
from .models import Token

Offsets = Tuple[int, int]
TextInputSequence = str
PreTokenizedInputSequence = Union[List[str], Tuple[str]]
TextEncodeInput = Union[TextInputSequence, Tuple[TextInputSequence, TextInputSequence], List[TextInputSequence]]
PreTokenizedEncodeInput = Union[PreTokenizedInputSequence, Tuple[PreTokenizedInputSequence, PreTokenizedInputSequence],
                                List[PreTokenizedInputSequence]]
InputSequence = Union[TextInputSequence, PreTokenizedInputSequence]
EncodeInput = Union[TextEncodeInput, PreTokenizedEncodeInput]


class OffsetReferential(Enum):
    ORIGINAL = 'original'
    NORMALIZED = 'normalized'


class OffsetType(Enum):
    BYTE = 'byte'
    CHAR = 'char'


class SplitDelimiterBehavior(Enum):
    REMOVED = 'removed'
    ISOLATED = 'isolated'
    MERGED_WITH_PREVIOUS = 'merged_with_previous'
    MERGED_WITH_NEXT = 'merged_with_next'
    CONTIGUOUS = 'contiguous'


for _class in (AddedToken, Encoding, Tokenizer, NormalizedString, PreTokenizedString, Regex, Token):
    _class.__module__ = 'tokenizers'
del _class

from .implementations import (BertWordPieceTokenizer, ByteLevelBPETokenizer, CharBPETokenizer,  # noqa: E402
                              SentencePieceBPETokenizer, SentencePieceUnigramTokenizer)

__version__ = '0.23.3'
