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

export class DairiLive2DEngine {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.recipe = { ...DEFAULT_RECIPE };
    this.renderMode = "anime25d"; // "anime25d" | "photo25d"
    this.active = true;
    this.expression = "neutral";
    this.effect = this.recipe.effect || "sparkle";
    this.camPreset = "bust";
    this.autoBlink = true;
    this.demoTalk = false;

    // 原画イラスト2.5Dモード用状態
    this.photoImg = null;
    this.photoConfig = {
      enableBlink: true,
      enableMouth: true,
      eyeY: 0.405,
      eyeSpan: 0.115,
      eyeScale: 1.0,
      mouthY: 0.515,
      skinSample: "#ffefe6"
    };

    // トラッキング目標値と現在値
    this.target = { yaw: 0, pitch: 0, roll: 0, blinkL: 0, blinkR: 0, mouth: 0, smile: 0, gazeX: 0, gazeY: 0 };
    this.curr = { yaw: 0, pitch: 0, roll: 0, blinkL: 0, blinkR: 0, mouth: 0, smile: 0, gazeX: 0, gazeY: 0 };
    this.spring = { x: 0, vx: 0, y: 0, vy: 0 };
    this.camGoal = { scale: 1.0, offsetY: 0 };
    this.camCurr = { scale: 1.0, offsetY: 0 };

    this.blinkTimer = 2.4;
    this.lastTs = performance.now();
    this.elapsed = 0;

    // 浮遊パーティクル
    this.particles = Array.from({ length: 34 }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: 2 + Math.random() * 6,
      sp: 0.015 + Math.random() * 0.03,
      ph: Math.random() * Math.PI * 2
    }));

    this.resize();
    window.addEventListener("resize", () => this.resize());
    this._bindPointer();
    this._loop(performance.now());
  }

  setActive(flag) {
    this.active = Boolean(flag);
  }

  setRenderMode(mode) {
    this.renderMode = mode === "photo25d" ? "photo25d" : "anime25d";
  }

  setPhotoImage(img) {
    this.photoImg = img;
    if (img) this._samplePhotoSkin(img);
  }

  setPhotoConfig(cfg) {
    Object.assign(this.photoConfig, cfg);
  }

  _samplePhotoSkin(img) {
    try {
      const c = document.createElement("canvas");
      c.width = 64;
      c.height = 64;
      const ctx = c.getContext("2d");
      ctx.drawImage(img, 0, 0, 64, 64);
      const px = ctx.getImageData(32, 30, 1, 1).data;
      if (px[3] > 200) {
        this.photoConfig.skinSample = rgbToHex(px[0], px[1], px[2]);
      }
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
    this.dpr = dpr;
    this.viewW = w;
    this.viewH = h;
  }

  setRecipe(newRecipe) {
    this.recipe = { ...DEFAULT_RECIPE, ...newRecipe };
    if (!Array.isArray(this.recipe.customParts)) this.recipe.customParts = [];
    if (newRecipe && newRecipe.effect !== undefined) {
      this.effect = newRecipe.effect || "none";
    }
  }

  setExpression(expr) { this.expression = expr || "neutral"; }
  setEffect(fx) { this.effect = fx || "none"; this.recipe.effect = this.effect; }
  setTracking(data) { Object.assign(this.target, data); }

  setCameraPreset(preset) {
    this.camPreset = preset;
    if (preset === "closeup") this.camGoal = { scale: 1.38, offsetY: 92 };
    else if (preset === "upper") this.camGoal = { scale: 0.86, offsetY: -36 };
    else this.camGoal = { scale: 1.04, offsetY: 16 };
  }

  captureThumbnail(size = 192) {
    const tmp = document.createElement("canvas");
    tmp.width = size;
    tmp.height = size;
    const ctx = tmp.getContext("2d");
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    const side = Math.min(cw, ch);
    const sx = (cw - side) / 2;
    const sy = Math.max(0, (ch - side) * 0.25);
    ctx.drawImage(this.canvas, sx, sy, side, side, 0, 0, size, size);
    return tmp.toDataURL("image/jpeg", 0.82);
  }

  _bindPointer() {
    let dragging = false;
    const onMove = (x, y) => {
      const rect = this.canvas.getBoundingClientRect();
      const nx = clamp(((x - rect.left) / rect.width) * 2 - 1, -1, 1);
      const ny = clamp(((y - rect.top) / rect.height) * 2 - 1, -1, 1);
      this.target.yaw = nx * 0.72;
      this.target.pitch = ny * 0.52;
      this.target.roll = nx * 0.14;
      this.target.gazeX = nx;
      this.target.gazeY = ny;
    };
    this.canvas.addEventListener("pointerdown", (e) => {
      if (!this.active) return;
      dragging = true;
      onMove(e.clientX, e.clientY);
    });
    window.addEventListener("pointermove", (e) => { if (dragging && this.active) onMove(e.clientX, e.clientY); });
    window.addEventListener("pointerup", () => { dragging = false; });
  }

  _loop(ts) {
    requestAnimationFrame((t) => this._loop(t));
    const dt = Math.min(0.05, Math.max(0.004, (ts - this.lastTs) / 1000));
    this.lastTs = ts;
    if (!this.active) return;
    this.elapsed += dt;
    const t = this.elapsed;

    // 自動まばたき
    if (this.autoBlink) {
      this.blinkTimer -= dt;
      if (this.blinkTimer <= 0) {
        const phase = -this.blinkTimer / 0.15;
        if (phase < 1) {
          const v = Math.sin(phase * Math.PI);
          this.target.blinkL = v;
          this.target.blinkR = v;
        } else {
          this.target.blinkL = 0;
          this.target.blinkR = 0;
          this.blinkTimer = 2.1 + Math.random() * 3.1;
        }
      }
    }

    // しゃべるデモ
    if (this.demoTalk) {
      this.target.mouth = Math.max(0, Math.sin(t * 13) * 0.45 + Math.sin(t * 21) * 0.3 + 0.25);
    }

    const lerp = 1 - Math.exp(-14 * dt);
    const prevYaw = this.curr.yaw;
    const prevPitch = this.curr.pitch;
    for (const k of Object.keys(this.curr)) {
      this.curr[k] += (this.target[k] - this.curr[k]) * lerp;
    }

    const cLerp = 1 - Math.exp(-7 * dt);
    this.camCurr.scale += (this.camGoal.scale - this.camCurr.scale) * cLerp;
    this.camCurr.offsetY += (this.camGoal.offsetY - this.camCurr.offsetY) * cLerp;

    // 髪・ピアス・紐のバネ物理演算
    const yawVel = (this.curr.yaw - prevYaw) / dt;
    const pitchVel = (this.curr.pitch - prevPitch) / dt;
    this.spring.vx += (-yawVel * 14 - this.spring.x * 32 - this.spring.vx * 6.2) * dt;
    this.spring.x += this.spring.vx * dt;
    this.spring.vy += (-pitchVel * 10 - this.spring.y * 28 - this.spring.vy * 6.5) * dt;
    this.spring.y += this.spring.vy * dt;

    this._render(t);
  }

  _render(t) {
    const ctx = this.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;
    ctx.save();
    ctx.clearRect(0, 0, W, H);

    // 1. 背景レイヤー
    this._drawBackground(ctx, W, H, t);

    // 仮想1000x1000座標へフィット
    const baseScale = Math.min(W, H) / 1000 * this.camCurr.scale;
    ctx.save();
    ctx.translate(W * 0.5, H * 0.52 + this.camCurr.offsetY * (Math.min(W, H) / 1000));
    ctx.scale(baseScale, baseScale);

    if (this.renderMode === "photo25d" && this.photoImg) {
      this._drawPhoto25D(ctx, t);
    } else {
      this._drawAnime25DAvatar(ctx, t);
    }

    // 感情エフェクト
    this._drawEffects(ctx, t);
    ctx.restore();

    // 空気感ビネット＆微光オーバーレイ
    if (this.recipe.bgTheme !== "chroma_green") {
      const vig = ctx.createRadialGradient(W * 0.5, H * 0.45, Math.min(W, H) * 0.25, W * 0.5, H * 0.5, Math.max(W, H) * 0.72);
      vig.addColorStop(0, "rgba(255,255,255,0)");
      vig.addColorStop(1, this.recipe.bgTheme === "lavender_star" || this.recipe.bgTheme === "pastel" ? "rgba(120,100,190,0.12)" : "rgba(5,8,20,0.34)");
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, W, H);
    }

    ctx.restore();
  }

  // ===== 高精細スタジオ背景 =====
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

    const cx = W * 0.5 - this.curr.yaw * 18;
    const cy = H * 0.48 - this.curr.pitch * 14;
    const unit = Math.min(W, H);

    if (theme === "lavender_star") {
      // イラスト準拠の淡いラベンダー枠＋背後の白い大円＋白の4芒星
      ctx.save();
      ctx.strokeStyle = "rgba(255,255,255,0.68)";
      ctx.lineWidth = Math.max(4, unit * 0.018);
      ctx.strokeRect(unit * 0.04, unit * 0.04, W - unit * 0.08, H - unit * 0.08);

      ctx.fillStyle = "rgba(255,255,255,0.92)";
      ctx.beginPath();
      ctx.arc(cx, cy, unit * 0.40, 0, Math.PI * 2);
      ctx.fill();

      const stars = [
        [0.14, 0.24, 0.046], [0.83, 0.17, 0.056], [0.88, 0.27, 0.032],
        [0.10, 0.34, 0.022], [0.11, 0.65, 0.034], [0.89, 0.62, 0.026]
      ];
      stars.forEach(([sx, sy, sr], idx) => {
        const pulse = 0.88 + Math.sin(t * 2.5 + idx * 1.3) * 0.14;
        this._drawFourPointStar(ctx, W * sx - this.curr.yaw * 12, H * sy - this.curr.pitch * 10, unit * sr * pulse, "#ffffff");
      });
      ctx.restore();
    } else if (theme === "cyber") {
      ctx.save();
      ctx.strokeStyle = rgba(aura, 0.26);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, unit * 0.38, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = "rgba(168,85,247,0.22)";
      ctx.setLineDash([12, 10]);
      ctx.beginPath();
      ctx.arc(cx, cy, unit * 0.44, t * 0.2, t * 0.2 + Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      // 遠近グリッド
      ctx.strokeStyle = rgba(aura, 0.12);
      ctx.lineWidth = 1;
      for (let i = -6; i <= 6; i++) {
        ctx.beginPath();
        ctx.moveTo(W * 0.5 + i * unit * 0.08, H * 0.62);
        ctx.lineTo(W * 0.5 + i * unit * 0.24, H);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 浮遊ボケ玉パーティクル
    ctx.save();
    const pCol = (theme === "lavender_star" || theme === "pastel") ? "#ffffff" : aura;
    this.particles.forEach((p) => {
      const py = ((p.y - t * p.sp) % 1 + 1) % 1;
      const px = p.x + Math.sin(t * 0.8 + p.ph) * 0.015;
      const alpha = (0.22 + 0.35 * Math.sin(t * 2 + p.ph)) * (theme === "night" ? 1.1 : 0.75);
      const rad = p.r * (unit / 520);
      const g = ctx.createRadialGradient(px * W, py * H, 0, px * W, py * H, rad * 2.4);
      g.addColorStop(0, rgba(pCol, alpha));
      g.addColorStop(1, rgba(pCol, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px * W, py * H, rad * 2.4, 0, Math.PI * 2);
      ctx.fill();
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

  // ===== モード1：原画イラストそのまま 2.5D Live駆動 =====
  _drawPhoto25D(ctx, t) {
    const img = this.photoImg;
    const aspect = img.width / img.height;
    let dw = 920, dh = 920;
    if (aspect > 1) dh = dw / aspect;
    else dw = dh * aspect;

    const breath = Math.sin(t * 2.2) * 0.012;
    const talkBounce = this.curr.mouth * 10;
    const yaw = this.curr.yaw;
    const pitch = this.curr.pitch;
    const roll = this.curr.roll;

    ctx.save();
    // 擬似3D傾き＋遠近スキュー＋呼吸膨らみ
    ctx.translate(yaw * 24, pitch * 18 - talkBounce);
    ctx.rotate(roll * 0.55 + yaw * 0.07);
    ctx.transform(1 - Math.abs(yaw) * 0.07, pitch * 0.04, -yaw * 0.06, 1 + breath - Math.abs(pitch) * 0.04, 0, 0);

    // 柔らかいドロップシャドウ
    ctx.shadowColor = "rgba(15, 18, 38, 0.25)";
    ctx.shadowBlur = 28;
    ctx.shadowOffsetY = 12;

    // 細分化ストリップによる滑らかな立体曲率ワープ
    const strips = 18;
    const syStep = img.height / strips;
    const dyStep = dh / strips;
    for (let i = 0; i < strips; i++) {
      const u = i / strips; // 0(頭頂) -> 1(下端)
      const headWeight = Math.max(0, 1 - u * 1.35);
      const swayX = (this.spring.x * 1.15 * headWeight) + Math.sin(t * 2.4 + u * 3) * 1.5 * headWeight;
      const sxShift = yaw * 18 * headWeight;
      const scaleW = 1 + Math.sin(u * Math.PI) * breath * 1.2;
      const rowW = dw * scaleW;
      ctx.drawImage(
        img,
        0, i * syStep, img.width, syStep + 1,
        -rowW * 0.5 + swayX + sxShift, -dh * 0.5 + i * dyStep, rowW, dyStep + 1
      );
    }
    ctx.shadowColor = "transparent";

    // まばたき＆口パクの自然なオーバーレイ（任意ON/OFF＋位置微調整対応）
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
        ctx.beginPath();
        ctx.ellipse(0, 0, ew * 1.12, eh * 1.15 + 6, 0, 0, Math.PI * 2);
        ctx.fill();

        if (b > 0.55) {
          ctx.strokeStyle = rgba(lineCol, (b - 0.5) * 1.8);
          ctx.lineWidth = 4.5 * pc.eyeScale;
          ctx.lineCap = "round";
          ctx.beginPath();
          if (this.expression === "happy") {
            ctx.arc(0, 6, ew * 0.68, Math.PI * 1.15, Math.PI * 1.85);
          } else {
            ctx.moveTo(-ew * 0.72, 2);
            ctx.quadraticCurveTo(0, 12 * b, ew * 0.72, 2);
          }
          ctx.stroke();
        }
        ctx.restore();
      };
      drawPhotoLid(-1, this.curr.blinkL);
      drawPhotoLid(1, this.curr.blinkR);
    }

    if (pc.enableMouth && this.curr.mouth > 0.08) {
      const open = clamp(this.curr.mouth, 0, 1);
      const mx = yaw * 12;
      const my = -dh * 0.5 + dh * pc.mouthY + pitch * 10;
      const mw = dw * (0.028 + open * 0.026);
      const mh = dh * (0.008 + open * 0.036);
      ctx.save();
      ctx.translate(mx, my);
      ctx.fillStyle = "#7a1f34";
      ctx.strokeStyle = lineCol;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.ellipse(0, 0, mw, mh, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#f47286";
      ctx.beginPath();
      ctx.ellipse(0, mh * 0.42, mw * 0.6, mh * 0.38, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();
  }

  // ===== モード2：超高精細 2.5D Live2D風アニメ代理レンダリング =====
  _drawAnime25DAvatar(ctx, t) {
    const r = this.recipe;
    const yaw = this.curr.yaw;
    const pitch = this.curr.pitch;
    const roll = this.curr.roll;
    const sway = this.spring.x * 0.65;
    const breath = Math.sin(t * 2.2) * 5.5;
    const talkBounce = this.curr.mouth * 7.5;

    // 色トレス＆陰影パレット自動生成
    const outlineOn = r.outlineEnabled !== false;
    const skin = r.skinColor || "#ffefe6";
    const skinShadow = mixHex(skin, "#d98b8c", 0.24);
    const skinLine = outlineOn ? mixHex(skin, r.outlineColor || "#3d2228", 0.72) : "transparent";

    const hair = r.hairColor || "#252b48";
    const hairDark = shadeHex(hair, -0.34);
    const hairSub = r.hairSubColor || shadeHex(hair, 0.18);
    const hairLine = outlineOn ? shadeHex(hair, -0.62) : "transparent";

    const out1 = r.outfitPrimaryColor || "#93949c";
    const out1Dark = shadeHex(out1, -0.22);
    const out1Light = shadeHex(out1, 0.14);
    const outLine = outlineOn ? mixHex(out1, r.outlineColor || "#2b242c", 0.65) : "transparent";

    ctx.save();
    ctx.translate(0, 30 - breath - talkBounce);

    // ----- 1. 後ろ髪＆襟足レイヤー（頭の後ろ・逆視差で立体感） -----
    ctx.save();
    ctx.translate(yaw * 10 - yaw * 24, -100 + pitch * 8 - pitch * 14);
    ctx.rotate(roll * 0.7 + sway * 0.008);
    this._drawBackHair(ctx, r, hair, hairDark, hairSub, hairLine, sway, t);
    ctx.restore();

    // ----- 2. 体・肩・衣装レイヤー（自然な人間シルエット＋布のシワ線） -----
    ctx.save();
    ctx.translate(yaw * 10, 178 + pitch * 6 + breath * 0.35);
    ctx.rotate(roll * 0.22);
    ctx.scale(1 + Math.sin(t * 2.2) * 0.007, 1 - Math.sin(t * 2.2) * 0.006);
    this._drawBodyAndOutfit(ctx, r, skin, skinShadow, skinLine, out1, out1Dark, out1Light, outLine, sway, yaw, t);
    ctx.restore();

    // ----- 3. 頭部マスターグループ（顔・耳・ピアス・目・口・前髪） -----
    ctx.save();
    ctx.translate(yaw * 18, -110 + pitch * 14);
    ctx.rotate(roll * 0.75);

    // 3-1. 両耳＆ピアス（顔の奥行きに合わせて左右伸縮）
    this._drawEarsAndEarrings(ctx, r, skin, skinShadow, skinLine, yaw, pitch, sway, t);

    // 3-2. 繊細なアニメ顔輪郭（yaw/pitchで3Dパース変形）
    this._drawFaceBase(ctx, r, skin, skinShadow, skinLine, yaw, pitch);

    // 3-3. 顔パーツ（チーク・ほっぺマーク・目・眉・鼻・口）
    ctx.save();
    ctx.translate(yaw * 30, pitch * 22);
    this._drawCheeksAndMarks(ctx, r);
    this._drawEyesAndBrows(ctx, r, hair, t);
    this._drawNoseAndMouth(ctx, r, skinLine);
    ctx.restore();

    // 3-4. メガネ（目と前髪の間のレイヤー）
    if (r.glasses && r.glasses !== "none") {
      ctx.save();
      ctx.translate(yaw * 34, pitch * 24);
      this._drawGlasses(ctx, r);
      ctx.restore();
    }

    // 3-5. 顔周りのサイド髪・もみあげ
    ctx.save();
    ctx.translate(yaw * 22, pitch * 14);
    this._drawSideHair(ctx, r, hair, hairDark, hairSub, hairLine, yaw, sway, t);
    ctx.restore();

    // 3-6. 透け感のある多層前髪＋額への落ち影＋天使の輪ハイライト
    ctx.save();
    ctx.translate(yaw * 36, pitch * 20);
    this._drawFrontHairAndGloss(ctx, r, hair, hairDark, hairSub, hairLine, sway, t);
    ctx.restore();

    // 3-7. ヘッドアクセ（ヘッドホン・獣耳・天使リング等）
    if (r.headwear && r.headwear !== "none") {
      ctx.save();
      ctx.translate(yaw * 24, pitch * 16);
      this._drawHeadwear(ctx, r, hairLine, sway, t);
      ctx.restore();
    }

    // 3-8. 直貼りJSONのカスタムパーツ（任意追加小物）
    if (Array.isArray(r.customParts) && r.customParts.length > 0) {
      this._drawCustomParts25D(ctx, r.customParts, yaw, pitch, sway, t);
    }

    ctx.restore(); // 頭部終了
    ctx.restore(); // アバター終了
  }

  // --- 繊細な後ろ髪＆ウルフ襟足 ---
  _drawBackHair(ctx, r, hair, hairDark, hairSub, lineCol, sway, t) {
    const style = r.hairStyle || "wolf";
    const w = Math.sin(t * 2.4) * 3 + sway * 1.4;

    const grad = ctx.createLinearGradient(0, -240, 0, 320);
    grad.addColorStop(0, hairDark);
    grad.addColorStop(0.55, hair);
    grad.addColorStop(1, hairSub);

    ctx.fillStyle = grad;
    ctx.strokeStyle = lineCol;
    ctx.lineWidth = 4.2;
    ctx.lineJoin = "round";

    // 後頭部ベースシルエット（丸みのある美しい頭の形）
    ctx.beginPath();
    ctx.moveTo(-215, 35);
    ctx.bezierCurveTo(-245, -135, -165, -268, 0, -270);
    ctx.bezierCurveTo(165, -268, 245, -135, 215, 35);
    ctx.bezierCurveTo(195, 130, 120, 175, 0, 175);
    ctx.bezierCurveTo(-120, 175, -195, 130, -215, 35);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 髪型ごとの繊細な後ろ髪＆毛束
    if (style === "long") {
      ctx.beginPath();
      ctx.moveTo(-205, 10);
      ctx.bezierCurveTo(-250, 180, -240 + w, 390, -175 + w * 1.3, 470);
      ctx.quadraticCurveTo(-80 + w, 445, 0 + w, 475);
      ctx.quadraticCurveTo(90 + w, 445, 175 + w * 1.3, 470);
      ctx.bezierCurveTo(240 + w, 390, 250, 180, 205, 10);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (style === "twintail") {
      [-1, 1].forEach((s) => {
        ctx.save();
        ctx.translate(s * 205, -75);
        ctx.rotate(s * 0.08 + w * 0.008);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.bezierCurveTo(s * 120, 50, s * 140, 250, s * 70, 420);
        ctx.quadraticCurveTo(s * 35, 340, s * 22, 415);
        ctx.bezierCurveTo(-s * 15, 260, s * 10, 110, 0, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // リボン結び目
        ctx.fillStyle = r.outfitAccentColor || "#f472b6";
        ctx.beginPath();
        ctx.ellipse(s * 6, 4, 24, 15, s * 0.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      });
    } else if (style === "ponytail") {
      ctx.save();
      ctx.translate(0, -145);
      ctx.rotate(w * 0.01);
      ctx.beginPath();
      ctx.moveTo(-48, 0);
      ctx.bezierCurveTo(-135, 120, -125, 320, -40, 455);
      ctx.quadraticCurveTo(15, 390, 60, 450);
      ctx.bezierCurveTo(135, 310, 130, 120, 48, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    } else if (style === "bob") {
      ctx.beginPath();
      ctx.moveTo(-215, 20);
      ctx.bezierCurveTo(-235, 150, -195 + w * 0.5, 235, -110 + w * 0.4, 235);
      ctx.quadraticCurveTo(0, 248, 110 + w * 0.4, 235);
      ctx.bezierCurveTo(195 + w * 0.5, 235, 235, 150, 215, 20);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      // wolf / short / spiky（3908.jpg準拠のシャープで繊細な襟足ハネ毛束）
      const spikes = style === "spiky"
        ? [[-188, 70, -255, 175], [-148, 115, -185, 235], [-92, 138, -108, 250], [92, 138, 108, 250], [148, 115, 185, 235], [188, 70, 255, 175]]
        : style === "short"
        ? [[-165, 95, -192, 195], [-115, 135, -128, 222], [115, 135, 128, 222], [165, 95, 192, 195]]
        : [[-182, 85, -222, 195], [-142, 120, -168, 248], [-98, 145, -102, 255], [98, 145, 102, 255], [142, 120, 168, 248], [182, 85, 222, 195]];
      spikes.forEach(([x0, y0, tx, ty], idx) => {
        const dir = x0 < 0 ? -1 : 1;
        const sw = w * (0.6 + (idx % 2) * 0.4);
        ctx.beginPath();
        ctx.moveTo(x0 - dir * 24, y0);
        ctx.quadraticCurveTo(tx - dir * 6 + sw, (y0 + ty) * 0.55, tx + sw, ty);
        ctx.quadraticCurveTo(x0 + dir * 26 + sw * 0.4, (y0 + ty) * 0.62, x0 + dir * 32, y0 + 28);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      });
    }
  }

  // --- 自然な人間シルエットの首・肩・衣装（布のシワ＆アニメ影付き） ---
  _drawBodyAndOutfit(ctx, r, skin, skinShadow, skinLine, out1, out1Dark, out1Light, outLine, sway, yaw, t) {
    const out2 = r.outfitSecondaryColor || "#f4f5f8";
    const accent = r.outfitAccentColor || "#38bdf8";
    const innerCol = r.outfitInnerColor || "#2d3038";

    // 1. 首とデコルテ（滑らかな首筋＋顎の落ち影）
    ctx.fillStyle = skin;
    ctx.strokeStyle = skinLine;
    ctx.lineWidth = 3.8;
    ctx.beginPath();
    ctx.moveTo(-58, -148);
    ctx.quadraticCurveTo(-54, -75, -72, -32);
    ctx.quadraticCurveTo(0, 22, 72, -32);
    ctx.quadraticCurveTo(54, -75, 58, -148);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 首の落ち影（柔らかい三角アニメ影）
    ctx.fillStyle = skinShadow;
    ctx.beginPath();
    ctx.moveTo(-55, -135);
    ctx.quadraticCurveTo(0, -60, 55, -135);
    ctx.quadraticCurveTo(28, -82, 0, -66);
    ctx.quadraticCurveTo(-28, -82, -55, -135);
    ctx.closePath();
    ctx.fill();

    // 鎖骨の繊細なハイライト線
    ctx.strokeStyle = rgba(skinShadow, 0.7);
    ctx.lineWidth = 2.6;
    ctx.lineCap = "round";
    [-1, 1].forEach((s) => {
      ctx.beginPath();
      ctx.moveTo(s * 18, -26);
      ctx.quadraticCurveTo(s * 48, -22, s * 78, -32);
      ctx.stroke();
    });

    // 2. 衣装別ベース＆ディテール
    const bodyGrad = ctx.createLinearGradient(0, -60, 0, 340);
    bodyGrad.addColorStop(0, out1Light);
    bodyGrad.addColorStop(0.45, out1);
    bodyGrad.addColorStop(1, out1Dark);

    // パーカー後ろフード（首の後ろを立体的に包む）
    if (r.outfitStyle === "hoodie") {
      ctx.fillStyle = out1Dark;
      ctx.strokeStyle = outLine;
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.moveTo(-175, -35);
      ctx.bezierCurveTo(-195, -92, -130, -118, -55, -98);
      ctx.quadraticCurveTo(0, -82, 55, -98);
      ctx.bezierCurveTo(130, -118, 195, -92, 175, -35);
      ctx.quadraticCurveTo(0, 12, -175, -35);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // なだらかな肩〜胴体〜腕の連続シルエット（ボール感ゼロ！）
    ctx.fillStyle = bodyGrad;
    ctx.strokeStyle = outLine;
    ctx.lineWidth = 4.2;
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(-78, -44);
    ctx.bezierCurveTo(-142, -30, -238, 12, -268, 95);
    ctx.bezierCurveTo(-292, 168, -306, 265, -312, 360);
    ctx.lineTo(312, 360);
    ctx.bezierCurveTo(306, 265, 292, 168, 268, 95);
    ctx.bezierCurveTo(238, 12, 142, -30, 78, -44);
    ctx.quadraticCurveTo(0, 20, -78, -44);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 脇と袖の自然な境界線＋布のシワ影
    ctx.strokeStyle = outLine;
    ctx.lineWidth = 3.2;
    ctx.lineCap = "round";
    [-1, 1].forEach((s) => {
      // 脇のライン
      ctx.beginPath();
      ctx.moveTo(s * 176, 132);
      ctx.quadraticCurveTo(s * 194, 225, s * 184, 345);
      ctx.stroke();

      // 肩〜胸の自然なシワ線
      ctx.strokeStyle = rgba(outLine, 0.55);
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(s * 165, 135);
      ctx.quadraticCurveTo(s * 125, 152, s * 98, 180);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(s * 192, 172);
      ctx.quadraticCurveTo(s * 228, 205, s * 245, 245);
      ctx.stroke();
      ctx.strokeStyle = outLine;
      ctx.lineWidth = 3.2;
    });

    // 衣装ごとの繊細パーツ
    if (r.outfitStyle === "hoodie") {
      // 首元の濃いチャコール黒インナー
      ctx.fillStyle = innerCol;
      ctx.strokeStyle = outLine;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(-74, -44);
      ctx.quadraticCurveTo(0, -14, 74, -44);
      ctx.quadraticCurveTo(68, 8, 0, 24);
      ctx.quadraticCurveTo(-68, 8, -74, -44);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // 手前の立体フード襟折り返し（左右からふわっと重なる）
      ctx.fillStyle = out1;
      ctx.strokeStyle = outLine;
      ctx.lineWidth = 4.0;
      ctx.beginPath();
      ctx.moveTo(-185, -24);
      ctx.bezierCurveTo(-192, -62, -135, -86, -78, -50);
      ctx.quadraticCurveTo(-52, -10, 0, 14);
      ctx.quadraticCurveTo(52, -10, 78, -50);
      ctx.bezierCurveTo(135, -86, 192, -62, 185, -24);
      ctx.bezierCurveTo(155, 22, 65, 52, 0, 48);
      ctx.bezierCurveTo(-65, 52, -155, 22, -185, -24);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // フードの落ち影（服の上）
      ctx.fillStyle = rgba(out1Dark, 0.55);
      ctx.beginPath();
      ctx.moveTo(-175, -10);
      ctx.quadraticCurveTo(0, 76, 175, -10);
      ctx.quadraticCurveTo(0, 52, -175, -10);
      ctx.closePath();
      ctx.fill();

      // 白いパーカー紐（物理揺れ＋アグレット金具）
      [-1, 1].forEach((s) => {
        const cordSway = sway * 0.8 + Math.sin(t * 2.1 + s) * 2;
        const bx = s * 56 + yaw * 6;
        const by = 22;
        const ex = bx + s * 4 + cordSway;
        const ey = 238;
        ctx.strokeStyle = outLine;
        ctx.lineWidth = 13.5;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.quadraticCurveTo(bx + cordSway * 0.4, (by + ey) * 0.5, ex, ey);
        ctx.stroke();

        ctx.strokeStyle = out2;
        ctx.lineWidth = 8.5;
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.quadraticCurveTo(bx + cordSway * 0.4, (by + ey) * 0.5, ex, ey);
        ctx.stroke();

        // 先端の金具チップ
        ctx.strokeStyle = accent;
        ctx.lineWidth = 7.5;
        ctx.beginPath();
        ctx.moveTo(ex, ey - 22);
        ctx.lineTo(ex + cordSway * 0.08, ey);
        ctx.stroke();
      });
    } else if (r.outfitStyle === "cyber_jacket") {
      // インナー＆ネオンジップライン
      ctx.fillStyle = out2;
      ctx.beginPath();
      ctx.moveTo(-72, -36);
      ctx.lineTo(72, -36);
      ctx.lineTo(64, 350);
      ctx.lineTo(-64, 350);
      ctx.closePath();
      ctx.fill();
      // 立て襟
      ctx.fillStyle = out1;
      ctx.strokeStyle = outLine;
      ctx.lineWidth = 4;
      [-1, 1].forEach((s) => {
        ctx.beginPath();
        ctx.moveTo(s * 68, -46);
        ctx.lineTo(s * 116, -92);
        ctx.lineTo(s * 132, -16);
        ctx.lineTo(s * 74, 24);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // 発光ライン
        ctx.strokeStyle = accent;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(s * 74, 18);
        ctx.lineTo(s * 66, 345);
        ctx.stroke();
        ctx.strokeStyle = outLine;
        ctx.lineWidth = 4;
      });
    } else if (r.outfitStyle === "blazer") {
      // 白シャツ＆ラペル＆ネクタイ
      ctx.fillStyle = out2;
      ctx.beginPath();
      ctx.moveTo(-72, -40);
      ctx.lineTo(72, -40);
      ctx.lineTo(0, 145);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // ネクタイ
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.moveTo(-16, -12);
      ctx.lineTo(16, -12);
      ctx.lineTo(28, 130);
      ctx.lineTo(0, 165);
      ctx.lineTo(-28, 130);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // 襟
      ctx.fillStyle = out1Light;
      [-1, 1].forEach((s) => {
        ctx.beginPath();
        ctx.moveTo(s * 74, -42);
        ctx.lineTo(s * 124, 34);
        ctx.lineTo(s * 86, 56);
        ctx.lineTo(s * 96, 84);
        ctx.lineTo(0, 152);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      });
    } else if (r.outfitStyle === "sailor") {
      ctx.fillStyle = out2;
      ctx.beginPath();
      ctx.moveTo(-165, -24);
      ctx.lineTo(-142, 78);
      ctx.lineTo(0, 118);
      ctx.lineTo(142, 78);
      ctx.lineTo(165, -24);
      ctx.quadraticCurveTo(0, 32, -165, -24);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(-134, 64);
      ctx.lineTo(0, 102);
      ctx.lineTo(134, 64);
      ctx.stroke();
      // リボン
      ctx.fillStyle = accent;
      ctx.strokeStyle = outLine;
      ctx.lineWidth = 3.5;
      [-1, 1].forEach((s) => {
        ctx.beginPath();
        ctx.moveTo(0, 74);
        ctx.lineTo(s * 54, 48);
        ctx.lineTo(s * 48, 96);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      });
    }

    // 首元アクセ
    if (r.neckwear === "choker") {
      ctx.fillStyle = "#181822";
      ctx.strokeStyle = outLine;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(-58, -108, 116, 22, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(0, -97, 8, 0, Math.PI * 2);
      ctx.fill();
    } else if (r.neckwear === "scarf") {
      ctx.fillStyle = accent;
      ctx.strokeStyle = outLine;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.roundRect(-115, -72, 230, 68, 32);
      ctx.fill();
      ctx.stroke();
    }
  }

  // --- 両耳＆揺れるピアス（中抜き赤ダイヤ＋黒スタッド対応） ---
  _drawEarsAndEarrings(ctx, r, skin, skinShadow, skinLine, yaw, pitch, sway, t) {
    [-1, 1].forEach((s) => {
      const depthScale = clamp(1 - s * yaw * 0.35, 0.55, 1.15);
      const ex = s * 176 - yaw * 14;
      const ey = 28 + pitch * 6;

      ctx.save();
      ctx.translate(ex, ey);
      ctx.scale(depthScale, 1);

      // 耳のシルエット
      ctx.fillStyle = skin;
      ctx.strokeStyle = skinLine;
      ctx.lineWidth = 3.8;
      ctx.beginPath();
      ctx.moveTo(0, -34);
      ctx.bezierCurveTo(s * 46, -42, s * 54, 18, s * 22, 52);
      ctx.quadraticCurveTo(s * 6, 62, -s * 6, 48);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // 耳の内側影
      ctx.strokeStyle = skinShadow;
      ctx.lineWidth = 3.2;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(s * 12, -16);
      ctx.quadraticCurveTo(s * 30, 2, s * 14, 28);
      ctx.stroke();

      // ピアス
      const eCol = r.earringColor || "#b91c1c";
      const eSwing = (sway * 0.015) + Math.sin(t * 2.8) * 0.04;
      if (r.earring === "hollow_diamond") {
        // 両耳に黒スタッド
        ctx.fillStyle = "#18181f";
        ctx.beginPath();
        ctx.arc(s * 14, 42, 5.2, 0, Math.PI * 2);
        ctx.fill();
        // 向かって左耳（s === -1）に揺れる赤い中抜きひし形フレーム
        if (s === -1) {
          ctx.save();
          ctx.translate(s * 14, 48);
          ctx.rotate(eSwing);
          ctx.strokeStyle = "#2b0c12";
          ctx.lineWidth = 11;
          ctx.lineJoin = "miter";
          ctx.beginPath();
          ctx.moveTo(0, 6);
          ctx.lineTo(24, 38);
          ctx.lineTo(0, 70);
          ctx.lineTo(-24, 38);
          ctx.closePath();
          ctx.stroke();

          ctx.strokeStyle = eCol;
          ctx.lineWidth = 6;
          ctx.stroke();
          ctx.restore();
        }
      } else if (r.earring === "diamond" || (r.earring === "diamond_left" && s === -1)) {
        ctx.save();
        ctx.translate(s * 14, 48);
        ctx.rotate(eSwing);
        ctx.fillStyle = eCol;
        ctx.strokeStyle = skinLine;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(0, 4);
        ctx.lineTo(18, 30);
        ctx.lineTo(0, 56);
        ctx.lineTo(-18, 30);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      } else if (r.earring === "ring") {
        ctx.strokeStyle = eCol;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(s * 14, 58, 16, 0, Math.PI * 2);
        ctx.stroke();
      } else if (r.earring === "cross" && s === -1) {
        ctx.save();
        ctx.translate(s * 14, 48);
        ctx.rotate(eSwing);
        ctx.strokeStyle = eCol;
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(0, 4); ctx.lineTo(0, 54);
        ctx.moveTo(-16, 22); ctx.lineTo(16, 22);
        ctx.stroke();
        ctx.restore();
      }

      ctx.restore();
    });
  }

  // --- 美しいアニメ顔輪郭（3Dパース変形） ---
  _drawFaceBase(ctx, r, skin, skinShadow, skinLine, yaw, pitch) {
    const chinX = yaw * 26;
    const chinY = 178 + pitch * 16;
    const cheekL = -168 + Math.max(0, yaw) * 28;
    const cheekR = 168 + Math.min(0, yaw) * 28;

    const grad = ctx.createRadialGradient(yaw * 16, -20, 20, 0, 20, 230);
    grad.addColorStop(0, shadeHex(skin, 0.05));
    grad.addColorStop(0.78, skin);
    grad.addColorStop(1, mixHex(skin, skinShadow, 0.45));

    ctx.fillStyle = grad;
    ctx.strokeStyle = skinLine;
    ctx.lineWidth = 3.8;
    ctx.lineJoin = "round";

    ctx.beginPath();
    ctx.moveTo(cheekL, -42);
    ctx.bezierCurveTo(cheekL - 8, -165, -110, -218, 0, -218);
    ctx.bezierCurveTo(110, -218, cheekR + 8, -165, cheekR, -42);
    ctx.bezierCurveTo(cheekR - 2, 54, cheekR * 0.62 + chinX * 0.3, 134, chinX, chinY);
    ctx.bezierCurveTo(cheekL * 0.62 + chinX * 0.3, 134, cheekL + 2, 54, cheekL, -42);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // --- チーク＆ほっぺマーク（!!!! 対応） ---
  _drawCheeksAndMarks(ctx, r) {
    const blush = r.blushColor || "#f89aa8";
    const alpha = this.expression === "shy" ? 0.66 : this.expression === "happy" ? 0.45 : 0.30;
    [-92, 92].forEach((bx) => {
      const g = ctx.createRadialGradient(bx, 56, 4, bx, 56, 52);
      g.addColorStop(0, rgba(blush, alpha));
      g.addColorStop(1, rgba(blush, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(bx, 56, 54, 34, 0, 0, Math.PI * 2);
      ctx.fill();
    });

    if (r.cheekMark === "exclamation4") {
      ctx.save();
      ctx.strokeStyle = "#3a2528";
      ctx.fillStyle = "#3a2528";
      ctx.lineWidth = 3.8;
      ctx.lineCap = "round";
      for (let i = 0; i < 4; i++) {
        const lx = -102 + i * 12.5;
        const ly = 44 - i * 1.6;
        ctx.beginPath();
        ctx.moveTo(lx, ly);
        ctx.lineTo(lx + 2.5, ly + 22);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(lx + 3.5, ly + 30.5, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    } else if (r.cheekMark === "lines") {
      ctx.strokeStyle = "#d96b78";
      ctx.lineWidth = 3.4;
      ctx.lineCap = "round";
      for (let i = 0; i < 4; i++) {
        const lx = -108 + i * 11;
        ctx.beginPath();
        ctx.moveTo(lx + 4, 46);
        ctx.lineTo(lx - 3, 66);
        ctx.stroke();
      }
    } else if (r.cheekMark === "bandaid") {
      ctx.save();
      ctx.translate(-86, 56);
      ctx.rotate(-0.18);
      ctx.fillStyle = "#f5d0a9";
      ctx.strokeStyle = "#b88a5e";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.roundRect(-24, -9, 48, 18, 6);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    } else if (r.cheekMark === "heart") {
      ctx.fillStyle = "#f43f5e";
      ctx.font = "bold 24px sans-serif";
      ctx.fillText("♥", -98, 64);
    } else if (r.cheekMark === "star") {
      ctx.fillStyle = "#fbbf24";
      ctx.font = "bold 26px sans-serif";
      ctx.fillText("★", -98, 64);
    }
  }

  // --- 超高精細アニメの瞳＆赤い跳ね上げ目尻アイライン ---
  _drawEyesAndBrows(ctx, r, hair, t) {
    const c = this.curr;
    const eyeScale = Number(r.eyeSize || 1.0);
    const linerCol = r.eyelinerColor || "#1a1626";

    const drawOneEye = (cx, isLeft) => {
      const dir = isLeft ? -1 : 1; // -1:左(画面左), 1:右(画面右)
      const blink = clamp(isLeft ? c.blinkL : c.blinkR, 0, 1);
      const col = isLeft ? (r.eyeColorLeft || "#22c55e") : (r.eyeColorRight || "#22c55e");
      const darkCol = shadeHex(col, -0.58);
      const brightCol = shadeHex(col, 0.56);
      const gx = clamp(c.gazeX * 14, -14, 14);
      const gy = clamp(c.gazeY * 8, -8, 8);

      ctx.save();
      ctx.translate(cx, -8);
      ctx.scale(eyeScale, eyeScale);

      // 笑顔閉眼 / 完全瞬き
      if (this.expression === "happy" || blink > 0.84) {
        ctx.strokeStyle = "#1c1726";
        ctx.lineWidth = 6.5;
        ctx.lineCap = "round";
        ctx.beginPath();
        if (this.expression === "happy") {
          ctx.arc(0, 8, 36, Math.PI * 1.12, Math.PI * 1.88);
        } else {
          ctx.moveTo(-42, 4);
          ctx.quadraticCurveTo(0, 16, 42, 4);
        }
        ctx.stroke();
        ctx.restore();
        return;
      }

      const openY = Math.max(0.14, 1 - blink) * (this.expression === "smug" ? 0.66 : this.expression === "surprised" ? 1.14 : 1.0);
      const ew = 48;
      const eh = (r.eyeShape === "sharp" ? 29 : r.eyeShape === "cat" ? 31 : r.eyeShape === "droopy" ? 35 : 37) * openY;
      const tilt = r.eyeShape === "sharp" ? 6 : r.eyeShape === "cat" ? 10 : r.eyeShape === "droopy" ? -7 : 1;

      // 白目の繊細なアーモンド形クリッピングパス
      const eyePath = () => {
        ctx.beginPath();
        ctx.moveTo(-ew, 2 + dir * tilt * 0.5);
        ctx.bezierCurveTo(-ew * 0.55, -eh * 1.28, ew * 0.55, -eh * 1.28, ew, 2 - dir * tilt * 0.5);
        ctx.bezierCurveTo(ew * 0.55, eh * 1.15, -ew * 0.55, eh * 1.15, -ew, 2 + dir * tilt * 0.5);
        ctx.closePath();
      };

      // 白目ベース
      eyePath();
      ctx.fillStyle = "#ffffff";
      ctx.fill();

      // 目の内部描画（クリップ）
      ctx.save();
      eyePath();
      ctx.clip();

      // 白目上部の柔らかい影（乗算風）
      const scGrad = ctx.createLinearGradient(0, -eh, 0, -eh + 26);
      scGrad.addColorStop(0, "rgba(130, 145, 180, 0.42)");
      scGrad.addColorStop(1, "rgba(130, 145, 180, 0)");
      ctx.fillStyle = scGrad;
      ctx.fillRect(-ew - 4, -eh - 10, ew * 2 + 8, 36);

      // 虹彩（多層アニメ塗り）
      const ix = gx;
      const iy = gy + 1;
      const irx = 27.5;
      const iry = 28.5;

      const irisGrad = ctx.createLinearGradient(ix, iy - iry, ix, iy + iry);
      irisGrad.addColorStop(0.0, darkCol);
      irisGrad.addColorStop(0.36, shadeHex(col, -0.14));
      irisGrad.addColorStop(0.72, col);
      irisGrad.addColorStop(1.0, brightCol);
      ctx.fillStyle = irisGrad;
      ctx.beginPath();
      ctx.ellipse(ix, iy, irx, iry, 0, 0, Math.PI * 2);
      ctx.fill();

      // 虹彩外周の濃い縁取り
      ctx.strokeStyle = darkCol;
      ctx.lineWidth = 3.2;
      ctx.stroke();

      // 虹彩下部の透き通る三日月発光
      ctx.save();
      ctx.globalCompositeOperation = "screen";
      const crescent = ctx.createRadialGradient(ix, iy + iry * 0.45, 2, ix, iy + iry * 0.42, irx * 0.78);
      crescent.addColorStop(0, brightCol);
      crescent.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = crescent;
      ctx.beginPath();
      ctx.ellipse(ix, iy + iry * 0.44, irx * 0.74, iry * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // 瞳孔（中心＋微細光輪）
      ctx.fillStyle = "#101624";
      ctx.beginPath();
      ctx.ellipse(ix, iy - 1, 10.5, 11.5, 0, 0, Math.PI * 2);
      ctx.fill();

      // ハイライト
      ctx.fillStyle = "#ffffff";
      if (r.eyeHighlightStyle === "cyber") {
        ctx.strokeStyle = "rgba(255,255,255,0.9)";
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(ix, iy, 17, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(ix - 12, iy - 10, 5.5, 0, Math.PI * 2);
        ctx.fill();
      } else if (r.eyeHighlightStyle === "star") {
        this._drawFourPointStar(ctx, ix - 11, iy - 10, 9, "#ffffff");
        ctx.beginPath(); ctx.arc(ix + 11, iy + 10, 4, 0, Math.PI * 2); ctx.fill();
      } else if (r.eyeHighlightStyle === "heart") {
        ctx.font = "bold 17px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("♥", ix - 10, iy - 4);
      } else {
        ctx.beginPath(); ctx.ellipse(ix - 12, iy - 11, 7.2, 5.8, -0.35, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(ix + 12, iy + 10, 3.8, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 0.78;
        ctx.beginPath(); ctx.arc(ix + 9, iy - 11, 2.5, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
      }

      ctx.restore(); // クリップ解除

      // 上まつ毛（太さに強弱のある繊細なアニメライン）
      ctx.fillStyle = "#191522";
      ctx.beginPath();
      ctx.moveTo(-ew - 4, 1 + dir * tilt * 0.5);
      ctx.bezierCurveTo(-ew * 0.55, -eh * 1.48, ew * 0.55, -eh * 1.48, ew + 4, 1 - dir * tilt * 0.5);
      ctx.bezierCurveTo(ew * 0.55, -eh * 1.04, -ew * 0.55, -eh * 1.04, -ew - 4, 1 + dir * tilt * 0.5);
      ctx.closePath();
      ctx.fill();

      // 目尻の赤い跳ね上げアイライン（3908.jpg最大の色気ポイント！）
      const ox = dir < 0 ? -ew - 1 : ew + 1;
      const oy = 1 - tilt * 0.5;
      ctx.fillStyle = linerCol;
      ctx.beginPath();
      ctx.moveTo(ox - dir * 24, oy - 7);
      ctx.quadraticCurveTo(ox + dir * 2, oy - 3, ox + dir * 18, oy - 13);
      ctx.quadraticCurveTo(ox + dir * 6, oy + 6, ox - dir * 12, oy + 5);
      ctx.closePath();
      ctx.fill();

      // 下まつ毛の繊細なライン＋目尻の極細ライン
      ctx.strokeStyle = rgba("#3a242c", 0.52);
      ctx.lineWidth = 2.4;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(-ew * 0.58, eh * 0.94);
      ctx.quadraticCurveTo(0, eh * 1.12, ew * 0.58, eh * 0.94);
      ctx.stroke();

      // 二重まぶたの極細ライン
      ctx.strokeStyle = rgba("#6b3f44", 0.55);
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(-ew * 0.65, -eh * 1.38 - 6);
      ctx.quadraticCurveTo(0, -eh * 1.68 - 9, ew * 0.65, -eh * 1.38 - 6);
      ctx.stroke();

      ctx.restore();

      // 繊細な眉
      ctx.save();
      ctx.strokeStyle = shadeHex(hair, -0.25);
      ctx.lineWidth = 4.6;
      ctx.lineCap = "round";
      const browY = this.expression === "surprised" ? -68 : -54;
      const browAng = this.expression === "angry" ? 14 * (isLeft ? 1 : -1) : this.expression === "shy" ? -9 * (isLeft ? 1 : -1) : 2 * (isLeft ? -1 : 1);
      ctx.beginPath();
      ctx.moveTo(cx - 38, browY - browAng);
      ctx.quadraticCurveTo(cx, browY - 10, cx + 38, browY + browAng);
      ctx.stroke();
      ctx.restore();
    };

    drawOneEye(-78, true);
    drawOneEye(78, false);
  }

  // --- 繊細な鼻＆アニメ口（リップシンク） ---
  _drawNoseAndMouth(ctx, r, skinLine) {
    // 鼻（3908.jpg準拠の繊細な一筆影）
    ctx.strokeStyle = rgba(skinLine, 0.55);
    ctx.lineWidth = 2.4;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(1, 36);
    ctx.quadraticCurveTo(-2, 46, 2, 52);
    ctx.stroke();

    const open = clamp(this.curr.mouth, 0, 1);
    const smile = this.curr.smile;
    ctx.save();
    ctx.translate(0, 102);
    ctx.strokeStyle = "#4d2a2f";
    ctx.lineWidth = 3.6;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    if (open > 0.08) {
      const mw = 22 + open * 16 + smile * 7;
      const mh = 7 + open * 26;
      ctx.fillStyle = "#881f38";
      ctx.beginPath();
      ctx.moveTo(-mw, -3);
      ctx.quadraticCurveTo(0, -mh * 0.45, mw, -3);
      ctx.bezierCurveTo(mw * 0.85, mh * 1.15, -mw * 0.85, mh * 1.15, -mw, -3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // 舌
      ctx.save();
      ctx.clip();
      ctx.fillStyle = "#f27488";
      ctx.beginPath();
      ctx.ellipse(0, mh * 0.72, mw * 0.68, mh * 0.48, 0, 0, Math.PI * 2);
      ctx.fill();
      // 上歯
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(-mw * 0.65, -mh * 0.42, mw * 1.3, mh * 0.36);
      ctx.restore();
    } else {
      ctx.beginPath();
      if (this.expression === "angry") {
        ctx.moveTo(-22, 6);
        ctx.quadraticCurveTo(0, -7, 22, 6);
      } else if (this.expression === "surprised") {
        ctx.fillStyle = "#9f2240";
        ctx.arc(0, 2, 10, 0, Math.PI * 2);
        ctx.fill();
      } else if (r.mouthStyle === "cat") {
        ctx.moveTo(-26, -1);
        ctx.quadraticCurveTo(-13, 13, 0, 0);
        ctx.quadraticCurveTo(13, 13, 26, -1);
      } else if (r.mouthStyle === "cool") {
        ctx.moveTo(-22, 2);
        ctx.quadraticCurveTo(0, 5, 22, -2);
      } else {
        // 3908.jpg準拠の自然で優しい微笑み（途切れハイライト風）
        const curve = (this.expression === "happy" || this.expression === "smug" || r.mouthStyle === "smile" || smile > 0.35) ? 16 : 9;
        ctx.moveTo(-28, -2);
        ctx.quadraticCurveTo(0, curve, 28, -4);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  // --- 顔周りのサイド髪・もみあげ（繊細な2層毛束） ---
  _drawSideHair(ctx, r, hair, hairDark, hairSub, lineCol, yaw, sway, t) {
    const isLong = r.hairStyle === "long";
    const len = isLong ? 300 : r.hairStyle === "bob" ? 215 : 195;

    [-1, 1].forEach((s) => {
      const w = sway * 1.1 + Math.sin(t * 2.3 + s) * 2.5;
      const g = ctx.createLinearGradient(0, -180, 0, len);
      g.addColorStop(0, hair);
      g.addColorStop(0.7, hairDark);
      g.addColorStop(1, hairSub);

      ctx.fillStyle = g;
      ctx.strokeStyle = lineCol;
      ctx.lineWidth = 3.8;
      ctx.lineJoin = "round";

      // 外側のサイドボリューム束
      ctx.beginPath();
      ctx.moveTo(s * 145, -182);
      ctx.bezierCurveTo(s * 238, -110, s * 245, 25, s * 212 + w, len * 0.72);
      ctx.quadraticCurveTo(s * 188 + w * 0.7, len * 0.45, s * 176 + w * 0.9, len * 0.88);
      ctx.bezierCurveTo(s * 160, 42, s * 158, -50, s * 126, -152);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // 頬に沿う繊細なもみあげ（内側にすっと尖る）
      ctx.beginPath();
      ctx.moveTo(s * 165, -75);
      ctx.bezierCurveTo(s * 172, 18, s * 152 + w * 0.6, 118, s * 116 + w * 0.8, 168);
      ctx.bezierCurveTo(s * 136 + w * 0.4, 96, s * 140, 22, s * 142, -70);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    });
  }

  // --- 透け感のある多層前髪＋額への落ち影＋白い天使の輪 ---
  _drawFrontHairAndGloss(ctx, r, hair, hairDark, hairSub, lineCol, sway, t) {
    const bangStyle = r.bangsStyle || "parted";
    const w = sway * 0.7 + Math.sin(t * 2.5) * 1.8;

    const frontGrad = ctx.createLinearGradient(0, -268, 0, 45);
    frontGrad.addColorStop(0, shadeHex(hair, 0.06));
    frontGrad.addColorStop(0.55, hair);
    frontGrad.addColorStop(1, hairSub);

    // 1. 頭頂〜こめかみの滑らかなトップボリューム
    ctx.fillStyle = frontGrad;
    ctx.strokeStyle = lineCol;
    ctx.lineWidth = 4.0;
    ctx.lineJoin = "round";

    ctx.beginPath();
    ctx.moveTo(-195, -45);
    ctx.bezierCurveTo(-228, -172, -135, -266, 0, -266);
    ctx.bezierCurveTo(135, -266, 228, -172, 195, -45);
    ctx.quadraticCurveTo(148, -112, 85, -132);
    ctx.quadraticCurveTo(0, -148, -85, -132);
    ctx.quadraticCurveTo(-148, -112, -195, -45);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 2. 前髪毛束パスの定義（目が隠れず繊細に透けて見える配置！）
    const strands = bangStyle === "straight"
      ? [
          { x0: -148, x1: -98, tx: -130, ty: -22 },
          { x0: -102, x1: -50, tx: -78,  ty: -26 },
          { x0: -54,  x1: -2,  tx: -28,  ty: -28 },
          { x0: -4,   x1: 50,  tx: 24,   ty: -28 },
          { x0: 48,   x1: 102, tx: 76,   ty: -26 },
          { x0: 98,   x1: 148, tx: 130,  ty: -22 }
        ]
      : bangStyle === "side"
      ? [
          { x0: -162, x1: -95, tx: -158, ty: 26 },
          { x0: -104, x1: -22, tx: -92,  ty: 8 },
          { x0: -28,  x1: 62,  tx: -12,  ty: 16 },
          { x0: 54,   x1: 132, tx: 72,   ty: -12 },
          { x0: 118,  x1: 175, tx: 165,  ty: 18 }
        ]
      : bangStyle === "asymmetric"
      ? [
          { x0: -165, x1: -102, tx: -156, ty: 38 },
          { x0: -110, x1: -48,  tx: -98,  ty: -18 },
          { x0: -56,  x1: 24,   tx: 12,   ty: 28 },
          { x0: 18,   x1: 98,   tx: 76,   ty: -24 },
          { x0: 92,   x1: 168,  tx: 158,  ty: 32 }
        ]
      : [ // parted（3908.jpg準拠：中央の長い束が鼻筋手前まで優雅に流れ、左右の目が綺麗に抜ける）
          { x0: -168, x1: -108, tx: -168, ty: 34 },
          { x0: -118, x1: -56,  tx: -126, ty: -6 },
          { x0: -64,  x1: 18,   tx: 16,   ty: 26 },
          { x0: -12,  x1: 62,   tx: 46,   ty: -12 },
          { x0: 52,   x1: 118,  tx: 126,  ty: -10 },
          { x0: 108,  x1: 168,  tx: 168,  ty: 34 }
        ];

    const traceStrand = (st, dx, dy) => {
      const mx = (st.x0 + st.x1) * 0.5;
      ctx.beginPath();
      ctx.moveTo(st.x0 + dx, -182 + dy);
      ctx.quadraticCurveTo(st.x0 * 0.85 + st.tx * 0.25 + dx + w * 0.5, -88 + dy, st.tx + dx + w, st.ty + dy);
      ctx.quadraticCurveTo(st.x1 * 0.82 + st.tx * 0.28 + dx + w * 0.5, -82 + dy, st.x1 + dx, -178 + dy);
      ctx.quadraticCurveTo(mx + dx, -196 + dy, st.x0 + dx, -182 + dy);
      ctx.closePath();
    };

    // 2-a. 額に落ちる前髪の柔らかい影（立体感が一気にプロ級になる！）
    ctx.save();
    ctx.fillStyle = "rgba(85, 65, 110, 0.16)";
    strands.forEach((st) => {
      traceStrand(st, 4, 15);
      ctx.fill();
    });
    ctx.restore();

    // 2-b. 前髪本体（グラデ塗り＋繊細な色トレス線）
    ctx.fillStyle = frontGrad;
    ctx.strokeStyle = lineCol;
    ctx.lineWidth = 3.5;
    strands.forEach((st) => {
      traceStrand(st, 0, 0);
      ctx.fill();
      ctx.stroke();
    });

    // 3. 左上の飛び出しハネ毛＆頭頂アホ毛（3908.jpg準拠の軽やかな動き）
    if (r.ahoge) {
      ctx.fillStyle = hair;
      ctx.strokeStyle = lineCol;
      ctx.lineWidth = 3.4;
      // 頭頂の優雅なカーブアホ毛
      ctx.beginPath();
      ctx.moveTo(-18, -258);
      ctx.bezierCurveTo(-55, -304, -120 + w, -296, -148 + w * 1.3, -256);
      ctx.bezierCurveTo(-108 + w, -278, -56, -276, 4, -254);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // 左上のシャープなハネ毛
      ctx.beginPath();
      ctx.moveTo(-158, -192);
      ctx.quadraticCurveTo(-225 + w, -206, -256 + w * 1.2, -172);
      ctx.quadraticCurveTo(-210 + w * 0.8, -176, -174, -162);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // 4. アニメ調「天使の輪」ジグザグ光沢ハイライト
    if (r.hairGloss !== false) {
      ctx.save();
      ctx.globalCompositeOperation = "screen";
      const glossCol = mixHex(hair, "#ffffff", 0.72);
      const patches = [
        [-112, -148, 22, 11, -0.35],
        [-62,  -158, 34, 13, -0.18],
        [-6,   -162, 38, 14,  0.04],
        [52,   -156, 30, 12,  0.22],
        [104,  -144, 22, 10,  0.38]
      ];
      patches.forEach(([px, py, rx, ry, rot]) => {
        ctx.save();
        ctx.translate(px + w * 0.2, py);
        ctx.rotate(rot);
        const g = ctx.createLinearGradient(0, -ry, 0, ry);
        g.addColorStop(0, rgba(glossCol, 0.05));
        g.addColorStop(0.5, rgba(glossCol, 0.62));
        g.addColorStop(1, rgba(glossCol, 0.05));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(-rx, 2);
        ctx.quadraticCurveTo(-rx * 0.3, -ry * 1.2, 0, -ry * 0.4);
        ctx.quadraticCurveTo(rx * 0.4, -ry * 1.3, rx, 0);
        ctx.quadraticCurveTo(rx * 0.3, ry * 1.2, 0, ry * 0.4);
        ctx.quadraticCurveTo(-rx * 0.4, ry * 1.1, -rx, 2);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      });
      ctx.restore();
    }
  }

  // --- メガネ＆サイバーバイザー ---
  _drawGlasses(ctx, r) {
    const col = r.glassesColor || "#cbd5e1";
    ctx.save();
    ctx.translate(0, -6);
    if (r.glasses === "cyber_visor") {
      const vg = ctx.createLinearGradient(-150, -34, 150, 28);
      vg.addColorStop(0, rgba(col, 0.28));
      vg.addColorStop(0.5, rgba(col, 0.56));
      vg.addColorStop(1, rgba(col, 0.28));
      ctx.fillStyle = vg;
      ctx.strokeStyle = col;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.roundRect(-146, -34, 292, 62, 18);
      ctx.fill();
      ctx.stroke();
    } else {
      const isUnder = r.glasses === "underrim";
      const isSq = r.glasses === "square";
      ctx.strokeStyle = col;
      ctx.lineWidth = 5;
      [-78, 78].forEach((gx) => {
        // 薄いレンズ反射
        ctx.fillStyle = "rgba(224, 242, 254, 0.14)";
        ctx.beginPath();
        if (isSq) ctx.roundRect(gx - 52, -32, 104, 66, 10);
        else ctx.ellipse(gx, 2, 52, 36, 0, 0, Math.PI * 2);
        ctx.fill();

        // フレーム
        ctx.beginPath();
        if (isUnder) {
          ctx.ellipse(gx, 2, 52, 36, 0, 0.08, Math.PI - 0.08);
        } else if (isSq) {
          ctx.roundRect(gx - 52, -32, 104, 66, 10);
        } else {
          ctx.ellipse(gx, 2, 52, 36, 0, 0, Math.PI * 2);
        }
        ctx.stroke();
      });
      // ブリッジ
      ctx.beginPath();
      ctx.moveTo(-26, isUnder ? 2 : -4);
      ctx.quadraticCurveTo(0, isUnder ? -4 : -10, 26, isUnder ? 2 : -4);
      ctx.stroke();
    }
    ctx.restore();
  }

  // --- ヘッドアクセ ---
  _drawHeadwear(ctx, r, lineCol, sway, t) {
    const col = r.headwearColor || "#38bdf8";
    const w = sway * 0.5;
    ctx.save();
    ctx.strokeStyle = lineCol;
    ctx.lineWidth = 4;
    if (r.headwear === "headphones") {
      ctx.strokeStyle = "#1e293b";
      ctx.lineWidth = 18;
      ctx.beginPath();
      ctx.arc(0, -10, 224, Math.PI * 1.08, Math.PI * 1.92);
      ctx.stroke();
      [-1, 1].forEach((s) => {
        ctx.fillStyle = "#1e293b";
        ctx.strokeStyle = lineCol;
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.roundRect(s * 206 - 24, -42, 48, 106, 20);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = col;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.roundRect(s * 206 - 10, -24, 20, 70, 10);
        ctx.stroke();
      });
    } else if (r.headwear === "cat_ears" || r.headwear === "fox_ears") {
      const h = r.headwear === "fox_ears" ? 132 : 95;
      [-1, 1].forEach((s) => {
        ctx.save();
        ctx.translate(s * 124, -222);
        ctx.rotate(s * 0.25 + w * 0.008);
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(-42, 22);
        ctx.quadraticCurveTo(-8, -h, 0, -h);
        ctx.quadraticCurveTo(36, -h * 0.4, 46, 22);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#fda4af";
        ctx.beginPath();
        ctx.moveTo(-22, 16);
        ctx.lineTo(0, -h * 0.68);
        ctx.lineTo(24, 16);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      });
    } else if (r.headwear === "halo") {
      ctx.save();
      ctx.translate(0, -310 + Math.sin(t * 2.6) * 6);
      ctx.shadowColor = col;
      ctx.shadowBlur = 18;
      ctx.strokeStyle = col;
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.ellipse(0, 0, 118, 28, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    } else if (r.headwear === "horns") {
      [-1, 1].forEach((s) => {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(s * 92, -226);
        ctx.quadraticCurveTo(s * 138, -280, s * 158, -322);
        ctx.quadraticCurveTo(s * 152, -245, s * 126, -214);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      });
    } else if (r.headwear === "ribbon") {
      ctx.save();
      ctx.translate(128, -212);
      ctx.rotate(0.32);
      ctx.fillStyle = col;
      [-1, 1].forEach((s) => {
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(s * 54, -26);
        ctx.lineTo(s * 48, 26);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      });
      ctx.beginPath();
      ctx.arc(0, 0, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  // --- 直貼りJSON用 customParts 2.5D描画 ---
  _drawCustomParts25D(ctx, parts, yaw, pitch, sway, t) {
    parts.slice(0, 24).forEach((p) => {
      if (!p || typeof p !== "object") return;
      const pos = Array.isArray(p.pos) ? p.pos : [0, 0.5, 0];
      const scl = Array.isArray(p.scale) ? p.scale : [1, 1, 1];
      const rot = Array.isArray(p.rot) ? p.rot : [0, 0, 0];
      const px = (Number(pos[0]) || 0) * 380 + yaw * 24 + (p.sway ? sway * 0.8 : 0);
      const py = -(Number(pos[1]) - 0.36) * 380 + pitch * 18;
      const sx = clamp(Number(scl[0]) || 1, 0.1, 4) * 38;
      const sy = clamp(Number(scl[1]) || 1, 0.1, 4) * 38;

      ctx.save();
      ctx.translate(px, py);
      ctx.rotate((Number(rot[2]) || 0) + (p.spin ? t * Number(p.spin) : 0));
      if (p.emissive) {
        ctx.shadowColor = p.color || "#38bdf8";
        ctx.shadowBlur = 18;
      }
      ctx.fillStyle = p.color || "#38bdf8";
      ctx.strokeStyle = shadeHex(p.color || "#38bdf8", -0.5);
      ctx.lineWidth = 3;

      if (p.shape === "box") {
        ctx.beginPath(); ctx.roundRect(-sx, -sy, sx * 2, sy * 2, 6); ctx.fill(); ctx.stroke();
      } else if (p.shape === "cone") {
        ctx.beginPath(); ctx.moveTo(0, -sy * 1.4); ctx.lineTo(sx, sy); ctx.lineTo(-sx, sy); ctx.closePath(); ctx.fill(); ctx.stroke();
      } else if (p.shape === "diamond" || p.shape === "octahedron") {
        ctx.beginPath(); ctx.moveTo(0, -sy * 1.3); ctx.lineTo(sx, 0); ctx.lineTo(0, sy * 1.3); ctx.lineTo(-sx, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
      } else if (p.shape === "torus" || p.shape === "ring") {
        ctx.strokeStyle = p.color || "#38bdf8";
        ctx.lineWidth = 8;
        ctx.beginPath(); ctx.ellipse(0, 0, sx, sy, 0, 0, Math.PI * 2); ctx.stroke();
      } else {
        ctx.beginPath(); ctx.ellipse(0, 0, sx, sy, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
      ctx.restore();
    });
  }

  // --- 感情エフェクト ---
  _drawEffects(ctx, t) {
    const fx = this.effect || "none";
    if (fx === "none") return;
    ctx.save();
    if (fx === "sparkle") {
      [[-290, -220, 32], [300, -180, 38], [-250, 40, 22], [270, 20, 26]].forEach(([x, y, s], i) => {
        const sc = 0.72 + Math.sin(t * 3.6 + i * 1.5) * 0.3;
        const col = i % 2 === 0 ? "#ffffff" : "#fde047";
        ctx.shadowColor = col;
        ctx.shadowBlur = 14;
        this._drawFourPointStar(ctx, x, y + Math.sin(t * 2 + i) * 10, s * sc, col);
      });
    } else if (fx === "sweat") {
      const cyc = (t * 0.9) % 1;
      ctx.globalAlpha = 1 - cyc * 0.65;
      ctx.translate(185, -180 + cyc * 54);
      ctx.fillStyle = "#38bdf8";
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, -24);
      ctx.quadraticCurveTo(24, 12, 0, 26);
      ctx.quadraticCurveTo(-24, 12, 0, -24);
      ctx.fill();
      ctx.stroke();
    } else if (fx === "anger") {
      const sc = 1 + Math.abs(Math.sin(t * 7)) * 0.16;
      ctx.translate(-185, -210);
      ctx.scale(sc, sc);
      ctx.strokeStyle = "#ef4444";
      ctx.lineWidth = 8;
      ctx.lineCap = "round";
      [[-18, -18, 0, Math.PI * 0.5], [18, -18, Math.PI * 0.5, Math.PI], [18, 18, Math.PI, Math.PI * 1.5], [-18, 18, Math.PI * 1.5, Math.PI * 2]].forEach(([cx, cy, a1, a2]) => {
        ctx.beginPath(); ctx.arc(cx, cy, 14, a1, a2); ctx.stroke();
      });
    } else if (fx === "heart") {
      [[-245, -160], [250, -140], [200, -250]].forEach(([x, y], i) => {
        const cyc = (t * 0.48 + i * 0.33) % 1;
        ctx.globalAlpha = Math.sin(cyc * Math.PI);
        ctx.fillStyle = i % 2 === 0 ? "#fb7185" : "#f472b6";
        ctx.font = "bold 46px sans-serif";
        ctx.fillText("♥", x, y - cyc * 85);
      });
    } else if (fx === "cyber_hud") {
      ctx.translate(250, -170);
      ctx.rotate(t * 1.1);
      ctx.strokeStyle = this.recipe.auraColor || "#38bdf8";
      ctx.lineWidth = 4;
      ctx.setLineDash([18, 12]);
      ctx.beginPath(); ctx.arc(0, 0, 56, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath(); ctx.arc(0, 0, 38, 0, Math.PI * 1.4); ctx.stroke();
    }
    ctx.restore();
  }
}
