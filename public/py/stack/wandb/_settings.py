_KNOWN = ('mode', 'disabled', 'silent', 'quiet', 'console', 'start_method', 'project', 'entity', 'run_id', 'run_name')


class Settings:
    def __init__(self, given=None, **options):
        if isinstance(given, Settings):
            given = given.__dict__
        self.__dict__.update({name: None for name in _KNOWN} | dict(given or {}) | options)

    def __getattr__(self, name):
        if name.startswith('__'):
            raise AttributeError(name)
        return None

    def update(self, given=None, **options):
        self.__dict__.update(dict(given or {}) | options)
