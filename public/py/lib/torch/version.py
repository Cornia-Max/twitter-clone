debug = False
hip = None
git_version = 'a5b2e6e4c7f0d3e1b89c4f2a6d7085913ecb24f7'
cuda = None
__version__ = ''


def _read():
    """The build pip lists on this machine; without a machine, the release this package follows."""
    global cuda, __version__
    from . import _sim
    installed = (_sim._mirror.host().get('pip') or {}).get('torch') if _sim._mirror else None
    __version__ = installed or ('2.16.0+cu130' if _sim.machine()['gpus'] else '2.16.0+cpu')
    build = __version__.partition('+')[2]
    if not build and _sim.machine()['gpus']:
        # The wheel on PyPI is a CUDA build and does not say so in its name.
        build = 'cu130'
    build = build.removeprefix('cu')
    cuda = f'{build[:-1]}.{build[-1]}' if build.isdigit() else None


_read()
