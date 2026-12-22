"""The password database of the machine, for the user of this session. Pyodide leaves this module of Unix out."""
import os
from collections import namedtuple

struct_passwd = namedtuple('struct_passwd', 'pw_name pw_passwd pw_uid pw_gid pw_gecos pw_dir pw_shell')


def getpwall():
    root = struct_passwd('root', 'x', 0, 0, 'root', '/root', '/bin/bash')
    user = os.environ.get('USER', 'root')
    if user == 'root':
        return [root]
    home = os.environ.get('HOME', f'/home/{user}')
    return [root, struct_passwd(user, 'x', os.getuid(), os.getuid(), '', home, '/bin/bash')]


def getpwuid(uid):
    for entry in getpwall():
        if entry.pw_uid == uid:
            return entry
    raise KeyError(f'getpwuid(): uid not found: {uid}')


def getpwnam(name):
    for entry in getpwall():
        if entry.pw_name == name:
            return entry
    raise KeyError(f'getpwnam(): name not found: {name!r}')
