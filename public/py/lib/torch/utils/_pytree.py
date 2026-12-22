"""Nested containers of tensors."""
from collections import OrderedDict, namedtuple

TreeSpec = namedtuple('TreeSpec', 'type context children_specs')


def tree_flatten(tree, is_leaf=None):
    if is_leaf is None or not is_leaf(tree):
        kind = type(tree)
        if kind in (dict, OrderedDict):
            context, children = list(tree), list(tree.values())
        elif isinstance(tree, tuple) and hasattr(tree, '_fields') or kind in (list, tuple):
            context, children = None, list(tree)
        else:
            return [tree], TreeSpec(None, None, [])
        leaves, specs = [], []
        for child in children:
            part, spec = tree_flatten(child, is_leaf)
            leaves += part
            specs.append(spec)
        return leaves, TreeSpec(kind, context, specs)
    return [tree], TreeSpec(None, None, [])


def tree_unflatten(leaves, treespec):
    leaves = iter(leaves)

    def build(spec):
        if spec.type is None:
            return next(leaves)
        children = [build(s) for s in spec.children_specs]
        if spec.context is not None:
            return spec.type(zip(spec.context, children))
        return spec.type(*children) if hasattr(spec.type, '_fields') else spec.type(children)
    return build(treespec)


def tree_leaves(tree, is_leaf=None):
    return tree_flatten(tree, is_leaf)[0]


def tree_map(func, tree, *rests, is_leaf=None):
    leaves, spec = tree_flatten(tree, is_leaf)
    others = [tree_leaves(r, is_leaf) for r in rests]
    return tree_unflatten([func(*args) for args in zip(leaves, *others)], spec)


def tree_map_only(kind, func, tree, is_leaf=None):
    return tree_map(lambda x: func(x) if isinstance(x, kind) else x, tree, is_leaf=is_leaf)


def tree_any(pred, tree, is_leaf=None):
    return any(pred(x) for x in tree_leaves(tree, is_leaf))


def tree_all(pred, tree, is_leaf=None):
    return all(pred(x) for x in tree_leaves(tree, is_leaf))
