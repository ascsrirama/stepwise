"""
Plumbing that runs inside Pyodide. You don't need to edit this file.

Each algorithm in src/algorithms/*.py gets a Tracker as its array. The tracker
records every comparison, swap and write so the 3D scene can replay them.
"""

import importlib
import json
import traceback

ALGORITHM_DIR = "/algorithms"
MAX_STEPS = 1_000_000


class _HeldInt(int):
    pass


class _HeldFloat(float):
    pass


def _hold(value, ref):
    """A number that remembers which buffer slot it came from, so writing it back can animate."""
    held = (_HeldFloat if isinstance(value, float) else _HeldInt)(value)
    held._ref = ref
    return held


def _ref_of(value):
    return getattr(value, "_ref", None)


def _plain(value):
    return float(value) if isinstance(value, float) else int(value)


class Buffer:
    """One half handed back by a.join(): values waiting on the level below to be merged.

    It works like a read-only list: len(buf), buf[i], iterating. Reads are free.
    Writing an item back with a[k] = buf[i] flies that bar up into slot k.
    """

    def __init__(self, buffer_id, values):
        self._id = buffer_id
        self._values = list(values)

    def __len__(self):
        return len(self._values)

    def __getitem__(self, i):
        if isinstance(i, slice):
            return [self[k] for k in range(*i.indices(len(self)))]
        n = len(self._values)
        if not isinstance(i, int) or not -n <= i < n:
            raise IndexError(f"index {i!r} out of range for buffer of length {n}")
        i %= n
        return _hold(self._values[i], (self._id, i))

    def __iter__(self):
        return (self[k] for k in range(len(self)))

    def __repr__(self):
        return f"Buffer({self._values})"


class Tracker:
    """The array your algorithm sorts. It acts like a list, but it records what you do to it.

    Recorded (the 3D scene acts these out):
        a.compare(x, y)        -> negative / 0 / positive, like x - y. Each of x and y is
                                  a slot index, or an item from a buffer (buf[i]).
        a.less(x, y)           -> True if x < y (same arguments as compare)
        a.compare_to(i, value) -> compare a slot to a value you're holding (a key, a pivot)
        a.swap(i, j)
        a[i] = value           (or a.write(i, value)). If value is buf[k], that bar flies up into slot i.
        a.split(lo, mid, hi)   -> a[lo:mid] and a[mid:hi] drop one level and move apart
        a.join(lo, mid, hi)    -> undo the matching split: returns (left, right) Buffers and
                                  leaves a[lo:hi] empty one level up, ready to be refilled
        a.mark_sorted(i, ...)  -> optional: shows those slots as final

    Using split/join switches the scene from the drones to the levels view.

    Not recorded (free):
        len(a), a[i]
    """

    def __init__(self, data):
        self._data = list(data)
        self._sorted = [False] * len(self._data)
        self._held = set()
        self._splits = []
        self._next_buffer = 0
        self.steps = []

    def __len__(self):
        return len(self._data)

    def __getitem__(self, i):
        return self._data[self._index(i)]

    def __setitem__(self, i, value):
        self.write(i, value)

    def __iter__(self):
        return iter(list(self._data))

    def __repr__(self):
        return f"Tracker({self._data})"

    def compare(self, x, y):
        (rx, vx), (ry, vy) = self._operand(x), self._operand(y)
        self._record({"kind": "compare", "refs": [r for r in (rx, ry) if r is not None]})
        return vx - vy

    def less(self, x, y):
        return self.compare(x, y) < 0

    def compare_to(self, i, value):
        i = self._index(i)
        refs = [i]
        ref = _ref_of(value)
        if ref in self._held:
            refs.append({"buffer": ref[0], "index": ref[1]})
        self._record({"kind": "compare", "refs": refs})
        return self._data[i] - value

    def swap(self, i, j):
        i, j = self._index(i), self._index(j)
        if i == j:
            return
        self._record({"kind": "swap", "i": i, "j": j})
        self._data[i], self._data[j] = self._data[j], self._data[i]

    def write(self, i, value):
        i = self._index(i)
        if not isinstance(value, (int, float)) or isinstance(value, bool):
            raise TypeError(f"a[{i}] = {value!r}: value must be a number")
        step = {"kind": "write", "i": i, "value": _plain(value), "prev": self._data[i]}
        ref = _ref_of(value)
        if ref in self._held:
            self._held.discard(ref)
            step["src"] = {"buffer": ref[0], "index": ref[1]}
        self._record(step)
        self._data[i] = _plain(value)

    def split(self, lo, mid, hi):
        """Split a[lo:hi] at mid. Both halves drop one level and move apart."""
        self._check_range("split", lo, mid, hi)
        self._splits.append((lo, mid, hi))
        self._record({"kind": "split", "lo": lo, "mid": mid, "hi": hi})

    def join(self, lo, mid, hi):
        """Undo the most recent split. Returns (left, right) Buffers holding a[lo:mid] and a[mid:hi].

        a[lo:hi] is then empty, one level up, and should be refilled with a[k] = left[i] / right[j].
        """
        self._check_range("join", lo, mid, hi)
        if not self._splits or self._splits[-1] != (lo, mid, hi):
            last = f"split{self._splits[-1]}" if self._splits else "no split"
            raise ValueError(f"join({lo}, {mid}, {hi}) doesn't match the most recent split ({last})")
        self._splits.pop()
        left_id, right_id = self._next_buffer, self._next_buffer + 1
        self._next_buffer += 2
        values = self._data[lo:hi]
        self._record({"kind": "join", "lo": lo, "mid": mid, "hi": hi, "left": left_id, "right": right_id, "values": values})
        self._held.update((left_id, k) for k in range(mid - lo))
        self._held.update((right_id, k) for k in range(hi - mid))
        return Buffer(left_id, values[: mid - lo]), Buffer(right_id, values[mid - lo :])

    def mark_sorted(self, *indices):
        fresh = []
        for i in indices:
            i = self._index(i)
            if not self._sorted[i]:
                self._sorted[i] = True
                fresh.append(i)
        if fresh:
            self._record({"kind": "sorted", "indices": fresh})

    def _operand(self, x):
        """A compare argument is a buffer item (waiting to be merged) or a slot index."""
        ref = _ref_of(x)
        if ref is not None:
            held = {"buffer": ref[0], "index": ref[1]} if ref in self._held else None
            return held, _plain(x)
        i = self._index(x)
        return i, self._data[i]

    def _check_range(self, name, lo, mid, hi):
        n = len(self._data)
        if not all(isinstance(v, int) and not isinstance(v, bool) for v in (lo, mid, hi)) or not 0 <= lo < mid < hi <= n:
            raise IndexError(f"{name}({lo!r}, {mid!r}, {hi!r}): need 0 <= lo < mid < hi <= {n}")

    def _index(self, i):
        if not isinstance(i, int) or isinstance(i, bool):
            raise TypeError(f"index must be an int, got {i!r}")
        n = len(self._data)
        if not -n <= i < n:
            raise IndexError(f"index {i} out of range for array of length {n}")
        return i % n

    def _record(self, step):
        if len(self.steps) >= MAX_STEPS:
            raise RuntimeError(f"stopped after {MAX_STEPS:,} steps. Is there an infinite loop?")
        self.steps.append(step)


def describe(name):
    """Read an algorithm module's metadata for the UI."""
    module = importlib.import_module(name)
    if not callable(getattr(module, "sort", None)):
        raise AttributeError(f"{name}.py needs a function sort(a). That's what the visualizer calls.")
    complexity = getattr(module, "COMPLEXITY", {})
    return json.dumps({
        "id": name,
        "name": getattr(module, "NAME", name.replace("_", " ").title()),
        "description": getattr(module, "DESCRIPTION", ""),
        "complexity": {key: str(complexity.get(key, "?")) for key in ("best", "average", "worst", "space")},
        "stable": bool(getattr(module, "STABLE", False)),
        "view": getattr(module, "VIEW", None),
    })


def record(name, input_json):
    """Run an algorithm on a copy of the input and return the steps it took, as JSON."""
    module = importlib.import_module(name)
    data = json.loads(input_json)
    tracker = Tracker(data)
    try:
        module.sort(tracker)
    except Exception as exc:
        # Show only the frames from the user's own file, not this plumbing.
        frames = [f for f in traceback.extract_tb(exc.__traceback__) if f.filename.startswith(ALGORITHM_DIR)]
        message = "".join(traceback.format_list(frames) + traceback.format_exception_only(exc))
        return json.dumps({"error": message.replace(ALGORITHM_DIR + "/", "")})

    warning = None
    if tracker._splits:
        warning = f"{len(tracker._splits)} split(s) were never joined. Every a.split() needs a matching a.join()."
    elif tracker._data != sorted(data):
        warning = "The array isn't sorted after sort() finished. Check your algorithm."
    tracker.mark_sorted(*range(len(tracker)))
    return json.dumps({"steps": tracker.steps, "warning": warning})
