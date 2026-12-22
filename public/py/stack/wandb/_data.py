"""Media a run can log. Each writes itself into the folder of the run."""
import json
import os

import numpy as np


class Media:
    _type, _suffix = 'file', '.bin'

    def __init__(self, data_or_path=None, caption=None, **options):
        self._data, self._caption, self._options = data_or_path, caption, options

    def _write(self, path):
        if isinstance(self._data, (str, os.PathLike)) and os.path.exists(self._data):
            with open(self._data, 'rb') as source, open(path, 'wb') as target:
                target.write(source.read())
        else:
            raise ValueError(f'{type(self).__name__} accepts the path of an existing file')

    def _save(self, folder, key, step):
        source = self._data if isinstance(self._data, (str, os.PathLike)) else ''
        suffix = os.path.splitext(source)[1] if source and os.path.exists(source) else self._suffix
        path = f'media/{self._type}/{key}_{step}{suffix}'
        os.makedirs(os.path.join(folder, os.path.dirname(path)), exist_ok=True)
        self._write(os.path.join(folder, path))
        described = {'_type': f'{self._type}-file', 'path': path, 'size': os.path.getsize(os.path.join(folder, path))}
        return described | ({'caption': self._caption} if self._caption else {})


class Image(Media):
    _type, _suffix = 'images', '.png'

    def __init__(self, data_or_path, mode=None, caption=None, **options):
        super().__init__(data_or_path, caption, mode=mode, **options)

    def _write(self, path):
        data = self._data
        if isinstance(data, (str, os.PathLike)):
            return super()._write(path)
        if hasattr(data, 'savefig'):
            return data.savefig(path)
        if not hasattr(data, 'save'):
            from PIL import Image as Picture
            array = np.asarray(data.detach().cpu().numpy() if hasattr(data, 'detach') else data)
            if hasattr(data, 'detach') and array.ndim == 3 and array.shape[0] in (1, 3, 4):
                array = array.transpose(1, 2, 0)
            if array.dtype.kind == 'f':
                array = (array * 255 if array.size and array.max() <= 1 else array).clip(0, 255).astype(np.uint8)
            data = Picture.fromarray(array.squeeze())
        return data.save(path)


class Html(Media):
    _type, _suffix = 'html', '.html'

    def __init__(self, data, inject=True, **options):
        super().__init__(data, **options)

    def _write(self, path):
        text = self._data
        if hasattr(text, 'read'):
            text = text.read()
        elif os.path.exists(text):
            return super()._write(path)
        with open(path, 'w') as file:
            file.write(text)


class Audio(Media):
    _type, _suffix = 'audio', '.wav'


class Video(Media):
    _type, _suffix = 'videos', '.mp4'


class Object3D(Media):
    _type, _suffix = 'object3D', '.json'


class Molecule(Media):
    _type, _suffix = 'molecule', '.pdb'


class Plotly(Media):
    _type, _suffix = 'plotly', '.json'

    def _write(self, path):
        with open(path, 'w') as file:
            file.write(self._data.to_json())


class Graph(Media):
    _type, _suffix = 'graph', '.json'


class Histogram:
    def __init__(self, sequence=None, np_histogram=None, num_bins=64):
        if np_histogram is None:
            values = sequence.detach().cpu().numpy() if hasattr(sequence, 'detach') else sequence
            np_histogram = np.histogram(np.asarray(values, dtype=float).ravel(), bins=min(num_bins, 512))
        self.histogram, self.bins = (np.asarray(part).tolist() for part in np_histogram)

    def _save(self, folder, key, step):
        return {'_type': 'histogram', 'values': self.histogram, 'bins': self.bins}


class Table(Media):
    _type, _suffix = 'table', '.table.json'

    def __init__(self, columns=None, data=None, rows=None, dataframe=None, allow_mixed_types=False, **options):
        super().__init__()
        if dataframe is not None:
            columns, data = list(dataframe.columns), dataframe.values.tolist()
        self.columns = list(columns or ['Input', 'Output', 'Expected'])
        self.data = [list(row) for row in (data if data is not None else rows or [])]

    def add_data(self, *row):
        if len(row) != len(self.columns):
            raise ValueError(f'This table expects {len(self.columns)} columns: {self.columns}, found {len(row)}')
        self.data.append(list(row))

    def add_column(self, name, data):
        for row, value in zip(self.data, data):
            row.append(value)
        self.columns.append(name)

    def get_column(self, name, convert_to=None):
        index = self.columns.index(name)
        values = [row[index] for row in self.data]
        return np.array(values) if convert_to == 'numpy' else values

    def get_dataframe(self):
        import pandas as pd
        return pd.DataFrame(self.data, columns=self.columns)

    def _write(self, path):
        with open(path, 'w') as file:
            json.dump({'columns': self.columns, 'data': self.data}, file, default=str)
