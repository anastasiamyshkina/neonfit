// Сцены для игр на месте (BoxBeat и PoseFlow): терраса на крыше с перголой,
// гирляндами и видом на город. Свет и небо берутся из текущей локации мира:
// закат (тёмная тема) или рассвет (светлая тема).
//
// Каждый класс — «вид» одного игрока с собственной камерой, как Track в world.js:
// constructor(world, offsetX, character), sync(game, dt, time), dispose().

import * as THREE from 'three';
import { canvasTex, makeBuilding } from './world.js';
import { makeCharacter, idlePose } from './characters.js';
import { poseSkeleton } from './poseflow.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const COL = {
  L: 0x35d2ff,     // левая рука — голубой
  R: 0xff4fb8,     // правая рука — розовый
  duck: 0xffc25a,  // присесть — янтарный
  jump: 0xa46bff,  // перепрыгнуть — фиолетовый
  wall: 0xffd7b0,
  pass: 0x7dffc8, miss: 0xff6a7a,
};
const hex = (c) => '#' + c.toString(16).padStart(6, '0');
const rnd = (a, b) => a + Math.random() * (b - a);
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const lerp = (a, b, k) => a + (b - a) * k;
const rad = (d) => (d * Math.PI) / 180;
const norm = (d) => ((((d + 180) % 360) + 360) % 360) - 180; // −180..180

// ------------------------------ общие ассеты ---------------------------------

let SHARED = null;
function shared() {
  if (SHARED) return SHARED;
  const glow = canvasTex(128, 128, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(0.35, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  });
  // плитка террасы: крупные светлые плиты
  const tiles = canvasTex(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#b8a49a'; ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      const v = Math.floor(Math.random() * 12) - 6;
      ctx.fillStyle = `rgb(${214 + v},${200 + v},${192 + v})`;
      ctx.fillRect(x * 64 + 2, y * 64 + 2, 60, 60);
    }
  });
  tiles.wrapS = tiles.wrapT = THREE.RepeatWrapping;
  tiles.repeat.set(3, 18);
  const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...extra });
  SHARED = {
    glow, tiles,
    floor: std(0xffffff, { map: tiles, roughness: 0.6 }),
    wood: std(0x8a6450, { roughness: 0.8 }),
    cream: std(0xefe2d6, { roughness: 0.6 }),
    metal: std(0x3b3436, { metalness: 0.5, roughness: 0.4 }),
    glass: new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.16, roughness: 0.1, metalness: 0.1, depthWrite: false }),
    planter: std(0x5c4a48, { roughness: 0.7 }),
    leaves: [0x7f9e5c, 0x6c8f52, 0x96ad6a].map((c) => std(c, { roughness: 0.9 })),
    bulb: new THREE.MeshBasicMaterial({ color: 0xffe2b0, toneMapped: false }),
    strip: new THREE.MeshBasicMaterial({ color: 0xffc27a, toneMapped: false }),
    neon: (c) => new THREE.MeshBasicMaterial({ color: c, toneMapped: false, fog: false }),
  };
  return SHARED;
}

// Склеивает неподвижные меши с одинаковым материалом в один: сотни
// кустов, лампочек и балок рисуются за несколько вызовов отрисовки.
function mergeStatic(src, dst) {
  src.updateMatrixWorld(true);
  const byMat = new Map();
  src.traverse((o) => {
    if (!o.isMesh || Array.isArray(o.material)) return;
    let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.uv) return;
    if (!byMat.has(o.material)) byMat.set(o.material, []);
    byMat.get(o.material).push(g);
  });
  for (const [mat, geos] of byMat) {
    const merged = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    if (merged) dst.add(new THREE.Mesh(merged, mat));
  }
}

// ---------------------------------- терраса ---------------------------------

const LENGTH = 70; // длина террасы

class Arena {
  constructor(world, offsetX, character) {
    this.world = world; this.ox = offsetX;
    this.group = new THREE.Group();
    this.group.position.x = offsetX;
    world.scene.add(this.group);
    this.sunrise = world.sceneName === 'nature';
    this._buildTerrace();
    this.ch = makeCharacter(character);
    this.group.add(this.ch.root);
    if (!this.ch.skinned) idlePose(this.ch);
    this.light = new THREE.PointLight(0xffc89a, 10, 9, 2);
    this.light.position.set(0, 2.6, 1.5);
    this.group.add(this.light);
    this.camera = new THREE.PerspectiveCamera(55, 1, 0.1, 900);
    this.fx = []; // короткие вспышки
  }

  _buildTerrace() {
    const S = shared(), g = new THREE.Group(); // всё неподвижное, потом склеивается
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(12, LENGTH), S.floor);
    floor.rotation.x = -Math.PI / 2; floor.position.z = -LENGTH / 2 + 6; g.add(floor);
    // световые полосы вдоль пола, как на макете
    for (const x of [-3.2, 3.2]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.03, LENGTH), S.strip);
      strip.position.set(x, 0.02, -LENGTH / 2 + 6); g.add(strip);
    }
    // ограждение: стекло и металлический поручень
    for (const s of [-1, 1]) {
      const glass = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.1, LENGTH), S.glass);
      glass.position.set(s * 6, 0.55, -LENGTH / 2 + 6); g.add(glass);
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, LENGTH), S.metal);
      rail.position.set(s * 6, 1.12, -LENGTH / 2 + 6); g.add(rail);
      // кашпо с кустами
      for (let z = 2; z > -LENGTH + 8; z -= rnd(5, 8)) {
        const p = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.55, 1.4), S.planter);
        p.position.set(s * 5.2, 0.28, z); g.add(p);
        for (let k = 0; k < 3; k++) {
          const b = new THREE.Mesh(new THREE.IcosahedronGeometry(rnd(0.35, 0.55), 1), S.leaves[k % 3]);
          b.position.set(s * 5.2 + rnd(-0.2, 0.2), 0.75 + rnd(0, 0.25), z + rnd(-0.45, 0.45)); g.add(b);
        }
        if (Math.random() < 0.35) { // высокое растение
          const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 1.6, 6), S.wood);
          stem.position.set(s * 5.2, 1.3, z); g.add(stem);
          const top = new THREE.Mesh(new THREE.IcosahedronGeometry(0.7, 1), S.leaves[1]);
          top.position.set(s * 5.2, 2.3, z); g.add(top);
        }
      }
    }
    // пергола: столбы, балки и гирлянды
    for (let z = 1; z > -46; z -= 6) {
      for (const s of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.22, 3.8, 0.22), S.cream);
        post.position.set(s * 4.6, 1.9, z); g.add(post);
      }
      const beam = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.22, 0.26), S.wood);
      beam.position.set(0, 3.85, z); g.add(beam);
      // гирлянда провисает между столбами
      for (let k = 0; k <= 10; k++) {
        const x = -4.4 + k * 0.88, sag = 0.45 * (1 - Math.pow((x / 4.4), 2));
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), S.bulb);
        bulb.position.set(x, 3.65 - sag, z); g.add(bulb);
      }
      if (z < -6 && Math.random() < 0.5) { // свисающая зелень (не над самым игроком)
        const ivy = new THREE.Mesh(new THREE.IcosahedronGeometry(0.4, 1), S.leaves[2]);
        ivy.scale.y = 1.6; ivy.position.set(rnd(-4, 4), 3.4, z); g.add(ivy);
      }
    }
    for (const x of [-4.6, -1.5, 1.5, 4.6]) {
      const lon = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 48), S.wood);
      lon.position.set(x, 4.02, -22); g.add(lon);
    }
    // город вокруг: дома стоят ниже террасы, видны крыши и верхние этажи
    const A = this.world.assets;
    for (const s of [-1, 1]) {
      for (let z = 10; z > -260; z -= rnd(16, 26)) {
        const b = makeBuilding(A);
        b.position.set(s * rnd(16, 40), -rnd(18, 30), z); g.add(b);
      }
    }
    for (let x = -120; x < 120; x += rnd(18, 28)) {
      const b = makeBuilding(A);
      b.position.set(x, -rnd(10, 25), -rnd(160, 260)); g.add(b);
    }
    // солнце у горизонта
    const sun = new THREE.Mesh(new THREE.CircleGeometry(30, 48),
      new THREE.MeshBasicMaterial({ color: this.sunrise ? 0xfff0c8 : 0xffd6a0, fog: false, transparent: true, opacity: 0.85 }));
    sun.position.set(this.sunrise ? 40 : -25, this.sunrise ? 38 : 22, -420); g.add(sun);
    mergeStatic(g, this.group);
  }

  // Вспышка-кольцо (попадание, прохождение стены)
  burst(pos, color, size = 1) {
    const S = shared();
    const m = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.42, 32),
      new THREE.MeshBasicMaterial({ color, transparent: true, toneMapped: false, depthWrite: false, side: THREE.DoubleSide }));
    m.position.copy(pos); this.group.add(m);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: S.glow, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    halo.position.copy(pos); halo.scale.setScalar(1.4 * size); this.group.add(halo);
    this.fx.push({ m, halo, t: 0, size });
  }

  _syncFx(dt) {
    for (const f of this.fx) {
      f.t += dt;
      const k = f.t / 0.4;
      f.m.scale.setScalar((1 + k * 2.5) * f.size);
      f.m.material.opacity = 1 - k;
      f.halo.material.opacity = 1 - k;
    }
    for (const f of this.fx.filter((x) => x.t >= 0.4)) { this.group.remove(f.m, f.halo); f.m.material.dispose(); f.halo.material.dispose(); }
    this.fx = this.fx.filter((x) => x.t < 0.4);
  }

  dispose() { this.world.scene.remove(this.group); }
}

// ------------------------------------ BoxBeat --------------------------------

const HIT_Z = -0.85;     // где мишень встречается с кулаком
const FLY = 28;          // с какого расстояния летит мишень
const TARGET_POS = { L: [-0.62, 1.55], R: [0.62, 1.55] };

// Плитка с кулаком: тёмный центр, неоновая рамка и значок
function fistTexture(color) {
  return canvasTex(128, 128, (ctx, w, h) => {
    const c = hex(color);
    ctx.fillStyle = 'rgba(28,20,36,0.92)';
    roundRect(ctx, 4, 4, w - 8, h - 8, 26); ctx.fill();
    ctx.strokeStyle = c; ctx.lineWidth = 7; ctx.shadowColor = c; ctx.shadowBlur = 16;
    roundRect(ctx, 8, 8, w - 16, h - 16, 22); ctx.stroke();
    // кулак: ладонь и четыре пальца
    ctx.fillStyle = c; ctx.shadowBlur = 10;
    roundRect(ctx, 38, 56, 52, 38, 12); ctx.fill();
    for (let i = 0; i < 4; i++) { roundRect(ctx, 38 + i * 13, 40, 12, 24, 6); ctx.fill(); }
    roundRect(ctx, 28, 62, 16, 22, 7); ctx.fill(); // большой палец
  });
}
function chevronTexture(color, dir) {
  return canvasTex(256, 64, (ctx, w, h) => {
    const c = hex(color);
    ctx.strokeStyle = c; ctx.lineWidth = 8; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.shadowColor = c; ctx.shadowBlur = 12;
    for (const x of [70, 128, 186]) {
      ctx.beginPath();
      if (dir === 'down') { ctx.moveTo(x - 20, 18); ctx.lineTo(x, 44); ctx.lineTo(x + 20, 18); }
      else { ctx.moveTo(x - 20, 46); ctx.lineTo(x, 20); ctx.lineTo(x + 20, 46); }
      ctx.stroke();
    }
  });
}
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

let BOX_ASSETS = null;
function boxAssets() {
  if (BOX_ASSETS) return BOX_ASSETS;
  const S = shared();
  const tile = (color) => {
    const face = new THREE.MeshBasicMaterial({ map: fistTexture(color), toneMapped: false, fog: false, transparent: true });
    const side = S.neon(color);
    return [side, side, side, side, face, face];
  };
  BOX_ASSETS = {
    tileGeo: new THREE.BoxGeometry(0.72, 0.72, 0.14),
    tiles: { L: tile(COL.L), R: tile(COL.R) },
    barGeo: new THREE.BoxGeometry(2.6, 0.2, 0.2),
    bars: { duck: S.neon(COL.duck), jump: S.neon(COL.jump) },
    chevrons: {
      duck: new THREE.MeshBasicMaterial({ map: chevronTexture(COL.duck, 'down'), transparent: true, toneMapped: false, fog: false, depthWrite: false }),
      jump: new THREE.MeshBasicMaterial({ map: chevronTexture(COL.jump, 'up'), transparent: true, toneMapped: false, fog: false, depthWrite: false }),
    },
  };
  return BOX_ASSETS;
}

export class BoxView extends Arena {
  constructor(world, offsetX, character) {
    super(world, offsetX, character);
    this.meshes = new Map();
    this.camera.position.set(offsetX, 2.45, 4.1);
    this.camera.lookAt(offsetX, 1.5, -6);
    // зоны удара: еле заметные рамки там, где мишень встречается с кулаком
    this.zones = {};
    for (const k of ['L', 'R']) {
      const [x, y] = TARGET_POS[k];
      const z = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(0.8, 0.8)),
        new THREE.LineBasicMaterial({ color: COL[k], transparent: true, opacity: 0.35, toneMapped: false }));
      z.position.set(x, y, HIT_Z); this.group.add(z); this.zones[k] = z;
    }
    this.airStart = -10; this.wasAir = false;
  }

  _mesh(tg) {
    const A = boxAssets(), S = shared();
    const g = new THREE.Group();
    if (tg.kind === 'L' || tg.kind === 'R') {
      const m = new THREE.Mesh(A.tileGeo, A.tiles[tg.kind].map((x) => x.clone()));
      g.add(m); g.userData.mats = m.material;
      g.position.set(TARGET_POS[tg.kind][0], TARGET_POS[tg.kind][1], 0);
    } else {
      const y = tg.kind === 'duck' ? 1.62 : 0.22;
      const bar = new THREE.Mesh(A.barGeo, A.bars[tg.kind].clone());
      const chev = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.3), A.chevrons[tg.kind].clone());
      chev.position.set(0, tg.kind === 'duck' ? -0.32 : 0.3, 0.02);
      for (const s of [-1, 1]) { // стойки, чтобы балка читалась как препятствие
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, tg.kind === 'duck' ? 1.62 : 0.22, 0.08), A.bars[tg.kind]);
        post.position.set(s * 1.3, -(tg.kind === 'duck' ? 1.62 : 0.22) / 2, 0); bar.add(post);
      }
      g.add(bar, chev); g.userData.mats = [bar.material, chev.material];
      g.position.set(0, y, 0);
    }
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: S.glow, color: COL[tg.kind], transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
    halo.scale.set(tg.kind === 'L' || tg.kind === 'R' ? 1.5 : 3.2, tg.kind === 'L' || tg.kind === 'R' ? 1.5 : 0.9, 1);
    g.add(halo); g.userData.halo = halo;
    this.group.add(g);
    return g;
  }

  sync(game, dt, time) {
    const seen = new Set();
    for (const tg of game.targets) {
      seen.add(tg.id);
      let g = this.meshes.get(tg.id);
      if (!g) { g = this._mesh(tg); this.meshes.set(tg.id, g); }
      const p = game.progressOf(tg);
      let z = HIT_Z - p * FLY, fade = 1;
      if (tg.result === 'hit') {
        const k = (game.time - tg.at) / 0.25;
        z = HIT_Z - 0.3 - k * 1.5; fade = 1 - k;
        g.scale.setScalar(1 + k * 0.6);
        if (!g.userData.burst) { g.userData.burst = true; this.burst(g.position.clone().setZ(HIT_Z), COL[tg.kind], tg.kind === 'L' || tg.kind === 'R' ? 1 : 2); }
      } else if (tg.result === 'miss') {
        fade = Math.max(0, 1 - (game.time - tg.at) / 0.4);
      }
      g.position.z = z;
      // появление издалека: плавно проявляется
      const appear = clamp01((1 - p) * 4);
      for (const m of g.userData.mats) { m.transparent = true; m.opacity = Math.max(0, fade * appear); }
      g.userData.halo.material.opacity = 0.55 * Math.max(0, fade * appear) * (tg.result === 'miss' ? 0.3 : 1);
      g.visible = fade > 0.01;
    }
    for (const [id, g] of this.meshes) if (!seen.has(id)) { this.group.remove(g); this.meshes.delete(id); }

    // рамки зоны удара пульсируют в такт
    const beatPhase = (game.time / game.beat) % 1;
    for (const k of ['L', 'R']) this.zones[k].material.opacity = 0.25 + 0.35 * Math.pow(1 - beatPhase, 3);

    this._animateBoxer(game, dt);
    this._syncFx(dt);
  }

  _animateBoxer(game, dt) {
    const ch = this.ch;
    // прыжок: невысокая дуга
    if (game.airborne && !this.wasAir) this.airStart = game.time;
    this.wasAir = game.airborne;
    const u = (game.time - this.airStart) / 0.55;
    ch.root.position.y = u >= 0 && u <= 1 ? 0.45 * 4 * u * (1 - u) : 0;
    if (ch.skinned) {
      ch.mixer.update(dt);
      return;
    }
    // стойка: кулаки у подбородка, лёгкое покачивание в ритм
    const bob = Math.sin((game.time / game.beat) * Math.PI * 2) * 0.02;
    ch.body.position.y = bob;
    ch.body.rotation.x = -0.08;
    for (const [arm, hand, side] of [[ch.armL, 'L', -1], [ch.armR, 'R', 1]]) {
      const v = (game.time - game.lastPunch[hand]) / 0.3;
      const ext = v < 0 || v > 1 ? 0 : v < 0.35 ? v / 0.35 : 1 - (v - 0.35) / 0.65;
      arm.rotation.x = lerp(0.95, 1.6, ext);
      arm.rotation.z = side * lerp(0.28, 0.02, ext);
      arm.userData.elbow.rotation.x = lerp(2.15, 0.12, ext);
      arm.userData.elbow.rotation.z = 0;
    }
    ch.body.rotation.y = 0.25 * (Math.max(0, 1 - (game.time - game.lastPunch.R) / 0.3) - Math.max(0, 1 - (game.time - game.lastPunch.L) / 0.3));
    // ноги на ширине плеч, присед — колени сгибаются
    const sq = game.squatting ? 1 : 0;
    ch._sq = lerp(ch._sq ?? 0, sq, Math.min(1, dt * 14));
    for (const [leg, side] of [[ch.legL, -1], [ch.legR, 1]]) {
      leg.rotation.x = ch._sq * 0.9; leg.rotation.z = side * 0.1;
      leg.userData.knee.rotation.x = -ch._sq * 1.6;
      leg.userData.knee.rotation.z = 0;
    }
    ch.pose.position.y = -ch._sq * 0.38;
    ch.pose.scale.y = 1;
  }
}

// ------------------------------------ PoseFlow -------------------------------

const WALL_W = 3.2, WALL_H = 2.65;
const WALL_FLY = 26;
const UNIT = 0.6; // метров в одной длине корпуса силуэта

// Стена: светящаяся матовая панель с вырезом-силуэтом позы
const wallCache = new Map();
function wallTexture(poseId) {
  if (wallCache.has(poseId)) return wallCache.get(poseId);
  const W = 512, H = Math.round((512 * WALL_H) / WALL_W);
  const ppm = W / WALL_W, u = UNIT * ppm;
  const { pts, bones, headR } = poseSkeleton(poseId);
  const P = (k) => [W / 2 + pts[k][0] * u, H - 14 - pts[k][1] * u];
  // силуэт отдельно: белый, толстые конечности
  const sil = document.createElement('canvas'); sil.width = W; sil.height = H;
  const drawSil = (ctx, extra, color) => {
    ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.lineWidth = 0.42 * u + extra;
    for (const [a, b] of bones) { ctx.beginPath(); ctx.moveTo(...P(a)); ctx.lineTo(...P(b)); ctx.stroke(); }
    ctx.beginPath(); for (const k of ['lSh', 'rSh', 'rHip', 'lHip']) ctx.lineTo(...P(k)); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(...P('head'), headR * u * 1.3 + extra / 2, 0, Math.PI * 2); ctx.fill();
  };
  drawSil(sil.getContext('2d'), 0, '#fff');

  const tex = canvasTex(W, H, (ctx) => {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, 'rgba(255,214,196,0.9)'); g.addColorStop(1, 'rgba(255,170,160,0.82)');
    ctx.fillStyle = g; roundRect(ctx, 0, 0, W, H, 34); ctx.fill();
    // мягкое внутреннее свечение по краю панели
    ctx.save(); ctx.strokeStyle = 'rgba(255,248,240,0.9)'; ctx.lineWidth = 10; ctx.shadowColor = '#fff2e0'; ctx.shadowBlur = 24;
    roundRect(ctx, 8, 8, W - 16, H - 16, 28); ctx.stroke(); ctx.restore();
    // светящийся контур выреза
    ctx.save(); ctx.shadowColor = '#ffb46b'; ctx.shadowBlur = 28;
    drawSil(ctx, 12, '#ffd9a8'); ctx.restore();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.drawImage(sil, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
  });
  wallCache.set(poseId, tex);
  return tex;
}

export class WallView extends Arena {
  constructor(world, offsetX, character) {
    super(world, offsetX, character);
    this.meshes = new Map();
    // камера выше головы: приближающаяся стена видна над персонажем, а не за спиной
    this.camera.position.set(offsetX, 3.3, 5.2);
    this.camera.lookAt(offsetX, 0.9, -8);
    this.cur = null; // текущие углы персонажа (плавно догоняют цель)
  }

  _mesh(w) {
    const S = shared();
    const g = new THREE.Group();
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(WALL_W, WALL_H),
      new THREE.MeshBasicMaterial({ map: wallTexture(w.pose), transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: false }));
    panel.position.y = WALL_H / 2; g.add(panel);
    const frameMat = S.neon(COL.wall).clone(); frameMat.transparent = true;
    const bar = (wd, ht, x, y) => { const m = new THREE.Mesh(new THREE.BoxGeometry(wd, ht, 0.08), frameMat); m.position.set(x, y, 0); g.add(m); };
    bar(WALL_W + 0.12, 0.1, 0, WALL_H); bar(WALL_W + 0.12, 0.1, 0, 0.05);
    bar(0.1, WALL_H, -WALL_W / 2, WALL_H / 2); bar(0.1, WALL_H, WALL_W / 2, WALL_H / 2);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: S.glow, color: 0xffc89a, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }));
    halo.scale.set(WALL_W * 1.8, WALL_H * 1.6, 1); halo.position.set(0, WALL_H / 2, -0.1); g.add(halo);
    g.userData = { panel, frameMat, halo };
    this.group.add(g);
    return g;
  }

  sync(game, dt, time) {
    const seen = new Set();
    for (const w of game.walls) {
      seen.add(w.id);
      let g = this.meshes.get(w.id);
      if (!g) { g = this._mesh(w); this.meshes.set(w.id, g); }
      const p = game.progressOf(w);
      g.position.z = -0.25 - p * WALL_FLY;
      const ud = g.userData;
      let fade = clamp01((1 - p) * 3);
      if (w.result) {
        const k = (game.time - w.at) / 0.6;
        fade *= Math.max(0, 1 - k);
        ud.frameMat.color.set(w.result === 'miss' ? COL.miss : COL.pass);
        ud.halo.material.color.set(w.result === 'miss' ? COL.miss : COL.pass);
        if (!ud.burst) { ud.burst = true; this.burst(new THREE.Vector3(0, 1.2, -0.3), w.result === 'miss' ? COL.miss : COL.pass, 2.2); }
      } else if (w === game.nextWall()) {
        // ближайшая стена подсвечивается тем ярче, чем лучше совпадает поза
        ud.frameMat.color.setRGB(1, lerp(0.84, 1, game.match), lerp(0.69, 0.85, game.match));
        ud.halo.material.opacity = 0.25 + 0.5 * game.match;
      }
      ud.panel.material.opacity = fade; ud.frameMat.opacity = fade;
      ud.halo.material.opacity = Math.min(ud.halo.material.opacity, fade * 0.8);
    }
    for (const [id, g] of this.meshes) if (!seen.has(id)) { this.group.remove(g); this.meshes.delete(id); }
    this._animatePose(game, dt);
    this._syncFx(dt);
  }

  // Персонаж повторяет позу игрока (камера) или нажатую позу (клавиатура)
  _animatePose(game, dt) {
    const ch = this.ch;
    if (ch.skinned) { ch.mixer.update(dt); return; }
    let target = poseSkeleton('none').angles, drop = 0;
    if (game.time < game.keyUntil && game.keyPose) {
      const sk = poseSkeleton(game.keyPose); target = sk.angles;
      drop = { squat: 0.45, lunge: 0.25 }[game.keyPose] || 0;
    } else if (game.desc) {
      target = { ...target, ...game.desc.angles };
      drop = Math.max(0, game.desc.hipDrop);
    }
    const k = Math.min(1, dt * 12);
    if (!this.cur) this.cur = { ...target, drop: 0 };
    for (const key of Object.keys(target)) this.cur[key] = this.cur[key] + norm(target[key] - this.cur[key]) * k;
    this.cur.drop = lerp(this.cur.drop, drop, k);
    const a = this.cur;
    // наклон корпуса вокруг таза (y ≈ 0,9 м); руки и ноги внутри корпуса,
    // поэтому из их углов вычитаем наклон
    const lean = norm(a.torso - 90), HIP = 0.9;
    const set = (limb, upper, lower, sub) => {
      limb.rotation.set(0, 0, rad(norm(upper - 270 - lean)));
      limb.userData[sub].rotation.set(0, 0, rad(norm(lower - upper)));
    };
    set(ch.armL, a.lUpper, a.lFore, 'elbow'); set(ch.armR, a.rUpper, a.rFore, 'elbow');
    set(ch.legL, a.lThigh, a.lShin, 'knee'); set(ch.legR, a.rThigh, a.rShin, 'knee');
    ch.body.rotation.set(0, 0, rad(lean));
    ch.body.position.set(HIP * Math.sin(rad(lean)), HIP * (1 - Math.cos(rad(lean))), 0);
    ch.pose.position.y = -Math.min(0.5, a.drop) * UNIT;
    ch.pose.scale.y = 1;
  }
}
