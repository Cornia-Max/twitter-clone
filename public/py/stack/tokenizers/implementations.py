from . import decoders, models, normalizers, pre_tokenizers, processors, trainers
from ._tokenizer import Tokenizer

__all__ = ['BaseTokenizer', 'BertWordPieceTokenizer', 'ByteLevelBPETokenizer', 'CharBPETokenizer', 'SentencePieceBPETokenizer',
           'SentencePieceUnigramTokenizer']


class BaseTokenizer:
    """A tokenizer together with the settings it was made with."""

    def __init__(self, tokenizer, parameters=None):
        self._tokenizer, self._parameters = tokenizer, parameters or {}

    def __repr__(self):
        rows = ', '.join(f'{k}={v}' for k, v in self._parameters.items())
        return f'Tokenizer(vocabulary_size={self._tokenizer.get_vocab_size()}, {rows})'

    def __getattr__(self, name):
        if name == '_tokenizer':
            raise AttributeError(name)
        return getattr(self._tokenizer, name)

    def save_model(self, directory, prefix=None):
        return self._tokenizer.model.save(directory, prefix)

    def _train(self, source, options, trainer, length=None):
        if isinstance(source, (str, list)) and length is None and options is None:
            self._tokenizer.train([source] if isinstance(source, str) else source, trainer)
        else:
            self._tokenizer.train_from_iterator(source, trainer, length)

    def _bpe(self, vocab_size, min_frequency, special_tokens, show_progress, **rest):
        return trainers.BpeTrainer(vocab_size=vocab_size, min_frequency=min_frequency, special_tokens=special_tokens,
                                   show_progress=show_progress, **rest)


def _special(tokenizer, *tokens):
    for token in tokens:
        if tokenizer.token_to_id(str(token)) is not None:
            tokenizer.add_special_tokens([str(token)])


class ByteLevelBPETokenizer(BaseTokenizer):
    def __init__(self, vocab=None, merges=None, add_prefix_space=False, lowercase=False, dropout=None, unicode_normalizer=None,
                 continuing_subword_prefix=None, end_of_word_suffix=None, trim_offsets=False):
        model = models.BPE(vocab, merges, dropout=dropout, continuing_subword_prefix=continuing_subword_prefix or '',
                           end_of_word_suffix=end_of_word_suffix or '') if vocab is not None else models.BPE()
        tokenizer = Tokenizer(model)
        parts = [normalizers.unicode_normalizer_from_str(unicode_normalizer)] if unicode_normalizer else []
        parts += [normalizers.Lowercase()] if lowercase else []
        if parts:
            tokenizer.normalizer = normalizers.Sequence(parts) if len(parts) > 1 else parts[0]
        tokenizer.pre_tokenizer = pre_tokenizers.ByteLevel(add_prefix_space=add_prefix_space)
        tokenizer.decoder = decoders.ByteLevel()
        tokenizer.post_processor = processors.ByteLevel(trim_offsets=trim_offsets)
        super().__init__(tokenizer, {
            'model': 'ByteLevelBPE', 'add_prefix_space': add_prefix_space, 'lowercase': lowercase, 'dropout': dropout,
            'unicode_normalizer': unicode_normalizer, 'continuing_subword_prefix': continuing_subword_prefix,
            'end_of_word_suffix': end_of_word_suffix, 'trim_offsets': trim_offsets})

    @staticmethod
    def from_file(vocab_filename, merges_filename, **options):
        return ByteLevelBPETokenizer(*models.BPE.read_file(vocab_filename, merges_filename), **options)

    def train(self, files, vocab_size=30000, min_frequency=2, show_progress=True, special_tokens=[]):
        self._train(files, None, self._bpe(vocab_size, min_frequency, special_tokens, show_progress,
                                           initial_alphabet=pre_tokenizers.ByteLevel.alphabet()))

    def train_from_iterator(self, iterator, vocab_size=30000, min_frequency=2, show_progress=True, special_tokens=[],
                            length=None):
        self._train(iterator, True, self._bpe(vocab_size, min_frequency, special_tokens, show_progress,
                                              initial_alphabet=pre_tokenizers.ByteLevel.alphabet()))


class CharBPETokenizer(BaseTokenizer):
    def __init__(self, vocab=None, merges=None, unk_token='<unk>', suffix='</w>', dropout=None, lowercase=False,
                 unicode_normalizer=None, bert_normalizer=True, split_on_whitespace_only=False):
        model = models.BPE(vocab, merges, dropout=dropout, unk_token=str(unk_token), end_of_word_suffix=suffix) \
            if vocab is not None else models.BPE(unk_token=str(unk_token), dropout=dropout, end_of_word_suffix=suffix)
        tokenizer = Tokenizer(model)
        _special(tokenizer, unk_token)
        parts = [normalizers.unicode_normalizer_from_str(unicode_normalizer)] if unicode_normalizer else []
        parts += [normalizers.BertNormalizer(lowercase=False)] if bert_normalizer else []
        parts += [normalizers.Lowercase()] if lowercase else []
        if parts:
            tokenizer.normalizer = normalizers.Sequence(parts) if len(parts) > 1 else parts[0]
        tokenizer.pre_tokenizer = pre_tokenizers.WhitespaceSplit() if split_on_whitespace_only else \
            pre_tokenizers.BertPreTokenizer()
        tokenizer.decoder = decoders.BPEDecoder(suffix=suffix)
        super().__init__(tokenizer, {
            'model': 'BPE', 'unk_token': unk_token, 'suffix': suffix, 'dropout': dropout, 'lowercase': lowercase,
            'unicode_normalizer': unicode_normalizer, 'bert_normalizer': bert_normalizer,
            'split_on_whitespace_only': split_on_whitespace_only})

    @staticmethod
    def from_file(vocab_filename, merges_filename, **options):
        return CharBPETokenizer(*models.BPE.read_file(vocab_filename, merges_filename), **options)

    def train(self, files, vocab_size=30000, min_frequency=2, special_tokens=['<unk>'], limit_alphabet=1000,
              initial_alphabet=[], suffix='</w>', show_progress=True):
        self._train(files, None, self._bpe(vocab_size, min_frequency, special_tokens, show_progress,
                                           limit_alphabet=limit_alphabet, initial_alphabet=initial_alphabet,
                                           end_of_word_suffix=suffix))

    def train_from_iterator(self, iterator, vocab_size=30000, min_frequency=2, special_tokens=['<unk>'], limit_alphabet=1000,
                            initial_alphabet=[], suffix='</w>', show_progress=True, length=None):
        self._train(iterator, True, self._bpe(vocab_size, min_frequency, special_tokens, show_progress,
                                              limit_alphabet=limit_alphabet, initial_alphabet=initial_alphabet,
                                              end_of_word_suffix=suffix))


class SentencePieceBPETokenizer(BaseTokenizer):
    def __init__(self, vocab=None, merges=None, unk_token='<unk>', replacement='▁', add_prefix_space=True, dropout=None,
                 fuse_unk=False):
        model = models.BPE(vocab, merges, dropout=dropout, unk_token=unk_token, fuse_unk=fuse_unk) if vocab is not None else \
            models.BPE(dropout=dropout, unk_token=unk_token, fuse_unk=fuse_unk)
        tokenizer = Tokenizer(model)
        _special(tokenizer, unk_token)
        tokenizer.normalizer = normalizers.NFKC()
        scheme = 'always' if add_prefix_space else 'never'
        tokenizer.pre_tokenizer = pre_tokenizers.Metaspace(replacement=replacement, prepend_scheme=scheme)
        tokenizer.decoder = decoders.Metaspace(replacement=replacement, prepend_scheme=scheme)
        super().__init__(tokenizer, {'model': 'SentencePieceBPE', 'unk_token': unk_token, 'replacement': replacement,
                                     'add_prefix_space': add_prefix_space, 'dropout': dropout})

    @staticmethod
    def from_file(vocab_filename, merges_filename, **options):
        return SentencePieceBPETokenizer(*models.BPE.read_file(vocab_filename, merges_filename), **options)

    def train(self, files, vocab_size=30000, min_frequency=2, special_tokens=['<unk>'], limit_alphabet=1000,
              initial_alphabet=[], show_progress=True):
        self._train(files, None, self._bpe(vocab_size, min_frequency, special_tokens, show_progress,
                                           limit_alphabet=limit_alphabet, initial_alphabet=initial_alphabet))

    def train_from_iterator(self, iterator, vocab_size=30000, min_frequency=2, special_tokens=['<unk>'], limit_alphabet=1000,
                            initial_alphabet=[], show_progress=True, length=None):
        self._train(iterator, True, self._bpe(vocab_size, min_frequency, special_tokens, show_progress,
                                              limit_alphabet=limit_alphabet, initial_alphabet=initial_alphabet))


class SentencePieceUnigramTokenizer(BaseTokenizer):
    def __init__(self, vocab=None, replacement='▁', add_prefix_space=True):
        from ._text import Regex
        tokenizer = Tokenizer(models.Unigram(vocab) if vocab is not None else models.Unigram())
        tokenizer.normalizer = normalizers.Sequence([
            normalizers.Nmt(), normalizers.NFKC(), normalizers.Replace(Regex(' {2,}'), ' ')])
        scheme = 'always' if add_prefix_space else 'never'
        tokenizer.pre_tokenizer = pre_tokenizers.Metaspace(replacement=replacement, prepend_scheme=scheme)
        tokenizer.decoder = decoders.Metaspace(replacement=replacement, prepend_scheme=scheme)
        super().__init__(tokenizer, {'model': 'SentencePieceUnigram', 'replacement': replacement,
                                     'add_prefix_space': add_prefix_space})

    def train(self, files, vocab_size=8000, show_progress=True, special_tokens=None, initial_alphabet=None, unk_token=None):
        self._train(files, None, self._unigram(vocab_size, show_progress, special_tokens, initial_alphabet, unk_token))

    def train_from_iterator(self, iterator, vocab_size=8000, show_progress=True, special_tokens=None, initial_alphabet=None,
                            unk_token=None, length=None):
        self._train(iterator, True, self._unigram(vocab_size, show_progress, special_tokens, initial_alphabet, unk_token))

    @staticmethod
    def _unigram(vocab_size, show_progress, special_tokens, initial_alphabet, unk_token):
        return trainers.UnigramTrainer(vocab_size=vocab_size, special_tokens=special_tokens or [], show_progress=show_progress,
                                       initial_alphabet=initial_alphabet or [], unk_token=unk_token)


class BertWordPieceTokenizer(BaseTokenizer):
    def __init__(self, vocab=None, unk_token='[UNK]', sep_token='[SEP]', cls_token='[CLS]', pad_token='[PAD]',
                 mask_token='[MASK]', clean_text=True, handle_chinese_chars=True, strip_accents=None, lowercase=True,
                 wordpieces_prefix='##'):
        tokenizer = Tokenizer(models.WordPiece(vocab, unk_token=str(unk_token)))
        _special(tokenizer, unk_token, sep_token, cls_token, pad_token, mask_token)
        tokenizer.normalizer = normalizers.BertNormalizer(clean_text=clean_text, handle_chinese_chars=handle_chinese_chars,
                                                          strip_accents=strip_accents, lowercase=lowercase)
        tokenizer.pre_tokenizer = pre_tokenizers.BertPreTokenizer()
        if vocab is not None:
            sep, cls = tokenizer.token_to_id(str(sep_token)), tokenizer.token_to_id(str(cls_token))
            if sep is None:
                raise TypeError('sep_token not found in the vocabulary')
            if cls is None:
                raise TypeError('cls_token not found in the vocabulary')
            tokenizer.post_processor = processors.BertProcessing((str(sep_token), sep), (str(cls_token), cls))
        tokenizer.decoder = decoders.WordPiece(prefix=wordpieces_prefix)
        super().__init__(tokenizer, {
            'model': 'BertWordPiece', 'unk_token': unk_token, 'sep_token': sep_token, 'cls_token': cls_token,
            'pad_token': pad_token, 'mask_token': mask_token, 'clean_text': clean_text,
            'handle_chinese_chars': handle_chinese_chars, 'strip_accents': strip_accents, 'lowercase': lowercase,
            'wordpieces_prefix': wordpieces_prefix})

    @staticmethod
    def from_file(vocab, **options):
        return BertWordPieceTokenizer(models.WordPiece.read_file(vocab), **options)

    def train(self, files, vocab_size=30000, min_frequency=2, limit_alphabet=1000, initial_alphabet=[],
              special_tokens=['[PAD]', '[UNK]', '[CLS]', '[SEP]', '[MASK]'], show_progress=True, wordpieces_prefix='##'):
        self._train(files, None, trainers.WordPieceTrainer(
            vocab_size=vocab_size, min_frequency=min_frequency, limit_alphabet=limit_alphabet,
            initial_alphabet=initial_alphabet, special_tokens=special_tokens, show_progress=show_progress,
            continuing_subword_prefix=wordpieces_prefix))

    def train_from_iterator(self, iterator, vocab_size=30000, min_frequency=2, limit_alphabet=1000, initial_alphabet=[],
                            special_tokens=['[PAD]', '[UNK]', '[CLS]', '[SEP]', '[MASK]'], show_progress=True,
                            wordpieces_prefix='##', length=None):
        self._train(iterator, True, trainers.WordPieceTrainer(
            vocab_size=vocab_size, min_frequency=min_frequency, limit_alphabet=limit_alphabet,
            initial_alphabet=initial_alphabet, special_tokens=special_tokens, show_progress=show_progress,
            continuing_subword_prefix=wordpieces_prefix))
