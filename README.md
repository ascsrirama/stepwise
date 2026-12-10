# Stepwise

An interactive 3D visualizer that shows how sorting algorithms, searches and data structures work, one step at a time.

## Aim

Sorting algorithms are usually taught with static diagrams or fast animations that are hard to follow. Stepwise slows them down and explains them. Every comparison and every move is shown in 3D, and each one is explained in plain words with the actual numbers involved, so you can see *why* the algorithm does what it does, not just *that* it sorts.

## What it does

- **Watch the algorithm work.** The array is a row of bars. In Bubble Sort, two hovering drones scan pairs of bars with their beams, and lift and float them past each other when they're out of order. In Merge Sort, the array splits into a tree of smaller groups, then merges back up with the smallest values rising first.
- **Follow along step by step.** A log beside the scene describes each step as a question and answer, such as "Is 30 bigger than 3? Yes, they're out of order, so the next step swaps them." It also lists the earlier steps in the current pass.
- **Control the pace.** Play, pause, step forwards or backwards, or drag the timeline to any point in the sort. Speed ranges from slow to 16×.
- **Try different inputs.** Sort random, nearly sorted, reversed or few-unique arrays of 8 to 64 values, and compare how the algorithm copes with each.
- **Read the colours.** Bars change colour as they're compared, swapped and locked into their final place, and the sorted part of the row is marked as it grows.
- **Look around.** The camera is fixed by default, so it's easy to use on a touchpad. Turn on **3D view** to rotate and zoom the scene with a mouse.

## Algorithms

**Sorting:** bubble sort, selection sort, insertion sort, merge sort, quick sort, heap sort. Coming soon: shell sort, radix sort.

**Searching:** breadth-first search and depth-first search, which a drone acts out across a random maze.

## Data structures

**Stack:** a pile of plates, each as wide as its value. Pushes drop onto the top, and pops lift the newest plate back off.

**Queue:** a row of bars. Values join at the back, and the front one leaves while the rest move up.

## Running it

```bash
npm install
npm run dev
```

Built with Three.js and TypeScript. The algorithms are written in Python and run in the browser.

## License

© 2026 Sriramachandra Anumanchipalli. All rights reserved. This is not open source: you may not copy, modify or redistribute it without written permission. See [LICENSE](LICENSE).
