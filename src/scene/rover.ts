import * as THREE from 'three';

const BODY = '#4b4799';
const DARK = '#2a2359';
const GLOW = '#8b7bff';

/**
 * The maze explorer: a little rover that drives the corridors. Built one unit long and
 * scaled to the maze's cell size; it faces +x at heading 0.
 */
export class Rover {
  readonly group = new THREE.Group();
  /** Which way it faces, in radians: 0 is +x, π/2 is +z. */
  heading = 0;

  constructor() {
    const body = new THREE.MeshStandardMaterial({ color: BODY, roughness: 0.7 });
    const dark = new THREE.MeshStandardMaterial({ color: DARK, roughness: 0.8 });
    const glow = new THREE.MeshBasicMaterial({ color: GLOW });

    const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.2, 0.46), body);
    chassis.position.y = 0.17;
    const cab = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.38), body);
    cab.position.set(-0.04, 0.35, 0);
    // A glowing visor across the front of the cab: its "eyes".
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.07, 0.3), glow);
    visor.position.set(0.13, 0.36, 0);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.22, 8), dark);
    mast.position.set(-0.14, 0.53, 0.12);
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8), glow);
    beacon.position.set(-0.14, 0.65, 0.12);
    this.group.add(chassis, cab, visor, mast, beacon);

    const wheel = new THREE.CylinderGeometry(0.09, 0.09, 0.07, 16).rotateX(Math.PI / 2);
    for (const x of [-0.2, 0.2]) {
      for (const z of [-0.25, 0.25]) {
        const w = new THREE.Mesh(wheel, dark);
        w.position.set(x, 0.09, z);
        this.group.add(w);
      }
    }
    for (const mesh of this.group.children) mesh.castShadow = true;
  }

  /** Scale the rover to the maze: about three quarters of a cell long. */
  setSize(cell: number): void {
    this.group.scale.setScalar(cell * 0.75);
  }

  /** Put it at (x, z), turning smoothly toward `heading` rather than snapping round corners. */
  place(x: number, z: number, heading: number): void {
    let turn = heading - this.heading;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    this.heading += turn * 0.25;
    this.group.position.set(x, 0, z);
    this.group.rotation.y = -this.heading;
  }
}
