import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { ArrayState, Frame, Maze } from '../playback';
import { Drone } from './drone';
import { MazeView } from './maze';

/**
 * How the array is staged:
 * - 'drones': one row of bars on a launch pad, with two tractor-beam drones doing the swaps.
 * - 'levels': a merge-sort tree. Splits drop halves down a level and move them apart,
 *   and merges fly values back up. No drones.
 * - 'tree': a binary heap. The unsorted slots are drawn as a tree (the children of a[k] are
 *   a[2k+1] and a[2k+2]); each slot drops into a sorted row on the floor once it's locked in.
 * - 'maze': search algorithms. A maze with explored cells, the frontier and the path drawn
 *   as tiles, and one drone flying to each cell as it's explored.
 * - 'stack': a pile of plates, each as wide as its value. Pushes drop onto the top; pops lift off.
 * - 'queue': a row of bars, front on the left. Items join at the back; the front one leaves
 *   and the rest slide up.
 */
export type SceneMode = 'drones' | 'levels' | 'tree' | 'maze' | 'stack' | 'queue';

const FIELD_WIDTH = 24;
const MAX_HEIGHT = 8;
const MIN_HEIGHT = 0.25;
const BACKGROUND = new THREE.Color('#06070c');

/** Beam height when parked, clear of every bar. */
const REST = MAX_HEIGHT + 1.2;
/** How high a gripped bar is lifted off the floor. */
const LIFT = 0.7;
/** How far a drone rises after letting go of a bar. */
const RELEASE = 0.6;
/** Gap between beam tip and bar top while scanning during a compare. */
const HOVER = 0.12;
/** Clearance kept above bars while travelling. */
const CRUISE_MARGIN = 0.35;

/** Levels view: gap opened at each split, as a fraction of the slot spacing. */
const GAP_RATIO = 0.8;
/** Levels view: the whole tree, top level to bottom, fits in about this height. */
const LEVELS_HEIGHT = 17;
const PLATE_HEIGHT = 0.1;
const PLATE = new THREE.Color('#1c1d2b');
/** A slot emptied by a merge, waiting to be refilled. */
const PLATE_WAITING = new THREE.Color('#3d3f57');

/** One flat colour per state. */
const IDLE = new THREE.Color('#2b2d40');
const COMPARE = new THREE.Color('#5eead4');
const SWAP = new THREE.Color('#b388ff');
const SORTED = new THREE.Color('#d8ccff');
/** Value-label colour for a bar of the given colour: dark on every state but idle. */
const inkFor = (color: THREE.Color) => (color === IDLE ? 'rgba(185,184,201,.75)' : '#0a0b12');

/** Tree view: how far in front of the tree the sorted row sits. */
const ROW_Z = 2.4;

/** Value labels are drawn while there are this many bars or fewer. */
const MAX_LABELLED = 40;

const CAMERA: Record<SceneMode, { position: [number, number, number]; target: [number, number, number] }> = {
  drones: { position: [-2, 11.5, 22.5], target: [0, 4.6, 0] },
  levels: { position: [0, 8, 21], target: [0, 7, 0] },
  tree: { position: [0, 8.5, 24], target: [0, 6.5, 0] },
  maze: { position: [0, 21, 15], target: [0, 0, 1.5] },
  stack: { position: [-3, 8, 17], target: [0, 4.2, 0] },
  queue: { position: [0, 8, 21], target: [0, 3, 0] },
};

/** Stack view: the widest plate (the largest value) and the narrowest. */
const PLATE_MAX = 8;
const PLATE_MIN = 1.6;
/** Stack view: how deep each plate is, front to back. */
const PLATE_DEPTH = 3;
/** Stack view: the whole pile, at its tallest, fits in about this height. */
const STACK_HEIGHT = 12;
/** How far a pushed item flies in from, and a popped one flies away. */
const FLY = 7;

/** A caption on the floor or beside the scene: "Sorted · 12", "Front", "Top". */
interface Caption {
  x: number;
  y: number;
  z: number;
  text: string;
  color: string;
  /** Hide the caption when this x range is too narrow on screen to hold it. */
  span?: [number, number];
}

const CAPTION = '#6f6d84';
const CAPTION_SORTED = '#cfc6f5';

const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
/** Progress of `t` through the window [a, b], as 0 to 1. */
const seg = (t: number, a: number, b: number) => clamp01((t - a) / (b - a));
const lerp = THREE.MathUtils.lerp;
const NO_BOUNDARIES: readonly number[] = [];

/**
 * Draws the array as an InstancedMesh of bars (bar k always shows slot k), plus one for
 * values held mid-merge and one for the platforms in the levels view. Everything is posed
 * each frame from (state, frame). The only state the scene keeps is where the drones are,
 * so they can travel between steps.
 */
export class BarScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);
  private readonly controls: OrbitControls;
  private readonly geometry = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  /** Matte, so each bar reads as its flat state colour. */
  private readonly material = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 });
  /** Held values are slightly see-through, so they read as temporary copies. */
  private readonly heldMaterial = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, transparent: true, opacity: 0.8 });
  private readonly plateMaterial = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 });
  /** The Unsorted / Sorted brackets on the floor in front of the row. */
  private brackets: THREE.InstancedMesh | null = null;
  private readonly bracketMaterial = new THREE.MeshBasicMaterial();
  private bars: THREE.InstancedMesh | null = null;
  private heldBars: THREE.InstancedMesh | null = null;
  private plates: THREE.InstancedMesh | null = null;

  /** The launch pad and drones, hidden in the levels view. */
  private readonly rig = new THREE.Group();
  /** They fly at different heights, so they never collide over neighbouring bars. */
  private readonly drones: [Drone, Drone] = [
    new Drone('#b388ff', { x: -FIELD_WIDTH / 2 - 0.9, y: REST, z: 0, grip: 0 }, 1.5),
    new Drone('#5eead4', { x: FIELD_WIDTH / 2 + 0.9, y: REST, z: 0, grip: 0 }, 2.5),
  ];
  private readonly pad = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ color: '#0d0e16', metalness: 0.4, roughness: 0.6 }),
  );
  private readonly padEdges: THREE.Mesh[] = [];
  private readonly mazeView = new MazeView();
  private activeStep: Frame['step'] | null = null;
  private lastTime = performance.now();

  /** HTML labels over the canvas: bar values and bracket captions. */
  private readonly overlay = document.createElement('div');
  private valueLabels: HTMLSpanElement[] = [];
  private bracketLabels: HTMLSpanElement[] = [];
  /** Where each bar's label goes this frame: rows 0..count-1, then held values. */
  private labelSpots: { x: number; base: number; top: number; z: number; value: number; ink: string; on: boolean }[] = [];
  /** Tree view: a line from each node to its parent. */
  private branches: THREE.LineSegments | null = null;
  private mode: SceneMode = 'drones';
  private count = 0;
  private maxValue = 1;
  private maxDepth = 0;
  private spacing = 1;
  private gap = 0;
  private barWidth = 1;
  private barMax = MAX_HEIGHT;
  private levelGap = 0;
  /** Stack view: the thickness of one plate. */
  private plateStep = 0.6;

  // Scratch objects reused every frame to avoid allocations.
  private readonly matrix = new THREE.Matrix4();
  private readonly position = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();
  private readonly rotation = new THREE.Quaternion();
  private readonly color = new THREE.Color();
  private readonly projected = new THREE.Vector3();

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    // No tone mapping, so state colours come out as their exact hex values.
    this.renderer.toneMapping = THREE.NoToneMapping;
    container.appendChild(this.renderer.domElement);
    this.overlay.className = 'overlay';
    container.appendChild(this.overlay);

    this.scene.background = BACKGROUND;
    this.scene.fog = new THREE.Fog(BACKGROUND, 40, 100);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    // Fixed camera by default, so touchpad scrolling and swiping never move the scene.
    this.controls.enabled = false;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.05;
    this.controls.minDistance = 8;
    this.controls.maxDistance = 75;
    this.aimCamera();

    this.addEnvironment();
    this.addLaunchPad();
    for (const drone of this.drones) this.rig.add(drone.group);
    this.scene.add(this.rig, this.mazeView.group);

    new ResizeObserver(() => this.resize(container)).observe(container);
    this.resize(container);
  }

  /** Rebuild the bars for an array of `count` values whose largest value is `maxValue`. */
  setSize(count: number, maxValue: number): void {
    this.maxValue = Math.max(1, maxValue);
    if (count !== this.count || !this.bars) {
      this.count = count;
      this.bars = this.replaceMesh(this.bars, count, this.material);
      // A merge holds at most the whole array at once; leave room to spare.
      this.heldBars = this.replaceMesh(this.heldBars, count * 2, this.heldMaterial);
      this.plates = this.replaceMesh(this.plates, count * 3, this.plateMaterial, false);
      this.brackets = this.replaceMesh(this.brackets, count, this.bracketMaterial, false);
      this.labelSpots = Array.from({ length: count * 3 }, () => ({ x: 0, base: 0, top: 0, z: 0, value: 0, ink: '', on: false }));
      if (this.branches) {
        this.scene.remove(this.branches);
        this.branches.geometry.dispose();
      }
      const lines = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(Math.max(count, 1) * 6), 3));
      this.branches = new THREE.LineSegments(lines, new THREE.LineBasicMaterial({ color: '#3d3f57', transparent: true, opacity: 0.9 }));
      this.branches.frustumCulled = false;
      this.scene.add(this.branches);
      this.valueLabels = this.labelPool(this.valueLabels, count * 3, 'bar-value');
      this.bracketLabels = this.labelPool(this.bracketLabels, count, 'bracket-label');
    }
    this.relayout();
  }

  /** 3D view: let the viewer orbit and zoom with the mouse. Turning it off snaps the camera back. */
  setFreeCamera(on: boolean): void {
    this.controls.enabled = on;
    this.renderer.domElement.style.cursor = on ? 'grab' : '';
    if (!on) this.aimCamera();
  }

  /** The maze for the search view. */
  setMaze(maze: Maze): void {
    this.mazeView.setMaze(maze);
    this.relayout();
  }

  /**
   * Switch staging. `maxDepth` is how many levels deep the levels or tree view will go, or for
   * a stack or queue, the most items it will ever hold.
   */
  setMode(mode: SceneMode, maxDepth = 0): void {
    const changed = mode !== this.mode;
    this.mode = mode;
    this.maxDepth = maxDepth;
    this.relayout();
    if (changed) this.aimCamera();
  }

  private relayout(): void {
    const n = Math.max(this.count, 1);
    if (this.mode === 'tree') {
      // Nodes on the bottom level are spread across the field, as are the slots of the sorted row.
      const bottom = FIELD_WIDTH / 2 ** this.maxDepth;
      this.spacing = FIELD_WIDTH / n;
      this.gap = 0;
      this.barWidth = Math.min(bottom, this.spacing) * 0.78;
      this.barMax = THREE.MathUtils.clamp(LEVELS_HEIGHT / (this.maxDepth + 2) - 1, 0.6, 3.5);
      this.levelGap = this.barMax + 1;
    } else if (this.mode === 'stack') {
      this.plateStep = THREE.MathUtils.clamp(STACK_HEIGHT / Math.max(this.maxDepth, 1), 0.22, 0.8);
      this.spacing = 1;
      this.gap = 0;
      this.barWidth = PLATE_DEPTH;
    } else if (this.mode === 'queue') {
      // Few items stay a sensible size rather than filling the whole field.
      this.spacing = Math.min(2.2, FIELD_WIDTH / Math.max(this.maxDepth, 1));
      this.gap = 0;
      this.barMax = MAX_HEIGHT * 0.75;
    } else if (this.mode === 'levels') {
      // Leave room for every gap being open at once, at the deepest level.
      this.spacing = FIELD_WIDTH / (n + (n - 1) * GAP_RATIO);
      this.gap = this.spacing * GAP_RATIO;
      this.barMax = THREE.MathUtils.clamp(LEVELS_HEIGHT / (this.maxDepth + 1) - 1, 0.6, 4);
      this.levelGap = this.barMax + 0.8;
    } else {
      this.spacing = FIELD_WIDTH / n;
      this.gap = 0;
      this.barMax = MAX_HEIGHT;
    }
    if (this.mode !== 'tree' && this.mode !== 'stack') this.barWidth = this.spacing * 0.78;
    for (const drone of this.drones) drone.setBarWidth(this.barWidth);
    if (this.branches) this.branches.visible = this.mode === 'tree';
    // The search view keeps one drone (the explorer) but not the launch pad.
    this.rig.visible = this.mode === 'drones' || this.mode === 'maze';
    this.pad.visible = this.mode === 'drones';
    for (const edge of this.padEdges) edge.visible = this.mode === 'drones';
    this.drones[1].group.visible = this.mode === 'drones';
    this.mazeView.group.visible = this.mode === 'maze';
    if (this.mode === 'maze') this.drones[0].setBarWidth(this.mazeView.cellSize * 0.8);
    // The pad sits just under the row and reaches forward under the Unsorted / Sorted brackets.
    const depth = this.barWidth + 2.4;
    this.pad.scale.set(FIELD_WIDTH + 1.2, 0.08, depth);
    this.pad.position.set(0, -0.04, 0.45);
    this.padEdges.forEach((edge, n) => {
      edge.scale.set(FIELD_WIDTH + 1.2, 0.03, 0.03);
      edge.position.set(0, 0.005, 0.45 + (n === 0 ? depth / 2 : -depth / 2));
    });
    // Floating levels would cast confusing blobs on the floor, so only the drone view casts bar shadows.
    for (const m of [this.bars, this.heldBars]) if (m) m.castShadow = this.mode === 'drones';
  }

  private aimCamera(): void {
    const { position, target } = CAMERA[this.mode];
    this.camera.position.set(...position);
    this.controls.target.set(...target);
  }

  private replaceMesh(old: THREE.InstancedMesh | null, capacity: number, material: THREE.Material, castShadow = true): THREE.InstancedMesh {
    if (old) {
      this.scene.remove(old);
      old.dispose();
    }
    const mesh = new THREE.InstancedMesh(this.geometry, material, Math.max(capacity, 1));
    mesh.count = 0;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    for (let k = 0; k < capacity; k++) mesh.setColorAt(k, this.color);
    this.scene.add(mesh);
    return mesh;
  }

  render(state: ArrayState, frame: Frame | null): void {
    const now = performance.now();
    const dt = Math.min((now - this.lastTime) / 1000, 0.1);
    this.lastTime = now;

    // A new step starts: drones travel from wherever they are right now.
    const step = frame?.step ?? null;
    if (step !== this.activeStep) {
      this.activeStep = step;
      for (const drone of this.drones) drone.from = { ...drone.pose };
    }

    const { bars, heldBars, plates, brackets } = this;
    if ((this.mode === 'stack' || this.mode === 'queue') && bars && heldBars && plates && brackets) {
      this.renderStructure(state, frame);
      return;
    }
    if (this.mode === 'maze') {
      for (const m of [bars, heldBars, plates, brackets]) if (m) m.count = 0;
      for (const spot of this.labelSpots) spot.on = false;
      this.mazeView.render(state, frame, this.drones[0]);
      this.drones[0].update();
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
      this.placeLabels([]);
      return;
    }
    if (bars && heldBars && plates && brackets) {
      bars.count = this.count;
      heldBars.count = Math.min(state.held.length, this.count * 2);
      plates.count = 0;
      for (const spot of this.labelSpots) spot.on = false;
      this.poseRest(state, frame);
      if (frame) this.poseStep(state, frame);
      else if (this.mode === 'drones') this.idleDrones(state, dt);
      const captions = this.poseBrackets(state);
      if (this.mode === 'tree') this.poseBranches(state);
      for (const m of [bars, heldBars, plates, brackets]) {
        m.instanceMatrix.needsUpdate = true;
        m.instanceColor!.needsUpdate = true;
      }
      for (const drone of this.drones) drone.update();
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
      this.placeLabels(captions);
      return;
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  /**
   * Stack or queue: draw the line's items, front first, with the in-flight push, pop or peek
   * on top. As with every step, `state` is the state before the step.
   */
  private renderStructure(state: ArrayState, frame: Frame | null): void {
    const bars = this.bars!;
    const plates = this.plates!;
    this.heldBars!.count = 0;
    this.brackets!.count = 0;
    plates.count = 0;
    for (const spot of this.labelSpots) spot.on = false;

    const stack = this.mode === 'stack';
    const { items } = state;
    const n = items.length;
    const step = frame?.step;
    const t = frame?.t ?? 0;
    const e = easeInOut(t);
    const endIndex = (end: 'front' | 'back') => (end === 'back' ? n - 1 : 0);
    const removing = step?.kind === 'pop' ? endIndex(step.end) : -1;
    const peeking = step?.kind === 'peek' ? endIndex(step.end) : -1;

    let drawn = 0;
    for (let i = 0; i < n; i++) {
      let p = this.itemPosition(i);
      let color = IDLE;
      if (i === removing) {
        // Off it goes: up and away to the side it left from.
        const away = step?.kind === 'pop' && step.end === 'front' ? -1 : 1;
        p = { x: p.x + away * FLY * e, y: p.y + 3 * e, z: p.z };
        color = SORTED;
      } else if (removing >= 0 && i > removing) {
        // Everything behind the removed item closes the gap.
        const to = this.itemPosition(i - 1);
        p = { x: lerp(p.x, to.x, e), y: lerp(p.y, to.y, e), z: p.z };
      }
      if (i === peeking) {
        color = COMPARE;
        p = { ...p, y: p.y + Math.sin(Math.PI * t) * (stack ? 0.3 : 0.5) };
      }
      this.drawItem(drawn++, p, items[i], color);
    }
    if (step?.kind === 'push') {
      // A new item drops onto the top of the pile, or flies in to the back of the line.
      const to = this.itemPosition(n);
      const p = stack
        ? { x: to.x, y: lerp(to.y + FLY, to.y, e), z: to.z }
        : { x: lerp(to.x + FLY, to.x, e), y: to.y + Math.sin(Math.PI * e) * 2, z: to.z };
      this.drawItem(drawn++, p, step.value, SWAP);
    }
    bars.count = Math.min(drawn, this.count);

    // The floor the items stand on.
    if (stack) {
      this.place(plates, plates.count++, 0, -PLATE_HEIGHT, 0, PLATE_HEIGHT, PLATE, PLATE_MAX + 1, PLATE_DEPTH + 1);
    } else {
      const length = Math.max(this.maxDepth, 1) * this.spacing + 0.6;
      this.place(plates, plates.count++, 0, -PLATE_HEIGHT, 0, PLATE_HEIGHT, PLATE, length, this.barWidth + 1.2);
    }
    for (const m of [bars, plates]) {
      m.instanceMatrix.needsUpdate = true;
      m.instanceColor!.needsUpdate = true;
    }

    const captions: Caption[] = [];
    if (n === 0) {
      captions.push({ x: 0, y: 0, z: stack ? PLATE_DEPTH / 2 + 0.6 : this.bracketZ(), text: 'Empty', color: CAPTION });
    } else if (stack) {
      const top = this.itemPosition(n - 1);
      captions.push({ x: PLATE_MAX / 2 + 1.4, y: top.y + this.plateStep, z: 0, text: '← Top', color: CAPTION_SORTED });
    } else {
      captions.push({ x: this.itemPosition(0).x, y: 0, z: this.bracketZ(), text: n === 1 ? 'Front · Back' : 'Front', color: CAPTION_SORTED });
      if (n > 1) captions.push({ x: this.itemPosition(n - 1).x, y: 0, z: this.bracketZ(), text: 'Back', color: CAPTION });
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this.placeLabels(captions);
  }

  /** Stack or queue: where item i rests. A stack piles up from the floor; a queue runs left to right. */
  private itemPosition(i: number): { x: number; y: number; z: number } {
    if (this.mode === 'stack') return { x: 0, y: i * this.plateStep, z: 0 };
    return { x: (i - (Math.max(this.maxDepth, 1) - 1) / 2) * this.spacing, y: 0, z: 0 };
  }

  /** Stack or queue: one item, as a plate (stack) or a bar (queue). */
  private drawItem(k: number, p: { x: number; y: number; z: number }, value: number, color: THREE.Color): void {
    if (k >= this.count) return;
    if (this.mode !== 'stack') {
      this.setBar(k, p.x, p.y, p.z, value, color);
      return;
    }
    const height = this.plateStep * 0.86;
    const width = PLATE_MIN + (value / this.maxValue) * (PLATE_MAX - PLATE_MIN);
    this.place(this.bars!, k, p.x, p.y, p.z, height, color, width, PLATE_DEPTH);
    this.spot(k, p.x, p.y, p.y + height, p.z, value, color);
  }

  /**
   * Pose every slot and held value where it sits. During a split or join, slots slide
   * between the old and new layouts as the gap opens or closes.
   */
  private poseRest(state: ArrayState, frame: Frame | null): void {
    const step = frame?.step;
    const e = frame ? easeInOut(frame.t) : 0;
    if (this.mode === 'tree') {
      for (let k = 0; k < this.count; k++) {
        const { x, y, z } = this.slotPosition(state, k);
        this.setBar(k, x, y, z, state.values[k], state.sorted[k] ? SORTED : IDLE);
      }
      return;
    }
    const before = [...state.boundaries];
    let after: number[] | null = null;
    if (step?.kind === 'split') after = [...before, step.mid];
    if (step?.kind === 'join') after = before.filter((b) => b !== step.mid);

    for (let k = 0; k < this.count; k++) {
      const v = state.values[k];
      let x = this.layoutX(k, before);
      let y = this.levelY(state.level[k]);
      const inRange = step && (step.kind === 'split' || step.kind === 'join') && k >= step.lo && k < step.hi;
      // Joining slots stay put: they become the held values, drawn where they were.
      if (after && !(step?.kind === 'join' && inRange)) x = lerp(x, this.layoutX(k, after), e);
      if (step?.kind === 'split' && inRange) y = lerp(y, this.levelY(state.level[k] + 1), e);

      if (state.empty[k]) this.place(this.bars!, k, x, y, 0, 0.0001, PLATE);
      else this.setBar(k, x, y, 0, v, state.sorted[k] ? SORTED : IDLE);
      if (this.mode === 'levels') this.addPlate(x, y, state.empty[k] ? PLATE_WAITING : PLATE);
    }

    for (let n = 0; n < this.heldBars!.count; n++) {
      const { x, y } = this.heldPosition(state, n);
      this.setHeld(n, x, y, 0, state.held[n].value, IDLE);
      if (this.mode === 'levels') this.addPlate(x, y, PLATE);
    }
  }

  /** Overlay the in-flight step on top of the resting pose. */
  private poseStep(state: ArrayState, { step, t }: Frame): void {
    const e = easeInOut(t);
    switch (step.kind) {
      case 'compare': {
        // Slots: in the drone view each drone moves over one compared bar and hovers there.
        // Held values: they light up and bob.
        let next = 0;
        for (const ref of step.refs) {
          if (typeof ref === 'number') {
            const v = state.values[ref];
            const { x, y, z } = this.slotPosition(state, ref);
            if (this.mode === 'drones' && next < 2) {
              const drone = this.drones[next++];
              this.travel(state, drone, x, this.barHeight(v) + HOVER, seg(t, 0, 0.75));
              drone.pose.grip = Math.max(drone.pose.grip, 0.45 * seg(t, 0.55, 0.8));
            }
            this.setBar(ref, x, y, z, v, COMPARE);
          } else {
            const n = state.findHeld(ref);
            if (n < 0 || n >= this.heldBars!.count) continue;
            const { x, y } = this.heldPosition(state, n);
            const bob = Math.sin(Math.PI * t) * 0.35;
            this.setHeld(n, x, y + bob, 0, state.held[n].value, COMPARE);
          }
        }
        break;
      }
      case 'swap': {
        if (this.mode === 'drones') {
          // The front drone carries bar i out in front and the back drone carries bar j out behind, so they pass.
          const out = Math.max(1.3, this.barWidth / 2 + 0.3);
          this.carry(state, this.drones[0], step.i, step.j, out, t);
          this.carry(state, this.drones[1], step.j, step.i, -out, t);
        } else {
          // No drones: the two bars swing past each other, one in front and one behind.
          const arc = Math.sin(Math.PI * e) * Math.max(1, this.barWidth * 1.4);
          for (const [from, to, dir] of [[step.i, step.j, 1], [step.j, step.i, -1]]) {
            const a = this.slotPosition(state, from);
            const b = this.slotPosition(state, to);
            this.setBar(from, lerp(a.x, b.x, e), lerp(a.y, b.y, e), lerp(a.z, b.z, e) + arc * dir, state.values[from], SWAP);
          }
        }
        break;
      }
      case 'write': {
        const n = step.src ? state.findHeld(step.src) : -1;
        const { x, y, z: slotZ } = this.slotPosition(state, step.i);
        if (n >= 0 && n < this.heldBars!.count) {
          // A held value flies up into its slot, swinging out in front of the others.
          const from = this.heldPosition(state, n);
          const { value } = state.held[n];
          const z = Math.sin(Math.PI * e) * Math.max(1.2, this.barWidth * 1.5);
          this.setHeld(n, lerp(from.x, x, e), lerp(from.y, y, e), z, value, SWAP);
          break;
        }
        // A plain value: the bar stretches or squashes to its new height. In the drone view a drone does it.
        const v = lerp(step.prev, step.value, easeInOut(seg(t, 0.5, 1)));
        if (this.mode === 'drones') {
          const drone = this.drones[0];
          if (t < 0.45) this.travel(state, drone, x, this.barHeight(step.prev), t / 0.45);
          else drone.pose = { x, y: this.barHeight(v), z: 0, grip: seg(t, 0.45, 0.5) };
        }
        this.setBar(step.i, x, y, slotZ, v, SWAP);
        break;
      }
      case 'sorted': {
        for (const k of step.indices) {
          if (state.empty[k]) continue;
          const v = state.values[k];
          this.color.copy(IDLE).lerp(SORTED, t);
          const from = this.slotPosition(state, k);
          if (this.mode === 'tree') {
            // Locked in: the node drops out of the tree into its place in the sorted row.
            const to = this.rowPosition(k);
            const hop = Math.sin(Math.PI * e) * 1.2;
            this.setBar(k, lerp(from.x, to.x, e), lerp(from.y, to.y, e) + hop, lerp(from.z, to.z, e), v, this.color);
          } else {
            this.setBar(k, from.x, from.y, from.z, v, this.color);
          }
        }
        break;
      }
      case 'split':
      case 'join':
        // Handled by poseRest, which slides everything between the two layouts.
        break;
    }
  }

  /** One drone's half of a swap: fetch the bar, lift it, pull it out, carry it across, set it down. */
  private carry(state: ArrayState, drone: Drone, from: number, to: number, out: number, t: number): void {
    const v = state.values[from];
    const top = this.barHeight(v);
    const xs = this.slotX(from);
    if (t < 0.3) {
      this.travel(state, drone, xs, top, t / 0.3);
      this.setBar(from, xs, 0, 0, v, SWAP);
      return;
    }
    const lift = LIFT * (easeInOut(seg(t, 0.33, 0.4)) - easeInOut(seg(t, 0.8, 0.88)));
    const z = out * (easeInOut(seg(t, 0.4, 0.5)) - easeInOut(seg(t, 0.72, 0.8)));
    const x = lerp(xs, this.slotX(to), easeInOut(seg(t, 0.5, 0.72)));
    this.setBar(from, x, lift, z, v, SWAP);
    drone.pose = {
      x,
      z,
      y: top + lift + RELEASE * easeInOut(seg(t, 0.9, 1)),
      grip: seg(t, 0.3, 0.34) - seg(t, 0.88, 0.92),
    };
  }

  /**
   * Move a drone from its pose at the start of the step to (x, y) over the row. It goes up
   * to a safe height, across, then down, at a steady speed along that path, rising only as
   * high as the bars in the way require.
   */
  private travel(state: ArrayState, drone: Drone, x: number, y: number, u: number): void {
    const f = drone.from;
    const cruise = Math.max(y, this.clearance(state, f.x, x));
    const up = Math.abs(f.y - cruise);
    const across = Math.hypot(x - f.x, f.z);
    const down = cruise - y;
    let s = easeInOut(u) * (up + across + down);
    const grip = f.grip * (1 - clamp01(u * 4));

    if (s <= up) {
      drone.pose = { x: f.x, z: f.z, y: lerp(f.y, cruise, up ? s / up : 1), grip };
    } else if ((s -= up) <= across) {
      const k = across ? s / across : 1;
      drone.pose = { x: lerp(f.x, x, k), z: lerp(f.z, 0, k), y: cruise, grip };
    } else {
      s -= across;
      drone.pose = { x, z: 0, y: lerp(cruise, y, down ? s / down : 1), grip };
    }
  }

  /** Lowest safe hook height for travelling between two x positions. */
  private clearance(state: ArrayState, xa: number, xb: number): number {
    const lo = Math.min(xa, xb) - this.spacing;
    const hi = Math.max(xa, xb) + this.spacing;
    let tallest = 0;
    for (let k = 0; k < this.count; k++) {
      const x = this.slotX(k);
      if (x >= lo && x <= hi) tallest = Math.max(tallest, this.barHeight(state.values[k]));
    }
    return tallest + CRUISE_MARGIN;
  }

  /** Between steps the beams dim; once everything is sorted the drones go home. */
  private idleDrones(state: ArrayState, dt: number): void {
    const done = this.count > 0 && state.sorted.every(Boolean);
    const k = 1 - Math.exp(-dt * 4);
    for (const drone of this.drones) {
      const p = drone.pose;
      p.grip += (0 - p.grip) * k;
      if (!done) continue;
      p.y += (drone.park.y - p.y) * k;
      // Only head sideways once the hook is above the tallest bar.
      if (p.y > MAX_HEIGHT + CRUISE_MARGIN) {
        p.x += (drone.park.x - p.x) * k * 0.6;
        p.z += (drone.park.z - p.z) * k;
      }
    }
  }

  /**
   * x of slot k given the active splits. Each split pushes the slots on either side of it
   * apart by half a gap, so groups separate without the whole array drifting.
   */
  private layoutX(k: number, boundaries: readonly number[]): number {
    let shift = 0;
    for (const b of boundaries) shift += b <= k ? 1 : -1;
    return (k - (this.count - 1) / 2) * this.spacing + (shift * this.gap) / 2;
  }

  /** x of slot k in a plain row, as the drones see it. */
  private slotX(k: number): number {
    return this.layoutX(k, NO_BOUNDARIES);
  }

  /** Where slot k rests in the current view (ignoring the in-flight step). */
  private slotPosition(state: ArrayState, k: number): { x: number; y: number; z: number } {
    if (this.mode === 'tree') {
      if (state.sorted[k]) return this.rowPosition(k);
      // Node k sits on level floor(log2(k+1)), spread evenly across the field.
      const level = Math.floor(Math.log2(k + 1));
      const across = k - (2 ** level - 1);
      const x = ((across + 0.5) / 2 ** level - 0.5) * FIELD_WIDTH;
      return { x, y: (this.maxDepth - level + 1) * this.levelGap, z: 0 };
    }
    return { x: this.layoutX(k, [...state.boundaries]), y: this.levelY(state.level[k]), z: 0 };
  }

  /** Tree view: slot k's place in the sorted row on the floor. */
  private rowPosition(k: number): { x: number; y: number; z: number } {
    return { x: (k - (this.count - 1) / 2) * this.spacing, y: 0, z: ROW_Z };
  }

  /** Tree view: a line from the bottom of each parent node to the top of each of its children. */
  private poseBranches(state: ArrayState): void {
    const lines = this.branches!;
    const positions = lines.geometry.getAttribute('position') as THREE.BufferAttribute;
    let segments = 0;
    for (let k = 1; k < this.count; k++) {
      const parent = (k - 1) >> 1;
      if (state.sorted[k] || state.sorted[parent]) continue;
      const p = this.labelSpots[parent];
      const c = this.labelSpots[k];
      positions.setXYZ(segments * 2, p.x, p.base, p.z);
      positions.setXYZ(segments * 2 + 1, c.x, c.top, c.z);
      segments++;
    }
    positions.needsUpdate = true;
    lines.geometry.setDrawRange(0, segments * 2);
  }

  /** Height of a level's floor. Level 0 is the top of the tree; the deepest level sits on the ground. */
  private levelY(level: number): number {
    return this.mode === 'levels' ? (this.maxDepth - level) * this.levelGap + PLATE_HEIGHT : 0;
  }

  private heldPosition(state: ArrayState, n: number): { x: number; y: number } {
    const item = state.held[n];
    return { x: this.layoutX(item.origin, item.boundaries), y: this.levelY(item.level) };
  }

  private barHeight(value: number): number {
    return MIN_HEIGHT * (this.barMax / MAX_HEIGHT) + (value / this.maxValue) * this.barMax * (1 - MIN_HEIGHT / MAX_HEIGHT);
  }

  private setBar(k: number, x: number, y: number, z: number, value: number, color: THREE.Color): void {
    this.place(this.bars!, k, x, y, z, this.barHeight(value), color);
    this.spot(k, x, y, y + this.barHeight(value), z, value, color);
  }

  private setHeld(n: number, x: number, y: number, z: number, value: number, color: THREE.Color): void {
    this.place(this.heldBars!, n, x, y, z, this.barHeight(value), color);
    this.spot(this.count + n, x, y, y + this.barHeight(value), z, value, color);
  }

  private spot(i: number, x: number, base: number, top: number, z: number, value: number, color: THREE.Color): void {
    const spot = this.labelSpots[i];
    if (!spot) return;
    Object.assign(spot, { x, base, top, z, value, ink: inkFor(color), on: true });
  }

  /**
   * Drone view only: one floor strip per run of unsorted or sorted slots, so the row
   * reads as "Unsorted" then "Sorted". Returns their captions.
   */
  private poseBrackets(state: ArrayState): Caption[] {
    const brackets = this.brackets!;
    brackets.count = 0;
    if (this.mode !== 'drones') return [];
    const runs: { from: number; to: number; sorted: boolean }[] = [];
    for (let k = 0; k < this.count; k++) {
      const last = runs[runs.length - 1];
      if (last && last.sorted === state.sorted[k]) last.to = k;
      else runs.push({ from: k, to: k, sorted: state.sorted[k] });
    }
    for (const run of runs) {
      const left = this.slotX(run.from) - this.spacing / 2 + 0.12;
      const right = this.slotX(run.to) + this.spacing / 2 - 0.12;
      this.place(brackets, brackets.count++, (left + right) / 2, 0.01, this.bracketZ(), 0.02, run.sorted ? SORTED : IDLE, right - left, 0.12);
    }
    return runs.map((run) => ({
      x: (this.slotX(run.from) + this.slotX(run.to)) / 2,
      y: 0,
      z: this.bracketZ() + 0.1,
      text: run.sorted ? `Sorted · ${run.to - run.from + 1}` : 'Unsorted',
      color: run.sorted ? CAPTION_SORTED : CAPTION,
      span: [this.slotX(run.from) - this.spacing / 2, this.slotX(run.to) + this.spacing / 2],
    }));
  }

  private bracketZ(): number {
    return this.barWidth / 2 + 0.7;
  }

  private labelPool(old: HTMLSpanElement[], size: number, className: string): HTMLSpanElement[] {
    for (const label of old) label.remove();
    return Array.from({ length: size }, () => {
      const label = document.createElement('span');
      label.className = className;
      label.hidden = true;
      this.overlay.append(label);
      return label;
    });
  }

  /** Screen position (CSS px within the canvas) of a world point, or null if it's behind the camera. */
  private toScreen(x: number, y: number, z: number): { x: number; y: number } | null {
    const p = this.projected.set(x, y, z).project(this.camera);
    if (p.z > 1) return null;
    const canvas = this.renderer.domElement;
    return { x: ((p.x + 1) / 2) * canvas.clientWidth, y: ((1 - p.y) / 2) * canvas.clientHeight };
  }

  /** Move the HTML labels to where their bars and captions are drawn this frame. */
  private placeLabels(captions: Caption[]): void {
    const showValues = this.count <= MAX_LABELLED;
    const fontSize = this.count > 24 ? 9 : 11;
    this.valueLabels.forEach((label, i) => {
      const spot = this.labelSpots[i];
      const front = spot.z + this.barWidth / 2;
      const at = showValues && spot.on ? this.toScreen(spot.x, spot.top, front) : null;
      // Skip bars drawn too thin on screen to fit their number.
      const edge = at && this.toScreen(spot.x + this.barWidth / 2, spot.top, front);
      // Stack plates are thin: skip them when the number won't fit inside the plate.
      const base = at && this.mode === 'stack' ? this.toScreen(spot.x, spot.base, front) : null;
      if (!at || !edge || Math.abs(edge.x - at.x) * 2 < fontSize * 1.1 || (base && base.y - at.y < fontSize + 4)) {
        label.hidden = true;
        return;
      }
      label.hidden = false;
      const text = Number.isInteger(spot.value) ? String(spot.value) : String(+spot.value.toFixed(1));
      if (label.textContent !== text) label.textContent = text;
      label.style.color = spot.ink;
      label.style.fontSize = `${fontSize}px`;
      label.style.transform = `translate(${at.x}px, ${at.y + 4}px) translateX(-50%)`;
    });

    this.bracketLabels.forEach((label, i) => {
      const caption = captions[i];
      const at = caption && this.toScreen(caption.x, caption.y, caption.z);
      if (!caption || !at) {
        label.hidden = true;
        return;
      }
      const { text, span } = caption;
      // Hide captions on runs too short to hold them.
      if (span) {
        const start = this.toScreen(span[0], caption.y, caption.z);
        const end = this.toScreen(span[1], caption.y, caption.z);
        label.hidden = !start || !end || end.x - start.x < text.length * 8;
      } else {
        label.hidden = false;
      }
      if (label.textContent !== text) label.textContent = text;
      label.style.color = caption.color;
      label.style.transform = `translate(${at.x}px, ${at.y + 8}px) translateX(-50%)`;
    });
  }

  /** A platform under one slot. Slots in the same group touch, so each group reads as one platform. */
  private addPlate(x: number, y: number, color: THREE.Color): void {
    const plates = this.plates!;
    const width = this.spacing * 1.001;
    this.place(plates, plates.count++, x, y - PLATE_HEIGHT, 0, PLATE_HEIGHT, color, width, this.barWidth * 1.8);
  }

  private place(
    mesh: THREE.InstancedMesh,
    k: number,
    x: number,
    y: number,
    z: number,
    height: number,
    color: THREE.Color,
    width = this.barWidth,
    depth = this.barWidth,
  ): void {
    this.position.set(x, y, z);
    this.scale.set(width, height, depth);
    this.matrix.compose(this.position, this.rotation, this.scale);
    mesh.setMatrixAt(k, this.matrix);
    mesh.setColorAt(k, color);
  }


  /** A thin floating pad under the row, with glowing front and back edges. */
  private addLaunchPad(): void {
    this.pad.receiveShadow = true;
    this.rig.add(this.pad);
    for (let n = 0; n < 2; n++) {
      const edge = new THREE.Mesh(
        new THREE.BoxGeometry(1, 1, 1),
        new THREE.MeshBasicMaterial({ color: '#b388ff', transparent: true, opacity: n === 0 ? 0.7 : 0.35 }),
      );
      this.padEdges.push(edge);
      this.rig.add(edge);
    }
  }

  private addEnvironment(): void {
    // Mostly even light, so faces stay close to their flat colour; the sun adds just enough shape.
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#06070c', 2.1));

    const sun = new THREE.DirectionalLight('#ffffff', 1.1);
    sun.position.set(-8, 24, 18);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -20, right: 20, top: 20, bottom: -20, near: 1, far: 80 });
    sun.shadow.bias = -0.0005;
    this.scene.add(sun);

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(300, 300),
      new THREE.MeshStandardMaterial({ color: '#06070c', roughness: 1 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);

    // A sphere of faint stars far beyond the fog, so the backdrop reads as space.
    const stars = new Float32Array(1800 * 3);
    for (let i = 0; i < stars.length; i += 3) {
      const direction = new THREE.Vector3().randomDirection().multiplyScalar(110 + Math.random() * 40);
      stars.set([direction.x, Math.abs(direction.y) * 0.8 + 2, direction.z], i);
    }
    const starGeometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(stars, 3));
    this.scene.add(
      new THREE.Points(
        starGeometry,
        new THREE.PointsMaterial({ color: '#ecebf3', size: 0.35, transparent: true, opacity: 0.7, fog: false }),
      ),
    );

    const grid = new THREE.GridHelper(80, 80, '#1c1d2b', '#11121b');
    grid.position.y = 0.002;
    this.scene.add(grid);
  }

  private resize(container: HTMLElement): void {
    const { clientWidth: w, clientHeight: h } = container;
    if (w === 0 || h === 0) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    // On narrow/portrait screens hold the horizontal FOV instead, so the whole row stays in frame.
    const minHorizontalFov = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(22.5)) * 1.5);
    this.camera.fov = Math.max(45, THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(minHorizontalFov / 2) / this.camera.aspect)));
    this.camera.updateProjectionMatrix();
  }
}
