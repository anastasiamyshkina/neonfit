// 3D-мир. Две локации: город на закате (тёплый свет, сиреневое небо, каменная
// улица, дома, деревья и фонари) и природа на рассвете (nature.js). Каждый игрок получает свою трассу (Track) в общей сцене
// и свою камеру; для двоих экран делится пополам.

import * as THREE from 'three';
import { LANES } from './game.js';
import { MAX_SPEED } from './program.js';
import { makeCharacter, animateRun, idlePose } from './characters.js';
import { NATURE_PALETTE, natureRoadTexture, buildNature, syncNature } from './nature.js';

// Локации: город на закате и природа на рассвете
export const SCENES = {
  city: { name: 'Город на закате' },
  nature: { name: 'Природа на рассвете' },
};

const TRACK_SPACING = 500;   // трассы двух игроков далеко друг от друга
const ROAD_LEN = 420;
const C = {
  fog: 0xe2aea6,
  skyTop: '#3a3468', skyMid: '#8f70b0', skyLow: '#e79aa2', skyHorizon: '#ffcf96',
  sun: 0xffb070, hemiSky: 0xf0d2ff, hemiGround: 0x9a6a5c,
  stone: '#c9b5a6', stoneLine: '#ab9688', walk: 0xb39184,
  // Препятствия: тёмные силуэты + неоновый цвет по действию, чтобы издалека читалось, что делать
  obDark: 0x2a2232, obDarkMetal: 0x3a3142,
  jump: 0x35d2ff,   // голубой: перепрыгнуть
  duck: 0xff4fb8,   // розовый: пригнуться
  block: 0xa46bff,  // фиолетовый: сменить дорожку
  amber: 0xffc27a, warmWhite: 0xfff0dc, metal: 0x3b3436,
  facades: [0xf0d2bc, 0xe8b9a3, 0xd9bccb, 0xf6e2cf, 0xd8aaa8, 0xebcaa9],
  leaf: [0x95b06a, 0x80a05c, 0xaab872], trunk: 0x6a4a3c,
  coin: 0xffcc5c,
};

export class World {
  constructor(container) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(C.fog, 70, 340);
    this.hemi = new THREE.HemisphereLight(C.hemiSky, C.hemiGround, 1.7);
    this.scene.add(this.hemi);
    // низкое солнце впереди по ходу бега: тёплый контровой свет
    this.sun = new THREE.DirectionalLight(C.sun, 3.0);
    this.scene.add(this.sun);
    this.fill = new THREE.DirectionalLight(0xd8c4ff, 0.6);
    this.fill.position.set(20, 30, 60);
    this.scene.add(this.fill);

    this.assets = makeAssets();
    this.skies = {};
    this.setScene('city');
    this.characters = ['guy', 'girl'];
    this.tracks = [];
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  // Смена локации: небо, туман и свет; трассы пересобираются при следующем setPlayers
  setScene(name) {
    if (!SCENES[name]) name = 'city';
    this.sceneName = name;
    const P = name === 'nature' ? NATURE_PALETTE : {
      fog: C.fog, fogNear: 70, fogFar: 340, sky: [C.skyTop, C.skyMid, C.skyLow, C.skyHorizon],
      sun: C.sun, sunIntensity: 3.0, sunPos: [-30, 25, -100],
      hemiSky: C.hemiSky, hemiGround: C.hemiGround, hemiIntensity: 1.7, fill: 0xd8c4ff, fillIntensity: 0.6,
    };
    this.scene.background = this.skies[name] ||= skyTexture(P.sky);
    this.scene.fog.color.set(P.fog); this.scene.fog.near = P.fogNear; this.scene.fog.far = P.fogFar;
    this.hemi.color.set(P.hemiSky); this.hemi.groundColor.set(P.hemiGround); this.hemi.intensity = P.hemiIntensity;
    this.sun.color.set(P.sun); this.sun.intensity = P.sunIntensity; this.sun.position.set(...P.sunPos);
    this.fill.color.set(P.fill); this.fill.intensity = P.fillIntensity;
  }

  // characters: например ['guy'] или ['guy', 'girl']. View — класс сцены игрока:
  // трасса забега (Track) или площадка игр на месте (arena.js).
  setPlayers(n, characters = this.characters, View = Track) {
    this.characters = characters;
    for (const t of this.tracks) t.dispose();
    this.tracks = [];
    for (let i = 0; i < n; i++) this.tracks.push(new View(this, i * TRACK_SPACING, characters[i] || 'guy'));
    this.resize();
  }

  resize() {
    const r = this.viewRect;
    this.renderer.setSize(r ? r.w : window.innerWidth, r ? r.h : window.innerHeight);
  }

  // games: массив RunnerGame, по одному на трассу
  render(games, dt, time) {
    const w = this.viewRect?.w ?? window.innerWidth, h = this.viewRect?.h ?? window.innerHeight;
    const n = Math.min(this.tracks.length, games.length);
    this.assets.coinMat.emissiveIntensity = 0.9 + Math.sin(time * 6) * 0.25;
    this.renderer.setScissorTest(n > 1);
    this.tracks.slice(0, n).forEach((t, i) => {
      t.sync(games[i], dt, time);
      const vw = w / n;
      if (Math.abs(t.camera.aspect - vw / h) > 1e-3) { t.camera.aspect = vw / h; t.camera.updateProjectionMatrix(); }
      this.renderer.setViewport(i * vw, 0, vw, h);
      this.renderer.setScissor(i * vw, 0, vw, h);
      this.renderer.render(this.scene, t.camera);
    });
  }

  // Превью игры на её странице: холст занимает только прямоугольник rect
  // ({ x, y, w, h } в CSS-пикселях окна). null — весь экран (сама игра).
  setViewRect(rect) {
    const same = (a, b) => a && b && ['x', 'y', 'w', 'h'].every((k) => Math.abs(a[k] - b[k]) < 0.5);
    if (same(rect, this.viewRect) || (!rect && !this.viewRect)) return;
    this.viewRect = rect;
    const st = this.renderer.domElement.style;
    if (rect) Object.assign(st, { position: 'fixed', left: rect.x + 'px', top: rect.y + 'px', borderRadius: '22px' });
    else Object.assign(st, { position: '', left: '', top: '', borderRadius: '' });
    this.resize();
  }

  // Картинка сцены для карточки игры (data URL): строим сцену, даём демо-игре
  // поиграть несколько секунд и рендерим кадр в маленький холст.
  snapshotView(View, game, step, { width = 480, height = 300, seconds = 3 } = {}) {
    const saved = this.tracks; this.tracks = [];
    const view = new View(this, 1500, this.characters[0] || 'guy');
    for (let i = 0; i < seconds * 30; i++) { step?.(game); game.update(1 / 30); view.sync(game, 1 / 30, i / 30); }
    const size = new THREE.Vector2(); this.renderer.getSize(size);
    view.camera.aspect = width / height; view.camera.updateProjectionMatrix();
    this.renderer.setScissorTest(false);
    this.renderer.setSize(width, height, false);
    this.renderer.setViewport(0, 0, width, height);
    this.renderer.render(this.scene, view.camera);
    const url = this.renderer.domElement.toDataURL('image/jpeg', 0.85);
    this.renderer.setSize(size.x, size.y);
    view.dispose();
    this.tracks = saved;
    return url;
  }

  // Картинка персонажа для меню (data URL). Отдельный маленький рендерер
  // с прозрачным фоном, чтобы не трогать основную сцену.
  snapshotCharacter(kind, width = 360, height = 480) {
    if (!this._snap) {
      const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
      r.setPixelRatio(2); r.outputColorSpace = THREE.SRGBColorSpace;
      r.toneMapping = THREE.ACESFilmicToneMapping;
      const scene = new THREE.Scene();
      scene.add(new THREE.HemisphereLight(0xf3e6ff, 0x7a5a5a, 1.6));
      const key = new THREE.DirectionalLight(0xffd1a8, 2.2); key.position.set(-2, 3, -4); scene.add(key);
      const rim = new THREE.DirectionalLight(0xc9b2ff, 1.2); rim.position.set(3, 2, 3); scene.add(rim);
      const cam = new THREE.PerspectiveCamera(28, width / height, 0.1, 50);
      cam.position.set(-1.1, 1.25, -5.0); cam.lookAt(0, 1.05, 0);
      this._snap = { r, scene, cam };
    }
    const { r, scene, cam } = this._snap;
    r.setSize(width, height, false);
    const ch = makeCharacter(kind);
    idlePose(ch);
    ch.root.rotation.y = -0.25;
    scene.add(ch.root);
    r.render(scene, cam);
    const url = r.domElement.toDataURL('image/png');
    scene.remove(ch.root);
    return url;
  }
}

// ---------------------------------------------------------------------------

export class Track {
  constructor(world, offsetX, character) {
    this.world = world; this.ox = offsetX;
    this.group = new THREE.Group();
    this.group.position.x = offsetX;
    world.scene.add(this.group);
    const A = world.assets;
    const nature = world.sceneName === 'nature';

    // дорога: длинная полоса, едет за игроком, текстура прокручивается
    this.roadTex = (nature ? A.natureRoadTex : A.roadTex).clone(); this.roadTex.needsUpdate = true;
    this.road = new THREE.Mesh(new THREE.PlaneGeometry(9, ROAD_LEN),
      new THREE.MeshStandardMaterial({ map: this.roadTex, roughness: 0.85 }));
    this.road.rotation.x = -Math.PI / 2;
    this.group.add(this.road);
    // разделители дорожек: тёмная штриховка, контрастная на светлой плитке
    this.laneTex = A.laneTex.clone(); this.laneTex.needsUpdate = true;
    this.laneLines = [-1.1, 1.1].map((x) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.16, ROAD_LEN),
        new THREE.MeshBasicMaterial({ map: this.laneTex, transparent: true, color: nature ? NATURE_PALETTE.laneLine : 0x8c6a62 }));
      m.rotation.x = -Math.PI / 2; m.position.set(x, 0.01, 0); this.group.add(m); return m;
    });
    this.moving = [this.road, ...this.laneLines];
    this.buildings = []; this.props = []; this.propSpan = 1; this.nature = null;
    if (nature) {
      // луга, деревья, озёра, животные и горы на горизонте
      this.nature = buildNature(this.group, ROAD_LEN);
      this.moving.push(...this.nature.moving);
    } else {
      this._buildCity(A);
    }

    // солнце у горизонта
    this.sunDisk = new THREE.Mesh(new THREE.CircleGeometry(28, 48),
      new THREE.MeshBasicMaterial({ color: nature ? NATURE_PALETTE.sunDisk : 0xffd6a0, fog: false, transparent: true, opacity: 0.85 }));
    this.group.add(this.sunDisk);

    // бегун
    this.runner = makeCharacter(character);
    this.group.add(this.runner.root);
    this.runPhase = 0;
    this.light = new THREE.PointLight(0xffc89a, 12, 10, 2);
    this.group.add(this.light);

    this.obMeshes = new Map();
    this.coinMeshes = new Map();
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.1, 600);
  }

  // Городской декор: тротуары, здания, деревья и фонари
  _buildCity(A) {
    // тротуары и световые полосы у края
    for (const s of [-1, 1]) {
      const walk = new THREE.Mesh(new THREE.BoxGeometry(6, 0.25, ROAD_LEN), A.walkMat);
      walk.position.set(s * 7.5, 0.12, 0); this.group.add(walk); this.moving.push(walk);
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.04, ROAD_LEN), A.glowAmber);
      strip.position.set(s * 4.4, 0.03, 0); this.group.add(strip); this.moving.push(strip);
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, ROAD_LEN), A.metalMat);
      rail.position.set(s * 4.7, 1.0, 0); this.group.add(rail); this.moving.push(rail);
    }

    // здания вдоль улицы
    this.buildings = [];
    for (const side of [-1, 1]) {
      let z = 10;
      for (let i = 0; i < 22; i++) {
        const b = makeBuilding(A);
        b.userData.side = side;
        this._placeBuilding(b, -z);
        z += b.userData.depth + 2 + Math.random() * 5;
        this.group.add(b); this.buildings.push(b);
      }
    }
    // деревья, фонари, столбики перил — повторяющийся декор
    this.props = [];
    const PROP_GAP = 14, PROP_COUNT = 30;
    for (let i = 0; i < PROP_COUNT; i++) {
      for (const side of [-1, 1]) {
        const p = i % 3 === 1 ? makeLamp(A, side) : makeTree(A, side);
        p.position.z = -i * PROP_GAP - (side > 0 ? PROP_GAP / 2 : 0);
        this.group.add(p); this.props.push(p);
      }
    }
    this.propSpan = PROP_GAP * PROP_COUNT;
  }

  _placeBuilding(b, zFront) {
    const side = b.userData.side;
    b.position.set(side * (11 + b.userData.width / 2 + Math.random() * 2), 0, zFront - b.userData.depth / 2);
  }

  sync(g, dt, time) {
    if (!g) return;
    const pz = -g.dist;
    for (const m of this.moving) m.position.z = pz - ROAD_LEN / 2 + 40;
    this.roadTex.offset.y = (g.dist / ROAD_LEN) * this.roadTex.repeat.y % 1;
    this.laneTex.offset.y = (g.dist / ROAD_LEN) * this.laneTex.repeat.y % 1;
    this.sunDisk.position.set(-20, this.nature ? 48 : 30, pz - 420);

    for (const b of this.buildings) {
      if (b.position.z - b.userData.depth / 2 > pz + 20) {
        let minZ = Infinity;
        for (const o of this.buildings) if (o.userData.side === b.userData.side) minZ = Math.min(minZ, o.position.z - o.userData.depth / 2);
        this._placeBuilding(b, minZ - 2 - Math.random() * 5);
      }
    }
    for (const p of this.props) if (p.position.z > pz + 20) p.position.z -= this.propSpan;
    if (this.nature) syncNature(this.nature, pz, time);

    // препятствия
    const A = this.world.assets;
    const seen = new Set();
    for (const o of g.obstacles) {
      seen.add(o.id);
      let m = this.obMeshes.get(o.id);
      if (!m) {
        m = makeObstacle(A, o.kind);
        m.position.set(LANES[o.lane], 0, -o.z);
        this.group.add(m); this.obMeshes.set(o.id, m);
      }
      if (o.hit) m.rotation.z = Math.min(0.6, Math.abs(m.rotation.z) + dt * 4) * (o.lane === 0 ? -1 : 1);
    }
    for (const [id, m] of this.obMeshes) if (!seen.has(id)) { this.group.remove(m); this.obMeshes.delete(id); }

    // монеты-звёзды
    const seenC = new Set();
    for (const c of g.coinItems) {
      seenC.add(c.id);
      let m = this.coinMeshes.get(c.id);
      if (!m) {
        m = new THREE.Mesh(A.coinGeo, A.coinMat);
        m.position.set(LANES[c.lane], c.y, -c.z);
        this.group.add(m); this.coinMeshes.set(c.id, m);
      }
      m.rotation.y = time * 3 + c.z;
    }
    for (const [id, m] of this.coinMeshes) if (!seenC.has(id)) { this.group.remove(m); this.coinMeshes.delete(id); }

    // бегун: частота шагов ограничена, чтобы на большой скорости не «мельтешил»
    const r = this.runner;
    const speed01 = Math.min(1, g.speed / MAX_SPEED);
    this.runPhase += dt * (8.5 + 3.5 * speed01); // ~1.4–1.9 цикла в секунду, как у бегуна
    r.root.position.set(g.x, g.y, pz);
    animateRun(r, { phase: this.runPhase, speed01, onGround: g.onGround, ducking: g.ducking, dt });
    r.root.rotation.z = (g.x - LANES[g.lane]) * -0.12;
    r.root.visible = g.invulnT > 0 ? Math.floor(time * 14) % 2 === 0 : true;
    this.light.position.set(g.x, 2.2, pz + 1.5);

    // камера сзади и сверху; на скорости чуть отъезжает и расширяет обзор
    const cam = this.camera;
    const cx = this.ox + g.x * 0.55;
    if (!this._camInit) { cam.position.x = cx; this._camInit = true; }
    cam.position.x += (cx - cam.position.x) * Math.min(1, dt * 6);
    cam.position.y = 3.3 + g.y * 0.35;
    cam.position.z = pz + 6.6 + speed01 * 0.8;
    const fov = 60 + speed01 * 8;
    if (Math.abs(cam.fov - fov) > 0.05) { cam.fov = fov; cam.updateProjectionMatrix(); }
    cam.lookAt(this.ox + g.x * 0.35, 1.3, pz - 12);
  }

  dispose() {
    this.world.scene.remove(this.group);
  }
}

// --------------------------- ассеты ---------------------------------------

export function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function skyTexture([top, mid, low, horizon]) {
  return canvasTex(16, 512, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, top); g.addColorStop(0.4, mid);
    g.addColorStop(0.7, low); g.addColorStop(1, horizon);
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  });
}

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...extra });

function makeAssets() {
  // каменная плитка
  const roadTex = canvasTex(256, 256, (ctx, w, h) => {
    ctx.fillStyle = C.stone; ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 6; x++) {
      const v = Math.floor(Math.random() * 14) - 7;
      ctx.fillStyle = `rgb(${210 + v},${193 + v},${181 + v})`;
      ctx.fillRect(x * (w / 6) + 2 + (y % 2) * 10, y * (h / 8) + 2, w / 6 - 4, h / 8 - 4);
    }
    ctx.fillStyle = C.stoneLine;
    for (let y = 0; y <= 8; y++) ctx.fillRect(0, y * (h / 8) - 1, w, 2);
  });
  roadTex.wrapS = roadTex.wrapT = THREE.RepeatWrapping;
  roadTex.repeat.set(2, ROAD_LEN / 4);
  const natureRoadTex = natureRoadTexture(canvasTex);
  natureRoadTex.wrapS = natureRoadTex.wrapT = THREE.RepeatWrapping;
  natureRoadTex.repeat.set(2, ROAD_LEN / 4);

  // штриховые линии разметки
  const laneTex = canvasTex(8, 64, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h * 0.55);
  });
  laneTex.wrapS = laneTex.wrapT = THREE.RepeatWrapping;
  laneTex.repeat.set(1, ROAD_LEN / 6);

  // окна: отдельные текстуры цвета фасада и тёплого света окон
  const windowLight = [0, 1, 2].map(() => canvasTex(128, 256, (ctx, w, h) => {
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h);
    const lit = ['#ffd39a', '#ffbf7a', '#ffe7c2', '#ffb46b'];
    for (let r = 0; r < 12; r++) for (let c = 0; c < 4; c++) {
      if (Math.random() < 0.5) continue;
      ctx.fillStyle = pick(lit); ctx.globalAlpha = 0.6 + Math.random() * 0.4;
      ctx.fillRect(c * 32 + 10, r * (h / 12) + 6, 12, h / 12 - 13);
    }
    ctx.globalAlpha = 1;
  }));
  const windowFrame = canvasTex(128, 256, (ctx, w, h) => {
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h);
    for (let r = 0; r < 12; r++) for (let c = 0; c < 4; c++) {
      ctx.fillStyle = '#e9dcd2'; ctx.fillRect(c * 32 + 8, r * (h / 12) + 4, 16, h / 12 - 9); // наличник
      ctx.fillStyle = '#6e5a63'; ctx.fillRect(c * 32 + 10, r * (h / 12) + 6, 12, h / 12 - 13); // стекло
    }
    ctx.fillStyle = 'rgba(90,60,60,0.10)';
    for (let r = 0; r < 12; r++) ctx.fillRect(0, r * (h / 12) + h / 12 - 4, w, 3);
  });
  for (const t of [...windowLight, windowFrame]) t.wrapS = t.wrapT = THREE.RepeatWrapping;

  // знаки на препятствиях: тёмная табличка с неоновым символом действия
  const sign = (symbol, color) => canvasTex(128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#1d1724'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = color; ctx.lineWidth = 11; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.shadowColor = color; ctx.shadowBlur = 14;
    const chev = (x1, y1, x2, y2, x3, y3) => { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.stroke(); };
    if (symbol === 'up') { chev(30, 70, 64, 38, 98, 70); chev(30, 100, 64, 68, 98, 100); }
    if (symbol === 'down') { chev(30, 28, 64, 60, 98, 28); chev(30, 58, 64, 90, 98, 58); }
    if (symbol === 'side') { chev(46, 34, 18, 64, 46, 94); chev(82, 34, 110, 64, 82, 94); }
    ctx.shadowBlur = 0; ctx.lineWidth = 5; ctx.strokeRect(5, 5, w - 10, h - 10);
  });
  const hex = (c) => '#' + c.toString(16).padStart(6, '0');
  // Неоновые материалы не гаснут в тумане: препятствие видно издалека
  const neon = (c) => new THREE.MeshBasicMaterial({ color: c, fog: false, toneMapped: false });
  const neonSign = (t) => new THREE.MeshBasicMaterial({ map: t, fog: false, toneMapped: false });
  const band = (c) => new THREE.MeshBasicMaterial({ color: c, fog: false, toneMapped: false, transparent: true, opacity: 0.55, depthWrite: false });

  return {
    roadTex, natureRoadTex, laneTex, windowLight, windowFrame,
    obDark: std(C.obDark, { roughness: 0.55 }),
    obDarkMetal: std(C.obDarkMetal, { roughness: 0.4, metalness: 0.5 }),
    neon: { jump: neon(C.jump), duck: neon(C.duck), block: neon(C.block) },
    signs: { jump: neonSign(sign('up', hex(C.jump))), duck: neonSign(sign('down', hex(C.duck))), block: neonSign(sign('side', hex(C.block))) },
    bands: { jump: band(C.jump), duck: band(C.duck), block: band(C.block) },
    walkMat: std(C.walk, { roughness: 0.9 }),
    metalMat: std(C.metal, { metalness: 0.5, roughness: 0.4 }),
    creamMat: std(0xeee2d6, { roughness: 0.6 }),
    stoneMat: std(0xd9c3b0, { roughness: 0.85 }),
    terracotta: std(0xc77d62, { roughness: 0.7 }),
    trunkMat: std(C.trunk),
    leafMats: C.leaf.map((c) => std(c, { roughness: 0.9 })),
    glowAmber: new THREE.MeshStandardMaterial({ color: C.amber, emissive: C.amber, emissiveIntensity: 1.6 }),
    glowWarm: new THREE.MeshStandardMaterial({ color: 0xffd9a8, emissive: 0xffb870, emissiveIntensity: 1.4 }),
    coinGeo: starGeometry(),
    coinMat: new THREE.MeshStandardMaterial({ color: C.coin, emissive: 0xffa53a, emissiveIntensity: 0.9, metalness: 0.4, roughness: 0.35 }),
  };
}

function starGeometry() {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 0.42 : 0.19, a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    if (i === 0) s.moveTo(Math.cos(a) * r, Math.sin(a) * r); else s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.08, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.04, bevelSegments: 2 });
  g.center();
  return g;
}

export function makeBuilding(A) {
  const width = 9 + Math.random() * 10, depth = 9 + Math.random() * 10, height = 14 + Math.random() * 46;
  const g = new THREE.Group();
  const reps = [Math.max(1, Math.round(width / 7)), Math.max(1, Math.round(height / 16))];
  const light = pick(A.windowLight).clone(); light.needsUpdate = true; light.repeat.set(...reps);
  const frame = A.windowFrame.clone(); frame.needsUpdate = true; frame.repeat.set(...reps);
  const body = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth),
    new THREE.MeshStandardMaterial({ color: pick(C.facades), map: frame, emissive: 0xffffff, emissiveMap: light, emissiveIntensity: 0.85, roughness: 0.85 }));
  body.position.y = height / 2;
  g.add(body);
  // карниз и цоколь
  const cornice = new THREE.Mesh(new THREE.BoxGeometry(width + 0.6, 0.5, depth + 0.6), A.stoneMat);
  cornice.position.y = height; g.add(cornice);
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(width + 0.2, 3, depth + 0.2), A.stoneMat);
  plinth.position.y = 1.5; g.add(plinth);
  // тёплые витрины на первом этаже
  const shop = new THREE.Mesh(new THREE.BoxGeometry(width * 0.7, 1.8, 0.1), A.glowWarm);
  shop.position.set(0, 1.4, depth / 2 + 0.12); g.add(shop);
  // иногда купол или зелень на крыше
  if (Math.random() < 0.25) {
    const dome = new THREE.Mesh(new THREE.SphereGeometry(Math.min(width, depth) * 0.3, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2), A.stoneMat);
    dome.position.y = height + 0.25; g.add(dome);
  } else if (Math.random() < 0.4) {
    for (let i = 0; i < 3; i++) {
      const bush = new THREE.Mesh(new THREE.SphereGeometry(1 + Math.random(), 10, 8), pick(A.leafMats));
      bush.position.set((Math.random() - 0.5) * width * 0.7, height + 0.8, (Math.random() - 0.5) * depth * 0.7); g.add(bush);
    }
  }
  g.userData = { width, depth };
  return g;
}

function makeTree(A, side) {
  const g = new THREE.Group();
  const x = side * (6 + Math.random() * 1.5);
  const planter = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.6, 1.2), A.stoneMat);
  planter.position.set(x, 0.55, 0); g.add(planter);
  const h = 2.6 + Math.random() * 1.2;
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, h, 8), A.trunkMat);
  trunk.position.set(x, 0.8 + h / 2, 0); g.add(trunk);
  for (let i = 0; i < 4; i++) {
    const r = 0.9 + Math.random() * 0.6;
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), pick(A.leafMats));
    leaf.position.set(x + (Math.random() - 0.5) * 1.2, 0.8 + h + (Math.random() - 0.2) * 0.9, (Math.random() - 0.5) * 1.2);
    g.add(leaf);
  }
  return g;
}

function makeLamp(A, side) {
  const g = new THREE.Group();
  const x = side * 5.2;
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 4.5, 8), A.metalMat);
  pole.position.set(x, 2.25, 0); g.add(pole);
  const globe = new THREE.Mesh(new THREE.SphereGeometry(0.28, 14, 10), A.glowWarm);
  globe.position.set(x, 4.7, 0); g.add(globe);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.25, 12), A.metalMat);
  cap.position.set(x, 5.0, 0); g.add(cap);
  return g;
}

// Тип препятствия → действие игрока: от него зависят цвет неона и знак
const ACTION = { pipe: 'jump', cones: 'jump', barrier: 'jump', manhole: 'jump', arch: 'duck', gate: 'duck', bus: 'block' };

function box(w, h, d, m, x = 0, y = 0, z = 0) {
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); return b;
}
function signPanel(A, action, w, h) {
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), A.signs[action]);
}
// Светящаяся полоса на асфальте перед препятствием: цвет = действие, видно издалека
function groundBand(A, action, depth = 1.2) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2.1, depth).rotateX(-Math.PI / 2), A.bands[action]);
  m.position.set(0, 0.02, 0.9 + depth / 2); m.renderOrder = 1;
  return m;
}

// Стиль: тёмный силуэт + неоновые грани цвета действия.
// Голубые низкие — прыжок, розовые высокие с проходом снизу — присед, фиолетовые глухие — в сторону.
function makeObstacle(A, kind) {
  const g = new THREE.Group();
  const action = ACTION[kind] || 'block';
  const N = A.neon[action], D = A.obDark, M = A.obDarkMetal;
  if (kind === 'pipe') {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 2, 18).rotateZ(Math.PI / 2), D);
    p.position.y = 0.34; g.add(p);
    for (const x of [-0.95, -0.3, 0.3, 0.95]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.045, 8, 20).rotateY(Math.PI / 2), N);
      ring.position.set(x, 0.34, 0); g.add(ring);
    }
  } else if (kind === 'cones') {
    for (const x of [-0.65, 0, 0.65]) {
      const c = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.8, 16), D);
      c.position.set(x, 0.42, 0); g.add(c);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.035, 6, 16).rotateX(Math.PI / 2), N);
      ring.position.set(x, 0.5, 0); g.add(ring);
    }
    g.add(box(1.9, 0.07, 0.12, N, 0, 0.08, 0.2));
  } else if (kind === 'barrier') {
    g.add(box(1.9, 0.85, 0.7, D, 0, 0.43, 0));
    g.add(box(1.94, 0.07, 0.74, N, 0, 0.88, 0));
    g.add(box(1.94, 0.05, 0.74, N, 0, 0.04, 0));
    const s = signPanel(A, action, 0.7, 0.7); s.position.set(0, 0.45, 0.36); g.add(s);
  } else if (kind === 'manhole') {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.7, 0.07, 10, 28).rotateX(Math.PI / 2), N);
    ring.position.y = 0.05; g.add(ring);
    const hole = new THREE.Mesh(new THREE.CircleGeometry(0.66, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x120c16 }));
    hole.position.y = 0.03; g.add(hole);
    g.add(box(1.8, 0.5, 0.1, D, 0, 0.45, 0.72));
    g.add(box(1.84, 0.06, 0.12, N, 0, 0.72, 0.72));
    const s = signPanel(A, action, 0.42, 0.42); s.position.set(0, 0.45, 0.78); g.add(s);
  } else if (kind === 'arch') {
    // проход снизу открыт, сверху массивная тёмная балка с розовой подсветкой
    for (const x of [-1.0, 1.0]) g.add(box(0.26, 2.7, 0.45, D, x, 1.35, 0));
    g.add(box(2.3, 1.25, 0.5, D, 0, 1.92, 0));
    g.add(box(2.1, 0.08, 0.54, N, 0, 1.27, 0));      // нижняя кромка, под которой проходить
    for (const x of [-1.0, 1.0]) g.add(box(0.06, 1.2, 0.47, N, x * 0.87, 0.65, 0));
    const s = signPanel(A, action, 0.75, 0.75); s.position.set(0, 1.95, 0.26); g.add(s);
  } else if (kind === 'gate') {
    for (const x of [-1.05, 1.05]) {
      g.add(box(0.22, 1.75, 0.22, M, x, 0.87, 0));
      g.add(box(0.26, 0.08, 0.26, N, x, 1.78, 0));
    }
    g.add(box(2.3, 0.42, 0.14, D, 0, 1.45, 0));
    g.add(box(2.3, 0.07, 0.16, N, 0, 1.23, 0));
    const s = signPanel(A, action, 0.38, 0.38); s.position.set(0, 1.45, 0.08); g.add(s);
  } else { // bus: глухой блок — тёмный фургон, обойти по соседней дорожке
    g.add(box(2.0, 2.3, 5, D, 0, 1.45, 0));
    g.add(box(2.04, 0.6, 4.2, std(0x18121e, { roughness: 0.2, metalness: 0.5 }), 0, 2.05, 0));
    // неоновая рамка на задней стенке, которая смотрит на игрока
    for (const y of [0.32, 2.58]) g.add(box(2.06, 0.08, 0.08, N, 0, y, 2.52));
    for (const x of [-1.0, 1.0]) g.add(box(0.08, 2.3, 0.08, N, x, 1.45, 2.52));
    const s = signPanel(A, action, 1.1, 1.1); s.position.set(0, 1.45, 2.53); g.add(s);
    for (const x of [-0.75, 0.75]) {
      g.add(box(0.3, 0.14, 0.05, new THREE.MeshBasicMaterial({ color: 0xff4a4a, fog: false }), x, 0.6, 2.53));
      for (const z of [-1.6, 1.6]) {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.2, 14).rotateZ(Math.PI / 2), M);
        wheel.position.set(x * 1.4, 0.32, z); g.add(wheel);
      }
    }
  }
  g.add(groundBand(A, action, kind === 'bus' ? 1.6 : 1.2).translateZ(kind === 'bus' ? 1.7 : 0));
  return g;
}
