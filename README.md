# Sorting 3D

Interactive 3D visualizations of sorting algorithms. The algorithms are written in **Python**, and the visuals are built with **Three.js** and **TypeScript**.

There are two ways an algorithm gets staged:

- **Cranes** (most algorithms): the array is a row of bars inside a steel gantry. For a comparison, two overhead cranes hover over the bars being checked. For a swap, each crane grips one bar, pulls it out to its own side and carries it past the other.
- **Levels** (merge sort): the textbook merge-sort tree. Each split drops the two halves down a level and moves them apart. Each merge flies the smaller front value back up, one at a time, until the sorted group is back on the level above.

Each algorithm runs once and records every step. The steps are then played back as animation. Because every step can be undone, you can pause, step backward and forward, or drag the timeline to any point in the sort.

A step-by-step log beside the scene explains each step as a question and answer ("Is 7 bigger than 3?"), using the real values. The camera is fixed so the page is easy to use on a touchpad. Turn on **3D view** in the header to rotate and zoom with a mouse.

## Running it

```bash
npm install
npm run dev      # start the dev server
npm run build    # production build in dist/
```

Add `?play` to the URL to start playback straight away.

## How it works

The algorithms run in the browser with [Pyodide](https://pyodide.org) (Python compiled to WebAssembly), inside a Web Worker so they can't freeze the page. Python records what the algorithm does, and TypeScript animates it.

```text
your_sort.py ──► Tracker ──► Step[] ──► Player ──► ArrayState + Frame ──► BarScene
  (Python)      (records)   (the log)   (timing)    (what's on screen)     (Three.js)
```

## Adding an algorithm

Create a `.py` file in [src/algorithms/](src/algorithms/), for example `selection_sort.py`. It appears in the dropdown automatically. Use [bubble_sort.py](src/algorithms/bubble_sort.py) as the pattern:

```python
NAME = "Selection Sort"
DESCRIPTION = "..."
COMPLEXITY = {"best": "O(n²)", "average": "O(n²)", "worst": "O(n²)", "space": "O(1)"}
STABLE = False

def sort(a):
    ...
```

`a` works like a list, but it records what you do so the scene can act it out:

| Code | Recorded? | What you see |
| --- | --- | --- |
| `len(a)`, `a[i]` | no | nothing (reads are free) |
| `a.compare(i, j)` → negative / 0 / positive | yes | cranes hover over both bars |
| `a.less(i, j)` → `True` / `False` | yes | cranes hover over both bars |
| `a.compare_to(i, value)` | yes | a crane hovers over one bar (for comparing against a key or pivot you're holding) |
| `a.swap(i, j)` | yes | the cranes carry the two bars past each other |
| `a[i] = value` | yes | the bar stretches or squashes to its new height |
| `a.mark_sorted(i, ...)` | yes | those bars turn green (optional: everything turns green at the end) |

Divide-and-conquer algorithms can use levels instead. Using these switches the scene to the levels view:

| Code | What you see |
| --- | --- |
| `a.split(lo, mid, hi)` | `a[lo:mid]` and `a[mid:hi]` drop a level and move apart |
| `left, right = a.join(lo, mid, hi)` | undoes the matching split. `a[lo:hi]` goes back up a level, empty, and the two halves wait below as list-like buffers |
| `a.compare(left[i], right[j])` | the two waiting bars light up |
| `a[k] = left[i]` | that bar flies up into slot `k` |

See [mergeSort.py](src/algorithms/mergeSort.py) for a full example. Ranges are half-open like Python slices, so `a.split(0, 4, 8)` splits `a[0:8]` into `a[0:4]` and `a[4:8]`. Every `split` needs a matching `join`, in reverse order.

Two things to know:

- **Compare with `a.compare` or `a.less`, not `a[i] > a[j]`.** The second form still works, but it isn't recorded, so the comparison won't show.
- **Use `a.swap(i, j)`, not `a[i], a[j] = a[j], a[i]`.** The tuple form counts as two writes, so the bars change height instead of being carried.

If your code raises an error, it's shown in the step-by-step log with your line number. If the array isn't sorted when `sort()` returns, you get a warning. Save the file and the dev server reloads the page.

### Roadmap

- [x] Bubble sort
- [x] Merge sort
- [ ] Selection sort
- [ ] Insertion sort
- [ ] Quick sort
- [ ] Heap sort
- [ ] Shell sort
- [ ] Radix sort

## License

[MIT](LICENSE) © 2026 Sriramachandra Anumanchipalli
