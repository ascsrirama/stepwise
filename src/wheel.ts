import type { AlgorithmInfo } from './playback';

/** The two wheels the switch flips between. */
type WheelName = 'algorithms' | 'pathfinding' | 'structures';

/** One name on a wheel. `id` is set once a matching .py file has loaded. */
interface Entry {
  id: string | null;
  name: string;
  kind: 'Sorting' | 'Searching' | 'Data structure';
  description: string;
  best: string;
  average: string;
  worst: string;
  space: string;
  stable: boolean;
  /** Searching only: whether it always finds the shortest path. */
  shortest?: boolean;
  /** Headings for the four tiles, if not Best / Average / Worst / Space. */
  labels?: [string, string, string, string];
}

type Listing = Omit<Entry, 'id'>;

const sorting = (entry: Omit<Listing, 'kind'>): Listing => ({ ...entry, kind: 'Sorting' });

/** The algorithms wheel, in order. Ones without a .py file show as "Coming soon". */
const ALGORITHMS: Listing[] = [
  sorting({ name: 'Bubble sort', best: 'O(n)', average: 'O(n²)', worst: 'O(n²)', space: 'O(1)', stable: true,
    description: 'Sweeps the array again and again, swapping neighbours that are out of order. Each pass carries the largest remaining value to the end.' }),
  sorting({ name: 'Merge sort', best: 'O(n log n)', average: 'O(n log n)', worst: 'O(n log n)', space: 'O(n)', stable: true,
    description: 'Splits the array in half until every piece holds one value, then merges the pieces back together in order.' }),
  sorting({ name: 'Selection sort', best: 'O(n²)', average: 'O(n²)', worst: 'O(n²)', space: 'O(1)', stable: false,
    description: 'Finds the smallest remaining value and swaps it into the next open position, one slot at a time.' }),
  sorting({ name: 'Insertion sort', best: 'O(n)', average: 'O(n²)', worst: 'O(n²)', space: 'O(1)', stable: true,
    description: 'Grows a sorted prefix one value at a time, sliding each new value left until it fits.' }),
  sorting({ name: 'Quick sort', best: 'O(n log n)', average: 'O(n log n)', worst: 'O(n²)', space: 'O(log n)', stable: false,
    description: 'Picks a pivot, moves smaller values to its left and larger to its right, then sorts each side the same way.' }),
  sorting({ name: 'Heap sort', best: 'O(n log n)', average: 'O(n log n)', worst: 'O(n log n)', space: 'O(1)', stable: false,
    description: 'Arranges the array into a max-heap, then repeatedly moves the largest value to the end and repairs the heap.' }),
  sorting({ name: 'Shell sort', best: 'O(n log n)', average: 'O(n^1.3)', worst: 'O(n²)', space: 'O(1)', stable: false,
    description: 'Insertion sort over shrinking gaps, so values can travel far in only a few moves before the final tidy-up.' }),
  sorting({ name: 'Radix sort', best: 'O(nk)', average: 'O(nk)', worst: 'O(nk)', space: 'O(n + k)', stable: true,
    description: 'Sorts by one digit at a time, least significant first, without ever comparing two values directly.' }),
];

/** The pathfinding wheel: searches that run on a maze or a graph. Each is a .py file with a search(g) function. */
const PATHFINDING: Listing[] = [
  { name: 'Breadth-first search', kind: 'Searching', best: 'O(1)', average: 'O(V + E)', worst: 'O(V + E)', space: 'O(V)', stable: false, shortest: true,
    description: 'Explores the maze in rings, nearest cells first, so the first time it reaches the goal is by the shortest route.' },
  { name: 'Depth-first search', kind: 'Searching', best: 'O(1)', average: 'O(V + E)', worst: 'O(V + E)', space: 'O(V)', stable: false, shortest: false,
    description: 'Dives down one corridor as far as it can, backing up only at dead ends. It finds a way, but usually not the shortest.' },
];

/** The data-structures wheel. Each is a .py file with a run(line, values) function. */
const STRUCTURES: Listing[] = [
  { name: 'Stack', kind: 'Data structure', best: 'O(1)', average: 'O(1)', worst: 'O(1)', space: 'O(n)', stable: false,
    labels: ['Push', 'Pop', 'Peek', 'Space'],
    description: 'Last in, first out: like a pile of plates, you add to the top and take from the top. Depth-first search runs on one.' },
  { name: 'Queue', kind: 'Data structure', best: 'O(1)', average: 'O(1)', worst: 'O(1)', space: 'O(n)', stable: false,
    labels: ['Enqueue', 'Dequeue', 'Peek', 'Space'],
    description: 'First in, first out: like a line at a counter, you join at the back and leave from the front. Breadth-first search runs on one.' },
];

/**
 * Launching morphs the wheel into the visualizer: each pair here is a wheel element and the
 * app element it turns into (a View Transition name joins them).
 */
const SHARED: [wheel: string, app: string, name: string][] = [
  ['.wheel-top', '.topbar', 'launch-top'],
  ['.brand', '.topbar .brand', 'launch-brand'],
  ['.wheel-detail', '.screen', 'launch-window'],
  ['.wheel-name', '.headline', 'launch-title'],
];

/** The explorer panel's heading for each wheel. */
const PANEL: Record<WheelName, string> = { algorithms: 'algorithm explorer', pathfinding: 'pathfinding explorer', structures: 'structure explorer' };

/** The command on the wheel's prompt line, as if listing that wheel's folder. */
const KICKER: Record<WheelName, string> = { algorithms: 'ls ./algorithms', pathfinding: 'ls ./pathfinding', structures: 'ls ./data-structures' };

/** Names sit this far from the wheel's centre (px, at the design size). */
const RADIUS = 330;
/** Names are spaced at least this tightly, as if there were always 8 or more. */
const MIN_SLOTS = 8;
const EASE = 'cubic-bezier(.2,.8,.2,1)';
const pad2 = (n: number) => String(n).padStart(2, '0');

/** The strands of each ring. Each wobbles with its own phase and drift. */
const RINGS = [
  { phase: 0, drift: 1, scale: 1 },
  { phase: 2.1, drift: -0.8, scale: 0.8 },
  { phase: 4, drift: 0.7, scale: 1.15 },
  { phase: 1.3, drift: -1.2, scale: 0.9 },
];
type Rgba = [number, number, number, number];

/** Each wheel's colours: one per ring strand, plus the haze at the orb's rim. */
const PALETTES: Record<WheelName, { rings: Rgba[]; haze: [number, number, number] }> = {
  // Violet, with an amber strand (the site's --neon gradient).
  algorithms: {
    rings: [[139, 123, 255, 0.85], [255, 182, 71, 0.45], [243, 241, 255, 0.4], [139, 123, 255, 0.3]],
    haze: [52, 40, 130],
  },
  // Amber, with a violet strand.
  pathfinding: {
    rings: [[255, 182, 71, 0.85], [139, 123, 255, 0.45], [243, 241, 255, 0.4], [255, 182, 71, 0.3]],
    haze: [110, 60, 20],
  },
  // Cyan, with a lavender strand.
  structures: {
    rings: [[92, 225, 255, 0.85], [201, 184, 255, 0.5], [243, 241, 255, 0.4], [92, 225, 255, 0.3]],
    haze: [24, 60, 110],
  },
};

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

  /** The colours on screen, easing toward the target palette. */
  private colors: Rgba[] = PALETTES.algorithms.rings.map((c) => [...c] as Rgba);
  private haze = [...PALETTES.algorithms.haze];
  private palette = PALETTES.algorithms;

  /** Cross-fade to another wheel's colours. */
  setPalette(name: keyof typeof PALETTES): void {
    this.palette = PALETTES[name];
  }

  private ringColor(n: number): string {
    const [r, g, b, a] = this.colors[n];
    return `rgba(${r | 0}, ${g | 0}, ${b | 0}, ${a})`;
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
    // Ease the colours toward the current palette (about half a second to cross-fade).
    const ease = 1 - Math.exp(-dt * 7);
    this.colors.forEach((color, n) => color.forEach((v, k) => (color[k] = v + (this.palette.rings[n][k] - v) * ease)));
    this.haze.forEach((v, k) => (this.haze[k] = v + (this.palette.haze[k] - v) * ease));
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
      // A dark body with a faint haze toward the rim, a little brighter while speaking.
      shape(RINGS[0]);
      const body = ctx.createRadialGradient(c, c, 0, c, c, radius + 10);
      body.addColorStop(0, 'rgba(10, 10, 38, 0.95)');
      body.addColorStop(0.75, 'rgba(27, 18, 68, 0.95)');
      const [hr, hg, hb] = this.haze.map((v) => v | 0);
      body.addColorStop(1, `rgba(${hr}, ${hg}, ${hb}, ${0.45 + 0.25 * this.energy})`);
      ctx.fillStyle = body;
      ctx.fill();
    }

    // Fine strands with only a faint haze, like orbit paths rather than neon.
    ctx.save();
    ctx.lineWidth = 1.1;
    RINGS.forEach((ring, n) => {
      const color = this.ringColor(n);
      ctx.shadowColor = color;
      ctx.shadowBlur = 2 + 3 * this.energy;
      ctx.strokeStyle = color;
      shape(ring);
      ctx.stroke();
    });
    ctx.restore();
  }
}

const TEMPLATE = `
  <!-- A painterly backdrop: broad strokes of the app's colours, roughened by turbulence. -->
  <svg class="wheel-paint" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <filter id="wheel-brush" x="-20%" y="-30%" width="140%" height="160%">
        <feTurbulence type="fractalNoise" baseFrequency="0.004 0.045" numOctaves="3" seed="11" />
        <feDisplacementMap in="SourceGraphic" scale="70" />
        <feGaussianBlur stdDeviation="1.2" />
      </filter>
    </defs>
    <g filter="url(#wheel-brush)">
      <ellipse cx="180" cy="120" rx="420" ry="46" fill="#4b4799" opacity=".35" transform="rotate(-14 180 120)" />
      <ellipse cx="260" cy="190" rx="300" ry="22" fill="#8b7bff" opacity=".10" transform="rotate(-16 260 190)" />
      <ellipse cx="1400" cy="80" rx="380" ry="34" fill="#8b7bff" opacity=".09" transform="rotate(-8 1400 80)" />
      <ellipse cx="1320" cy="760" rx="520" ry="60" fill="#4b4799" opacity=".32" transform="rotate(-12 1320 760)" />
      <ellipse cx="1240" cy="820" rx="420" ry="28" fill="#8b7bff" opacity=".11" transform="rotate(-10 1240 820)" />
      <ellipse cx="120" cy="780" rx="360" ry="40" fill="#5ce1ff" opacity=".05" transform="rotate(-18 120 780)" />
      <ellipse cx="780" cy="560" rx="260" ry="16" fill="#5ce1ff" opacity=".04" transform="rotate(-6 780 560)" />
    </g>
  </svg>

  <div class="wheel-stage" tabindex="-1" data-view="hero">
    <header class="wheel-top">
      <div class="brand" role="img" aria-label="Stepwise"><span class="brand-bar"><i></i><i></i><i></i></span><span class="brand-screen"><span class="brand-ps">&gt;</span>stepwise<span class="caret">&#x258C;</span></span></div>
      <div class="prompt wheel-prompt"><span class="ps">rama@asc</span>:<span class="path">~/stepwise</span>$ <span class="wheel-kicker"></span><span class="caret">&#x258C;</span></div>
      <nav class="wheel-switch" role="tablist" aria-label="Wheel">
        <button role="tab" data-wheel="algorithms"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M4 20V12M9 20V6M14 20V10M19 20V4" /></svg>algorithms</button>
        <button role="tab" data-wheel="pathfinding"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="5" r="2.2" /><circle cx="5" cy="18" r="2.2" /><circle cx="19" cy="18" r="2.2" /><path d="M11 7 6 16M13 7l5 9M7.2 18h9.6" /></svg>pathfinding</button>
        <button role="tab" data-wheel="structures"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 3 20 7.5v9L12 21l-8-4.5v-9L12 3Z" /><path d="M4 7.5 12 12l8-4.5M12 12v9" /></svg>data-structures</button>
      </nav>
    </header>

    <section class="wheel-hero">
      <h1>Learn algorithms<br /><span>step by step.</span></h1>
      <p>An interactive way to see, follow and understand the algorithms under everyday software, one comparison at a time.</p>
      <div class="wheel-hero-actions">
        <button class="wheel-start">start learning <span aria-hidden="true">&rsaquo;</span></button>
        <button class="wheel-explore" data-go="explore">explore algorithms</button>
      </div>
    </section>

    <section class="wheel-panel" aria-hidden="true">
      <div class="wheel-panel-head">
        <i></i><span class="wheel-panel-title"></span><span class="wheel-chip"></span>
        <span class="wheel-count"></span>
        <button class="wheel-nudge" data-step="-1" title="Previous (↑)" aria-label="Previous">&lsaquo;</button>
        <button class="wheel-nudge" data-step="1" title="Next (↓)" aria-label="Next">&rsaquo;</button>
      </div>
    </section>

    <div class="dial">
      <div class="dial-outer">
        <canvas class="dial-aura"></canvas>
        <div class="dial-ticks"></div>
        <div class="dial-mask"></div>
        <div class="dial-inner"></div>
        <div class="dial-pointer"></div>
        <div class="dial-pointer-head"></div>
        <div class="dial-names"></div>
      </div>
      <canvas class="dial-orb"></canvas>
      <div class="dial-hub"><span class="dial-hub-value"></span><span class="dial-hub-label">average</span></div>
    </div>

    <!-- Thresholds the alpha of blurred text, so two blurring words melt into each other. -->
    <svg width="0" height="0" style="position:absolute" aria-hidden="true">
      <filter id="wheel-morph" x="-20%" y="-50%" width="140%" height="200%">
        <feColorMatrix in="SourceGraphic" type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 255 -140" />
      </filter>
    </svg>

    <div class="wheel-detail win">
      <div class="win-bar">
        <span class="win-title">rama@asc: ~/stepwise &mdash; <span class="wheel-file"></span></span>
        <span class="win-meta wheel-of"></span>
        <span class="win-ctl" aria-hidden="true"><i>&#x2500;</i><i>&#x2610;</i><i>&#x2715;</i></span>
      </div>
      <div class="wheel-body">
      <div class="wheel-meta"><span class="wheel-counter"></span><span class="wheel-status"></span></div>
      <div class="wheel-name"></div>
      <p class="wheel-description"></p>
      <div class="wheel-complexity">
        <div><span data-cx-label>Best</span><b data-cx="best"></b></div>
        <div><span data-cx-label>Average</span><b data-cx="average"></b></div>
        <div><span data-cx-label>Worst</span><b data-cx="worst"></b></div>
        <div><span data-cx-label>Space</span><b data-cx="space"></b></div>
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
    </div>

    <footer class="wheel-hints">
      <span><kbd>Scroll</kbd> spin</span>
      <span><kbd>↑</kbd><kbd>↓</kbd> step</span>
      <span><kbd>Enter</kbd> launch</span>
      <button class="wheel-back" hidden><kbd>Esc</kbd> back</button>
      <span>or click a name to jump to it</span>
    </footer>
  </div>`;

/** Text that morphs when you swap wheels, in the order the morph ripples through them. */
const MORPH_TARGETS = [
  '.wheel-kicker', '.wheel-panel-title', '.wheel-chip', '.wheel-file', '.wheel-counter', '.wheel-status', '.wheel-name', '.wheel-description',
  '[data-cx-label]', '[data-cx]', '.wheel-stability span', '.wheel-load',
];

/**
 * Morph `el` from its old contents (`before`) into what it holds now: the old blurs away as the
 * new sharpens out of the blur, stacked in the same spot. Anything that re-renders `el` meanwhile
 * simply replaces the morph.
 */
function morph(el: HTMLElement, before: Node[], delay: number): void {
  const stack = document.createElement('span');
  stack.className = 'morph';
  stack.style.setProperty('--morph-delay', `${delay}ms`);
  const from = document.createElement('span');
  from.className = 'morph-from';
  from.setAttribute('aria-hidden', 'true');
  from.append(...before);
  const to = document.createElement('span');
  to.className = 'morph-to';
  to.append(...el.childNodes);
  stack.append(from, to);
  el.replaceChildren(stack);
  to.addEventListener('animationend', () => {
    if (stack.parentNode === el) el.replaceChildren(...to.childNodes);
  }, { once: true });
}

/**
 * The full-screen algorithm chooser: a dial of algorithm names you spin with the
 * scroll wheel, arrow keys or a click, with the selected one's details beside it.
 */
export class AlgorithmWheel {
  private readonly stage: HTMLElement;
  private readonly names: HTMLElement;
  private readonly wheels: Record<WheelName, Entry[]> = {
    algorithms: ALGORITHMS.map((c) => ({ ...c, id: null })),
    pathfinding: PATHFINDING.map((c) => ({ ...c, id: null })),
    structures: STRUCTURES.map((c) => ({ ...c, id: null })),
  };
  private wheel: WheelName = 'algorithms';
  private nameEls: HTMLElement[] = [];
  /** Unbounded position: each step adds or subtracts one, so spins keep going the same way. */
  private pos = 0;
  /** Each name's last angle, so a wrap-around animates the short way round. */
  private angles: number[] = [];
  private pythonReady = false;
  private closable = false;
  private lastWheel = 0;
  private orb!: Orb;
  private swapping = false;
  /** A launch is playing out (see load). */
  private launching = false;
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
    for (const tab of root.querySelectorAll<HTMLElement>('[data-wheel]')) {
      tab.addEventListener('click', () => this.switchTo(tab.dataset.wheel as WheelName));
    }
    this.q('.wheel-back').addEventListener('click', () => this.close());
    for (const go of root.querySelectorAll<HTMLElement>('[data-go="explore"]')) {
      go.addEventListener('click', () => this.setView('explorer'));
    }
    // Start learning: straight into the selected algorithm, once Python is ready.
    this.q('.wheel-start').addEventListener('click', () => {
      if (this.pythonReady && this.entries[this.selected].id) this.load();
      else this.setView('explorer');
    });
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

  private get entries(): Entry[] {
    return this.wheels[this.wheel];
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  /** Python has loaded: match its algorithms to the wheel's names. Unlisted ones are added at the end. */
  setAlgorithms(algorithms: AlgorithmInfo[]): void {
    const loaded = new Map(algorithms.map((a) => [a.name.toLowerCase(), a]));
    const fromFile = (a: AlgorithmInfo): Entry => ({
      id: a.id, name: a.name, description: a.description, stable: a.stable, shortest: a.shortest,
      kind: a.category === 'search' ? 'Searching' : a.category === 'structure' ? 'Data structure' : 'Sorting',
      best: a.complexity.best, average: a.complexity.average, worst: a.complexity.worst, space: a.complexity.space,
      labels: a.labels?.length === 4 ? (a.labels as Entry['labels']) : undefined,
    });
    const match = (listing: Listing[]) =>
      listing.map((c) => {
        const a = loaded.get(c.name.toLowerCase());
        loaded.delete(c.name.toLowerCase());
        return a ? { ...fromFile(a), labels: c.labels } : { ...c, id: null };
      });
    this.wheels.algorithms = match(ALGORITHMS);
    this.wheels.pathfinding = match(PATHFINDING);
    this.wheels.structures = match(STRUCTURES);
    // Files not listed above go on the end of the wheel they belong to.
    const home = (a: AlgorithmInfo): WheelName => (a.category === 'structure' ? 'structures' : a.category === 'search' ? 'pathfinding' : 'algorithms');
    for (const a of loaded.values()) this.wheels[home(a)].push(fromFile(a));
    this.pythonReady = true;
    this.buildNames();
    this.render();
  }

  /** Show the wheel on `id`. `closable` adds a way back to the visualizer. */
  open(id: string | null, closable: boolean): void {
    // With nothing chosen yet, start on the algorithms wheel's first entry. (Without this,
    // entries whose files haven't loaded, whose id is also null, would match.)
    if (id === null && this.wheel !== 'algorithms') {
      this.wheel = 'algorithms';
      this.buildNames();
    }
    for (const name of ['algorithms', 'pathfinding', 'structures'] as const) {
      if (id === null) break;
      const i = this.wheels[name].findIndex((e) => e.id === id);
      if (i < 0) continue;
      if (name !== this.wheel) {
        this.wheel = name;
        this.buildNames();
      }
      this.pos = i;
    }
    this.root.dataset.wheel = this.wheel;
    this.orb.setPalette(this.wheel);
    this.closable = closable;
    this.q('.wheel-back').hidden = !closable;
    // The landing hero greets a first visit; coming back from the visualizer goes straight to the explorer.
    this.setView(closable ? 'explorer' : 'hero');
    this.root.hidden = false;
    this.render();
    this.fit();
    this.stage.focus();
    this.orb.start();
    this.orb.tremble();
  }

  /** The landing hero, or the explorer: the dial slides into its panel and the card grows into the full window. */
  private setView(view: 'hero' | 'explorer'): void {
    this.stage.dataset.view = view;
    this.q('.wheel-panel').setAttribute('aria-hidden', String(view === 'hero'));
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

  /**
   * Flip to the other wheel: the details morph into the new wheel's straight away, while the
   * outer wheel converges onto the orb, swaps to the new names and colours there, and expands
   * straight back out.
   */
  private switchTo(name: WheelName): void {
    if (name === this.wheel || this.swapping) return;
    this.swapping = true;
    const outer = this.q('.dial-outer');

    // 1. The text morphs into the new wheel's, and the outer wheel shrinks onto the orb.
    const targets = MORPH_TARGETS.flatMap((s) => [...this.root.querySelectorAll<HTMLElement>(s)]);
    const before = targets.map((el) => ({ html: el.innerHTML, nodes: [...el.childNodes].map((n) => n.cloneNode(true)) }));
    this.wheel = name;
    this.pos = 0;
    this.renderDetail();
    targets.forEach((el, k) => {
      if (el.innerHTML !== before[k].html) morph(el, before[k].nodes, k * 25);
    });
    outer.classList.add('converged');
    const order: WheelName[] = ['algorithms', 'pathfinding', 'structures'];
    this.orb.speak(order.indexOf(name) > order.indexOf(this.wheel) ? 1 : -1);

    window.setTimeout(() => {
      // 2. At the orb: swap in the new names and colours (the details are already there)...
      this.buildNames();
      this.render(false);
      this.root.dataset.wheel = name;
      this.orb.setPalette(name);
      // 3. ...and expand straight back out to full size.
      outer.classList.remove('converged');
      this.swapping = false;
      clearTimeout(this.settleTimer);
      this.settleTimer = window.setTimeout(() => this.orb.tremble(), 420);
    }, 380);
  }

  /** Spin to entry i the short way round. */
  private goTo(i: number): void {
    const n = this.entries.length;
    let by = (((i - this.selected) % n) + n) % n;
    if (by > n / 2) by -= n;
    this.step(by);
  }

  /**
   * Launch the selected entry. The wheel morphs into the visualizer: its card becomes the scene
   * window, the algorithm's name becomes the headline and its top bar the app's, while the dial
   * dissolves. Browsers without View Transitions (or with reduced motion) just switch.
   */
  private load(): void {
    const entry = this.entries[this.selected];
    if (!entry.id || !this.pythonReady || this.launching) return;
    const id = entry.id;
    const swap = () => {
      this.root.hidden = true;
      this.orb.stop();
      this.onLoad(id);
    };
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!('startViewTransition' in document) || calm) {
      swap();
      return;
    }
    // Names go on the wheel's side first, then move to the app's side as the view swaps,
    // so each name belongs to exactly one visible element at a time.
    const name = (side: 0 | 1, on: boolean) => {
      for (const pair of SHARED) {
        const el = side === 0 ? this.root.querySelector<HTMLElement>(pair[0]) : document.querySelector<HTMLElement>(pair[1]);
        if (el) el.style.viewTransitionName = on ? pair[2] : '';
      }
    };
    this.launching = true;
    name(0, true);
    const transition = document.startViewTransition(() => {
      name(0, false);
      swap();
      name(1, true);
    });
    // A transition can be cut short (the tab is hidden, say). The swap still happens; only the
    // animation is skipped, so there's nothing to report.
    transition.ready.catch(() => {});
    transition.finished
      .catch(() => {})
      .finally(() => {
        name(1, false);
        this.launching = false;
      });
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

  /** Turn the dial to the selected name, and (unless `detail` is false) fill in its details. */
  private render(detail = true): void {
    const n = this.entries.length;
    const stepAngle = 360 / Math.max(n, MIN_SLOTS);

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
      `repeating-conic-gradient(from -1deg, #9195cc 0 2deg, transparent 2deg ${stepAngle}deg), ` +
      'repeating-conic-gradient(#2a2359 0 0.7deg, transparent 0.7deg 5.625deg)';
    ticks.style.transform = `rotate(${-this.pos * stepAngle}deg)`;
    ticks.style.transition = `transform .55s ${EASE}`;

    this.q('.dial-hub-value').textContent = this.entries[this.selected].average.replace(/^O\((.*)\)$/, '$1');
    if (detail) this.renderDetail();
  }

  /** The title, tabs and the selected entry's details beside the dial. */
  private renderDetail(): void {
    const n = this.entries.length;
    const sel = this.selected;
    this.q('.wheel-kicker').textContent = KICKER[this.wheel];
    for (const tab of this.root.querySelectorAll<HTMLElement>('[data-wheel]')) {
      tab.setAttribute('aria-selected', String(tab.dataset.wheel === this.wheel));
    }

    const cur = this.entries[sel];
    const ready = Boolean(cur.id);
    this.q('.wheel-counter').textContent = `OBJ-${pad2(sel + 1)} · ${cur.kind}`;
    this.q('.wheel-panel-title').textContent = PANEL[this.wheel];
    this.q('.wheel-chip').textContent = cur.average;
    this.q('.wheel-count').textContent = `${sel + 1} / ${n}`;
    this.q('.wheel-of').textContent = `${sel + 1}/${n}`;
    this.q('.wheel-file').textContent = `${cur.id ?? cur.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.py`;
    this.q('.wheel-status').dataset.state = !this.pythonReady ? 'loading' : ready ? 'ready' : 'soon';
    const status = this.q('.wheel-status');
    status.textContent = !this.pythonReady ? 'Loading' : ready ? 'Ready' : 'Coming soon';
    status.classList.toggle('ready', ready);
    this.q('.wheel-name').textContent = cur.name;
    this.q('.wheel-description').textContent = cur.description;
    for (const cell of this.root.querySelectorAll<HTMLElement>('[data-cx]')) {
      cell.textContent = cur[cell.dataset.cx as 'best' | 'average' | 'worst' | 'space'];
    }
    const labels = cur.labels ?? ['Best', 'Average', 'Worst', 'Space'];
    this.root.querySelectorAll<HTMLElement>('[data-cx-label]').forEach((label, k) => (label.textContent = labels[k]));

    // Sorts say whether they're stable, searches whether they find the shortest path.
    const stability = this.q('.wheel-stability');
    const good = cur.kind === 'Searching' ? Boolean(cur.shortest) : cur.stable;
    stability.hidden = cur.kind === 'Data structure';
    stability.querySelector('i')!.classList.toggle('stable', good);
    stability.querySelector('span')!.textContent =
      cur.kind === 'Searching'
        ? good ? 'Always finds the shortest path' : "Doesn't always find the shortest path"
        : good ? 'Stable: equal values keep their original order' : 'Not stable: equal values may change order';

    const start = this.q<HTMLButtonElement>('.wheel-start');
    start.disabled = !this.pythonReady;
    start.firstChild!.textContent = this.pythonReady ? 'start learning ' : 'starting python… ';
    const load = this.q<HTMLButtonElement>('.wheel-load');
    const canLoad = ready && this.pythonReady;
    load.disabled = !canLoad;
    if (!this.pythonReady) load.textContent = 'Starting Python…';
    else if (ready) load.textContent = 'Launch';
    else if (cur.kind === 'Data structure') load.textContent = 'Coming soon';
    else {
      // The filename stays lowercase, as it should be typed.
      const file = document.createElement('code');
      file.textContent = `${cur.name.split(' ')[0].toLowerCase()}_sort.py`;
      load.replaceChildren('Add ', file, ' to enable');
    }
  }

  /**
   * The design is drawn at 1460×820 (side by side), or 960×1440 (stacked) on portrait and near-square windows.
   * Both leave room for the whole dial, so it's never clipped.
   * It's scaled to fit, then the stage grows to fill the window exactly; the spare room
   * (--extra-x, --extra-y, in design px) spreads the layout out instead of leaving empty bands.
   */
  private fit(): void {
    if (!this.isOpen) return;
    const { clientWidth: w, clientHeight: h } = this.root;
    if (w === 0 || h === 0) return;
    // Side by side needs a clearly landscape window; near-square ones would crop the dial.
    const portrait = w / h < 1.2;
    const [dw, dh] = portrait ? [960, 1440] : [1460, 820];
    const scale = Math.min(w / dw, h / dh);
    const { style, dataset } = this.stage;
    dataset.layout = portrait ? 'portrait' : 'wide';
    style.width = `${w / scale}px`;
    style.height = `${h / scale}px`;
    style.setProperty('--extra-x', `${w / scale - dw}px`);
    style.setProperty('--extra-y', `${h / scale - dh}px`);
    style.transform = `translate(-50%, -50%) scale(${scale})`;
  }

  private q<T extends HTMLElement = HTMLElement>(selector: string): T {
    return this.root.querySelector<T>(selector)!;
  }
}
