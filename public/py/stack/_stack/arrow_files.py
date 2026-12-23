"""
pyarrow opens files in its compiled part. Big ones stay on the machine's disk until Python's own open() asks for them, so
the functions that take a path ask first.
"""
import functools
import os


def _bring(place):
    from _mirror._patches import _fetch_large
    from _mirror_js import remoteCount
    if not remoteCount() or not isinstance(place, (str, os.PathLike)):
        return
    if os.path.isdir(place):
        for folder, _, names in os.walk(place):
            for name in names:
                _fetch_large(os.path.join(folder, name))
    else:
        _fetch_large(place)


def _asking(function):
    @functools.wraps(function)
    def ask(source, *args, **kwargs):
        for place in source if isinstance(source, (list, tuple)) else [source]:
            _bring(place)
        return function(source, *args, **kwargs)
    return ask


#: module -> its functions that take a path first
OPENERS = {
    'pyarrow': ('memory_map', 'OSFile', 'input_stream'),
    'pyarrow.fs': ('_resolve_filesystem_and_path',),
    'pyarrow.csv': ('read_csv', 'open_csv'),
    'pyarrow.json': ('read_json', 'open_json'),
    'pyarrow.feather': ('read_table', 'read_feather'),
    'pyarrow.dataset': ('dataset',),
}


def adjust(module):
    for name in OPENERS[module.__name__]:
        if hasattr(module, name):
            setattr(module, name, _asking(getattr(module, name)))
