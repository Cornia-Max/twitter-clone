"""What normalizers, pre-tokenizers, decoders, processors and models have in common: a JSON form and a repr."""
import json


class Part:
    """
    Fields named in FIELDS (name, default) are both the arguments and the JSON form. RENAMED holds the arguments that the
    real package calls differently from its own JSON.
    """
    FIELDS = ()
    RENAMED = {}

    def __init__(self, *args, **kwargs):
        names = [name for name, *_ in self.FIELDS]
        given = dict(zip(names, args), **{self.RENAMED.get(name, name): value for name, value in kwargs.items()})
        for name, *default in self.FIELDS:
            if name in given:
                setattr(self, name, given.pop(name))
            elif default:
                setattr(self, name, default[0])
            else:
                raise TypeError(f"{type(self).__name__}.__new__() missing 1 required positional argument: '{name}'")
        given.pop('type', None)
        if given:
            raise TypeError(f"{type(self).__name__}.__new__() got an unexpected keyword argument '{next(iter(given))}'")
        self.setup()

    def setup(self):
        pass

    def state(self):
        return {'type': type(self).__name__} | {name: getattr(self, name) for name, *_ in self.FIELDS}

    @classmethod
    def restore(cls, saved):
        known = {name for name, *_ in cls.FIELDS}
        return cls(**{k: v for k, v in saved.items() if k in known})

    def __getstate__(self):
        return json.dumps(self.state(), ensure_ascii=False, separators=(',', ':')).encode()

    def __setstate__(self, saved):
        self.__dict__.update(type(self).restore(json.loads(saved)).__dict__)

    def __reduce__(self):
        return _revive, (type(self), self.__getstate__())

    def __deepcopy__(self, memo):
        return type(self).restore(json.loads(self.__getstate__()))

    def __repr__(self):
        return f'{type(self).__name__}({_fields(self.state(), None)})'

    def __str__(self):
        return f'{type(self).__name__}({_fields(self.state(), 5)})'


def _revive(cls, saved):
    return cls.restore(json.loads(saved))


def _fields(state, limit):
    return ', '.join(f'{k}={v if k == "behavior" else show(v, limit)}' for k, v in state.items() if k != 'type')


def _rows(rows, limit):
    """At most `limit` of them, the way str() shows a tokenizer; repr() shows all."""
    rows = list(rows)
    return ', '.join(rows if limit is None else rows[:limit]) + (', ...' if limit is not None and len(rows) > limit else '')


def show(value, limit=None):
    if isinstance(value, bool) or value is None:
        return str(value)
    if isinstance(value, str):
        return json.dumps(value, ensure_ascii=False)
    if isinstance(value, dict):
        kind = next(iter(value), None)
        if len(value) == 1 and kind in ('String', 'Regex'):
            return f'{kind}({show(value[kind])})'
        if len(value) == 1 and kind in ('Sequence', 'SpecialToken'):
            about = value[kind]
            name = about['id'] if kind == 'Sequence' else show(about['id'])
            return f'{kind}(id={name}, type_id={about["type_id"]})'
        if set(value) == {'id', 'ids', 'tokens'}:
            return f'SpecialToken({_fields(value, limit)})'
        if limit is not None and type(value.get('single_word')) is bool:
            return '{' + ', '.join(f'"{k}":{show(v)}' for k, v in list(value.items())[:5]) + ', ...}'
        if type(value.get('single_word')) is bool:
            return '{' + ', '.join(f'"{k}":{show(v)}' for k, v in value.items()) + '}'
        if type(value.get('type')) is str:
            return f'{value["type"]}({_fields(value, limit)})'
        return '{' + _rows((f'{show(k)}:{show(v, limit)}' for k, v in value.items()), limit) + '}'
    if isinstance(value, (list, tuple)):
        return '[' + _rows((show(v, limit) for v in value), limit) + ']'
    return str(value)


def builder(classes):
    """A function that turns saved JSON into the part it describes."""
    known = {cls.__name__: cls for cls in classes}

    def build(saved):
        if saved is None or isinstance(saved, Part):
            return saved
        cls = known.get(saved.get('type'))
        if cls is None:
            raise Exception(f'data did not match any variant of untagged enum (unknown type {saved.get("type")!r})')
        return cls.restore(saved)
    return build


class Chain(Part):
    """A Sequence of other parts."""
    KEY = ''
    build = None

    def __init__(self, parts):
        self.parts = [type(self).build(p) for p in parts]

    def state(self):
        return {'type': 'Sequence', self.KEY: [p.state() for p in self.parts]}

    @classmethod
    def restore(cls, saved):
        return cls(saved[cls.KEY])

    def __getitem__(self, i):
        return self.parts[i]

    def __len__(self):
        return len(self.parts)

    def __bool__(self):
        return True

    def __setitem__(self, i, part):
        self.parts[i] = part
