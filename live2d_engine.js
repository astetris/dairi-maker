export const DEFAULT_RECIPE = {
  name: "アステ代理",
  tagline: "濃紺ショート×エメラルド瞳",
  skinColor: "#ffefe6",
  blushColor: "#f89aa8",
  cheekMark: "exclamation4",
  mouthStyle: "smile",
  hairStyle: "wolf",
  bangsStyle: "parted",
  hairColor: "#252b48",
  hairSubColor: "#3f4978",
  hairGloss: true,
  ahoge: true,
  outlineEnabled: true,
  outlineColor: "#221e30",
  eyeShape: "sharp",
  eyeSize: 1.0,
  eyeColorLeft: "#22c55e",
  eyeColorRight: "#22c55e",
  eyeHighlightStyle: "circle",
  eyelinerColor: "#b91c1c",
  outfitStyle: "hoodie",
  outfitPrimaryColor: "#93949c",
  outfitSecondaryColor: "#f4f5f8",
  outfitAccentColor: "#d4d4d8",
  outfitInnerColor: "#2d3038",
  glasses: "none",
  glassesColor: "#cbd5e1",
  earring: "hollow_diamond",
  earringColor: "#b91c1c",
  headwear: "none",
  headwearColor: "#38bdf8",
  neckwear: "none",
  effect: "sparkle",
  bgTheme: "lavender_star",
  auraColor: "#ffffff",
  customParts: []
};

function clamp(v, mn, mx) { return Math.max(mn, Math.min(mx, v)); }
function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

function hexToRgb(hex) {
  const s = String(hex || "#ffffff").replace("#", "").trim();
  const full = s.length === 3 ? s.split("").map((c) => c + c).join("") : s.padEnd(6, "0").slice(0, 6);
  const n = parseInt(full, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}
function rgbToHex(r, g, b) {
  const h = (v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}`;
}
function mixHex(a, b, t) {
  const c1 = hexToRgb(a), c2 = hexToRgb(b);
  return rgbToHex(c1.r + (c2.r - c1.r) * t, c1.g + (c2.g - c1.g) * t, c1.b + (c2.b - c1.b) * t);
}
function shadeHex(hex, amount) {
  return amount < 0 ? mixHex(hex, "#141022", -amount) : mixHex(hex, "#ffffff", amount);
}
function rgba(hex, alpha) {
  const c = hexToRgb(hex);
  return `rgba(${c.r},${c.g},${c.b},${alpha})`;
}

// 静止時のブレを止め、動作時は素早く追従する One-Euro 適応フィルター
class OneEuroFilter {
  constructor(minCutoff = 1.6, beta = 0.08, dCutoff = 1.0) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
    this.x = null;
    this.dx = 0;
  }
  _alpha(cutoff, dt) {
    const r = 2 * Math.PI * cutoff * dt;
    return r / (r + 1);
  }
  filter(val, dt) {
    if (this.x === null) { this.x = val; this.dx = 0; return val; }
    const rawDx = (val - this.x) / Math.max(0.004, dt);
    const aD = this._alpha(this.dCutoff, dt);
    this.dx += (rawDx - this.dx) * aD;
    const cutoff = this.minCutoff + this.beta * Math.abs(this.dx);
    const a = this._alpha(cutoff, dt);
    this.x += (val - this.x) * a;
    return this.x;
  }
}

// 独立した2次バネ物理ユニット
class Spring1D {
  constructor(stiffness = 38, damping = 6.5, limit = 1.0) {
    this.k = stiffness;
    this.d = damping;
    this.limit = limit;
    this.x = 0;
    this.v = 0;
  }
  step(target, impulse, dt) {
    const acc = (target - this.x) * this.k - this.v * this.d + impulse;
    this.v += acc * dt;
    this.x = clamp(this.x + this.v * dt, -this.limit, this.limit);
    return this.x;
  }
}

export class DairiLive2DEngine {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.recipe = { ...DEFAULT_RECIPE };
    this.renderMode = "anime25d";
    this.active = true;
    this.expression = "neutral";
    this.effect = this.recipe.effect || "sparkle";
    this.camPreset = "bust";
    this.autoBlink = true;
    this.demoTalk = false;
    this.smoothness = 1.0; // 0.5(キビキビ) ~ 1.8(しっとり滑らか)

    this.photoImg = null;
    this.photoConfig = {
      enableBlink: true, enableMouth: true,
      eyeY: 0.405, eyeSpan: 0.115, eyeScale: 1.0, mouthY: 0.515, skinSample: "#ffefe6"
    };

    // トラッキング生入力と平滑化後
    this.target = { yaw: 0, pitch: 0, roll: 0, blinkL: 0, blinkR: 0, mouth: 0, smile: 0, gazeX: 0, gazeY: 0 };
    this.curr = { yaw: 0, pitch: 0, roll: 0, blinkL: 0, blinkR: 0, mouth: 0, smile: 0, gazeX: 0, gazeY: 0 };
    this.body = { yaw: 0, pitch: 0, roll: 0 };

    // One-Euro フィルター群
    this.filters = {
      yaw: new OneEuroFilter(1.5, 0.25),
      pitch: new OneEuroFilter(1.4, 0.22),
      roll: new OneEuroFilter(1.3, 0.20),
      gazeX: new OneEuroFilter(2.2, 0.35),
      gazeY: new OneEuroFilter(2.0, 0.30),
      smile: new OneEuroFilter(1.8, 0.2)
    };

    // 6系統の独立物理バネ（部位ごとに重さ・しなり・減衰が異なる）
    this.springs = {
      backHair: new Spring1D(26, 4.8, 0.55),   // 重くゆったり揺れる後ろ髪
      sideHair: new Spring1D(42, 6.2, 0.48),   // 柔らかく揺れるサイド髪
      bangs:    new Spring1D(68, 8.5, 0.26),   // 小刻みにしなる前髪
      ahoge:    new Spring1D(34, 3.6, 0.65),   // ぴょんと跳ねるアホ毛
      earring:  new Spring1D(22, 3.2, 0.72),   // 重力で振り子になるピアス
      cord:     new Spring1D(20, 3.8, 0.55)    // パーカー紐の振り子
    };

    this.camGoal = { scale: 1.04, offsetY: 16 };
    this.camCurr = { scale: 1.04, offsetY: 16 };
    this.blinkTimer = 2.4;
    this.lastTs = performance.now();
    this.elapsed = 0;

    this.particles = Array.from({ length: 34 }, () => ({
      x: Math.random(), y: Math.random(), r: 2 + Math.random() * 5.5,
      sp: 0.012 + Math.random() * 0.024, ph: Math.random() * Math.PI * 2
    }));

    this.resize();
    window.addEventListener("resize", () => this.resize());
    this._bindPointer();
    this._loop(performance.now());
  }

  setActive(flag) { this.active = Boolean(flag); }
  setRenderMode(mode) { this.renderMode = mode === "photo25d" ? "photo25d" : "anime25d"; }
  setSmoothness(val) {
    this.smoothness = clamp(Number(val) || 1.0, 0.4, 2.0);
    const inv = 1 / this.smoothness;
    this.filters.yaw.minCutoff = 1.5 * inv;
    this.filters.pitch.minCutoff = 1.4 * inv;
    this.filters.roll.minCutoff = 1.3 * inv;
  }

  setPhotoImage(img) {
    this.photoImg = img;
    if (img) this._samplePhotoSkin(img);
  }
  setPhotoConfig(cfg) { Object.assign(this.photoConfig, cfg); }

  _samplePhotoSkin(img) {
    try {
      const c = document.createElement("canvas");
      c.width = 64; c.height = 64;
      const ctx = c.getContext("2d");
      ctx.drawImage(img, 0, 0, 64, 64);
      const px = ctx.getImageData(32, 30, 1, 1).data;
      if (px[3] > 200) this.photoConfig.skinSample = rgbToHex(px[0], px[1], px[2]);
    } catch {}
  }

  resize() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(100, parent.clientWidth || 320);
    const h = Math.max(100, parent.clientHeight || 320);
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
  }

  setRecipe(newRecipe) {
    this.recipe = { ...DEFAULT_RECIPE, ...newRecipe };
    if (!Array.isArray(this.recipe.customParts)) this.recipe.customParts = [];
    if (newRecipe && newRecipe.effect !== undefined) this.effect = newRecipe.effect || "none";
  }

  setExpression(expr) { this.expression = expr || "neutral"; }
  setEffect(fx) { this.effect = fx || "none"; this.recipe.effect = this.effect; }
  setTracking(data) { Object.assign(this.target, data); }

  setCameraPreset(preset) {
    this.camPreset = preset;
    if (preset === "closeup") this.camGoal = { scale: 1.38, offsetY: 96 };
    else if (preset === "upper") this.camGoal = { scale: 0.86, offsetY: -36 };
    else this.camGoal = { scale: 1.04, offsetY: 16 };
  }

  captureThumbnail(size = 192) {
    const tmp = document.createElement("canvas");
    tmp.width = size; tmp.height = size;
    const ctx = tmp.getContext("2d");
    const cw = this.canvas.width, ch = this.canvas.height;
    const side = Math.min(cw, ch);
    ctx.drawImage(this.canvas, (cw - side) / 2, Math.max(0, (ch - side) * 0.25), side, side, 0, 0, size, size);
    return tmp.toDataURL("image/jpeg", 0.82);
  }

  _bindPointer() {
    let dragging = false;
    const onMove = (x, y) => {
      const rect = this.canvas.getBoundingClientRect();
      const nx = clamp(((x - rect.left) / rect.width) * 2 - 1, -1, 1);
      const ny = clamp(((y - rect.top) / rect.height) * 2 - 1, -1, 1);
      this.target.yaw = nx * 0.62;
      this.target.pitch = ny * 0.44;
      this.target.roll = nx * 0.16;
      this.target.gazeX = nx;
      this.target.gazeY = ny;
    };
    this.canvas.addEventListener("pointerdown", (e) => { if (this.active) { dragging = true; onMove(e.clientX, e.clientY); } });
    window.addEventListener("pointermove", (e) => { if (dragging && this.active) onMove(e.clientX, e.clientY); });
    window.addEventListener("pointerup", () => { dragging = false; });
  }

  _loop(ts) {
    requestAnimationFrame((t) => this._loop(t));
    const dt = Math.min(0.045, Math.max(0.005, (ts - this.lastTs) / 1000));
    this.lastTs = ts;
    if (!this.active) return;
    this.elapsed += dt;
    const t = this.elapsed;

    // 自動まばたき（カメラOFF時）
    if (this.autoBlink) {
      this.blinkTimer -= dt;
      if (this.blinkTimer <= 0) {
        const phase = -this.blinkTimer / 0.16;
        if (phase < 1) {
          const v = Math.sin(phase * Math.PI);
          this.target.blinkL = v;
          this.target.blinkR = v;
        } else {
          this.target.blinkL = 0;
          this.target.blinkR = 0;
          this.blinkTimer = 2.4 + Math.random() * 3.2;
        }
      }
    }

    if (this.demoTalk) {
      this.target.mouth = Math.max(0, Math.sin(t * 12) * 0.42 + Math.sin(t * 19) * 0.28 + 0.25);
    }

    const prevYaw = this.curr.yaw;
    const prevRoll = this.curr.roll;

    // ソフト飽和（極端な角度でもリグが破綻しない自然な上限カーブ）
    const softYaw = Math.tanh(this.target.yaw * 1.15) * 0.65;
    const softPitch = Math.tanh(this.target.pitch * 1.15) * 0.48;
    const softRoll = Math.tanh(this.target.roll * 1.10) * 0.36;

    // 1. One-Euro 適応平滑化（静止時ピタッ＆動作時ヌルヌル）
    this.curr.yaw = this.filters.yaw.filter(softYaw, dt);
    this.curr.pitch = this.filters.pitch.filter(softPitch, dt);
    this.curr.roll = this.filters.roll.filter(softRoll, dt);
    this.curr.gazeX = this.filters.gazeX.filter(clamp(this.target.gazeX, -1, 1), dt);
    this.curr.gazeY = this.filters.gazeY.filter(clamp(this.target.gazeY, -1, 1), dt);
    this.curr.smile = this.filters.smile.filter(clamp(this.target.smile, 0, 1), dt);

    // 2. まばたき（メガネ越し半目ブレ防止＋閉じる速く開く柔らかい非対称補間）
    let tBL = this.autoBlink ? this.target.blinkL : smoothstep(0.24, 0.62, this.target.blinkL);
    let tBR = this.autoBlink ? this.target.blinkR : smoothstep(0.24, 0.62, this.target.blinkR);
    // 明確なウインク以外は両目を自然に揃える
    if (!this.autoBlink && Math.abs(tBL - tBR) < 0.32) {
      const avg = (tBL + tBR) * 0.5;
      tBL = avg; tBR = avg;
    }
    const bRateL = tBL > this.curr.blinkL ? 28 : 16;
    const bRateR = tBR > this.curr.blinkR ? 28 : 16;
    this.curr.blinkL += (tBL - this.curr.blinkL) * (1 - Math.exp(-bRateL * dt));
    this.curr.blinkR += (tBR - this.curr.blinkR) * (1 - Math.exp(-bRateR * dt));

    // 3. 口パク（開く速く・閉じる滑らか）
    const mTarget = clamp(this.target.mouth, 0, 1);
    const mRate = mTarget > this.curr.mouth ? 26 : 14;
    this.curr.mouth += (mTarget - this.curr.mouth) * (1 - Math.exp(-mRate * dt));

    // 4. 体の時間差追従（頭より少し遅れて柔らかく追う）
    const bodyLerp = 1 - Math.exp((-5.2 / this.smoothness) * dt);
    this.body.yaw += (this.curr.yaw - this.body.yaw) * bodyLerp;
    this.body.pitch += (this.curr.pitch - this.body.pitch) * bodyLerp;
    this.body.roll += (this.curr.roll - this.body.roll) * bodyLerp;

    // 5. 6系統の重力連動バネ物理演算
    const yawVel = clamp((this.curr.yaw - prevYaw) / dt, -4, 4);
    const rollVel = clamp((this.curr.roll - prevRoll) / dt, -4, 4);
    const headTotalRoll = this.body.roll * 0.28 + (this.curr.roll - this.body.roll * 0.28) * 0.85;
    // 重力方向（頭が右に傾くと髪・ピアスは左＝マイナス方向へ自然に垂れる）
    const gravityPull = -headTotalRoll;
    const wind = Math.sin(t * 1.9) * 0.015;

    this.springs.backHair.step(gravityPull * 0.72 + wind, -yawVel * 0.85 - rollVel * 0.65, dt);
    this.springs.sideHair.step(gravityPull * 0.82 + wind * 1.2, -yawVel * 1.15 - rollVel * 0.8, dt);
    this.springs.bangs.step(gravityPull * 0.32 + wind * 0.5, -yawVel * 0.65 - rollVel * 0.4, dt);
    this.springs.ahoge.step(gravityPull * 0.45 + Math.sin(t * 2.8) * 0.04, -yawVel * 1.7 - rollVel * 1.3, dt);
    this.springs.earring.step(gravityPull * 1.05 + wind * 0.8, -yawVel * 1.6 - rollVel * 1.4, dt);
    this.springs.cord.step(-this.body.roll * 0.95 + wind * 0.6, -yawVel * 0.75, dt);

    // カメラズーム補間
    const cLerp = 1 - Math.exp(-7 * dt);
    this.camCurr.scale += (this.camGoal.scale - this.camCurr.scale) * cLerp;
    this.camCurr.offsetY += (this.camGoal.offsetY - this.camCurr.offsetY) * cLerp;

    this._render(t);
  }

  _render(t) {
    const ctx = this.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;
    ctx.save();
    ctx.clearRect(0, 0, W, H);

    this._drawBackground(ctx, W, H, t);

    const baseScale = Math.min(W, H) / 1000 * this.camCurr.scale;
    ctx.save();
    ctx.translate(W * 0.5, H * 0.52 + this.camCurr.offsetY * (Math.min(W, H) / 1000));
    ctx.scale(baseScale, baseScale);

    if (this.renderMode === "photo25d" && this.photoImg) {
      this._drawPhoto25D(ctx, t);
    } else {
      this._drawAnime25DAvatar(ctx, t);
    }

    this._drawEffects(ctx, t);
    ctx.restore();

    if (this.recipe.bgTheme !== "chroma_green") {
      const vig = ctx.createRadialGradient(W * 0.5, H * 0.45, Math.min(W, H) * 0.25, W * 0.5, H * 0.5, Math.max(W, H) * 0.72);
      vig.addColorStop(0, "rgba(255,255,255,0)");
      vig.addColorStop(1, (this.recipe.bgTheme === "lavender_star" || this.recipe.bgTheme === "pastel") ? "rgba(120,100,190,0.10)" : "rgba(5,8,20,0.34)");
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, W, H);
    }

    ctx.restore();
  }

  // ===== 背景 =====
  _drawBackground(ctx, W, H, t) {
    const theme = this.recipe.bgTheme || "lavender_star";
    const aura = this.recipe.auraColor || "#38bdf8";

    if (theme === "chroma_green") {
      ctx.fillStyle = "#00ff00";
      ctx.fillRect(0, 0, W, H);
      return;
    }

    const pal = {
      lavender_star: ["#dcd2f8", "#e8e0fc", "#d4c8f6"],
      cyber: ["#070b1e", "#101a38", "#1c1946"],
      studio: ["#131826", "#20273b", "#101521"],
      pastel: ["#fde4f2", "#e4e7ff", "#dbeeff"],
      night: ["#040718", "#0b1438", "#19295c"],
      sunset: ["#2b1055", "#9d265f", "#fb923c"]
    }[theme] || ["#dcd2f8", "#e8e0fc", "#d4c8f6"];

    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, pal[0]);
    bg.addColorStop(0.55, pal[1]);
    bg.addColorStop(1, pal[2]);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    const cx = W * 0.5 - this.body.yaw * 14;
    const cy = H * 0.48 - this.body.pitch * 10;
    const unit = Math.min(W, H);

    if (theme === "lavender_star") {
      ctx.save();
      ctx.strokeStyle = "rgba(255,255,255,0.68)";
      ctx.lineWidth = Math.max(4, unit * 0.018);
      ctx.strokeRect(unit * 0.04, unit * 0.04, W - unit * 0.08, H - unit * 0.08);

      ctx.fillStyle = "rgba(255,255,255,0.92)";
      ctx.beginPath();
      ctx.arc(cx, cy, unit * 0.40, 0, Math.PI * 2);
      ctx.fill();

      const stars = [
        [0.14, 0.24, 0.045], [0.83, 0.17, 0.055], [0.88, 0.27, 0.030],
        [0.10, 0.34, 0.021], [0.11, 0.65, 0.032], [0.89, 0.62, 0.025]
      ];
      stars.forEach(([sx, sy, sr], idx) => {
        const pulse = 0.88 + Math.sin(t * 2.2 + idx * 1.3) * 0.12;
        this._drawFourPointStar(ctx, W * sx - this.body.yaw * 10, H * sy - this.body.pitch * 8, unit * sr * pulse, "#ffffff");
      });
      ctx.restore();
    } else if (theme === "cyber") {
      ctx.save();
      ctx.strokeStyle = rgba(aura, 0.26);
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(cx, cy, unit * 0.38, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = "rgba(168,85,247,0.22)";
      ctx.setLineDash([12, 10]);
      ctx.beginPath(); ctx.arc(cx, cy, unit * 0.44, t * 0.2, t * 0.2 + Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    ctx.save();
    const pCol = (theme === "lavender_star" || theme === "pastel") ? "#ffffff" : aura;
    this.particles.forEach((p) => {
      const py = ((p.y - t * p.sp) % 1 + 1) % 1;
      const px = p.x + Math.sin(t * 0.7 + p.ph) * 0.012;
      const alpha = (0.20 + 0.32 * Math.sin(t * 1.8 + p.ph)) * (theme === "night" ? 1.1 : 0.7);
      const rad = p.r * (unit / 520);
      const g = ctx.createRadialGradient(px * W, py * H, 0, px * W, py * H, rad * 2.4);
      g.addColorStop(0, rgba(pCol, alpha));
      g.addColorStop(1, rgba(pCol, 0));
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(px * W, py * H, rad * 2.4, 0, Math.PI * 2); ctx.fill();
    });
    ctx.restore();
  }

  _drawFourPointStar(ctx, x, y, r, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.quadraticCurveTo(r * 0.12, -r * 0.12, r, 0);
    ctx.quadraticCurveTo(r * 0.12, r * 0.12, 0, r);
    ctx.quadraticCurveTo(-r * 0.12, r * 0.12, -r, 0);
    ctx.quadraticCurveTo(-r * 0.12, -r * 0.12, 0, -r);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // ===== モード1：原画そのままLive =====
  _drawPhoto25D(ctx, t) {
    const img = this.photoImg;
    const aspect = img.width / img.height;
    let dw = 920, dh = 920;
    if (aspect > 1) dh = dw / aspect; else dw = dh * aspect;

    const breath = Math.sin(t * 2.0) * 0.010;
    const talkBounce = this.curr.mouth * 8;
    const yaw = this.curr.yaw, pitch = this.curr.pitch, roll = this.curr.roll;

    ctx.save();
    ctx.translate(yaw * 22, pitch * 16 - talkBounce);
    ctx.rotate(roll * 0.45 + yaw * 0.05);
    ctx.transform(1 - Math.abs(yaw) * 0.06, pitch * 0.03, -yaw * 0.05, 1 + breath - Math.abs(pitch) * 0.03, 0, 0);

    ctx.shadowColor = "rgba(15, 18, 38, 0.22)";
    ctx.shadowBlur = 26;
    ctx.shadowOffsetY = 10;

    const strips = 20;
    const syStep = img.height / strips;
    const dyStep = dh / strips;
    for (let i = 0; i < strips; i++) {
      const u = i / strips;
      const headWeight = Math.max(0, 1 - u * 1.35);
      const swayX = (this.springs.sideHair.x * 26 * headWeight) + Math.sin(t * 2.0 + u * 2.5) * 1.2 * headWeight;
      const sxShift = yaw * 14 * headWeight;
      const rowW = dw * (1 + Math.sin(u * Math.PI) * breath * 1.1);
      ctx.drawImage(img, 0, i * syStep, img.width, syStep + 1, -rowW * 0.5 + swayX + sxShift, -dh * 0.5 + i * dyStep, rowW, dyStep + 1);
    }
    ctx.shadowColor = "transparent";

    const pc = this.photoConfig;
    const skin = pc.skinSample || this.recipe.skinColor || "#ffefe6";
    const lineCol = shadeHex(skin, -0.78);

    if (pc.enableBlink) {
      const drawPhotoLid = (side, blinkVal) => {
        const b = clamp(this.expression === "happy" ? 1 : blinkVal, 0, 1);
        if (b < 0.12) return;
        const ex = side * dw * pc.eyeSpan + yaw * 10;
        const ey = -dh * 0.5 + dh * pc.eyeY + pitch * 8;
        const ew = dw * 0.088 * pc.eyeScale;
        const eh = dh * 0.044 * pc.eyeScale * b;
        ctx.save();
        ctx.translate(ex, ey);
        const lg = ctx.createRadialGradient(0, -eh * 0.2, 2, 0, 0, ew * 1.15);
        lg.addColorStop(0, rgba(skin, 0.96 * b));
        lg.addColorStop(0.75, rgba(skin, 0.88 * b));
        lg.addColorStop(1, rgba(skin, 0));
        ctx.fillStyle = lg;
        ctx.beginPath(); ctx.ellipse(0, 0, ew * 1.12, eh * 1.15 + 6, 0, 0, Math.PI * 2); ctx.fill();
        if (b > 0.55) {
          ctx.strokeStyle = rgba(lineCol, (b - 0.5) * 1.8);
          ctx.lineWidth = 4.2 * pc.eyeScale; ctx.lineCap = "round";
          ctx.beginPath();
          if (this.expression === "happy") ctx.arc(0, 6, ew * 0.68, Math.PI * 1.15, Math.PI * 1.85);
          else { ctx.moveTo(-ew * 0.72, 2); ctx.quadraticCurveTo(0, 11 * b, ew * 0.72, 2); }
          ctx.stroke();
        }
        ctx.restore();
      };
      drawPhotoLid(-1, this.curr.blinkL);
      drawPhotoLid(1, this.curr.blinkR);
    }

    if (pc.enableMouth && this.curr.mouth > 0.08) {
      const open = clamp(this.curr.mouth, 0, 1);
      const mx = yaw * 10, my = -dh * 0.5 + dh * pc.mouthY + pitch * 8;
      const mw = dw * (0.026 + open * 0.024), mh = dh * (0.008 + open * 0.032);
      ctx.save();
      ctx.translate(mx, my);
      ctx.fillStyle = "#7a1f34"; ctx.strokeStyle = lineCol; ctx.lineWidth = 3.0;
      ctx.beginPath(); ctx.ellipse(0, 0, mw, mh, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#f47286";
      ctx.beginPath(); ctx.ellipse(0, mh * 0.42, mw * 0.6, mh * 0.38, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  // ===== モード2：v2.1.0 骨格階層2.5D Live2D風アバター =====
  _drawAnime25DAvatar(ctx, t) {
    const r = this.recipe;
    const yaw = this.curr.yaw;
    const pitch = this.curr.pitch;
    const roll = this.curr.roll;
    const breath = Math.sin(t * 2.05) * 4.5;
    const breathScale = Math.sin(t * 2.05) * 0.006;
    const talkBounce = this.curr.mouth * 5.0;

    // 骨格階層パラメータ（体 → 首関節 → 頭）
    const bodyX = this.body.yaw * 22;
    const bodyY = 208 + this.body.pitch * 10 - breath - talkBounce * 0.4;
    const bodyRoll = this.body.roll * 0.28 + this.body.yaw * 0.05;

    // 首の付け根（torso内の [0, -118]）を厳密な回転軸にする
    const headLocalRoll = (roll - bodyRoll) * 0.85;
    const headShiftX = (yaw - this.body.yaw) * 14 + yaw * 6;
    const headShiftY = pitch * 12 - talkBounce * 0.5;

    const applyTorsoTransform = (c) => {
      c.translate(bodyX, bodyY);
      c.rotate(bodyRoll);
      c.scale(1 + breathScale, 1 - breathScale * 0.8);
    };

    const applyHeadTransform = (c) => {
      applyTorsoTransform(c);
      c.translate(headShiftX, -118 + headShiftY); // ← 首関節ピボット！
      c.rotate(headLocalRoll);
      c.translate(0, -170);                       // ← 頭中心ローカル座標へシフト
    };

    // 繊細な色トレスパレット
    const outlineOn = r.outlineEnabled !== false;
    const skin = r.skinColor || "#ffefe6";
    const skinShadow = mixHex(skin, "#d98b8c", 0.24);
    const skinLine = outlineOn ? mixHex(skin, r.outlineColor || "#46292f", 0.68) : "transparent";

    const hair = r.hairColor || "#252b48";
    const hairDark = shadeHex(hair, -0.30);
    const hairSub = r.hairSubColor || shadeHex(hair, 0.16);
    const hairLine = outlineOn ? shadeHex(hair, -0.58) : "transparent";

    const out1 = r.outfitPrimaryColor || "#93949c";
    const out1Dark = shadeHex(out1, -0.20);
    const out1Light = shadeHex(out1, 0.12);
    const outLine = outlineOn ? mixHex(out1, r.outlineColor || "#2e2730", 0.62) : "transparent";

    // ----- PASS 1: 後ろ髪（首関節ピボット完全同期・体の背面） -----
    ctx.save();
    applyHeadTransform(ctx);
    ctx.translate(-yaw * 14, -pitch * 8);
    this._drawBackHair(ctx, r, hair, hairDark, hairSub, hairLine, t);
    ctx.restore();

    // ----- PASS 2: 体・首・肩・衣装 -----
    ctx.save();
    applyTorsoTransform(ctx);
    this._drawBodyAndOutfit(ctx, r, skin, skinShadow, skinLine, out1, out1Dark, out1Light, outLine, yaw, t);
    ctx.restore();

    // ----- PASS 3: 頭部（耳・ピアス・顔・パーツ・サイド髪・前髪） -----
    ctx.save();
    applyHeadTransform(ctx);

    // 3-1. 両耳＆重力振り子ピアス
    this._drawEarsAndEarrings(ctx, r, skin, skinShadow, skinLine, yaw, pitch, t);

    // 3-2. アニメ顔輪郭（アゴが常に首の中心に乗る）
    this._drawFaceBase(ctx, r, skin, skinShadow, skinLine, yaw, pitch);

    // 3-3. 顔パーツ（チーク・!!!!・目・眉・鼻・口：3D遠近パース付き）
    ctx.save();
    ctx.translate(yaw * 26, pitch * 18);
    this._drawCheeksAndMarks(ctx, r, yaw);
    this._drawEyesAndBrows(ctx, r, hair, yaw, t);
    this._drawNoseAndMouth(ctx, r, skinLine, yaw);
    ctx.restore();

    // 3-4. メガネ
    if (r.glasses && r.glasses !== "none") {
      ctx.save();
      ctx.translate(yaw * 30, pitch * 20);
      this._drawGlasses(ctx, r, yaw);
      ctx.restore();
    }

    // 3-5. サイド髪＆もみあげ（重力しなり連動・ピアスを隠さない繊細設計）
    ctx.save();
    ctx.translate(yaw * 16, pitch * 10);
    this._drawSideHair(ctx, r, hair, hairDark, hairSub, hairLine, yaw, t);
    ctx.restore();

    // 3-6. 透け感のある多層前髪＋額影＋繊細ハイライト＋跳ねるアホ毛
    ctx.save();
    ctx.translate(yaw * 28, pitch * 15);
    this._drawFrontHairAndGloss(ctx, r, hair, hairDark, hairSub, hairLine, yaw, t);
    ctx.restore();

    // 3-7. ヘッドアクセ
    if (r.headwear && r.headwear !== "none") {
      ctx.save();
      ctx.translate(yaw * 20, pitch * 12);
      this._drawHeadwear(ctx, r, hairLine, t);
      ctx.restore();
    }

    // 3-8. カスタムパーツ
    if (Array.isArray(r.customParts) && r.customParts.length > 0) {
      this._drawCustomParts25D(ctx, r.customParts, yaw, pitch, t);
    }

    ctx.restore();
  }

  // --- 後ろ髪＆首に沿う繊細なウルフ襟足（重力連動） ---
  _drawBackHair(ctx, r, hair, hairDark, hairSub, lineCol, t) {
    const style = r.hairStyle || "wolf";
    const sw = this.springs.backHair.x; // ラジアン相当の重力しなり

    const grad = ctx.createLinearGradient(0, -250, 0, 290);
    grad.addColorStop(0, hairDark);
    grad.addColorStop(0.55, hair);
    grad.addColorStop(1, hairSub);

    ctx.fillStyle = grad;
    ctx.strokeStyle = lineCol;
    ctx.lineWidth = 3.0;
    ctx.lineJoin = "round";

    // 後頭部ベースシルエット
    ctx.beginPath();
    ctx.moveTo(-212, 24);
    ctx.bezierCurveTo(-240, -140, -162, -264, 0, -266);
    ctx.bezierCurveTo(162, -264, 240, -140, 212, 24);
    ctx.bezierCurveTo(192, 120, 118, 168, 0, 168);
    ctx.bezierCurveTo(-118, 168, -192, 120, -212, 24);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 襟足・長髪はそれぞれ付け根を軸に重力方向へしなる
    const swayPx = sw * 95;
    if (style === "long") {
      ctx.beginPath();
      ctx.moveTo(-202, 10);
      ctx.bezierCurveTo(-235, 175, -220 + swayPx * 0.7, 360, -165 + swayPx, 455);
      ctx.quadraticCurveTo(-75 + swayPx * 0.8, 435, swayPx * 0.9, 462);
      ctx.quadraticCurveTo(85 + swayPx * 0.8, 435, 165 + swayPx, 455);
      ctx.bezierCurveTo(220 + swayPx * 0.7, 360, 235, 175, 202, 10);
      ctx.closePath();
      ctx.fill(); ctx.stroke();
    } else if (style === "twintail") {
      [-1, 1].forEach((s) => {
        ctx.save();
        ctx.translate(s * 200, -72);
        ctx.rotate(s * 0.08 + sw * 0.85);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.bezierCurveTo(s * 112, 48, s * 130, 240, s * 64, 410);
        ctx.quadraticCurveTo(s * 32, 332, s * 18, 405);
        ctx.bezierCurveTo(-s * 12, 250, s * 12, 105, 0, 0);
        ctx.closePath();
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = r.outfitAccentColor || "#f472b6";
        ctx.beginPath(); ctx.ellipse(s * 6, 4, 22, 14, s * 0.4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.restore();
      });
    } else if (style === "ponytail") {
      ctx.save();
      ctx.translate(0, -140);
      ctx.rotate(sw * 0.9);
      ctx.beginPath();
      ctx.moveTo(-45, 0);
      ctx.bezierCurveTo(-125, 115, -115, 310, -36, 445);
      ctx.quadraticCurveTo(14, 382, 56, 440);
      ctx.bezierCurveTo(125, 305, 120, 115, 45, 0);
      ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.restore();
    } else if (style === "bob") {
      ctx.beginPath();
      ctx.moveTo(-210, 16);
      ctx.bezierCurveTo(-228, 140, -186 + swayPx * 0.35, 222, -104 + swayPx * 0.3, 222);
      ctx.quadraticCurveTo(0, 234, 104 + swayPx * 0.3, 222);
      ctx.bezierCurveTo(186 + swayPx * 0.35, 222, 228, 140, 210, 16);
      ctx.closePath();
      ctx.fill(); ctx.stroke();
    } else {
      // wolf / short / spiky：首筋に沿う自然でシャープな曲線襟足（左右対称の優雅な毛先）
      const tuftSpecs = style === "spiky"
        ? [
            { s: -1, x: -162, y: 86, len: 130, flare: -42 },
            { s: -1, x: -116, y: 128, len: 112, flare: -22 },
            { s:  1, x:  116, y: 128, len: 112, flare:  22 },
            { s:  1, x:  162, y: 86, len: 130, flare:  42 }
          ]
        : style === "short"
        ? [
            { s: -1, x: -145, y: 108, len: 86, flare: -18 },
            { s: -1, x: -96,  y: 138, len: 74, flare:  -8 },
            { s:  1, x:  96,  y: 138, len: 74, flare:   8 },
            { s:  1, x:  145, y: 108, len: 86, flare:  18 }
          ]
        : [ // wolf（3908.jpg準拠：首元を包む綺麗な外ハネ＆内巻きレイヤー）
            { s: -1, x: -166, y: 78,  len: 124, flare: -34 },
            { s: -1, x: -124, y: 118, len: 112, flare: -18 },
            { s: -1, x: -84,  y: 142, len: 86,  flare:   6 },
            { s:  1, x:  84,  y: 142, len: 86,  flare:  -6 },
            { s:  1, x:  124, y: 118, len: 112, flare:  18 },
            { s:  1, x:  166, y: 78,  len: 124, flare:  34 }
          ];

      tuftSpecs.forEach((tf, idx) => {
        ctx.save();
        ctx.translate(tf.x, tf.y);
        ctx.rotate(sw * (0.55 + (idx % 2) * 0.15));
        ctx.beginPath();
        ctx.moveTo(-tf.s * 24, -12);
        ctx.quadraticCurveTo(tf.flare * 0.45, tf.len * 0.58, tf.flare, tf.len);
        ctx.quadraticCurveTo(tf.s * 26 + tf.flare * 0.25, tf.len * 0.55, tf.s * 28, -4);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      });
    }
  }

  // --- 首・肩・衣装（繊細ライン＋揺れる紐） ---
  _drawBodyAndOutfit(ctx, r, skin, skinShadow, skinLine, out1, out1Dark, out1Light, outLine, yaw, t) {
    const out2 = r.outfitSecondaryColor || "#f4f5f8";
    const accent = r.outfitAccentColor || "#38bdf8";
    const innerCol = r.outfitInnerColor || "#2d3038";
    const cordAngle = this.springs.cord.x;

    // 1. 首（首関節 -118 よりさらに上まで長めに伸ばし、どんな角度でも絶対スキマが出ない）
    ctx.fillStyle = skin;
    ctx.strokeStyle = skinLine;
    ctx.lineWidth = 3.0;
    ctx.beginPath();
    ctx.moveTo(-46, -168);
    ctx.quadraticCurveTo(-42, -84, -60, -34);
    ctx.quadraticCurveTo(0, 22, 68, -32);
    ctx.quadraticCurveTo(42, -84, 46, -168);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // アゴの落ち影（顔の向きに連動して微妙にスライド）
    ctx.fillStyle = skinShadow;
    ctx.beginPath();
    ctx.moveTo(-52, -148);
    ctx.quadraticCurveTo(yaw * 14, -76, 52, -148);
    ctx.quadraticCurveTo(26 + yaw * 10, -86, yaw * 8, -70);
    ctx.quadraticCurveTo(-26 + yaw * 10, -86, -52, -148);
    ctx.closePath();
    ctx.fill();

    // 鎖骨の繊細なライン
    ctx.strokeStyle = rgba(skinShadow, 0.72);
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    [-1, 1].forEach((s) => {
      ctx.beginPath();
      ctx.moveTo(s * 18, -26);
      ctx.quadraticCurveTo(s * 48, -22, s * 76, -32);
      ctx.stroke();
    });

    const bodyGrad = ctx.createLinearGradient(0, -60, 0, 340);
    bodyGrad.addColorStop(0, out1Light);
    bodyGrad.addColorStop(0.45, out1);
    bodyGrad.addColorStop(1, out1Dark);

    // パーカー後ろフード
    if (r.outfitStyle === "hoodie") {
      ctx.fillStyle = out1Dark;
      ctx.strokeStyle = outLine;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(-175, -34);
      ctx.bezierCurveTo(-195, -90, -130, -115, -55, -95);
      ctx.quadraticCurveTo(0, -80, 55, -95);
      ctx.bezierCurveTo(130, -115, 195, -90, 175, -34);
      ctx.quadraticCurveTo(0, 12, -175, -34);
      ctx.closePath();
      ctx.fill(); ctx.stroke();
    }

    // なだらかな肩〜胴体シルエット
    ctx.fillStyle = bodyGrad;
    ctx.strokeStyle = outLine;
    ctx.lineWidth = 3.2;
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(-76, -44);
    ctx.bezierCurveTo(-142, -30, -238, 12, -268, 95);
    ctx.bezierCurveTo(-292, 168, -306, 265, -312, 360);
    ctx.lineTo(312, 360);
    ctx.bezierCurveTo(306, 265, 292, 168, 268, 95);
    ctx.bezierCurveTo(238, 12, 142, -30, 76, -44);
    ctx.quadraticCurveTo(0, 20, -76, -44);
    ctx.closePath();
    ctx.fill(); ctx.stroke();

    // 脇・袖シワ（繊細な線画）
    ctx.strokeStyle = outLine;
    ctx.lineWidth = 2.6;
    ctx.lineCap = "round";
    [-1, 1].forEach((s) => {
      ctx.beginPath();
      ctx.moveTo(s * 176, 134);
      ctx.quadraticCurveTo(s * 194, 225, s * 184, 345);
      ctx.stroke();

      ctx.strokeStyle = rgba(outLine, 0.45);
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(s * 165, 135);
      ctx.quadraticCurveTo(s * 125, 152, s * 98, 180);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(s * 192, 172);
      ctx.quadraticCurveTo(s * 228, 205, s * 245, 245);
      ctx.stroke();
      ctx.strokeStyle = outLine;
      ctx.lineWidth = 2.6;
    });

    if (r.outfitStyle === "hoodie") {
      // 黒インナー
      ctx.fillStyle = innerCol;
      ctx.strokeStyle = outLine;
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(-72, -44);
      ctx.quadraticCurveTo(0, -14, 72, -44);
      ctx.quadraticCurveTo(66, 8, 0, 24);
      ctx.quadraticCurveTo(-66, 8, -72, -44);
      ctx.closePath();
      ctx.fill(); ctx.stroke();

      // 立体フード襟
      ctx.fillStyle = out1;
      ctx.strokeStyle = outLine;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(-184, -24);
      ctx.bezierCurveTo(-190, -60, -134, -84, -76, -48);
      ctx.quadraticCurveTo(-50, -8, 0, 14);
      ctx.quadraticCurveTo(50, -8, 76, -48);
      ctx.bezierCurveTo(134, -84, 190, -60, 184, -24);
      ctx.bezierCurveTo(154, 22, 65, 52, 0, 48);
      ctx.bezierCurveTo(-65, 52, -154, 22, -184, -24);
      ctx.closePath();
      ctx.fill(); ctx.stroke();

      // フード下影
      ctx.fillStyle = rgba(out1Dark, 0.45);
      ctx.beginPath();
      ctx.moveTo(-172, -10);
      ctx.quadraticCurveTo(0, 74, 172, -10);
      ctx.quadraticCurveTo(0, 50, -172, -10);
      ctx.closePath();
      ctx.fill();

      // 重力振り子のパーカー紐
      [-1, 1].forEach((s) => {
        ctx.save();
        ctx.translate(s * 56 + yaw * 4, 24);
        ctx.rotate(cordAngle * 0.85 + s * 0.02);
        const len = 216;
        const bend = cordAngle * 28 - s * 10;
        ctx.strokeStyle = outLine;
        ctx.lineWidth = 12.0; ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(bend * 0.5, len * 0.5, bend, len); ctx.stroke();
        ctx.strokeStyle = out2;
        ctx.lineWidth = 7.6;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(bend * 0.5, len * 0.5, bend, len); ctx.stroke();
        ctx.strokeStyle = accent;
        ctx.lineWidth = 6.8;
        ctx.beginPath(); ctx.moveTo(bend * 0.9, len - 22); ctx.lineTo(bend, len); ctx.stroke();
        ctx.restore();
      });
    } else if (r.outfitStyle === "cyber_jacket") {
      ctx.fillStyle = out2;
      ctx.beginPath(); ctx.moveTo(-72, -36); ctx.lineTo(72, -36); ctx.lineTo(64, 350); ctx.lineTo(-64, 350); ctx.closePath(); ctx.fill();
      ctx.fillStyle = out1; ctx.strokeStyle = outLine; ctx.lineWidth = 3.2;
      [-1, 1].forEach((s) => {
        ctx.beginPath(); ctx.moveTo(s * 68, -46); ctx.lineTo(s * 116, -92); ctx.lineTo(s * 132, -16); ctx.lineTo(s * 74, 24); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.strokeStyle = accent; ctx.lineWidth = 4.5;
        ctx.beginPath(); ctx.moveTo(s * 74, 18); ctx.lineTo(s * 66, 345); ctx.stroke();
        ctx.strokeStyle = outLine; ctx.lineWidth = 3.2;
      });
    } else if (r.outfitStyle === "blazer") {
      ctx.fillStyle = out2;
      ctx.beginPath(); ctx.moveTo(-72, -40); ctx.lineTo(72, -40); ctx.lineTo(0, 145); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = accent;
      ctx.beginPath(); ctx.moveTo(-16, -12); ctx.lineTo(16, -12); ctx.lineTo(28, 130); ctx.lineTo(0, 165); ctx.lineTo(-28, 130); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = out1Light;
      [-1, 1].forEach((s) => {
        ctx.beginPath(); ctx.moveTo(s * 74, -42); ctx.lineTo(s * 124, 34); ctx.lineTo(s * 86, 56); ctx.lineTo(s * 96, 84); ctx.lineTo(0, 152); ctx.closePath(); ctx.fill(); ctx.stroke();
      });
    } else if (r.outfitStyle === "sailor") {
      ctx.fillStyle = out2;
      ctx.beginPath(); ctx.moveTo(-165, -24); ctx.lineTo(-142, 78); ctx.lineTo(0, 118); ctx.lineTo(142, 78); ctx.lineTo(165, -24); ctx.quadraticCurveTo(0, 32, -165, -24); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = accent; ctx.lineWidth = 5.5;
      ctx.beginPath(); ctx.moveTo(-134, 64); ctx.lineTo(0, 102); ctx.lineTo(134, 64); ctx.stroke();
      ctx.fillStyle = accent; ctx.strokeStyle = outLine; ctx.lineWidth = 3;
      [-1, 1].forEach((s) => { ctx.beginPath(); ctx.moveTo(0, 74); ctx.lineTo(s * 54, 48); ctx.lineTo(s * 48, 96); ctx.closePath(); ctx.fill(); ctx.stroke(); });
    }

    if (r.neckwear === "choker") {
      ctx.fillStyle = "#181822"; ctx.strokeStyle = outLine; ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.roundRect(-55, -108, 110, 20, 8); ctx.fill(); ctx.stroke();
      ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(0, -98, 7, 0, Math.PI * 2); ctx.fill();
    } else if (r.neckwear === "scarf") {
      ctx.fillStyle = accent; ctx.strokeStyle = outLine; ctx.lineWidth = 3.2;
      ctx.beginPath(); ctx.roundRect(-115, -72, 230, 66, 30); ctx.fill(); ctx.stroke();
    }
  }

  // --- 両耳＆重力振り子ピアス ---
  _drawEarsAndEarrings(ctx, r, skin, skinShadow, skinLine, yaw, pitch, t) {
    const eSwing = this.springs.earring.x;
    [-1, 1].forEach((s) => {
      const depthScale = clamp(1 - s * yaw * 0.42, 0.45, 1.15);
      const ex = s * 172 - yaw * 12;
      const ey = 28 + pitch * 5;

      ctx.save();
      ctx.translate(ex, ey);
      ctx.scale(depthScale, 1);

      ctx.fillStyle = skin; ctx.strokeStyle = skinLine; ctx.lineWidth = 3.0;
      ctx.beginPath();
      ctx.moveTo(0, -34);
      ctx.bezierCurveTo(s * 44, -40, s * 52, 16, s * 20, 50);
      ctx.quadraticCurveTo(s * 6, 60, -s * 6, 46);
      ctx.closePath();
      ctx.fill(); ctx.stroke();

      ctx.strokeStyle = skinShadow; ctx.lineWidth = 2.6; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(s * 12, -16); ctx.quadraticCurveTo(s * 28, 2, s * 14, 26); ctx.stroke();

      const eCol = r.earringColor || "#b91c1c";
      if (r.earring === "hollow_diamond") {
        ctx.fillStyle = "#18181f";
        ctx.beginPath(); ctx.arc(s * 13, 41, 4.8, 0, Math.PI * 2); ctx.fill();
        if (s === -1) {
          ctx.save();
          ctx.translate(s * 13, 47);
          ctx.rotate(eSwing);
          ctx.strokeStyle = "#2b0c12"; ctx.lineWidth = 9.5; ctx.lineJoin = "miter";
          ctx.beginPath(); ctx.moveTo(0, 5); ctx.lineTo(22, 36); ctx.lineTo(0, 67); ctx.lineTo(-22, 36); ctx.closePath(); ctx.stroke();
          ctx.strokeStyle = eCol; ctx.lineWidth = 5.2; ctx.stroke();
          ctx.restore();
        }
      } else if (r.earring === "diamond" || (r.earring === "diamond_left" && s === -1)) {
        ctx.save(); ctx.translate(s * 13, 47); ctx.rotate(eSwing);
        ctx.fillStyle = eCol; ctx.strokeStyle = skinLine; ctx.lineWidth = 2.6;
        ctx.beginPath(); ctx.moveTo(0, 4); ctx.lineTo(17, 29); ctx.lineTo(0, 54); ctx.lineTo(-17, 29); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.restore();
      } else if (r.earring === "ring") {
        ctx.strokeStyle = eCol; ctx.lineWidth = 4.5;
        ctx.beginPath(); ctx.arc(s * 13, 57, 15, 0, Math.PI * 2); ctx.stroke();
      } else if (r.earring === "cross" && s === -1) {
        ctx.save(); ctx.translate(s * 13, 47); ctx.rotate(eSwing);
        ctx.strokeStyle = eCol; ctx.lineWidth = 5.2;
        ctx.beginPath(); ctx.moveTo(0, 4); ctx.lineTo(0, 52); ctx.moveTo(-15, 22); ctx.lineTo(15, 22); ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
    });
  }

  // --- アニメ顔輪郭（アゴが常に首の真上に乗る3D変形） ---
  _drawFaceBase(ctx, r, skin, skinShadow, skinLine, yaw, pitch) {
    const chinX = yaw * 18;
    const chinY = 176 + pitch * 12;
    const cheekL = -166 + Math.max(0, yaw) * 26;
    const cheekR = 166 + Math.min(0, yaw) * 26;

    const grad = ctx.createRadialGradient(yaw * 14, -20, 20, 0, 20, 228);
    grad.addColorStop(0, shadeHex(skin, 0.04));
    grad.addColorStop(0.80, skin);
    grad.addColorStop(1, mixHex(skin, skinShadow, 0.42));

    ctx.fillStyle = grad; ctx.strokeStyle = skinLine; ctx.lineWidth = 3.0; ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(cheekL, -42);
    ctx.bezierCurveTo(cheekL - 8, -162, -108, -216, 0, -216);
    ctx.bezierCurveTo(108, -216, cheekR + 8, -162, cheekR, -42);
    ctx.bezierCurveTo(cheekR - 2, 52, cheekR * 0.62 + chinX * 0.3, 132, chinX, chinY);
    ctx.bezierCurveTo(cheekL * 0.62 + chinX * 0.3, 132, cheekL + 2, 52, cheekL, -42);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
  }

  // --- チーク＆ほっぺマーク ---
  _drawCheeksAndMarks(ctx, r, yaw) {
    const blush = r.blushColor || "#f89aa8";
    const alpha = this.expression === "shy" ? 0.64 : this.expression === "happy" ? 0.42 : 0.28;
    [-90, 90].forEach((bx) => {
      const g = ctx.createRadialGradient(bx, 56, 4, bx, 56, 50);
      g.addColorStop(0, rgba(blush, alpha));
      g.addColorStop(1, rgba(blush, 0));
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(bx, 56, 52, 32, 0, 0, Math.PI * 2); ctx.fill();
    });

    if (r.cheekMark === "exclamation4") {
      ctx.save();
      ctx.strokeStyle = "#3a2528"; ctx.fillStyle = "#3a2528";
      ctx.lineWidth = 3.4; ctx.lineCap = "round";
      for (let i = 0; i < 4; i++) {
        const lx = -100 + i * 12;
        const ly = 44 - i * 1.5;
        ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(lx + 2.2, ly + 21); ctx.stroke();
        ctx.beginPath(); ctx.arc(lx + 3.2, ly + 29, 2.0, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    } else if (r.cheekMark === "lines") {
      ctx.strokeStyle = "#d96b78"; ctx.lineWidth = 3.0; ctx.lineCap = "round";
      for (let i = 0; i < 4; i++) {
        const lx = -106 + i * 10.5;
        ctx.beginPath(); ctx.moveTo(lx + 4, 46); ctx.lineTo(lx - 3, 65); ctx.stroke();
      }
    } else if (r.cheekMark === "bandaid") {
      ctx.save(); ctx.translate(-84, 56); ctx.rotate(-0.18);
      ctx.fillStyle = "#f5d0a9"; ctx.strokeStyle = "#b88a5e"; ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.roundRect(-24, -9, 48, 18, 6); ctx.fill(); ctx.stroke();
      ctx.restore();
    } else if (r.cheekMark === "heart") {
      ctx.fillStyle = "#f43f5e"; ctx.font = "bold 24px sans-serif"; ctx.fillText("♥", -96, 64);
    } else if (r.cheekMark === "star") {
      ctx.fillStyle = "#fbbf24"; ctx.font = "bold 26px sans-serif"; ctx.fillText("★", -96, 64);
    }
  }

  // --- 3D遠近パース対応の高精細アニメ瞳 ---
  _drawEyesAndBrows(ctx, r, hair, yaw, t) {
    const c = this.curr;
    const eyeScale = Number(r.eyeSize || 1.0);
    const linerCol = r.eyelinerColor || "#1a1626";

    const drawOneEye = (baseCx, isLeft) => {
      const dir = isLeft ? -1 : 1;
      // 3D遠近補正：顔を向けた奥側の目がわずかに細く内側に寄る
      const perspX = clamp(1 - dir * yaw * 0.16, 0.80, 1.12);
      const cx = baseCx * (1 - dir * yaw * 0.08);
      const blink = clamp(isLeft ? c.blinkL : c.blinkR, 0, 1);
      const col = isLeft ? (r.eyeColorLeft || "#22c55e") : (r.eyeColorRight || "#22c55e");
      const darkCol = shadeHex(col, -0.58);
      const brightCol = shadeHex(col, 0.56);
      const gx = clamp(c.gazeX * 13, -13, 13);
      const gy = clamp(c.gazeY * 7.5, -7.5, 7.5);

      ctx.save();
      ctx.translate(cx, -8);
      ctx.scale(eyeScale * perspX, eyeScale);

      if (this.expression === "happy" || blink > 0.86) {
        ctx.strokeStyle = "#1c1726"; ctx.lineWidth = 5.6; ctx.lineCap = "round";
        ctx.beginPath();
        if (this.expression === "happy") ctx.arc(0, 8, 35, Math.PI * 1.12, Math.PI * 1.88);
        else { ctx.moveTo(-40, 4); ctx.quadraticCurveTo(0, 15, 40, 4); }
        ctx.stroke();
        ctx.restore();
        return;
      }

      const openY = Math.max(0.12, 1 - blink) * (this.expression === "smug" ? 0.66 : this.expression === "surprised" ? 1.14 : 1.0);
      const ew = 47;
      const eh = (r.eyeShape === "sharp" ? 28.5 : r.eyeShape === "cat" ? 30.5 : r.eyeShape === "droopy" ? 34 : 36) * openY;
      const tilt = r.eyeShape === "sharp" ? 6 : r.eyeShape === "cat" ? 10 : r.eyeShape === "droopy" ? -7 : 1;

      const eyePath = () => {
        ctx.beginPath();
        ctx.moveTo(-ew, 2 + dir * tilt * 0.5);
        ctx.bezierCurveTo(-ew * 0.55, -eh * 1.28, ew * 0.55, -eh * 1.28, ew, 2 - dir * tilt * 0.5);
        ctx.bezierCurveTo(ew * 0.55, eh * 1.15, -ew * 0.55, eh * 1.15, -ew, 2 + dir * tilt * 0.5);
        ctx.closePath();
      };

      eyePath(); ctx.fillStyle = "#ffffff"; ctx.fill();

      ctx.save();
      eyePath(); ctx.clip();

      const scGrad = ctx.createLinearGradient(0, -eh, 0, -eh + 25);
      scGrad.addColorStop(0, "rgba(130, 145, 180, 0.42)");
      scGrad.addColorStop(1, "rgba(130, 145, 180, 0)");
      ctx.fillStyle = scGrad; ctx.fillRect(-ew - 4, -eh - 10, ew * 2 + 8, 35);

      const ix = gx, iy = gy + 1, irx = 27, iry = 28;
      const irisGrad = ctx.createLinearGradient(ix, iy - iry, ix, iy + iry);
      irisGrad.addColorStop(0.0, darkCol);
      irisGrad.addColorStop(0.36, shadeHex(col, -0.14));
      irisGrad.addColorStop(0.72, col);
      irisGrad.addColorStop(1.0, brightCol);
      ctx.fillStyle = irisGrad;
      ctx.beginPath(); ctx.ellipse(ix, iy, irx, iry, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = darkCol; ctx.lineWidth = 3.0; ctx.stroke();

      ctx.save();
      ctx.globalCompositeOperation = "screen";
      const crescent = ctx.createRadialGradient(ix, iy + iry * 0.45, 2, ix, iy + iry * 0.42, irx * 0.78);
      crescent.addColorStop(0, brightCol); crescent.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = crescent;
      ctx.beginPath(); ctx.ellipse(ix, iy + iry * 0.44, irx * 0.74, iry * 0.42, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();

      ctx.fillStyle = "#101624";
      ctx.beginPath(); ctx.ellipse(ix, iy - 1, 10.2, 11.2, 0, 0, Math.PI * 2); ctx.fill();

      ctx.fillStyle = "#ffffff";
      if (r.eyeHighlightStyle === "cyber") {
        ctx.strokeStyle = "rgba(255,255,255,0.9)"; ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.arc(ix, iy, 16.5, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.arc(ix - 12, iy - 10, 5.2, 0, Math.PI * 2); ctx.fill();
      } else if (r.eyeHighlightStyle === "star") {
        this._drawFourPointStar(ctx, ix - 11, iy - 10, 8.5, "#ffffff");
        ctx.beginPath(); ctx.arc(ix + 11, iy + 10, 3.8, 0, Math.PI * 2); ctx.fill();
      } else if (r.eyeHighlightStyle === "heart") {
        ctx.font = "bold 16px sans-serif"; ctx.textAlign = "center"; ctx.fillText("♥", ix - 10, iy - 4);
      } else {
        ctx.beginPath(); ctx.ellipse(ix - 12, iy - 11, 7.0, 5.5, -0.35, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(ix + 11.5, iy + 9.5, 3.6, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 0.76;
        ctx.beginPath(); ctx.arc(ix + 9, iy - 11, 2.3, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
      }
      ctx.restore();

      // 上まつ毛
      ctx.fillStyle = "#191522";
      ctx.beginPath();
      ctx.moveTo(-ew - 3, 1 + dir * tilt * 0.5);
      ctx.bezierCurveTo(-ew * 0.55, -eh * 1.46, ew * 0.55, -eh * 1.46, ew + 3, 1 - dir * tilt * 0.5);
      ctx.bezierCurveTo(ew * 0.55, -eh * 1.04, -ew * 0.55, -eh * 1.04, -ew - 3, 1 + dir * tilt * 0.5);
      ctx.closePath(); ctx.fill();

      // 目尻の赤い跳ね上げアイライン
      const ox = dir < 0 ? -ew - 1 : ew + 1;
      const oy = 1 - tilt * 0.5;
      ctx.fillStyle = linerCol;
      ctx.beginPath();
      ctx.moveTo(ox - dir * 23, oy - 6.5);
      ctx.quadraticCurveTo(ox + dir * 2, oy - 2.5, ox + dir * 17, oy - 12);
      ctx.quadraticCurveTo(ox + dir * 5, oy + 5.5, ox - dir * 12, oy + 4.5);
      ctx.closePath(); ctx.fill();

      // 下まつ毛＆二重
      ctx.strokeStyle = rgba("#3a242c", 0.48); ctx.lineWidth = 2.2; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(-ew * 0.56, eh * 0.94); ctx.quadraticCurveTo(0, eh * 1.10, ew * 0.56, eh * 0.94); ctx.stroke();

      ctx.strokeStyle = rgba("#6b3f44", 0.50); ctx.lineWidth = 2.0;
      ctx.beginPath(); ctx.moveTo(-ew * 0.62, -eh * 1.38 - 5); ctx.quadraticCurveTo(0, -eh * 1.66 - 8, ew * 0.62, -eh * 1.38 - 5); ctx.stroke();
      ctx.restore();

      // 眉（瞬きや驚きで微妙に上下する）
      ctx.save();
      ctx.strokeStyle = shadeHex(hair, -0.25); ctx.lineWidth = 4.0; ctx.lineCap = "round";
      const browLift = blink * 4 - (this.expression === "surprised" ? 14 : 0);
      const browY = -54 + browLift;
      const browAng = this.expression === "angry" ? 13 * (isLeft ? 1 : -1) : this.expression === "shy" ? -8 * (isLeft ? 1 : -1) : 2 * (isLeft ? -1 : 1);
      ctx.beginPath();
      ctx.moveTo(cx - 36 * perspX, browY - browAng);
      ctx.quadraticCurveTo(cx, browY - 9, cx + 36 * perspX, browY + browAng);
      ctx.stroke();
      ctx.restore();
    };

    drawOneEye(-76, true);
    drawOneEye(76, false);
  }

  // --- 鼻＆口 ---
  _drawNoseAndMouth(ctx, r, skinLine, yaw) {
    ctx.strokeStyle = rgba(skinLine, 0.52); ctx.lineWidth = 2.2; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(1 + yaw * 3, 36); ctx.quadraticCurveTo(-2 + yaw * 3, 45, 2 + yaw * 3, 51); ctx.stroke();

    const open = clamp(this.curr.mouth, 0, 1);
    const smile = this.curr.smile;
    ctx.save();
    ctx.translate(yaw * 2, 102);
    ctx.strokeStyle = "#4d2a2f"; ctx.lineWidth = 3.2; ctx.lineCap = "round"; ctx.lineJoin = "round";

    if (open > 0.08) {
      const mw = 21 + open * 15 + smile * 6;
      const mh = 6 + open * 24;
      ctx.fillStyle = "#881f38";
      ctx.beginPath();
      ctx.moveTo(-mw, -3);
      ctx.quadraticCurveTo(0, -mh * 0.45, mw, -3);
      ctx.bezierCurveTo(mw * 0.85, mh * 1.15, -mw * 0.85, mh * 1.15, -mw, -3);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.save(); ctx.clip();
      ctx.fillStyle = "#f27488"; ctx.beginPath(); ctx.ellipse(0, mh * 0.72, mw * 0.68, mh * 0.48, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#ffffff"; ctx.fillRect(-mw * 0.65, -mh * 0.42, mw * 1.3, mh * 0.36);
      ctx.restore();
    } else {
      ctx.beginPath();
      if (this.expression === "angry") { ctx.moveTo(-21, 6); ctx.quadraticCurveTo(0, -7, 21, 6); }
      else if (this.expression === "surprised") { ctx.fillStyle = "#9f2240"; ctx.arc(0, 2, 9.5, 0, Math.PI * 2); ctx.fill(); }
      else if (r.mouthStyle === "cat") { ctx.moveTo(-25, -1); ctx.quadraticCurveTo(-12.5, 12, 0, 0); ctx.quadraticCurveTo(12.5, 12, 25, -1); }
      else if (r.mouthStyle === "cool") { ctx.moveTo(-21, 2); ctx.quadraticCurveTo(0, 5, 21, -2); }
      else {
        const curve = (this.expression === "happy" || this.expression === "smug" || r.mouthStyle === "smile" || smile > 0.35) ? 15 : 8.5;
        ctx.moveTo(-27, -2); ctx.quadraticCurveTo(0, curve, 27, -4);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  // --- サイド髪・もみあげ（付け根ピボット＋重力しなり） ---
  _drawSideHair(ctx, r, hair, hairDark, hairSub, lineCol, yaw, t) {
    const isLong = r.hairStyle === "long";
    const len = isLong ? 290 : r.hairStyle === "bob" ? 205 : 184;
    const sw = this.springs.sideHair.x;

    [-1, 1].forEach((s) => {
      const g = ctx.createLinearGradient(0, -180, 0, len);
      g.addColorStop(0, hair); g.addColorStop(0.7, hairDark); g.addColorStop(1, hairSub);

      ctx.save();
      ctx.translate(s * 162, -110);
      ctx.rotate(sw * 0.65);

      ctx.fillStyle = g; ctx.strokeStyle = lineCol; ctx.lineWidth = 3.0; ctx.lineJoin = "round";

      // 外側のサイドボリューム束（耳とピアスが見えるように自然に後方へ逃がす）
      ctx.beginPath();
      ctx.moveTo(-s * 16, -68);
      ctx.bezierCurveTo(s * 68, -2, s * 76, 118, s * 46, len + 72);
      ctx.quadraticCurveTo(s * 26, len + 25, s * 16, len + 86);
      ctx.bezierCurveTo(s * 10, 124, s * 2, 40, -s * 30, -40);
      ctx.closePath();
      ctx.fill(); ctx.stroke();

      // 頬に沿う繊細なもみあげ
      ctx.beginPath();
      ctx.moveTo(s * 2, 22);
      ctx.bezierCurveTo(s * 8, 112, -s * 12, 202, -s * 42, 252);
      ctx.bezierCurveTo(-s * 24, 184, -s * 20, 114, -s * 18, 28);
      ctx.closePath();
      ctx.fill(); ctx.stroke();

      ctx.restore();
    });
  }

  // --- 多層前髪＋額影＋自然で繊細な天使の輪ハイライト（数珠感完全解消） ---
  _drawFrontHairAndGloss(ctx, r, hair, hairDark, hairSub, lineCol, yaw, t) {
    const bangStyle = r.bangsStyle || "parted";
    const bangSway = this.springs.bangs.x * 42;
    const ahogeRot = this.springs.ahoge.x;

    const frontGrad = ctx.createLinearGradient(0, -268, 0, 40);
    frontGrad.addColorStop(0, shadeHex(hair, 0.08));
    frontGrad.addColorStop(0.55, hair);
    frontGrad.addColorStop(1, hairSub);

    const traceCrown = () => {
      ctx.beginPath();
      ctx.moveTo(-194, -46);
      ctx.bezierCurveTo(-224, -170, -134, -264, 0, -264);
      ctx.bezierCurveTo(134, -264, 224, -170, 194, -46);
      ctx.quadraticCurveTo(146, -110, 84, -130);
      ctx.quadraticCurveTo(0, -144, -84, -130);
      ctx.quadraticCurveTo(-146, -110, -194, -46);
      ctx.closePath();
    };

    // 1. 頭頂トップボリューム
    ctx.fillStyle = frontGrad; ctx.strokeStyle = lineCol; ctx.lineWidth = 3.2; ctx.lineJoin = "round";
    traceCrown();
    ctx.fill();

    // 2. 前髪毛束
    const strands = bangStyle === "straight"
      ? [
          { x0: -146, x1: -96, tx: -128, ty: -24 }, { x0: -100, x1: -50, tx: -76, ty: -28 },
          { x0: -54,  x1: -2,  tx: -28,  ty: -30 }, { x0: -4,   x1: 50,  tx: 24,  ty: -30 },
          { x0: 48,   x1: 100, tx: 76,   ty: -28 }, { x0: 96,   x1: 146, tx: 128, ty: -24 }
        ]
      : bangStyle === "side"
      ? [
          { x0: -160, x1: -94, tx: -156, ty: 24 }, { x0: -102, x1: -22, tx: -90, ty: 6 },
          { x0: -28,  x1: 60,  tx: -12,  ty: 14 }, { x0: 52,   x1: 130, tx: 70,  ty: -14 },
          { x0: 116,  x1: 172, tx: 162,  ty: 16 }
        ]
      : bangStyle === "asymmetric"
      ? [
          { x0: -162, x1: -100, tx: -154, ty: 34 }, { x0: -108, x1: -48, tx: -96, ty: -20 },
          { x0: -54,  x1: 24,   tx: 12,   ty: 24 }, { x0: 18,   x1: 96,  tx: 74,  ty: -24 },
          { x0: 90,   x1: 164,  tx: 156,  ty: 30 }
        ]
      : [
          { x0: -172, x1: -102, tx: -162, ty: 34 },
          { x0: -122, x1: -52,  tx: -112, ty: -2 },
          { x0: -68,  x1: 12,   tx: -16,  ty: 26 },
          { x0: -26,  x1: 48,   tx: 24,   ty: 18 },
          { x0: 36,   x1: 114,  tx: 102,  ty: -4 },
          { x0: 98,   x1: 172,  tx: 162,  ty: 34 }
        ];

    const traceStrand = (st, dx, dy) => {
      const mx = (st.x0 + st.x1) * 0.5;
      ctx.beginPath();
      ctx.moveTo(st.x0 + dx, -182 + dy);
      ctx.quadraticCurveTo(st.x0 * 0.85 + st.tx * 0.25 + dx + bangSway * 0.45, -88 + dy, st.tx + dx + bangSway, st.ty + dy);
      ctx.quadraticCurveTo(st.x1 * 0.82 + st.tx * 0.28 + dx + bangSway * 0.45, -82 + dy, st.x1 + dx, -178 + dy);
      ctx.quadraticCurveTo(mx + dx, -196 + dy, st.x0 + dx, -182 + dy);
      ctx.closePath();
    };

    // 額の落ち影
    ctx.save();
    ctx.fillStyle = "rgba(85, 65, 110, 0.14)";
    strands.forEach((st) => { traceStrand(st, 3, 13); ctx.fill(); });
    ctx.restore();

    // 前髪本体＋繊細線画
    ctx.fillStyle = frontGrad; ctx.strokeStyle = lineCol; ctx.lineWidth = 2.8;
    strands.forEach((st) => { traceStrand(st, 0, 0); ctx.fill(); ctx.stroke(); });

    // 頭頂の輪郭線
    traceCrown();
    ctx.strokeStyle = lineCol; ctx.lineWidth = 3.2; ctx.stroke();

    // 3. 自然でシャープなアニメ調天使の輪（頭頂シルエットの内側に厳密クリップ）
    if (r.hairGloss !== false) {
      ctx.save();
      traceCrown();
      ctx.clip();
      ctx.globalCompositeOperation = "screen";
      const hiCol = mixHex(hair, "#e0ecff", 0.72);
      const shiftX = -yaw * 16 + bangSway * 0.25;

      // 柔らかい広域ハイライト帯
      const bandGrad = ctx.createRadialGradient(shiftX, -152, 20, shiftX, -152, 165);
      bandGrad.addColorStop(0, rgba(hiCol, 0.34));
      bandGrad.addColorStop(0.55, rgba(hiCol, 0.14));
      bandGrad.addColorStop(1, rgba(hiCol, 0));
      ctx.fillStyle = bandGrad;
      ctx.beginPath(); ctx.ellipse(shiftX, -156, 165, 42, 0, 0, Math.PI * 2); ctx.fill();

      // 髪の流れに沿ったシャープな白い筋ハイライト（3908.jpg準拠のM字・斜め光沢）
      const streaks = [
        [-94, -148, -68, -166, -42, -144],
        [-38, -154, -8,  -176,  24, -150],
        [ 32, -152,  66, -172,  94, -142]
      ];
      streaks.forEach(([x0, y0, cx, cy, x1, y1]) => {
        ctx.fillStyle = rgba("#ffffff", 0.42);
        ctx.beginPath();
        ctx.moveTo(x0 + shiftX, y0);
        ctx.quadraticCurveTo(cx + shiftX, cy - 11, x1 + shiftX, y1);
        ctx.quadraticCurveTo(cx + shiftX, cy + 5, x0 + shiftX, y0 + 8);
        ctx.closePath();
        ctx.fill();
      });
      ctx.restore();
    }

    // 4. ぴょんと跳ねるアホ毛＆左上のハネ毛（独立ピボット回転）
    if (r.ahoge) {
      ctx.fillStyle = hair; ctx.strokeStyle = lineCol; ctx.lineWidth = 2.8;
      ctx.save();
      ctx.translate(-8, -256);
      ctx.rotate(ahogeRot * 0.55);
      ctx.beginPath();
      ctx.moveTo(-10, 2);
      ctx.bezierCurveTo(-48, -46, -110, -38, -138, 2);
      ctx.bezierCurveTo(-98, -20, -48, -18, 12, 4);
      ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.translate(-162, -180);
      ctx.rotate(ahogeRot * 0.35);
      ctx.beginPath();
      ctx.moveTo(4, -10);
      ctx.quadraticCurveTo(-58, -22, -88, 10);
      ctx.quadraticCurveTo(-44, 6, -10, 18);
      ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.restore();
    }
  }

  // --- メガネ ---
  _drawGlasses(ctx, r, yaw) {
    const col = r.glassesColor || "#cbd5e1";
    ctx.save(); ctx.translate(0, -6);
    if (r.glasses === "cyber_visor") {
      const vg = ctx.createLinearGradient(-146, -34, 146, 28);
      vg.addColorStop(0, rgba(col, 0.28)); vg.addColorStop(0.5, rgba(col, 0.54)); vg.addColorStop(1, rgba(col, 0.28));
      ctx.fillStyle = vg; ctx.strokeStyle = col; ctx.lineWidth = 3.5;
      ctx.beginPath(); ctx.roundRect(-144, -34, 288, 60, 18); ctx.fill(); ctx.stroke();
    } else {
      const isUnder = r.glasses === "underrim", isSq = r.glasses === "square";
      ctx.strokeStyle = col; ctx.lineWidth = 4.2;
      [-76, 76].forEach((gx) => {
        ctx.fillStyle = "rgba(224, 242, 254, 0.14)";
        ctx.beginPath();
        if (isSq) ctx.roundRect(gx - 50, -30, 100, 62, 10); else ctx.ellipse(gx, 2, 50, 34, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        if (isUnder) ctx.ellipse(gx, 2, 50, 34, 0, 0.08, Math.PI - 0.08);
        else if (isSq) ctx.roundRect(gx - 50, -30, 100, 62, 10);
        else ctx.ellipse(gx, 2, 50, 34, 0, 0, Math.PI * 2);
        ctx.stroke();
      });
      ctx.beginPath(); ctx.moveTo(-26, isUnder ? 2 : -4); ctx.quadraticCurveTo(0, isUnder ? -4 : -10, 26, isUnder ? 2 : -4); ctx.stroke();
    }
    ctx.restore();
  }

  // --- ヘッドアクセ ---
  _drawHeadwear(ctx, r, lineCol, t) {
    const col = r.headwearColor || "#38bdf8";
    const earSway = this.springs.ahoge.x * 0.28;
    ctx.save(); ctx.strokeStyle = lineCol; ctx.lineWidth = 3.2;
    if (r.headwear === "headphones") {
      ctx.strokeStyle = "#1e293b"; ctx.lineWidth = 16;
      ctx.beginPath(); ctx.arc(0, -10, 222, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
      [-1, 1].forEach((s) => {
        ctx.fillStyle = "#1e293b"; ctx.strokeStyle = lineCol; ctx.lineWidth = 3.0;
        ctx.beginPath(); ctx.roundRect(s * 204 - 22, -40, 44, 102, 18); ctx.fill(); ctx.stroke();
        ctx.strokeStyle = col; ctx.lineWidth = 4.5;
        ctx.beginPath(); ctx.roundRect(s * 204 - 9, -22, 18, 66, 9); ctx.stroke();
      });
    } else if (r.headwear === "cat_ears" || r.headwear === "fox_ears") {
      const h = r.headwear === "fox_ears" ? 128 : 92;
      [-1, 1].forEach((s) => {
        ctx.save(); ctx.translate(s * 122, -220); ctx.rotate(s * 0.25 + earSway);
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.moveTo(-40, 20); ctx.quadraticCurveTo(-8, -h, 0, -h); ctx.quadraticCurveTo(34, -h * 0.4, 44, 20); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = "#fda4af";
        ctx.beginPath(); ctx.moveTo(-20, 14); ctx.lineTo(0, -h * 0.66); ctx.lineTo(22, 14); ctx.closePath(); ctx.fill();
        ctx.restore();
      });
    } else if (r.headwear === "halo") {
      ctx.save(); ctx.translate(0, -306 + Math.sin(t * 2.4) * 5);
      ctx.shadowColor = col; ctx.shadowBlur = 16; ctx.strokeStyle = col; ctx.lineWidth = 9;
      ctx.beginPath(); ctx.ellipse(0, 0, 114, 26, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    } else if (r.headwear === "horns") {
      [-1, 1].forEach((s) => {
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.moveTo(s * 90, -224); ctx.quadraticCurveTo(s * 136, -278, s * 154, -318); ctx.quadraticCurveTo(s * 148, -242, s * 124, -212); ctx.closePath(); ctx.fill(); ctx.stroke();
      });
    } else if (r.headwear === "ribbon") {
      ctx.save(); ctx.translate(126, -210); ctx.rotate(0.32 + earSway);
      ctx.fillStyle = col;
      [-1, 1].forEach((s) => { ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(s * 52, -24); ctx.lineTo(s * 46, 24); ctx.closePath(); ctx.fill(); ctx.stroke(); });
      ctx.beginPath(); ctx.arc(0, 0, 11, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  _drawCustomParts25D(ctx, parts, yaw, pitch, t) {
    const sw = this.springs.sideHair.x * 40;
    parts.slice(0, 24).forEach((p) => {
      if (!p || typeof p !== "object") return;
      const pos = Array.isArray(p.pos) ? p.pos : [0, 0.5, 0];
      const scl = Array.isArray(p.scale) ? p.scale : [1, 1, 1];
      const rot = Array.isArray(p.rot) ? p.rot : [0, 0, 0];
      const px = (Number(pos[0]) || 0) * 380 + yaw * 20 + (p.sway ? sw : 0);
      const py = -(Number(pos[1]) - 0.36) * 380 + pitch * 14;
      const sx = clamp(Number(scl[0]) || 1, 0.1, 4) * 36;
      const sy = clamp(Number(scl[1]) || 1, 0.1, 4) * 36;

      ctx.save(); ctx.translate(px, py);
      ctx.rotate((Number(rot[2]) || 0) + (p.spin ? t * Number(p.spin) : 0));
      if (p.emissive) { ctx.shadowColor = p.color || "#38bdf8"; ctx.shadowBlur = 16; }
      ctx.fillStyle = p.color || "#38bdf8"; ctx.strokeStyle = shadeHex(p.color || "#38bdf8", -0.5); ctx.lineWidth = 2.6;
      if (p.shape === "box") { ctx.beginPath(); ctx.roundRect(-sx, -sy, sx * 2, sy * 2, 6); ctx.fill(); ctx.stroke(); }
      else if (p.shape === "cone") { ctx.beginPath(); ctx.moveTo(0, -sy * 1.4); ctx.lineTo(sx, sy); ctx.lineTo(-sx, sy); ctx.closePath(); ctx.fill(); ctx.stroke(); }
      else if (p.shape === "diamond" || p.shape === "octahedron") { ctx.beginPath(); ctx.moveTo(0, -sy * 1.3); ctx.lineTo(sx, 0); ctx.lineTo(0, sy * 1.3); ctx.lineTo(-sx, 0); ctx.closePath(); ctx.fill(); ctx.stroke(); }
      else if (p.shape === "torus" || p.shape === "ring") { ctx.strokeStyle = p.color || "#38bdf8"; ctx.lineWidth = 7; ctx.beginPath(); ctx.ellipse(0, 0, sx, sy, 0, 0, Math.PI * 2); ctx.stroke(); }
      else { ctx.beginPath(); ctx.ellipse(0, 0, sx, sy, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
      ctx.restore();
    });
  }

  _drawEffects(ctx, t) {
    const fx = this.effect || "none";
    if (fx === "none") return;
    ctx.save();
    if (fx === "sparkle") {
      [[-290, -220, 30], [300, -180, 36], [-250, 40, 20], [270, 20, 24]].forEach(([x, y, s], i) => {
        const sc = 0.76 + Math.sin(t * 3.2 + i * 1.5) * 0.26;
        const col = i % 2 === 0 ? "#ffffff" : "#fde047";
        ctx.shadowColor = col; ctx.shadowBlur = 12;
        this._drawFourPointStar(ctx, x, y + Math.sin(t * 1.8 + i) * 8, s * sc, col);
      });
    } else if (fx === "sweat") {
      const cyc = (t * 0.85) % 1;
      ctx.globalAlpha = 1 - cyc * 0.65;
      ctx.translate(185, -180 + cyc * 52);
      ctx.fillStyle = "#38bdf8"; ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 3.5;
      ctx.beginPath(); ctx.moveTo(0, -22); ctx.quadraticCurveTo(22, 12, 0, 24); ctx.quadraticCurveTo(-22, 12, 0, -22); ctx.fill(); ctx.stroke();
    } else if (fx === "anger") {
      const sc = 1 + Math.abs(Math.sin(t * 6.5)) * 0.14;
      ctx.translate(-185, -210); ctx.scale(sc, sc);
      ctx.strokeStyle = "#ef4444"; ctx.lineWidth = 7; ctx.lineCap = "round";
      [[-18, -18, 0, Math.PI * 0.5], [18, -18, Math.PI * 0.5, Math.PI], [18, 18, Math.PI, Math.PI * 1.5], [-18, 18, Math.PI * 1.5, Math.PI * 2]].forEach(([cx, cy, a1, a2]) => {
        ctx.beginPath(); ctx.arc(cx, cy, 13, a1, a2); ctx.stroke();
      });
    } else if (fx === "heart") {
      [[-245, -160], [250, -140], [200, -250]].forEach(([x, y], i) => {
        const cyc = (t * 0.45 + i * 0.33) % 1;
        ctx.globalAlpha = Math.sin(cyc * Math.PI);
        ctx.fillStyle = i % 2 === 0 ? "#fb7185" : "#f472b6"; ctx.font = "bold 44px sans-serif";
        ctx.fillText("♥", x, y - cyc * 80);
      });
    } else if (fx === "cyber_hud") {
      ctx.translate(250, -170); ctx.rotate(t * 1.0);
      ctx.strokeStyle = this.recipe.auraColor || "#38bdf8"; ctx.lineWidth = 3.5;
      ctx.setLineDash([16, 10]); ctx.beginPath(); ctx.arc(0, 0, 54, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]); ctx.beginPath(); ctx.arc(0, 0, 36, 0, Math.PI * 1.4); ctx.stroke();
    }
    ctx.restore();
  }
}
