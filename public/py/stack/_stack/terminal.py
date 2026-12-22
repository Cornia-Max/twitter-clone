"""tqdm asks the terminal for its width with an ioctl, which this Python does not have."""
import os


def _screen_shape(fp):
    try:
        if fp.isatty():
            size = os.get_terminal_size(fp.fileno())
            return size.columns, size.lines
    except (OSError, ValueError, AttributeError):
        pass
    return None, None


def adjust(module):
    module._screen_shape_linux = _screen_shape
