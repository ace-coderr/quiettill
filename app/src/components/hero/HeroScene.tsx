"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { glyph, layoutWord } from "@/lib/blockfont";

/**
 * The hero sequence. One cell of the block font is one world unit. Timeline:
 *   blueprint outlines draw on  ->  Clerk flies in on two flames  ->  its scanner beam hits each letter and a solid block
 *   slams in (sparks, receipt-paper confetti)  ->  Clerk lands beside the finished wordmark.
 * The DOM Clerk (an SVG) is moved from here so it shares the timeline with the 3D letters.
 */
const SEAL = new THREE.Color("#ff4a1c");
const CYAN = new THREE.Color("#22d3ee");
const WHITE = new THREE.Color("#ffffff");
const DEPTH = 2.2;
const LINES = ["QUIET", "TILL"];
const ORIGIN = { x: -31, y: 10.5 };
const VIS_H = 21.56; // world units visible at z = 0

const T = { draw: 0.15, drawStep: 0.075, flyIn: 1.0, flyEnd: 2.3, first: 2.6, step: 0.4, beamLead: 0.3, landAt: 6.2, landEnd: 7.0, done: 7.6 };

const ease = {
  outCubic: (x: number) => 1 - Math.pow(1 - x, 3),
  outBack: (x: number) => 1 + 2.7 * Math.pow(x - 1, 3) + 1.7 * Math.pow(x - 1, 2),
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
  LINES.forEach((word, li) => {
    const top = ORIGIN.y - li * 11;
    for (const p of layoutWord(word).glyphs) {
      if (!p.g) continue;
      const shapes = p.g.shapes.map(({ outer, holes }) => {
        const sh = new THREE.Shape(outer.map(([x, y]) => new THREE.Vector2(x, 10 - y)));
        sh.holes = holes.map((h) => new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, 10 - y))));
        return sh;
      });
      const geo = new THREE.ExtrudeGeometry(shapes, { depth: DEPTH, bevelEnabled: false, curveSegments: 1 });
      const seg: number[] = [];
      for (const loop of p.g.loops) {
        for (let k = 0; k < loop.length; k++) {
          const [x1, y1] = loop[k]!;
          const [x2, y2] = loop[(k + 1) % loop.length]!;
          seg.push(x1, 10 - y1, 0, x2, 10 - y2, 0);
        }
      }
      const edges = new THREE.BufferGeometry();
      edges.setAttribute("position", new THREE.Float32BufferAttribute(seg, 3));
      const w = p.g.w;
      const t = 0.9;
      const c: number[] = [];
      for (const [cx, cy, sx, sy] of [[-0.4, -0.4, 1, 1], [w + 0.4, -0.4, -1, 1], [-0.4, 10.4, 1, -1], [w + 0.4, 10.4, -1, -1]] as const) {
        c.push(cx, cy, 0, cx + sx * t, cy, 0, cx, cy, 0, cx, cy + sy * t, 0);
      }
      const ticks = new THREE.BufferGeometry();
      ticks.setAttribute("position", new THREE.Float32BufferAttribute(c, 3));
      const x = ORIGIN.x + p.x;
      const y = top - 10;
      out.push({ i: n++, geo, edges, ticks, x, y, center: new THREE.Vector3(x + w / 2, y + 5, DEPTH) });
    }
  });
  return out;
}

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

function Scene({ clerk, stage, onMood, onDone }: { clerk: HTMLElement; stage: HTMLElement; onMood: (m: "fly" | "idle") => void; onDone: () => void }) {
  const { camera, size, invalidate, setFrameloop } = useThree();
  const letters = useMemo(buildLetters, []);
  const start = useRef<number | null>(null);
  const bursts = useRef(new Set<number>());
  const mood = useRef<"fly" | "idle" | "none">("none");
  const finished = useRef(false);
  const meshes = useRef<(THREE.Mesh | null)[]>([]);
  const outlines = useRef<(THREE.LineSegments | null)[]>([]);
  const tickRefs = useRef<(THREE.LineSegments | null)[]>([]);
  const beam = useRef<THREE.Mesh>(null);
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

    // ---- Clerk: DOM element moved to follow the same clock
    const stageRect = stage.getBoundingClientRect();
    const cw = clerk.offsetWidth;
    const ch = clerk.offsetHeight;
    const settledLeft = clerk.offsetLeft;
    const settledTop = clerk.offsetTop;
    // emitter at (104, 34.5) of a 120 x 150 viewBox; mirrored while it faces left
    const emitFlip = { x: cw * (1 - 104 / 120), y: ch * (34.5 / 150) };
    const lastIdx = letters.length - 1;
    const f = clamp01((t - (T.first - 0.4)) / (T.step * (lastIdx + 1))) * (lastIdx + 1);
    const fi = Math.min(lastIdx, Math.floor(f));
    const fr = ease.smooth(clamp01((f - fi) * 1.6));
    const a = letters[fi]!.center;
    const b = letters[Math.min(lastIdx, fi + 1)]!.center;
    const hx = 20.6 + Math.sin(t * 2.1) * 0.35;
    const hy = THREE.MathUtils.lerp(a.y, b.y, fr) + 1.2 + Math.sin(t * 3) * 0.3;
    const hover = toPx(v.a.set(hx, hy, DEPTH));
    let tx = 0;
    let ty = 0;
    let flip = -1;
    let m: "fly" | "idle" = "fly";
    const hoverTx = hover.x - (settledLeft + emitFlip.x);
    const hoverTy = hover.y - (settledTop + emitFlip.y);
    if (t < T.flyIn) {
      tx = size.width * 1.2;
      ty = -size.height * 0.6;
    } else if (t < T.flyEnd) {
      const e = ease.outCubic((t - T.flyIn) / (T.flyEnd - T.flyIn));
      const startX = size.width * 1.2;
      const startY = -size.height * 0.6;
      tx = THREE.MathUtils.lerp(startX, hoverTx, e);
      ty = THREE.MathUtils.lerp(startY, hoverTy, e);
    } else if (t < T.landAt) {
      tx = hoverTx;
      ty = hoverTy;
    } else {
      const e = ease.smooth(clamp01((t - T.landAt) / (T.landEnd - T.landAt)));
      tx = THREE.MathUtils.lerp(hoverTx, 0, e);
      ty = THREE.MathUtils.lerp(hoverTy, 0, e);
      flip = THREE.MathUtils.lerp(-1, 1, ease.smooth(clamp01((t - T.landAt - 0.25) / 0.4)));
      if (t >= T.landEnd) m = "idle";
    }
    clerk.style.transform = `translate(${tx.toFixed(1)}px,${ty.toFixed(1)}px) scaleX(${flip.toFixed(3)})`;
    clerk.style.opacity = "1";
    if (m !== mood.current) {
      mood.current = m;
      onMood(m);
    }
    void stageRect;
    void ch;

    // ---- beam: from the emitter to the letter being scanned
    const bm = beam.current;
    if (bm) {
      let on = false;
      for (const l of letters) {
        const s = slamAt(l.i);
        if (t > s - T.beamLead && t < s) {
          on = true;
          const from = v.a.set(hx - 0.4, hy, DEPTH + 0.6);
          const to = v.b.copy(l.center);
          to.z = DEPTH + 0.6;
          const len = from.distanceTo(to);
          bm.position.copy(from).add(to).multiplyScalar(0.5);
          bm.scale.set(len, 0.34 + Math.sin(t * 60) * 0.06, 0.34);
          bm.rotation.set(0, 0, Math.atan2(to.y - from.y, to.x - from.x));
        }
      }
      bm.visible = on;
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
      if (bm) bm.visible = false;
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
      <mesh ref={beam} visible={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial color={CYAN} transparent opacity={0.92} />
      </mesh>
      <instancedMesh ref={inst} args={[undefined, undefined, pool.max]} frustumCulled={false}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial side={THREE.DoubleSide} />
      </instancedMesh>
    </>
  );
}

export default function HeroScene({ clerk, stage, onReady, onMood, onDone }: { clerk: HTMLElement; stage: HTMLElement; onReady: () => void; onMood: (m: "fly" | "idle") => void; onDone: () => void }) {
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
      <Scene clerk={clerk} stage={stage} onMood={onMood} onDone={onDone} />
    </Canvas>
  );
}
