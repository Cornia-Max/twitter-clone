"""torch.utils.tensorboard: writes event files that TensorBoard reads, with the protocol buffers of the tensorboard package."""
import io
import os
import socket
import sys
import time
import types

import numpy as np


def adjust(module):
    ours = types.ModuleType('tensorboard.torch')
    ours.FileWriter, ours.SummaryWriter = FileWriter, SummaryWriter
    sys.modules[ours.__name__] = module.torch = ours


def _array(value):
    value = value.detach().cpu().float().numpy() if hasattr(value, 'detach') else np.asarray(value)
    return value


def _number(value):
    value = value.item() if hasattr(value, 'item') else value
    return float(value)


class FileWriter:
    """One event file. It is written at once: there is no second thread that could."""
    _count = 0

    def __init__(self, log_dir, max_queue=10, flush_secs=120, filename_suffix=''):
        from tensorboard.compat.proto import event_pb2
        from tensorboard.summary.writer.record_writer import RecordWriter
        self._log_dir = str(log_dir)
        os.makedirs(self._log_dir, exist_ok=True)
        name = f'events.out.tfevents.{int(time.time()):010d}.{socket.gethostname()}.{os.getpid()}.{FileWriter._count}'
        FileWriter._count += 1
        self._records = RecordWriter(open(os.path.join(self._log_dir, name + filename_suffix), 'wb'))
        self._event = event_pb2.Event
        self.add_event(self._event(file_version='brain.Event:2'))
        self.flush()

    def get_logdir(self):
        return self._log_dir

    def add_event(self, event, step=None, walltime=None):
        event.wall_time = time.time() if walltime is None else walltime
        if step is not None:
            event.step = int(step)
        self._records.write(event.SerializeToString())

    def add_summary(self, summary, global_step=None, walltime=None):
        self.add_event(self._event(summary=summary), global_step, walltime)

    def flush(self):
        self._records.flush()

    def close(self):
        self._records.close()


class SummaryWriter:
    def __init__(self, log_dir=None, comment='', purge_step=None, max_queue=10, flush_secs=120, filename_suffix=''):
        if not log_dir:
            log_dir = os.path.join('runs', time.strftime('%b%d_%H-%M-%S') + '_' + socket.gethostname() + comment)
        self.log_dir, self.purge_step, self.filename_suffix = str(log_dir), purge_step, filename_suffix
        self.file_writer, self.all_writers = None, {}
        self._get_file_writer()

    def _get_file_writer(self):
        if self.file_writer is None:
            self.file_writer = FileWriter(self.log_dir, filename_suffix=self.filename_suffix)
            self.all_writers = {self.log_dir: self.file_writer}
        return self.file_writer

    def get_logdir(self):
        return self.log_dir

    def _add(self, step, walltime, tag, **value):
        from tensorboard.compat.proto import summary_pb2
        self._get_file_writer().add_summary(summary_pb2.Summary(value=[summary_pb2.Summary.Value(tag=tag, **value)]), step,
                                            walltime)

    def add_scalar(self, tag, scalar_value, global_step=None, walltime=None, new_style=False, double_precision=False):
        self._add(global_step, walltime, tag, simple_value=_number(scalar_value))

    def add_scalars(self, main_tag, tag_scalar_dict, global_step=None, walltime=None):
        for tag, value in tag_scalar_dict.items():
            folder = f'{self.log_dir}/{main_tag.replace("/", "_")}_{tag}'
            if folder not in self.all_writers:
                self.all_writers[folder] = FileWriter(folder, filename_suffix=self.filename_suffix)
            from tensorboard.compat.proto import summary_pb2
            found = summary_pb2.Summary.Value(tag=main_tag, simple_value=_number(value))
            self.all_writers[folder].add_summary(summary_pb2.Summary(value=[found]), global_step, walltime)

    def add_histogram(self, tag, values, global_step=None, bins='tensorflow', walltime=None, max_bins=None):
        from tensorboard.compat.proto import summary_pb2
        values = _array(values).astype(float).ravel()
        if not values.size:
            raise ValueError('The input has no element.')
        if bins == 'tensorflow':
            steps = 1e-12 * 1.1 ** np.arange(774)
            bins = np.concatenate([-steps[::-1], [0], steps])
        counts, limits = np.histogram(values, bins=bins)
        kept = np.flatnonzero(counts)
        first, last = max(kept[0] - 1, 0), kept[-1] + 1
        self._add(global_step, walltime, tag, histo=summary_pb2.HistogramProto(
            min=values.min(), max=values.max(), num=values.size, sum=values.sum(), sum_squares=float(values @ values),
            bucket_limit=limits[first + 1:last + 1].tolist(), bucket=counts[first:last].tolist()))

    def add_image(self, tag, img_tensor, global_step=None, walltime=None, dataformats='CHW'):
        from PIL import Image
        from tensorboard.compat.proto import summary_pb2
        picture = _array(img_tensor)
        scale = 1 if getattr(img_tensor, 'dtype', None) in (np.uint8, sys.modules['torch'].uint8) else 255
        order = [dataformats.upper().index(c) for c in 'HWC' if c in dataformats.upper()]
        picture = (picture.transpose(order) * scale).clip(0, 255).astype(np.uint8)
        out = io.BytesIO()
        Image.fromarray(picture.squeeze(-1) if picture.ndim == 3 and picture.shape[-1] == 1 else picture).save(out, 'PNG')
        self._add(global_step, walltime, tag, image=summary_pb2.Summary.Image(
            height=picture.shape[0], width=picture.shape[1], colorspace=picture.shape[2] if picture.ndim == 3 else 1,
            encoded_image_string=out.getvalue()))

    def add_images(self, tag, img_tensor, global_step=None, walltime=None, dataformats='NCHW'):
        for i, picture in enumerate(img_tensor):
            self.add_image(f'{tag}/{i}', picture, global_step, walltime, dataformats.upper().replace('N', ''))

    def add_figure(self, tag, figure, global_step=None, close=True, walltime=None):
        for i, one in enumerate(figure if isinstance(figure, list) else [figure]):
            one.canvas.draw()
            pixels = np.asarray(one.canvas.buffer_rgba())[..., :3]
            self.add_image(tag if not isinstance(figure, list) else f'{tag}/{i}', pixels, global_step, walltime, 'HWC')
            if close:
                import matplotlib.pyplot as plt
                plt.close(one)

    def add_text(self, tag, text_string, global_step=None, walltime=None):
        from tensorboard.compat.proto import summary_pb2, tensor_pb2, tensor_shape_pb2
        from tensorboard.plugins.text.plugin_data_pb2 import TextPluginData
        about = summary_pb2.SummaryMetadata(plugin_data=summary_pb2.SummaryMetadata.PluginData(
            plugin_name='text', content=TextPluginData(version=0).SerializeToString()))
        shape = tensor_shape_pb2.TensorShapeProto(dim=[tensor_shape_pb2.TensorShapeProto.Dim(size=1)])
        self._add(global_step, walltime, tag + '/text_summary', metadata=about, tensor=tensor_pb2.TensorProto(
            dtype='DT_STRING', string_val=[str(text_string).encode()], tensor_shape=shape))

    def add_hparams(self, hparam_dict, metric_dict, hparam_domain_discrete=None, run_name=None, global_step=None):
        from tensorboard.plugins.hparams import summary_v2 as api
        if not isinstance(hparam_dict, dict) or not isinstance(metric_dict, dict):
            raise TypeError('hparam_dict and metric_dict should be dictionary.')
        with SummaryWriter(os.path.join(self.log_dir, run_name or str(time.time()))) as writer:
            plain = {k: v if isinstance(v, (bool, int, float, str)) else str(v) for k, v in hparam_dict.items()}
            writer.file_writer.add_summary(api.hparams_config_pb(
                hparams=[api.HParam(name) for name in plain], metrics=[api.Metric(name) for name in metric_dict]))
            writer.file_writer.add_summary(api.hparams_pb(plain))
            for name, value in metric_dict.items():
                writer.add_scalar(name, value, global_step)

    def add_graph(self, model, input_to_model=None, verbose=False, use_strict_trace=True):
        print('[mirrorworld] Graphs are traced by the compiler of PyTorch, which this torch does not have: none was written.',
              file=sys.stderr)

    def flush(self):
        for writer in self.all_writers.values():
            writer.flush()

    def close(self):
        for writer in self.all_writers.values():
            writer.flush()
            writer.close()
        self.file_writer, self.all_writers = None, {}

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.close()
