import * as THREE from 'three';

/** Where the crane's head is. `y` is the bottom of the head (where it meets a bar top); `grip` runs 0 (open) to 1 (closed). */
export interface CranePose {
  x: number;
  y: number;
  z: number;
  grip: number;
}

export const RUNWAY_Y = 11.5;
export const RAIL_Z = 4.5;
/** How far a bridge reaches past the centre line, so its trolley can sit over the row. */
const OVERHANG = 0.7;
export const JAW_LENGTH = 0.45;
const HEAD_HEIGHT = 0.22;
const BRIDGE_HEIGHT = 0.45;
const TROLLEY_HEIGHT = 0.28;

const steel = new THREE.MeshStandardMaterial({ color: '#4a5060', metalness: 0.6, roughness: 0.4 });
const cableMaterial = new THREE.MeshStandardMaterial({ color: '#0f1116', roughness: 0.8 });
const unitBox = new THREE.BoxGeometry(1, 1, 1);
const hangingBox = new THREE.BoxGeometry(1, 1, 1).translate(0, -0.5, 0);
const hangingCable = new THREE.CylinderGeometry(0.035, 0.035, 1, 6).translate(0, -0.5, 0);

/**
 * A cantilevered bridge crane riding on one runway of the gantry. The front crane
 * (side = 1) runs on top of the bridges and the back crane (side = -1) runs underneath,
 * so their bridges can pass each other. Each bridge only reaches just past the centre
 * line, so a hook pulled out to its own side never crosses the other crane's bridge.
 */
export class Crane {
  readonly group = new THREE.Group();
  pose: CranePose;
  /** Pose at the start of the current step, which travel moves are measured from. */
  from: CranePose;

  private readonly bridge: THREE.Mesh;
  private readonly truck: THREE.Mesh;
  private readonly trolley: THREE.Mesh;
  private readonly cable: THREE.Mesh;
  private readonly head: THREE.Mesh;
  private readonly jaws: [THREE.Mesh, THREE.Mesh];
  private readonly trolleyY: number;
  private readonly cableTop: number;
  private barWidth = 1;

  constructor(side: 1 | -1, color: THREE.ColorRepresentation, readonly park: CranePose) {
    const paint = new THREE.MeshStandardMaterial({ color, metalness: 0.3, roughness: 0.45 });
    const bridgeY = RUNWAY_Y + side * 0.5;

    this.bridge = mesh(unitBox, paint);
    this.bridge.scale.set(0.5, BRIDGE_HEIGHT, RAIL_Z + OVERHANG);
    this.bridge.position.set(0, bridgeY, (side * (RAIL_Z - OVERHANG)) / 2);

    this.truck = mesh(unitBox, paint);
    this.truck.scale.set(1.1, 0.4, 0.8);
    this.truck.position.set(0, bridgeY, side * RAIL_Z);

    this.trolleyY = bridgeY + side * (BRIDGE_HEIGHT + TROLLEY_HEIGHT) / 2;
    this.trolley = mesh(unitBox, steel);
    this.trolley.scale.set(0.55, TROLLEY_HEIGHT, 0.55);

    // The front trolley sits on its bridge, so its cable drops from the bridge underside.
    this.cableTop = side > 0 ? bridgeY - BRIDGE_HEIGHT / 2 : this.trolleyY - TROLLEY_HEIGHT / 2;
    this.cable = mesh(hangingCable, cableMaterial);
    this.head = mesh(unitBox, paint);
    this.jaws = [mesh(hangingBox, steel), mesh(hangingBox, steel)];

    this.group.add(this.bridge, this.truck, this.trolley, this.cable, this.head, ...this.jaws);
    this.pose = { ...park };
    this.from = { ...park };
  }

  setBarWidth(width: number): void {
    this.barWidth = width;
  }

  /** Move the meshes to match `pose`. */
  update(): void {
    const { x, y, z, grip } = this.pose;
    const w = this.barWidth;
    const depth = Math.max(0.3, w * 0.9);

    this.bridge.position.x = x;
    this.truck.position.x = x;
    this.trolley.position.set(x, this.trolleyY, z);

    const headTop = y + HEAD_HEIGHT;
    this.cable.position.set(x, this.cableTop, z);
    this.cable.scale.y = Math.max(0.01, this.cableTop - headTop);

    this.head.position.set(x, y + HEAD_HEIGHT / 2, z);
    this.head.scale.set(w + 0.42, HEAD_HEIGHT, depth);

    const offset = w / 2 + 0.035 + (1 - grip) * 0.12;
    this.jaws.forEach((jaw, n) => {
      jaw.position.set(x + (n === 0 ? -offset : offset), y, z);
      jaw.scale.set(0.07, JAW_LENGTH, depth * 0.85);
    });
  }
}

function mesh(geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh {
  const m = new THREE.Mesh(geometry, material);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}
