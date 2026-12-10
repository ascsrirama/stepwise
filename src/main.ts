import { Player, type AlgorithmInfo, type Graph, type Maze, type Step } from './playback';
import { PythonRunner } from './python/runner';
import { BarScene, type Pick, type SceneMode } from './scene/barScene';
import './style.css';
import { Controls, graphNodes, mazeCells } from './ui';
import { AlgorithmWheel } from './wheel';

const viewport = document.querySelector<HTMLElement>('#viewport')!;
const scene = new BarScene(viewport);
const player = new Player();
const python = new PythonRunner();
let algorithms: AlgorithmInfo[] = [];
let input: number[] = [];
/** The maze and graph the searches run on; new ones come with each new input. */
let maze: Maze;
let graph: Graph;
// ?play starts playback as soon as the first recording is ready, handy for demo links.
let autoplay = new URLSearchParams(location.search).has('play');
/** Bumped on every load so a slow, outdated recording can't overwrite a newer one. */
let loadId = 0;

const controls = new Controls({
  onAlgorithmChange: load,
  onInputChange: () => {
    newInput();
    load();
  },
  onSpeedChange: (speed) => (player.speed = speed),
  onToggle: () => player.toggle(),
  onStepForward: () => player.stepForward(),
  onStepBack: () => player.stepBackward(),
  onFreeCameraChange: (on) => scene.setFreeCamera(on),
  onOpenWheel: () => openWheel(true),
  onSeek: (index) => {
    player.pause();
    player.seek(index);
  },
});

const wheel = new AlgorithmWheel(
  document.querySelector<HTMLElement>('#wheel')!,
  (id) => {
    controls.keysEnabled = true;
    controls.selectAlgorithm(id);
    load();
  },
  () => (controls.keysEnabled = true),
);

/** The algorithm wheel: the start screen, and reopened from the header to switch algorithms. */
function openWheel(closable: boolean): void {
  player.pause();
  controls.keysEnabled = false;
  wheel.open(controls.algorithmId || null, closable);
}

/** Show the current input, then run the selected Python algorithm on it and hand the steps to the player. */
async function load(): Promise<void> {
  const id = ++loadId;
  player.load(input, []);
  controls.setRecording(input, []);
  scene.setSize(input.length, Math.max(...input));

  const algorithm = algorithms.find((a) => a.id === controls.algorithmId);
  if (!algorithm) return;
  const search = algorithm.category === 'search';
  controls.setCategory(algorithm.category);
  if (!search) setPicking(null);
  // A search runs on the maze, or on the graph (undirected or directed), as picked in the input menu.
  const onGraph = search && controls.searchShape !== 'maze';
  if (search && onGraph) {
    scene.setGraph(graph);
    scene.setMode('graph');
  } else if (search) {
    scene.setMaze(maze);
    scene.setMode('maze');
  }

  try {
    const { steps, warning } = await python.run(algorithm.id, onGraph ? graph : search ? maze : input);
    if (id !== loadId) return;
    // A search has no array: everything it does is in its steps.
    const values = search ? [] : input;
    player.load(values, steps);
    controls.setRecording(values, steps, algorithm.category === 'structure' ? algorithm.view : null);
    if (!search) scene.setMode(...staging(algorithm, steps, input.length));
    controls.setStatus(warning, 'warning');
    if (autoplay) {
      autoplay = false;
      player.play();
    }
  } catch (err) {
    if (id === loadId) controls.setStatus((err as Error).message, 'error');
  }
}

/**
 * Picking endpoints: with the mode on, the next click on a node (or open maze cell) sets the
 * start, the one after sets the goal, and the search runs again between them.
 */
let picking: 'start' | 'goal' | null = null;
const pickButton = document.querySelector<HTMLButtonElement>('#pick-ends')!;
const pickLabel = document.querySelector<HTMLElement>('#pick-label')!;

function setPicking(next: 'start' | 'goal' | null): void {
  picking = next;
  pickButton.setAttribute('aria-pressed', String(next !== null));
  pickLabel.textContent = next === 'start' ? 'click the start…' : next === 'goal' ? 'now the goal…' : 'pick start · goal';
  viewport.classList.toggle('picking', next !== null);
  if (next) {
    player.pause();
    const what = controls.searchShape === 'maze' ? 'an open cell' : 'a node';
    controls.setStatus(next === 'start' ? `Click ${what} for the start. (Esc cancels.)` : `Start set. Now click ${what} for the goal.`, 'info');
  }
}

pickButton.addEventListener('click', () => {
  pickButton.blur();
  setPicking(picking ? null : 'start');
  if (!picking) controls.setStatus(null);
});
window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape' && picking) {
    setPicking(null);
    controls.setStatus(null);
  }
});

// A click, not a drag (dragging orbits the camera in 3D).
let pressedAt = { x: 0, y: 0 };
viewport.addEventListener('pointerdown', (e) => (pressedAt = { x: e.clientX, y: e.clientY }));
viewport.addEventListener('pointerup', (e) => {
  if (!picking || Math.hypot(e.clientX - pressedAt.x, e.clientY - pressedAt.y) > 5) return;
  const hit = scene.pick(e.clientX, e.clientY);
  if (!hit || !placeEndpoint(picking, hit)) return;
  if (picking === 'start') {
    setPicking('goal');
  } else {
    setPicking(null);
    controls.setStatus(null);
    load();
  }
});

/** Move the start or goal to the picked node or cell. Walls, and the other endpoint, don't count. */
function placeEndpoint(which: 'start' | 'goal', hit: Pick): boolean {
  // Picking the start on top of the goal swaps them, so there's always a goal to reach.
  if (hit.kind === 'node') {
    if (which === 'goal' && hit.id === graph.start) return false;
    if (which === 'start' && hit.id === graph.goal) graph.goal = graph.start;
    graph[which] = hit.id;
    scene.setGraph(graph);
    return true;
  }
  const [r, c] = hit.cell;
  const same = (cell: [number, number]) => cell[0] === r && cell[1] === c;
  if (maze.walls[r][c]) return false;
  if (which === 'goal' && same(maze.start)) return false;
  if (which === 'start' && same(maze.goal)) maze.goal = maze.start;
  maze[which] = [r, c];
  scene.setMaze(maze);
  return true;
}

/** A new array for the sorts, and a new maze and graph for the searches, sized by the size slider. */
function newInput(): void {
  input = generateInput(controls.inputPreset, controls.inputSize);
  maze = generateMaze(mazeCells(controls.inputSize));
  graph = generateGraph(graphNodes(controls.inputSize), controls.searchShape === 'digraph');
}

/**
 * A random graph of `count` nodes spread across the floor. Each node joins its nearest
 * neighbours, then any separate pieces are joined up, so every node can be reached. Start is
 * the leftmost node and goal the rightmost. In a directed graph, the edges of a tree grown
 * out from the start point away from it (so the goal is always reachable); the rest point
 * either way at random.
 */
function generateGraph(count: number, directed: boolean): Graph {
  const W = 22;
  const H = 15;
  const cols = Math.ceil(Math.sqrt(count * (W / H)));
  const rows = Math.ceil(count / cols);
  const slots = Array.from({ length: cols * rows }, (_, k) => [k % cols, Math.floor(k / cols)] as const);
  for (let i = slots.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [slots[i], slots[j]] = [slots[j], slots[i]];
  }
  // Nodes sit in a jittered grid, so they spread out evenly without overlapping.
  const jitter = () => (Math.random() - 0.5) * 0.55;
  const nodes = slots.slice(0, count).map(([c, r]): [number, number] => [
    ((c + 0.5 + jitter()) / cols - 0.5) * W,
    ((r + 0.5 + jitter()) / rows - 0.5) * H,
  ]);
  const dist = (a: number, b: number) => Math.hypot(nodes[a][0] - nodes[b][0], nodes[a][1] - nodes[b][1]);

  const pairs = new Set<string>();
  const undirected: [number, number][] = [];
  const join = (a: number, b: number) => {
    const key = a < b ? `${a},${b}` : `${b},${a}`;
    if (a === b || pairs.has(key)) return;
    pairs.add(key);
    undirected.push([a, b]);
  };
  nodes.forEach((_, a) => {
    const nearest = nodes.map((__, b) => b).filter((b) => b !== a).sort((p, q) => dist(a, p) - dist(a, q));
    join(a, nearest[0]);
    join(a, nearest[1]);
    if (Math.random() < 0.3) join(a, nearest[2]);
  });

  // Join separate pieces by their closest pair of nodes until there's one piece.
  const piece = nodes.map((_, k) => k);
  const find = (k: number): number => (piece[k] === k ? k : (piece[k] = find(piece[k])));
  for (const [a, b] of undirected) piece[find(a)] = find(b);
  for (;;) {
    let best: [number, number] | null = null;
    for (let a = 0; a < count; a++) {
      for (let b = a + 1; b < count; b++) {
        if (find(a) !== find(b) && (!best || dist(a, b) < dist(...best))) best = [a, b];
      }
    }
    if (!best) break;
    join(...best);
    piece[find(best[0])] = find(best[1]);
  }

  const order = nodes.map((_, k) => k).sort((a, b) => nodes[a][0] - nodes[b][0]);
  const start = order[0];
  const goal = order[order.length - 1];
  if (!directed) return { nodes, edges: undirected, directed, start, goal };

  // Point the edges of a breadth-first tree from the start away from it; the rest at random.
  const neighbours = nodes.map(() => [] as number[]);
  for (const [a, b] of undirected) {
    neighbours[a].push(b);
    neighbours[b].push(a);
  }
  const parent = new Map<number, number>([[start, -1]]);
  const queue = [start];
  while (queue.length) {
    const a = queue.shift()!;
    for (const b of neighbours[a]) {
      if (!parent.has(b)) {
        parent.set(b, a);
        queue.push(b);
      }
    }
  }
  const edges = undirected.map(([a, b]): [number, number] =>
    parent.get(b) === a ? [a, b] : parent.get(a) === b ? [b, a] : Math.random() < 0.5 ? [a, b] : [b, a],
  );
  return { nodes, edges, directed, start, goal };
}

/**
 * A random maze, `cells` × `cells` with walls between, carved by a randomized depth-first
 * backtracker. A few extra walls are knocked out so there's more than one route. Start is
 * the top-left cell, goal the bottom-right.
 */
function generateMaze(cells: number): Maze {
  const size = cells * 2 + 1;
  const walls = Array.from({ length: size }, () => new Array<number>(size).fill(1));
  const seen = Array.from({ length: cells }, () => new Array<boolean>(cells).fill(false));
  const pick = <T,>(items: T[]) => items[Math.floor(Math.random() * items.length)];

  const stack: [number, number][] = [[0, 0]];
  seen[0][0] = true;
  walls[1][1] = 0;
  while (stack.length) {
    const [r, c] = stack[stack.length - 1];
    const options = ([[-1, 0], [1, 0], [0, -1], [0, 1]] as const).filter(
      ([dr, dc]) => r + dr >= 0 && r + dr < cells && c + dc >= 0 && c + dc < cells && !seen[r + dr][c + dc],
    );
    if (!options.length) {
      stack.pop();
      continue;
    }
    const [dr, dc] = pick([...options]);
    walls[r * 2 + 1 + dr][c * 2 + 1 + dc] = 0;
    walls[(r + dr) * 2 + 1][(c + dc) * 2 + 1] = 0;
    seen[r + dr][c + dc] = true;
    stack.push([r + dr, c + dc]);
  }

  // Braid: open some walls that sit between two corridors, making loops.
  for (let r = 1; r < size - 1; r++) {
    for (let c = 1; c < size - 1; c++) {
      if (walls[r][c] !== 1 || Math.random() > 0.12) continue;
      const vertical = walls[r - 1][c] === 0 && walls[r + 1][c] === 0;
      const horizontal = walls[r][c - 1] === 0 && walls[r][c + 1] === 0;
      if (vertical !== horizontal) walls[r][c] = 0;
    }
  }
  return { walls, start: [1, 1], goal: [size - 2, size - 2] };
}

/** A fresh array of 1..size, arranged by the chosen preset (the options in index.html). */
function generateInput(preset: string, size: number): number[] {
  const ascending = Array.from({ length: size }, (_, i) => i + 1);
  const randomIndex = (below = size) => Math.floor(Math.random() * below);
  switch (preset) {
    case 'nearly-sorted':
      for (let n = 0; n < Math.max(1, Math.floor(size / 10)); n++) {
        const i = randomIndex();
        const j = Math.min(size - 1, i + 1 + randomIndex(3));
        [ascending[i], ascending[j]] = [ascending[j], ascending[i]];
      }
      return ascending;
    case 'reversed':
      return ascending.reverse();
    case 'few-unique':
      // Four distinct heights.
      return ascending.map(() => Math.ceil(((randomIndex(4) + 1) * size) / 4));
    default:
      // Fisher-Yates shuffle.
      for (let i = size - 1; i > 0; i--) {
        const j = randomIndex(i + 1);
        [ascending[i], ascending[j]] = [ascending[j], ascending[i]];
      }
      return ascending;
  }
}

/**
 * Pick the scene: data structures get the stack or queue view, sized for the most items they
 * ever hold; an algorithm can ask for the heap tree (VIEW = "tree"); ones that split (like merge
 * sort) get the levels view; everything else gets the plain row.
 */
function staging(algorithm: AlgorithmInfo, steps: Step[], size: number): [SceneMode, number] {
  if (algorithm.category === 'structure') {
    let held = 0;
    let most = 0;
    for (const s of steps) {
      if (s.kind === 'push') most = Math.max(most, ++held);
      else if (s.kind === 'pop') held--;
    }
    return [algorithm.view === 'queue' ? 'queue' : 'stack', most];
  }
  if (algorithm.view === 'tree') return ['tree', Math.floor(Math.log2(Math.max(size, 1)))];
  if (!steps.some((s) => s.kind === 'split')) return ['row', 0];
  const level = new Array<number>(size).fill(0);
  let deepest = 0;
  for (const s of steps) {
    if (s.kind !== 'split' && s.kind !== 'join') continue;
    for (let k = s.lo; k < s.hi; k++) {
      level[k] += s.kind === 'split' ? 1 : -1;
      deepest = Math.max(deepest, level[k]);
    }
  }
  return ['levels', deepest];
}

player.speed = controls.speedValue;
newInput();
controls.setStatus('Starting Python… (the first visit downloads about 10 MB)');
load();
if (!autoplay) openWheel(false);

python.ready.then(
  ({ algorithms: found, errors }) => {
    algorithms = found;
    controls.setAlgorithms(found);
    wheel.setAlgorithms(found);
    const problems = errors.map((e) => `${e.file}: ${e.message}`).join('\n\n');
    if (problems) controls.setStatus(problems, 'error');
    else if (found.length === 0) controls.setStatus('No algorithms yet. Add a .py file to src/algorithms/.', 'warning');
    else controls.setStatus(null);
    load();
  },
  (err: Error) => controls.setStatus(err.message, 'error'),
);

let last = performance.now();
function loop(now: number): void {
  // Clamp dt so a backgrounded tab doesn't fast-forward through the whole sort.
  player.tick(Math.min(now - last, 100));
  last = now;
  scene.render(player.state, player.frame);
  controls.sync(player);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
