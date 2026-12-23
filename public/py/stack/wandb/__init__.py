"""
wandb: runs are recorded in ./wandb on the machine, with their configuration, history, summary and output. With a key of
an account on wandb.ai they are sent there while the program runs.
"""
import os as _os
import sys as _sys

from wandb import _cloud, util  # noqa: F401
from wandb._data import (Audio, Graph, Histogram, Html, Image, Molecule, Object3D, Plotly, Table, Video)  # noqa: F401
from wandb._run import Artifact, Config, Run, Summary, say as _say
from wandb._settings import Settings
from wandb.errors import CommError, Error, UsageError  # noqa: F401

run = None
config = Config()
summary = Summary()


def _version():
    import importlib.metadata
    try:
        return importlib.metadata.version('wandb')
    except importlib.metadata.PackageNotFoundError:
        return '0.23.1'


__version__ = _version()


def init(entity=None, project=None, dir=None, id=None, name=None, notes=None, tags=None, config=None,
         config_exclude_keys=None, config_include_keys=None, allow_val_change=None, group=None, job_type=None, mode=None,
         force=None, reinit=None, resume=None, resume_from=None, fork_from=None, save_code=None, tensorboard=None,
         sync_tensorboard=None, monitor_gym=None, settings=None, **_):
    global run
    if run is not None and not run._finished:
        if reinit in (True, 'finish_previous', 'default', 'create_new') or reinit is None and _os.path.exists('/content'):
            run.finish()
        else:
            if config:
                run.config.update(config, allow_val_change=True)
            return run
    options = Settings(settings)
    mode = mode or options.mode or _os.environ.get('WANDB_MODE') or ('disabled' if options.disabled else _saved_mode())
    if _os.environ.get('WANDB_DISABLED', '').lower() in ('true', '1'):
        mode = 'disabled'
    if mode not in ('online', 'offline', 'disabled', 'shared'):
        raise UsageError(f"Invalid mode: {mode!r}. Must be one of 'online', 'offline', 'disabled', 'shared'")
    if isinstance(config, str):
        import yaml
        with open(config) as file:
            config = {k: v.get('value') if isinstance(v, dict) and 'value' in v else v for k, v in yaml.safe_load(file).items()}
    if hasattr(config, '__dict__') and not isinstance(config, dict):
        config = vars(config)
    config = {k: v for k, v in dict(config or {}).items() if k not in (config_exclude_keys or ()) and
              (config_include_keys is None or k in config_include_keys)}
    run = Run(entity=entity or _os.environ.get('WANDB_ENTITY'), project=project or _os.environ.get('WANDB_PROJECT') or
              'uncategorized', folder=dir or _os.environ.get('WANDB_DIR') or '.', id=id or _os.environ.get('WANDB_RUN_ID'),
              name=name or _os.environ.get('WANDB_NAME'), notes=notes, tags=tags, config=config, group=group,
              job_type=job_type, mode=mode, settings=options, version=__version__,
              resume='allow' if resume is True else resume or _os.environ.get('WANDB_RESUME'))
    _connect(run)
    return run


def _saved_mode():
    """What `wandb offline` and `wandb online` left in this directory."""
    try:
        with open(_os.path.join('wandb', 'settings')) as file:
            return next((line.split('=')[1].strip() for line in file if line.startswith('mode')), 'online')
    except OSError:
        return 'online'


def _connect(current):
    module = _sys.modules[__name__]
    module.config, module.summary = current.config, current.summary


def _current(what):
    if run is None or run._finished:
        raise Error(f'You must call wandb.init() before wandb.{what}()')
    return run


def log(data, step=None, commit=None, **_):
    _current('log').log(data, step=step, commit=commit)


def finish(exit_code=None, quiet=None):
    if run is not None:
        run.finish(exit_code)


def define_metric(name, step_metric=None, **options):
    return _current('define_metric').define_metric(name, step_metric, **options)


def watch(models, criterion=None, log='gradients', log_freq=1000, idx=None, log_graph=False):
    _current('watch').watch(models, criterion, log, log_freq, idx, log_graph)


def unwatch(models=None):
    _current('unwatch').unwatch(models)


def save(glob_str=None, base_path=None, policy='live'):
    return _current('save').save(glob_str, base_path, policy)


def log_artifact(artifact_or_path, name=None, type=None, aliases=None, tags=None):
    return _current('log_artifact').log_artifact(artifact_or_path, name, type, aliases)


def use_artifact(artifact_or_name, type=None, aliases=None):
    return _current('use_artifact').use_artifact(artifact_or_name, type)


def alert(title, text, level=None, wait_duration=None):
    _current('alert').alert(title, text, level, wait_duration)


def login(anonymous=None, key=None, relogin=None, host=None, force=None, timeout=None, verify=False, referrer=None):
    known = _cloud.stored_key()
    if not key and known and not relogin:
        viewer = _cloud.ask('viewer', {'key': known})
        if viewer:
            _say(f'Currently logged in to: {viewer["username"]} ({viewer["name"]}) to https://{_cloud.HOST}. Use `wandb login '
                 '--relogin` to force relogin')
            return True
    _cloud.accept(key or _cloud.paste_key(_say), _say)
    return True


def termlog(string='', newline=True, repeat=True):
    _say(string)


def termwarn(string, newline=True, repeat=True):
    _say(f'WARNING {string}')


def termerror(string, newline=True, repeat=True):
    _say(f'ERROR {string}')


def setup(settings=None):
    return None


def teardown(exit_code=None):
    finish(exit_code)


class Api:
    """Reads what is on wandb.ai under the key of this machine."""

    def __init__(self, overrides=None, timeout=None, api_key=None):
        self.api_key = api_key or _cloud.stored_key()
        if not self.api_key:
            raise UsageError('No API key configured. Use `wandb login` to log in.')
        viewer = _cloud.ask('viewer', {'key': self.api_key})
        if viewer is None:
            raise CommError('user is not logged in')
        self.default_entity = viewer['username']

    def _found(self, path):
        parts = path.strip('/').split('/')
        if parts[0] != self.default_entity and len(parts) > 1:
            raise CommError(f'Could not find project {"/".join(parts[:2])}')
        return [_Saved(**item) for item in _cloud.ask('runs', {'key': self.api_key, 'project': parts[1 if len(parts) > 1 else 0]})]

    def runs(self, path=None, filters=None, order='+created_at', per_page=50):
        found = self._found(path or 'uncategorized')
        return found[::-1] if order.startswith('-') else found

    def run(self, path):
        project, id = path.replace('/runs/', '/').rsplit('/', 1)
        found = next((item for item in self._found(project) if item.id == id), None)
        if found is None:
            raise CommError(f'Could not find run <Run {path} (not found)>')
        return found


class _Saved:
    def __init__(self, id, entity, project, name, state, config, summary, history, url):
        self.id, self.entity, self.project, self.name, self.state = id, entity, project, name, state
        self.config, self.summary, self.url, self._history = config, summary, url, history

    def scan_history(self, keys=None, **_):
        for row in self._history:
            values = {'_step': row['step'], '_timestamp': row['at'] / 1000, **row['values']}
            if keys is None:
                yield values
            elif all(key in values for key in keys):
                yield {key: values[key] for key in keys}

    def history(self, samples=500, keys=None, x_axis='_step', pandas=True, stream='default'):
        rows = list(self.scan_history([x_axis, *keys] if keys else None))
        if not pandas:
            return rows
        import pandas as pd
        return pd.DataFrame(rows)


def _no_sweeps(*_, **__):
    raise CommError('[mirrorworld] Sweeps are not part of wandb.ai in this world. Start the runs from your own loop.')


def restore(name, *_, **__):
    raise ValueError(f'File {name} not found')


sweep = agent = controller = _no_sweeps
