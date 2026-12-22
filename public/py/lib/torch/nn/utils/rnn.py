from collections import namedtuple

import numpy as np

import torch

PackedSequence = namedtuple('PackedSequence', ['data', 'batch_sizes', 'sorted_indices', 'unsorted_indices'],
                            defaults=(None, None))


def pad_sequence(sequences, batch_first=False, padding_value=0.0, padding_side='right'):
    sequences = list(sequences)
    longest = max(s._s[0] for s in sequences)
    out = torch.full((len(sequences), longest, *sequences[0]._s[1:]), padding_value, dtype=sequences[0].dtype,
                     device=sequences[0].device)
    for i, s in enumerate(sequences):
        n = s._s[0]
        out[i, longest - n if padding_side == 'left' else 0:None if padding_side == 'left' else n] = s
    return out if batch_first else out.transpose(0, 1)


def unpad_sequence(padded, lengths, batch_first=False):
    if not batch_first:
        padded = padded.transpose(0, 1)
    return [row[:int(n)] for row, n in zip(padded, lengths)]


def pack_padded_sequence(input, lengths, batch_first=False, enforce_sorted=True):
    lengths = torch.as_tensor(lengths, dtype=torch.int64)
    if enforce_sorted:
        if (lengths[1:] > lengths[:-1]).any():
            raise RuntimeError('`lengths` array must be sorted in decreasing order when `enforce_sorted` is True. You can pass '
                               '`enforce_sorted=False` to pack_padded_sequence and/or pack_sequence to sidestep this '
                               'requirement if you do not need ONNX exportability.')
        order = back = None
    else:
        lengths, order = torch.sort(lengths, descending=True)
        back = torch.argsort(order)
        input = input.index_select(0 if batch_first else 1, order)
    x = input.transpose(0, 1) if batch_first else input
    sizes = (lengths._a[None] > np.arange(int(lengths[0]))[:, None]).sum(1).astype(np.int64)
    return PackedSequence(torch.cat([x[t, :int(n)] for t, n in enumerate(sizes)]), torch.from_numpy(sizes), order, back)


def pack_sequence(sequences, enforce_sorted=True):
    return pack_padded_sequence(pad_sequence(sequences), [len(s) for s in sequences], enforce_sorted=enforce_sorted)


def pad_packed_sequence(sequence, batch_first=False, padding_value=0.0, total_length=None):
    data, sizes, _, back = sequence
    counts = sizes.tolist()
    width = counts[0]
    lengths = torch.from_numpy((sizes._a[:, None] > np.arange(width)[None]).sum(0).astype(np.int64))
    rows, at = [], 0
    for n in counts:
        row = data[at:at + n]
        if n < width:
            row = torch.cat([row, torch.full((width - n, *data._s[1:]), padding_value, dtype=data.dtype, device=data.device)])
        rows.append(row)
        at += n
    for _ in range((total_length or len(counts)) - len(counts)):
        rows.append(torch.full((width, *data._s[1:]), padding_value, dtype=data.dtype, device=data.device))
    out = torch.stack(rows)
    if back is not None:
        out, lengths = out.index_select(1, back), lengths[back]
    return out.transpose(0, 1) if batch_first else out, lengths
