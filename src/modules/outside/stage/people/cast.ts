import * as THREE from 'three';
import { hash } from '@/kernel/rng';
import { Kit } from '../render/kit';
import { besidePerson, findPath, walkGrid } from '../path';
import { Person } from './person';
import type { Plan, SpotPlace } from '../plan';
import type { Grid, Point } from '../path';
import type { Figure, Look, StageTarget } from '../types';
import type { Materials } from '../render/materials';
import type { Place, Props } from './person';

export const PLAYER = 'player';

/** Everybody in the room: where they are, whom they look at, who walks where. */
export class Cast {
  readonly people = new Map<string, Person>();
  private readonly grid: Grid;
  private readonly props: Props;
  private readonly propMaterial: THREE.Material;
  private readonly figures = new Map<string, Figure>();
  private readonly queue: (() => void)[] = [];
  /** Where everybody is or is on the way to, also those whose body is still being made. */
  private readonly places = new Map<string, Place>();
  private readonly met = new Set<string>();
  private greeting: { id: string; until: number; at: THREE.Vector3 } | null = null;
  private target: StageTarget | null = null;
  private playerSpot: string | null = null;
  /** Who talks, and who did last. */
  private speaker: string | null = null;
  /** Whoever spoke last, newest first: they stay in the picture until somebody else has the word. */
  private heard: string[] = [];
  private before: string | null = null;
  private time = 0;
  private readonly blobs: THREE.InstancedMesh;
  private readonly blobMaterial: THREE.ShaderMaterial;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly plan: Plan,
    private readonly materials: Pick<Materials, 'get' | 'person'>,
    private readonly onArrive: (target: StageTarget) => void
  ) {
    this.grid = walkGrid(plan);
    this.propMaterial = materials.get('solid');
    this.props = makeProps();
    this.blobMaterial = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      vertexShader: `varying vec2 vAt; void main() { vAt = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
      fragmentShader: `varying vec2 vAt; void main() { float d = length(vAt); gl_FragColor = vec4(0.03, 0.025, 0.02, pow(max(0.0, 1.0 - d), 1.6) * 0.5); }`
    });
    this.blobs = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      this.blobMaterial,
      60
    );
    this.blobs.count = 0;
    this.blobs.frustumCulled = false;
    this.blobs.renderOrder = 1;
    scene.add(this.blobs);
  }

  private spot(id: string): SpotPlace {
    const { spots } = this.plan;
    return spots.find((s) => s.id === id) ?? spots.find((s) => s.kind === 'door') ?? spots[0];
  }

  /** Two at the same spot stand next to each other instead of in each other. */
  private placeAt(spotId: string, id: string): Place {
    const spot = this.spot(spotId);
    const taken = [PLAYER, ...this.figures.keys()].some(
      (other) => other !== id && this.spotOf(other) === spot.id
    );
    if (!taken) {
      const near = (kind: string): boolean =>
        this.plan.items.some(
          (i) => i.kind === kind && Math.hypot(i.x - spot.x, i.z - spot.z) < 0.75 && i.y > 0.5
        );
      return {
        x: spot.x,
        z: spot.z,
        face: spot.kind === 'door' ? spot.face + Math.PI : spot.face,
        seat: spot.seat,
        top: spot.top,
        from: spot.from,
        keys: !!spot.seat && (near('keyboard') || near('laptop')),
        drink: near('cup') || near('mug')
      };
    }
    const beside = besidePerson(this.grid, spot.from, spot, this.standingPoints(id)) ?? spot.from;
    return {
      x: beside[0],
      z: beside[1],
      face: Math.atan2(spot.x - beside[0], spot.z - beside[1]),
      from: beside
    };
  }

  private spotOf(id: string): string | null {
    return id === PLAYER ? this.playerSpot : (this.figures.get(id)?.spotId ?? null);
  }

  private standingPoints(except: string): Point[] {
    return [...this.places].filter(([id]) => id !== except).map(([, p]) => [p.x, p.z]);
  }

  /** Bodies are made one per frame, so that nothing stutters. */
  private make(id: string, look: Look, place: Place, from?: Place): void {
    this.places.set(id, place);
    this.queue.push(() => {
      if (this.people.has(id)) return;
      const person = new Person(
        id,
        look,
        from ?? place,
        this.materials.person(),
        this.props,
        this.propMaterial
      );
      this.people.set(id, person);
      this.scene.add(person.group);
      if (from) this.walk(person, place);
    });
  }

  addPlayer(look: Look, startSpotId?: string): void {
    const door = this.plan.spots.find((s) => s.kind === 'door');
    const id = startSpotId ?? door?.id ?? this.plan.spots[0].id;
    this.playerSpot = id;
    this.make(PLAYER, look, this.placeAt(id, PLAYER));
  }

  private entered = false;

  /** Takes over who is here now. Newcomers come through the door, others walk to their new spot. */
  sync(figures: readonly Figure[]): void {
    const door = this.plan.spots.find((s) => s.kind === 'door');
    for (const figure of figures) {
      const old = this.figures.get(figure.id);
      this.figures.set(figure.id, figure);
      const person = this.people.get(figure.id);
      if (!old) {
        const place = this.placeAt(figure.spotId, figure.id);
        // Somebody on the way out who turns round.
        if (person) this.walk(person, place);
        else
          this.make(
            figure.id,
            figure.look,
            place,
            this.entered && door ? this.placeAt(door.id, figure.id) : undefined
          );
      } else if (old.spotId !== figure.spotId) {
        const place = this.placeAt(figure.spotId, figure.id);
        if (person) this.walk(person, place);
        else
          this.queue.push(() => {
            const now = this.people.get(figure.id);
            if (now) this.walk(now, place);
          });
        // Whoever is on the way to them follows.
        if (this.target?.kind === 'person' && this.target.id === figure.id && this.told !== this.target)
          this.send(this.target);
      }
    }
    for (const id of [...this.figures.keys()])
      if (!figures.some((f) => f.id === id)) {
        this.figures.delete(id);
        const person = this.people.get(id);
        if (!person) continue;
        // They leave through the door; gone once they get there.
        this.leaving.add(id);
        if (door) this.walk(person, this.placeAt(door.id, id));
      }
    for (const id of this.leaving) if (this.figures.has(id)) this.leaving.delete(id);
    if (figures.length) this.entered = true;
    const talking = figures.find((f) => f.speaking)?.id ?? null;
    if (talking !== this.speaker) {
      if (this.speaker) this.before = this.speaker;
      this.speaker = talking;
      if (talking && talking !== PLAYER)
        this.heard = [talking, ...this.heard.filter((id) => id !== talking)].slice(0, 2);
    }
  }

  private readonly leaving = new Set<string>();

  private walk(person: Person, place: Place): void {
    this.places.set(person.id, place);
    const start = person.standing();
    const way = findPath(this.grid, start, place.from) ?? [start, place.from];
    person.go(way, place);
  }

  /** The player goes there; `onArrive` follows once they are there. */
  send(target: StageTarget): void {
    const player = this.people.get(PLAYER);
    const other = target.kind === 'person' ? this.people.get(target.id) : undefined;
    if (!player || (target.kind === 'person' && !other)) {
      // Bodies still being made come first.
      if (this.queue.length) this.queue.push(() => this.send(target));
      return;
    }
    this.target = target;
    this.greeting = null;
    if (other) {
      const { x, z, face } = this.places.get(other.id)!;
      const from = player.standing();
      const near = besidePerson(
        this.grid,
        from,
        { x, z, face },
        this.standingPoints(PLAYER).filter(([a, b]) => a !== x || b !== z)
      );
      const [nx, nz] = near ?? from;
      this.playerSpot = null;
      this.walk(player, { x: nx, z: nz, face: Math.atan2(x - nx, z - nz), from: [nx, nz] });
      return;
    }
    if (target.kind === 'rack') {
      const bay = this.plan.bays[this.racks.indexOf(target.id)];
      if (!bay) {
        this.onArrive(target);
        return;
      }
      const at: Point = [bay.x + Math.sin(bay.rot) * 1.0, bay.z + Math.cos(bay.rot) * 1.0];
      this.playerSpot = null;
      this.walk(player, { x: at[0], z: at[1], face: bay.rot + Math.PI, from: at });
      return;
    }
    this.playerSpot = target.id;
    this.walk(player, this.placeAt(target.id, PLAYER));
  }

  /** The same without a tap, because of what was said. Whoever is already there stays. */
  bring(target: StageTarget): void {
    if (this.target?.kind === target.kind && this.target.id === target.id) return;
    this.send(target);
  }

  racks: string[] = [];

  /** To a free point of the floor, without a target. */
  stroll(x: number, z: number): boolean {
    const player = this.people.get(PLAYER);
    if (!player) return false;
    const way = findPath(this.grid, player.standing(), [x, z]);
    if (!way || way.length < 2) return false;
    this.target = null;
    this.playerSpot = null;
    const [end, before] = [way[way.length - 1], way[way.length - 2]];
    const place: Place = {
      x: end[0],
      z: end[1],
      face: Math.atan2(end[0] - before[0], end[1] - before[1]),
      from: end
    };
    this.places.set(PLAYER, place);
    player.go(way, place);
    return true;
  }

  /** The one the player deals with now. */
  get partner(): string | null {
    return this.target?.kind === 'person' && this.people.has(this.target.id) ? this.target.id : null;
  }

  get playerWalking(): boolean {
    return this.people.get(PLAYER)?.busy ?? false;
  }

  private gazeOf(id: string, person: Person): THREE.Vector3 | null {
    const head = (other: string | null): THREE.Vector3 | null => {
      const p = other && other !== id ? this.people.get(other) : undefined;
      return p ? p.headPoint(new THREE.Vector3()).add(new THREE.Vector3(0, 0.07, 0)) : null;
    };
    if (this.speaker === id)
      return head(this.partner === id || !this.before ? PLAYER : this.before) ?? head(PLAYER);
    if (this.speaker) return head(this.speaker);
    if (id === PLAYER) return head(this.partner);
    if (this.partner === id && !this.playerWalking) return head(PLAYER);
    // Now and then people look at each other, at whoever comes in, or at what is in front of them.
    const beat = Math.floor((this.time + (hash(id) % 60) / 10) / 5.5);
    const mood = (hash(`${id}:${beat}`) % 100) / 100;
    const player = this.people.get(PLAYER);
    if (
      player &&
      this.playerWalking &&
      mood < 0.6 &&
      player.group.position.distanceTo(person.group.position) < 4
    )
      return head(PLAYER);
    if (mood < 0.4) {
      const near = [...this.people.values()].filter(
        (p) => p !== person && p.group.position.distanceTo(person.group.position) < 2.6
      );
      if (near.length) return head(near[hash(`${beat}${id}`) % near.length].id);
    }
    const spot = this.plan.spots.find((s) => s.id === this.spotOf(id));
    return mood < 0.75 && spot?.look && !person.busy ? new THREE.Vector3(...spot.look) : null;
  }

  /** True while somebody walks or a body was added: shadows have to follow. */
  update(dt: number, still: boolean): boolean {
    this.time += dt;
    let moved = false;
    if (this.queue.length) {
      this.queue.shift()!();
      moved = true;
    }
    if (this.greeting && this.time > this.greeting.until) this.greeting = null;
    for (const [id, person] of this.people) {
      const figure = this.figures.get(id);
      person.setGesture(figure?.gesture ?? 'none', this.time);
      const shaking = this.greeting && (id === PLAYER || id === this.greeting.id) ? this.greeting.at : null;
      const arrived = person.update(still ? 30 : dt, {
        time: this.time,
        gaze: this.gazeOf(id, person),
        speaking: this.speaker === id,
        listening: !!this.speaker && this.speaker !== id,
        shake: shaking
      });
      if (still)
        while (person.busy)
          person.update(0.5, { time: this.time, gaze: null, speaking: false, listening: false, shake: null });
      moved ||= person.moving;
      if (this.leaving.has(id) && !person.busy) {
        this.leaving.delete(id);
        this.people.delete(id);
        this.met.delete(id);
        this.places.delete(id);
        person.dispose();
        moved = true;
      }
      if (id === PLAYER && (arrived || still) && this.target && !person.busy) this.arrive(still);
    }
    this.placeBlobs();
    return moved;
  }

  private told: StageTarget | null = null;

  private arrive(still: boolean): void {
    const target = this.target!;
    if (this.told === target) return;
    this.told = target;
    if (target.kind === 'person' && !this.met.has(target.id)) {
      this.met.add(target.id);
      const [a, b] = [this.people.get(PLAYER)!, this.people.get(target.id)];
      // Hands are shaken standing, with nothing between the two.
      if (b && this.figures.get(target.id)?.greets && !still && !b.place.seat && !b.place.top && !b.busy) {
        const at = a.group.position.clone().add(b.group.position).multiplyScalar(0.5);
        if (a.group.position.distanceTo(b.group.position) < 1.45) {
          b.place.face = Math.atan2(
            a.group.position.x - b.group.position.x,
            a.group.position.z - b.group.position.z
          );
          this.greeting = { id: target.id, until: this.time + 1.9, at: at.setY(1.02) };
        }
      }
    }
    this.onArrive(target);
  }

  private placeBlobs(): void {
    const m = new THREE.Matrix4();
    let n = 0;
    const at = new THREE.Vector3();
    for (const person of this.people.values())
      for (const foot of ['footL', 'footR'] as const) {
        if (n >= 60) break;
        person.rig.bone(foot).getWorldPosition(at);
        const lift = Math.max(0, 1 - Math.max(0, at.y - 0.1) * 5);
        const size = 0.34 * lift + 0.001;
        m.makeRotationY(person.heading).scale(new THREE.Vector3(size * 0.72, 1, size * 1.25));
        m.setPosition(at.x + Math.sin(person.heading) * 0.05, 0.004, at.z + Math.cos(person.heading) * 0.05);
        this.blobs.setMatrixAt(n++, m);
      }
    this.blobs.count = n;
    this.blobs.instanceMatrix.needsUpdate = true;
  }

  get pending(): boolean {
    return this.queue.length > 0;
  }

  /** What has to stay in the picture: the conversation, or everybody when nobody deals with the player. */
  focus(): THREE.Vector3[] {
    const points: THREE.Vector3[] = [];
    const add = (id: string | null): void => {
      const person = id ? this.people.get(id) : undefined;
      if (!person) return;
      const { x, z } = person.place;
      const { x: gx, z: gz } = person.group.position;
      points.push(
        new THREE.Vector3(gx, 0.1, gz),
        new THREE.Vector3(gx, person.traits.height + 0.1, gz),
        new THREE.Vector3(x, 0.1, z)
      );
    };
    const talkers = [this.partner, ...this.heard].filter((id) => id && this.figures.has(id));
    if (!talkers.length) return [];
    add(PLAYER);
    for (const id of new Set(talkers)) add(id);
    return points;
  }

  dispose(): void {
    for (const person of this.people.values()) person.dispose();
    this.people.clear();
    for (const geometry of Object.values(this.props)) geometry.dispose();
    this.blobs.geometry.dispose();
    this.blobs.dispose();
    this.blobMaterial.dispose();
  }
}

/** Things in the right hand: x out of the palm, y along the fingers, z away from the thumb. */
export function makeProps(): Props {
  const make = (draw: (kit: Kit) => void): THREE.BufferGeometry => {
    const kit = new Kit();
    draw(kit);
    const [mesh] = kit.build(() => new THREE.MeshBasicMaterial());
    (mesh.material as THREE.Material).dispose();
    return mesh.geometry;
  };
  return {
    paper: make((k) => {
      k.box(0.0012, 0.297, 0.21, 0.014, 0.075, 0, { color: '#f6f4ee', rough: 0.9, r: 0.0004 });
      for (let i = 0; i < 9; i++)
        k.box(0.0004, 0.004, i % 4 === 3 ? 0.08 : 0.15, 0.0149, 0.11 + i * 0.025, 0, {
          color: '#7d7f86',
          rough: 0.9,
          r: 0.0001
        });
    }),
    phone: make((k) => {
      k.box(0.0085, 0.148, 0.071, 0.018, 0.035, 0.004, { color: '#1b1c1f', rough: 0.3, r: 0.004 });
      k.box(0.0006, 0.138, 0.064, 0.0226, 0.04, 0.004, { color: '#b9cbe0', rough: 0.15, r: 0.0002 });
    }),
    cup: make((k) => {
      k.lathe(
        [
          [0.024, -0.04],
          [0.036, -0.02],
          [0.04, 0.04],
          [0.037, 0.04],
          [0.033, 0.025],
          [0.001, 0.024]
        ],
        0.052,
        0.07,
        0,
        { color: '#efeae0', rough: 0.3, rx: -Math.PI / 2 }
      );
    }),
    pad: make((k) => {
      k.box(0.008, 0.21, 0.15, 0.022, 0.09, 0.0, { color: '#2b2f36', rough: 0.6, r: 0.002 });
      k.box(0.001, 0.2, 0.142, 0.0265, 0.095, 0.0, { color: '#f6f4ee', rough: 0.9, r: 0.0003 });
    }),
    sheet: make((k) => {
      k.box(0.21, 0.0015, 0.297, 0, 0, 0, { color: '#f8f6f0', rough: 0.9, r: 0.0004 });
      for (let i = 0; i < 10; i++)
        k.box(i % 4 === 3 ? 0.09 : 0.15, 0.0003, 0.0035, i % 4 === 3 ? -0.03 : 0, 0.0016, -0.11 + i * 0.019, {
          color: '#8a8c92',
          rough: 0.9,
          r: 0.0001
        });
    }),
    pen: make((k) => {
      k.bar([0.045, 0.125, -0.052], [-0.015, 0.03, -0.035], 0.0042, { color: '#1f2c44', rough: 0.3 });
      k.bar([0.045, 0.125, -0.052], [0.051, 0.1345, -0.054], 0.003, {
        color: '#c9ccd0',
        rough: 0.3,
        metal: 1,
        end: 0.0008
      });
    })
  };
}
