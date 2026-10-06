import type { AlgorithmInfo } from './playback';

/** One name on the wheel. `id` is set once a matching .py file has loaded. */
interface Entry {
  id: string | null;
  name: string;
  description: string;
  best: string;
  average: string;
  worst: string;
  space: string;
  stable: boolean;
}

/** Every algorithm the wheel lists, in order. Ones without a .py file show as "Coming soon". */
const CATALOGUE: Omit<Entry, 'id'>[] = [
  { name: 'Bubble sort', best: 'O(n)', average: 'O(n²)', worst: 'O(n²)', space: 'O(1)', stable: true,
    description: 'Sweeps the array again and again, swapping neighbours that are out of order. Each pass carries the largest remaining value to the end.' },
  { name: 'Merge sort', best: 'O(n log n)', average: 'O(n log n)', worst: 'O(n log n)', space: 'O(n)', stable: true,
    description: 'Splits the array in half until every piece holds one value, then merges the pieces back together in order.' },
  { name: 'Selection sort', best: 'O(n²)', average: 'O(n²)', worst: 'O(n²)', space: 'O(1)', stable: false,
    description: 'Finds the smallest remaining value and swaps it into the next open position, one slot at a time.' },
  { name: 'Insertion sort', best: 'O(n)', average: 'O(n²)', worst: 'O(n²)', space: 'O(1)', stable: true,
    description: 'Grows a sorted prefix one value at a time, sliding each new value left until it fits.' },
  { name: 'Quick sort', best: 'O(n log n)', average: 'O(n log n)', worst: 'O(n²)', space: 'O(log n)', stable: false,
    description: 'Picks a pivot, moves smaller values to its left and larger to its right, then sorts each side the same way.' },
  { name: 'Heap sort', best: 'O(n log n)', average: 'O(n log n)', worst: 'O(n log n)', space: 'O(1)', stable: false,
    description: 'Arranges the array into a max-heap, then repeatedly moves the largest value to the end and repairs the heap.' },
  { name: 'Shell sort', best: 'O(n log n)', average: 'O(n^1.3)', worst: 'O(n²)', space: 'O(1)', stable: false,
    description: 'Insertion sort over shrinking gaps, so values can travel far in only a few moves before the final tidy-up.' },
  { name: 'Radix sort', best: 'O(nk)', average: 'O(nk)', worst: 'O(nk)', space: 'O(n + k)', stable: true,
    description: 'Sorts by one digit at a time, least significant first, without ever comparing two values directly.' },
];

/** Names sit this far from the wheel's centre (px, at the 1280×800 design size). */
const RADIUS = 330;
const EASE = 'cubic-bezier(.2,.8,.2,1)';
const pad2 = (n: number) => String(n).padStart(2, '0');

/** The strands of each ring. Each wobbles with its own phase and drift. */
const RINGS = [
  { color: 'rgba(179, 136, 255, 0.85)', phase: 0, drift: 1, scale: 1 },
  { color: 'rgba(94, 234, 212, 0.55)', phase: 2.1, drift: -0.8, scale: 0.8 },
  { color: 'rgba(236, 235, 243, 0.4)', phase: 4, drift: 0.7, scale: 1.15 },
  { color: 'rgba(179, 136, 255, 0.3)', phase: 1.3, drift: -1.2, scale: 0.9 },
];
/** Wobble shape: a few broad lobes, so the rings flow rather than fizz. */
const HARMONICS = [
  { lobes: 2, weight: 1 },
  { lobes: 3, weight: 0.6 },
  { lobes: 5, weight: 0.25 },
];
/** A canvas the orb draws one wavy ring set on. All layers share the same voice. */
interface LayerOptions {
  /** Canvas size in CSS px (square, centred on the dial). */
  size: number;
  /** Resting radius of the rings. */
  radius: number;
  /** Fill the inside with the deep purple body. */
  fill: boolean;
  /** Multiplies the lobe counts: a bigger ring needs more, smaller ripples to read as a voice. */
  lobeScale: number;
  /** Multiplies how far the ripples reach. */
  reach: number;
  /** How wide the tremor's bulge toward the pointer is, in radians². */
  focus: number;
  /** Which way the waves turn: the outer ring follows the spin, the inner orb goes against it. */
  spin: 1 | -1;
  points: number;
}

interface Layer extends LayerOptions {
  ctx: CanvasRenderingContext2D;
}

/**
 * The glowing voice of the wheel: the orb in the hub and the ring around the edge.
 * Spinning the wheel makes them "speak" (louder, choppier ripples); settling on an
 * option makes them tremble toward the pointer.
 */
class Orb {
  private readonly layers: Layer[];
  /** How lively the ripples are: 0 is resting, 1 is mid-speech. Decays back to rest. */
  private energy = 0;
  /** When the last tremor started, in ms, or null if none is playing. */
  private tremorAt: number | null = null;
  private lastFrame = 0;
  private running = false;
  /** How far the wave pattern has turned, and which way the wheel last spun. */
  private turn = 0;
  private direction = 1;
  private readonly calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.3 : 1;

  constructor(layers: [HTMLCanvasElement, LayerOptions][]) {
    // Draw at up to 2× for sharp lines, less on the big outer canvas to keep it cheap.
    this.layers = layers.map(([canvas, options]) => {
      const resolution = Math.min(2, 900 / options.size);
      canvas.width = canvas.height = Math.round(options.size * resolution);
      canvas.style.width = canvas.style.height = `${options.size}px`;
      const ctx = canvas.getContext('2d')!;
      ctx.scale(resolution, resolution);
      return { ...options, ctx };
    });
  }

  /** The wheel turned (1 or -1): a burst of speech. */
  speak(direction: number): void {
    this.direction = Math.sign(direction) || 1;
    this.energy = Math.min(1, this.energy + 0.5);
    this.tremorAt = null;
  }

  /** The wheel settled on an option: tremble toward it. */
  tremble(): void {
    this.tremorAt = performance.now();
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastFrame = performance.now();
    requestAnimationFrame((now) => this.frame(now));
  }

  stop(): void {
    this.running = false;
  }

  private frame(now: number): void {
    if (!this.running) return;
    const dt = Math.min(0.1, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    this.energy *= Math.exp(-dt / 0.7);
    // The waves drift slowly at rest and turn faster while the wheel is spinning.
    this.turn += dt * (0.12 + 1.4 * this.energy) * this.direction * this.calm;

    const t = now / 1000;
    // Speech isn't a steady hum: chop the energy into syllable-like bursts.
    const syllables = 0.6 + 0.4 * Math.abs(Math.sin(t * 5.1) * Math.sin(t * 2.3 + 1));
    const amplitude = (1.6 + 8 * this.energy * syllables) * this.calm;
    const speed = 0.35 + 1.3 * this.energy;

    // A fast tremor centred on the pointer direction (to the right), fading over ~0.9s.
    let tremor = 0;
    if (this.tremorAt !== null) {
      const age = (now - this.tremorAt) / 1000;
      if (age > 0.9) this.tremorAt = null;
      else if (age >= 0) tremor = 7 * this.calm * Math.exp(-age * 4.5) * Math.sin(age * 2 * Math.PI * 9);
    }

    for (const layer of this.layers) this.draw(layer, t, amplitude, speed, tremor);
    requestAnimationFrame((next) => this.frame(next));
  }

  private draw(layer: Layer, t: number, amplitude: number, speed: number, tremor: number): void {
    const { ctx, size, radius, lobeScale, reach, focus, points } = layer;
    const turn = this.turn * layer.spin;
    const c = size / 2;
    ctx.clearRect(0, 0, size, size);

    const shape = (ring: (typeof RINGS)[number]) => {
      ctx.beginPath();
      for (let p = 0; p <= points; p++) {
        const a = (p / points) * Math.PI * 2;
        let r = radius;
        for (const { lobes, weight } of HARMONICS) {
          const wave = Math.sin(lobes * lobeScale * (a - turn) + ring.phase * lobes * 0.37 + t * ring.drift * speed * (0.6 + 0.25 * lobes));
          r += amplitude * reach * ring.scale * weight * wave;
        }
        // The tremor bulges the side facing the selected name most.
        const facing = Math.atan2(Math.sin(a), Math.cos(a));
        r += reach * (tremor * Math.exp(-(facing * facing) / focus) + tremor * 0.25);
        const x = c + r * Math.cos(a);
        const y = c + r * Math.sin(a);
        if (p === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
    };

    if (layer.fill) {
      // A dark body with a faint violet haze toward the rim, a little brighter while speaking.
      shape(RINGS[0]);
      const body = ctx.createRadialGradient(c, c, 0, c, c, radius + 10);
      body.addColorStop(0, 'rgba(8, 8, 16, 0.95)');
      body.addColorStop(0.75, 'rgba(18, 14, 34, 0.95)');
      body.addColorStop(1, `rgba(60, 40, 110, ${0.45 + 0.25 * this.energy})`);
      ctx.fillStyle = body;
      ctx.fill();
    }

    // Fine strands with only a faint haze, like orbit paths rather than neon.
    ctx.save();
    ctx.lineWidth = 1.1;
    for (const ring of RINGS) {
      ctx.shadowColor = ring.color;
      ctx.shadowBlur = 2 + 3 * this.energy;
      ctx.strokeStyle = ring.color;
      shape(ring);
      ctx.stroke();
    }
    ctx.restore();
  }
}

const TEMPLATE = `
  <div class="wheel-stage" tabindex="-1">
    <div class="wheel-title">
      <div class="brand">Sorting 3D</div>
      <div class="wheel-kicker">Choose an algorithm</div>
    </div>

    <div class="dial">
      <canvas class="dial-aura"></canvas>
      <div class="dial-ticks"></div>
      <div class="dial-mask"></div>
      <div class="dial-inner"></div>
      <canvas class="dial-orb"></canvas>
      <div class="dial-hub"><span class="dial-hub-value"></span><span class="dial-hub-label">average</span></div>
      <div class="dial-pointer"></div>
      <div class="dial-pointer-head"></div>
      <div class="dial-names"></div>
    </div>

    <div class="wheel-detail">
      <div class="wheel-meta"><span class="wheel-counter"></span><span class="wheel-status"></span></div>
      <div class="wheel-name"></div>
      <p class="wheel-description"></p>
      <div class="wheel-complexity">
        <div><span>Best</span><b data-cx="best"></b></div>
        <div><span>Average</span><b data-cx="average"></b></div>
        <div><span>Worst</span><b data-cx="worst"></b></div>
        <div><span>Space</span><b data-cx="space"></b></div>
      </div>
      <div class="wheel-stability"><i></i><span></span></div>
      <div class="wheel-actions">
        <button class="wheel-load"></button>
        <button class="wheel-arrow" data-step="-1" title="Previous (↑)" aria-label="Previous algorithm">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="m18 15-6-6-6 6" /></svg>
        </button>
        <button class="wheel-arrow" data-step="1" title="Next (↓)" aria-label="Next algorithm">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="m6 9 6 6 6-6" /></svg>
        </button>
      </div>
    </div>

    <div class="wheel-hints">
      <span><kbd>Scroll</kbd> spin</span>
      <span><kbd>↑ ↓</kbd> step</span>
      <span><kbd>Enter</kbd> load</span>
      <button class="wheel-back" hidden><kbd>Esc</kbd> back</button>
      <span>or click a name</span>
    </div>
  </div>`;

/**
 * The full-screen algorithm chooser: a dial of algorithm names you spin with the
 * scroll wheel, arrow keys or a click, with the selected one's details beside it.
 */
export class AlgorithmWheel {
  private readonly stage: HTMLElement;
  private readonly names: HTMLElement;
  private entries: Entry[] = CATALOGUE.map((c) => ({ ...c, id: null }));
  private nameEls: HTMLElement[] = [];
  /** Unbounded position: each step adds or subtracts one, so spins keep going the same way. */
  private pos = 0;
  /** Each name's last angle, so a wrap-around animates the short way round. */
  private angles: number[] = [];
  private pythonReady = false;
  private closable = false;
  private lastWheel = 0;
  private orb!: Orb;
  /** Fires shortly after the wheel stops turning, to make the orb tremble. */
  private settleTimer = 0;

  constructor(
    private readonly root: HTMLElement,
    private readonly onLoad: (id: string) => void,
    private readonly onClose: () => void,
  ) {
    root.innerHTML = TEMPLATE;
    this.orb = new Orb([
      [this.q<HTMLCanvasElement>('.dial-orb'), { size: 300, radius: 96, fill: true, lobeScale: 1, reach: 1, focus: 0.5, points: 144, spin: -1 }],
      // The outer ring sits where the dial's edge was, just outside the tick marks.
      [this.q<HTMLCanvasElement>('.dial-aura'), { size: 720, radius: 298, fill: false, lobeScale: 2, reach: 1, focus: 0.12, points: 360, spin: 1 }],
    ]);
    this.stage = this.q('.wheel-stage');
    this.names = this.q('.dial-names');

    this.q('.wheel-load').addEventListener('click', () => this.load());
    this.q('.wheel-back').addEventListener('click', () => this.close());
    for (const arrow of root.querySelectorAll<HTMLElement>('[data-step]')) {
      arrow.addEventListener('click', () => this.step(Number(arrow.dataset.step)));
    }
    root.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        // One notch per spin; touchpads send bursts of small deltas, so throttle them.
        const now = performance.now();
        if (now - this.lastWheel < 160 || Math.abs(e.deltaY) < 4) return;
        this.lastWheel = now;
        this.step(e.deltaY > 0 ? 1 : -1);
      },
      { passive: false },
    );
    window.addEventListener('keydown', (e) => {
      if (!this.isOpen) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowRight') this.step(1);
      else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') this.step(-1);
      else if (e.key === 'Enter') this.load();
      else if (e.key === 'Escape') this.close();
      else return;
      e.preventDefault();
    });
    new ResizeObserver(() => this.fit()).observe(root);

    this.buildNames();
    this.render();
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  /** Python has loaded: match its algorithms to the wheel's names. Unlisted ones are added at the end. */
  setAlgorithms(algorithms: AlgorithmInfo[]): void {
    const loaded = new Map(algorithms.map((a) => [a.name.toLowerCase(), a]));
    const fromFile = (a: AlgorithmInfo): Entry => ({
      id: a.id, name: a.name, description: a.description, stable: a.stable,
      best: a.complexity.best, average: a.complexity.average, worst: a.complexity.worst, space: a.complexity.space,
    });
    const listed = CATALOGUE.map((c) => {
      const a = loaded.get(c.name.toLowerCase());
      loaded.delete(c.name.toLowerCase());
      return a ? fromFile(a) : { ...c, id: null };
    });
    this.entries = [...listed, ...[...loaded.values()].map(fromFile)];
    this.pythonReady = true;
    this.buildNames();
    this.render();
  }

  /** Show the wheel on `id`. `closable` adds a way back to the visualizer. */
  open(id: string | null, closable: boolean): void {
    const i = this.entries.findIndex((e) => e.id === id);
    if (i >= 0) this.pos = i;
    this.closable = closable;
    this.q('.wheel-back').hidden = !closable;
    this.root.hidden = false;
    this.render();
    this.fit();
    this.stage.focus();
    this.orb.start();
    this.orb.tremble();
  }

  close(): void {
    if (!this.closable || !this.isOpen) return;
    this.root.hidden = true;
    this.orb.stop();
    this.onClose();
  }

  private get selected(): number {
    const n = this.entries.length;
    return ((this.pos % n) + n) % n;
  }

  private step(by: number): void {
    this.pos += by;
    this.render();
    if (by === 0) return;
    this.orb.speak(by);
    // Once the spin has settled (it eases out over ~0.55s), tremble on the chosen name.
    clearTimeout(this.settleTimer);
    this.settleTimer = window.setTimeout(() => this.orb.tremble(), 420);
  }

  /** Spin to entry i the short way round. */
  private goTo(i: number): void {
    const n = this.entries.length;
    let by = (((i - this.selected) % n) + n) % n;
    if (by > n / 2) by -= n;
    this.step(by);
  }

  private load(): void {
    const entry = this.entries[this.selected];
    if (!entry.id || !this.pythonReady) return;
    this.root.hidden = true;
    this.orb.stop();
    this.onLoad(entry.id);
  }

  private buildNames(): void {
    this.angles = [];
    this.nameEls = this.entries.map((entry, i) => {
      const el = document.createElement('button');
      el.className = 'dial-name';
      el.innerHTML = '<span class="dial-name-inner"><span class="dial-num"></span><span class="dial-label"></span></span>';
      el.querySelector('.dial-num')!.textContent = pad2(i + 1);
      el.querySelector('.dial-label')!.textContent = entry.name;
      if (this.pythonReady && !entry.id) {
        const soon = document.createElement('span');
        soon.className = 'dial-soon';
        soon.textContent = 'Soon';
        el.firstElementChild!.append(soon);
      }
      el.addEventListener('click', () => this.goTo(i));
      return el;
    });
    this.names.replaceChildren(...this.nameEls);
  }

  private render(): void {
    const n = this.entries.length;
    const stepAngle = 360 / n;
    const sel = this.selected;

    this.nameEls.forEach((el, i) => {
      let rel = (((i - this.pos) % n) + n) % n;
      if (rel > n / 2) rel -= n;
      let angle = rel * stepAngle;
      const prev = this.angles[i];
      if (prev !== undefined) {
        while (angle - prev > 180) angle -= 360;
        while (prev - angle > 180) angle += 360;
      }
      this.angles[i] = angle;
      const distance = Math.abs(rel);
      el.style.transform = `rotate(${angle}deg) translateX(${RADIUS}px) rotate(${-angle}deg) translateY(-50%)`;
      el.style.opacity = String([1, 0.55, 0.22][distance] ?? 0);
      el.style.pointerEvents = distance >= 3 ? 'none' : 'auto';
      el.tabIndex = distance >= 3 ? -1 : 0;
      el.classList.toggle('active', distance === 0);
    });

    const ticks = this.q('.dial-ticks');
    ticks.style.background =
      `repeating-conic-gradient(from -1deg, #6f6d84 0 2deg, transparent 2deg ${stepAngle}deg), ` +
      'repeating-conic-gradient(#1c1d2b 0 0.7deg, transparent 0.7deg 5.625deg)';
    ticks.style.transform = `rotate(${-this.pos * stepAngle}deg)`;
    ticks.style.transition = `transform .55s ${EASE}`;

    const cur = this.entries[sel];
    const ready = Boolean(cur.id);
    this.q('.dial-hub-value').textContent = cur.average.replace(/^O\((.*)\)$/, '$1');
    this.q('.wheel-counter').textContent = `Algorithm ${pad2(sel + 1)} / ${pad2(n)}`;
    const status = this.q('.wheel-status');
    status.textContent = !this.pythonReady ? 'Loading' : ready ? 'Ready' : 'Coming soon';
    status.classList.toggle('ready', ready);
    this.q('.wheel-name').textContent = cur.name;
    this.q('.wheel-description').textContent = cur.description;
    for (const cell of this.root.querySelectorAll<HTMLElement>('[data-cx]')) {
      cell.textContent = cur[cell.dataset.cx as 'best' | 'average' | 'worst' | 'space'];
    }
    this.q('.wheel-stability i').classList.toggle('stable', cur.stable);
    this.q('.wheel-stability span').textContent = cur.stable
      ? 'Stable: equal values keep their original order'
      : 'Not stable: equal values may change order';

    const load = this.q<HTMLButtonElement>('.wheel-load');
    const canLoad = ready && this.pythonReady;
    load.disabled = !canLoad;
    if (!this.pythonReady) load.textContent = 'Starting Python…';
    else if (ready) load.textContent = 'Load into gantry';
    else {
      // The filename stays lowercase, as it should be typed.
      const file = document.createElement('code');
      file.textContent = `${cur.name.split(' ')[0].toLowerCase()}_sort.py`;
      load.replaceChildren('Add ', file, ' to enable');
    }
  }

  /** The design is drawn at 1280×800; scale it to fit the window. */
  private fit(): void {
    if (!this.isOpen) return;
    const scale = Math.min(this.root.clientWidth / 1280, this.root.clientHeight / 800);
    this.stage.style.transform = `translate(-50%, -50%) scale(${scale})`;
  }

  private q<T extends HTMLElement = HTMLElement>(selector: string): T {
    return this.root.querySelector<T>(selector)!;
  }
}
