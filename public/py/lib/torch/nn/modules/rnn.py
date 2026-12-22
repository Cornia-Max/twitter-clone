import math

import torch
from .module import Module
from .. import functional as F, init
from ..parameter import Parameter
from ..utils.rnn import PackedSequence, pack_padded_sequence, pad_packed_sequence


class RNNBase(Module):
    gates = 1

    def __init__(self, input_size, hidden_size, num_layers=1, bias=True, batch_first=False, dropout=0.0, bidirectional=False,
                 proj_size=0, device=None, dtype=None, mode='RNN_TANH'):
        super().__init__()
        self.mode, self.input_size, self.hidden_size, self.num_layers = mode, input_size, hidden_size, num_layers
        self.bias, self.batch_first, self.dropout, self.bidirectional = bias, batch_first, float(dropout), bidirectional
        self.proj_size = proj_size
        if dropout > 0 and num_layers == 1:
            import warnings
            warnings.warn('dropout option adds dropout after all but last recurrent layer, so non-zero dropout expects '
                          f'num_layers greater than 1, but got dropout={dropout} and num_layers={num_layers}', stacklevel=2)
        out = proj_size or hidden_size
        for layer in range(num_layers):
            for tail in ('', '_reverse')[:2 if bidirectional else 1]:
                size = input_size if layer == 0 else out * (2 if bidirectional else 1)
                shapes = {'weight_ih': (self.gates * hidden_size, size), 'weight_hh': (self.gates * hidden_size, out)}
                if bias:
                    shapes.update(bias_ih=(self.gates * hidden_size,), bias_hh=(self.gates * hidden_size,))
                if proj_size:
                    shapes['weight_hr'] = (proj_size, hidden_size)
                for name, shape in shapes.items():
                    setattr(self, f'{name}_l{layer}{tail}', Parameter(torch.empty(*shape, device=device, dtype=dtype)))
        self.reset_parameters()

    def reset_parameters(self):
        bound = 1.0 / math.sqrt(self.hidden_size) if self.hidden_size > 0 else 0
        for weight in self.parameters():
            init.uniform_(weight, -bound, bound)

    def flatten_parameters(self):
        pass

    @property
    def all_weights(self):
        return [[p for name, p in self.named_parameters() if name.endswith(f'_l{layer}{tail}')]
                for layer in range(self.num_layers) for tail in ('', '_reverse')[:2 if self.bidirectional else 1]]

    def _run(self, x, h, layer, tail):
        """One direction of one layer over (T, N, C). Returns outputs and the last state."""
        name = f'_l{layer}{tail}'
        w_ih, w_hh = getattr(self, 'weight_ih' + name), getattr(self, 'weight_hh' + name)
        b_ih = getattr(self, 'bias_ih' + name) if self.bias else None
        b_hh = getattr(self, 'bias_hh' + name) if self.bias else None
        w_hr = getattr(self, 'weight_hr' + name) if self.proj_size else None
        projected = F.linear(x, w_ih, b_ih)
        out = []
        steps = range(x._s[0])
        for t in reversed(steps) if tail else steps:
            h = self.cell(projected[t], h, w_hh, b_hh, w_hr)
            out.append(h[0])
        if tail:
            out.reverse()
        return torch.stack(out), h

    def forward(self, input, hx=None):
        packed = isinstance(input, PackedSequence)
        lengths = None
        if packed:
            source = input
            input, lengths = pad_packed_sequence(input, batch_first=self.batch_first)
        single = input.dim() == 2
        if single:
            input = input.unsqueeze(0 if self.batch_first else 1)
        x = input.transpose(0, 1) if self.batch_first else input
        if x._s[-1] != self.input_size:
            raise RuntimeError(f'input.size(-1) must be equal to input_size. Expected {self.input_size}, got {x._s[-1]}')
        directions = 2 if self.bidirectional else 1
        out_size = self.proj_size or self.hidden_size
        lstm = self.mode == 'LSTM'
        if hx is None:
            h0 = torch.zeros(self.num_layers * directions, x._s[1], out_size, dtype=x.dtype, device=x.device)
            c0 = torch.zeros(self.num_layers * directions, x._s[1], self.hidden_size, dtype=x.dtype, device=x.device)
        else:
            h0, c0 = hx if lstm else (hx, None)
            if single:
                h0, c0 = h0.unsqueeze(1), None if c0 is None else c0.unsqueeze(1)
        want = (self.num_layers * directions, x._s[1], out_size)
        if h0._s != want:
            raise RuntimeError(f'Expected hidden{"[0]" if lstm else ""} size {want}, got {list(h0._s)}')
        last_h, last_c = [], []
        for layer in range(self.num_layers):
            outs = []
            for d in range(directions):
                i = layer * directions + d
                state = (h0[i], c0[i]) if lstm else (h0[i],)
                y, state = self._run(x, state, layer, '_reverse' if d else '')
                if lengths is not None and not d and int(lengths.min()) != x._s[0]:
                    rows = torch.arange(x._s[1])
                    state = (y[lengths - 1, rows], *state[1:])
                outs.append(y)
                last_h.append(state[0])
                if lstm:
                    last_c.append(state[1])
            x = outs[0] if directions == 1 else torch.cat(outs, -1)
            if self.dropout and self.training and layer < self.num_layers - 1:
                x = F.dropout(x, self.dropout)
        hidden = torch.stack(last_h)
        out = x.transpose(0, 1) if self.batch_first else x
        if packed:
            out = pack_padded_sequence(out, lengths, self.batch_first, enforce_sorted=False)
        elif single:
            out, hidden = out.squeeze(0 if self.batch_first else 1), hidden.squeeze(1)
        if not lstm:
            return out, hidden
        cells = torch.stack(last_c)
        return out, (hidden, cells.squeeze(1) if single else cells)

    def extra_repr(self):
        text = f'{self.input_size}, {self.hidden_size}'
        if self.proj_size:
            text += f', proj_size={self.proj_size}'
        if self.num_layers != 1:
            text += f', num_layers={self.num_layers}'
        if not self.bias:
            text += ', bias=False'
        if self.batch_first:
            text += ', batch_first=True'
        if self.dropout:
            text += f', dropout={self.dropout}'
        if self.bidirectional:
            text += ', bidirectional=True'
        return text


def _lstm_cell(projected, state, w_hh, b_hh, w_hr=None):
    h, c = state
    i, f, g, o = (projected + F.linear(h, w_hh, b_hh)).chunk(4, 1)
    c = torch.sigmoid(f) * c + torch.sigmoid(i) * torch.tanh(g)
    h = torch.sigmoid(o) * torch.tanh(c)
    return (h if w_hr is None else F.linear(h, w_hr)), c


def _gru_cell(projected, state, w_hh, b_hh):
    h, = state
    r_x, z_x, n_x = projected.chunk(3, 1)
    r_h, z_h, n_h = F.linear(h, w_hh, b_hh).chunk(3, 1)
    r, z = torch.sigmoid(r_x + r_h), torch.sigmoid(z_x + z_h)
    n = torch.tanh(n_x + r * n_h)
    return ((1 - z) * n + z * h,)


class RNN(RNNBase):
    def __init__(self, input_size, hidden_size, num_layers=1, nonlinearity='tanh', bias=True, batch_first=False, dropout=0.0,
                 bidirectional=False, device=None, dtype=None):
        if nonlinearity not in ('tanh', 'relu'):
            raise ValueError(f"Unknown nonlinearity '{nonlinearity}'. Select from 'tanh' or 'relu'.")
        self_mode = 'RNN_TANH' if nonlinearity == 'tanh' else 'RNN_RELU'
        super().__init__(input_size, hidden_size, num_layers, bias, batch_first, dropout, bidirectional, 0, device, dtype,
                         self_mode)
        self.nonlinearity = nonlinearity

    def cell(self, projected, state, w_hh, b_hh, w_hr):
        y = projected + F.linear(state[0], w_hh, b_hh)
        return (torch.tanh(y) if self.mode == 'RNN_TANH' else F.relu(y),)


class LSTM(RNNBase):
    gates = 4

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs, mode='LSTM')

    def cell(self, projected, state, w_hh, b_hh, w_hr):
        return _lstm_cell(projected, state, w_hh, b_hh, w_hr)


class GRU(RNNBase):
    gates = 3

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs, mode='GRU')

    def cell(self, projected, state, w_hh, b_hh, w_hr):
        return _gru_cell(projected, state, w_hh, b_hh)


class RNNCellBase(Module):
    def __init__(self, input_size, hidden_size, bias, num_chunks, device=None, dtype=None):
        super().__init__()
        self.input_size, self.hidden_size, self.bias = input_size, hidden_size, bias
        self.weight_ih = Parameter(torch.empty(num_chunks * hidden_size, input_size, device=device, dtype=dtype))
        self.weight_hh = Parameter(torch.empty(num_chunks * hidden_size, hidden_size, device=device, dtype=dtype))
        for name in ('bias_ih', 'bias_hh'):
            if bias:
                setattr(self, name, Parameter(torch.empty(num_chunks * hidden_size, device=device, dtype=dtype)))
            else:
                self.register_parameter(name, None)
        bound = 1.0 / math.sqrt(hidden_size) if hidden_size > 0 else 0
        for weight in self.parameters():
            init.uniform_(weight, -bound, bound)

    def extra_repr(self):
        return f'{self.input_size}, {self.hidden_size}' + ('' if self.bias else ', bias=False')

    def _start(self, input, hx, pair=False):
        if hx is None:
            zero = torch.zeros(input._s[0], self.hidden_size, dtype=input.dtype, device=input.device)
            return (zero, zero) if pair else (zero,)
        return tuple(hx) if pair else (hx,)


class RNNCell(RNNCellBase):
    def __init__(self, input_size, hidden_size, bias=True, nonlinearity='tanh', device=None, dtype=None):
        super().__init__(input_size, hidden_size, bias, 1, device, dtype)
        self.nonlinearity = nonlinearity

    def forward(self, input, hx=None):
        h, = self._start(input, hx)
        y = F.linear(input, self.weight_ih, self.bias_ih) + F.linear(h, self.weight_hh, self.bias_hh)
        return torch.tanh(y) if self.nonlinearity == 'tanh' else F.relu(y)


class LSTMCell(RNNCellBase):
    def __init__(self, input_size, hidden_size, bias=True, device=None, dtype=None):
        super().__init__(input_size, hidden_size, bias, 4, device, dtype)

    def forward(self, input, hx=None):
        return _lstm_cell(F.linear(input, self.weight_ih, self.bias_ih), self._start(input, hx, True), self.weight_hh,
                          self.bias_hh)


class GRUCell(RNNCellBase):
    def __init__(self, input_size, hidden_size, bias=True, device=None, dtype=None):
        super().__init__(input_size, hidden_size, bias, 3, device, dtype)

    def forward(self, input, hx=None):
        return _gru_cell(F.linear(input, self.weight_ih, self.bias_ih), self._start(input, hx), self.weight_hh,
                         self.bias_hh)[0]
