import { Player, type AlgorithmInfo, type Maze, type Step } from './playback';
import { PythonRunner } from './python/runner';
import { BarScene, type SceneMode } from './scene/barScene';
import './style.css';
import { Controls, mazeCells } from './ui';
import { AlgorithmWheel } from './wheel';

const scene = new BarScene(document.querySelector<HTMLElement>('#viewport')!);
const player = new Player();
const python = new PythonRunner();
let algorithms: AlgorithmInfo[] = [];
let input: number[] = [];
/** The maze searches run on; a new one comes with each new input. */
let maze: Maze;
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
  if (search) {
    scene.setMaze(maze);
    scene.setMode('maze');
  }

  try {
    const { steps, warning } = await python.run(algorithm.id, search ? maze : input);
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

/** A new array for the sorts and a new maze for the searches, sized by the size slider. */
function newInput(): void {
  input = generateInput(controls.inputPreset, controls.inputSize);
  maze = generateMaze(mazeCells(controls.inputSize));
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
 * sort) get the levels view; everything else gets the drones.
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
  if (!steps.some((s) => s.kind === 'split')) return ['drones', 0];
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
