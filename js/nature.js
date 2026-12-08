// Локация «Природа на рассвете»: просёлочная дорога через луга, деревья,
// озёра, горы на горизонте и животные по сторонам. Всё собрано из простых
// фигур three.js, без внешних моделей и текстур.

import * as THREE from 'three';
import { makeModelAnimal } from './models.js';

// Если в models/manifest.json есть модель животного, берём её вместо фигуры
const withModel = (kind, make) => () => makeModelAnimal(kind) || make();

export const NATURE_PALETTE = {
  fog: 0xf2d3c6, fogNear: 60, fogFar: 380,
  sky: ['#7d9bd1', '#c7b5dc', '#f6bcc0', '#ffe2b4'],
  sun: 0xffc690, sunIntensity: 2.6, sunPos: [-40, 18, -100],
  hemiSky: 0xe6ecff, hemiGround: 0x7d8a58, hemiIntensity: 1.6,
  fill: 0xd6e2ff, fillIntensity: 0.5,
  sunDisk: 0xfff0c8,
  road: '#d9c4a0', roadSpeck: [196, 172, 136], laneLine: 0x7a5c44,
};

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const rnd = (a, b) => a + Math.random() * (b - a);
const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...extra });

let M = null; // материалы создаются один раз
function mats() {
  if (M) return M;
  M = {
    grass: [std(0x93b86b), std(0x86ad60), std(0xa3c277)],
    meadow: std(0x9cc06f, { roughness: 0.95 }),
    leaf: [std(0x6f9a4f), std(0x7fa95a), std(0x98b865), std(0xc7a35a)],
    pine: [std(0x4f7a52), std(0x5d8a5c)],
    trunk: std(0x7a5640),
    wood: std(0x9b7652),
    rock: [std(0xb6aaa4), std(0x9e948f)],
    hay: std(0xe3c27a),
    water: new THREE.MeshStandardMaterial({ color: 0xa9cfe6, roughness: 0.08, metalness: 0.35, emissive: 0x6c8fb0, emissiveIntensity: 0.25 }),
    flowers: [0xffffff, 0xffd34d, 0xff8fb3, 0xc79bff, 0xff7a5c].map((c) => std(c, { roughness: 0.6 })),
    // горы далеко за туманом: свой «воздушный» сиреневый цвет вместо тумана
    mountain: [0xa6a6d2, 0xb3abd6, 0x9ba2cc].map((c) => new THREE.MeshLambertMaterial({ color: c, fog: false })),
    snow: new THREE.MeshLambertMaterial({ color: 0xfff3f0, fog: false }),
    hill: [std(0x8fb36b, { roughness: 1 }), std(0x9fbf78, { roughness: 1 })],
    // животные
    deer: std(0xb27a4e), deerLight: std(0xf1dcc2), dark: std(0x3b2a25), antler: std(0xe8d6b8),
    wool: std(0xf7f3ec, { roughness: 1 }), rabbit: std(0xc9b29a), rabbitLight: std(0xf3e8dc),
    cow: std(0xf4efe8), cowSpot: std(0x3a302c), pink: std(0xf2b3b0),
    bird: new THREE.MeshBasicMaterial({ color: 0x4a4458, side: THREE.DoubleSide }),
  };
  return M;
}

// Текстура просёлочной дороги: светлый песок с мелкими камешками,
// чтобы тёмные препятствия на ней хорошо читались
export function natureRoadTexture(canvasTex) {
  const P = NATURE_PALETTE;
  return canvasTex(256, 256, (ctx, w, h) => {
    ctx.fillStyle = P.road; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) {
      const v = Math.floor(Math.random() * 30) - 15;
      const [r, g, b] = P.roadSpeck;
      ctx.fillStyle = `rgba(${r + v},${g + v},${b + v},0.55)`;
      const s = 1 + Math.random() * 3;
      ctx.fillRect(Math.random() * w, Math.random() * h, s, s);
    }
  });
}

// ------------------------------ декор --------------------------------------

function tree() {
  const m = mats(), g = new THREE.Group();
  const h = rnd(2.4, 3.6);
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.18, h, 8), m.trunk);
  trunk.position.y = h / 2; g.add(trunk);
  const leaf = pick(m.leaf);
  for (let i = 0; i < 4; i++) {
    const r = rnd(0.9, 1.5);
    const s = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), leaf);
    s.position.set(rnd(-0.7, 0.7), h + rnd(-0.2, 0.9), rnd(-0.7, 0.7)); g.add(s);
  }
  return g;
}

function pine() {
  const m = mats(), g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 1.2, 8), m.trunk);
  trunk.position.y = 0.6; g.add(trunk);
  const mat = pick(m.pine);
  const s = rnd(0.9, 1.4);
  for (let i = 0; i < 3; i++) {
    const c = new THREE.Mesh(new THREE.ConeGeometry((1.6 - i * 0.4) * s, 2.0 * s, 9), mat);
    c.position.y = (1.6 + i * 1.1) * s; g.add(c);
  }
  return g;
}

function bush() {
  const m = mats(), g = new THREE.Group();
  const mat = pick(m.leaf);
  for (let i = 0; i < 3; i++) {
    const b = new THREE.Mesh(new THREE.IcosahedronGeometry(rnd(0.4, 0.7), 1), mat);
    b.position.set(rnd(-0.5, 0.5), 0.35, rnd(-0.5, 0.5)); g.add(b);
  }
  return g;
}

function flowers() {
  const m = mats(), g = new THREE.Group();
  const mat = pick(m.flowers);
  const geo = new THREE.SphereGeometry(0.09, 6, 5);
  for (let i = 0; i < 26; i++) {
    const f = new THREE.Mesh(geo, mat);
    f.position.set(rnd(-1.6, 1.6), rnd(0.12, 0.3), rnd(-1.6, 1.6)); g.add(f);
  }
  return g;
}

function rock() {
  const m = mats();
  const r = new THREE.Mesh(new THREE.DodecahedronGeometry(rnd(0.4, 1.0), 0), pick(m.rock));
  r.scale.y = 0.6; r.position.y = 0.2; r.rotation.y = Math.random() * 6;
  const g = new THREE.Group(); g.add(r); return g;
}

function hayBale() {
  const m = mats(), g = new THREE.Group();
  const b = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 1.1, 16).rotateZ(Math.PI / 2), m.hay);
  b.position.y = 0.7; g.add(b);
  return g;
}

// Деревянный забор вдоль дороги
function fenceSegment(len) {
  const m = mats(), g = new THREE.Group();
  for (let z = 0; z < len; z += 3) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.0, 0.12), m.wood);
    post.position.set(0, 0.5, -z); g.add(post);
  }
  for (const y of [0.45, 0.85]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, len), m.wood);
    rail.position.set(0, y, -len / 2); g.add(rail);
  }
  return g;
}

function lake() {
  const m = mats(), g = new THREE.Group();
  const w = new THREE.Mesh(new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2), m.water);
  w.scale.set(rnd(9, 16), 1, rnd(14, 24)); w.position.y = 0.04; g.add(w);
  const shore = new THREE.Mesh(new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2), std(0xcdb98e));
  shore.scale.set(w.scale.x + 1.2, 1, w.scale.z + 1.2); shore.position.y = 0.025; g.add(shore);
  // камыши по краю
  for (let i = 0; i < 10; i++) {
    const a = Math.random() * Math.PI * 2;
    const reed = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, rnd(0.6, 1.1), 4), m.pine[1]);
    reed.position.set(Math.cos(a) * w.scale.x * 0.98, 0.4, Math.sin(a) * w.scale.z * 0.98); g.add(reed);
  }
  return g;
}

// ------------------------------ животные ------------------------------------

function legs(g, mat, xs, zs, h, r = 0.06) {
  const list = [];
  for (const x of xs) for (const z of zs) {
    const l = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.8, h, 6), mat);
    l.position.set(x, h / 2, z); g.add(l); list.push(l);
  }
  return list;
}

function deer() {
  const m = mats(), g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.9, 4, 10).rotateX(Math.PI / 2), m.deer);
  body.position.y = 1.15; g.add(body);
  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), m.deerLight);
  belly.scale.set(1, 0.6, 1.8); belly.position.y = 0.98; g.add(belly);
  legs(g, m.deer, [-0.18, 0.18], [-0.45, 0.45], 1.0);
  const head = new THREE.Group(); head.position.set(0, 1.45, -0.65); g.add(head);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.6, 8), m.deer);
  neck.rotation.x = 0.5; neck.position.set(0, 0.1, 0.05); head.add(neck);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), m.deer);
  skull.scale.z = 1.5; skull.position.set(0, 0.42, -0.15); head.add(skull);
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 6), m.dark);
  nose.position.set(0, 0.38, -0.4); head.add(nose);
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.2, 6), m.deer);
    ear.position.set(s * 0.14, 0.6, -0.05); ear.rotation.z = -s * 0.8; head.add(ear);
    const antler = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.03, 0.45, 5), m.antler);
    antler.position.set(s * 0.1, 0.78, -0.05); antler.rotation.z = -s * 0.35; head.add(antler);
    const tine = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.02, 0.2, 5), m.antler);
    tine.position.set(s * 0.2, 0.85, -0.12); tine.rotation.set(0.5, 0, -s * 0.9); head.add(tine);
  }
  const tail = new THREE.Mesh(new THREE.SphereGeometry(0.08, 6, 6), m.deerLight);
  tail.position.set(0, 1.25, 0.72); g.add(tail);
  // олень то щиплет траву, то поднимает голову
  g.userData.animate = (t, seed) => { head.rotation.x = Math.max(0, Math.sin(t * 0.6 + seed)) * 1.0; };
  return g;
}

function sheep() {
  const m = mats(), g = new THREE.Group();
  for (let i = 0; i < 7; i++) {
    const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(rnd(0.28, 0.36), 1), m.wool);
    puff.position.set(rnd(-0.2, 0.2), 0.7 + rnd(-0.08, 0.12), rnd(-0.35, 0.35)); g.add(puff);
  }
  legs(g, m.dark, [-0.15, 0.15], [-0.25, 0.25], 0.5, 0.045);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), m.dark);
  head.scale.z = 1.3; head.position.set(0, 0.75, -0.5); g.add(head);
  g.userData.animate = (t, seed) => { head.position.y = 0.6 + Math.max(0, Math.sin(t * 0.8 + seed)) * 0.15; };
  return g;
}

function cow() {
  const m = mats(), g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.75, 1.6), m.cow);
  body.position.y = 1.05; g.add(body);
  for (let i = 0; i < 4; i++) {
    const spot = new THREE.Mesh(new THREE.BoxGeometry(0.82, rnd(0.2, 0.4), rnd(0.25, 0.45)), m.cowSpot);
    spot.position.set(0, 1.05 + rnd(-0.15, 0.2), rnd(-0.6, 0.6)); g.add(spot);
  }
  legs(g, m.cow, [-0.28, 0.28], [-0.6, 0.6], 0.7, 0.08);
  const head = new THREE.Group(); head.position.set(0, 1.25, -0.9); g.add(head);
  const skull = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.45, 0.5), m.cow); head.add(skull);
  const muzzle = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.22, 0.15), m.pink);
  muzzle.position.set(0, -0.1, -0.3); head.add(muzzle);
  for (const s of [-1, 1]) {
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.22, 6), m.antler);
    horn.position.set(s * 0.22, 0.28, 0); horn.rotation.z = -s * 0.6; head.add(horn);
  }
  g.userData.animate = (t, seed) => { head.rotation.x = Math.max(0, Math.sin(t * 0.5 + seed)) * 0.8; };
  return g;
}

function rabbit() {
  const m = mats(), g = new THREE.Group();
  const inner = new THREE.Group(); g.add(inner);
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), m.rabbit);
  body.scale.set(0.9, 0.9, 1.2); body.position.y = 0.25; inner.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), m.rabbit);
  head.position.set(0, 0.42, -0.22); inner.add(head);
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.CapsuleGeometry(0.035, 0.22, 3, 6), m.rabbit);
    ear.position.set(s * 0.05, 0.64, -0.2); ear.rotation.z = s * 0.15; inner.add(ear);
  }
  const tail = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 6), m.rabbitLight);
  tail.position.set(0, 0.3, 0.27); inner.add(tail);
  // кролик подпрыгивает на месте
  g.userData.animate = (t, seed) => { inner.position.y = Math.max(0, Math.sin(t * 5 + seed)) * 0.25; };
  return g;
}

// Стайка птиц высоко в небе, машут крыльями
function birds() {
  const m = mats(), g = new THREE.Group();
  const wings = [];
  for (let i = 0; i < 5; i++) {
    const b = new THREE.Group();
    for (const s of [-1, 1]) {
      const w = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.18), m.bird);
      w.position.x = s * 0.35; b.add(w); wings.push({ w, s });
    }
    b.position.set(i * 1.3 - 2.6, Math.abs(i - 2) * -0.5, Math.abs(i - 2) * 1.2);
    g.add(b);
  }
  g.userData.animate = (t, seed) => {
    for (const { w, s } of wings) w.rotation.z = s * Math.sin(t * 7 + seed) * 0.6;
    g.position.y = 14 + Math.sin(t * 0.7 + seed) * 1.5;
  };
  return g;
}

// ------------------------------ сборка --------------------------------------

// Пул объектов, которые перекладываются вперёд, когда игрок их пробежал
function pool(group, count, gap, make, place) {
  const items = [];
  for (let i = 0; i < count; i++) {
    const o = make(i);
    o.position.z = -i * gap - Math.random() * gap * 0.6;
    place(o, i);
    group.add(o); items.push(o);
  }
  return { items, span: count * gap, place };
}

// Строит природный декор вокруг дороги. Возвращает { moving, pools, far },
// где moving — длинные полосы, едущие вместе с игроком, pools — переиспользуемые
// объекты, far — горы, которые всегда держатся у горизонта.
export function buildNature(group, roadLen) {
  const m = mats();
  const moving = [];
  // трава по обе стороны: широкие поля
  for (const s of [-1, 1]) {
    const field = new THREE.Mesh(new THREE.PlaneGeometry(240, roadLen).rotateX(-Math.PI / 2), m.meadow);
    field.position.set(s * (4.5 + 120), 0, 0); group.add(field); moving.push(field); // не заходит на трассу второго игрока
    const edge = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.12, roadLen), m.grass[0]);
    edge.position.set(s * 5.2, 0.05, 0); group.add(edge); moving.push(edge);
  }

  const side = () => (Math.random() < 0.5 ? -1 : 1);
  const pools = [
    // забор вдоль дороги
    pool(group, 12, 36, () => fenceSegment(33), (o) => { o.position.x = -6.2; }),
    pool(group, 12, 36, () => fenceSegment(33), (o) => { o.position.x = 6.2; }),
    // деревья и ели ближе к дороге
    pool(group, 40, 11, () => (Math.random() < 0.4 ? pine() : tree()), (o) => {
      o.position.x = side() * rnd(8.5, 18); o.rotation.y = Math.random() * 6; o.scale.setScalar(rnd(0.85, 1.25));
    }),
    // дальние деревья — рощи на полях
    pool(group, 36, 13, () => (Math.random() < 0.5 ? pine() : tree()), (o) => {
      o.position.x = side() * rnd(25, 70); o.scale.setScalar(rnd(1.1, 1.8));
    }),
    // кусты, цветы, камни, стога
    pool(group, 46, 9, (i) => [bush, flowers, flowers, rock, bush, hayBale][i % 6](), (o) => {
      o.position.x = side() * rnd(7, 24); o.rotation.y = Math.random() * 6;
    }),
    // озёра
    pool(group, 4, 110, lake, (o) => { o.position.x = side() * rnd(30, 48); }),
    // холмы
    pool(group, 10, 45, () => {
      const h = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), pick(m.hill));
      h.scale.set(rnd(25, 45), rnd(6, 14), rnd(25, 40));
      const g = new THREE.Group(); g.add(h); return g;
    }, (o) => { o.position.x = side() * rnd(75, 130); }),
    // животные по сторонам: олени, овцы, коровы, кролики
    pool(group, 12, 34, (i) => [withModel('deer', deer), withModel('sheep', sheep), withModel('rabbit', rabbit),
      withModel('cow', cow), withModel('horse', sheep), withModel('rabbit', rabbit)][i % 6](), (o) => {
      o.position.x = side() * rnd(8.5, 22); o.rotation.y = rnd(-1.2, 1.2) + (o.position.x > 0 ? 0.6 : -0.6);
    }),
    // птицы
    pool(group, 3, 140, withModel('birds', birds), (o) => { o.position.x = rnd(-40, 40); }),
  ];

  // горы на горизонте: держатся на одном расстоянии от игрока
  const far = new THREE.Group();
  for (let i = 0; i < 16; i++) {
    const h = rnd(60, 130), r = rnd(60, 110);
    const mnt = new THREE.Mesh(new THREE.ConeGeometry(r, h, 7), pick(m.mountain));
    const x = (i - 7.5) * 70 + rnd(-20, 20);
    mnt.position.set(x, h / 2 - 8, rnd(-40, 40));
    mnt.rotation.y = Math.random() * 6;
    far.add(mnt);
    if (h > 90) {
      const cap = new THREE.Mesh(new THREE.ConeGeometry(r * 0.32, h * 0.32, 7), m.snow);
      cap.position.set(x, h - 8 - h * 0.16 + 0.5, mnt.position.z); cap.rotation.y = mnt.rotation.y;
      far.add(cap);
    }
  }
  group.add(far);
  return { moving, pools, far };
}

// Обновление на кадр: перекладываем пройденные объекты вперёд, оживляем животных
export function syncNature(n, pz, time) {
  for (const p of n.pools) {
    for (let k = 0; k < p.items.length; k++) {
      const o = p.items[k];
      if (o.position.z > pz + 25) { o.position.z -= p.span; p.place(o, k); }
      const a = o.userData.animate;
      if (a && Math.abs(o.position.z - pz) < 160) a(time, k * 1.7);
    }
  }
  n.far.position.z = pz - 470;
}
