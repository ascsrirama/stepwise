"""
Plumbing that runs inside Pyodide. You don't need to edit this file.

Each algorithm in src/algorithms/*.py gets a Tracker as its array (sorts), a Grid or a
Graph (searches) or a Line (data structures). These record every comparison, swap, write,
push and pop so the 3D scene can replay them.
"""

import collections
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

    Using split/join switches the scene from the plain row to the levels view.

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


class Grid:
    """The maze a search algorithm explores. Cells are (row, col) tuples.

    Free to read:
        g.start, g.goal, g.rows, g.cols
        g.is_open(cell)       -> True if the cell isn't a wall
        g.neighbors(cell)     -> the open cells up, down, left and right of it
        g.path_from(came_from) -> the route from start to goal, given a dict of cell -> previous cell

    Recorded (the scene acts these out):
        g.discover(cell)      -> the cell joins the frontier (seen, not explored yet)
        g.visit(cell)         -> the search explores the cell; the rover drives there

    search(g) returns the path as a list of cells from start to goal, or None.
    """

    def __init__(self, walls, start, goal):
        self._walls = walls
        self.rows = len(walls)
        self.cols = len(walls[0]) if walls else 0
        self.start = tuple(start)
        self.goal = tuple(goal)
        self._frontier = set()
        self._visited = set()
        self.steps = []

    def is_open(self, cell):
        r, c = cell
        return 0 <= r < self.rows and 0 <= c < self.cols and self._walls[r][c] == 0

    def neighbors(self, cell):
        r, c = cell
        return [n for n in ((r - 1, c), (r + 1, c), (r, c - 1), (r, c + 1)) if self.is_open(n)]

    def discover(self, cell):
        cell = self._cell(cell)
        if cell in self._frontier or cell in self._visited:
            return
        self._frontier.add(cell)
        self._record({"kind": "discover", "cell": list(cell)})

    def visit(self, cell):
        cell = self._cell(cell)
        self._frontier.discard(cell)
        self._visited.add(cell)
        self._record({"kind": "visit", "cell": list(cell)})

    def path_from(self, came_from):
        path, cell = [], self.goal
        while cell is not None:
            path.append(cell)
            cell = came_from.get(cell)
        return path[::-1]

    def _cell(self, cell):
        cell = tuple(cell)
        if len(cell) != 2 or not self.is_open(cell):
            raise ValueError(f"{cell!r} isn't an open cell in the maze")
        return cell

    def _record(self, step):
        if len(self.steps) >= MAX_STEPS:
            raise RuntimeError(f"stopped after {MAX_STEPS:,} steps. Is there an infinite loop?")
        self.steps.append(step)


class Graph:
    """A graph a search algorithm explores. Nodes are numbers 0..n-1 (drawn as A, B, C, ...).

    It has the same interface as Grid, so one search(g) works on both:
        g.start, g.goal
        g.neighbors(node)      -> the nodes one edge away. In a directed graph (g.directed),
                                  only along edges leading out of node.
        g.path_from(came_from) -> the route from start to goal, given a dict of node -> previous node
        g.discover(node)       -> recorded: the node turns grey (found, waiting in the frontier)
        g.visit(node)          -> recorded: the node is explored and turns black
    """

    def __init__(self, n, edges, directed, start, goal):
        self.n = n
        self.directed = bool(directed)
        self._adj = {node: [] for node in range(n)}
        for a, b in edges:
            self._adj[a].append(b)
            if not self.directed:
                self._adj[b].append(a)
        for out in self._adj.values():
            out.sort()
        self.start = start
        self.goal = goal
        self._frontier = set()
        self._visited = set()
        self.steps = []

    def neighbors(self, node):
        return list(self._adj[self._node(node)])

    def has_edge(self, a, b):
        return b in self._adj.get(a, ())

    def discover(self, node):
        node = self._node(node)
        if node in self._frontier or node in self._visited:
            return
        self._frontier.add(node)
        self._record({"kind": "discover", "cell": [node, -1]})

    def visit(self, node):
        node = self._node(node)
        self._frontier.discard(node)
        self._visited.add(node)
        self._record({"kind": "visit", "cell": [node, -1]})

    def path_from(self, came_from):
        path, node = [], self.goal
        while node is not None:
            path.append(node)
            node = came_from.get(node)
        return path[::-1]

    def _node(self, node):
        if not isinstance(node, int) or isinstance(node, bool) or not 0 <= node < self.n:
            raise ValueError(f"{node!r} isn't a node in the graph")
        return node

    def _record(self, step):
        if len(self.steps) >= MAX_STEPS:
            raise RuntimeError(f"stopped after {MAX_STEPS:,} steps. Is there an infinite loop?")
        self.steps.append(step)


class Line:
    """The row of values a data structure is built on, open at both ends.

    Recorded (the 3D scene acts these out):
        line.push_back(value)  -> add a value at the back end
        line.pop_back()        -> remove and return the value at the back end
        line.pop_front()       -> remove and return the value at the front end
        line.peek_back()       -> return the back value without removing it
        line.peek_front()      -> return the front value without removing it

    Free: len(line)

    run(line, values) builds its structure on the line and puts it through its paces.
    """

    def __init__(self):
        self._items = collections.deque()
        self.steps = []

    def __len__(self):
        return len(self._items)

    def __repr__(self):
        return f"Line({list(self._items)})"

    def push_back(self, value):
        if not isinstance(value, (int, float)) or isinstance(value, bool):
            raise TypeError(f"push_back({value!r}): value must be a number")
        self._record({"kind": "push", "value": _plain(value)})
        self._items.append(_plain(value))

    def pop_back(self):
        return self._take("back")

    def pop_front(self):
        return self._take("front")

    def peek_back(self):
        return self._peek("back")

    def peek_front(self):
        return self._peek("front")

    def _take(self, end):
        if not self._items:
            raise IndexError(f"pop_{end}() from an empty line")
        value = self._items.pop() if end == "back" else self._items.popleft()
        self._record({"kind": "pop", "end": end, "value": value})
        return value

    def _peek(self, end):
        if not self._items:
            raise IndexError(f"peek_{end}() on an empty line")
        value = self._items[-1] if end == "back" else self._items[0]
        self._record({"kind": "peek", "end": end, "value": value})
        return value

    def _record(self, step):
        if len(self.steps) >= MAX_STEPS:
            raise RuntimeError(f"stopped after {MAX_STEPS:,} steps. Is there an infinite loop?")
        self.steps.append(step)


def _user_error(exc):
    """Format an exception showing only the frames from the user's own file, not this plumbing."""
    frames = [f for f in traceback.extract_tb(exc.__traceback__) if f.filename.startswith(ALGORITHM_DIR)]
    message = "".join(traceback.format_list(frames) + traceback.format_exception_only(exc))
    return json.dumps({"error": message.replace(ALGORITHM_DIR + "/", "")})


def describe(name):
    """Read an algorithm module's metadata for the UI."""
    module = importlib.import_module(name)
    is_search = callable(getattr(module, "search", None))
    is_structure = callable(getattr(module, "run", None))
    if not is_search and not is_structure and not callable(getattr(module, "sort", None)):
        raise AttributeError(
            f"{name}.py needs a function sort(a), search(g) or run(line, values). That's what the visualizer calls."
        )
    complexity = getattr(module, "COMPLEXITY", {})
    keys = ("best", "average", "worst", "space")
    labels = None
    if is_structure:
        # Data structures list their own operations, e.g. {"push": ..., "pop": ..., "peek": ..., "space": ...}.
        ops = list(complexity)[:4]
        labels = [op.title() for op in ops]
        complexity = dict(zip(keys, (complexity[op] for op in ops)))
    return json.dumps({
        "id": name,
        "name": getattr(module, "NAME", name.replace("_", " ").title()),
        "description": getattr(module, "DESCRIPTION", ""),
        "complexity": {key: str(complexity.get(key, "?")) for key in keys},
        "labels": labels,
        "stable": bool(getattr(module, "STABLE", False)),
        "view": getattr(module, "VIEW", None),
        "category": "search" if is_search else "structure" if is_structure else "sorting",
        "shortest": bool(getattr(module, "SHORTEST", False)),
    })


def record(name, input_json):
    """Run an algorithm on a copy of the input and return the steps it took, as JSON."""
    module = importlib.import_module(name)
    data = json.loads(input_json)
    if callable(getattr(module, "search", None)):
        return _record_search(module, data)
    if callable(getattr(module, "run", None)):
        return _record_structure(module, data)

    tracker = Tracker(data)
    try:
        module.sort(tracker)
    except Exception as exc:
        return _user_error(exc)

    warning = None
    if tracker._splits:
        warning = f"{len(tracker._splits)} split(s) were never joined. Every a.split() needs a matching a.join()."
    elif tracker._data != sorted(data):
        warning = "The array isn't sorted after sort() finished. Check your algorithm."
    tracker.mark_sorted(*range(len(tracker)))
    return json.dumps({"steps": tracker.steps, "warning": warning})


def _record_structure(module, values):
    line = Line()
    try:
        module.run(line, values)
    except Exception as exc:
        return _user_error(exc)
    return json.dumps({"steps": line.steps, "warning": None})


def _record_search(module, data):
    if "nodes" in data:
        return _record_graph_search(module, data)
    grid = Grid(data["walls"], data["start"], data["goal"])
    try:
        path = module.search(grid)
    except Exception as exc:
        return _user_error(exc)

    warning = None
    if path is None:
        warning = "search() returned None: no path from start to goal was found."
    else:
        path = [tuple(cell) for cell in path]
        steps_ok = all(abs(a[0] - b[0]) + abs(a[1] - b[1]) == 1 for a, b in zip(path, path[1:]))
        if not path or path[0] != grid.start or path[-1] != grid.goal or not steps_ok or not all(map(grid.is_open, path)):
            warning = "The path search() returned doesn't run cell by cell from start to goal through open cells."
        else:
            grid.steps.append({"kind": "path", "cells": [list(cell) for cell in path]})
    return json.dumps({"steps": grid.steps, "warning": warning})


def _record_graph_search(module, data):
    graph = Graph(len(data["nodes"]), data["edges"], data["directed"], data["start"], data["goal"])
    try:
        path = module.search(graph)
    except Exception as exc:
        return _user_error(exc)

    warning = None
    if path is None:
        warning = "search() returned None: no path from start to goal was found."
    else:
        path = list(path)
        steps_ok = all(graph.has_edge(a, b) for a, b in zip(path, path[1:]))
        if not path or path[0] != graph.start or path[-1] != graph.goal or not steps_ok:
            warning = "The path search() returned doesn't follow the graph's edges from start to goal."
        else:
            graph.steps.append({"kind": "path", "cells": [[node, -1] for node in path]})
    return json.dumps({"steps": graph.steps, "warning": warning})
