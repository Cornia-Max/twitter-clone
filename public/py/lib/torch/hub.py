import os


def get_dir():
    return os.path.join(os.environ.get('TORCH_HOME', os.path.expanduser('~/.cache/torch')), 'hub')


def download_url_to_file(url, dst, hash_prefix=None, progress=True):
    import urllib.request
    with urllib.request.urlopen(url) as r, open(dst, 'wb') as f:
        f.write(r.read())


def load_state_dict_from_url(url, model_dir=None, map_location=None, progress=True, check_hash=False, file_name=None,
                             weights_only=False):
    import sys
    from ._serialize import load
    folder = model_dir or os.path.join(get_dir(), 'checkpoints')
    os.makedirs(folder, exist_ok=True)
    path = os.path.join(folder, file_name or os.path.basename(url.split('?')[0]))
    if not os.path.exists(path):
        sys.stderr.write(f'Downloading: "{url}" to {path}\n')
        download_url_to_file(url, path)
    return load(path, map_location, weights_only=weights_only)
