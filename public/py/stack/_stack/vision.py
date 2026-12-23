"""
torchvision: its own Python code. What it has in compiled form is written here with ordinary operators (boxes, regions of
interest) and with Pillow (pictures); the rest says that it is missing.
"""
import io
import sys
import types

import numpy as np

import torch
from _stack import operators

_MODES = {1: 'L', 2: 'LA', 3: 'RGB', 4: 'RGBA'}


def prepare():
    """Runs before the package is imported: the module that would load the shared objects."""
    operators.install()
    for name, function in _KERNELS.items():
        operators.operator(name).kernels['default'] = function
    for name in ('ps_roi_align', 'ps_roi_pool', 'deform_conv2d'):
        operators.operator(f'torchvision::{name}').kernels['default'] = _absent(name)
    for name in ('decode_jpegs_cuda', 'encode_jpegs_cuda'):
        operators.operator(f'image::{name}').kernels['default'] = _absent(name)
    extension = types.ModuleType('torchvision.extension')
    extension._HAS_OPS = True
    extension._has_ops = lambda: True
    extension._assert_has_ops = lambda: None
    extension._load_library = lambda name: True
    extension._check_cuda_version = lambda: -1
    # These describe the operators to the compiler, to autograd and to ONNX. The kernels here are made of torch's own.
    shapes = types.ModuleType('torchvision._meta_registrations')
    gradients = types.ModuleType('torchvision._autograd_registrations')
    onnx = types.ModuleType('torchvision.ops._register_onnx_ops')
    onnx._register_custom_op = lambda: None
    for module in (extension, shapes, gradients, onnx):
        sys.modules[module.__name__] = module


def adjust(torchvision):
    torchvision.extension = sys.modules['torchvision.extension']


def _absent(name):
    def missing(*_, **__):
        raise NotImplementedError(f'[mirrorworld] torchvision.{name} is compiled code that has no counterpart in this browser.')
    return missing


def _new(array, like):
    return torch.from_numpy(np.ascontiguousarray(array)).to(like.device)


# -- boxes ------------------------------------------------------------------------------------------------------------------


def _nms(boxes, scores, iou_threshold):
    if len(boxes) != len(scores):
        raise RuntimeError(f'boxes and scores should have same number of elements in dimension 0, got {len(boxes)} and {len(scores)}')
    x1, y1, x2, y2 = boxes.detach().cpu().numpy().reshape(-1, 4).T
    areas = (x2 - x1) * (y2 - y1)
    order, keep = np.argsort(-scores.detach().cpu().numpy(), kind='stable'), []
    while len(order):
        i, order = order[0], order[1:]
        keep.append(i)
        width = np.minimum(x2[i], x2[order]) - np.maximum(x1[i], x1[order])
        height = np.minimum(y2[i], y2[order]) - np.maximum(y1[i], y1[order])
        shared = width.clip(0) * height.clip(0)
        with np.errstate(divide='ignore', invalid='ignore'):
            order = order[~(shared / (areas[i] + areas[order] - shared) > iou_threshold)]
    return _new(np.array(keep, np.int64), boxes)


def _samples(start, end, cells, size, ratio, aligned):
    """How much each row (or column) of the picture counts in each cell: bilinear, averaged over the samples of the cell."""
    length = end - start if aligned else max(end - start, 1.0)
    count = ratio if ratio > 0 else int(np.ceil(length / cells))
    weights = np.zeros((cells, size), np.float32)
    if count <= 0:
        return weights
    at = start + (np.arange(cells)[:, None] + (np.arange(count) + 0.5) / count) * (length / cells)
    cell = np.broadcast_to(np.arange(cells)[:, None], at.shape)
    inside = (at >= -1) & (at <= size)
    at = at.clip(0)
    low = np.minimum(np.floor(at).astype(np.int64), size - 1)
    rest = np.where(low >= size - 1, 0, at - low)
    np.add.at(weights, (cell[inside], low[inside]), 1 - rest[inside])
    np.add.at(weights, (cell[inside], np.minimum(low + 1, size - 1)[inside]), rest[inside])
    return weights / count


def _touched(weights):
    used = np.flatnonzero(weights.any(0))
    return slice(int(used[0]), int(used[-1]) + 1) if len(used) else slice(0, 1)


def _regions(input, rois):
    if rois.size(1) != 5:
        raise RuntimeError('rois must have shape as Tensor[K, 5]')
    return [(int(number), *box) for number, *box in rois.detach().cpu().double().tolist()]


def _roi_align(input, rois, spatial_scale, pooled_height, pooled_width, sampling_ratio, aligned=False):
    offset, out = 0.5 if aligned else 0.0, []
    for number, *box in _regions(input, rois):
        x1, y1, x2, y2 = (v * spatial_scale - offset for v in box)
        down = _samples(y1, y2, pooled_height, input.size(2), sampling_ratio, aligned)
        along = _samples(x1, x2, pooled_width, input.size(3), sampling_ratio, aligned)
        rows, columns = _touched(down), _touched(along)
        part = input[number][:, rows, columns]
        out.append(_new(down[:, rows], input).to(input.dtype) @ part @ _new(along[:, columns].T, input).to(input.dtype))
    return torch.stack(out) if out else input.new_zeros((0, input.size(1), pooled_height, pooled_width))


def _roi_pool(input, rois, spatial_scale, pooled_height, pooled_width):
    def cells(start, end, count, size):
        length = max(end - start + 1, 1)
        for i in range(count):
            low, high = start + i * length // count, start - (-(i + 1) * length // count)
            yield min(max(low, 0), size), min(max(high, 0), size)

    out = []
    for number, *box in _regions(input, rois):
        # As C rounds: halves away from zero.
        x1, y1, x2, y2 = (int(np.trunc(v * spatial_scale + np.copysign(0.5, v))) for v in box)
        rows = []
        for top, bottom in cells(y1, y2, pooled_height, input.size(2)):
            for left, right in cells(x1, x2, pooled_width, input.size(3)):
                part = input[number][:, top:bottom, left:right].flatten(1)
                rows.append(part.max(1).values if part.size(1) else input.new_zeros(input.size(1)))
        out.append(torch.stack(rows, 1).view(-1, pooled_height, pooled_width))
    return (torch.stack(out) if out else input.new_zeros((0, input.size(1), pooled_height, pooled_width))), None


# -- pictures ---------------------------------------------------------------------------------------------------------------


def _read_file(path):
    with open(path, 'rb') as file:
        return torch.from_numpy(np.frombuffer(file.read(), np.uint8).copy())


def _write_file(path, data):
    with open(path, 'wb') as file:
        file.write(data.cpu().numpy().tobytes())


def _decode(kinds):
    def decode(data, mode=0, apply_exif_orientation=False):
        from PIL import Image, ImageOps, UnidentifiedImageError
        try:
            picture = Image.open(io.BytesIO(data.cpu().numpy().tobytes()), formats=kinds)
        except UnidentifiedImageError:
            raise RuntimeError('Unsupported image file. Only jpeg, png, webp and gif are currently supported.'
                               if len(kinds) > 1 else f'Content is not a valid {kinds[0].lower()} file.') from None
        if picture.format == 'GIF':
            return _decode_gif(data)
        if apply_exif_orientation:
            picture = ImageOps.exif_transpose(picture)
        if picture.mode == 'P' and not mode:
            mode = 4 if 'transparency' in picture.info else 3
        if mode:
            picture = picture.convert(_MODES[mode])
        pixels = np.array(picture)
        return torch.from_numpy(pixels[None] if pixels.ndim == 2 else pixels.transpose(2, 0, 1).copy())
    return decode


def _decode_gif(data):
    from PIL import Image, ImageSequence
    frames = [np.array(frame.convert('RGB')).transpose(2, 0, 1)
              for frame in ImageSequence.Iterator(Image.open(io.BytesIO(data.cpu().numpy().tobytes())))]
    return torch.from_numpy(np.stack(frames) if len(frames) > 1 else frames[0].copy())


def _encode(kind, option):
    def encode(picture, value):
        from PIL import Image
        pixels, out = picture.cpu().numpy(), io.BytesIO()
        Image.fromarray(pixels[0] if len(pixels) == 1 else pixels.transpose(1, 2, 0)).save(out, kind, **{option: value})
        return torch.from_numpy(np.frombuffer(out.getvalue(), np.uint8).copy())
    return encode


_KERNELS = {
    'torchvision::nms': _nms,
    'torchvision::roi_align': _roi_align,
    'torchvision::roi_pool': _roi_pool,
    'torchvision::_cuda_version': lambda: -1,
    'image::read_file': _read_file,
    'image::write_file': _write_file,
    'image::decode_image': _decode(['JPEG', 'PNG', 'GIF', 'WEBP']),
    'image::decode_jpeg': _decode(['JPEG']),
    'image::decode_png': _decode(['PNG']),
    'image::decode_webp': _decode(['WEBP']),
    'image::decode_gif': _decode_gif,
    'image::encode_jpeg': _encode('JPEG', 'quality'),
    'image::encode_png': _encode('PNG', 'compress_level'),
}
