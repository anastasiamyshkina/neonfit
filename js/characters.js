// Персонажи: стилизованные бегуны в уличной спортивной одежде.
// Собраны из простых фигур, чтобы не зависеть от внешних 3D-моделей.
// Лицо смотрит в сторону бега (−z), камера в игре видит персонажа со спины.

import * as THREE from 'three';
import { makeModelCharacter, playAction } from './models.js';

export const CHARACTERS = {
  guy: { name: 'Парень' },
  girl: { name: 'Девушка' },
};

const COLORS = {
  skin: 0xe2b08c,
  hairGuy: 0x2f221c,
  hairGirl: 0x3a2620,
  charcoal: 0x3a383e,
  charcoalDark: 0x2c2a30,
  cream: 0xefe4d8,
  beige: 0xd6c6b2,
  black: 0x232126,
  white: 0xf4f2f0,
  sole: 0xb8bcc8,
  silver: 0xd8d8de,
  eye: 0x2a1d18,
};

const mat = (color, roughness = 0.75) => new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.02 });

function capsule(r, len, m, seg = 10) {
  return new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 6, seg), m);
}

// Конечность на шарнире: pivot в точке крепления, сама фигура свисает вниз
function limb(parts) {
  const pivot = new THREE.Group();
  for (const p of parts) pivot.add(p);
  return pivot;
}

function sneaker(m) {
  const g = new THREE.Group();
  const upper = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.11, 0.3), m.white);
  upper.position.set(0, 0.02, -0.05);
  const toe = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 8), m.white);
  toe.scale.set(1, 0.65, 1); toe.position.set(0, 0.0, -0.19);
  const sole = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.04, 0.34), m.sole);
  sole.position.set(0, -0.05, -0.06);
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.175, 0.025, 0.12), m.sole);
  stripe.position.set(0, 0.03, -0.02);
  g.add(upper, toe, sole, stripe);
  return g;
}

function headWithFace(m, hair, style) {
  const head = new THREE.Group();
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.2, 24, 18), m.skin);
  skull.scale.set(0.95, 1.05, 1);
  head.add(skull);
  // глаза и брови (спереди, −z)
  for (const x of [-0.07, 0.07]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 8), m.eye);
    eye.position.set(x, 0.02, -0.185); head.add(eye);
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.012, 0.01), m.hair);
    brow.position.set(x, 0.07, -0.19); head.add(brow);
  }
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 6), m.skin);
  nose.position.set(0, -0.02, -0.2); head.add(nose);
  const smile = new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.007, 6, 12, Math.PI), m.eye);
  smile.rotation.z = Math.PI; smile.position.set(0, -0.08, -0.185); head.add(smile);
  for (const x of [-0.2, 0.2]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), m.skin);
    ear.position.set(x * 0.95, 0, 0); head.add(ear);
  }
  // волосы: шапка сверху и сзади
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.215, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.55), hair);
  cap.rotation.x = 0.35; cap.position.y = 0.02;
  head.add(cap);
  if (style === 'guy') {
    // объёмные волнистые волосы
    const tufts = [[-0.1, 0.17, -0.08], [0.05, 0.2, -0.1], [0.14, 0.14, -0.04], [-0.14, 0.12, 0.04], [0, 0.2, 0.05], [0.1, 0.16, 0.1]];
    for (const [x, y, z] of tufts) {
      const t = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), hair);
      t.position.set(x, y, z); head.add(t);
    }
  } else {
    // пучок на макушке и пряди у лица
    const bun = new THREE.Mesh(new THREE.SphereGeometry(0.1, 14, 10), hair);
    bun.position.set(0, 0.25, 0.04); head.add(bun);
    for (const x of [-0.17, 0.17]) {
      const strand = new THREE.Mesh(new THREE.CapsuleGeometry(0.02, 0.09, 4, 6), hair);
      strand.position.set(x * 0.95, 0.0, -0.13); strand.rotation.z = -x * 0.8; head.add(strand);
    }
  }
  return head;
}

// Возвращает { root, pose, body, legL, legR, armL, armR }
// Если для персонажа загружена 3D-модель (models/manifest.json), берём её.
export function makeCharacter(kind = 'guy') {
  return makeModelCharacter(kind) || makeShapeCharacter(kind);
}

function makeShapeCharacter(kind) {
  const m = {
    skin: mat(COLORS.skin, 0.6), eye: mat(COLORS.eye, 0.4),
    hair: mat(kind === 'guy' ? COLORS.hairGuy : COLORS.hairGirl, 0.8),
    white: mat(COLORS.white, 0.5), sole: mat(COLORS.sole, 0.6), silver: mat(COLORS.silver, 0.35),
    top: mat(kind === 'guy' ? COLORS.charcoal : COLORS.cream, 0.85),
    pants: mat(kind === 'guy' ? COLORS.charcoal : COLORS.beige, 0.85),
    cuff: mat(kind === 'guy' ? COLORS.charcoalDark : COLORS.beige, 0.9),
    crop: mat(COLORS.black, 0.7),
  };

  const root = new THREE.Group();
  const pose = new THREE.Group(); root.add(pose);   // для приседа
  const body = new THREE.Group(); pose.add(body);   // покачивание при беге

  // корпус
  if (kind === 'guy') {
    // свободное худи: корпус, плечи, карман-кенгуру, капюшон на спине
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.27, 0.62, 20), m.top);
    torso.scale.z = 0.72; torso.position.y = 1.22; body.add(torso);
    for (const x of [-0.25, 0.25]) {
      const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 10), m.top);
      shoulder.position.set(x, 1.46, 0); body.add(shoulder);
    }
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.275, 0.27, 0.07, 20), mat(COLORS.charcoalDark));
    band.scale.z = 0.72; band.position.y = 0.92; body.add(band);
    const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.13, 0.02), mat(COLORS.charcoalDark));
    pocket.position.set(0, 1.06, -0.2); body.add(pocket);
    const hood = new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2), m.top);
    hood.rotation.x = -Math.PI / 2 - 0.3; hood.scale.set(1.1, 0.7, 1); hood.position.set(0, 1.5, 0.15); body.add(hood);
    for (const x of [-0.05, 0.05]) { // шнурки капюшона
      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.1), m.white);
      cord.position.set(x, 1.44, -0.205); body.add(cord);
    }
  } else {
    const crop = capsule(0.24, 0.16, m.crop); crop.scale.set(1, 1, 0.75); crop.position.y = 1.32; body.add(crop);
    const waist = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.21, 0.2, 16), m.skin);
    waist.scale.z = 0.75; waist.position.y = 1.07; body.add(waist);
    // открытая объёмная куртка: цилиндр с вырезом спереди (−z)
    const gap = 1.1;
    const jacketGeo = new THREE.CylinderGeometry(0.29, 0.31, 0.5, 24, 1, true, Math.PI + gap / 2, Math.PI * 2 - gap);
    const jacketMat = m.top.clone(); jacketMat.side = THREE.DoubleSide;
    const jacket = new THREE.Mesh(jacketGeo, jacketMat);
    jacket.scale.z = 0.78; jacket.position.y = 1.3; body.add(jacket);
    for (const x of [-0.24, 0.24]) {
      const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 10), m.top);
      shoulder.position.set(x, 1.5, 0); body.add(shoulder);
    }
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.055, 8, 18), m.top);
    collar.rotation.x = Math.PI / 2; collar.position.set(0, 1.56, 0.03); body.add(collar);
  }
  const hips = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 0.22, 16), m.pants);
  hips.scale.z = 0.75; hips.position.y = 0.92; body.add(hips);

  // наушники на шее
  const phones = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.025, 8, 20, Math.PI * 1.2), m.silver);
  phones.rotation.set(Math.PI / 2.2, 0, Math.PI * 0.9); phones.position.set(0, 1.56, -0.02); body.add(phones);
  for (const x of [-0.15, 0.15]) {
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.05, 14), m.silver);
    cup.rotation.z = Math.PI / 2; cup.position.set(x, 1.54, -0.08); body.add(cup);
  }

  // голова
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.1, 10), m.skin);
  neck.position.y = 1.62; body.add(neck);
  const head = headWithFace(m, m.hair, kind);
  head.position.y = 1.84; body.add(head);

  // руки: плечо и предплечье на шарнире локтя, кисть
  const arm = (side) => {
    const sleeveR = kind === 'guy' ? 0.085 : 0.1;
    const upper = capsule(sleeveR, 0.2, m.top); upper.position.y = -0.15;
    const elbow = new THREE.Group(); elbow.position.y = -0.3;
    const fore = capsule(sleeveR * 0.9, 0.16, m.top); fore.position.y = -0.12;
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), m.skin); hand.position.y = -0.28;
    elbow.add(fore, hand);
    const a = limb([upper, elbow]);
    a.userData.elbow = elbow;
    a.position.set(side * (kind === 'guy' ? 0.36 : 0.33), 1.48, 0);
    a.rotation.z = side * 0.12;
    return a;
  };
  const armL = arm(-1), armR = arm(1);

  // ноги: бедро и голень на шарнире колена, широкие джоггеры/карго + кроссовки
  const leg = (side) => {
    const wide = kind !== 'guy';
    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(wide ? 0.13 : 0.115, wide ? 0.13 : 0.1, 0.46, 12), m.pants);
    thigh.position.y = -0.2;
    const knee = new THREE.Group(); knee.position.y = -0.42;
    const kneeCap = new THREE.Mesh(new THREE.SphereGeometry(wide ? 0.13 : 0.1, 12, 8), m.pants);
    const shin = new THREE.Mesh(new THREE.CylinderGeometry(wide ? 0.13 : 0.1, wide ? 0.14 : 0.085, 0.36, 12), m.pants);
    shin.position.y = -0.18;
    knee.add(kneeCap, shin);
    const parts = [thigh, knee];
    if (!wide) {
      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.07, 12), m.cuff);
      cuff.position.y = -0.34; knee.add(cuff);
    } else {
      const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.14, 0.1), m.pants);
      pocket.position.set(side * 0.13, -0.22, 0); parts.push(pocket);
    }
    const shoe = sneaker(m); shoe.position.y = -0.42; knee.add(shoe);
    const l = limb(parts);
    l.userData.knee = knee;
    l.position.set(side * 0.13, 0.9, 0);
    return l;
  };
  const legL = leg(-1), legR = leg(1);
  body.add(armL, armR, legL, legR);

  root.traverse((o) => { if (o.isMesh) o.castShadow = false; });
  return { root, pose, body, legL, legR, armL, armR, head };
}

// Анимация бега. phase растёт со временем (один полный цикл = два шага),
// speed01 — 0…1 насколько быстро. Положительный поворот по x выносит конечность вперёд.
export function animateRun(ch, { phase, speed01 = 1, onGround = true, ducking = false, dt = 0.016 }) {
  if (ch.skinned) return animateModel(ch, { speed01, onGround, ducking, dt });
  const amp = 0.75 + 0.3 * speed01;
  const legs = [[ch.legL, phase], [ch.legR, phase + Math.PI]];
  const arms = [[ch.armL, phase + Math.PI], [ch.armR, phase]];
  if (onGround) {
    for (const [leg, p] of legs) {
      const s = Math.sin(p), c = Math.cos(p);
      // вперёд бедро выносится выше, назад — меньше, как у настоящего бегуна
      leg.rotation.x = 0.2 + amp * s * (s > 0 ? 1.15 : 0.7);
      // колено сильнее всего сгибается, когда нога идёт вперёд (пятка к ягодице),
      // почти выпрямляется в момент постановки стопы
      leg.userData.knee.rotation.x = -(0.25 + (1.2 + 0.5 * speed01) * Math.max(0, c) ** 1.3);
    }
    for (const [arm, p] of arms) {
      arm.rotation.x = 0.1 + 0.75 * Math.sin(p);
      arm.userData.elbow.rotation.x = 1.35 + 0.25 * Math.sin(p);
    }
    // фаза полёта: корпус выше всего между постановками стоп
    ch.body.position.y = 0.03 + 0.08 * (1 - Math.abs(Math.sin(phase)));
    ch.body.rotation.y = 0.08 * Math.sin(phase);
  } else {
    // в прыжке: колени подтянуты, руки вверх-вперёд
    ch.legL.rotation.x = 0.9; ch.legL.userData.knee.rotation.x = -1.4;
    ch.legR.rotation.x = 0.1; ch.legR.userData.knee.rotation.x = -0.9;
    ch.armL.rotation.x = 0.6; ch.armR.rotation.x = -0.3;
    ch.armL.userData.elbow.rotation.x = 1.2; ch.armR.userData.elbow.rotation.x = 1.0;
    ch.body.position.y = 0; ch.body.rotation.y = 0;
  }
  ch.body.rotation.x = -(0.12 + 0.1 * speed01); // наклон вперёд
  const targetY = ducking ? 0.55 : 1;
  ch.pose.scale.y += (targetY - ch.pose.scale.y) * Math.min(1, dt * 18);
  ch.pose.rotation.x = ducking ? -0.35 : 0;
}

// Поза для витрины в меню: спокойная стойка
export function idlePose(ch, t = 0) {
  if (ch.skinned) {
    playAction(ch, 'idle', 0);
    ch.mixer.update(t ? 0.016 : 0.4);
    return;
  }
  ch.legL.rotation.x = 0; ch.legR.rotation.x = 0;
  ch.legL.userData.knee.rotation.x = 0; ch.legR.userData.knee.rotation.x = 0;
  ch.armL.rotation.x = 0.05; ch.armR.rotation.x = -0.05;
  ch.armL.userData.elbow.rotation.x = 0.15; ch.armR.userData.elbow.rotation.x = 0.15;
  ch.body.position.y = Math.sin(t * 2) * 0.01;
  ch.body.rotation.x = 0; ch.body.rotation.y = 0;
}

// Анимация модели: бег, прыжок, присед из клипов файла
function animateModel(ch, { speed01, onGround, ducking, dt }) {
  const key = !onGround && ch.actions.jump ? 'jump' : ducking && ch.actions.duck ? 'duck' : 'run';
  const a = playAction(ch, key, key === 'jump' ? 0.08 : 0.15);
  if (a) a.timeScale = key === 'run' ? ch.runRate * (0.9 + 0.45 * speed01) : 1;
  ch.mixer.update(dt);
  // если клипа приседа нет, приседаем масштабом, как процедурная фигура
  const targetY = ducking && !ch.actions.duck ? 0.6 : 1;
  ch.root.scale.y += (targetY - ch.root.scale.y) * Math.min(1, dt * 18);
}
