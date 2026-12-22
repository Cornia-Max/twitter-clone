"""
datasets on this Python: versions from before Python 3.14 pickle dictionaries with a function that has changed since, and all
of them walk through the vocabulary of a tokenizer entry by entry, which takes minutes here.
"""
import inspect
import io
import pickle
import sys
from itertools import chain

PLAIN = {str, int, float, bool, bytes, type(None)}


def adjust(module):
    if module.__name__ == 'dill._dill':
        _standard_library(module)
        return
    _in_one_go(module.Pickler)
    if len(inspect.signature(module.Pickler._batch_setitems).parameters) > 2:
        return
    base = module.dill.Pickler

    def _batch_setitems(self, items, obj=None):
        if not getattr(self, '_legacy_no_dict_keys_sorting', False):
            try:
                items = sorted(items)
            except Exception:
                hash_of = sys.modules['datasets.fingerprint'].Hasher.hash
                items = sorted(items, key=lambda item: hash_of(item[0]))
        base._batch_setitems(self, items, obj)
    module.Pickler._batch_setitems = _batch_setitems


def _plain(obj):
    kinds = set(map(type, chain(obj, obj.values()) if type(obj) is dict else obj))
    if tuple in kinds and type(obj) is list:
        kinds = kinds - {tuple} | set(map(type, chain.from_iterable(x for x in obj if type(x) is tuple)))
    return kinds <= PLAIN


def _in_one_go(Pickler):
    """Long lists and dictionaries of plain values are pickled by the compiled pickler. Equal ones still give equal bytes."""
    save = Pickler.save

    def save_quickly(self, obj, *args, **kwargs):
        if type(obj) in (dict, list) and len(obj) > 5000 and _plain(obj):
            try:
                obj = dict(sorted(obj.items())) if type(obj) is dict else obj
            except TypeError:
                return save(self, obj, *args, **kwargs)
            out = io.BytesIO()
            compiled = pickle.Pickler(out, 4)
            compiled.fast = True  # Without it two equal strings and one that is used twice would look different.
            compiled.dump(obj)
            return self.save_reduce(pickle.loads, (out.getvalue(),))
        return save(self, obj, *args, **kwargs)
    Pickler.save = save_quickly


def _standard_library(module):
    # It is one archive here, which dill does not take for the library: it would store such modules with all they contain.
    known = module._is_builtin_module

    def _is_builtin_module(found):
        return found.__name__.partition('.')[0] in sys.stdlib_module_names or known(found)
    module._is_builtin_module = _is_builtin_module
