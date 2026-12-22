"""transformers on the torch of this browser."""
import functools
import math

from _stack import unknown


def adjust(module):
    {'hub_kernels': _kernels, 'trainer': _trainer, 'trainer_callback': _callback}[module.__name__.rpartition('.')[2]](module)


def _kernels(module):
    # Kernels on the Hub are compiled for a real GPU. The Python code of the model gives the same results.
    module._kernels_enabled = lambda: False


def _trainer(module):
    Trainer = module.Trainer
    train, loop = Trainer.train, Trainer.evaluation_loop

    @functools.wraps(train)
    def train_reporting(self, *args, **kwargs):
        with unknown.reported():
            return train(self, *args, **kwargs)

    @functools.wraps(loop)
    def evaluate_reporting(self, dataloader, description, prediction_loss_only=None, ignore_keys=None,
                           metric_key_prefix='eval'):
        only = prediction_loss_only if prediction_loss_only is not None else self.args.prediction_loss_only
        with unknown.reported(arrays=bool(only) and self.compute_metrics is None):
            output = loop(self, dataloader, description, prediction_loss_only, ignore_keys, metric_key_prefix)
        if output.metrics and unknown.is_unknown(self.model):
            for name, value in output.metrics.items():
                if isinstance(value, float) and math.isnan(value):
                    output.metrics[name] = unknown.NotComputed()
        return output
    Trainer.train, Trainer.evaluation_loop = train_reporting, evaluate_reporting


def _callback(module):
    State = module.TrainerState
    save = State.save_to_json

    @functools.wraps(save)
    def save_to_json(self, json_path):
        history = self.log_history, self.best_metric
        self.log_history, self.best_metric = unknown.plain(history[0]), unknown.plain(history[1])
        try:
            return save(self, json_path)
        finally:
            self.log_history, self.best_metric = history
    State.save_to_json = save_to_json

