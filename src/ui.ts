import { ArrayState, type AlgorithmInfo, type Cell, type End, type Player, type Step } from './playback';

/** A data structure's view, which sets how its operations are worded. */
type Structure = 'stack' | 'queue';

export interface ControlHandlers {
  onAlgorithmChange(): void;
  onInputChange(): void;
  onSpeedChange(speed: number): void;
  onToggle(): void;
  onStepForward(): void;
  onStepBack(): void;
  onSeek(index: number): void;
  onFreeCameraChange(on: boolean): void;
  onOpenWheel(): void;
}

const PRESET_NAMES: Record<string, string> = {
  random: 'Random',
  'nearly-sorted': 'Nearly sorted',
  reversed: 'Reversed',
  'few-unique': 'Few unique',
};

type Tone = 'compare' | 'swap' | 'sorted' | 'idle';

const TONE_COLOR: Record<Tone, string> = { compare: '#5eead4', swap: '#b388ff', sorted: '#d8ccff', idle: '#3d3f57' };
/** Tag text on a filled tag: dark on the bright tones, light on the dim ones. */
const TONE_INK: Record<Tone, string> = { compare: '#0a0b12', swap: '#0a0b12', sorted: '#0a0b12', idle: '#ecebf3' };

/** A past comparison, as listed under "Earlier this pass". */
interface Recap {
  values: number[];
  title: string;
  detail: string;
  tag: string;
  tone: 'swap' | 'kept';
}

/** Everything the narration shows for one step. */
interface Beat {
  tag: string;
  tone: Tone;
  question: string;
  answer: string;
  headline: string;
  sub: string;
  values: number[];
  eyebrow: string;
  footnote: string | null;
  /** Index of the first step in this pass (or merge), for the history list. */
  segment: number;
  recap?: Recap;
}

const cellName = ([r, c]: Cell) => `(${r}, ${c})`;

/** Maze size for the size slider: 4 to 16 cells across, drawn with walls between them. */
export const mazeCells = (size: number) => Math.min(16, Math.max(4, Math.round(size / 4)));

const fmt = (v: number) => (Number.isInteger(v) ? v.toLocaleString() : String(+v.toFixed(2)));
const range = (lo: number, hi: number) => `a[${lo}:${hi}]`;

/** What a stack or queue calls each end of its line. */
const endName = (structure: Structure, end: End) =>
  structure === 'stack' ? (end === 'back' ? 'top' : 'bottom') : end;

/**
 * Replay a recording and write each step up as a question and answer, using the
 * values as they were at that moment. Passes end at each "sorted" step; in the
 * levels view (merge sort) a merge starts at each join. `structure` is set for data structures.
 */
function narrate(input: readonly number[], steps: Step[], structure: Structure | null = null): Beat[] {
  const state = new ArrayState(input);
  const levels = steps.some((s) => s.kind === 'split');
  const passes = Math.max(1, steps.filter((s) => s.kind === 'sorted').length);
  // Algorithms that lock values in one at a time (bubble, selection, quick, heap) count in passes;
  // the rest (insertion) just count steps.
  const hasPasses = steps.some((s) => s.kind === 'sorted' && s.indices.length === 1);
  const merges = steps.filter((s) => s.kind === 'join').length;
  const search = steps.some((s) => s.kind === 'visit');
  const valueOf = (ref: number | { buffer: number; index: number }) =>
    typeof ref === 'number' ? state.values[ref] : (state.held[state.findHeld(ref)]?.value ?? NaN);

  const beats: Beat[] = [];
  let sortedSoFar = 0;
  let joinsSoFar = 0;
  let segment = 0;
  let footnote: string | null = null;

  steps.forEach((step, s) => {
    if (levels && step.kind === 'join') {
      joinsSoFar++;
      segment = s;
    }
    const held = state.items.length;
    const eyebrow = structure
      ? `${held} in the ${structure}`
      : search
      ? `Explored ${state.visited.size} cell${state.visited.size === 1 ? '' : 's'}`
      : levels
      ? joinsSoFar === 0
        ? `Splitting · ${merges} merges ahead`
        : `Merge ${joinsSoFar} / ${merges}`
      : hasPasses
        ? `Pass ${Math.min(sortedSoFar + 1, passes)} / ${passes}`
        : `Step ${(s + 1).toLocaleString()} / ${steps.length.toLocaleString()}`;
    const base = { eyebrow, segment, footnote };
    const next = steps[s + 1];
    let beat: Beat;

    switch (step.kind) {
      case 'compare': {
        const [a, b] = step.refs.map(valueOf);
        const held = step.refs.some((r) => typeof r !== 'number');
        if (step.refs.length < 2) {
          beat = {
            ...base, tag: 'Compare', tone: 'compare', values: [a],
            question: `Checking ${fmt(a)}`,
            answer: `a[${step.refs[0]}] is compared against a value held aside.`,
            headline: `Checking ${fmt(a)}`, sub: 'Compared against a value held aside.',
          };
        } else if (held) {
          const smaller = Math.min(a, b);
          beat = {
            ...base, tag: 'Compare', tone: 'compare', values: [a, b],
            question: `Which is smaller, ${fmt(a)} or ${fmt(b)}?`,
            answer: a === b
              ? `They're equal. The left one goes first, which keeps the sort stable.`
              : `${fmt(smaller)} is smaller, so it rises into the next open slot.`,
            headline: `Comparing ${fmt(a)} with ${fmt(b)}`,
            sub: 'The smaller front value moves up next.',
            recap: {
              values: [a, b], title: `${fmt(a)} vs ${fmt(b)}`,
              detail: `${fmt(smaller)} went up first`, tag: 'Pick', tone: 'swap',
            },
          };
        } else {
          const [i, j] = step.refs as number[];
          const swaps = next?.kind === 'swap' && ((next.i === i && next.j === j) || (next.i === j && next.j === i));
          // Only neighbours that aren't about to move can honestly be said to "stay put";
          // in other algorithms a comparison doesn't say what happens next.
          const stayPut = !swaps && a <= b && Math.abs(i - j) === 1 && next?.kind !== 'swap';
          const sign = a > b ? '>' : a < b ? '<' : '=';
          const verdict = a > b ? `Yes, ${fmt(a)} is bigger.` : a < b ? `No, ${fmt(a)} is smaller.` : `No, they're equal.`;
          beat = {
            ...base, tag: 'Compare', tone: 'compare', values: [a, b],
            question: `Is ${fmt(a)} bigger than ${fmt(b)}?`,
            answer: verdict + (swaps ? ` They're out of order, so the next step swaps them.` : stayPut ? ` They're already in order, so they stay put.` : ''),
            headline: `Comparing ${fmt(a)} with ${fmt(b)}`,
            sub: a === b ? `They're equal.` : `${fmt(a)} is ${a > b ? 'larger' : 'smaller'} than ${fmt(b)}.`,
            recap: {
              values: [a, b], title: `${fmt(a)} vs ${fmt(b)}`,
              detail: `${fmt(a)} ${sign} ${fmt(b)}${swaps ? ' — swapped' : stayPut ? ' — already in order' : ''}`,
              tag: swaps ? 'Swap' : 'Kept', tone: swaps ? 'swap' : 'kept',
            },
          };
        }
        break;
      }
      case 'swap': {
        const a = state.values[step.i];
        const b = state.values[step.j];
        const distance = Math.abs(step.j - step.i);
        const places = distance === 1 ? 'one place' : `${distance} places`;
        const [left, right] = step.i < step.j ? [a, b] : [b, a];
        beat = {
          ...base, tag: 'Swap', tone: 'swap', values: [a, b],
          question: `Swapping ${fmt(a)} and ${fmt(b)}`,
          answer: `${fmt(left)} moves ${places} right and ${fmt(right)} moves ${places} left.`,
          headline: `Swapping ${fmt(a)} and ${fmt(b)}`,
          sub: `a[${Math.min(step.i, step.j)}] and a[${Math.max(step.i, step.j)}] trade places.`,
        };
        break;
      }
      case 'write': {
        const v = step.value;
        if (step.src) {
          const picked = steps[s - 1]?.kind === 'compare';
          beat = {
            ...base, tag: 'Merge', tone: 'swap', values: [v],
            question: `${fmt(v)} rises into a[${step.i}]`,
            answer: picked
              ? `It's the smaller of the two front values, so it takes the next open slot.`
              : `Only one half has values left, so they move up in order.`,
            headline: `Placing ${fmt(v)}`,
            sub: `Into a[${step.i}], one level up.`,
          };
        } else {
          beat = {
            ...base, tag: 'Write', tone: 'swap', values: [step.prev, v],
            question: `Writing ${fmt(v)} to a[${step.i}]`,
            answer: `a[${step.i}] was ${fmt(step.prev)}.`,
            headline: `Writing ${fmt(v)}`,
            sub: `a[${step.i}] changes from ${fmt(step.prev)} to ${fmt(v)}.`,
          };
        }
        break;
      }
      case 'split': {
        const { lo, mid, hi } = step;
        beat = {
          ...base, tag: 'Split', tone: 'idle', values: [mid - lo, hi - mid],
          question: `Splitting ${hi - lo} values`,
          answer: `${range(lo, mid)} and ${range(mid, hi)} drop a level. Each half gets sorted on its own.`,
          headline: `Splitting ${range(lo, hi)}`,
          sub: `Into ${mid - lo} and ${hi - mid}.`,
        };
        break;
      }
      case 'join': {
        const { lo, mid, hi } = step;
        beat = {
          ...base, tag: 'Merge', tone: 'sorted', values: [mid - lo, hi - mid],
          question: `Merging ${hi - lo} values`,
          answer: `${range(lo, mid)} and ${range(mid, hi)} are each sorted. Now the smaller front value moves up, one at a time.`,
          headline: `Merging ${range(lo, hi)}`,
          sub: 'Two sorted halves become one.',
        };
        footnote = `This merge fills ${range(lo, hi)}`;
        beat.footnote = footnote;
        break;
      }
      case 'discover': {
        beat = {
          ...base, tag: 'Found', tone: 'compare', values: [],
          question: `Found ${cellName(step.cell)}`,
          answer: `It's open and hasn't been seen yet, so it joins the frontier to be explored later.`,
          headline: `Found ${cellName(step.cell)}`,
          sub: `${state.frontier.size + 1} cells now wait in the frontier.`,
        };
        break;
      }
      case 'visit': {
        const goal = next?.kind === 'path';
        const waiting = Math.max(0, state.frontier.size - 1);
        beat = {
          ...base, tag: goal ? 'Goal' : 'Explore', tone: 'swap', values: [],
          question: goal ? `Reached the goal ${cellName(step.cell)}` : `Exploring ${cellName(step.cell)}`,
          answer: goal
            ? 'This is the goal, so the search stops here.'
            : `The search takes the next cell from its frontier and checks its open neighbours. ${waiting} cell${waiting === 1 ? '' : 's'} still waiting.`,
          headline: goal ? 'Goal reached' : `Exploring ${cellName(step.cell)}`,
          sub: goal ? `After exploring ${state.visited.size + 1} cells.` : `The drone scans the cell for open neighbours.`,
          recap: { values: [], title: cellName(step.cell), detail: `explored · ${waiting} waiting`, tag: 'Visit', tone: 'kept' },
        };
        break;
      }
      case 'path': {
        const moves = step.cells.length - 1;
        beat = {
          ...base, tag: 'Path', tone: 'sorted', values: [],
          question: `Path found: ${moves} moves`,
          answer: 'Following each cell back to the one it was reached from gives the route from start to goal.',
          headline: `Path found: ${moves} moves`,
          sub: 'The drone flies the route from start to goal.',
        };
        break;
      }
      case 'push': {
        const v = step.value;
        const kind = structure ?? 'stack';
        const verb = kind === 'stack' ? 'Push' : 'Enqueue';
        beat = {
          ...base, tag: verb, tone: 'swap', values: [v],
          question: `${verb} ${fmt(v)}`,
          answer: kind === 'stack'
            ? `${fmt(v)} goes on top of the pile. Until something lands on it, it's the next one out.`
            : `${fmt(v)} joins the back of the line. It leaves only after everything ahead of it.`,
          headline: `${verb} ${fmt(v)}`,
          sub: `${held + 1} in the ${kind} now.`,
          recap: { values: [v], title: `${verb} ${fmt(v)}`, detail: kind === 'stack' ? 'onto the top' : 'at the back', tag: 'In', tone: 'kept' },
        };
        break;
      }
      case 'pop': {
        const v = step.value;
        const kind = structure ?? 'stack';
        const verb = kind === 'stack' ? 'Pop' : 'Dequeue';
        const where = endName(kind, step.end);
        const usual = (kind === 'stack') === (step.end === 'back');
        beat = {
          ...base, tag: verb, tone: 'sorted', values: [v],
          question: `${verb}: ${fmt(v)} comes off`,
          answer: !usual
            ? `${fmt(v)} comes off the ${where}.`
            : kind === 'stack'
              ? `The top is always the newest item, so ${fmt(v)}, the last one pushed, comes off first.`
              : `The front item has waited the longest, so ${fmt(v)} leaves first.`,
          headline: `${verb} ${fmt(v)}`,
          sub: held - 1 === 0 ? `The ${kind} is empty.` : `${held - 1} left in the ${kind}.`,
          recap: { values: [v], title: `${verb} → ${fmt(v)}`, detail: `off the ${where}`, tag: 'Out', tone: 'swap' },
        };
        break;
      }
      case 'peek': {
        const v = step.value;
        const where = endName(structure ?? 'stack', step.end);
        beat = {
          ...base, tag: 'Peek', tone: 'compare', values: [v],
          question: `Peek: ${fmt(v)} is at the ${where}`,
          answer: `Peek reads the ${where} item without taking it off. ${fmt(v)} stays where it is.`,
          headline: `Peeking at the ${where}`,
          sub: `${fmt(v)} is next out.`,
          recap: { values: [v], title: `Peek ${fmt(v)}`, detail: `read the ${where}`, tag: 'Peek', tone: 'kept' },
        };
        break;
      }
      case 'sorted': {
        const one = step.indices.length === 1;
        const v = state.values[step.indices[0]];
        beat = one
          ? {
              ...base, tag: 'Sorted', tone: 'sorted', values: [v],
              question: `${fmt(v)} is locked in`,
              answer: `a[${step.indices[0]}] = ${fmt(v)} is in its final place.`,
              headline: `${fmt(v)} is locked in`,
              sub: `a[${step.indices[0]}] won't move again.`,
            }
          : {
              ...base, tag: 'Sorted', tone: 'sorted', values: [],
              question: 'Everything else is in place',
              answer: `The last ${step.indices.length} values are already in order, so they're all final.`,
              headline: 'Locking in the rest',
              sub: `${step.indices.length} values are already in order.`,
            };
        break;
      }
    }

    beats.push(beat);
    state.apply(step);

    if (step.kind === 'sorted') {
      sortedSoFar++;
      if (!levels) {
        if (step.indices.length === 1) footnote = `Last locked in: ${fmt(state.values[step.indices[0]])} at a[${step.indices[0]}]`;
        segment = s + 1;
      }
    }
  });
  return beats;
}

const $ = <T extends HTMLElement>(selector: string) => {
  const el = document.querySelector<T>(selector);
  if (!el) throw new Error(`Missing element ${selector}`);
  return el;
};

export class Controls {
  private readonly el = {
    algoButton: $<HTMLButtonElement>('#algo-button'),
    algoName: $('#algo-name'),
    inputButton: $<HTMLButtonElement>('#input-button'),
    inputName: $('#input-name'),
    inputMenu: $('#input-menu'),
    size: $<HTMLInputElement>('#size'),
    sizeOut: $('#size-out'),
    play: $<HTMLButtonElement>('#play'),
    timeline: $('#timeline'),
    timelineFill: $('#timeline-fill'),
    timelineThumb: $('#timeline-thumb'),
    stepNow: $('#step-now'),
    stepTotal: $('#step-total'),
    eyebrow: $('#eyebrow'),
    headline: $('#headline'),
    subline: $('#subline'),
    logStep: $('#log-step'),
    status: $('#status'),
    nowTag: $('#now-tag'),
    nowGlyph: $('#now-glyph'),
    nowQuestion: $('#now-question'),
    nowAnswer: $('#now-answer'),
    historyLabel: $('#history-label'),
    history: $('#history'),
    footnote: $('#footnote'),
    footnoteText: $('#footnote-text'),
  };

  private algorithms: AlgorithmInfo[] = [];
  private selected = '';
  private preset = 'random';
  private speed = 1;
  private beats: Beat[] = [];
  private input: readonly number[] = [];
  private maxValue = 1;
  /** What the log last rendered, so it only redraws when the step changes. */
  private shown = '';
  /** Whether the current recording is a maze search. */
  private search = false;
  /** Set when the current recording is a data structure. */
  private structure: Structure | null = null;
  private category: AlgorithmInfo['category'] = 'sorting';
  /** Off while the algorithm wheel is open, which has its own keys. */
  keysEnabled = true;

  constructor(handlers: ControlHandlers) {
    const { el } = this;

    el.algoButton.addEventListener('click', () => {
      this.closeMenus();
      handlers.onOpenWheel();
    });
    el.inputButton.addEventListener('click', () => this.toggleMenu(el.inputButton, el.inputMenu));
    document.addEventListener('click', (e) => {
      if (!(e.target as HTMLElement).closest('.picker')) this.closeMenus();
    });

    for (const item of el.inputMenu.querySelectorAll<HTMLButtonElement>('[data-preset]')) {
      item.addEventListener('click', () => {
        this.preset = item.dataset.preset!;
        this.closeMenus();
        this.updateInputLabel();
        handlers.onInputChange();
      });
    }
    el.size.addEventListener('input', () => {
      this.updateInputLabel();
      handlers.onInputChange();
    });

    for (const option of document.querySelectorAll<HTMLButtonElement>('#speed [data-speed]')) {
      option.addEventListener('click', () => {
        this.speed = Number(option.dataset.speed);
        this.updateSpeed();
        handlers.onSpeedChange(this.speed);
      });
    }

    const button = (selector: string, action: () => void) =>
      $(selector).addEventListener('click', (e) => {
        action();
        (e.currentTarget as HTMLElement).blur(); // keep Space bound to play/pause
      });
    button('#shuffle', handlers.onInputChange);
    button('#play', handlers.onToggle);
    button('#step-forward', handlers.onStepForward);
    button('#step-back', handlers.onStepBack);
    button('#view-3d', () => {
      const toggle = $('#view-3d');
      const on = toggle.getAttribute('aria-pressed') !== 'true';
      toggle.setAttribute('aria-pressed', String(on));
      $('#orbit-hint').hidden = !on;
      handlers.onFreeCameraChange(on);
    });

    // The timeline is a custom slider: drag anywhere along it to seek.
    const seekTo = (e: PointerEvent) => {
      const rect = el.timeline.getBoundingClientRect();
      const f = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
      handlers.onSeek(Math.round(f * Number(el.timeline.getAttribute('aria-valuemax') ?? 0)));
    };
    el.timeline.addEventListener('pointerdown', (e) => {
      el.timeline.setPointerCapture(e.pointerId);
      seekTo(e);
    });
    el.timeline.addEventListener('pointermove', (e) => {
      if (el.timeline.hasPointerCapture(e.pointerId)) seekTo(e);
    });

    window.addEventListener('keydown', (e) => {
      if (!this.keysEnabled) return;
      if (e.code === 'Escape') return this.closeMenus();
      if (e.target instanceof HTMLInputElement) return; // the size slider uses the arrow keys
      if (e.code === 'Space') {
        e.preventDefault();
        handlers.onToggle();
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        handlers.onStepForward();
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        handlers.onStepBack();
      }
    });

    this.updateInputLabel();
    this.updateSpeed();
  }

  get algorithmId(): string {
    return this.selected;
  }

  /**
   * Switch the panel between sorting, search and data-structure terms: the legend, and the
   * input menu (a maze size instead of array presets).
   */
  setCategory(category: AlgorithmInfo['category']): void {
    this.category = category;
    const labels = {
      search: ['Frontier', 'Explored', 'Path'],
      structure: ['Peek', 'Push', 'Pop'],
      sorting: ['Compare', 'Swap', 'Sorted'],
    }[category];
    document.querySelectorAll('.legend li').forEach((li, n) => (li.lastChild!.textContent = labels[n]));
    for (const item of this.el.inputMenu.querySelectorAll<HTMLElement>('[data-preset], .menu-section')) item.hidden = category === 'search';
    this.updateInputLabel();
  }

  get inputPreset(): string {
    return this.preset;
  }

  get inputSize(): number {
    return Number(this.el.size.value);
  }

  get speedValue(): number {
    return this.speed;
  }

  setAlgorithms(algorithms: AlgorithmInfo[]): void {
    this.algorithms = algorithms;
    if (!algorithms.some((a) => a.id === this.selected)) this.selected = algorithms[0]?.id ?? '';
    this.showSelected();
  }

  selectAlgorithm(id: string): void {
    this.selected = id;
    this.showSelected();
  }

  /** Show a message at the top of the log, or hide it with null. */
  setStatus(message: string | null, kind: 'info' | 'warning' | 'error' = 'info'): void {
    const { status } = this.el;
    status.hidden = !message;
    status.textContent = message ?? '';
    status.dataset.kind = kind;
  }

  /** A new recording: write up its narration. `view` names the data structure, if it is one. */
  setRecording(input: readonly number[], steps: Step[], view: string | null = null): void {
    this.input = input;
    this.maxValue = Math.max(1, ...input);
    this.structure = view === 'stack' || view === 'queue' ? view : null;
    this.beats = narrate(input, steps, this.structure);
    this.search = steps.some((s) => s.kind === 'visit');
    this.el.historyLabel.textContent = this.structure
      ? 'Earlier operations'
      : this.search
      ? 'Explored so far'
      : steps.some((s) => s.kind === 'split')
      ? 'Earlier this merge'
      : steps.some((s) => s.kind === 'sorted' && s.indices.length === 1)
        ? 'Earlier this pass'
        : 'Earlier steps';
    this.shown = '';
  }

  /** Called every frame. Only touches the DOM when something changed. */
  sync(player: Player): void {
    const { el } = this;
    const total = player.total;
    const frame = player.frame;

    el.play.classList.toggle('playing', player.playing);
    el.play.title = player.playing ? 'Pause (Space)' : 'Play (Space)';
    set(el.stepNow, player.index.toLocaleString());
    set(el.stepTotal, total.toLocaleString());
    const pct = total ? (player.index / total) * 100 : 0;
    el.timelineFill.style.width = `${pct}%`;
    el.timelineThumb.style.left = `${pct}%`;
    el.timeline.setAttribute('aria-valuemax', String(total));
    el.timeline.setAttribute('aria-valuenow', String(player.index));

    // The step being shown: the one animating, or else the last one applied.
    const current = frame ? player.index : player.index - 1;
    const key = `${total}|${current}|${player.finished}`;
    if (key === this.shown) return;
    this.shown = key;

    const n = this.input.length;
    if (this.structure && total > 0 && (current < 0 || player.finished)) {
      const kind = this.structure;
      const { stats, items } = player.state;
      this.renderBeat(current < 0
        ? { ...this.beats[0], tag: 'Ready', tone: 'idle', values: [], footnote: null, segment: 0,
            question: 'Press play to start', answer: `${total.toLocaleString()} operations recorded. Or step through them with the → key.`,
            headline: `Ready to run the ${kind}`,
            sub: kind === 'stack' ? 'Push values onto the pile and pop them back off.' : 'Values join the back of the line and leave from the front.' }
        : { ...this.beats[total - 1], tag: 'Done', tone: 'sorted', values: [], segment: total,
            question: 'All done',
            answer: items.length
              ? `${items.length} value${items.length === 1 ? ' is' : 's are'} still in the ${kind}.`
              : `Every value went in and came back out, ${kind === 'stack' ? 'newest first' : 'in the order it arrived'}.`,
            headline: `${stats.pushes.toLocaleString()} in, ${stats.pops.toLocaleString()} out`,
            sub: `${stats.pushes} ${kind === 'stack' ? 'pushes' : 'enqueues'}, ${stats.pops} ${kind === 'stack' ? 'pops' : 'dequeues'}, ${stats.peeks} peeks.` });
      set(el.logStep, current >= 0 ? `Step ${(current + 1).toLocaleString()}` : '\u00a0');
      return;
    }
    if (this.search && total > 0 && (current < 0 || player.finished)) {
      const { visited, path } = player.state;
      this.renderBeat(current < 0
        ? { ...this.beats[0], tag: 'Ready', tone: 'idle', values: [], footnote: null, segment: 0,
            question: 'Press play to start', answer: `${total.toLocaleString()} steps recorded. Or step through them with the → key.`,
            headline: 'Ready to search the maze', sub: 'From the ring in one corner to the beacon in the other.' }
        : { ...this.beats[total - 1], tag: 'Done', tone: 'sorted', values: [], segment: total,
            question: path ? 'Search complete' : 'No path found',
            answer: path ? `It explored ${visited.size} cells to find a path of ${path.length - 1} moves.` : `It explored ${visited.size} cells without reaching the goal.`,
            headline: path ? `Path of ${path.length - 1} moves` : 'No path found',
            sub: `${visited.size} cells explored.` });
      set(el.logStep, current >= 0 ? `Step ${(current + 1).toLocaleString()}` : '\u00a0');
      return;
    }
    if (total === 0) {
      this.renderBeat({ tag: 'Ready', tone: 'idle', question: 'Recording…', answer: 'Python is running the algorithm on this array.',
        headline: `${n} values`, sub: 'Recording the steps…', values: [], eyebrow: ' ', footnote: null, segment: 0 });
    } else if (current < 0) {
      this.renderBeat({ ...this.beats[0], tag: 'Ready', tone: 'idle', values: [], footnote: null, segment: 0,
        question: 'Press play to start', answer: `${total.toLocaleString()} steps recorded. Or step through them with the → key.`,
        headline: `Ready to sort ${n} values`, sub: 'Press play, or step through with the arrow keys.' });
    } else if (player.finished) {
      const { stats } = player.state;
      const last = this.beats[total - 1];
      this.renderBeat({ ...last, tag: 'Done', tone: 'sorted', values: [], segment: total,
        question: 'All sorted', answer: `${n} values in order after ${total.toLocaleString()} steps.`,
        headline: `All ${n} values sorted`,
        sub: `${stats.comparisons.toLocaleString()} comparisons, ${stats.swaps.toLocaleString()} swaps, ${stats.writes.toLocaleString()} writes.` });
    } else {
      this.renderBeat(this.beats[current], current);
    }
    set(el.logStep, current >= 0 && total ? `Step ${(current + 1).toLocaleString()}` : ' ');
  }

  private renderBeat(beat: Beat, at = -1): void {
    const { el } = this;
    set(el.eyebrow, beat.eyebrow);
    set(el.headline, beat.headline);
    set(el.subline, beat.sub);
    set(el.nowTag, beat.tag);
    el.nowTag.style.background = TONE_COLOR[beat.tone];
    el.nowTag.style.color = TONE_INK[beat.tone];
    this.renderGlyph(el.nowGlyph, beat.values, TONE_COLOR[beat.tone]);
    set(el.nowQuestion, beat.question);
    set(el.nowAnswer, beat.answer);

    el.footnote.hidden = !beat.footnote;
    set(el.footnoteText, beat.footnote ?? '');

    // Earlier comparisons in this pass, newest first, fading with age.
    const recaps: Recap[] = [];
    for (let s = at - 1; s >= beat.segment && s >= 0 && recaps.length < 7; s--) {
      const recap = this.beats[s].recap;
      if (recap) recaps.push(recap);
    }
    el.history.replaceChildren(
      ...recaps.map((recap, age) => {
        const row = document.createElement('div');
        row.className = 'history-row';
        row.style.opacity = String(1 - (0.55 * age) / Math.max(1, recaps.length));
        const glyph = document.createElement('div');
        glyph.className = 'glyph';
        this.renderGlyph(glyph, recap.values, recap.tone === 'swap' ? '#b388ff' : '#3d3f57');
        const text = document.createElement('div');
        text.className = 'history-text';
        text.innerHTML = '<span class="history-title"></span><span class="history-detail"></span>';
        text.children[0].textContent = recap.title;
        text.children[1].textContent = recap.detail;
        const tag = document.createElement('span');
        tag.className = 'history-tag';
        tag.textContent = recap.tag;
        tag.style.color = recap.tone === 'swap' ? '#b388ff' : '#6f6d84';
        tag.style.background = recap.tone === 'swap' ? 'rgba(179,136,255,.14)' : 'rgba(111,109,132,.14)';
        row.append(glyph, text, tag);
        return row;
      }),
    );
  }

  /** Bars scaled to the largest value in the array. */
  private renderGlyph(target: HTMLElement, values: number[], color: string): void {
    target.replaceChildren(
      ...values.map((v) => {
        const bar = document.createElement('i');
        bar.style.height = `${Math.max(8, (v / this.maxValue) * 100)}%`;
        bar.style.background = color;
        return bar;
      }),
    );
  }

  private showSelected(): void {
    set(this.el.algoName, this.algorithms.find((a) => a.id === this.selected)?.name ?? 'None');
  }

  private toggleMenu(button: HTMLButtonElement, menu: HTMLElement): void {
    const open = menu.hidden;
    this.closeMenus();
    menu.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
  }

  private closeMenus(): void {
    this.el.inputMenu.hidden = true;
    this.el.inputButton.setAttribute('aria-expanded', 'false');
  }

  private updateInputLabel(): void {
    const { el } = this;
    set(el.sizeOut, el.size.value);
    const cells = 2 * mazeCells(Number(el.size.value)) + 1;
    set(el.inputName, this.category === 'search' ? `Maze · ${cells}×${cells}` : `${PRESET_NAMES[this.preset]} · ${el.size.value}`);
    for (const item of el.inputMenu.querySelectorAll<HTMLElement>('[data-preset]')) {
      item.setAttribute('aria-selected', String(item.dataset.preset === this.preset));
    }
  }

  private updateSpeed(): void {
    for (const option of document.querySelectorAll<HTMLElement>('#speed [data-speed]')) {
      option.setAttribute('aria-checked', String(Number(option.dataset.speed) === this.speed));
    }
  }
}

function set(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}
