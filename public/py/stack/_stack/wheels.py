"""Packages whose wheels hold compiled code, but whose Python code runs here because _stack provides what was compiled."""
import io
import os
import zipfile

from _stack import net

#: distribution -> folders and files of the wheel that are not needed
PARTS = {'bitsandbytes': ('bitsandbytes/backends/triton', 'bitsandbytes/diagnostics'), 'torchvision': ()}
_BLOCK = 1 << 18


class _Remote(io.RawIOBase):
    """A file on a server, read in parts."""

    def __init__(self, url, size):
        self._url, self._size, self._at, self._blocks = url, size, 0, {}

    def seekable(self):
        return True

    def readable(self):
        return True

    def tell(self):
        return self._at

    def seek(self, offset, whence=os.SEEK_SET):
        self._at = offset + {os.SEEK_SET: 0, os.SEEK_CUR: self._at, os.SEEK_END: self._size}[whence]
        return self._at

    def readinto(self, buffer):
        index = self._at // _BLOCK
        if self._at >= self._size:
            return 0
        if index not in self._blocks:
            start = index * _BLOCK
            end = min(start + _BLOCK, self._size) - 1
            status, _, body = net.fetch(self._url, headers={'range': f'bytes={start}-{end}'})
            if status != 206:
                raise OSError(f'{self._url} answered {status}')
            self._blocks[index] = body
        part = self._blocks[index][self._at % _BLOCK:][:len(buffer)]
        buffer[:len(part)] = part
        self._at += len(part)
        return len(part)


def install(dist, version, where):
    """Unpacks the Python files of a release. False when this package is not one of PARTS."""
    from _mirror import _finder
    skip = PARTS.get(dist)
    # Only its Python files count, whichever Python the rest was built for.
    file = _finder._ask('release', name=dist, version=version, any=1) if skip is not None else None
    if file is None or 'manylinux' not in file['filename']:
        return False
    with zipfile.ZipFile(io.BufferedReader(_Remote(file['url'], file['size']), _BLOCK)) as archive:
        names = [n for n in archive.namelist() if n.endswith(('.py', '.json', 'METADATA', 'entry_points.txt')) and
                 not n.startswith(skip)]
        archive.extractall(where, names)
    return True
