import bisect
import collections
import itertools
import math
import os
import threading
import warnings

import numpy as np

import torch
from ..._tensor import Tensor


class Dataset:
    def __getitem__(self, index):
        raise NotImplementedError('Subclasses of Dataset should implement __getitem__.')

    def __add__(self, other):
        return ConcatDataset([self, other])

    def __class_getitem__(cls, item):
        return cls


class IterableDataset(Dataset):
    def __iter__(self):
        raise NotImplementedError

    def __add__(self, other):
        return ChainDataset([self, other])


class TensorDataset(Dataset):
    def __init__(self, *tensors):
        if any(tensors[0].size(0) != t.size(0) for t in tensors):
            raise AssertionError('Size mismatch between tensors')
        self.tensors = tensors

    def __getitem__(self, index):
        return tuple(t[index] for t in self.tensors)

    def __len__(self):
        return self.tensors[0].size(0)


class StackDataset(Dataset):
    def __init__(self, *args, **kwargs):
        self.datasets = kwargs or args

    def __getitem__(self, index):
        if isinstance(self.datasets, dict):
            return {k: d[index] for k, d in self.datasets.items()}
        return tuple(d[index] for d in self.datasets)

    def __len__(self):
        return len(next(iter(self.datasets.values())) if isinstance(self.datasets, dict) else self.datasets[0])


class ConcatDataset(Dataset):
    def __init__(self, datasets):
        self.datasets = list(datasets)
        if not self.datasets:
            raise AssertionError('datasets should not be an empty iterable')
        self.cumulative_sizes = list(itertools.accumulate(len(d) for d in self.datasets))

    def __len__(self):
        return self.cumulative_sizes[-1]

    def __getitem__(self, i):
        if i < 0:
            if -i > len(self):
                raise ValueError('absolute value of index should not exceed dataset length')
            i += len(self)
        d = bisect.bisect_right(self.cumulative_sizes, i)
        return self.datasets[d][i if d == 0 else i - self.cumulative_sizes[d - 1]]


class ChainDataset(IterableDataset):
    def __init__(self, datasets):
        self.datasets = datasets

    def __iter__(self):
        return itertools.chain.from_iterable(self.datasets)

    def __len__(self):
        return sum(len(d) for d in self.datasets)


class Subset(Dataset):
    def __init__(self, dataset, indices):
        self.dataset, self.indices = dataset, indices

    def __getitem__(self, i):
        if isinstance(i, list):
            return self.dataset[[self.indices[k] for k in i]]
        return self.dataset[self.indices[i]]

    def __len__(self):
        return len(self.indices)


def random_split(dataset, lengths, generator=None):
    if math.isclose(sum(lengths), 1) and sum(lengths) <= 1:
        sizes = [int(math.floor(len(dataset) * f)) for f in lengths]
        for i in range(len(dataset) - sum(sizes)):
            sizes[i % len(sizes)] += 1
        lengths = sizes
    if sum(lengths) != len(dataset):
        raise ValueError('Sum of input lengths does not equal the length of the input dataset!')
    order = torch.randperm(sum(lengths), generator=generator).tolist()
    return [Subset(dataset, order[end - n:end]) for end, n in zip(itertools.accumulate(lengths), lengths)]


# -- samplers --------------------------------------------------------------------------------------------------------------------------
class Sampler:
    def __init__(self, data_source=None):
        pass

    def __iter__(self):
        raise NotImplementedError

    def __class_getitem__(cls, item):
        return cls


class SequentialSampler(Sampler):
    def __init__(self, data_source):
        self.data_source = data_source

    def __iter__(self):
        return iter(range(len(self.data_source)))

    def __len__(self):
        return len(self.data_source)


class RandomSampler(Sampler):
    def __init__(self, data_source, replacement=False, num_samples=None, generator=None):
        self.data_source, self.replacement, self._n, self.generator = data_source, replacement, num_samples, generator
        if self.num_samples <= 0:
            raise ValueError(f'num_samples should be a positive integer value, but got num_samples={self.num_samples}')

    @property
    def num_samples(self):
        return len(self.data_source) if self._n is None else self._n

    def __iter__(self):
        n, gen = len(self.data_source), self.generator
        if gen is None:
            gen = torch.Generator()
            gen.manual_seed(int(torch.empty((), dtype=torch.int64).random_().item()))
        if self.replacement:
            for _ in range(self.num_samples // 32):
                yield from torch.randint(high=n, low=0, size=(32,), dtype=torch.int64, generator=gen).tolist()
            yield from torch.randint(high=n, low=0, size=(self.num_samples % 32,), dtype=torch.int64, generator=gen).tolist()
        else:
            for _ in range(self.num_samples // n):
                yield from torch.randperm(n, generator=gen).tolist()
            yield from torch.randperm(n, generator=gen).tolist()[:self.num_samples % n]

    def __len__(self):
        return self.num_samples


class SubsetRandomSampler(Sampler):
    def __init__(self, indices, generator=None):
        self.indices, self.generator = indices, generator

    def __iter__(self):
        for i in torch.randperm(len(self.indices), generator=self.generator).tolist():
            yield self.indices[i]

    def __len__(self):
        return len(self.indices)


class WeightedRandomSampler(Sampler):
    def __init__(self, weights, num_samples, replacement=True, generator=None):
        self.weights = torch.as_tensor(weights, dtype=torch.double)
        self.num_samples, self.replacement, self.generator = num_samples, replacement, generator

    def __iter__(self):
        yield from torch.multinomial(self.weights, self.num_samples, self.replacement, generator=self.generator).tolist()

    def __len__(self):
        return self.num_samples


class BatchSampler(Sampler):
    def __init__(self, sampler, batch_size, drop_last):
        if not isinstance(batch_size, int) or isinstance(batch_size, bool) or batch_size <= 0:
            raise ValueError(f'batch_size should be a positive integer value, but got batch_size={batch_size}')
        self.sampler, self.batch_size, self.drop_last = sampler, batch_size, drop_last

    def __iter__(self):
        source = iter(self.sampler)
        while batch := list(itertools.islice(source, self.batch_size)):
            if len(batch) == self.batch_size or not self.drop_last:
                yield batch

    def __len__(self):
        n = len(self.sampler)
        return n // self.batch_size if self.drop_last else (n + self.batch_size - 1) // self.batch_size


# -- collating --------------------------------------------------------------------------------------------------------------------------
def default_convert(data):
    if isinstance(data, np.ndarray) and data.dtype.kind not in 'SaUO':
        return torch.as_tensor(data)
    if isinstance(data, collections.abc.Mapping):
        return {k: default_convert(v) for k, v in data.items()}
    if isinstance(data, tuple) and hasattr(data, '_fields'):
        return type(data)(*(default_convert(d) for d in data))
    if isinstance(data, (list, tuple)):
        return [default_convert(d) for d in data]
    return data


def default_collate(batch):
    first = batch[0]
    kind = type(first)
    if isinstance(first, Tensor):
        try:
            return torch.stack(batch, 0)
        except RuntimeError:
            raise RuntimeError('stack expects each tensor to be equal size, but got ' + ' and '.join(
                f'{list(b.shape)} at entry {i}' for i, b in _odd_pair(batch))) from None
    if isinstance(first, np.ndarray):
        if first.dtype.kind in 'SaUO':
            raise TypeError(f'default_collate: batch must contain tensors, numpy arrays, numbers, dicts or lists; found '
                            f'{first.dtype}')
        return torch.stack([torch.as_tensor(b) for b in batch], 0)
    if isinstance(first, np.generic):
        return torch.as_tensor(np.array(batch))
    if isinstance(first, float):
        return torch.tensor(batch, dtype=torch.float64)
    if isinstance(first, int):
        return torch.tensor(batch)
    if isinstance(first, (str, bytes)):
        return batch
    if isinstance(first, collections.abc.Mapping):
        out = {key: default_collate([d[key] for d in batch]) for key in first}
        return out if kind is dict else kind(out)
    if isinstance(first, tuple) and hasattr(first, '_fields'):
        return kind(*(default_collate(samples) for samples in zip(*batch)))
    if isinstance(first, collections.abc.Sequence):
        if any(len(b) != len(first) for b in batch):
            raise RuntimeError('each element in list of batch should be of equal size')
        return [default_collate(samples) for samples in zip(*batch)]
    raise TypeError(f'default_collate: batch must contain tensors, numpy arrays, numbers, dicts or lists; found {kind}')


def _odd_pair(batch):
    other = next(i for i, b in enumerate(batch) if b.shape != batch[0].shape)
    return (0, batch[0]), (other, batch[other])


WorkerInfo = collections.namedtuple('WorkerInfo', 'id num_workers seed dataset')
_worker = threading.local()


def get_worker_info():
    return getattr(_worker, 'info', None)


class DataLoader:
    def __init__(self, dataset, batch_size=1, shuffle=None, sampler=None, batch_sampler=None, num_workers=0, collate_fn=None,
                 pin_memory=False, drop_last=False, timeout=0, worker_init_fn=None, multiprocessing_context=None,
                 generator=None, *, prefetch_factor=None, persistent_workers=False, pin_memory_device='', in_order=True):
        if num_workers < 0:
            raise ValueError('num_workers option should be non-negative; use num_workers=0 to disable multiprocessing.')
        if num_workers == 0 and prefetch_factor is not None:
            raise ValueError('prefetch_factor option could only be specified in multiprocessing.let num_workers > 0 to enable '
                             'multiprocessing, otherwise set prefetch_factor to None.')
        if persistent_workers and num_workers == 0:
            raise ValueError('persistent_workers option needs num_workers > 0')
        cores = os.cpu_count() or 1
        if num_workers > cores:
            warnings.warn(f'This DataLoader will create {num_workers} worker processes in total. Our suggested max number of '
                          f'worker in current system is {cores}, which is smaller than what this DataLoader is going to '
                          'create. Please be aware that excessive worker creation might get DataLoader running slow or even '
                          'freeze, lower the worker number to avoid potential slowness/freeze if necessary.', stacklevel=2)
        self.dataset, self.num_workers, self.pin_memory, self.timeout = dataset, num_workers, pin_memory, timeout
        self.worker_init_fn, self.prefetch_factor, self.persistent_workers = worker_init_fn, prefetch_factor, persistent_workers
        self._iterable = isinstance(dataset, IterableDataset)
        if self._iterable:
            if shuffle not in (False, None):
                raise ValueError('DataLoader with IterableDataset: expected unspecified shuffle option, but got '
                                 f'shuffle={shuffle}')
            if sampler is not None or batch_sampler is not None:
                raise ValueError('DataLoader with IterableDataset: expected unspecified sampler option')
        if sampler is not None and shuffle:
            raise ValueError('sampler option is mutually exclusive with shuffle')
        if batch_sampler is not None:
            if batch_size != 1 or shuffle or sampler is not None or drop_last:
                raise ValueError('batch_sampler option is mutually exclusive with batch_size, shuffle, sampler, and drop_last')
            batch_size, drop_last = None, False
        elif batch_size is None and drop_last:
            raise ValueError('batch_size=None option disables auto-batching and is mutually exclusive with drop_last')
        if sampler is None and not self._iterable:
            sampler = RandomSampler(dataset, generator=generator) if shuffle else SequentialSampler(dataset)
        if batch_size is not None and batch_sampler is None and not self._iterable:
            batch_sampler = BatchSampler(sampler, batch_size, drop_last)
        self.batch_size, self.drop_last, self.sampler, self.batch_sampler = batch_size, drop_last, sampler, batch_sampler
        self.generator = generator
        self.collate_fn = collate_fn or (default_convert if batch_size is None and batch_sampler is None else default_collate)

    def __class_getitem__(cls, item):
        return cls

    def __len__(self):
        if self._iterable:
            n = len(self.dataset)
            if self.batch_size is None:
                return n
            return n // self.batch_size if self.drop_last else math.ceil(n / self.batch_size)
        return len(self.sampler if self.batch_sampler is None else self.batch_sampler)

    def __iter__(self):
        seed = int(torch.empty((), dtype=torch.int64).random_(generator=self.generator).item())
        batches = self._batches(seed)
        if self.pin_memory and torch.cuda.is_available():
            return _Batches(map(_pin, batches), self)
        return _Batches(batches, self)

    def _batches(self, seed):
        fetch = getattr(self.dataset, '__getitems__', None)
        if self._iterable:
            yield from self._stream(seed)
            return
        self._enter(0, seed)
        for index in self.batch_sampler if self.batch_sampler is not None else self.sampler:
            if self.batch_sampler is None:
                yield self.collate_fn(self.dataset[index])
            else:
                yield self.collate_fn(fetch(index) if fetch else [self.dataset[i] for i in index])

    def _enter(self, worker, seed):
        if self.num_workers and self.worker_init_fn is not None:
            self._as(worker, seed)
            try:
                self.worker_init_fn(worker)
            finally:
                _worker.info = None

    def _as(self, worker, seed):
        _worker.info = WorkerInfo(worker, self.num_workers, seed + worker, self.dataset) if self.num_workers else None

    def _stream(self, seed):
        """Every worker walks its own copy of the stream; batches arrive in turns."""
        workers = []
        for w in range(max(self.num_workers, 1)):
            self._enter(w, seed)
            self._as(w, seed)
            workers.append(iter(self.dataset))
            _worker.info = None
        alive = list(enumerate(workers))
        while alive:
            for w, source in list(alive):
                self._as(w, seed)
                try:
                    if self.batch_size is None:
                        batch = list(itertools.islice(source, 1))
                    else:
                        batch = list(itertools.islice(source, self.batch_size))
                finally:
                    _worker.info = None
                if self.batch_size is None:
                    if batch:
                        yield self.collate_fn(batch[0])
                    else:
                        alive.remove((w, source))
                    continue
                if batch and (len(batch) == self.batch_size or not self.drop_last):
                    yield self.collate_fn(batch)
                if len(batch) < self.batch_size:
                    alive.remove((w, source))


class _Batches:
    def __init__(self, source, loader):
        self.source, self.loader = source, loader

    def __iter__(self):
        return self

    def __next__(self):
        return next(self.source)

    def __len__(self):
        return len(self.loader)


def _pin(data):
    if isinstance(data, Tensor):
        return data.pin_memory()
    if isinstance(data, collections.abc.Mapping):
        return {k: _pin(v) for k, v in data.items()}
    if isinstance(data, tuple) and hasattr(data, '_fields'):
        return type(data)(*map(_pin, data))
    if isinstance(data, (list, tuple)):
        return type(data)(map(_pin, data))
    return data


from .distributed import DistributedSampler  # noqa: E402,F401
