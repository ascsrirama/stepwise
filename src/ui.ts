import type { AlgorithmInfo, Player } from './playback';

export interface ControlHandlers {
  onAlgorithmChange(): void;
  onInputChange(): void;
  onSpeedChange(speed: number): void;
  onToggle(): void;
  onStepForward(): void;
  onStepBack(): void;
  onReset(): void;
  onSeek(index: number): void;
}

const $ = <T extends HTMLElement>(selector: string) => {
  const el = document.querySelector<T>(selector);
  if (!el) throw new Error(`Missing element ${selector}`);
  return el;
};

/** Slider 0..100 maps exponentially to a 0.25× to 1000× speed multiplier. */
const sliderToSpeed = (v: number) => 0.25 * 4000 ** (v / 100);

const formatSpeed = (s: number) => `${s < 1 ? s.toFixed(2) : s < 10 ? s.toFixed(1) : Math.round(s)}×`;

export class Controls {
  private readonly algorithm = $<HTMLSelectElement>('#algorithm');
  private readonly preset = $<HTMLSelectElement>('#preset');
  private readonly size = $<HTMLInputElement>('#size');
  private readonly speed = $<HTMLInputElement>('#speed');
  private readonly scrub = $<HTMLInputElement>('#scrub');
  private readonly play = $<HTMLButtonElement>('#play');

  private readonly text = {
    sizeOut: $('#size-out'),
    speedOut: $('#speed-out'),
    description: $('#algo-description'),
    status: $('#algo-status'),
    best: $('#cx-best'),
    average: $('#cx-average'),
    worst: $('#cx-worst'),
    space: $('#cx-space'),
    stable: $('#cx-stable'),
    comparisons: $('#stat-comparisons'),
    swaps: $('#stat-swaps'),
    writes: $('#stat-writes'),
    progress: $('#stat-progress'),
  };

  constructor(handlers: ControlHandlers) {
    this.algorithm.addEventListener('change', handlers.onAlgorithmChange);
    this.preset.addEventListener('change', handlers.onInputChange);
    this.size.addEventListener('input', () => {
      this.text.sizeOut.textContent = this.size.value;
      handlers.onInputChange();
    });
    this.speed.addEventListener('input', () => handlers.onSpeedChange(this.speedValue));
    this.scrub.addEventListener('input', () => handlers.onSeek(Number(this.scrub.value)));

    const button = (selector: string, action: () => void) =>
      $(selector).addEventListener('click', (e) => {
        action();
        (e.currentTarget as HTMLElement).blur(); // keep Space bound to play/pause
      });
    button('#shuffle', handlers.onInputChange);
    button('#play', handlers.onToggle);
    button('#step-forward', handlers.onStepForward);
    button('#step-back', handlers.onStepBack);
    button('#reset', handlers.onReset);

    window.addEventListener('keydown', (e) => {
      const target = e.target as HTMLElement;
      if (target instanceof HTMLSelectElement) return;
      if (e.code === 'Space') {
        e.preventDefault();
        handlers.onToggle();
      } else if (!(target instanceof HTMLInputElement)) {
        if (e.code === 'ArrowRight') handlers.onStepForward();
        if (e.code === 'ArrowLeft') handlers.onStepBack();
      }
    });

    this.text.sizeOut.textContent = this.size.value;
    this.text.speedOut.textContent = formatSpeed(this.speedValue);
  }

  get algorithmId(): string {
    return this.algorithm.value;
  }

  get inputPreset(): string {
    return this.preset.value;
  }

  get inputSize(): number {
    return Number(this.size.value);
  }

  get speedValue(): number {
    return sliderToSpeed(Number(this.speed.value));
  }

  setAlgorithms(algorithms: AlgorithmInfo[]): void {
    this.algorithm.replaceChildren(...algorithms.map((a) => new Option(a.name, a.id)));
  }

  /** Show a message under the algorithm description, or hide it with null. */
  setStatus(message: string | null, kind: 'info' | 'warning' | 'error' = 'info'): void {
    const el = this.text.status;
    el.hidden = !message;
    el.textContent = message ?? '';
    el.dataset.kind = kind;
  }

  showAlgorithm(algorithm: AlgorithmInfo): void {
    const t = this.text;
    t.description.textContent = algorithm.description;
    t.best.textContent = algorithm.complexity.best;
    t.average.textContent = algorithm.complexity.average;
    t.worst.textContent = algorithm.complexity.worst;
    t.space.textContent = algorithm.complexity.space;
    t.stable.textContent = algorithm.stable ? 'Yes' : 'No';
  }

  /** Called every frame. Only touches the DOM when something actually changed. */
  sync(player: Player): void {
    const { stats } = player.state;
    const t = this.text;
    set(t.comparisons, stats.comparisons.toLocaleString());
    set(t.swaps, stats.swaps.toLocaleString());
    set(t.writes, stats.writes.toLocaleString());
    set(t.progress, `${player.index.toLocaleString()} / ${player.total.toLocaleString()}`);
    set(t.speedOut, formatSpeed(this.speedValue));
    set(this.play, player.playing ? 'Pause' : player.finished && player.total > 0 ? 'Replay' : 'Play');
    this.play.classList.toggle('active', player.playing);

    if (this.scrub.max !== String(player.total)) this.scrub.max = String(player.total);
    if (document.activeElement !== this.scrub) this.scrub.value = String(player.index);
  }
}

function set(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}
