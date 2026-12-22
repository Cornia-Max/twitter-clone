"""One run and the files it leaves on disk."""
import contextlib
import json
import math
import os
import platform
import sys
import time

import numpy as np

from wandb import util
from wandb.errors import Error, UsageError

_BARS = '▁▂▃▄▅▆▇█'


def say(text=''):
    if os.environ.get('WANDB_SILENT', '').lower() in ('true', '1'):
        return
    name = '\x1b[34m\x1b[1mwandb\x1b[0m' if sys.stderr.isatty() else 'wandb'
    print(f'{name}: {text}', file=sys.stderr, flush=True)


def _plain(value):
    """What JSON can hold. Numbers that were never computed become null."""
    if isinstance(value, dict):
        return {str(k): _plain(v) for k, v in value.items()}
    if isinstance(value, (list, tuple, set)):
        return [_plain(v) for v in value]
    if type(value).__name__ == 'NotComputed':
        return None
    if value is None or isinstance(value, (str, bool, int, float)):
        return value
    simple, changed = util.json_friendly(value)
    return _plain(simple) if changed else str(value)


class Config(dict):
    _locked = False

    def __getattr__(self, name):
        if name.startswith('__') or name not in self:
            raise AttributeError(f"{type(self)!r} object has no attribute '{name}'")
        return self[name]

    def __setattr__(self, name, value):
        self[name] = value

    def __setitem__(self, key, value):
        super().__setitem__(key, value)
        self._keep()

    def update(self, given=None, allow_val_change=None, **more):
        given = vars(given) if hasattr(given, '__dict__') and not isinstance(given, dict) else dict(given or {})
        for key, value in (given | more).items():
            if key in self and self[key] != value and allow_val_change is False:
                raise Error(f'Attempted to change value of key "{key}" from {self[key]} to {value}\nIf you really want to do '
                            'this, pass allow_val_change=True to config.update()')
            super().__setitem__(key, value)
        self._keep()

    def setdefaults(self, given):
        self.update({k: v for k, v in dict(given).items() if k not in self})

    def as_dict(self):
        return dict(self)

    def _keep(self):
        pass


class Summary(Config):
    def update(self, given=None, **more):
        for key, value in ({**dict(given or {}), **more}).items():
            dict.__setitem__(self, key, value)
        self._keep()


class Artifact:
    def __init__(self, name, type, description=None, metadata=None, incremental=False, use_as=None):
        self.name, self.type, self.description, self.metadata = name, type, description, metadata or {}
        self.files = {}

    @contextlib.contextmanager
    def new_file(self, name, mode='w', encoding=None):
        import tempfile
        path = os.path.join(tempfile.mkdtemp(), os.path.basename(name))
        with open(path, mode, encoding=encoding) as file:
            yield file
        self.add_file(path, name)

    def add_file(self, local_path, name=None, **_):
        if not os.path.isfile(local_path):
            raise ValueError(f'Path is not a file: {local_path!r}')
        self.files[name or os.path.basename(local_path)] = local_path

    def add_dir(self, local_path, name=None, **_):
        if not os.path.isdir(local_path):
            raise ValueError(f'Path is not a directory: {local_path!r}')
        for folder, _dirs, files in os.walk(local_path):
            for file in files:
                path = os.path.join(folder, file)
                self.add_file(path, os.path.join(name or '', os.path.relpath(path, local_path)))

    def add_reference(self, uri, name=None, **_):
        self.metadata.setdefault('references', []).append(uri)

    def add(self, obj, name):
        self.metadata.setdefault('objects', []).append(name)

    def wait(self, timeout=None):
        return self


class Run:
    def __init__(self, entity, project, folder, id, name, notes, tags, config, group, job_type, mode, settings, version):
        self.entity, self.project, self.notes, self.tags = entity, project, notes, tuple(tags or ())
        self.id, self.group, self.job_type = id or util.generate_id(), group, job_type
        self._name, self.settings, self.version = name, settings, version
        self.disabled, self.offline, self.start_time = mode == 'disabled', True, time.time()
        self._finished, self._step, self._row, self._history, self._metrics, self._file = False, 0, {}, {}, {}, None
        self.config, self.summary = Config(), Summary()
        self.resumed, self.url, self.sweep_id = False, None, None
        stamp = time.strftime('%Y%m%d_%H%M%S', time.localtime(self.start_time))
        base = os.path.join(folder, 'wandb') if os.access(folder, os.W_OK) else os.path.join('/tmp', 'wandb')
        self._folder = os.path.abspath(os.path.join(base, f'offline-run-{stamp}-{self.id}'))
        self.dir = os.path.join(self._folder, 'files')
        if self.disabled:
            self.config.update(config)
            return
        os.makedirs(self.dir, exist_ok=True)
        os.makedirs(os.path.join(self._folder, 'logs'), exist_ok=True)
        latest = os.path.join(base, 'latest-run')
        with contextlib.suppress(OSError):
            if os.path.islink(latest):
                os.unlink(latest)
            os.symlink(os.path.basename(self._folder), latest)
        self._file = open(os.path.join(self.dir, 'wandb-history.jsonl'), 'a')
        object.__setattr__(self.config, '_keep', self._write_config)
        object.__setattr__(self.summary, '_keep', self._write_summary)
        self.config.update(config)
        self._write_metadata()
        say(f'Tracking run with wandb version {version}')
        if mode == 'offline':
            say('W&B syncing is set to `offline` in this directory. Run `wandb online` or set WANDB_MODE=online to enable cloud '
                'syncing.')
        else:
            print('[mirrorworld] wandb.ai takes no runs in this world, so this one is recorded on this machine only.',
                  file=sys.stderr)
        say(f'Run data is saved locally in {self._folder}')

    # -- files -----------------------------------------------------------------------------------------------------------
    def _write_config(self):
        import yaml
        values = {key: {'value': _plain(value)} for key, value in sorted(self.config.items(), key=lambda item: str(item[0]))}
        with open(os.path.join(self.dir, 'config.yaml'), 'w') as file:
            yaml.safe_dump(values, file, sort_keys=False, allow_unicode=True)

    def _write_summary(self):
        with open(os.path.join(self.dir, 'wandb-summary.json'), 'w') as file:
            json.dump(_plain(dict(self.summary)), file)

    def _write_metadata(self):
        import psutil
        import torch
        cards = [torch.cuda.get_device_properties(i) for i in range(torch.cuda.device_count())]
        about = {'os': platform.platform(), 'python': f'CPython {platform.python_version()}',
                 'startedAt': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(self.start_time)), 'args': sys.argv[1:],
                 'program': sys.argv[0] if sys.argv else '', 'root': os.getcwd(), 'host': platform.node(),
                 'executable': sys.executable, 'cpu_count': psutil.cpu_count(False), 'cpu_count_logical': psutil.cpu_count(),
                 'memory': {'total': str(psutil.virtual_memory().total)}, 'project': self.project, 'runId': self.id}
        if cards:
            about |= {'gpu': cards[0].name, 'gpu_count': len(cards),
                      'gpu_nvidia': [{'name': c.name, 'memoryTotal': str(c.total_memory)} for c in cards]}
        with open(os.path.join(self.dir, 'wandb-metadata.json'), 'w') as file:
            json.dump(about, file, indent=2)

    # -- what programs read ---------------------------------------------------------------------------------------------------
    @property
    def name(self):
        return self._name or self.id

    @name.setter
    def name(self, value):
        self._name = value

    @property
    def step(self):
        return self._step

    @property
    def path(self):
        return f'{self.entity or "offline"}/{self.project}/{self.id}'

    def project_name(self):
        return self.project

    def get_url(self):
        return None

    get_project_url = get_sweep_url = get_url

    # -- logging ------------------------------------------------------------------------------------------------------------
    def log(self, data, step=None, commit=None, sync=None):
        if self._finished:
            raise UsageError(f'Run ({self.id}) is finished. The call to `log` will be ignored. Please make sure that you are using '
                             'an active run.')
        if not isinstance(data, dict):
            raise TypeError(f'Data must be a dictionary, got: {type(data).__name__}')
        if any(not isinstance(key, str) for key in data):
            raise TypeError('Key values passed to `wandb.log` must be strings.')
        if self.disabled:
            self.summary.update(data)
            return
        if step is not None:
            if step < self._step:
                say(f'WARNING Tried to log to step {step} that is less than the current step {self._step}. Steps must be '
                    'monotonically increasing, so this data will be ignored. See https://wandb.me/define-metric to log data '
                    'out of order.')
                return
            if step > self._step:
                self._flush()
                self._step = step
        self._row.update(data)
        if commit or commit is None and step is None:
            self._flush()
            self._step += 1

    def _flush(self):
        if not self._row:
            return
        row = {}
        for key, value in self._row.items():
            if hasattr(value, '_save'):
                value = value._save(self.dir, key.replace('/', '_'), self._step)
            elif isinstance(value, (list, tuple)) and value and hasattr(value[0], '_save'):
                value = [item._save(self.dir, f'{key.replace("/", "_")}_{i}', self._step) for i, item in enumerate(value)]
            row[key] = value
            self._history.setdefault(key, []).append(value)
        now = time.time()
        extra = {'_step': self._step, '_runtime': now - self.start_time, '_timestamp': now}
        self._file.write(json.dumps(_plain(row | extra)) + '\n')
        self._file.flush()
        self.summary.update({key: self._best(key, value) for key, value in row.items()} | extra)
        self._row = {}

    def _best(self, key, value):
        wanted = next((how for pattern, how in self._metrics.items() if how and (pattern == key or pattern.endswith('*') and
                                                                                 key.startswith(pattern[:-1]))), None)
        if wanted in ('min', 'max', 'mean'):
            numbers = [v for v in self._history[key] if isinstance(v, (int, float)) and v == v]
            return {'min': min, 'max': max, 'mean': np.mean}[wanted](numbers) if numbers else value
        return value

    def define_metric(self, name, step_metric=None, step_sync=None, hidden=None, summary=None, goal=None, overwrite=None):
        self._metrics[name] = summary

    def watch(self, models, criterion=None, log='gradients', log_freq=1000, idx=None, log_graph=False):
        if log not in ('gradients', 'parameters', 'all', None):
            raise ValueError("log must be one of 'gradients', 'parameters', 'all', or None")

    def unwatch(self, models=None):
        return None

    def save(self, glob_str=None, base_path=None, policy='live'):
        import glob
        kept = []
        for path in glob.glob(glob_str or ''):
            target = os.path.join(self.dir, os.path.relpath(path, base_path) if base_path else os.path.basename(path))
            os.makedirs(os.path.dirname(target), exist_ok=True)
            with open(path, 'rb') as source, open(target, 'wb') as out:
                out.write(source.read())
            kept.append(target)
        return kept

    def log_artifact(self, artifact_or_path, name=None, type=None, aliases=None, tags=None):
        artifact = artifact_or_path
        if not isinstance(artifact, Artifact):
            artifact = Artifact(name or f'run-{self.id}-{os.path.basename(str(artifact))}', type or 'unspecified')
            (artifact.add_dir if os.path.isdir(artifact_or_path) else artifact.add_file)(str(artifact_or_path))
        if not self.disabled:
            with open(os.path.join(self.dir, 'wandb-artifacts.jsonl'), 'a') as file:
                file.write(json.dumps(_plain({'name': artifact.name, 'type': artifact.type, 'aliases': aliases or ['latest'],
                                              'files': artifact.files, 'metadata': artifact.metadata})) + '\n')
        return artifact

    def use_artifact(self, artifact_or_name, type=None, **_):
        if isinstance(artifact_or_name, Artifact):
            return artifact_or_name
        raise UsageError('Cannot use artifact when in offline mode.')

    def alert(self, title, text, level=None, wait_duration=None):
        say(f'{title}: {text}')

    def mark_preempting(self):
        return None

    def _label(self, *_, **__):
        return None

    def log_code(self, *_, **__):
        return None

    def __enter__(self):
        return self

    def __exit__(self, kind, *_):
        self.finish(1 if kind else 0)

    def __repr__(self):
        return f'<wandb.sdk.wandb_run.Run object: {self.path}>'

    # -- the end ---------------------------------------------------------------------------------------------------------------
    def finish(self, exit_code=None, quiet=None):
        if self._finished:
            return
        if not self.disabled:
            self._flush()
            self._report()
            self._file.close()
        self._finished = True

    def _report(self):
        numbers = {key: [v for v in values if isinstance(v, (int, float, np.number)) and not isinstance(v, bool)]
                   for key, values in self._history.items()}
        drawn = {k: _sparkline(v) for k, v in sorted(numbers.items()) if len(v) > 1 and any(x == x for x in v)}
        last = {k: v for k, v in sorted(self.summary.items()) if not k.startswith('_') and isinstance(v, (int, float, str))}
        width = max(map(len, [*drawn, *last]), default=0)
        say()
        if drawn:
            say('Run history:')
            for key, line in drawn.items():
                say(f'{key:>{width}} {line}')
            say()
        if last:
            say('Run summary:')
            for key, value in last.items():
                known = isinstance(value, float) and value == value
                say(f'{key:>{width}} {round(value, 5) if known else value}')
            say()
        say(f'Run data is saved in {self._folder}')
        say(f'Find logs at: {os.path.relpath(os.path.join(self._folder, "logs"))}')


def _sparkline(values, width=40):
    values = [float(v) for v in values if math.isfinite(v)]
    if len(values) > width:
        values = [float(np.mean(part)) for part in np.array_split(values, width)]
    low, high = min(values, default=0), max(values, default=0)
    return ''.join(_BARS[0] if high == low else _BARS[round((v - low) / (high - low) * 7)] for v in values)
