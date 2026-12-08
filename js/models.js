// Готовые 3D-модели (glTF/GLB) для персонажей, животных и птиц.
//
// Список моделей лежит в models/manifest.json. Если файла нет или модель
// не загрузилась, игра использует процедурные фигуры из characters.js и
// nature.js, так что модели необязательны. Все файлы берутся с того же
// сервера, что и игра: никаких сторонних запросов.
//
// Формат manifest.json:
// {
//   "characters": {
//     "guy": { "file": "characters/guy.glb", "height": 1.75,
//              "anims": "characters/anims.glb",
//              "clips": { "idle": "Idle", "run": "Run", "jump": "Jump", "duck": "Crouch" } }
//   },
//   "animals": {
//     "deer": { "file": "animals/deer.glb", "height": 1.5, "clips": { "idle": "Eating" } }
//   }
// }
// clips — имена анимаций в файле; если имени нет, ищем по ключевым словам.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

const BASE = './models/';
const cache = { characters: {}, animals: {} };

// Ключевые слова для поиска клипов, если имя не указано в manifest.json
const CLIP_HINTS = {
  idle: [/^idle$/i, /idle/i, /stand/i],
  run: [/^run$/i, /sprint/i, /run/i, /jog/i],
  jump: [/jump.*(start|up)/i, /^jump$/i, /jump/i],
  duck: [/crouch.*idle/i, /crouch/i, /slide/i, /duck/i, /roll/i],
  walk: [/^walk$/i, /walk/i],
  eat: [/eat/i, /graz/i],
  fly: [/fly/i, /flap/i],
};

export function findClip(clips, key, name) {
  if (name) {
    const exact = clips.find((c) => c.name === name);
    if (exact) return exact;
  }
  for (const re of CLIP_HINTS[key] || []) {
    const c = clips.find((x) => re.test(x.name));
    if (c) return c;
  }
  return null;
}

function load(loader, url) {
  return new Promise((resolve, reject) => loader.load(url, resolve, undefined, reject));
}

// Загружает всё из manifest.json. Ошибки не роняют игру: модель просто пропускается.
export async function loadModels() {
  let manifest;
  try {
    const res = await fetch(BASE + 'manifest.json', { cache: 'no-cache' });
    if (!res.ok) return cache;
    manifest = await res.json();
  } catch { return cache; }

  const loader = new GLTFLoader();
  const animCache = new Map();
  const getAnims = (file) => {
    if (!animCache.has(file)) animCache.set(file, load(loader, BASE + file).then((g) => g.animations).catch(() => []));
    return animCache.get(file);
  };

  const jobs = [];
  for (const group of ['characters', 'animals']) {
    for (const [key, spec] of Object.entries(manifest[group] || {})) {
      jobs.push((async () => {
        try {
          const gltf = await load(loader, BASE + spec.file);
          const extra = spec.anims ? await getAnims(spec.anims) : [];
          cache[group][key] = { spec, scene: gltf.scene, clips: [...gltf.animations, ...extra] };
        } catch (e) {
          console.warn(`NeonFit: модель ${key} не загрузилась`, e);
        }
      })());
    }
  }
  await Promise.all(jobs);
  return cache;
}

export const hasCharacterModel = (kind) => !!cache.characters[kind];
export const hasAnimalModel = (kind) => !!cache.animals[kind];

// Клон модели, приведённый к нужной высоте, стоящий ногами на y = 0 и
// смотрящий в сторону −z (как процедурные фигуры).
function instance(entry, height, faceYaw = 0) {
  const model = cloneSkinned(entry.scene);
  model.traverse((o) => {
    if (o.isMesh) { o.castShadow = false; o.frustumCulled = false; }
  });
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  const s = size.y > 0 ? height / size.y : 1;
  model.scale.multiplyScalar(s);
  model.position.y = -box.min.y * s;
  const holder = new THREE.Group();
  holder.rotation.y = faceYaw;
  holder.add(model);
  const root = new THREE.Group();
  root.add(holder);
  return { root, model };
}

// Персонаж из модели. Интерфейс совпадает с процедурным: { root, ... },
// плюс skinned: true, mixer и actions.
export function makeModelCharacter(kind) {
  const entry = cache.characters[kind];
  if (!entry) return null;
  const { spec } = entry;
  const { root, model } = instance(entry, spec.height || 1.75, spec.yaw ?? Math.PI);
  const mixer = new THREE.AnimationMixer(model);
  const actions = {};
  for (const key of ['idle', 'run', 'jump', 'duck']) {
    const clip = findClip(entry.clips, key, spec.clips?.[key]);
    if (clip) actions[key] = mixer.clipAction(clip);
  }
  // нет ни одного знакомого клипа: первый клип файла считаем бегом
  if (!actions.run && entry.clips[0]) actions.run = mixer.clipAction(entry.clips[0]);
  if (actions.jump) { actions.jump.setLoop(THREE.LoopOnce, 1); actions.jump.clampWhenFinished = true; }
  return { root, skinned: true, mixer, actions, current: null, runRate: spec.runRate || 1 };
}

// Плавный переход между анимациями
export function playAction(ch, key, fade = 0.15) {
  const next = ch.actions[key] || ch.actions.run || ch.actions.idle;
  if (!next || ch.current === next) return next;
  next.reset().play();
  if (ch.current) next.crossFadeFrom(ch.current, fade, false);
  ch.current = next;
  return next;
}

// Животное или стайка птиц из модели. Анимация обновляется через
// userData.animate(t, seed), как у процедурных фигур в nature.js.
export function makeModelAnimal(kind) {
  const entry = cache.animals[kind];
  if (!entry) return null;
  const { spec } = entry;
  const count = spec.flock || 1;
  const g = new THREE.Group();
  const mixers = [];
  for (let i = 0; i < count; i++) {
    const { root, model } = instance(entry, spec.height || 1, spec.yaw ?? Math.PI);
    if (count > 1) root.position.set(i * 1.6 - (count - 1) * 0.8, Math.abs(i - (count - 1) / 2) * -0.5, Math.abs(i - (count - 1) / 2) * 1.4);
    g.add(root);
    const clipKey = spec.clips?.idle ? 'idle' : (count > 1 ? 'fly' : 'eat');
    const clip = findClip(entry.clips, clipKey, spec.clips?.idle) || findClip(entry.clips, 'idle') || entry.clips[0];
    if (clip) {
      const mixer = new THREE.AnimationMixer(model);
      const a = mixer.clipAction(clip);
      a.play();
      a.time = Math.random() * clip.duration;
      mixers.push(mixer);
    }
  }
  let last = null;
  g.userData.animate = (t, seed) => {
    const dt = last === null ? 0 : Math.min(0.1, Math.max(0, t - last));
    last = t;
    for (const m of mixers) m.update(dt);
    const alt = spec.altitude ?? (count > 1 ? 14 : 0);
    if (alt) g.position.y = alt + Math.sin(t * 0.7 + seed) * 1.5;
  };
  return g;
}
