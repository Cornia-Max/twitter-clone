"""The helpers other libraries take from wandb.util."""
import secrets


def generate_id(length=8):
    letters = 'abcdefghijklmnopqrstuvwxyz0123456789'
    return ''.join(secrets.choice(letters) for _ in range(length))


def make_artifact_name_safe(name):
    cleaned = ''.join(c if c.isalnum() or c in '-_.' else '_' for c in name)
    return cleaned if len(cleaned) <= 128 else cleaned[:63] + '..' + cleaned[-63:]


def to_human_size(size, units=None):
    for unit in ('B', 'KB', 'MB', 'GB', 'TB'):
        if size < 1000 or unit == 'TB':
            return f'{size:.1f}{unit}'
        size /= 1000


def json_friendly(value):
    """(what JSON can hold, whether anything changed)"""
    if hasattr(value, 'item') and getattr(value, 'ndim', getattr(value, 'dim', lambda: 1)) in (0,) or \
            hasattr(value, 'numel') and value.numel() == 1:
        return value.item(), True
    if hasattr(value, 'tolist'):
        return value.tolist(), True
    return value, False
