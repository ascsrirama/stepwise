import { ArrayState, type AlgorithmInfo, type Player, type Step } from './playback';

export interface ControlHandlers {
  onAlgorithmChange(): void;
  onInputChange(): void;
  onSpeedChange(speed: number): void;
  onToggle(): void;
  onStepForward(): void;
  onStepBack(): void;
  onSeek(index: number): void;
  onFreeCameraChange(on: boolean): void;
}

/** Shown in the dropdown under "Coming soon" until a .py file with that name exists. */
const COMING_SOON = ['Selection sort', 'Insertion sort', 'Quick sort', 'Heap sort'];

const PRESET_NAMES: Record<string, string> = {
  random: 'Random',
  'nearly-sorted': 'Nearly sorted',
  reversed: 'Reversed',
  'few-unique': 'Few unique',
};

type Tone = 'compare' | 'swap' | 'sorted' | 'idle';

const TONE_COLOR: Record<Tone, string> = { compare: '#5fc4c0', swap: '#f0a35b', sorted: '#7d6fa8', idle: '#4a5884' };
/** Tag text on a filled tag: dark on the bright tones, light on the dim ones. */
const TONE_INK: Record<Tone, string> = { compare: '#0f1324', swap: '#0f1324', sorted: '#e9dfd6', idle: '#e9dfd6' };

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

const fmt = (v: number) => (Number.isInteger(v) ? v.toLocaleString() : String(+v.toFixed(2)));
const range = (lo: number, hi: number) => `a[${lo}:${hi}]`;

/**
 * Replay a recording and write each step up as a question and answer, using the
 * values as they were at that moment. Passes end at each "sorted" step; in the
 * levels view (merge sort) a merge starts at each join.
 */
function narrate(input: readonly number[], steps: Step[]): Beat[] {
  const state = new ArrayState(input);
  const levels = steps.some((s) => s.kind === 'split');
  const passes = Math.max(1, steps.filter((s) => s.kind === 'sorted').length);
  const merges = steps.filter((s) => s.kind === 'join').length;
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
    const eyebrow = levels
      ? joinsSoFar === 0
        ? `Splitting · ${merges} merges ahead`
        : `Merge ${joinsSoFar} / ${merges}`
      : `Pass ${Math.min(sortedSoFar + 1, passes)} / ${passes}`;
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
          const order = a > b ? 'out of order' : 'already in order';
          beat = {
            ...base, tag: 'Compare', tone: 'compare', values: [a, b],
            question: `Is ${fmt(a)} bigger than ${fmt(b)}?`,
            answer: a > b
              ? `Yes. They're out of order${swaps ? ', so the next step swaps them' : ''}.`
              : a === b ? `No, they're equal, so they stay put.` : `No. They're already in order, so they stay put.`,
            headline: `Comparing ${fmt(a)} with ${fmt(b)}`,
            sub: a === b ? `They're equal, so they stay put.` : `${fmt(a)} is ${a > b ? 'larger' : 'smaller'}, so they're ${order}.`,
            recap: {
              values: [a, b], title: `${fmt(a)} vs ${fmt(b)}`,
              detail: swaps ? `${fmt(a)} > ${fmt(b)} — swapped` : a === b ? `${fmt(a)} = ${fmt(b)} — kept` : `${fmt(a)} < ${fmt(b)} — already in order`,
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
          sub: `${fmt(left)} moves ${places} right, toward the sorted end.`,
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
        if (step.indices.length === 1) footnote = `Last pass locked ${fmt(state.values[step.indices[0]])} into a[${step.indices[0]}]`;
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
    algoMenu: $('#algo-menu'),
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

  constructor(private readonly handlers: ControlHandlers) {
    const { el } = this;

    el.algoButton.addEventListener('click', () => this.toggleMenu(el.algoButton, el.algoMenu));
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
    this.renderAlgorithmMenu();
  }

  /** Show a message at the top of the log, or hide it with null. */
  setStatus(message: string | null, kind: 'info' | 'warning' | 'error' = 'info'): void {
    const { status } = this.el;
    status.hidden = !message;
    status.textContent = message ?? '';
    status.dataset.kind = kind;
  }

  /** A new recording: write up its narration. */
  setRecording(input: readonly number[], steps: Step[]): void {
    this.input = input;
    this.maxValue = Math.max(1, ...input);
    this.beats = narrate(input, steps);
    this.el.historyLabel.textContent = steps.some((s) => s.kind === 'split') ? 'Earlier this merge' : 'Earlier this pass';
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
        this.renderGlyph(glyph, recap.values, recap.tone === 'swap' ? '#f0a35b' : '#4a5884');
        const text = document.createElement('div');
        text.className = 'history-text';
        text.innerHTML = '<span class="history-title"></span><span class="history-detail"></span>';
        text.children[0].textContent = recap.title;
        text.children[1].textContent = recap.detail;
        const tag = document.createElement('span');
        tag.className = 'history-tag';
        tag.textContent = recap.tag;
        tag.style.color = recap.tone === 'swap' ? '#f0a35b' : '#8f8aa8';
        tag.style.background = recap.tone === 'swap' ? 'rgba(240,163,91,.12)' : 'rgba(143,138,168,.12)';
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

  private renderAlgorithmMenu(): void {
    const { el } = this;
    const current = this.algorithms.find((a) => a.id === this.selected);
    set(el.algoName, current?.name ?? 'None');

    const items = this.algorithms.map((a) => {
      const item = document.createElement('button');
      item.className = 'menu-item';
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', String(a.id === this.selected));
      item.innerHTML = '<span></span><span class="menu-meta"></span>';
      item.children[0].textContent = a.name;
      item.children[1].textContent = `${a.complexity.average} · ${a.stable ? 'stable' : 'unstable'}`;
      item.addEventListener('click', () => {
        this.selected = a.id;
        this.closeMenus();
        this.renderAlgorithmMenu();
        this.handlers.onAlgorithmChange();
      });
      return item;
    });

    const have = new Set(this.algorithms.map((a) => a.name.toLowerCase()));
    const soon = COMING_SOON.filter((name) => !have.has(name.toLowerCase()));
    const extra: HTMLElement[] = [];
    if (soon.length) {
      const heading = document.createElement('div');
      heading.className = 'menu-section';
      heading.textContent = 'Coming soon';
      extra.push(heading);
      for (const name of soon) {
        const row = document.createElement('div');
        row.className = 'menu-soon';
        row.textContent = name;
        extra.push(row);
      }
    }
    el.algoMenu.replaceChildren(...items, ...extra);
  }

  private toggleMenu(button: HTMLButtonElement, menu: HTMLElement): void {
    const open = menu.hidden;
    this.closeMenus();
    menu.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
  }

  private closeMenus(): void {
    for (const [button, menu] of [
      [this.el.algoButton, this.el.algoMenu],
      [this.el.inputButton, this.el.inputMenu],
    ] as const) {
      menu.hidden = true;
      button.setAttribute('aria-expanded', 'false');
    }
  }

  private updateInputLabel(): void {
    const { el } = this;
    set(el.sizeOut, el.size.value);
    set(el.inputName, `${PRESET_NAMES[this.preset]} · ${el.size.value}`);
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
