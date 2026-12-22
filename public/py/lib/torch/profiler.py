"""torch.profiler: times what record_function marks and the calls of modules."""
import json
import os
import time
from enum import Enum

from .autograd.profiler import record_function  # noqa: F401

_active = []


class ProfilerActivity(Enum):
    CPU = 0
    XPU = 1
    CUDA = 2


class ProfilerAction(Enum):
    NONE = 0
    WARMUP = 1
    RECORD = 2
    RECORD_AND_SAVE = 3


def schedule(*, wait, warmup, active, repeat=0, skip_first=0, **_):
    def plan(step):
        step -= skip_first
        cycle = wait + warmup + active
        if step < 0 or repeat and step // cycle >= repeat:
            return ProfilerAction.NONE
        at = step % cycle
        if at < wait:
            return ProfilerAction.NONE
        if at < wait + warmup:
            return ProfilerAction.WARMUP
        return ProfilerAction.RECORD_AND_SAVE if at == cycle - 1 else ProfilerAction.RECORD
    return plan


def tensorboard_trace_handler(dir_name, worker_name=None, use_gzip=False):
    def handler(prof):
        os.makedirs(dir_name, exist_ok=True)
        prof.export_chrome_trace(os.path.join(dir_name, f'{worker_name or "worker"}.{int(time.time() * 1000)}.pt.trace.json'))
    return handler


class _Row:
    def __init__(self, key):
        self.key, self.count, self.cpu_time_total = key, 0, 0.0

    cpu_time = property(lambda self: self.cpu_time_total / max(self.count, 1))
    self_cpu_time_total = property(lambda self: self.cpu_time_total)


class _Averages(list):
    def table(self, sort_by=None, row_limit=100, **_):
        total = sum(r.cpu_time_total for r in self) or 1
        rows = sorted(self, key=lambda r: -r.cpu_time_total)[:row_limit]
        head = ('Name', 'Self CPU %', 'Self CPU', 'CPU time avg', '# of Calls')
        lines = [(r.key, f'{100 * r.cpu_time_total / total:.2f}%', _span(r.cpu_time_total), _span(r.cpu_time), str(r.count))
                 for r in rows]
        wide = [max(len(line[i]) for line in [head, *lines]) + 2 for i in range(5)]
        rule = '  '.join('-' * w for w in wide)
        show = '\n'.join('  '.join(c.rjust(w) for c, w in zip(line, wide)) for line in lines)
        return '\n'.join([rule, '  '.join(c.rjust(w) for c, w in zip(head, wide)), rule, show, rule,
                          f'Self CPU time total: {_span(total)}', ''])


def _span(us):
    return f'{us / 1e6:.3f}s' if us >= 1e6 else f'{us / 1e3:.3f}ms' if us >= 1e3 else f'{us:.3f}us'


class profile:
    def __init__(self, *, activities=None, schedule=None, on_trace_ready=None, record_shapes=False, profile_memory=False,
                 with_stack=False, with_flops=False, with_modules=False, **_):
        self.schedule, self.on_trace_ready, self.step_num, self.events = schedule, on_trace_ready, 0, []

    def _add(self, name, seconds):
        self.events.append((name, time.perf_counter() - seconds, seconds))

    def start(self):
        from .nn.modules import module
        self._open = {}

        def before(mod, args):
            self._open[id(mod)] = time.perf_counter()

        def after(mod, args, out):
            start = self._open.pop(id(mod), None)
            if start is not None and not mod._modules:
                self.events.append((f'nn.Module: {type(mod).__name__}', start, time.perf_counter() - start))
        module._global_forward_pre_hooks[id(self)], module._global_forward_hooks[id(self)] = before, after
        _active.append(self)

    def stop(self):
        from .nn.modules import module
        if self in _active:
            _active.remove(self)
            module._global_forward_pre_hooks.pop(id(self), None)
            module._global_forward_hooks.pop(id(self), None)
            if self.on_trace_ready is not None and self.schedule is None:
                self.on_trace_ready(self)

    def __enter__(self):
        self.start()
        return self

    def __exit__(self, *exc):
        self.stop()

    def step(self):
        done = self.schedule(self.step_num) if self.schedule else ProfilerAction.RECORD
        if done is ProfilerAction.RECORD_AND_SAVE and self.on_trace_ready is not None:
            self.on_trace_ready(self)
            self.events = []
        elif done in (ProfilerAction.NONE, ProfilerAction.WARMUP):
            self.events = []
        self.step_num += 1

    def key_averages(self, **_):
        rows = {}
        for name, _start, seconds in self.events:
            row = rows.setdefault(name, _Row(name))
            row.count += 1
            row.cpu_time_total += seconds * 1e6
        return _Averages(rows.values())

    def export_chrome_trace(self, path):
        with open(path, 'w') as f:
            json.dump({'traceEvents': [{'ph': 'X', 'cat': 'cpu_op', 'name': n, 'pid': os.getpid(), 'tid': 1, 'ts': s * 1e6,
                                        'dur': d * 1e6} for n, s, d in self.events]}, f)


def supported_activities():
    return {ProfilerActivity.CPU, ProfilerActivity.CUDA}
