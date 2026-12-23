"""
What lets the Hugging Face libraries run here. transformers, datasets, peft, trl, accelerate and the others are the real
wheels from PyPI; this package connects them to the simulated machine: to the Hub, to tensors that exist only as a
description, to files that stand for more bytes than they hold.

`install()` is called once per interpreter. Each library is adjusted right after it was imported, see ADJUST.
"""
import importlib
import importlib.abc
import importlib.machinery
import importlib.util
import sys
import warnings

#: module -> module of this package whose `adjust(module)` runs after it was executed
ADJUST = {
    'anyio._backends._asyncio': 'anyio_threads',
    'anyio.from_thread': 'anyio_threads',
    'torch': 'torch_extra',
    'pyarrow': 'arrow_files',
    'pyarrow.fs': 'arrow_files',
    'pyarrow.csv': 'arrow_files',
    'pyarrow.json': 'arrow_files',
    'pyarrow.feather': 'arrow_files',
    'pyarrow.dataset': 'arrow_files',
    'safetensors': 'weights',
    'safetensors.torch': 'weights',
    'dill._dill': 'hf_datasets',
    'tqdm.utils': 'terminal',
    'filelock._api': 'hub',
    'huggingface_hub.constants': 'hub',
    'huggingface_hub.file_download': 'hub',
    'huggingface_hub.hf_api': 'hub',
    'huggingface_hub.hf_file_system': 'hub',
    'bitsandbytes': 'bnb',
    'multiprocess.context': 'processes',
    'multiprocessing.context': 'processes',
    'datasets.utils.py_utils': 'processes',
    'datasets.utils._dill': 'hf_datasets',
    'tensorboard': 'summary_writer',
    'torchvision': 'vision',
    'transformers.cli.chat': 'chat',
    'transformers.integrations.hub_kernels': 'hf_transformers',
    'transformers.trainer': 'hf_transformers',
    'transformers.trainer_callback': 'hf_transformers',
}
#: module -> module of this package whose `prepare()` runs before it is executed
PREPARE = {'bitsandbytes': 'bnb', 'torchvision': 'vision'}


def _adjust(module):
    """Once per module, however often the libraries ask for each other."""
    if '__adjusted__' not in module.__dict__:
        module.__adjusted__ = True
        importlib.import_module('_stack.' + ADJUST[module.__name__]).adjust(module)


class _Loader(importlib.abc.Loader):
    def __init__(self, loader, name):
        self._loader, self._name = loader, name

    def create_module(self, spec):
        return self._loader.create_module(spec)

    def exec_module(self, module):
        if self._name in PREPARE:
            importlib.import_module('_stack.' + PREPARE[self._name]).prepare()
        self._loader.exec_module(module)
        module.__loader__ = module.__spec__.loader = self._loader
        _adjust(module)

    def __getattr__(self, name):
        return getattr(self._loader, name)


class Adjuster(importlib.abc.MetaPathFinder):
    _busy = set()

    def find_spec(self, name, path=None, target=None):
        if name not in ADJUST or name in self._busy:
            return None
        self._busy.add(name)
        try:
            spec = importlib.util.find_spec(name) if path is None else self._inside(name, path)
        finally:
            self._busy.discard(name)
        if spec is None or spec.loader is None:
            return None
        spec.loader = _Loader(spec.loader, name)
        return spec

    @staticmethod
    def _inside(name, path):
        for finder in sys.meta_path:
            if isinstance(finder, Adjuster):
                continue
            spec = finder.find_spec(name, path)
            if spec is not None:
                return spec
        return None


def install():
    from _stack import hub, processes
    hub.install()
    processes.install()
    # Elsewhere pip compiles what it installs, so nobody sees what the compiler thinks of it.
    warnings.filterwarnings('ignore', category=SyntaxWarning, module='.*(dist|site)-packages')
    if not any(isinstance(f, Adjuster) for f in sys.meta_path):
        # Behind the gate that hides what pip has not installed.
        sys.meta_path.insert(1, Adjuster())
    for name in ADJUST:
        module = sys.modules.get(name)
        if module is not None and not getattr(module.__spec__, '_initializing', False):
            _adjust(module)
