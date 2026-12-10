import * as THREE from 'three';
import type { ArrayState, Cell, Frame, Maze } from '../playback';
import type { Rover } from './rover';

/** The maze fits in this many units across, the same width as the sorting row. */
const FIELD = 24;

const WALL = new THREE.Color('#4b4799');
const FLOOR = new THREE.Color('#cfcbe3');
const FRONTIER = new THREE.Color('#8d90ad');
const VISITED = new THREE.Color('#1d1b33');
const PATH = new THREE.Color('#ffb647');

const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const lerp = THREE.MathUtils.lerp;
const parseKey = (key: string) => key.split(',').map(Number) as Cell;

/**
 * The search view: a maze of raised walls on a white floor (undiscovered). The frontier is grey,
 * explored cells black and the final path amber, drawn as tiles. A rover drives the corridors to
 * each cell as the search explores it.
 */
export class MazeView {
  readonly group = new THREE.Group();
  private maze: Maze | null = null;
  private cell = 1;
  private walls: THREE.InstancedMesh | null = null;
  private floor: THREE.Mesh | null = null;
  private tiles: THREE.InstancedMesh | null = null;
  private readonly startRing: THREE.Mesh;
  private readonly goalBeacon: THREE.Group;
  private readonly tileGeometry = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  private readonly matrix = new THREE.Matrix4();
  private readonly position = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();
  private readonly rotation = new THREE.Quaternion();
  private readonly color = new THREE.Color();
  private wallCells: Cell[] = [];
  /** Corridor routes between cells, for the rover; reset with each maze. */
  private readonly routes = new Map<string, Cell[]>();
  /** How much of their height the walls have: near 0 in the flat 2D plan, 1 in 3D. The thin floor tiles keep theirs. */
  private relief = 1;

  constructor() {
    // Lifted a hair above the ground plane and floor grid, so the white floor never z-fights with them.
    this.group.position.y = 0.03;
    this.startRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.36, 0.05, 8, 40).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: FRONTIER }),
    );
    // The goal: a glowing ring with a faint column of light rising from it.
    this.goalBeacon = new THREE.Group();
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.36, 0.05, 8, 40).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#ff4da6' }),
    );
    const column = new THREE.Mesh(
      new THREE.CylinderGeometry(0.3, 0.3, 1, 24, 1, true).translate(0, 0.5, 0),
      new THREE.MeshBasicMaterial({ color: '#ff4da6', transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false }),
    );
    column.scale.y = 4;
    this.goalBeacon.add(ring, column);
    this.group.add(this.startRing, this.goalBeacon);
  }

  /** Build the walls and floor for a new maze. */
  setMaze(maze: Maze): void {
    this.maze = maze;
    this.routes.clear();
    const rows = maze.walls.length;
    const cols = maze.walls[0].length;
    this.cell = FIELD / Math.max(rows, cols);

    for (const old of [this.walls, this.floor, this.tiles]) {
      if (!old) continue;
      this.group.remove(old);
      if (old instanceof THREE.InstancedMesh) old.dispose();
    }

    this.floor = new THREE.Mesh(
      new THREE.BoxGeometry(cols * this.cell, 0.06, rows * this.cell).translate(0, -0.03, 0),
      new THREE.MeshStandardMaterial({ color: FLOOR, roughness: 0.9 }),
    );
    this.floor.receiveShadow = true;

    const wallCells = maze.walls.flatMap((row, r) => row.flatMap((wall, c) => (wall ? [[r, c] as Cell] : [])));
    this.walls = new THREE.InstancedMesh(
      this.tileGeometry,
      new THREE.MeshStandardMaterial({ color: WALL, roughness: 0.85 }),
      Math.max(wallCells.length, 1),
    );
    this.wallCells = wallCells;
    wallCells.forEach((cell, n) => this.place(this.walls!, n, cell, 0.55 * this.cell * this.relief, 0.98));
    this.walls.count = wallCells.length;
    this.walls.castShadow = true;
    this.walls.receiveShadow = true;

    // Room for every cell twice: the path is drawn on top of the explored cells.
    this.tiles = new THREE.InstancedMesh(this.tileGeometry, new THREE.MeshStandardMaterial({ roughness: 0.6 }), rows * cols * 2);
    for (let n = 0; n < rows * cols * 2; n++) this.tiles.setColorAt(n, FLOOR);
    this.tiles.count = 0;

    this.group.add(this.floor, this.walls, this.tiles);

    const s = this.cell;
    this.startRing.scale.setScalar(s);
    this.startRing.position.copy(this.at(maze.start, 0.02));
    this.goalBeacon.scale.setScalar(s);
    this.goalBeacon.position.copy(this.at(maze.goal, 0.02));
  }

  /** Raise or flatten the walls (0 to 1), as the scene phases between 2D and 3D. */
  setRelief(relief: number): void {
    if (relief === this.relief) return;
    this.relief = relief;
    if (!this.walls) return;
    this.wallCells.forEach((cell, n) => this.place(this.walls!, n, cell, 0.55 * this.cell * relief, 0.98));
    this.walls.instanceMatrix.needsUpdate = true;
  }

  /** The maze cell under a world point (on the floor), or null if it's outside the maze. */
  cellAt(point: THREE.Vector3): Cell | null {
    if (!this.maze) return null;
    const rows = this.maze.walls.length;
    const cols = this.maze.walls[0].length;
    const c = Math.round(point.x / this.cell + (cols - 1) / 2);
    const r = Math.round(point.z / this.cell + (rows - 1) / 2);
    return r >= 0 && r < rows && c >= 0 && c < cols ? [r, c] : null;
  }

  /** The size of one maze cell, in world units. */
  get cellSize(): number {
    return this.cell;
  }

  /** Draw the search's progress and drive the rover for the in-flight step. */
  render(state: ArrayState, frame: Frame | null, rover: Rover): void {
    const tiles = this.tiles;
    const maze = this.maze;
    if (!tiles || !maze) return;
    const step = frame?.step;
    const t = frame?.t ?? 0;
    const e = easeInOut(t);
    let n = 0;
    const tile = (cell: Cell, color: THREE.Color, height: number, grow = 1) =>
      this.place(tiles, n++, cell, height * this.cell, 0.82 * grow, color);

    for (const key of state.visited) tile(parseKey(key), VISITED, 0.05);
    for (const key of state.frontier) tile(parseKey(key), FRONTIER, 0.07);
    // A newly discovered cell pops up into the frontier.
    if (step?.kind === 'discover') tile(step.cell, FRONTIER, 0.07, 0.3 + 0.7 * e);

    // The path lights up from start to goal as the rover drives it.
    const path = step?.kind === 'path' ? step.cells : state.path;
    if (path) {
      const shown = step?.kind === 'path' ? Math.ceil(clamp01(t / 0.9) * path.length) : path.length;
      for (let k = 0; k < shown; k++) tile(path[k], PATH, 0.12);
    }
    tiles.count = n;
    tiles.instanceMatrix.needsUpdate = true;
    tiles.instanceColor!.needsUpdate = true;

    this.driveRover(state, step, t, e, rover);
  }

  /**
   * The rover drives the corridors: to each cell being explored it takes the shortest route
   * through open cells from where it last was (breadth-first search jumps about, so this can
   * be a long way round). It faces the way it's going.
   */
  private driveRover(state: ArrayState, step: Frame['step'] | undefined, t: number, e: number, rover: Rover): void {
    const maze = this.maze!;
    const home = state.current ?? maze.start;
    let route: Cell[] = [home];
    let along = 0;
    if (step?.kind === 'visit') {
      route = this.route(home, step.cell);
      along = e * (route.length - 1);
    } else if (step?.kind === 'path') {
      route = step.cells;
      along = clamp01(t / 0.9) * (route.length - 1);
    }
    const k = Math.min(route.length - 1, Math.floor(along));
    const a = this.at(route[k], 0);
    const b = this.at(route[Math.min(route.length - 1, k + 1)], 0);
    const f = along - k;
    const heading = b.distanceTo(a) > 1e-6 ? Math.atan2(b.z - a.z, b.x - a.x) : rover.heading;
    rover.place(lerp(a.x, b.x, f), lerp(a.z, b.z, f), heading);
  }

  /** Shortest route between two open cells, through open cells (cached per maze). */
  private route(from: Cell, to: Cell): Cell[] {
    const key = `${from}>${to}`;
    const cached = this.routes.get(key);
    if (cached) return cached;
    const walls = this.maze!.walls;
    const came = new Map<string, Cell | null>([[`${from}`, null]]);
    const queue: Cell[] = [from];
    while (queue.length) {
      const [r, c] = queue.shift()!;
      if (r === to[0] && c === to[1]) break;
      for (const next of [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]] as Cell[]) {
        if (walls[next[0]]?.[next[1]] !== 0 || came.has(`${next}`)) continue;
        came.set(`${next}`, [r, c]);
        queue.push(next);
      }
    }
    const route: Cell[] = [];
    for (let cell: Cell | null | undefined = to; cell; cell = came.get(`${cell}`)) route.unshift(cell);
    const result = route[0]?.[0] === from[0] && route[0]?.[1] === from[1] ? route : [from, to];
    this.routes.set(key, result);
    return result;
  }

  /** World position of a cell's centre, at height y. */
  private at([r, c]: Cell, y: number): THREE.Vector3 {
    const rows = this.maze!.walls.length;
    const cols = this.maze!.walls[0].length;
    return new THREE.Vector3((c - (cols - 1) / 2) * this.cell, y, (r - (rows - 1) / 2) * this.cell);
  }

  private place(mesh: THREE.InstancedMesh, n: number, cell: Cell, height: number, fill: number, color?: THREE.Color): void {
    const p = this.at(cell, 0);
    this.position.copy(p);
    this.scale.set(this.cell * fill, Math.max(height, 0.001), this.cell * fill);
    this.matrix.compose(this.position, this.rotation, this.scale);
    mesh.setMatrixAt(n, this.matrix);
    if (color) mesh.setColorAt(n, this.color.copy(color));
  }
}

