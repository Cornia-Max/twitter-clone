"""Runs every snippet of torch-cases.json on our torch and prints what each one printed, as JSON."""
import contextlib
import io
import json
import math
import os
import re
import sys
import tempfile
import warnings

sys.dont_write_bytecode = True
sys.path.insert(0, sys.argv[1])
import numpy  # noqa: E402
import torch  # noqa: E402

warnings.simplefilter('ignore')
NUMBER = re.compile(r'-?\d+\.\d*(?:e[+-]?\d+)?')


def same(expected, printed):
    """Equal text, with numbers compared like floats."""
    if NUMBER.sub('#', expected) != NUMBER.sub('#', printed):
        return False
    pairs = zip(NUMBER.findall(expected), NUMBER.findall(printed))
    return all(abs(float(a) - float(b)) <= 2e-4 + 2e-4 * abs(float(a)) for a, b in pairs)


failures = []
with open(sys.argv[2]) as file:
    cases = json.load(file)
# Some of them save files.
folder = tempfile.TemporaryDirectory()
os.chdir(folder.name)
for case in cases:
    torch.manual_seed(1337)
    out = io.StringIO()
    names = {'torch': torch, 'nn': torch.nn, 'F': torch.nn.functional, 'np': numpy, 'math': math}
    try:
        with contextlib.redirect_stdout(out):
            exec(compile(case['code'], 'case', 'exec'), names)
    except Exception as error:
        out.write(f'!! {type(error).__name__}: {str(error)[:400]}\n')
    if not same(case['printed'], out.getvalue()):
        failures.append({**case, 'got': out.getvalue()})
os.chdir('/')
print(json.dumps({'cases': len(cases), 'failures': failures}))
