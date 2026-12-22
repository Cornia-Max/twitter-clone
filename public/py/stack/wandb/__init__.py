"""
wandb: runs are recorded in ./wandb on the machine, with their configuration, history, summary and output. There is no
server in this world that takes them, so every run is what the library calls an offline run.
"""
import os as _os
import sys as _sys

from wandb import util  # noqa: F401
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
    mode = mode or options.mode or _os.environ.get('WANDB_MODE') or ('disabled' if options.disabled else 'online')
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
              job_type=job_type, mode=mode, settings=options, version=__version__)
    _connect(run)
    return run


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
    """Keeps the key where the library keeps it: in ~/.netrc."""
    import netrc
    path = _os.path.expanduser('~/.netrc')
    key = key or _os.environ.get('WANDB_API_KEY')
    if not key and _os.path.exists(path):
        try:
            if netrc.netrc(path).authenticators('api.wandb.ai'):
                return True
        except netrc.NetrcParseError:
            pass
    if not key:
        import getpass
        _say('Logging into https://api.wandb.ai. (Learn how to deploy a W&B server locally: https://wandb.me/wandb-server)')
        _say('Create a new API key at: https://wandb.ai/authorize')
        key = getpass.getpass('wandb: Paste an API key from your profile and hit enter: ')
    if len(key) < 40:
        raise ValueError(f'API key must have 40+ characters, has {len(key)}.')
    before = ''
    if _os.path.exists(path):
        with open(path) as file:
            lines, skip = [], False
            for line in file:
                if line.startswith('machine '):
                    skip = line.split()[1] == 'api.wandb.ai'
                if not skip:
                    lines.append(line)
            before = ''.join(lines)
    if not before:
        _say('No netrc file found, creating one.')
    with open(path, 'w') as file:
        file.write(f'{before}machine api.wandb.ai\n  login user\n  password {key}\n')
    _os.chmod(path, 0o600)
    _say(f'Appending key for api.wandb.ai to your netrc file: {path}')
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


def _no_server(*_, **__):
    raise CommError('[mirrorworld] api.wandb.ai keeps no runs in this world. Runs are recorded in ./wandb.')


class Api:
    def __init__(self, *_, **__):
        self.api_key = _os.environ.get('WANDB_API_KEY')

    def __getattr__(self, name):
        if name.startswith('_'):
            raise AttributeError(name)
        return _no_server


sweep = agent = controller = restore = _no_server
