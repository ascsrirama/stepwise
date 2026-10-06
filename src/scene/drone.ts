import * as THREE from 'three';

/**
 * Where a drone's beam is aimed. `y` is the beam's tip (a bar's top when holding one);
 * `grip` is beam strength, 0 (idle glow) to 1 (holding a bar).
 */
export interface DronePose {
  x: number;
  y: number;
  z: number;
  grip: number;
}

const hull = new THREE.MeshStandardMaterial({ color: '#1c1d2b', metalness: 0.5, roughness: 0.45 });
const bodyGeometry = new THREE.CylinderGeometry(0.62, 0.78, 0.16, 32);
const domeGeometry = new THREE.SphereGeometry(0.34, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2);
const rimGeometry = new THREE.TorusGeometry(0.72, 0.035, 8, 48).rotateX(Math.PI / 2);
const lampGeometry = new THREE.CircleGeometry(0.32, 24).rotateX(Math.PI / 2);
/** A cone with its point at the origin, opening downward over a unit length. */
const beamGeometry = new THREE.ConeGeometry(1, 1, 32, 1, true).translate(0, -0.5, 0);

/**
 * A small saucer that hovers `hover` units above whatever its tractor beam is aimed at.
 * The beam is a soft cone that brightens as the drone takes hold of a bar.
 */
export class Drone {
  readonly group = new THREE.Group();
  pose: DronePose;
  /** Pose at the start of the current step, which travel moves are measured from. */
  from: DronePose;

  private readonly craft = new THREE.Group();
  private readonly beam: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly lamp: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private size = 1;
  private barWidth = 1;

  constructor(
    color: THREE.ColorRepresentation,
    readonly park: DronePose,
    private readonly hover: number,
  ) {
    const body = new THREE.Mesh(bodyGeometry, hull);
    const dome = new THREE.Mesh(
      domeGeometry,
      new THREE.MeshStandardMaterial({ color: '#2b2d40', emissive: color, emissiveIntensity: 0.25, metalness: 0.3, roughness: 0.3 }),
    );
    dome.position.y = 0.08;
    const rim = new THREE.Mesh(rimGeometry, new THREE.MeshBasicMaterial({ color }));
    this.lamp = new THREE.Mesh(lampGeometry, new THREE.MeshBasicMaterial({ color, transparent: true, side: THREE.DoubleSide }));
    this.lamp.position.y = -0.085;
    body.castShadow = dome.castShadow = true;
    this.craft.add(body, dome, rim, this.lamp);

    this.beam = new THREE.Mesh(
      beamGeometry,
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    );

    this.group.add(this.craft, this.beam);
    this.pose = { ...park };
    this.from = { ...park };
  }

  setBarWidth(width: number): void {
    this.barWidth = width;
    // Shrink with the bars, but stay big enough to read as a craft.
    this.size = THREE.MathUtils.clamp(width * 1.4, 0.55, 1.25);
  }

  /** Move the meshes to match `pose`. */
  update(): void {
    const { x, y, z, grip } = this.pose;
    const s = this.size;
    // A gentle idle bob, so the drones feel like they're hovering.
    const bob = Math.sin(performance.now() / 600 + this.hover * 3) * 0.05 * s;
    const altitude = y + this.hover * s;

    this.craft.position.set(x, altitude + bob, z);
    this.craft.scale.setScalar(s);

    // The beam runs from the drone's underside down to the tip and covers the bar's top.
    const length = Math.max(0.01, altitude - 0.08 * s - y);
    const spread = this.barWidth * 0.62 + 0.05;
    this.beam.position.set(x, altitude - 0.08 * s, z);
    this.beam.scale.set(spread, length, spread);
    this.beam.material.opacity = 0.05 + 0.35 * grip;
    this.lamp.material.opacity = 0.35 + 0.65 * grip;
  }
}
