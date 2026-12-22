"""
The part of Gradio that Spaces of language models use. The real package brings a web server and a page of its own; here
the page of the Space draws the components (src/modules/huggingface/ui/repo/gradio.tsx), and this module does what Gradio
does between the page and the functions of the app. Whatever a function returns comes from the code of the app.
"""
import importlib.metadata
import inspect
import traceback

import _mirror

try:
    __version__ = importlib.metadata.version('gradio')
except importlib.metadata.PackageNotFoundError:
    __version__ = '6.2.0'


class Error(Exception):
    """raise gr.Error('...') shows the message on the page."""

    def __init__(self, message='Error raised.', duration=10, visible=True, title='Error', print_exception=True):
        super().__init__(message)
        self.message, self.title = message, title


def Info(message, duration=10, visible=True, title='Info'):  # noqa: N802
    _mirror.call('gradio.toast', {'title': title, 'message': str(message)})


def Warning(message, duration=10, visible=True, title='Warning'):  # noqa: N802
    _mirror.call('gradio.toast', {'title': title, 'message': str(message)})


# -- components --------------------------------------------------------------------------------------------------------------

_blocks = []


class Component:
    kind = ''
    DEFAULTS = {}

    def __init__(self, value=None, *args, **options):
        names = [name for name in self.DEFAULTS]
        given = dict(zip(names, args), **options)
        self.value = value
        self.options = {**self.DEFAULTS, **{k: v for k, v in given.items() if k in self.DEFAULTS}}
        self.label, self.visible = given.get('label', self.options.get('label')), given.get('visible', True)
        self.id = None
        if _blocks and options.get('render', True):
            _blocks[-1].place(self)

    def render(self):
        _blocks[-1].place(self)
        return self

    def spec(self):
        start = self.value() if callable(self.value) else self.value
        return {'id': self.id, 'kind': self.kind, 'label': self.label, 'visible': self.visible,
                'value': self.shown(start), **{k: _plain(v) for k, v in self.options.items() if k != 'label'}}

    def shown(self, value):
        """What the page gets for a value of Python."""
        return _plain(value)

    def given(self, value):
        """What the function gets for a value of the page."""
        return value

    def _on(self, trigger, fn=None, inputs=None, outputs=None, **options):
        return _root().listen(self, trigger, fn, inputs, outputs, options)


def _event(name):
    def bind(self, fn=None, inputs=None, outputs=None, **options):
        return self._on(name, fn, inputs, outputs, **options)
    bind.__name__ = name
    return bind


for _name in ('click', 'submit', 'change', 'input', 'select', 'clear', 'release'):
    setattr(Component, _name, _event(_name))


class Textbox(Component):
    kind = 'textbox'
    DEFAULTS = {'lines': 1, 'max_lines': None, 'placeholder': None, 'label': None, 'info': None, 'interactive': None,
                'type': 'text', 'show_label': True}

    def shown(self, value):
        return None if value is None else str(value)

    def given(self, value):
        return value or ''


TextArea = Textbox


class Number(Component):
    kind = 'number'
    DEFAULTS = {'label': None, 'info': None, 'interactive': None, 'precision': None, 'minimum': None, 'maximum': None,
                'step': 1}

    def given(self, value):
        if value is None or self.options['precision'] is None:
            return value
        return round(value, self.options['precision']) if self.options['precision'] else int(value)


class Slider(Component):
    kind = 'slider'
    DEFAULTS = {'value': None, 'step': None, 'label': None, 'info': None, 'interactive': None}

    def __init__(self, minimum=0, maximum=100, value=None, step=None, **options):
        super().__init__(minimum if value is None else value, step=step, **options)
        self.options.pop('value', None)
        whole = all(isinstance(n, int) for n in (minimum, maximum))
        self.options.update(minimum=minimum, maximum=maximum, step=step or (1 if whole else (maximum - minimum) / 100))


class Checkbox(Component):
    kind = 'checkbox'
    DEFAULTS = {'label': None, 'info': None, 'interactive': None}

    def given(self, value):
        return bool(value)


class Dropdown(Component):
    kind = 'dropdown'
    DEFAULTS = {'label': None, 'info': None, 'interactive': None}

    def __init__(self, choices=None, *, value=None, **options):
        super().__init__(value, **options)
        pairs = [c if isinstance(c, (tuple, list)) else (str(c), c) for c in choices or []]
        self.options['choices'] = [str(name) for name, _ in pairs]
        self.pairs = {str(name): value for name, value in pairs}
        if self.value is None and pairs:
            self.value = pairs[0][1]

    def shown(self, value):
        return next((name for name, own in self.pairs.items() if own == value), _plain(value))

    def given(self, value):
        return self.pairs.get(value, value)


class Radio(Dropdown):
    kind = 'radio'


class Button(Component):
    kind = 'button'
    DEFAULTS = {'variant': 'secondary', 'size': 'lg', 'interactive': True}


class ClearButton(Button):
    def __init__(self, components=None, *, value='Clear', **options):
        super().__init__(value, **options)
        fields = components if isinstance(components, (list, tuple)) else [components] if components else []
        if fields and _blocks:
            self.click(lambda: [[] if f.kind == 'chatbot' else None for f in fields] if len(fields) > 1 else
                       ([] if fields[0].kind == 'chatbot' else None), None, list(fields))


class Markdown(Component):
    kind = 'markdown'


class HTML(Markdown):
    pass


class JSON(Component):
    kind = 'json'
    DEFAULTS = {'label': None}


class Label(Component):
    kind = 'label'
    DEFAULTS = {'num_top_classes': None, 'label': None}


class Chatbot(Component):
    kind = 'chatbot'
    DEFAULTS = {'label': 'Chatbot', 'type': 'messages', 'height': None, 'placeholder': None}

    def shown(self, value):
        out = []
        for one in value or []:
            if isinstance(one, dict) or hasattr(one, 'role'):
                get = one.get if isinstance(one, dict) else lambda k, m=one: getattr(m, k)
                out.append({'role': get('role'), 'content': _words(get('content'))})
            else:  # pairs of (user, bot)
                out += [{'role': role, 'content': str(text)} for role, text in zip(('user', 'assistant'), one)
                        if text is not None]
        return out

    def given(self, value):
        return value or []


class State(Component):
    kind = 'state'

    def spec(self):
        return {'id': self.id, 'kind': self.kind, 'visible': False, 'value': None}


class ChatMessage:
    def __init__(self, content='', role='assistant', metadata=None, options=None):
        self.content, self.role = content, role


def _words(content):
    if isinstance(content, (list, tuple)):
        return ''.join(_words(part) for part in content)
    return str(content.get('text', '')) if isinstance(content, dict) else str(content)


def _plain(value):
    if value is None or isinstance(value, (bool, int, float, str)):
        return value
    if isinstance(value, dict):
        return {str(k): _plain(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_plain(v) for v in value]
    if hasattr(value, 'item') and getattr(value, 'size', 0) == 1:
        return value.item()
    return str(value)


def update(value=None, **options):
    return {'__type__': 'update', **({'value': value} if value is not None else {}), **options}


# -- layout ------------------------------------------------------------------------------------------------------------------


class _Layout:
    kind = 'column'

    def __init__(self, label=None, *_args, **_options):
        self.children, self.label = [], label if isinstance(label, str) else None
        if _blocks and not isinstance(self, Blocks):
            _blocks[-1].children.append(self)

    def place(self, component):
        root = _root()
        if component.id is None:
            component.id = len(root.components)
            root.components.append(component)
        if component not in self.children:
            self.children.append(component)

    def __enter__(self):
        _blocks.append(self)
        return self

    def __exit__(self, *_):
        _blocks.pop()

    def tree(self):
        return {'kind': self.kind, 'label': self.label,
                'children': [{'id': c.id} if isinstance(c, Component) else c.tree() for c in self.children]}


class Row(_Layout):
    kind = 'row'


class Column(_Layout):
    pass


class Group(_Layout):
    pass


class Accordion(_Layout):
    kind = 'accordion'


class Tab(_Layout):
    kind = 'tab'


TabItem = Tab


class Tabs(_Layout):
    kind = 'tabs'


def _root():
    if not _blocks:
        raise AttributeError('Cannot call an event listener outside of a gradio.Blocks context.')
    return _blocks[0]


class _Listener:
    def __init__(self, root, number):
        self.root, self.number = root, number

    def then(self, fn=None, inputs=None, outputs=None, **options):
        return self.root.listen(None, f'after:{self.number}', fn, inputs, outputs, options)

    success = then


class Blocks(_Layout):
    def __init__(self, title=None, theme=None, css=None, fill_height=False, **_options):
        super().__init__()
        self.title, self.components, self.listeners, self.examples = title or 'Gradio', [], [], []
        self.description, self.heading, self.loads = None, None, []

    def listen(self, source, trigger, fn, inputs, outputs, options):
        def several(them):
            return list(them) if isinstance(them, (list, tuple, set)) else [them] if them is not None else []
        self.listeners.append({'source': source, 'trigger': trigger, 'fn': fn, 'inputs': several(inputs),
                               'outputs': several(outputs), 'name': options.get('api_name') or getattr(fn, '__name__', '')})
        return _Listener(self, len(self.listeners) - 1)

    def load(self, fn=None, inputs=None, outputs=None, **options):
        return self.listen(None, 'load', fn, inputs, outputs, options)

    def queue(self, *_args, **_options):
        return self

    def spec(self):
        return {'title': self.title, 'heading': self.heading, 'description': self.description, 'version': __version__,
                'components': [c.spec() for c in self.components], 'layout': self.tree(), 'examples': self.examples,
                'listeners': [{'source': li['source'].id if li['source'] else None, 'trigger': li['trigger'],
                               'inputs': [c.id for c in li['inputs']], 'outputs': [c.id for c in li['outputs']]}
                              for li in self.listeners]}

    # -- running

    def launch(self, *_args, **_options):
        """Shows the page and answers it until the Space is stopped."""
        if not _mirror.call('gradio.launch', self.spec()):
            print('* Running on local URL:  http://127.0.0.1:7860')
            print('[mirrorworld] The page of a Gradio app opens on Hugging Face Spaces only: push this folder to a Space.')
            return
        print('* Running on local URL:  http://0.0.0.0:7860, with SSR \u26a1')
        print('* To create a public link, set `share=True` in `launch()`.', flush=True)
        states = {}
        while True:
            event = _mirror.call('gradio.next')
            if not event:
                return
            try:
                self._run(event, states)
            except Error as error:
                _mirror.call('gradio.done', {'id': event['id'], 'error': error.message})
            except Exception as error:
                traceback.print_exc()
                _mirror.call('gradio.done', {'id': event['id'], 'error': str(error) or type(error).__name__})
            else:
                _mirror.call('gradio.done', {'id': event['id']})

    def _run(self, event, states):
        listener = self.listeners[event['listener']]
        if listener['fn'] is None:
            return
        # Every visitor has a state of their own.
        own = states.setdefault(event['visitor'], {})
        values = [own.get(c.id, c.value) if isinstance(c, State) else c.given(v)
                  for c, v in zip(listener['inputs'], event['values'])]
        result = listener['fn'](*values)
        if inspect.isgenerator(result):
            for part in result:
                self._send(event, listener, part, own)
        elif inspect.isasyncgen(result) or inspect.isawaitable(result):
            import asyncio
            asyncio.run(self._wait(event, listener, result, own))
        else:
            self._send(event, listener, result, own)

    async def _wait(self, event, listener, result, own):
        if inspect.isawaitable(result):
            return self._send(event, listener, await result, own)
        async for part in result:
            self._send(event, listener, part, own)

    def _send(self, event, listener, result, own):
        outputs = listener['outputs']
        if not outputs:
            return
        values = result if len(outputs) > 1 else [result]
        if not isinstance(values, (list, tuple)) or len(values) < len(outputs):
            raise ValueError(f'A function ({listener["name"]}) didn\'t return enough output values (needed: {len(outputs)}, '
                             f'returned: {len(values) if isinstance(values, (list, tuple)) else 1}).')
        out = {}
        for component, value in zip(outputs, values):
            if isinstance(component, State):
                own[component.id] = value
            elif isinstance(value, Component):  # gr.Textbox(visible=False) as an update
                out[component.id] = {'visible': value.visible, **({'value': component.shown(value.value)}
                                                                  if value.value is not None else {})}
            elif isinstance(value, dict) and value.get('__type__') == 'update':
                out[component.id] = {k: component.shown(v) if k == 'value' else _plain(v)
                                     for k, v in value.items() if k != '__type__'}
            else:
                out[component.id] = {'value': component.shown(value)}
        _mirror.call('gradio.emit', {'id': event['id'], 'values': out})


# -- ready-made pages --------------------------------------------------------------------------------------------------------

_SHORT = {'text': Textbox, 'textbox': Textbox, 'textarea': Textbox, 'number': Number, 'checkbox': Checkbox, 'json': JSON,
          'label': Label, 'markdown': Markdown, 'state': State}


def _component(one, label):
    if isinstance(one, str):
        if one not in _SHORT:
            raise ValueError(f'No such component or layout: {one}. [mirrorworld] Here Gradio has: {", ".join(_SHORT)}.')
        return _SHORT[one](label=label) if one != 'state' else State()
    if one.label is None and 'label' in one.options:
        one.label = label
    return one.render()


class Interface(Blocks):
    def __init__(self, fn, inputs, outputs, examples=None, title=None, description=None, article=None, live=False,
                 submit_btn='Submit', clear_btn='Clear', **options):
        super().__init__(title=title, **options)
        self.heading, self.description = title, description
        names = [name for name in inspect.signature(fn).parameters] if callable(fn) else []

        def several(them):
            return them if isinstance(them, (list, tuple)) else [them] if them is not None else []
        with self:
            with Row():
                with Column():
                    ins = [_component(c, names[i] if i < len(names) else f'input {i}') for i, c in enumerate(several(inputs))]
                    with Row():
                        clear = Button(clear_btn if isinstance(clear_btn, str) else 'Clear')
                        go = Button(submit_btn if isinstance(submit_btn, str) else 'Submit', variant='primary')
                with Column():
                    wanted = several(outputs)
                    outs = [_component(c, 'output' if len(wanted) == 1 else f'output {i}') for i, c in enumerate(wanted)]
            go.click(fn, ins, outs)
            for field in ins:
                if live:
                    field.change(fn, ins, outs)
                elif isinstance(field, Textbox) and field.options['lines'] == 1:
                    field.submit(fn, ins, outs)
            both = ins + outs
            if both:
                clear.click(lambda: [c.value for c in both] if len(both) > 1 else both[0].value, None, both)
        rows = [row if isinstance(row, (list, tuple)) else [row] for row in examples or []]
        self.examples = [{'inputs': [c.id for c in ins], 'values': [_plain(v) for v in row]} for row in rows]


class ChatInterface(Blocks):
    def __init__(self, fn, *, type='messages', chatbot=None, textbox=None, additional_inputs=None, examples=None, title=None,
                 description=None, **options):
        super().__init__(title=title, **options)
        self.heading, self.description, self.fn, self.pairs = title, description, fn, type == 'tuples'
        more = additional_inputs if isinstance(additional_inputs, (list, tuple)) else \
            [additional_inputs] if additional_inputs else []
        with self:
            self.chatbot = chatbot.render() if chatbot else Chatbot(label='Chatbot')
            self.textbox = textbox.render() if textbox else Textbox(placeholder='Type a message...', show_label=False)
            fields = []
            if more:
                with Accordion('Additional Inputs'):
                    fields = [_component(c, f'input {i}') for i, c in enumerate(more)]
            self.textbox.submit(self._reply, [self.textbox, self.chatbot, *fields], [self.textbox, self.chatbot])
        rows = [row[0] if isinstance(row, (list, tuple)) else row for row in examples or []]
        self.examples = [{'inputs': [self.textbox.id], 'values': [row.get('text', '') if isinstance(row, dict) else row],
                          'submit': True} for row in rows]

    def _history(self, messages):
        if not self.pairs:
            return messages
        said = [m['content'] for m in messages]
        return [[said[i], said[i + 1] if i + 1 < len(said) else None] for i in range(0, len(said), 2)]

    def _reply(self, message, history, *more):
        if not message.strip():
            yield '', history
            return
        shown = [*history, {'role': 'user', 'content': message}]
        yield '', shown
        answer = self.fn(message, self._history(history), *more)
        if inspect.isasyncgen(answer) or inspect.isawaitable(answer):
            raise Error('[mirrorworld] Asynchronous chat functions do not run here. Use a plain function or generator.')
        for part in answer if inspect.isgenerator(answer) else [answer]:
            parts = part if isinstance(part, list) else [part]
            yield '', [*shown, *[p if isinstance(p, dict) or hasattr(p, 'role') else {'role': 'assistant', 'content': str(p)}
                                 for p in parts]]


def load(name, src=None, token=None, **options):
    """gr.load('models/me/my-model'): a page for one model of the Hub, computed by its weights."""
    kind, _, repo = name.partition('/')
    if src == 'models':
        repo = name
    elif kind != 'models':
        raise ValueError('[mirrorworld] gr.load() reads models here: gr.load("models/owner/name").')
    from transformers import pipeline
    pipe = pipeline('text-generation', model=repo, token=token)

    def predict(text):
        return pipe(text, max_new_tokens=100, do_sample=True)[0]['generated_text']
    return Interface(predict, Textbox(label='Input'), Textbox(label='Output'), title=repo, **options)


class themes:
    class _Theme:
        def __init__(self, *_args, **_options):
            pass

        def set(self, **_options):
            return self
    Base = Default = Soft = Monochrome = Glass = Ocean = Origin = Citrus = _Theme


def __getattr__(name):
    if name[:1].isupper():
        raise AttributeError(f'[mirrorworld] gradio.{name} is not part of the Gradio that runs here. It has text, numbers, '
                             'choices, buttons, Markdown, Chatbot, Interface, ChatInterface and Blocks.')
    raise AttributeError(f"module 'gradio' has no attribute '{name}'")
