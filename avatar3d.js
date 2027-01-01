import * as THREE from "three";

export const DEFAULT_RECIPE = {
  name: "サイバー代理",
  tagline: "近未来スタジオの相棒",
  skinColor: "#fde6d8",
  blushColor: "#ff8aa8",
  cheekMark: "none",
  hairStyle: "wolf",
  bangsStyle: "parted",
  hairColor: "#242c44",
  hairSubColor: "#38bdf8",
  ahoge: true,
  eyeShape: "sharp",
  eyeColorLeft: "#38bdf8",
  eyeColorRight: "#a855f7",
  eyeHighlightStyle: "cyber",
  outfitStyle: "cyber_jacket",
  outfitPrimaryColor: "#1b2238",
  outfitSecondaryColor: "#e2e8f0",
  outfitAccentColor: "#38bdf8",
  glasses: "underrim",
  glassesColor: "#cbd5e1",
  earring: "none",
  earringColor: "#ef4444",
  headwear: "headphones",
  headwearColor: "#38bdf8",
  neckwear: "choker",
  bgTheme: "cyber",
  auraColor: "#38bdf8",
  customParts: []
};

function createToonGradient() {
  const data = new Uint8Array([
    130, 130, 145, 255,
    210, 210, 222, 255,
    255, 255, 255, 255
  ]);
  const tex = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

export class DairiAvatarEngine {
  constructor(canvas) {
    this.canvas = canvas;
    this.recipe = { ...DEFAULT_RECIPE };
    this.expression = "neutral";
    this.autoBlink = true;
    this.demoTalk = false;

    this.target = { yaw: 0, pitch: 0, roll: 0, blinkL: 0, blinkR: 0, mouth: 0, smile: 0, gazeX: 0, gazeY: 0 };
    this.curr = { yaw: 0, pitch: 0, roll: 0, blinkL: 0, blinkR: 0, mouth: 0, smile: 0, gazeX: 0, gazeY: 0 };
    this.spring = { vx: 0, vy: 0, x: 0, y: 0 };
    this.blinkTimer = 2.4;
    this.clock = new THREE.Clock();
    this.swayParts = [];

    this._initScene();
    this._initFaceCanvas();
    this._buildAvatar();
    this._buildEnvironment();
    this._bindPointer();
    this._animate();
  }

  _initScene() {
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: true
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
    this.camera.position.set(0, 1.38, 3.35);
    this.camera.lookAt(0, 1.24, 0);

    this.gradientMap = createToonGradient();

    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x1e1b4b, 0.95);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xffffff, 1.25);
    key.position.set(2.2, 3.4, 3.0);
    this.scene.add(key);

    this.rimLight = new THREE.DirectionalLight(0x38bdf8, 1.35);
    this.rimLight.position.set(-2.5, 2.2, -2.0);
    this.scene.add(this.rimLight);

    this.rootGroup = new THREE.Group();
    this.scene.add(this.rootGroup);

    this.envGroup = new THREE.Group();
    this.scene.add(this.envGroup);

    this.resize();
    window.addEventListener("resize", () => this.resize());
  }

  resize() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const w = parent.clientWidth || 300;
    const h = parent.clientHeight || 300;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  _toon(color, emissive = null, emissiveIntensity = 0) {
    const opts = { color: new THREE.Color(color || "#ffffff"), gradientMap: this.gradientMap };
    if (emissive) {
      opts.emissive = new THREE.Color(emissive);
      opts.emissiveIntensity = emissiveIntensity;
    }
    return new THREE.MeshToonMaterial(opts);
  }

  _initFaceCanvas() {
    this.faceCanvas = document.createElement("canvas");
    this.faceCanvas.width = 512;
    this.faceCanvas.height = 512;
    this.faceCtx = this.faceCanvas.getContext("2d");
    this.faceTex = new THREE.CanvasTexture(this.faceCanvas);
    this.faceTex.colorSpace = THREE.SRGBColorSpace;
  }

  setRecipe(newRecipe) {
    this.recipe = { ...DEFAULT_RECIPE, ...newRecipe };
    if (!Array.isArray(this.recipe.customParts)) this.recipe.customParts = [];
    this._buildAvatar();
    this._buildEnvironment();
  }

  setExpression(expr) {
    this.expression = expr;
  }

  setTracking(data) {
    Object.assign(this.target, data);
  }

  captureThumbnail(size = 192) {
    this.renderer.render(this.scene, this.camera);
    const tmp = document.createElement("canvas");
    tmp.width = size;
    tmp.height = size;
    const ctx = tmp.getContext("2d");
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    const side = Math.min(cw, ch);
    const sx = (cw - side) / 2;
    const sy = Math.max(0, (ch - side) * 0.3);
    ctx.drawImage(this.canvas, sx, sy, side, side, 0, 0, size, size);
    return tmp.toDataURL("image/jpeg", 0.72);
  }

  _clearGroup(g) {
    while (g.children.length > 0) {
      const obj = g.children[0];
      g.remove(obj);
      obj.traverse((c) => {
        if (c.geometry) c.geometry.dispose();
        if (c.material && c.material.map !== this.faceTex) {
          if (Array.isArray(c.material)) c.material.forEach((m) => m.dispose());
          else c.material.dispose();
        }
      });
    }
  }

  _buildAvatar() {
    this._clearGroup(this.rootGroup);
    this.swayParts = [];
    const r = this.recipe;
    this.rimLight.color.set(r.auraColor || "#38bdf8");

    const skinMat = this._toon(r.skinColor);
    const hairMat = this._toon(r.hairColor);
    const hairSubMat = this._toon(r.hairSubColor);
    const out1 = this._toon(r.outfitPrimaryColor);
    const out2 = this._toon(r.outfitSecondaryColor);
    const accent = this._toon(r.outfitAccentColor, r.outfitAccentColor, 0.45);

    // ===== 胴体グループ =====
    this.torsoGroup = new THREE.Group();
    this.rootGroup.add(this.torsoGroup);

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.28, 20), skinMat);
    neck.position.set(0, 0.94, -0.02);
    this.torsoGroup.add(neck);

    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.42, 0.95, 24), out1);
    body.scale.set(1.18, 1, 0.68);
    body.position.set(0, 0.42, -0.02);
    this.torsoGroup.add(body);

    [-1, 1].forEach((s) => {
      const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.16, 18, 16), out1);
      shoulder.position.set(s * 0.34, 0.76, -0.02);
      this.torsoGroup.add(shoulder);

      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.1, 0.68, 16), out1);
      arm.position.set(s * 0.41, 0.44, -0.01);
      arm.rotation.z = s * 0.14;
      this.torsoGroup.add(arm);
    });

    if (r.outfitStyle === "cyber_jacket") {
      const inner = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.75, 0.32), out2);
      inner.position.set(0, 0.48, 0.08);
      this.torsoGroup.add(inner);

      const collar = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.045, 10, 24, Math.PI * 1.4), out1);
      collar.rotation.set(Math.PI / 2, 0, Math.PI * 0.8);
      collar.position.set(0, 0.88, -0.01);
      this.torsoGroup.add(collar);

      const neonTrim = new THREE.Mesh(new THREE.TorusGeometry(0.20, 0.014, 8, 24, Math.PI * 1.35), accent);
      neonTrim.rotation.set(Math.PI / 2, 0, Math.PI * 0.82);
      neonTrim.position.set(0, 0.91, -0.01);
      this.torsoGroup.add(neonTrim);

      [-1, 1].forEach((s) => {
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.65, 0.03), accent);
        stripe.position.set(s * 0.13, 0.50, 0.24);
        this.torsoGroup.add(stripe);
      });
    } else if (r.outfitStyle === "hoodie") {
      const hood = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.075, 12, 24), out1);
      hood.rotation.x = Math.PI / 2.2;
      hood.position.set(0, 0.85, -0.05);
      this.torsoGroup.add(hood);
      [-1, 1].forEach((s) => {
        const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.28, 8), out2);
        cord.position.set(s * 0.08, 0.68, 0.23);
        this.torsoGroup.add(cord);
        this.swayParts.push({ obj: cord, baseZ: 0, factor: 0.45 });
      });
    } else if (r.outfitStyle === "blazer") {
      const shirt = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.45, 4), out2);
      shirt.rotation.set(Math.PI, Math.PI / 4, 0);
      shirt.position.set(0, 0.72, 0.17);
      this.torsoGroup.add(shirt);
      const tie = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.36, 4), accent);
      tie.rotation.x = Math.PI;
      tie.position.set(0, 0.65, 0.25);
      this.torsoGroup.add(tie);
    } else if (r.outfitStyle === "sailor") {
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 0.22, 16), out2);
      collar.scale.set(1.12, 1, 0.75);
      collar.position.set(0, 0.78, -0.02);
      this.torsoGroup.add(collar);
      const ribbon = new THREE.Mesh(new THREE.OctahedronGeometry(0.08), accent);
      ribbon.position.set(0, 0.72, 0.24);
      this.torsoGroup.add(ribbon);
    } else {
      const print = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.18, 0.03), accent);
      print.position.set(0, 0.56, 0.24);
      this.torsoGroup.add(print);
    }

    if (r.neckwear === "choker") {
      const ch = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.02, 10, 24), this._toon("#111827"));
      ch.rotation.x = Math.PI / 2;
      ch.position.set(0, 0.94, -0.02);
      this.torsoGroup.add(ch);
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.026), accent);
      gem.position.set(0, 0.94, 0.11);
      this.torsoGroup.add(gem);
    } else if (r.neckwear === "scarf") {
      const sc = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.065, 12, 24), accent);
      sc.rotation.x = Math.PI / 2;
      sc.position.set(0, 0.89, -0.01);
      this.torsoGroup.add(sc);
    } else if (r.neckwear === "tie") {
      const tie = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.34, 4), accent);
      tie.rotation.x = Math.PI;
      tie.position.set(0, 0.72, 0.24);
      this.torsoGroup.add(tie);
    }

    // ===== 頭部ピボット =====
    this.headPivot = new THREE.Group();
    this.headPivot.position.set(0, 1.04, 0);
    this.rootGroup.add(this.headPivot);

    const headGeo = new THREE.SphereGeometry(0.42, 36, 32);
    const pos = headGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      if (y < 0) {
        const t = Math.min(1, Math.abs(y) / 0.42);
        x *= 1 - t * 0.22;
        z *= 1 - t * 0.14;
        y *= 1.06;
      }
      pos.setXYZ(i, x, y, z);
    }
    headGeo.computeVertexNormals();
    const headMesh = new THREE.Mesh(headGeo, skinMat);
    headMesh.position.set(0, 0.36, 0);
    this.headPivot.add(headMesh);

    [-1, 1].forEach((s) => {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 12), skinMat);
      ear.scale.set(0.55, 1.15, 0.75);
      ear.position.set(s * 0.39, 0.32, -0.02);
      this.headPivot.add(ear);
    });

    // ピアス
    if (r.earring && r.earring !== "none") {
      const eMat = this._toon(r.earringColor || "#ef4444", r.earringColor || "#ef4444", 0.35);
      const sides = (r.earring === "diamond_left" || r.earring === "cross") ? [-1] : [-1, 1];
      sides.forEach((s) => {
        const ep = new THREE.Group();
        ep.position.set(s * 0.405, 0.24, 0.02);
        if (r.earring === "diamond" || r.earring === "diamond_left") {
          const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.045), eMat);
          gem.scale.set(0.7, 1.25, 0.5);
          gem.position.y = -0.045;
          ep.add(gem);
        } else if (r.earring === "ring") {
          const ring = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.01, 8, 20), eMat);
          ring.rotation.y = Math.PI / 2;
          ring.position.y = -0.035;
          ep.add(ring);
        } else if (r.earring === "cross") {
          const vBar = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.095, 0.016), eMat);
          const hBar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.016, 0.016), eMat);
          vBar.position.y = -0.05;
          hBar.position.y = -0.035;
          ep.add(vBar, hBar);
        }
        this.headPivot.add(ep);
        this.swayParts.push({ obj: ep, baseZ: 0, factor: 1.1 });
      });
    }

    const faceGeo = new THREE.SphereGeometry(0.432, 28, 24, -Math.PI * 0.34, Math.PI * 0.68, Math.PI * 0.26, Math.PI * 0.56);
    const faceMat = new THREE.MeshBasicMaterial({ map: this.faceTex, transparent: true, depthWrite: false });
    const faceMesh = new THREE.Mesh(faceGeo, faceMat);
    faceMesh.rotation.y = Math.PI / 2;
    faceMesh.position.set(0, 0.355, 0.005);
    this.headPivot.add(faceMesh);

    // ===== ヘアスタイル =====
    const hairGroup = new THREE.Group();
    hairGroup.position.set(0, 0.36, 0);
    this.headPivot.add(hairGroup);

    const crown = new THREE.Mesh(new THREE.SphereGeometry(0.455, 28, 24, 0, Math.PI * 2, 0, Math.PI * 0.62), hairMat);
    crown.position.set(0, 0.03, -0.02);
    hairGroup.add(crown);

    const bangCount = r.bangsStyle === "straight" ? 7 : 5;
    for (let i = 0; i < bangCount; i++) {
      const u = (i / (bangCount - 1)) - 0.5;
      const w = r.bangsStyle === "straight" ? 0.11 : 0.125;
      let h = 0.28;
      if (r.bangsStyle === "parted" && Math.abs(u) < 0.16) h = 0.17;
      if (r.bangsStyle === "side") h = 0.22 + (u + 0.5) * 0.18;
      if (r.bangsStyle === "asymmetric") h = 0.20 + (i % 2) * 0.13;
      const strand = new THREE.Mesh(new THREE.ConeGeometry(w * 0.65, h, 8), i === 0 || i === bangCount - 1 ? hairSubMat : hairMat);
      strand.rotation.x = Math.PI - 0.18;
      strand.rotation.z = u * (r.bangsStyle === "side" ? -0.45 : -0.25);
      strand.position.set(u * 0.58, 0.24 - h * 0.25, 0.36 - Math.abs(u) * 0.18);
      hairGroup.add(strand);
    }

    [-1, 1].forEach((s) => {
      const sidePivot = new THREE.Group();
      sidePivot.position.set(s * 0.38, 0.14, 0.12);
      const len = (r.hairStyle === "long" || r.hairStyle === "wolf") ? 0.62 : 0.42;
      const lock = new THREE.Mesh(new THREE.ConeGeometry(0.11, len, 10), hairMat);
      lock.rotation.x = Math.PI;
      lock.position.set(0, -len * 0.48, 0);
      sidePivot.add(lock);

      const innerLock = new THREE.Mesh(new THREE.ConeGeometry(0.06, len * 0.85, 8), hairSubMat);
      innerLock.rotation.x = Math.PI;
      innerLock.position.set(-s * 0.04, -len * 0.45, -0.04);
      sidePivot.add(innerLock);

      hairGroup.add(sidePivot);
      this.swayParts.push({ obj: sidePivot, baseZ: s * 0.06, factor: 0.55 });
    });

    const backPivot = new THREE.Group();
    backPivot.position.set(0, 0.06, -0.18);
    hairGroup.add(backPivot);

    if (r.hairStyle === "long") {
      const back = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.54, 0.98, 20), hairMat);
      back.position.set(0, -0.42, -0.12);
      backPivot.add(back);
      const inner = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.46, 0.92, 16), hairSubMat);
      inner.position.set(0, -0.44, -0.04);
      backPivot.add(inner);
      this.swayParts.push({ obj: backPivot, baseZ: 0, factor: 0.35 });
    } else if (r.hairStyle === "bob") {
      const back = new THREE.Mesh(new THREE.SphereGeometry(0.48, 22, 18), hairMat);
      back.scale.set(1.05, 0.95, 0.85);
      back.position.set(0, -0.14, -0.08);
      backPivot.add(back);
    } else if (r.hairStyle === "twintail") {
      [-1, 1].forEach((s) => {
        const tp = new THREE.Group();
        tp.position.set(s * 0.44, 0.16, -0.12);
        const tail = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.92, 12), hairMat);
        tail.rotation.x = Math.PI;
        tail.position.set(s * 0.08, -0.44, -0.04);
        tp.add(tail);
        const tip = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.36, 10), hairSubMat);
        tip.rotation.x = Math.PI;
        tip.position.set(s * 0.1, -0.78, -0.04);
        tp.add(tip);
        hairGroup.add(tp);
        this.swayParts.push({ obj: tp, baseZ: s * 0.16, factor: 0.9 });
      });
    } else if (r.hairStyle === "ponytail") {
      const pp = new THREE.Group();
      pp.position.set(0, 0.24, -0.42);
      const tail = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.95, 12), hairMat);
      tail.rotation.x = Math.PI + 0.25;
      tail.position.set(0, -0.42, -0.14);
      pp.add(tail);
      hairGroup.add(pp);
      this.swayParts.push({ obj: pp, baseZ: 0, factor: 0.85 });
    } else if (r.hairStyle === "wolf" || r.hairStyle === "spiky") {
      const count = r.hairStyle === "spiky" ? 9 : 7;
      for (let i = 0; i < count; i++) {
        const ang = ((i / (count - 1)) - 0.5) * 2.1;
        const sp = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.55, 8), i % 2 === 0 ? hairMat : hairSubMat);
        sp.rotation.x = Math.PI + 0.22;
        sp.rotation.z = ang * 0.55;
        sp.position.set(Math.sin(ang) * 0.38, -0.25, -Math.cos(ang) * 0.26);
        backPivot.add(sp);
      }
      this.swayParts.push({ obj: backPivot, baseZ: 0, factor: 0.4 });
    } else {
      const back = new THREE.Mesh(new THREE.SphereGeometry(0.45, 20, 16), hairMat);
      back.position.set(0, -0.05, -0.06);
      backPivot.add(back);
    }

    if (r.ahoge) {
      const ahogePivot = new THREE.Group();
      ahogePivot.position.set(0.02, 0.47, 0.02);
      const ahoge = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.022, 8, 18, Math.PI * 1.15), hairSubMat);
      ahoge.rotation.z = -0.35;
      ahoge.position.set(0.06, 0.06, 0);
      ahogePivot.add(ahoge);
      hairGroup.add(ahogePivot);
      this.swayParts.push({ obj: ahogePivot, baseZ: 0, factor: 1.4 });
    }

    // ===== メガネ＆バイザー =====
    if (r.glasses !== "none") {
      const gGroup = new THREE.Group();
      gGroup.position.set(0, 0.33, 0.435);
      const gMat = this._toon(r.glassesColor, r.glasses === "cyber_visor" ? r.glassesColor : null, 0.65);

      if (r.glasses === "cyber_visor") {
        const visor = new THREE.Mesh(
          new THREE.CylinderGeometry(0.46, 0.46, 0.14, 24, 1, true, -0.78, 1.56),
          new THREE.MeshBasicMaterial({ color: r.glassesColor, transparent: true, opacity: 0.55, side: THREE.DoubleSide })
        );
        visor.position.set(0, 0.02, -0.42);
        gGroup.add(visor);
      } else {
        const isUnder = r.glasses === "underrim";
        const isSq = r.glasses === "square";
        [-1, 1].forEach((s) => {
          const rimGeo = isUnder
            ? new THREE.TorusGeometry(0.095, 0.011, 8, 20, Math.PI)
            : new THREE.TorusGeometry(0.095, 0.011, 8, isSq ? 4 : 24);
          const rim = new THREE.Mesh(rimGeo, gMat);
          if (isUnder) rim.rotation.z = Math.PI;
          if (isSq) rim.rotation.z = Math.PI / 4;
          rim.position.set(s * 0.135, 0, -0.02);
          gGroup.add(rim);
        });
        const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.014, 0.014), gMat);
        bridge.position.set(0, isUnder ? 0.01 : 0.015, -0.01);
        gGroup.add(bridge);
      }
      this.headPivot.add(gGroup);
    }

    // ===== ヘッドアクセ =====
    if (r.headwear !== "none") {
      const hMat = this._toon(r.headwearColor, r.headwear === "halo" ? r.headwearColor : null, 0.8);
      if (r.headwear === "headphones") {
        const band = new THREE.Mesh(new THREE.TorusGeometry(0.47, 0.032, 10, 28, Math.PI), this._toon("#1e293b"));
        band.position.set(0, 0.39, -0.01);
        this.headPivot.add(band);
        [-1, 1].forEach((s) => {
          const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 18), this._toon("#1e293b"));
          cup.rotation.z = Math.PI / 2;
          cup.position.set(s * 0.45, 0.33, -0.01);
          this.headPivot.add(cup);
          const ring = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.016, 8, 20), this._toon(r.headwearColor, r.headwearColor, 0.7));
          ring.rotation.y = Math.PI / 2;
          ring.position.set(s * 0.495, 0.33, -0.01);
          this.headPivot.add(ring);
        });
      } else if (r.headwear === "cat_ears" || r.headwear === "fox_ears") {
        const h = r.headwear === "fox_ears" ? 0.32 : 0.22;
        [-1, 1].forEach((s) => {
          const ep = new THREE.Group();
          ep.position.set(s * 0.25, 0.76, 0.02);
          const outer = new THREE.Mesh(new THREE.ConeGeometry(0.11, h, 4), hMat);
          outer.rotation.z = -s * 0.28;
          outer.position.y = h * 0.42;
          ep.add(outer);
          const inner = new THREE.Mesh(new THREE.ConeGeometry(0.06, h * 0.7, 4), this._toon("#fda4af"));
          inner.rotation.z = -s * 0.28;
          inner.position.set(0, h * 0.38, 0.035);
          ep.add(inner);
          this.headPivot.add(ep);
          this.swayParts.push({ obj: ep, baseZ: 0, factor: 0.7 });
        });
      } else if (r.headwear === "halo") {
        const halo = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.024, 10, 32), hMat);
        halo.rotation.x = Math.PI / 2 - 0.14;
        halo.position.set(0, 0.96, -0.06);
        this.headPivot.add(halo);
        this.swayParts.push({ obj: halo, baseZ: 0, factor: 0.35 });
      } else if (r.headwear === "horns") {
        [-1, 1].forEach((s) => {
          const horn = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.24, 10), hMat);
          horn.position.set(s * 0.22, 0.80, 0.12);
          horn.rotation.set(0.3, 0, -s * 0.45);
          this.headPivot.add(horn);
        });
      } else if (r.headwear === "ribbon") {
        [-1, 1].forEach((s) => {
          const wing = new THREE.Mesh(new THREE.ConeGeometry(0.10, 0.20, 4), hMat);
          wing.rotation.z = s * Math.PI / 2;
          wing.position.set(0.28 + s * 0.08, 0.72, 0.14);
          this.headPivot.add(wing);
        });
      }
    }

    // ===== 自由3Dカスタムパーツ（Geminiコード直貼り拡張用） =====
    if (Array.isArray(r.customParts)) {
      const clamp = THREE.MathUtils.clamp;
      r.customParts.slice(0, 16).forEach((p) => {
        if (!p || typeof p !== "object") return;
        let geo;
        switch (p.shape) {
          case "box": geo = new THREE.BoxGeometry(0.2, 0.2, 0.2); break;
          case "cone": geo = new THREE.ConeGeometry(0.12, 0.28, 12); break;
          case "cylinder": geo = new THREE.CylinderGeometry(0.08, 0.08, 0.25, 14); break;
          case "torus": geo = new THREE.TorusGeometry(0.14, 0.03, 10, 24); break;
          case "octahedron": geo = new THREE.OctahedronGeometry(0.12); break;
          default: geo = new THREE.SphereGeometry(0.12, 16, 14); break;
        }
        const mat = this._toon(p.color || "#38bdf8", p.emissive ? (p.color || "#38bdf8") : null, p.emissive ? 0.6 : 0);
        const mesh = new THREE.Mesh(geo, mat);
        const posArr = Array.isArray(p.pos) ? p.pos : [0, 0.5, 0];
        const sclArr = Array.isArray(p.scale) ? p.scale : [1, 1, 1];
        const rotArr = Array.isArray(p.rot) ? p.rot : [0, 0, 0];
        mesh.position.set(clamp(Number(posArr[0]) || 0, -1.5, 1.5), clamp(Number(posArr[1]) || 0, -1.5, 2.0), clamp(Number(posArr[2]) || 0, -1.5, 1.5));
        mesh.scale.set(clamp(Number(sclArr[0]) || 1, 0.1, 4), clamp(Number(sclArr[1]) || 1, 0.1, 4), clamp(Number(sclArr[2]) || 1, 0.1, 4));
        mesh.rotation.set(Number(rotArr[0]) || 0, Number(rotArr[1]) || 0, Number(rotArr[2]) || 0);
        const parent = p.attach === "torso" ? this.torsoGroup : this.headPivot;
        parent.add(mesh);
        if (p.sway) this.swayParts.push({ obj: mesh, baseZ: mesh.rotation.z, factor: 0.6 });
      });
    }

    this._drawFace();
  }

  _buildEnvironment() {
    this._clearGroup(this.envGroup);
    const theme = this.recipe.bgTheme || "cyber";
    const aura = new THREE.Color(this.recipe.auraColor || "#38bdf8");

    if (theme === "chroma_green") {
      this.scene.background = new THREE.Color("#00ff00");
      this.bgParticles = null;
      return;
    }

    const bgColors = { cyber: "#090d1c", studio: "#141824", pastel: "#e0e7ff", night: "#050712" };
    this.scene.background = new THREE.Color(bgColors[theme] || "#090d1c");

    if (theme === "cyber") {
      const grid = new THREE.GridHelper(16, 28, aura, 0x1e293b);
      grid.position.y = -0.2;
      this.envGroup.add(grid);
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(1.55, 0.015, 8, 48),
        new THREE.MeshBasicMaterial({ color: aura, transparent: true, opacity: 0.42 })
      );
      ring.position.set(0, 1.32, -1.6);
      this.envGroup.add(ring);
    }

    const count = theme === "night" ? 120 : 55;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 8;
      positions[i * 3 + 1] = Math.random() * 4 - 0.4;
      positions[i * 3 + 2] = -1.2 - Math.random() * 5;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const pMat = new THREE.PointsMaterial({
      color: theme === "pastel" ? 0xffffff : aura,
      size: theme === "night" ? 0.04 : 0.075,
      transparent: true,
      opacity: 0.7
    });
    this.bgParticles = new THREE.Points(pGeo, pMat);
    this.envGroup.add(this.bgParticles);
  }

  _drawFace() {
    const ctx = this.faceCtx;
    const r = this.recipe;
    const c = this.curr;
    ctx.clearRect(0, 0, 512, 512);

    const blushAlpha = this.expression === "shy" ? 0.65 : this.expression === "happy" ? 0.42 : 0.22;
    [138, 374].forEach((bx) => {
      const grad = ctx.createRadialGradient(bx, 305, 6, bx, 305, 44);
      grad.addColorStop(0, r.blushColor || "#ff8aa8");
      grad.addColorStop(1, "rgba(255,138,168,0)");
      ctx.globalAlpha = blushAlpha;
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(bx, 305, 44, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;

    // ほっぺマーク
    if (r.cheekMark && r.cheekMark !== "none") {
      ctx.save();
      if (r.cheekMark === "lines") {
        ctx.strokeStyle = "#d96b78";
        ctx.lineWidth = 4;
        ctx.lineCap = "round";
        for (let i = 0; i < 4; i++) {
          const lx = 122 + i * 11;
          ctx.beginPath();
          ctx.moveTo(lx + 4, 294);
          ctx.lineTo(lx - 3, 314);
          ctx.stroke();
        }
      } else if (r.cheekMark === "bandaid") {
        ctx.translate(142, 306);
        ctx.rotate(-0.18);
        ctx.fillStyle = "#f5d0a9";
        ctx.strokeStyle = "#c99b6d";
        ctx.lineWidth = 3;
        ctx.fillRect(-26, -10, 52, 20);
        ctx.strokeRect(-26, -10, 52, 20);
      } else if (r.cheekMark === "heart") {
        ctx.fillStyle = "#f43f5e";
        ctx.font = "bold 26px sans-serif";
        ctx.fillText("♥", 128, 316);
      } else if (r.cheekMark === "star") {
        ctx.fillStyle = "#fbbf24";
        ctx.font = "bold 28px sans-serif";
        ctx.fillText("★", 126, 316);
      }
      ctx.restore();
    }

    const drawEye = (cx, isLeft) => {
      const blink = Math.min(1, Math.max(0, isLeft ? c.blinkL : c.blinkR));
      const color = isLeft ? r.eyeColorLeft : r.eyeColorRight;
      const gx = THREE.MathUtils.clamp(c.gazeX * 14, -14, 14);
      const gy = THREE.MathUtils.clamp(c.gazeY * 10, -10, 10);

      ctx.save();
      ctx.translate(cx, 232);

      if (this.expression === "happy" || blink > 0.82) {
        ctx.strokeStyle = "#1e1b2e";
        ctx.lineWidth = 10;
        ctx.lineCap = "round";
        ctx.beginPath();
        if (this.expression === "happy") {
          ctx.arc(0, 10, 36, Math.PI * 1.12, Math.PI * 1.88);
        } else {
          ctx.moveTo(-36, 4);
          ctx.quadraticCurveTo(0, 16, 36, 4);
        }
        ctx.stroke();
        ctx.restore();
        return;
      }

      const openY = Math.max(0.12, 1 - blink) * (this.expression === "smug" ? 0.68 : this.expression === "surprised" ? 1.12 : 1.0);
      ctx.scale(1, openY);

      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.ellipse(0, 0, 40, 44, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.beginPath();
      ctx.ellipse(0, 0, 39, 43, 0, 0, Math.PI * 2);
      ctx.clip();

      const irisGrad = ctx.createLinearGradient(0, -34, 0, 36);
      irisGrad.addColorStop(0, "#0f172a");
      irisGrad.addColorStop(0.35, color || "#38bdf8");
      irisGrad.addColorStop(1, "#ffffff");
      ctx.fillStyle = irisGrad;
      ctx.beginPath();
      ctx.ellipse(gx, gy + 2, 26, 32, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#0b1020";
      ctx.beginPath();
      ctx.ellipse(gx, gy + 2, 11, 14, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#ffffff";
      if (r.eyeHighlightStyle === "cyber") {
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(gx, gy + 2, 17, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(gx - 11, gy - 12, 6, 0, Math.PI * 2);
        ctx.fill();
      } else if (r.eyeHighlightStyle === "star") {
        ctx.font = "bold 24px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("✦", gx - 10, gy - 4);
      } else if (r.eyeHighlightStyle === "heart") {
        ctx.font = "bold 20px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("♥", gx - 10, gy - 4);
      } else {
        ctx.beginPath();
        ctx.arc(gx - 11, gy - 13, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(gx + 10, gy + 12, 4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      ctx.strokeStyle = "#181825";
      ctx.lineWidth = 11;
      ctx.lineCap = "round";
      const tilt = r.eyeShape === "sharp" ? 10 : r.eyeShape === "droopy" ? -9 : r.eyeShape === "cat" ? 14 : 0;
      const dir = isLeft ? -1 : 1;
      ctx.beginPath();
      ctx.moveTo(-43, -10 + dir * tilt);
      ctx.quadraticCurveTo(0, -48, 43, -10 - dir * tilt);
      ctx.stroke();

      ctx.restore();

      ctx.save();
      ctx.strokeStyle = r.hairColor || "#242c44";
      ctx.lineWidth = 7;
      ctx.lineCap = "round";
      const browY = this.expression === "surprised" ? 156 : 168;
      const browAng = this.expression === "angry" ? 14 * (isLeft ? 1 : -1) : this.expression === "shy" ? -10 * (isLeft ? 1 : -1) : 0;
      ctx.beginPath();
      ctx.moveTo(cx - 32, browY - browAng);
      ctx.quadraticCurveTo(cx, browY - 12, cx + 32, browY + browAng);
      ctx.stroke();
      ctx.restore();
    };

    drawEye(172, true);
    drawEye(340, false);

    ctx.fillStyle = "rgba(120, 75, 65, 0.35)";
    ctx.beginPath();
    ctx.ellipse(256, 294, 4, 6, 0, 0, Math.PI * 2);
    ctx.fill();

    const open = Math.min(1, Math.max(0, c.mouth));
    ctx.save();
    ctx.translate(256, 354);
    ctx.strokeStyle = "#4a252a";
    ctx.lineWidth = 6;
    ctx.lineCap = "round";

    if (open > 0.08) {
      const mw = 22 + open * 16 + c.smile * 8;
      const mh = 8 + open * 28;
      ctx.fillStyle = "#881337";
      ctx.beginPath();
      ctx.ellipse(0, 0, mw, mh, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#fb7185";
      ctx.beginPath();
      ctx.ellipse(0, mh * 0.45, mw * 0.62, mh * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      if (this.expression === "angry") {
        ctx.moveTo(-22, 6);
        ctx.quadraticCurveTo(0, -8, 22, 6);
      } else if (this.expression === "surprised") {
        ctx.arc(0, 2, 10, 0, Math.PI * 2);
      } else {
        const curve = (this.expression === "happy" || this.expression === "smug" || c.smile > 0.35) ? 14 : 6;
        ctx.moveTo(-24, -2);
        ctx.quadraticCurveTo(0, curve, 24, -2);
      }
      ctx.stroke();
    }
    ctx.restore();

    this.faceTex.needsUpdate = true;
  }

  _bindPointer() {
    let dragging = false;
    const onMove = (x, y) => {
      const rect = this.canvas.getBoundingClientRect();
      const nx = ((x - rect.left) / rect.width) * 2 - 1;
      const ny = ((y - rect.top) / rect.height) * 2 - 1;
      this.target.yaw = THREE.MathUtils.clamp(nx * 0.55, -0.65, 0.65);
      this.target.pitch = THREE.MathUtils.clamp(ny * 0.35, -0.45, 0.45);
      this.target.gazeX = nx;
      this.target.gazeY = ny;
    };
    this.canvas.addEventListener("pointerdown", (e) => {
      dragging = true;
      onMove(e.clientX, e.clientY);
    });
    window.addEventListener("pointermove", (e) => {
      if (dragging) onMove(e.clientX, e.clientY);
    });
    window.addEventListener("pointerup", () => { dragging = false; });
  }

  _animate() {
    requestAnimationFrame(() => this._animate());
    const dt = Math.min(0.05, this.clock.getDelta());
    const t = this.clock.elapsedTime;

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
          this.blinkTimer = 2.2 + Math.random() * 3.0;
        }
      }
    }

    if (this.demoTalk) {
      this.target.mouth = Math.max(0, Math.sin(t * 14) * 0.45 + Math.sin(t * 23) * 0.3 + 0.25);
    }

    const lerp = 1 - Math.exp(-14 * dt);
    const prevYaw = this.curr.yaw;
    for (const k of Object.keys(this.curr)) {
      this.curr[k] += (this.target[k] - this.curr[k]) * lerp;
    }

    const breath = Math.sin(t * 2.1) * 0.018;
    const talkBounce = this.curr.mouth * 0.025;
    this.rootGroup.position.y = breath + talkBounce;

    if (this.headPivot) {
      this.headPivot.rotation.y = this.curr.yaw;
      this.headPivot.rotation.x = this.curr.pitch;
      this.headPivot.rotation.z = this.curr.roll;
      this.torsoGroup.rotation.y = this.curr.yaw * 0.28;
      this.torsoGroup.rotation.z = this.curr.roll * 0.22;
    }

    const yawVel = (this.curr.yaw - prevYaw) / Math.max(0.008, dt);
    this.spring.vx += (-yawVel * 0.25 - this.spring.x * 28 - this.spring.vx * 6.5) * dt;
    this.spring.x += this.spring.vx * dt;
    this.swayParts.forEach((p) => {
      p.obj.rotation.z = p.baseZ + this.spring.x * p.factor + Math.sin(t * 2.6) * 0.02 * p.factor;
    });

    if (this.bgParticles) {
      this.bgParticles.rotation.y = t * 0.04;
    }

    this._drawFace();
    this.renderer.render(this.scene, this.camera);
  }
}
