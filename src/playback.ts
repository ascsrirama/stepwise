/**
 * Everything about a recording and playing it back: the step types Python produces,
 * the array state they act on, and the player that times them.
 */

/** A value waiting to be merged: the `index`-th item of buffer `buffer` (made by a join step). */
export interface BufferRef {
  buffer: number;
  index: number;
}

/** Something a comparison looked at: a slot in the row, or a held buffer item. */
type Ref = number | BufferRef;

/**
 * One atomic thing a sorting algorithm did. A recording is just a list of these.
 * Every step can be undone, which is what makes stepping back and scrubbing work.
 * Ranges are half-open, like Python slices: lo..hi means slots lo to hi - 1.
 */
export type Step =
  /** Compared two things (or one slot against a plain held value). */
  | { kind: 'compare'; refs: Ref[] }
  /** Exchanged the values in two slots. */
  | { kind: 'swap'; i: number; j: number }
  /** Overwrote a slot. With `src`, the value is that held item flying up into the slot. */
  | { kind: 'write'; i: number; value: number; prev: number; src?: BufferRef }
  /** Split lo..hi at mid: both halves drop one level and move apart. */
  | { kind: 'split'; lo: number; mid: number; hi: number }
  /**
   * Undid the matching split. The halves become held buffers `left` and `right` (left where
   * they are), and lo..hi goes back up a level, empty, ready to be refilled by writes.
   */
  | { kind: 'join'; lo: number; mid: number; hi: number; left: number; right: number; values: number[] }
  /** Declared slots to be in their final position. */
  | { kind: 'sorted'; indices: number[] }
  /** Search: a cell joined the frontier (seen, not explored yet). */
  | { kind: 'discover'; cell: Cell }
  /** Search: the algorithm explored a cell. */
  | { kind: 'visit'; cell: Cell }
  /** Search: the route it found, from start to goal. */
  | { kind: 'path'; cells: Cell[] }
  /** Data structure: a value joined the back of the line. */
  | { kind: 'push'; value: number }
  /** Data structure: the value at one end of the line was removed. */
  | { kind: 'pop'; end: End; value: number }
  /** Data structure: the value at one end was read without removing it. */
  | { kind: 'peek'; end: End; value: number };

/** An end of a data structure's line: a stack's top is its back, a queue serves from its front. */
export type End = 'front' | 'back';

/** A maze cell as [row, col]. */
export type Cell = [number, number];

/** What a search runs on: 1 is a wall, 0 is open. */
export interface Maze {
  walls: number[][];
  start: Cell;
  goal: Cell;
}

export const cellKey = ([r, c]: Cell) => `${r},${c}`;

/**
 * What a graph search runs on: node positions on the floor, and edges between them
 * (from → to, when `directed`). In the steps, node n is written as the cell [n, -1].
 */
export interface Graph {
  nodes: [number, number][];
  edges: [number, number][];
  directed: boolean;
  start: number;
  goal: number;
}

/** Whether a step's cell is a graph node rather than a maze cell. */
export const isNode = (cell: Cell) => cell[1] === -1;

/** A node's letter: A to Z, then AA, AB, ... */
export const nodeName = (n: number): string => (n < 26 ? String.fromCharCode(65 + n) : nodeName(Math.floor(n / 26) - 1) + nodeName(n % 26));

interface Complexity {
  best: string;
  average: string;
  worst: string;
  space: string;
}

/** What the UI shows about an algorithm. Read from the metadata at the top of its .py file. */
export interface AlgorithmInfo {
  /** The file name without .py, e.g. "bubble_sort". */
  id: string;
  name: string;
  description: string;
  complexity: Complexity;
  stable: boolean;
  /** Set by an algorithm's VIEW = "..." line to ask for a particular scene, e.g. "tree". */
  view?: string | null;
  /** "search" for maze algorithms (search(g)), "structure" for data structures (run(line, values)), "sorting" for the rest. */
  category: 'sorting' | 'search' | 'structure';
  /** Data structures: headings for the four complexity tiles, e.g. Push / Pop / Peek / Space. */
  labels?: string[] | null;
  /** Search only: whether it always finds the shortest path. */
  shortest?: boolean;
}

interface Stats {
  comparisons: number;
  swaps: number;
  writes: number;
  pushes: number;
  pops: number;
  peeks: number;
}

/**
 * A value handed back by a join, waiting where it was (one level down) to be merged up.
 * `boundaries` is the split layout at the time, so it stays exactly where it was drawn.
 */
interface HeldItem extends BufferRef {
  value: number;
  origin: number;
  level: number;
  boundaries: readonly number[];
}

const sameRef = (a: BufferRef, b: BufferRef) => a.buffer === b.buffer && a.index === b.index;

/**
 * The array as the viewer currently sees it: values, which level each slot is on,
 * where the active splits are, and values held for merging.
 * Steps are applied and reverted in strict order, so each apply saves its own undo.
 */
export class ArrayState {
  readonly values: number[];
  readonly sorted: boolean[];
  /** Slots emptied by a join and not yet refilled. */
  readonly empty: boolean[];
  /** How many levels down each slot has been split. 0 is the top. */
  readonly level: number[];
  /** Active split points. A split at m separates slot m - 1 from slot m. */
  readonly boundaries = new Set<number>();
  readonly held: HeldItem[] = [];
  /** Search: explored cells, cells waiting in the frontier, the cell being explored, and the route found. */
  readonly visited = new Set<string>();
  readonly frontier = new Set<string>();
  current: Cell | null = null;
  path: Cell[] | null = null;
  /** Data structure: the line's values, front first. */
  readonly items: number[] = [];
  readonly stats: Stats = { comparisons: 0, swaps: 0, writes: 0, pushes: 0, pops: 0, peeks: 0 };
  private readonly undo: (() => void)[] = [];

  constructor(input: readonly number[]) {
    this.values = [...input];
    this.sorted = new Array<boolean>(input.length).fill(false);
    this.empty = new Array<boolean>(input.length).fill(false);
    this.level = new Array<number>(input.length).fill(0);
  }

  findHeld(ref: BufferRef): number {
    return this.held.findIndex((item) => sameRef(item, ref));
  }

  apply(step: Step): void {
    const { values, stats } = this;
    switch (step.kind) {
      case 'compare':
        stats.comparisons++;
        this.undo.push(() => stats.comparisons--);
        break;
      case 'swap': {
        const { i, j } = step;
        const exchange = () => ([values[i], values[j]] = [values[j], values[i]]);
        exchange();
        stats.swaps++;
        this.undo.push(() => {
          exchange();
          stats.swaps--;
        });
        break;
      }
      case 'write': {
        const { i } = step;
        const prev = values[i];
        const wasEmpty = this.empty[i];
        const at = step.src ? this.findHeld(step.src) : -1;
        const taken = at >= 0 ? this.held.splice(at, 1)[0] : null;
        values[i] = step.value;
        this.empty[i] = false;
        stats.writes++;
        this.undo.push(() => {
          values[i] = prev;
          this.empty[i] = wasEmpty;
          stats.writes--;
          if (taken) this.held.splice(at, 0, taken);
        });
        break;
      }
      case 'split': {
        const { lo, mid, hi } = step;
        for (let k = lo; k < hi; k++) this.level[k]++;
        this.boundaries.add(mid);
        this.undo.push(() => {
          for (let k = lo; k < hi; k++) this.level[k]--;
          this.boundaries.delete(mid);
        });
        break;
      }
      case 'join': {
        const { lo, mid, hi } = step;
        const boundaries = [...this.boundaries];
        const wasEmpty = this.empty.slice(lo, hi);
        step.values.forEach((value, n) => {
          const k = lo + n;
          const [buffer, index] = k < mid ? [step.left, n] : [step.right, k - mid];
          this.held.push({ buffer, index, value, origin: k, level: this.level[k], boundaries });
          this.level[k]--;
          this.empty[k] = true;
        });
        this.boundaries.delete(mid);
        this.undo.push(() => {
          this.held.length -= step.values.length;
          for (let k = lo; k < hi; k++) {
            this.level[k]++;
            this.empty[k] = wasEmpty[k - lo];
          }
          this.boundaries.add(mid);
        });
        break;
      }
      case 'discover': {
        const key = cellKey(step.cell);
        const added = !this.frontier.has(key);
        this.frontier.add(key);
        this.undo.push(() => {
          if (added) this.frontier.delete(key);
        });
        break;
      }
      case 'visit': {
        const key = cellKey(step.cell);
        const { current } = this;
        const wasFrontier = this.frontier.delete(key);
        const wasVisited = this.visited.has(key);
        this.visited.add(key);
        this.current = step.cell;
        this.undo.push(() => {
          this.current = current;
          if (wasFrontier) this.frontier.add(key);
          if (!wasVisited) this.visited.delete(key);
        });
        break;
      }
      case 'path': {
        this.path = step.cells;
        this.undo.push(() => (this.path = null));
        break;
      }
      case 'push': {
        this.items.push(step.value);
        stats.pushes++;
        this.undo.push(() => {
          this.items.pop();
          stats.pushes--;
        });
        break;
      }
      case 'pop': {
        const back = step.end === 'back';
        const value = back ? this.items.pop() : this.items.shift();
        stats.pops++;
        this.undo.push(() => {
          if (value !== undefined) {
            if (back) this.items.push(value);
            else this.items.unshift(value);
          }
          stats.pops--;
        });
        break;
      }
      case 'peek':
        stats.peeks++;
        this.undo.push(() => stats.peeks--);
        break;
      case 'sorted': {
        const was = step.indices.map((i) => this.sorted[i]);
        for (const i of step.indices) this.sorted[i] = true;
        this.undo.push(() => step.indices.forEach((i, n) => (this.sorted[i] = was[n])));
        break;
      }
    }
  }

  /** Undo the most recently applied step. */
  revert(): void {
    this.undo.pop()?.();
  }
}

/** The step currently animating, and how far through it we are (0 to 1). */
export interface Frame {
  step: Step;
  t: number;
}

interface ActiveStep {
  step: Step;
  dir: 1 | -1;
  t: number;
}

/** How long each kind of step takes at 1× speed, in milliseconds. A swap needs time for the bars to lift and pass. */
const DURATION: Record<Step['kind'], number> = {
  compare: 450, swap: 1400, write: 900, split: 800, join: 350, sorted: 200,
  discover: 110, visit: 320, path: 2400,
  push: 800, pop: 800, peek: 500,
};

/**
 * Plays a recording over time. Forward steps are animated and then applied.
 * Backward steps are reverted first and then animated in reverse. So the
 * state the scene sees during an animation is always the state *before* the step.
 */
export class Player {
  state = new ArrayState([]);
  steps: Step[] = [];
  /** Number of steps that have been applied to `state`. */
  index = 0;
  playing = false;
  /** Playback speed multiplier. */
  speed = 1;

  private active: ActiveStep | null = null;

  load(input: readonly number[], steps: Step[]): void {
    this.state = new ArrayState(input);
    this.steps = steps;
    this.index = 0;
    this.playing = false;
    this.active = null;
  }

  get total(): number {
    return this.steps.length;
  }

  get finished(): boolean {
    return this.index >= this.total && !this.active;
  }

  get frame(): Frame | null {
    return this.active && { step: this.active.step, t: this.active.t };
  }

  play(): void {
    if (this.finished) this.seek(0);
    this.playing = true;
  }

  pause(): void {
    this.playing = false;
  }

  toggle(): void {
    if (this.playing) this.pause();
    else this.play();
  }

  stepForward(): void {
    this.pause();
    this.settle();
    if (this.index < this.total) this.begin(1);
  }

  stepBackward(): void {
    this.pause();
    this.settle();
    if (this.index > 0) this.begin(-1);
  }

  /** Jump straight to the state after `target` steps, with no animation. */
  seek(target: number): void {
    this.settle();
    target = Math.max(0, Math.min(this.total, Math.round(target)));
    while (this.index < target) this.state.apply(this.steps[this.index++]);
    while (this.index > target) {
      this.state.revert();
      this.index--;
    }
  }

  /** Advance playback by `dt` milliseconds. At high speeds many steps can finish in one tick. */
  tick(dt: number): void {
    let budget = dt;
    while (budget > 0) {
      if (!this.active) {
        if (!this.playing) break;
        if (this.index >= this.total) {
          this.playing = false;
          break;
        }
        this.begin(1);
      }
      const active = this.active!;
      const duration = DURATION[active.step.kind] / this.speed;
      const remaining = (active.dir > 0 ? 1 - active.t : active.t) * duration;
      if (budget >= remaining) {
        budget -= remaining;
        this.settle();
      } else {
        active.t += (active.dir * budget) / duration;
        budget = 0;
      }
    }
  }

  private begin(dir: 1 | -1): void {
    if (dir > 0) {
      this.active = { step: this.steps[this.index], dir, t: 0 };
    } else {
      const step = this.steps[--this.index];
      this.state.revert();
      this.active = { step, dir, t: 1 };
    }
  }

  /** Finish the in-flight step immediately. */
  private settle(): void {
    if (!this.active) return;
    if (this.active.dir > 0) {
      this.state.apply(this.active.step);
      this.index++;
    }
    this.active = null;
  }
}
