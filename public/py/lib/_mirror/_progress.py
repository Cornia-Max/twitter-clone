"""tqdm.notebook draws its bar with HTML that is updated in place; the real one needs ipywidgets and its JavaScript."""
import html
import importlib
import importlib.machinery
import io
import sys


def _make(tqdm):
    from IPython.display import HTML, display

    class Bar(HTML):
        line = ''

        def __repr__(self):
            return self.line

    class NotebookBar(tqdm):
        def __init__(self, *args, **kwargs):
            self._handle = None
            self._state = 'active'
            super().__init__(*args, **{**kwargs, 'gui': False, 'file': io.StringIO()})

        @staticmethod
        def status_printer(file):
            return lambda text: None

        def display(self, msg=None, pos=None, close=False, bar_style=None, check_delay=True):
            fields = self.format_dict
            total, n = fields.get('total'), fields['n']
            if bar_style:
                self._state = bar_style
            colour = {'success': '#43a047', 'danger': '#e53935'}.get(self._state, fields.get('colour') or '#1e88e5')
            text = self.format_meter(**{**fields, 'bar_format': '{l_bar}<bar/>{r_bar}', 'ncols': None})
            left, _, right = text.partition('<bar/>')
            share = 100 if not total else min(100, 100 * n / total)
            markup = Bar(
                '<div style="display:flex;align-items:center;gap:8px;font-family:monospace;font-size:13px;line-height:20px">'
                f'<span>{html.escape(left.rstrip("|"))}</span>'
                '<span role="progressbar" style="flex:0 1 300px;min-width:60px;height:16px;background:rgba(128,128,128,.25)">'
                f'<span style="display:block;height:100%;width:{share:.2f}%;background:{colour}"></span></span>'
                f'<span>{html.escape(right.lstrip("|"))}</span></div>')
            markup.line = self.format_meter(**fields)
            if self._handle is None:
                if close and not self.leave:
                    return
                self._handle = display(markup, display_id=True)
            elif close and not self.leave:
                self._handle.update(HTML(''))
            else:
                self._handle.update(markup)

        def __iter__(self):
            try:
                yield from super().__iter__()
            except BaseException as error:
                if not isinstance(error, GeneratorExit):
                    self.display(bar_style='danger')
                raise

        def close(self):
            if self.disable:
                return
            done = self.total is None or self.n >= self.total
            self._state = 'success' if done else 'danger'
            super().close()
            self.display(close=True)

        def reset(self, total=None):
            self._state = 'active'
            super().reset(total)
    NotebookBar.__name__ = NotebookBar.__qualname__ = 'tqdm_notebook'
    return NotebookBar


def _replace(module):
    std = importlib.import_module('tqdm.std')
    module.IProgress = module.IProgress or object  # tqdm.auto takes this as "widgets are installed"
    module.tqdm_notebook = module.tqdm = _make(std.tqdm)
    module.trange = module.tnrange = lambda *args, **kwargs: module.tqdm(range(*args), **kwargs)


class _AfterImport:
    """Swaps the class in as soon as somebody imports tqdm.notebook."""

    def find_spec(self, name, path=None, target=None):
        if name != 'tqdm.notebook':
            return None
        spec = importlib.machinery.PathFinder.find_spec(name, path)
        run = spec.loader.exec_module

        def exec_module(module):
            run(module)
            _replace(module)
        spec.loader.exec_module = exec_module
        return spec


def install():
    if 'tqdm.notebook' in sys.modules:
        _replace(sys.modules['tqdm.notebook'])
    else:
        sys.meta_path.insert(0, _AfterImport())
