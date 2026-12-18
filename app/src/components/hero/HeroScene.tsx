"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { layoutLines } from "@/lib/wordmark";
import { CLERK_VB } from "../ClerkArt";
import { VIEW } from "./HeroPoster";

/**
 * The hero sequence, built from the real Tektur outlines (a tenth of the cap height is one world unit). Timeline:
 *   dashed outlines of the letters draw on  ->  Clerk flies in from the right on its boot thrusters (overshoot)  ->  its scanner
 *   arm tracks each letter in turn and the cyan beam hits it, a solid block slams in (sparks)  ->  Clerk lands with a bounce
 *   and a puff of dust beside the finished wordmark.
 * The DOM Clerk (an SVG) is moved from here so it shares the timeline with the 3D letters; the arm angle and beam length are
 * handed to it as CSS variables.
 */
const SEAL = new THREE.Color("#ff4a1c");
const CYAN = new THREE.Color("#22d3ee");
const WHITE = new THREE.Color("#ffffff");
const DEPTH = 2.2;
const LINES = ["QUIET", "TILL"];
const VIS_H = VIEW.h; // world units visible at z = 0
const ORIGIN = { x: -VIEW.w / 2 + VIEW.x, y: VIS_H / 2 - VIEW.y }; // top-left of the wordmark
const SHOULDER = { x: 14, y: 166 }; // the scanner arm's pivot in Clerk's own units

const T = { draw: 0.15, drawStep: 0.075, flyIn: 0.9, flyEnd: 2.5, first: 2.8, step: 0.4, beamLead: 0.34, landAt: 6.5, landEnd: 7.3, done: 8.6 };

const ease = {
  outCubic: (x: number) => 1 - Math.pow(1 - x, 3),
  outBack: (x: number) => 1 + 2.7 * Math.pow(x - 1, 3) + 1.7 * Math.pow(x - 1, 2),
  outBackSoft: (x: number) => 1 + 1.9 * Math.pow(x - 1, 3) + 0.9 * Math.pow(x - 1, 2),
  smooth: (x: number) => x * x * (3 - 2 * x),
};
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

interface Letter {
  i: number;
  geo: THREE.ExtrudeGeometry;
  edges: THREE.BufferGeometry;
  ticks: THREE.BufferGeometry;
  x: number;
  y: number;
  center: THREE.Vector3;
}

function buildLetters(): Letter[] {
  const out: Letter[] = [];
  let n = 0;
  for (const p of layoutLines(LINES).placed) {
    const { letter } = p;
    const shapes = letter.shapes.map(({ outer, holes }) => {
      const sh = new THREE.Shape(outer.map(([x, y]) => new THREE.Vector2(x, 10 - y)));
      sh.holes = holes.map((h) => new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, 10 - y))));
      return sh;
    });
    const geo = new THREE.ExtrudeGeometry(shapes, { depth: DEPTH, bevelEnabled: false, curveSegments: 1 });
    const seg: number[] = [];
    for (const loop of letter.shapes.flatMap((s) => [s.outer, ...s.holes])) {
      for (let k = 0; k < loop.length; k++) {
        const [x1, y1] = loop[k]!;
        const [x2, y2] = loop[(k + 1) % loop.length]!;
        seg.push(x1, 10 - y1, 0, x2, 10 - y2, 0);
      }
    }
    const edges = new THREE.BufferGeometry();
    edges.setAttribute("position", new THREE.Float32BufferAttribute(seg, 3));
    const w = letter.w;
    const t = 0.9;
    const c: number[] = [];
    for (const [cx, cy, sx, sy] of [[-0.4, -0.4, 1, 1], [w + 0.4, -0.4, -1, 1], [-0.4, 10.4, 1, -1], [w + 0.4, 10.4, -1, -1]] as const) {
      c.push(cx, cy, 0, cx + sx * t, cy, 0, cx, cy, 0, cx, cy + sy * t, 0);
    }
    const ticks = new THREE.BufferGeometry();
    ticks.setAttribute("position", new THREE.Float32BufferAttribute(c, 3));
    const x = ORIGIN.x + p.x;
    const y = ORIGIN.y - p.y - 10;
    out.push({ i: n++, geo, edges, ticks, x, y, center: new THREE.Vector3(x + w / 2, y + 5, DEPTH) });
  }
  return out;
}

type Mood = "fly" | "scan" | "idle";
const slamAt = (i: number) => T.first + i * T.step;

/** A fixed pool of flat chips: spark squares and receipt-paper strips. */
class Pool {
  max = 700;
  n = 0;
  pos = new Float32Array(this.max * 3);
  vel = new Float32Array(this.max * 3);
  rot = new Float32Array(this.max);
  spin = new Float32Array(this.max);
  size = new Float32Array(this.max * 2);
  born = new Float32Array(this.max);
  life = new Float32Array(this.max);
  grav = new Float32Array(this.max);
  col = new Float32Array(this.max * 3);
  spawn(t: number, p: THREE.Vector3, v: THREE.Vector3, w: number, h: number, life: number, grav: number, c: THREE.Color) {
    const k = this.n++ % this.max;
    this.pos.set([p.x, p.y, p.z], k * 3);
    this.vel.set([v.x, v.y, v.z], k * 3);
    this.rot[k] = Math.random() * 6.28;
    this.spin[k] = (Math.random() - 0.5) * 12;
    this.size.set([w, h], k * 2);
    this.born[k] = t;
    this.life[k] = life;
    this.grav[k] = grav;
    this.col.set([c.r, c.g, c.b], k * 3);
  }
}

function Scene({ clerk, onMood, onLand, onDone }: { clerk: HTMLElement; onMood: (m: Mood) => void; onLand: () => void; onDone: () => void }) {
  const { camera, size, invalidate, setFrameloop } = useThree();
  const letters = useMemo(buildLetters, []);
  const start = useRef<number | null>(null);
  const bursts = useRef(new Set<number>());
  const mood = useRef<Mood | "none">("none");
  const landed = useRef(false);
  const finished = useRef(false);
  const meshes = useRef<(THREE.Mesh | null)[]>([]);
  const outlines = useRef<(THREE.LineSegments | null)[]>([]);
  const tickRefs = useRef<(THREE.LineSegments | null)[]>([]);
    const inst = useRef<THREE.InstancedMesh>(null);
  const pool = useMemo(() => new Pool(), []);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const mats = useMemo(() => [new THREE.MeshBasicMaterial({ color: WHITE }), new THREE.MeshBasicMaterial({ color: SEAL })], []);
  const dashed = useMemo(() => new THREE.LineDashedMaterial({ color: SEAL, dashSize: 0.55, gapSize: 0.38, transparent: true }), []);
  const tickMat = useMemo(() => new THREE.LineBasicMaterial({ color: SEAL }), []);
  const v = useMemo(() => ({ a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3(), col: new THREE.Color() }), []);

  useEffect(() => {
    camera.position.set(1.8, -1.2, VIS_H / (2 * Math.tan(THREE.MathUtils.degToRad(15))));
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    for (const l of letters) {
      outlines.current[l.i]?.computeLineDistances();
    }
    invalidate();
  }, [camera, letters, invalidate]);

  const toPx = (w: THREE.Vector3) => {
    v.c.copy(w).project(camera);
    return { x: ((v.c.x + 1) / 2) * size.width, y: ((1 - v.c.y) / 2) * size.height };
  };

  useFrame((state) => {
    if (finished.current) return;
    if (start.current === null) start.current = state.clock.elapsedTime;
    const t = state.clock.elapsedTime - start.current;

    // ---- letters: outline draw-on, then slam
    for (const l of letters) {
      const m = meshes.current[l.i];
      const o = outlines.current[l.i];
      const tk = tickRefs.current[l.i];
      const s = slamAt(l.i);
      const drawP = clamp01((t - (T.draw + l.i * T.drawStep)) / 0.55);
      if (o) {
        o.visible = t < s + 0.02 && drawP > 0;
        o.geometry.setDrawRange(0, Math.floor((l.edges.attributes.position!.count * drawP) / 2) * 2);
      }
      if (tk) tk.visible = t < s + 0.02 && drawP > 0;
      if (m) {
        const e = clamp01((t - s) / 0.26);
        m.visible = t >= s;
        const k = ease.outBack(e);
        m.position.set(l.x, l.y, (1 - k) * 9);
        const sc = 1 + (1 - e) * 0.12;
        m.scale.set(sc, sc, 1);
        m.position.x = l.x - (sc - 1) * 3;
      }
      if (t >= s && !bursts.current.has(l.i)) {
        bursts.current.add(l.i);
        const c = l.center;
        for (let k = 0; k < 18; k++) {
          const a = Math.random() * 6.28;
          const sp = 7 + Math.random() * 12;
          pool.spawn(t, v.a.set(c.x, c.y, c.z + 0.4), v.b.set(Math.cos(a) * sp, Math.sin(a) * sp * 0.8, 4 + Math.random() * 8), 0.34, 0.34, 0.35 + Math.random() * 0.25, 0, k % 3 === 0 ? CYAN : SEAL);
        }
        for (let k = 0; k < 26; k++) {
          const a = Math.random() * 6.28;
          const sp = 3 + Math.random() * 8;
          pool.spawn(t, v.a.set(c.x + (Math.random() - 0.5) * 4, c.y + 2 + Math.random() * 2, c.z + 0.6), v.b.set(Math.cos(a) * sp, 5 + Math.random() * 9, 2 + Math.random() * 6), 0.42, 1.1, 1.5 + Math.random() * 0.9, 13, k % 2 ? CYAN : SEAL);
        }
      }
    }

    // ---- Clerk: the DOM element is moved on the same clock, and told where to aim
    const cw = clerk.offsetWidth;
    const k = cw / CLERK_VB.full.w; // px per unit of Clerk's own drawing
    const settledLeft = clerk.offsetLeft;
    const settledTop = clerk.offsetTop;
    const shoulderRel = { x: (SHOULDER.x - CLERK_VB.full.x) * k, y: (SHOULDER.y - CLERK_VB.full.y) * k };
    const lastIdx = letters.length - 1;
    const f = clamp01((t - (T.first - 0.45)) / (T.step * (lastIdx + 1))) * (lastIdx + 1);
    const fi = Math.min(lastIdx, Math.floor(f));
    const fr = ease.smooth(clamp01((f - fi) * 1.6));
    const cur = letters[fi]!.center;
    const nxt = letters[Math.min(lastIdx, fi + 1)]!.center;
    const aimW = v.b.set(THREE.MathUtils.lerp(cur.x, nxt.x, fr), THREE.MathUtils.lerp(cur.y, nxt.y, fr), DEPTH);
    // the robot rides at the height of the row being built (a little compressed so its head stays on the stage)
    const rowY = THREE.MathUtils.lerp(cur.y, nxt.y, fr) * 0.55;
    const hover = toPx(v.a.set(VIEW.w / 2 - 11.6, rowY + Math.sin(t * 2.6) * 0.18, DEPTH));
    const hoverTx = 0; // it hovers straight above where it will land, beside the wordmark
    const hoverTy = hover.y - (settledTop + shoulderRel.y);
    const startTx = size.width * 0.75;
    const startTy = -size.height * 0.15;
    let tx = 0;
    let ty = 0;
    let rot = 0;
    let m: "fly" | "scan" | "idle" = "fly";
    if (t < T.flyIn) {
      tx = startTx;
      ty = startTy;
      rot = -12;
    } else if (t < T.flyEnd) {
      const u = (t - T.flyIn) / (T.flyEnd - T.flyIn);
      const e = ease.outBackSoft(u); // overshoots the hover point a little, then settles
      tx = THREE.MathUtils.lerp(startTx, hoverTx, e);
      ty = THREE.MathUtils.lerp(startTy, hoverTy, ease.outCubic(u));
      rot = -12 * (1 - e);
    } else if (t < T.landAt) {
      tx = hoverTx;
      ty = hoverTy;
      m = "scan";
    } else {
      const e = ease.smooth(clamp01((t - T.landAt) / (T.landEnd - T.landAt)));
      tx = THREE.MathUtils.lerp(hoverTx, 0, e);
      ty = THREE.MathUtils.lerp(hoverTy, 0, e);
      m = t < T.landEnd ? "fly" : "idle";
      if (t >= T.landEnd) {
        const q = t - T.landEnd;
        ty -= 9 * Math.exp(-5.5 * q) * Math.abs(Math.sin(q * 11)); // a small bounce on touchdown
      }
    }
    clerk.style.transform = `translate(${tx.toFixed(1)}px,${ty.toFixed(1)}px) rotate(${rot.toFixed(2)}deg)`;
    clerk.style.opacity = "1";
    // arm angle and beam length (in Clerk's own units), while a letter is being scanned
    const target = toPx(aimW);
    const sx = settledLeft + tx + shoulderRel.x;
    const sy = settledTop + ty + shoulderRel.y;
    const dx = target.x - sx;
    const dy = target.y - sy;
    const aim = (Math.atan2(-dy, -dx) * 180) / Math.PI;
    const reach = Math.hypot(dx, dy) / k - 83; // 83 units from the pivot to the scanner's lens
    let beamOn = false;
    for (const l of letters) {
      const s0 = slamAt(l.i);
      if (t > s0 - T.beamLead && t < s0 + 0.1 && m === "scan") beamOn = true;
    }
    clerk.style.setProperty("--aim", `${(m === "scan" ? aim : 0).toFixed(2)}deg`);
    clerk.style.setProperty("--beam", beamOn ? Math.max(0, reach).toFixed(1) : "0");
    if (m !== mood.current) {
      mood.current = m;
      onMood(m);
    }
    if (t >= T.landEnd && !landed.current) {
      landed.current = true;
      onLand();
    }

    // ---- particles
    const im = inst.current;
    if (im) {
      for (let k = 0; k < pool.max; k++) {
        const age = t - pool.born[k]!;
        const life = pool.life[k]!;
        if (!(life > 0) || age < 0 || age > life) {
          dummy.position.set(0, 0, -1000);
          dummy.scale.set(0, 0, 0);
        } else {
          const g = pool.grav[k]!;
          const drag = Math.exp(-1.6 * age);
          const px = pool.pos[k * 3]! + pool.vel[k * 3]! * (1 - drag) / 1.6;
          const py = pool.pos[k * 3 + 1]! + pool.vel[k * 3 + 1]! * (1 - drag) / 1.6 - 0.5 * g * age * age;
          const pz = pool.pos[k * 3 + 2]! + pool.vel[k * 3 + 2]! * (1 - drag) / 1.6;
          const fade = 1 - Math.pow(age / life, 3);
          dummy.position.set(px, py, pz);
          dummy.rotation.set(Math.sin(age * 7 + k) * 1.1, 0, pool.rot[k]! + pool.spin[k]! * age);
          dummy.scale.set(pool.size[k * 2]! * fade, pool.size[k * 2 + 1]! * fade, 1);
          im.setColorAt(k, v.col.setRGB(pool.col[k * 3]!, pool.col[k * 3 + 1]!, pool.col[k * 3 + 2]!));
        }
        dummy.updateMatrix();
        im.setMatrixAt(k, dummy.matrix);
      }
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }

    if (t > T.done) {
      finished.current = true;
      clerk.style.transform = "";
      clerk.style.removeProperty("--aim");
      clerk.style.removeProperty("--beam");
      onDone();
      setFrameloop("demand");
      invalidate();
    }
  });

  return (
    <>
      {letters.map((l) => (
        <group key={l.i}>
          <mesh ref={(r) => void (meshes.current[l.i] = r)} geometry={l.geo} material={mats} visible={false} />
          <lineSegments ref={(r) => void (outlines.current[l.i] = r)} geometry={l.edges} material={dashed} position={[l.x, l.y, 0]} visible={false} />
          <lineSegments ref={(r) => void (tickRefs.current[l.i] = r)} geometry={l.ticks} material={tickMat} position={[l.x, l.y, 0]} visible={false} />
        </group>
      ))}
      <instancedMesh ref={inst} args={[undefined, undefined, pool.max]} frustumCulled={false}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial side={THREE.DoubleSide} />
      </instancedMesh>
    </>
  );
}

export default function HeroScene({ clerk, onReady, onMood, onLand, onDone }: { clerk: HTMLElement; onReady: () => void; onMood: (m: Mood) => void; onLand: () => void; onDone: () => void }) {
  return (
    <Canvas
      flat
      aria-hidden="true"
      dpr={[1, 1.5]}
      camera={{ fov: 30, near: 1, far: 200 }}
      gl={{ alpha: true, antialias: true, powerPreference: "low-power" }}
      onCreated={() => requestAnimationFrame(() => requestAnimationFrame(onReady))}
      style={{ position: "absolute", inset: 0 }}
    >
      <Scene clerk={clerk} onMood={onMood} onLand={onLand} onDone={onDone} />
    </Canvas>
  );
}
