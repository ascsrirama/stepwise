import * as THREE from 'three';
import type { ArrayState, Cell, Frame, Maze } from '../playback';
import type { Drone } from './drone';

/** The maze fits in this many units across, the same width as the sorting row. */
const FIELD = 24;

const WALL = new THREE.Color('#2b2d40');
const FLOOR = new THREE.Color('#0d0e16');
const FRONTIER = new THREE.Color('#5eead4');
const VISITED = new THREE.Color('#4b3a8f');
const PATH = new THREE.Color('#d8ccff');

const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const lerp = THREE.MathUtils.lerp;
const parseKey = (key: string) => key.split(',').map(Number) as Cell;

/**
 * The search view: a maze of raised walls on a dark floor. Explored cells, the frontier and
 * the final path are drawn as tiles, and a drone flies to each cell as the search explores it.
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

  constructor() {
    this.startRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.36, 0.05, 8, 40).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: FRONTIER }),
    );
    // The goal: a glowing ring with a faint column of light rising from it.
    this.goalBeacon = new THREE.Group();
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.36, 0.05, 8, 40).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#b388ff' }),
    );
    const column = new THREE.Mesh(
      new THREE.CylinderGeometry(0.3, 0.3, 1, 24, 1, true).translate(0, 0.5, 0),
      new THREE.MeshBasicMaterial({ color: '#b388ff', transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false }),
    );
    column.scale.y = 4;
    this.goalBeacon.add(ring, column);
    this.group.add(this.startRing, this.goalBeacon);
  }

  /** Build the walls and floor for a new maze. */
  setMaze(maze: Maze): void {
    this.maze = maze;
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
    wallCells.forEach((cell, n) => this.place(this.walls!, n, cell, 0.55 * this.cell, 0.98));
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

  /** How big the drone should be: about one cell. */
  get cellSize(): number {
    return this.cell;
  }

  /** Draw the search's progress and fly the drone for the in-flight step. */
  render(state: ArrayState, frame: Frame | null, drone: Drone): void {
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

    // The path lights up from start to goal as the drone flies it.
    const path = step?.kind === 'path' ? step.cells : state.path;
    if (path) {
      const shown = step?.kind === 'path' ? Math.ceil(clamp01(t / 0.9) * path.length) : path.length;
      for (let k = 0; k < shown; k++) tile(path[k], PATH, 0.12);
    }
    tiles.count = n;
    tiles.instanceMatrix.needsUpdate = true;
    tiles.instanceColor!.needsUpdate = true;

    this.flyDrone(state, step, t, e, drone);
  }

  private flyDrone(state: ArrayState, step: Frame['step'] | undefined, t: number, e: number, drone: Drone): void {
    const from = drone.from;
    if (step?.kind === 'visit') {
      // Fly from wherever it was to the cell being explored, then scan it with the beam.
      const to = this.at(step.cell, 0);
      drone.pose = { x: lerp(from.x, to.x, e), y: 0.05, z: lerp(from.z, to.z, e), grip: 0.2 + 0.7 * clamp01((t - 0.55) / 0.35) };
    } else if (step?.kind === 'path') {
      // Follow the route from start to goal.
      const cells = step.cells;
      const along = clamp01(t / 0.9) * (cells.length - 1);
      const k = Math.min(cells.length - 2, Math.floor(along));
      const a = this.at(cells[Math.max(0, k)], 0);
      const b = this.at(cells[Math.max(0, k + 1)] ?? cells[0], 0);
      const f = along - Math.max(0, k);
      drone.pose = { x: lerp(a.x, b.x, f), y: 0.05, z: lerp(a.z, b.z, f), grip: 0.9 };
    } else {
      // Between steps it hovers over the cell it explored last (or the start), beam low.
      const home = this.at(state.current ?? this.maze!.start, 0);
      drone.pose = { x: home.x, y: 0.05, z: home.z, grip: state.path ? 0.6 : 0.25 };
    }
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

