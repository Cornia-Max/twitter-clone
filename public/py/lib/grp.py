"""The groups of the machine: everybody has one of their own. Pyodide leaves this module of Unix out."""
import pwd
from collections import namedtuple

struct_group = namedtuple('struct_group', 'gr_name gr_passwd gr_gid gr_mem')


def getgrall():
    return [struct_group(one.pw_name, 'x', one.pw_gid, []) for one in pwd.getpwall()]


def getgrgid(gid):
    for entry in getgrall():
        if entry.gr_gid == gid:
            return entry
    raise KeyError(f'getgrgid(): gid not found: {gid}')


def getgrnam(name):
    for entry in getgrall():
        if entry.gr_name == name:
            return entry
    raise KeyError(f'getgrnam(): name not found: {name!r}')
