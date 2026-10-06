import { Player, type AlgorithmInfo, type Step } from './playback';
import { PythonRunner } from './python/runner';
import { BarScene, type SceneMode } from './scene/barScene';
import './style.css';
import { Controls } from './ui';

const scene = new BarScene(document.querySelector<HTMLElement>('#viewport')!);
const player = new Player();
const python = new PythonRunner();
let algorithms: AlgorithmInfo[] = [];
let input: number[] = [];
// ?play starts playback as soon as the first recording is ready, handy for demo links.
let autoplay = new URLSearchParams(location.search).has('play');
/** Bumped on every load so a slow, outdated recording can't overwrite a newer one. */
let loadId = 0;

const controls = new Controls({
  onAlgorithmChange: load,
  onInputChange: () => {
    input = generateInput(controls.inputPreset, controls.inputSize);
    load();
  },
  onSpeedChange: (speed) => (player.speed = speed),
  onToggle: () => player.toggle(),
  onStepForward: () => player.stepForward(),
  onStepBack: () => player.stepBackward(),
  onReset: () => {
    player.pause();
    player.seek(0);
  },
  onSeek: (index) => {
    player.pause();
    player.seek(index);
  },
});

/** Show the current input, then run the selected Python algorithm on it and hand the steps to the player. */
async function load(): Promise<void> {
  const id = ++loadId;
  player.load(input, []);
  scene.setSize(input.length, Math.max(...input));

  const algorithm = algorithms.find((a) => a.id === controls.algorithmId);
  if (!algorithm) return;
  controls.showAlgorithm(algorithm);

  try {
    const { steps, warning } = await python.run(algorithm.id, input);
    if (id !== loadId) return;
    player.load(input, steps);
    scene.setMode(...staging(steps, input.length));
    controls.setStatus(warning, 'warning');
    if (autoplay) {
      autoplay = false;
      player.play();
    }
  } catch (err) {
    if (id === loadId) controls.setStatus((err as Error).message, 'error');
  }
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

/** Algorithms that split (like merge sort) get the levels view; everything else gets the cranes. */
function staging(steps: Step[], size: number): [SceneMode, number] {
  if (!steps.some((s) => s.kind === 'split')) return ['crane', 0];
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

const panel = document.querySelector<HTMLElement>('#panel')!;
function fitToPanel(): void {
  const rect = panel.getBoundingClientRect();
  const docked = rect.width > window.innerWidth / 2; // bottom sheet on narrow screens
  scene.setInset(docked ? 0 : rect.right, docked ? window.innerHeight - rect.top : 0);
}
new ResizeObserver(fitToPanel).observe(panel);
window.addEventListener('resize', fitToPanel);

player.speed = controls.speedValue;
input = generateInput(controls.inputPreset, controls.inputSize);
controls.setStatus('Starting Python… (the first visit downloads about 10 MB)');
load();

python.ready.then(
  ({ algorithms: found, errors }) => {
    algorithms = found;
    controls.setAlgorithms(found);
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
