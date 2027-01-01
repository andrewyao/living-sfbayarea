"""A map over all cores for work that shares a loaded city: the workers are forked, so nothing is copied out to them."""
import os
from multiprocessing import get_context

CORES = int(os.environ.get('BAKE_JOBS') or min(16, max(4, (os.cpu_count() or 8) - 1)))
_work = None


def _one(k): return _work[0](_work[1][k])


def spread(fn, items):
    """fn of every item, in order."""
    global _work
    _work = fn, list(items)
    try:
        if len(_work[1]) < 2: return [fn(q) for q in _work[1]]
        with get_context('fork').Pool(CORES) as pool: return pool.map(_one, range(len(_work[1])), chunksize=1)
    finally: _work = None
