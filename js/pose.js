// Камера + MediaPipe Pose Landmarker. Всё работает локально в браузере,
// модель и библиотека лежат в папке vendor/ и models/.

import { FilesetResolver, PoseLandmarker } from '../vendor/mediapipe/vision_bundle.mjs';

export class PoseTracker {
  constructor(video) {
    this.video = video;
    this.landmarker = null;
    this.numPoses = 1;
    this.lastVideoTime = -1;
    this.players = [null, null]; // зеркальные точки тела для каждого игрока
    this.raw = [];
    this.aspect = 16 / 9; // ширина/высота кадра, уточняется по реальному видео
  }

  async startCamera() {
    if (this.video.srcObject) return;
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' }, audio: false,
    });
    this.video.srcObject = stream;
    await this.video.play();
  }

  // Полностью выключает камеру (гаснет и системный индикатор macOS)
  stopCamera() {
    const stream = this.video.srcObject;
    if (stream) for (const track of stream.getTracks()) track.stop();
    this.video.srcObject = null;
    this.players = [null, null];
    this.lastVideoTime = -1;
  }

  get cameraActive() {
    const stream = this.video.srcObject;
    return !!stream && stream.getVideoTracks().some((t) => t.readyState === 'live');
  }

  async load(numPoses) {
    if (this.landmarker && this.numPoses === numPoses) return;
    this.numPoses = numPoses;
    if (this.landmarker) { await this.landmarker.setOptions({ numPoses }); return; }
    const files = await FilesetResolver.forVisionTasks(new URL('../vendor/mediapipe/wasm', import.meta.url).href);
    const opts = (delegate) => ({
      baseOptions: { modelAssetPath: new URL('../models/pose_landmarker_full.task', import.meta.url).href, delegate },
      runningMode: 'VIDEO', numPoses,
      minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5,
    });
    try {
      this.landmarker = await PoseLandmarker.createFromOptions(files, opts('GPU'));
    } catch (e) {
      console.warn('GPU недоступен, переключаюсь на CPU', e);
      this.landmarker = await PoseLandmarker.createFromOptions(files, opts('CPU'));
    }
  }

  // Возвращает true, если пришёл новый кадр
  detect(now) {
    const v = this.video;
    if (!this.landmarker || v.readyState < 2 || v.currentTime === this.lastVideoTime) return false;
    this.lastVideoTime = v.currentTime;
    if (v.videoWidth && v.videoHeight) this.aspect = v.videoWidth / v.videoHeight;
    const res = this.landmarker.detectForVideo(v, now);
    const poses = (res.landmarks || []).map((lm) => lm.map((p) => ({ x: 1 - p.x, y: p.y, z: p.z, visibility: p.visibility })));
    this.raw = poses;
    this._assign(poses);
    return true;
  }

  _assign(poses) {
    const cx = (lm) => (lm[23].x + lm[24].x) / 2;
    const size = (lm) => Math.abs((lm[23].y + lm[24].y) / 2 - (lm[11].y + lm[12].y) / 2);
    if (this.numPoses === 1) {
      const best = poses.slice().sort((a, b) => size(b) - size(a))[0] || null;
      this.players = [best, null];
      return;
    }
    // двое: левая половина кадра (в зеркале) = игрок 1, правая = игрок 2
    const sorted = poses.slice().sort((a, b) => cx(a) - cx(b));
    if (sorted.length >= 2) this.players = [sorted[0], sorted[sorted.length - 1]];
    else if (sorted.length === 1) this.players = cx(sorted[0]) < 0.5 ? [sorted[0], null] : [null, sorted[0]];
    else this.players = [null, null];
  }

  // Рисует зеркальное видео и скелеты на canvas
  draw(canvas, { split = false, colors = ['#2ee6ff', '#ff4fd8'], guides = false, laneGuides = null } = {}) {
    const ctx = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height, v = this.video;
    ctx.save();
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
    if (v.readyState >= 2) {
      ctx.translate(W, 0); ctx.scale(-1, 1);
      ctx.globalAlpha = 0.75;
      ctx.drawImage(v, 0, 0, W, H);
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1;
    }
    if (guides) {
      ctx.strokeStyle = 'rgba(46,230,255,0.6)'; ctx.setLineDash([10, 8]); ctx.lineWidth = 3;
      if (split) {
        ctx.beginPath(); ctx.moveTo(W / 2, 0); ctx.lineTo(W / 2, H); ctx.stroke();
        ctx.strokeRect(W * 0.12, H * 0.05, W * 0.26, H * 0.9);
        ctx.strokeStyle = 'rgba(255,79,216,0.6)';
        ctx.strokeRect(W * 0.62, H * 0.05, W * 0.26, H * 0.9);
      } else ctx.strokeRect(W * 0.35, H * 0.05, W * 0.3, H * 0.9);
      ctx.setLineDash([]);
    }
    // Подсказка по дорожкам: центр стойки, пороги шага в сторону и текущее положение тела
    if (laneGuides) laneGuides.forEach((g, i) => {
      if (!g) return;
      const c = colors[i];
      ctx.setLineDash([6, 6]); ctx.lineWidth = Math.max(1, W / 400); ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      for (const x of [g.center - g.enter, g.center + g.enter]) {
        ctx.beginPath(); ctx.moveTo(x * W, H * 0.08); ctx.lineTo(x * W, H * 0.92); ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.fillStyle = c; ctx.globalAlpha = 0.9;
      ctx.beginPath(); ctx.arc(g.pos * W, H * 0.92, Math.max(4, W / 70), 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
    });
    const bones = [[11, 12], [11, 23], [12, 24], [23, 24], [11, 13], [13, 15], [12, 14], [14, 16], [23, 25], [25, 27], [24, 26], [26, 28]];
    this.players.forEach((lm, i) => {
      if (!lm) return;
      ctx.strokeStyle = colors[i]; ctx.fillStyle = colors[i]; ctx.lineWidth = Math.max(2, W / 240);
      for (const [a, b] of bones) {
        ctx.beginPath(); ctx.moveTo(lm[a].x * W, lm[a].y * H); ctx.lineTo(lm[b].x * W, lm[b].y * H); ctx.stroke();
      }
      ctx.beginPath(); ctx.arc(lm[0].x * W, lm[0].y * H, W / 80, 0, Math.PI * 2); ctx.fill();
    });
    ctx.restore();
  }
}
