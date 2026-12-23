import os
import re


def _get_torch_home():
    cache = os.environ.get('XDG_CACHE_HOME', '~/.cache')
    return os.path.expanduser(os.environ.get('TORCH_HOME', os.path.join(cache, 'torch')))


def get_dir():
    return os.path.join(_get_torch_home(), 'hub')


def download_url_to_file(url, dst, hash_prefix=None, progress=True):
    import hashlib
    import urllib.request
    from tqdm import tqdm
    digest = hashlib.sha256()
    with urllib.request.urlopen(url) as r, open(dst + '.partial', 'wb') as f:
        size = r.headers.get('Content-Length')
        with tqdm(total=int(size) if size else None, disable=not progress, unit='B', unit_scale=True, unit_divisor=1024) as bar:
            while chunk := r.read(1 << 17):
                f.write(chunk)
                digest.update(chunk)
                bar.update(len(chunk))
    if hash_prefix and not digest.hexdigest().startswith(hash_prefix):
        os.remove(dst + '.partial')
        raise RuntimeError(f'invalid hash value (expected "{hash_prefix}", got "{digest.hexdigest()}")')
    os.replace(dst + '.partial', dst)


def load_state_dict_from_url(url, model_dir=None, map_location=None, progress=True, check_hash=False, file_name=None,
                             weights_only=False):
    import sys
    from ._serialize import load
    folder = model_dir or os.path.join(get_dir(), 'checkpoints')
    os.makedirs(folder, exist_ok=True)
    path = os.path.join(folder, file_name or os.path.basename(url.split('?')[0]))
    if not os.path.exists(path):
        sys.stderr.write(f'Downloading: "{url}" to {path}\n')
        found = re.search(r'-([a-f0-9]*)\.', os.path.basename(path)) if check_hash else None
        download_url_to_file(url, path, found and found[1], progress)
    return load(path, map_location, weights_only=weights_only)
