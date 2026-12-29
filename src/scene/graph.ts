import * as THREE from 'three';
import { cellKey, nodeName, type ArrayState, type Frame, type Graph } from '../playback';

/**
 * Node colours, after the textbook search colouring: white is undiscovered, grey is
 * discovered and waiting in the frontier, black is explored. The route found is amber.
 */
export const WHITE = new THREE.Color('#e8e6f7');
export const GREY = new THREE.Color('#8d90ad');
export const BLACK = new THREE.Color('#1d1b33');
const PATH = new THREE.Color('#ffb647');
const EDGE = new THREE.Color('#3d3a6e');
const RIM = new THREE.Color('#6b67b8');
const START = new THREE.Color('#5ce1ff');
const GOAL = new THREE.Color('#ffb647');
const CURRENT = new THREE.Color('#8b7bff');

const NODE_RADIUS = 0.62;
const RIM_WIDTH = 0.14;
/** How tall a node stands in 3D. */
const NODE_HEIGHT = 0.6;

const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

/** A node letter, placed over the scene by the caller. */
export interface NodeLabel {
  x: number;
  y: number;
  z: number;
  text: string;
  color: string;
}

/**
 * The graph view for the search algorithms: nodes as discs joined by edges, with arrowheads
 * when the graph is directed. Nodes are coloured white, grey or black as the search runs,
 * and the route lights up amber at the end. Laid out flat on the floor, like the maze.
 */
export class GraphView {
  readonly group = new THREE.Group();
  private graph: Graph | null = null;
  /** Node positions on the floor. */
  private points: THREE.Vector3[] = [];
  private nodes: THREE.InstancedMesh | null = null;
  private rims: THREE.InstancedMesh | null = null;
  private edges: THREE.InstancedMesh | null = null;
  private arrows: THREE.InstancedMesh | null = null;
  /** How much of their height the nodes have: near 0 in the flat 2D plan, 1 in 3D. */
  private relief = 1;

  private readonly disc = new THREE.CylinderGeometry(1, 1, 1, 40).translate(0, 0.5, 0);
  private readonly bar = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  /** An arrowhead pointing along +x. */
  private readonly cone = new THREE.ConeGeometry(0.26, 0.6, 16).rotateZ(-Math.PI / 2);
  private readonly matrix = new THREE.Matrix4();
  private readonly position = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();
  private readonly rotation = new THREE.Quaternion();
  private readonly color = new THREE.Color();
  private readonly up = new THREE.Vector3(0, 1, 0);

  setGraph(graph: Graph): void {
    this.graph = graph;
    for (const old of [this.nodes, this.rims, this.edges, this.arrows]) {
      if (!old) continue;
      this.group.remove(old);
      old.dispose();
    }
    this.points = graph.nodes.map(([x, z]) => new THREE.Vector3(x, 0, z));
    const n = graph.nodes.length;
    const flat = (count: number, geometry: THREE.BufferGeometry) => {
      const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial(), Math.max(count, 1));
      for (let k = 0; k < count; k++) mesh.setColorAt(k, EDGE);
      mesh.count = count;
      this.group.add(mesh);
      return mesh;
    };
    this.edges = flat(graph.edges.length, this.bar);
    this.arrows = flat(graph.directed ? graph.edges.length : 0, this.cone);
    this.rims = flat(n, this.disc);
    this.nodes = flat(n, this.disc);
    this.placeEdges(new Set());
  }

  /** The node a ray from the camera hits, or null. */
  nodeAt(ray: THREE.Raycaster): number | null {
    const targets = [this.nodes, this.rims].filter((m): m is THREE.InstancedMesh => m !== null);
    const hit = ray.intersectObjects(targets, false)[0];
    return hit?.instanceId ?? null;
  }

  /** Raise or flatten the nodes (0 to 1), as the scene phases between 2D and 3D. */
  setRelief(relief: number): void {
    this.relief = relief;
  }

  /** Colour every node and edge for the current state and in-flight step; returns the node letters. */
  render(state: ArrayState, frame: Frame | null): NodeLabel[] {
    const graph = this.graph;
    const nodes = this.nodes;
    const rims = this.rims;
    if (!graph || !nodes || !rims) return [];
    const step = frame?.step;
    const t = frame?.t ?? 0;
    const e = easeInOut(t);

    // The route, lit from start to goal during the final step.
    const route = step?.kind === 'path' ? step.cells : state.path;
    const shown = route ? (step?.kind === 'path' ? Math.ceil(clamp01(t / 0.9) * route.length) : route.length) : 0;
    const onRoute = new Set(route?.slice(0, shown).map(([node]) => node));
    const routeEdges = new Set<string>();
    for (let k = 1; k < shown; k++) routeEdges.add(`${route![k - 1][0]}>${route![k][0]}`);
    this.placeEdges(routeEdges);

    const visiting = step?.kind === 'visit' ? step.cell[0] : -1;
    const current = visiting >= 0 ? visiting : state.current ? state.current[0] : -1;
    const height = Math.max(NODE_HEIGHT * this.relief, 0.02);
    const labels: NodeLabel[] = [];

    this.points.forEach((p, i) => {
      const key = cellKey([i, -1]);
      let fill = state.visited.has(key) ? BLACK : state.frontier.has(key) ? GREY : WHITE;
      // White turns grey as it's discovered, grey turns black as it's explored.
      if (step?.kind === 'discover' && step.cell[0] === i) fill = this.color.copy(WHITE).lerp(GREY, e);
      else if (visiting === i) fill = this.color.copy(GREY).lerp(BLACK, e);
      if (onRoute.has(i)) fill = PATH;

      const rim = i === current ? CURRENT : i === graph.start ? START : i === graph.goal ? GOAL : RIM;
      const pop = (step?.kind === 'discover' && step.cell[0] === i) || visiting === i ? 1 + 0.18 * Math.sin(Math.PI * t) : 1;
      const r = NODE_RADIUS * pop;
      this.place(rims, i, p, r + RIM_WIDTH, height * 0.6, rim);
      this.place(nodes, i, p, r, height, fill);
      labels.push({ x: p.x, y: height + 0.01, z: p.z, text: nodeName(i), color: fill === BLACK ? '#e8e6f7' : '#07060f' });
    });
    for (const mesh of [nodes, rims]) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
    }
    return labels;
  }

  /** Edges as flat strips between node rims, amber where they're on the route; plus arrowheads. */
  private placeEdges(route: Set<string>): void {
    const graph = this.graph;
    const edges = this.edges;
    if (!graph || !edges) return;
    graph.edges.forEach(([a, b], k) => {
      const from = this.points[a];
      const to = this.points[b];
      const dx = to.x - from.x;
      const dz = to.z - from.z;
      const length = Math.hypot(dx, dz);
      const angle = Math.atan2(dz, dx);
      const lit = route.has(`${a}>${b}`) || (!graph.directed && route.has(`${b}>${a}`));
      this.rotation.setFromAxisAngle(this.up, -angle);
      this.position.set((from.x + to.x) / 2, 0.004, (from.z + to.z) / 2);
      this.scale.set(Math.max(length - 2 * (NODE_RADIUS + RIM_WIDTH), 0.01), 0.008, lit ? 0.2 : 0.1);
      this.matrix.compose(this.position, this.rotation, this.scale);
      edges.setMatrixAt(k, this.matrix);
      edges.setColorAt(k, lit ? PATH : EDGE);

      if (graph.directed && this.arrows) {
        // The arrowhead sits just outside the target node's rim, pointing at it.
        const back = NODE_RADIUS + RIM_WIDTH + 0.3;
        this.position.set(to.x - (dx / length) * back, 0.08, to.z - (dz / length) * back);
        this.scale.set(1, 1, 1);
        this.matrix.compose(this.position, this.rotation, this.scale);
        this.arrows.setMatrixAt(k, this.matrix);
        this.arrows.setColorAt(k, lit ? PATH : RIM);
      }
    });
    this.rotation.identity();
    for (const mesh of [edges, this.arrows]) {
      if (!mesh) continue;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  private place(mesh: THREE.InstancedMesh, k: number, p: THREE.Vector3, radius: number, height: number, color: THREE.Color): void {
    this.position.copy(p);
    this.scale.set(radius, height, radius);
    this.matrix.compose(this.position, this.rotation, this.scale);
    mesh.setMatrixAt(k, this.matrix);
    mesh.setColorAt(k, color);
  }
}
