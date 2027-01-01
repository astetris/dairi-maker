import * as THREE from "three";

export const DEFAULT_RECIPE = {
  name: "サイバー代理",
  tagline: "近未来スタジオの相棒",
  skinColor: "#ffe8db",
  blushColor: "#ff88a8",
  cheekMark: "none",
  mouthStyle: "normal",
  hairStyle: "wolf",
  bangsStyle: "parted",
  hairColor: "#242c44",
  hairSubColor: "#38bdf8",
  hairGloss: true,
  ahoge: true,
  outlineEnabled: true,
  outlineColor: "#1b1d30",
  eyeShape: "sharp",
  eyeSize: 1.0,
  eyeColorLeft: "#38bdf8",
  eyeColorRight: "#a855f7",
  eyeHighlightStyle: "cyber",
  eyelinerColor: "#171422",
  outfitStyle: "cyber_jacket",
  outfitPrimaryColor: "#1b2238",
  outfitSecondaryColor: "#e2e8f0",
  outfitAccentColor: "#38bdf8",
  outfitInnerColor: "#2c2e38",
  glasses: "underrim",
  glassesColor: "#cbd5e1",
  earring: "none",
  earringColor: "#ef4444",
  headwear: "headphones",
  headwearColor: "#38bdf8",
  neckwear: "choker",
  effect: "none",
  bgTheme: "cyber",
  auraColor: "#38bdf8",
  customParts: []
};

function createToonGradient() {
  // 柔らかい4段階アニメ陰影ランプ（影が黒く潰れにくい）
  const data = new Uint8Array([
    158, 152, 174, 255,
    198, 194, 212, 255,
    236, 234, 242, 255,
    255, 255, 255, 255
  ]);
  const tex = new THREE.DataTexture(data, 4, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

function createBokehTexture() {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.35, "rgba(255,255,255,0.7)");
  g.addColorStop(0.75, "rgba(255,255,255,0.18)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSkyDomeTexture(topHex, midHex, botHex) {
  const c = document.createElement("canvas");
  c.width = 32;
  c.height = 256;
  const ctx = c.getContext("2d");
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, topHex);
  g.addColorStop(0.52, midHex);
  g.addColorStop(1, botHex);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// アニメ調の頭蓋骨・頬・顎シルエット変形関数（顔パッチと完全共有）
function deformAnimeHead(x, y, z, r = 0.42) {
  let nx = x, ny = y, nz = z;
  // 横幅をほんのりスリム、縦長に
  nx *= 0.96;
  ny *= 1.03;
  // 顎にかけてすっと細く＆頬を柔らかく丸く
  if (ny < 0.04) {
    const t = Math.min(1, (0.04 - ny) / (r * 1.08));
    const t2 = t * t;
    nx *= 1 - t2 * 0.34;
    nz *= 1 - t2 * 0.16;
    if (nz > 0) nz += Math.sin(t * Math.PI) * 0.015;
    ny -= t2 * 0.025;
  }
  // 顔前面をわずかにフラット寄りに（目が綺麗に映える）
  if (nz > 0.15 && ny > -0.22 && ny < 0.25) {
    nz *= 0.96;
  }
  return [nx, ny, nz];
}

// 法線方向押し出しによるアニメ輪郭線ジオメトリ生成
function buildOutlineGeometry(sourceGeo, thickness = 0.011) {
  const geo = sourceGeo.clone();
  if (!geo.attributes.normal) geo.computeVertexNormals();
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    pos.setXYZ(
      i,
      pos.getX(i) + norm.getX(i) * thickness,
      pos.getY(i) + norm.getY(i) * thickness,
      pos.getZ(i) + norm.getZ(i) * thickness
    );
  }
  pos.needsUpdate = true;
  return geo;
}

// 滑らかに湾曲し毛先へ細くなる立体のアニメ髪束ジオメトリ（頂点カラーグラデ付き）
function createHairStrandGeometry({
  length = 0.42,
  width = 0.11,
  thickness = 0.05,
  bendX = 0,
  bendZ = 0.07,
  curlZ = -0.04,
  segments = 10,
  colorTop = "#242c44",
  colorBottom = "#38bdf8",
  gloss = true
}) {
  const rings = segments + 1;
  const sides = 6; // 六角断面のふっくらしたリボン束
  const positions = [];
  const colors = [];
  const indices = [];

  const cTop = new THREE.Color(colorTop);
  const cBot = new THREE.Color(colorBottom);
  const cGloss = cTop.clone().lerp(new THREE.Color("#ffffff"), 0.36);
  const tmpC = new THREE.Color();

  for (let i = 0; i <= segments; i++) {
    const t = i / segments; // 0(根元) -> 1(毛先)
    // 根元は少し丸く、途中で幅最大、毛先はシャープに尖る
    const taperW = t < 0.18
      ? 0.65 + (t / 0.18) * 0.35
      : Math.pow(Math.max(0.02, 1 - (t - 0.18) / 0.82), 0.78);
    const taperT = Math.max(0.03, Math.sin(Math.min(1, t * 1.15) * Math.PI * 0.88));

    const cx = bendX * t * t;
    const cy = -length * t;
    const cz = bendZ * Math.sin(t * Math.PI * 0.85) + curlZ * t * t;

    const rw = (width * 0.5) * taperW;
    const rt = (thickness * 0.5) * taperT;

    // 根元→毛先グラデ＋天使の輪ハイライト帯
    tmpC.copy(cTop).lerp(cBot, Math.pow(t, 1.55));
    if (gloss) {
      const band = Math.exp(-Math.pow((t - 0.28) / 0.085, 2));
      tmpC.lerp(cGloss, band * 0.55);
    }

    for (let j = 0; j < sides; j++) {
      const ang = (j / sides) * Math.PI * 2;
      const px = cx + Math.cos(ang) * rw;
      const pz = cz + Math.sin(ang) * rt;
      positions.push(px, cy, pz);
      colors.push(tmpC.r, tmpC.g, tmpC.b);
    }
  }

  for (let i = 0; i < segments; i++) {
    const rowA = i * sides;
    const rowB = (i + 1) * sides;
    for (let j = 0; j < sides; j++) {
      const jNext = (j + 1) % sides;
      const a = rowA + j, b = rowA + jNext;
      const c = rowB + j, d = rowB + jNext;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  // 先端を閉じる
  const tipIdx = positions.length / 3;
  positions.push(bendX, -length * 1.02, bendZ * Math.sin(Math.PI * 0.85) + curlZ);
  colors.push(cBot.r, cBot.g, cBot.b);
  const lastRow = segments * sides;
  for (let j = 0; j < sides; j++) {
    indices.push(lastRow + j, tipIdx, lastRow + ((j + 1) % sides));
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export class DairiAvatarEngine {
  constructor(canvas) {
    this.canvas = canvas;
    this.recipe = { ...DEFAULT_RECIPE };
    this.expression = "neutral";
    this.effect = "none";
    this.camPreset = "bust";
    this.autoBlink = true;
    this.demoTalk = false;

    this.target = { yaw: 0, pitch: 0, roll: 0, blinkL: 0, blinkR: 0, mouth: 0, smile: 0, gazeX: 0, gazeY: 0 };
    this.curr = { yaw: 0, pitch: 0, roll: 0, blinkL: 0, blinkR: 0, mouth: 0, smile: 0, gazeX: 0, gazeY: 0 };
    this.spring = { vx: 0, x: 0 };
    this.camGoal = { y: 1.38, z: 3.15, lookY: 1.28 };
    this.camCurr = { y: 1.38, z: 3.15, lookY: 1.28 };

    this.blinkTimer = 2.4;
    this.clock = new THREE.Clock();
    this.swayParts = [];
    this.spinParts = [];
    this.fxSprites = [];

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
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 60);
    this.camera.position.set(0, this.camCurr.y, this.camCurr.z);
    this.camera.lookAt(0, this.camCurr.lookY, 0);

    this.gradientMap = createToonGradient();
    this.bokehTex = createBokehTexture();

    // アニメ調ソフト3点＋フィル照明
    const hemi = new THREE.HemisphereLight(0xf0f6ff, 0x312e59, 1.08);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xfffaf2, 1.15);
    key.position.set(2.0, 3.2, 3.4);
    this.scene.add(key);

    const fill = new THREE.DirectionalLight(0xc7d2fe, 0.42);
    fill.position.set(-2.4, 1.5, 2.2);
    this.scene.add(fill);

    this.rimLight = new THREE.DirectionalLight(0x38bdf8, 1.15);
    this.rimLight.position.set(-2.2, 2.4, -2.4);
    this.scene.add(this.rimLight);

    this.rootGroup = new THREE.Group();
    this.scene.add(this.rootGroup);

    this.envGroup = new THREE.Group();
    this.scene.add(this.envGroup);

    this.fxGroup = new THREE.Group();
    this.scene.add(this.fxGroup);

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

  _toon(color, emissive = null, emissiveIntensity = 0, extra = {}) {
    const opts = { color: new THREE.Color(color || "#ffffff"), gradientMap: this.gradientMap, ...extra };
    if (emissive) {
      opts.emissive = new THREE.Color(emissive);
      opts.emissiveIntensity = emissiveIntensity;
    }
    return new THREE.MeshToonMaterial(opts);
  }

  _outlineMat(customColor = null) {
    const col = customColor || this.recipe.outlineColor || "#1b1d30";
    return new THREE.MeshBasicMaterial({ color: new THREE.Color(col), side: THREE.BackSide });
  }

  _createOutlinedMesh(geo, mat, thickness = 0.011, outlineColor = null) {
    const mesh = new THREE.Mesh(geo, mat);
    if (this.recipe.outlineEnabled !== false && thickness > 0) {
      const outGeo = buildOutlineGeometry(geo, thickness);
      const outMesh = new THREE.Mesh(outGeo, this._outlineMat(outlineColor));
      mesh.add(outMesh);
    }
    return mesh;
  }

  _initFaceCanvas() {
    this.faceCanvas = document.createElement("canvas");
    this.faceCanvas.width = 1024;
    this.faceCanvas.height = 1024;
    this.faceCtx = this.faceCanvas.getContext("2d");
    this.faceTex = new THREE.CanvasTexture(this.faceCanvas);
    this.faceTex.colorSpace = THREE.SRGBColorSpace;
    this.faceTex.anisotropy = 4;
  }

  setRecipe(newRecipe) {
    this.recipe = { ...DEFAULT_RECIPE, ...newRecipe };
    if (!Array.isArray(this.recipe.customParts)) this.recipe.customParts = [];
    if (newRecipe && newRecipe.effect !== undefined) {
      this.effect = newRecipe.effect || "none";
    }
    this._buildAvatar();
    this._buildEnvironment();
    this._buildEffects();
  }

  setExpression(expr) {
    this.expression = expr;
  }

  setEffect(fx) {
    this.effect = fx || "none";
    this.recipe.effect = this.effect;
    this._buildEffects();
  }

  setCameraPreset(preset) {
    this.camPreset = preset;
    if (preset === "closeup") {
      this.camGoal = { y: 1.44, z: 2.25, lookY: 1.40 };
    } else if (preset === "upper") {
      this.camGoal = { y: 1.24, z: 4.15, lookY: 1.12 };
    } else {
      this.camGoal = { y: 1.38, z: 3.15, lookY: 1.28 };
    }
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
    const sy = Math.max(0, (ch - side) * 0.28);
    ctx.drawImage(this.canvas, sx, sy, side, side, 0, 0, size, size);
    return tmp.toDataURL("image/jpeg", 0.78);
  }

  _clearGroup(g) {
    while (g.children.length > 0) {
      const obj = g.children[0];
      g.remove(obj);
      obj.traverse((c) => {
        if (c.geometry) c.geometry.dispose();
        if (c.material) {
          const mats = Array.isArray(c.material) ? c.material : [c.material];
          mats.forEach((m) => {
            if (m.map && m.map !== this.faceTex && m.map !== this.bokehTex) m.map.dispose();
            m.dispose();
          });
        }
      });
    }
  }

  _buildAvatar() {
    this._clearGroup(this.rootGroup);
    this.swayParts = [];
    this.spinParts = [];
    const r = this.recipe;
    this.rimLight.color.set(r.auraColor || "#38bdf8");

    const skinCol = new THREE.Color(r.skinColor || "#ffe8db");
    const skinOutline = skinCol.clone().multiplyScalar(0.45).getStyle();
    const skinMat = this._toon(r.skinColor);
    const hairVertMat = this._toon("#ffffff", null, 0, { vertexColors: true });
    const hairSolidMat = this._toon(r.hairColor);
    const hairSubMat = this._toon(r.hairSubColor);
    const out1 = this._toon(r.outfitPrimaryColor);
    const out2 = this._toon(r.outfitSecondaryColor);
    const accent = this._toon(r.outfitAccentColor, r.outfitAccentColor, 0.35);

    // ===== 胴体グループ =====
    this.torsoGroup = new THREE.Group();
    this.rootGroup.add(this.torsoGroup);

    // 首＋鎖骨下の影リング
    const neck = this._createOutlinedMesh(new THREE.CylinderGeometry(0.092, 0.115, 0.28, 22), skinMat, 0.008, skinOutline);
    neck.position.set(0, 0.95, -0.02);
    this.torsoGroup.add(neck);

    const neckShadow = new THREE.Mesh(
      new THREE.CylinderGeometry(0.098, 0.095, 0.07, 20),
      this._toon(skinCol.clone().multiplyScalar(0.84))
    );
    neckShadow.position.set(0, 1.03, -0.015);
    this.torsoGroup.add(neckShadow);

    // デコルテ（首元の肌見え）
    const chestSkin = new THREE.Mesh(new THREE.SphereGeometry(0.18, 20, 16), skinMat);
    chestSkin.scale.set(1.1, 0.65, 0.72);
    chestSkin.position.set(0, 0.82, 0.02);
    this.torsoGroup.add(chestSkin);

    // 胴体ベース（くびれのある立体シルエット）
    const bodyGeo = new THREE.CylinderGeometry(0.27, 0.36, 0.98, 28, 8);
    const bPos = bodyGeo.attributes.position;
    for (let i = 0; i < bPos.count; i++) {
      let x = bPos.getX(i), y = bPos.getY(i), z = bPos.getZ(i);
      const t = (y + 0.49) / 0.98; // 0(下) -> 1(肩)
      const waist = 1 - Math.sin(t * Math.PI) * 0.12;
      x *= 1.18 * waist;
      z *= 0.66 * waist;
      if (t > 0.72 && z > 0) z += 0.035 * Math.sin((t - 0.72) / 0.28 * Math.PI);
      bPos.setXYZ(i, x, y, z);
    }
    bodyGeo.computeVertexNormals();
    const body = this._createOutlinedMesh(bodyGeo, out1, 0.013);
    body.position.set(0, 0.39, -0.02);
    this.torsoGroup.add(body);

    // 肩と腕（自然な傾斜＋袖口）
    this.armGroups = [];
    [-1, 1].forEach((s) => {
      const armPivot = new THREE.Group();
      armPivot.position.set(s * 0.34, 0.76, -0.02);

      const shoulder = this._createOutlinedMesh(new THREE.SphereGeometry(0.145, 20, 16), out1, 0.011);
      armPivot.add(shoulder);

      const upperArm = this._createOutlinedMesh(new THREE.CylinderGeometry(0.105, 0.095, 0.72, 18), out1, 0.011);
      upperArm.position.set(s * 0.05, -0.34, 0.01);
      upperArm.rotation.z = s * 0.11;
      armPivot.add(upperArm);

      const cuff = this._createOutlinedMesh(new THREE.CylinderGeometry(0.102, 0.092, 0.08, 16), out2, 0.008);
      cuff.position.set(s * 0.09, -0.68, 0.01);
      cuff.rotation.z = s * 0.11;
      armPivot.add(cuff);

      this.torsoGroup.add(armPivot);
      this.armGroups.push({ obj: armPivot, side: s });
    });

    // 衣装ディテール（高精細）
    if (r.outfitStyle === "cyber_jacket") {
      // インナーシャツ
      const inner = this._createOutlinedMesh(new THREE.BoxGeometry(0.24, 0.76, 0.28), out2, 0.008);
      inner.position.set(0, 0.46, 0.09);
      this.torsoGroup.add(inner);

      // 左右のジャケット前合わせ
      [-1, 1].forEach((s) => {
        const panel = this._createOutlinedMesh(new THREE.BoxGeometry(0.16, 0.80, 0.16), out1, 0.009);
        panel.position.set(s * 0.18, 0.44, 0.16);
        panel.rotation.y = -s * 0.22;
        this.torsoGroup.add(panel);

        const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.72, 0.03), accent);
        stripe.position.set(s * 0.115, 0.46, 0.245);
        this.torsoGroup.add(stripe);

        const badge = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.024, 0.02), accent);
        badge.position.set(s * 0.21, 0.68, 0.23);
        this.torsoGroup.add(badge);
      });

      // ハイネック立て襟＋ネオンエッジ
      const collar = this._createOutlinedMesh(
        new THREE.CylinderGeometry(0.18, 0.21, 0.16, 24, 1, true, Math.PI * 0.22, Math.PI * 1.56),
        this._toon(r.outfitPrimaryColor, null, 0, { side: THREE.DoubleSide }),
        0.008
      );
      collar.rotation.y = Math.PI;
      collar.position.set(0, 0.89, -0.01);
      this.torsoGroup.add(collar);

      const neonRing = new THREE.Mesh(new THREE.TorusGeometry(0.185, 0.014, 8, 28, Math.PI * 1.5), accent);
      neonRing.rotation.set(Math.PI / 2, 0, Math.PI * 0.75);
      neonRing.position.set(0, 0.96, -0.01);
      this.torsoGroup.add(neonRing);
    } else if (r.outfitStyle === "hoodie") {
      // 重ね着の白Tチラ見え
      const innerMat = this._toon(r.outfitInnerColor || "#2c2e38");
      const tee = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.185, 0.15, 22), innerMat);
      tee.position.set(0, 0.83, 0.04);
      this.torsoGroup.add(tee);

      // ふっくら立体フード（後ろ＋首元折り返し）
      const hoodBack = this._createOutlinedMesh(new THREE.SphereGeometry(0.28, 22, 18), out1, 0.012);
      hoodBack.scale.set(1.15, 0.65, 0.85);
      hoodBack.position.set(0, 0.84, -0.15);
      this.torsoGroup.add(hoodBack);

      const hoodRim = this._createOutlinedMesh(new THREE.TorusGeometry(0.215, 0.072, 14, 28), out1, 0.01);
      hoodRim.rotation.x = Math.PI / 2.25;
      hoodRim.position.set(0, 0.83, -0.03);
      this.torsoGroup.add(hoodRim);

      // 中央シーム＆カンガルーポケット
      const pocket = this._createOutlinedMesh(new THREE.BoxGeometry(0.36, 0.22, 0.07), out1, 0.008);
      pocket.position.set(0, 0.24, 0.22);
      this.torsoGroup.add(pocket);

      // パーカー紐＋金具チップ（物理揺れ）
      [-1, 1].forEach((s) => {
        const cordPivot = new THREE.Group();
        cordPivot.position.set(s * 0.075, 0.78, 0.225);
        const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.28, 8), out2);
        cord.position.y = -0.14;
        const aglet = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.04, 8), accent);
        aglet.position.y = -0.28;
        cordPivot.add(cord, aglet);
        this.torsoGroup.add(cordPivot);
        this.swayParts.push({ obj: cordPivot, baseZ: s * 0.03, factor: 0.55 });
      });
    } else if (r.outfitStyle === "blazer") {
      const shirt = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.48, 4), out2);
      shirt.rotation.set(Math.PI, Math.PI / 4, 0);
      shirt.position.set(0, 0.72, 0.16);
      this.torsoGroup.add(shirt);
      // 襟ラペル
      [-1, 1].forEach((s) => {
        const lapel = this._createOutlinedMesh(new THREE.BoxGeometry(0.09, 0.34, 0.05), out1, 0.007);
        lapel.position.set(s * 0.11, 0.68, 0.22);
        lapel.rotation.z = s * 0.32;
        this.torsoGroup.add(lapel);
      });
      // ネクタイ
      const knot = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.045, 0.04), accent);
      knot.position.set(0, 0.79, 0.22);
      const tie = this._createOutlinedMesh(new THREE.ConeGeometry(0.045, 0.36, 4), accent, 0.006);
      tie.rotation.x = Math.PI;
      tie.position.set(0, 0.60, 0.24);
      this.torsoGroup.add(knot, tie);
      // 金ボタン
      [0.44, 0.30].forEach((by) => {
        const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.015, 12), this._toon("#fbbf24"));
        btn.rotation.x = Math.PI / 2;
        btn.position.set(0, by, 0.24);
        this.torsoGroup.add(btn);
      });
    } else if (r.outfitStyle === "sailor") {
      const collar = this._createOutlinedMesh(new THREE.CylinderGeometry(0.32, 0.39, 0.24, 18), out2, 0.01);
      collar.scale.set(1.12, 1, 0.78);
      collar.position.set(0, 0.76, -0.02);
      this.torsoGroup.add(collar);
      const line = new THREE.Mesh(new THREE.TorusGeometry(0.31, 0.012, 8, 28), accent);
      line.rotation.x = Math.PI / 2;
      line.scale.set(1.12, 0.78, 1);
      line.position.set(0, 0.68, -0.02);
      this.torsoGroup.add(line);
      [-1, 1].forEach((s) => {
        const bow = this._createOutlinedMesh(new THREE.ConeGeometry(0.075, 0.16, 4), accent, 0.006);
        bow.rotation.z = s * Math.PI / 2;
        bow.position.set(s * 0.07, 0.68, 0.25);
        this.torsoGroup.add(bow);
      });
    } else {
      const neckRib = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.024, 10, 24), out2);
      neckRib.rotation.x = Math.PI / 2;
      neckRib.position.set(0, 0.85, 0.0);
      this.torsoGroup.add(neckRib);
      const print = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.20, 0.025), accent);
      print.position.set(0, 0.56, 0.235);
      this.torsoGroup.add(print);
    }

    // 首元アクセ
    if (r.neckwear === "choker") {
      const ch = this._createOutlinedMesh(new THREE.TorusGeometry(0.108, 0.019, 10, 24), this._toon("#111827"), 0.005);
      ch.rotation.x = Math.PI / 2;
      ch.position.set(0, 0.94, -0.02);
      this.torsoGroup.add(ch);
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.026), accent);
      gem.position.set(0, 0.94, 0.098);
      this.torsoGroup.add(gem);
    } else if (r.neckwear === "scarf") {
      const sc = this._createOutlinedMesh(new THREE.TorusGeometry(0.165, 0.068, 12, 26), accent, 0.009);
      sc.rotation.x = Math.PI / 2;
      sc.position.set(0, 0.88, -0.01);
      this.torsoGroup.add(sc);
      const tail = this._createOutlinedMesh(new THREE.BoxGeometry(0.11, 0.34, 0.04), accent, 0.007);
      tail.position.set(0.09, 0.68, 0.21);
      tail.rotation.z = 0.08;
      this.torsoGroup.add(tail);
      this.swayParts.push({ obj: tail, baseZ: 0.08, factor: 0.5 });
    } else if (r.neckwear === "tie") {
      const tie = this._createOutlinedMesh(new THREE.ConeGeometry(0.04, 0.34, 4), accent, 0.006);
      tie.rotation.x = Math.PI;
      tie.position.set(0, 0.68, 0.235);
      this.torsoGroup.add(tie);
    }

    // ===== 頭部ピボット =====
    this.headPivot = new THREE.Group();
    this.headPivot.position.set(0, 1.04, 0);
    this.rootGroup.add(this.headPivot);

    // アニメ調の立体ヘッド
    const headGeo = new THREE.SphereGeometry(0.42, 48, 40);
    const hPos = headGeo.attributes.position;
    for (let i = 0; i < hPos.count; i++) {
      const [nx, ny, nz] = deformAnimeHead(hPos.getX(i), hPos.getY(i), hPos.getZ(i), 0.42);
      hPos.setXYZ(i, nx, ny, nz);
    }
    headGeo.computeVertexNormals();
    const headMesh = this._createOutlinedMesh(headGeo, skinMat, 0.012, skinOutline);
    headMesh.position.set(0, 0.36, 0);
    this.headPivot.add(headMesh);

    // 耳
    [-1, 1].forEach((s) => {
      const ear = this._createOutlinedMesh(new THREE.SphereGeometry(0.072, 14, 12), skinMat, 0.007, skinOutline);
      ear.scale.set(0.52, 1.18, 0.72);
      ear.position.set(s * 0.385, 0.33, -0.02);
      this.headPivot.add(ear);
    });

    // ピアス
    if (r.earring === "hollow_diamond") {
      const studMat = this._toon("#18181b");
      [-1, 1].forEach((s) => {
        const stud = new THREE.Mesh(new THREE.SphereGeometry(0.017, 12, 10), studMat);
        stud.position.set(s * 0.392, 0.255, 0.028);
        this.headPivot.add(stud);
      });
      const frameMat = this._toon(r.earringColor || "#c81e2b", r.earringColor || "#c81e2b", 0.28);
      const ep = new THREE.Group();
      ep.position.set(-0.408, 0.235, 0.032);
      const ringConnector = new THREE.Mesh(new THREE.TorusGeometry(0.013, 0.004, 6, 12), studMat);
      ringConnector.rotation.y = Math.PI / 2;
      ringConnector.position.y = -0.006;
      ep.add(ringConnector);
      // 4本のシャープな辺で中抜きひし形フレームを構成
      const segs = [
        { x:  0.026, y: -0.048, rz:  0.58 },
        { x: -0.026, y: -0.048, rz: -0.58 },
        { x:  0.026, y: -0.118, rz: -0.58 },
        { x: -0.026, y: -0.118, rz:  0.58 }
      ];
      segs.forEach((sg) => {
        const bar = this._createOutlinedMesh(new THREE.BoxGeometry(0.014, 0.088, 0.014), frameMat, 0.004);
        bar.position.set(sg.x, sg.y, 0);
        bar.rotation.z = sg.rz;
        ep.add(bar);
      });
      this.headPivot.add(ep);
      this.swayParts.push({ obj: ep, baseZ: 0, factor: 1.25 });
    } else if (r.earring && r.earring !== "none") {
      const eMat = this._toon(r.earringColor || "#ef4444", r.earringColor || "#ef4444", 0.4);
      const sides = (r.earring === "diamond_left" || r.earring === "cross") ? [-1] : [-1, 1];
      sides.forEach((s) => {
        const ep = new THREE.Group();
        ep.position.set(s * 0.402, 0.25, 0.02);
        if (r.earring === "diamond" || r.earring === "diamond_left") {
          const gem = this._createOutlinedMesh(new THREE.OctahedronGeometry(0.044), eMat, 0.005);
          gem.scale.set(0.68, 1.3, 0.48);
          gem.position.y = -0.045;
          ep.add(gem);
        } else if (r.earring === "ring") {
          const ring = this._createOutlinedMesh(new THREE.TorusGeometry(0.04, 0.009, 8, 20), eMat, 0.004);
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
        this.swayParts.push({ obj: ep, baseZ: 0, factor: 1.15 });
      });
    }

    // 顔前面フィットパッチ（同じ変形関数で100%密着・浮きなし）
    const faceGeo = new THREE.SphereGeometry(
      0.425, 36, 32,
      Math.PI * 0.5 - Math.PI * 0.34, Math.PI * 0.68,
      Math.PI * 0.24, Math.PI * 0.56
    );
    const fPos = faceGeo.attributes.position;
    for (let i = 0; i < fPos.count; i++) {
      const [nx, ny, nz] = deformAnimeHead(fPos.getX(i), fPos.getY(i), fPos.getZ(i), 0.425);
      fPos.setXYZ(i, nx, ny, nz + 0.004);
    }
    faceGeo.computeVertexNormals();
    const faceMat = new THREE.MeshBasicMaterial({ map: this.faceTex, transparent: true, depthWrite: false });
    const faceMesh = new THREE.Mesh(faceGeo, faceMat);
    faceMesh.position.set(0, 0.36, 0);
    this.headPivot.add(faceMesh);

    // ===== 高精細アニメヘアシステム（湾曲髪束＋グラデ＋天使の輪） =====
    const hairGroup = new THREE.Group();
    hairGroup.position.set(0, 0.36, 0);
    this.headPivot.add(hairGroup);

    const hairOutline = new THREE.Color(r.hairColor || "#242c44").multiplyScalar(0.35).getStyle();
    const addStrand = (parent, opts, posVec, rotVec = [0, 0, 0], outlineT = 0.008) => {
      const g = createHairStrandGeometry({
        colorTop: r.hairColor,
        colorBottom: r.hairSubColor,
        gloss: r.hairGloss !== false,
        ...opts
      });
      const m = this._createOutlinedMesh(g, hairVertMat, outlineT, hairOutline);
      m.position.set(posVec[0], posVec[1], posVec[2]);
      m.rotation.set(rotVec[0], rotVec[1], rotVec[2]);
      parent.add(m);
      return m;
    };

    // 頭頂ベースドーム（おでこより後ろ側を綺麗に包む）
    const crownGeo = new THREE.SphereGeometry(0.452, 34, 28, 0, Math.PI * 2, 0, Math.PI * 0.56);
    const cPos = crownGeo.attributes.position;
    for (let i = 0; i < cPos.count; i++) {
      let x = cPos.getX(i), y = cPos.getY(i), z = cPos.getZ(i);
      x *= 0.99;
      y *= 1.05;
      // 前側は生え際より高く持ち上げて顔が暗くならないように
      if (z > 0.16 && y < 0.28) {
        y += (z - 0.16) * 0.42;
      }
      cPos.setXYZ(i, x, y, z);
    }
    crownGeo.computeVertexNormals();
    const crown = this._createOutlinedMesh(crownGeo, hairSolidMat, 0.011, hairOutline);
    crown.position.set(0, 0.04, -0.035);
    hairGroup.add(crown);

    // 頭頂の天使の輪（ツヤリング）
    if (r.hairGloss !== false) {
      const glossCol = new THREE.Color(r.hairColor || "#242c44").lerp(new THREE.Color("#ffffff"), 0.58);
      const haloRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.32, 0.014, 6, 36, Math.PI * 1.15),
        new THREE.MeshBasicMaterial({ color: glossCol, transparent: true, opacity: 0.42 })
      );
      haloRing.rotation.set(Math.PI / 2 - 0.22, 0, -Math.PI * 0.08);
      haloRing.position.set(0, 0.36, 0.05);
      hairGroup.add(haloRing);
    }

    // 前髪（目の上ギリギリで透け感のある多層立体束）
    const bangConfigs = r.bangsStyle === "straight"
      ? [
          { x: -0.24, len: 0.31, w: 0.11, bx: -0.03, rz: 0.12 },
          { x: -0.14, len: 0.28, w: 0.11, bx: -0.01, rz: 0.04 },
          { x: -0.04, len: 0.27, w: 0.10, bx: 0.00, rz: 0.00 },
          { x:  0.05, len: 0.27, w: 0.10, bx: 0.00, rz: 0.00 },
          { x:  0.15, len: 0.28, w: 0.11, bx: 0.01, rz: -0.04 },
          { x:  0.24, len: 0.31, w: 0.11, bx: 0.03, rz: -0.12 }
        ]
      : r.bangsStyle === "side"
      ? [
          { x: -0.24, len: 0.38, w: 0.12, bx: -0.06, rz: 0.16 },
          { x: -0.12, len: 0.35, w: 0.13, bx: -0.09, rz: 0.12 },
          { x:  0.02, len: 0.31, w: 0.12, bx: -0.10, rz: 0.08 },
          { x:  0.15, len: 0.27, w: 0.11, bx: -0.07, rz: 0.02 },
          { x:  0.25, len: 0.33, w: 0.11, bx:  0.03, rz: -0.14 }
        ]
      : r.bangsStyle === "asymmetric"
      ? [
          { x: -0.24, len: 0.39, w: 0.12, bx: -0.04, rz: 0.15 },
          { x: -0.12, len: 0.26, w: 0.10, bx: -0.02, rz: 0.08 },
          { x:  0.00, len: 0.32, w: 0.10, bx:  0.03, rz: -0.03 },
          { x:  0.13, len: 0.25, w: 0.10, bx:  0.04, rz: -0.08 },
          { x:  0.24, len: 0.36, w: 0.12, bx:  0.05, rz: -0.15 }
        ]
      : [ // parted（自然なセンター・斜め分け、目が綺麗に見える）
          { x: -0.25, len: 0.35, w: 0.12, bx: -0.05, rz: 0.18 },
          { x: -0.14, len: 0.30, w: 0.11, bx: -0.04, rz: 0.10 },
          { x: -0.04, len: 0.26, w: 0.085, bx: -0.02, rz: 0.05 },
          { x:  0.06, len: 0.28, w: 0.095, bx:  0.03, rz: -0.06 },
          { x:  0.16, len: 0.31, w: 0.11, bx:  0.04, rz: -0.11 },
          { x:  0.25, len: 0.35, w: 0.12, bx:  0.05, rz: -0.18 }
        ];

    bangConfigs.forEach((b) => {
      const zCurve = 0.39 - Math.abs(b.x) * 0.42;
      addStrand(
        hairGroup,
        { length: b.len, width: b.w, thickness: 0.046, bendX: b.bx, bendZ: 0.085, curlZ: -0.065 },
        [b.x, 0.36, zCurve],
        [0, 0, b.rz],
        0.0065
      );
    });

    // 顔周りのサイド髪（2層レイヤー＋物理揺れ）
    [-1, 1].forEach((s) => {
      const sidePivot = new THREE.Group();
      sidePivot.position.set(s * 0.37, 0.24, 0.11);
      const len = r.hairStyle === "long" ? 0.72 : (r.hairStyle === "wolf" ? 0.56 : 0.46);

      addStrand(
        sidePivot,
        { length: len, width: 0.14, thickness: 0.06, bendX: -s * 0.05, bendZ: 0.06, curlZ: -0.03 },
        [0, 0, 0],
        [0, s * 0.35, 0],
        0.008
      );
      addStrand(
        sidePivot,
        { length: len * 0.84, width: 0.11, thickness: 0.05, bendX: s * 0.04, bendZ: 0.02, curlZ: -0.04 },
        [s * 0.05, -0.02, -0.08],
        [0, s * 0.6, -s * 0.06],
        0.007
      );

      hairGroup.add(sidePivot);
      this.swayParts.push({ obj: sidePivot, baseZ: s * 0.04, factor: 0.55 });
    });

    // 後ろ髪バリエーション（すべて立体髪束の集合でシルエット形成）
    const backPivot = new THREE.Group();
    backPivot.position.set(0, 0.22, -0.14);
    hairGroup.add(backPivot);

    // 後頭部ベースキャップ
    const backCap = this._createOutlinedMesh(new THREE.SphereGeometry(0.45, 24, 20), hairSolidMat, 0.01, hairOutline);
    backCap.scale.set(1.0, 0.96, 0.92);
    backCap.position.set(0, -0.14, -0.02);
    backPivot.add(backCap);

    if (r.hairStyle === "long") {
      for (let i = 0; i < 9; i++) {
        const u = (i / 8) - 0.5;
        const ang = u * 2.1;
        addStrand(
          backPivot,
          { length: 1.08 + (1 - Math.abs(u)) * 0.12, width: 0.20, thickness: 0.085, bendX: u * 0.18, bendZ: -0.06, curlZ: -0.06 },
          [Math.sin(ang) * 0.42, -0.06, -Math.cos(ang) * 0.34],
          [0, ang, 0],
          0.009
        );
      }
      this.swayParts.push({ obj: backPivot, baseZ: 0, factor: 0.35 });
    } else if (r.hairStyle === "bob") {
      for (let i = 0; i < 9; i++) {
        const u = (i / 8) - 0.5;
        const ang = u * 2.2;
        addStrand(
          backPivot,
          { length: 0.56, width: 0.19, thickness: 0.09, bendX: -u * 0.08, bendZ: -0.08, curlZ: 0.10 },
          [Math.sin(ang) * 0.42, -0.04, -Math.cos(ang) * 0.34],
          [0, ang, 0],
          0.008
        );
      }
      this.swayParts.push({ obj: backPivot, baseZ: 0, factor: 0.22 });
    } else if (r.hairStyle === "twintail") {
      [-1, 1].forEach((s) => {
        const tp = new THREE.Group();
        tp.position.set(s * 0.44, 0.18, -0.10);
        // 結び目リボン/リング
        const tie = this._createOutlinedMesh(new THREE.TorusGeometry(0.075, 0.025, 10, 20), accent, 0.005);
        tie.rotation.y = Math.PI / 2;
        tp.add(tie);
        // 3束の立体ツインテール
        [
          { dx: 0.05, dz: 0.00, len: 1.02, w: 0.21, bx: s * 0.14 },
          { dx: 0.08, dz: 0.06, len: 0.88, w: 0.16, bx: s * 0.20 },
          { dx: 0.06, dz: -0.06, len: 0.92, w: 0.17, bx: s * 0.11 }
        ].forEach((t) => {
          addStrand(
            tp,
            { length: t.len, width: t.w, thickness: 0.10, bendX: t.bx, bendZ: -0.05, curlZ: 0.04 },
            [s * t.dx, 0.02, t.dz],
            [0, 0, s * 0.12],
            0.009
          );
        });
        hairGroup.add(tp);
        this.swayParts.push({ obj: tp, baseZ: s * 0.12, factor: 0.92 });
      });
    } else if (r.hairStyle === "ponytail") {
      const pp = new THREE.Group();
      pp.position.set(0, 0.24, -0.42);
      const tie = this._createOutlinedMesh(new THREE.TorusGeometry(0.085, 0.026, 10, 20), accent, 0.005);
      pp.add(tie);
      [-0.14, 0, 0.14].forEach((ox, idx) => {
        addStrand(
          pp,
          { length: idx === 1 ? 1.05 : 0.92, width: 0.20, thickness: 0.11, bendX: ox * 1.1, bendZ: -0.18, curlZ: -0.06 },
          [ox * 0.4, 0.04, -0.05],
          [0.2, 0, 0],
          0.009
        );
      });
      hairGroup.add(pp);
      this.swayParts.push({ obj: pp, baseZ: 0, factor: 0.88 });
    } else if (r.hairStyle === "wolf" || r.hairStyle === "spiky") {
      const count = r.hairStyle === "spiky" ? 11 : 9;
      for (let i = 0; i < count; i++) {
        const u = (i / (count - 1)) - 0.5;
        const ang = u * 2.3;
        const flare = r.hairStyle === "spiky" ? 0.22 : 0.14;
        addStrand(
          backPivot,
          {
            length: r.hairStyle === "wolf" ? 0.68 : 0.54,
            width: 0.16,
            thickness: 0.075,
            bendX: u * flare * 2.2,
            bendZ: -0.10,
            curlZ: -0.08
          },
          [Math.sin(ang) * 0.40, -0.08, -Math.cos(ang) * 0.30],
          [0, ang, u * 0.38],
          0.008
        );
      }
      this.swayParts.push({ obj: backPivot, baseZ: 0, factor: 0.42 });
    } else {
      // short（襟足が自然にまとまる立体ショート）
      for (let i = 0; i < 7; i++) {
        const u = (i / 6) - 0.5;
        const ang = u * 2.0;
        addStrand(
          backPivot,
          { length: 0.46, width: 0.17, thickness: 0.075, bendX: u * 0.08, bendZ: -0.05, curlZ: 0.05 },
          [Math.sin(ang) * 0.39, -0.08, -Math.cos(ang) * 0.32],
          [0, ang, u * 0.18],
          0.0075
        );
      }
    }

    // 立体アホ毛（物理揺れ）
    if (r.ahoge) {
      const ahogePivot = new THREE.Group();
      ahogePivot.position.set(0.01, 0.48, 0.02);
      addStrand(
        ahogePivot,
        { length: 0.24, width: 0.065, thickness: 0.032, bendX: 0.12, bendZ: 0.04, curlZ: -0.04, segments: 8 },
        [0, 0, 0],
        [0, 0, Math.PI - 0.25],
        0.0055
      );
      hairGroup.add(ahogePivot);
      this.swayParts.push({ obj: ahogePivot, baseZ: 0, factor: 1.5 });
    }

    // ===== メガネ＆バイザー =====
    if (r.glasses !== "none") {
      const gGroup = new THREE.Group();
      gGroup.position.set(0, 0.335, 0.425);
      const gMat = this._toon(r.glassesColor, r.glasses === "cyber_visor" ? r.glassesColor : null, 0.65);

      if (r.glasses === "cyber_visor") {
        const visor = new THREE.Mesh(
          new THREE.CylinderGeometry(0.455, 0.455, 0.135, 28, 1, true, -0.78, 1.56),
          new THREE.MeshBasicMaterial({ color: r.glassesColor, transparent: true, opacity: 0.52, side: THREE.DoubleSide })
        );
        visor.position.set(0, 0.02, -0.415);
        gGroup.add(visor);
      } else {
        const isUnder = r.glasses === "underrim";
        const isSq = r.glasses === "square";
        [-1, 1].forEach((s) => {
          const rimGeo = isUnder
            ? new THREE.TorusGeometry(0.095, 0.010, 8, 24, Math.PI)
            : new THREE.TorusGeometry(0.095, 0.010, 8, isSq ? 4 : 28);
          const rim = new THREE.Mesh(rimGeo, gMat);
          if (isUnder) rim.rotation.z = Math.PI;
          if (isSq) rim.rotation.z = Math.PI / 4;
          rim.position.set(s * 0.132, 0, -0.02);
          gGroup.add(rim);

          // 薄い反射レンズ
          const lens = new THREE.Mesh(
            new THREE.CircleGeometry(0.088, isSq ? 4 : 20),
            new THREE.MeshBasicMaterial({ color: "#e0f2fe", transparent: true, opacity: 0.14 })
          );
          if (isSq) lens.rotation.z = Math.PI / 4;
          lens.position.set(s * 0.132, 0, -0.022);
          gGroup.add(lens);
        });
        const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.012, 0.012), gMat);
        bridge.position.set(0, isUnder ? 0.008 : 0.014, -0.012);
        gGroup.add(bridge);
      }
      this.headPivot.add(gGroup);
    }

    // ===== ヘッドアクセ =====
    if (r.headwear !== "none") {
      const hMat = this._toon(r.headwearColor, r.headwear === "halo" ? r.headwearColor : null, 0.85);
      if (r.headwear === "headphones") {
        const band = this._createOutlinedMesh(new THREE.TorusGeometry(0.475, 0.032, 10, 32, Math.PI), this._toon("#1e293b"), 0.006);
        band.position.set(0, 0.39, -0.01);
        this.headPivot.add(band);
        [-1, 1].forEach((s) => {
          const cup = this._createOutlinedMesh(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 20), this._toon("#1e293b"), 0.006);
          cup.rotation.z = Math.PI / 2;
          cup.position.set(s * 0.455, 0.33, -0.01);
          this.headPivot.add(cup);
          const ring = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.016, 8, 24), this._toon(r.headwearColor, r.headwearColor, 0.75));
          ring.rotation.y = Math.PI / 2;
          ring.position.set(s * 0.498, 0.33, -0.01);
          this.headPivot.add(ring);
        });
      } else if (r.headwear === "cat_ears" || r.headwear === "fox_ears") {
        const h = r.headwear === "fox_ears" ? 0.32 : 0.22;
        [-1, 1].forEach((s) => {
          const ep = new THREE.Group();
          ep.position.set(s * 0.25, 0.76, 0.02);
          const outer = this._createOutlinedMesh(new THREE.ConeGeometry(0.11, h, 4), hMat, 0.007);
          outer.rotation.z = -s * 0.28;
          outer.position.y = h * 0.42;
          ep.add(outer);
          const inner = new THREE.Mesh(new THREE.ConeGeometry(0.06, h * 0.7, 4), this._toon("#fda4af"));
          inner.rotation.z = -s * 0.28;
          inner.position.set(0, h * 0.38, 0.036);
          ep.add(inner);
          this.headPivot.add(ep);
          this.swayParts.push({ obj: ep, baseZ: 0, factor: 0.7 });
        });
      } else if (r.headwear === "halo") {
        const halo = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.022, 12, 36), hMat);
        halo.rotation.x = Math.PI / 2 - 0.14;
        halo.position.set(0, 0.96, -0.06);
        this.headPivot.add(halo);
        this.swayParts.push({ obj: halo, baseZ: 0, factor: 0.35 });
      } else if (r.headwear === "horns") {
        [-1, 1].forEach((s) => {
          const horn = this._createOutlinedMesh(new THREE.ConeGeometry(0.065, 0.25, 12), hMat, 0.006);
          horn.position.set(s * 0.22, 0.80, 0.12);
          horn.rotation.set(0.3, 0, -s * 0.45);
          this.headPivot.add(horn);
        });
      } else if (r.headwear === "ribbon") {
        [-1, 1].forEach((s) => {
          const wing = this._createOutlinedMesh(new THREE.ConeGeometry(0.10, 0.20, 4), hMat, 0.006);
          wing.rotation.z = s * Math.PI / 2;
          wing.position.set(0.28 + s * 0.08, 0.72, 0.14);
          this.headPivot.add(wing);
        });
      }
    }

    // ===== 自由3Dカスタムパーツ（最大24個・capsule/ring/spin対応） =====
    if (Array.isArray(r.customParts)) {
      const clamp = THREE.MathUtils.clamp;
      r.customParts.slice(0, 24).forEach((p) => {
        if (!p || typeof p !== "object") return;
        let geo;
        switch (p.shape) {
          case "box": geo = new THREE.BoxGeometry(0.2, 0.2, 0.2); break;
          case "cone": geo = new THREE.ConeGeometry(0.12, 0.28, 14); break;
          case "cylinder": geo = new THREE.CylinderGeometry(0.08, 0.08, 0.25, 16); break;
          case "capsule": geo = new THREE.CapsuleGeometry(0.06, 0.16, 8, 14); break;
          case "torus":
          case "ring": geo = new THREE.TorusGeometry(0.14, 0.028, 10, 28); break;
          case "octahedron":
          case "diamond": geo = new THREE.OctahedronGeometry(0.12); break;
          default: geo = new THREE.SphereGeometry(0.12, 18, 16); break;
        }
        const mat = this._toon(p.color || "#38bdf8", p.emissive ? (p.color || "#38bdf8") : null, p.emissive ? 0.65 : 0);
        const mesh = this._createOutlinedMesh(geo, mat, p.emissive ? 0 : 0.006);
        const posArr = Array.isArray(p.pos) ? p.pos : [0, 0.5, 0];
        const sclArr = Array.isArray(p.scale) ? p.scale : [1, 1, 1];
        const rotArr = Array.isArray(p.rot) ? p.rot : [0, 0, 0];
        mesh.position.set(clamp(Number(posArr[0]) || 0, -1.6, 1.6), clamp(Number(posArr[1]) || 0, -1.5, 2.2), clamp(Number(posArr[2]) || 0, -1.6, 1.6));
        mesh.scale.set(clamp(Number(sclArr[0]) || 1, 0.08, 4), clamp(Number(sclArr[1]) || 1, 0.08, 4), clamp(Number(sclArr[2]) || 1, 0.08, 4));
        mesh.rotation.set(Number(rotArr[0]) || 0, Number(rotArr[1]) || 0, Number(rotArr[2]) || 0);
        const parent = p.attach === "torso" ? this.torsoGroup : this.headPivot;
        parent.add(mesh);
        if (p.sway) this.swayParts.push({ obj: mesh, baseZ: mesh.rotation.z, factor: 0.6 });
        if (p.spin) this.spinParts.push({ obj: mesh, speed: Number(p.spin) || 1.2 });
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

    // グラデーション背景ドーム
    const palettes = {
      cyber: ["#070b1e", "#111b3a", "#1e1b4b"],
      studio: ["#111827", "#1f2937", "#0f172a"],
      pastel: ["#fce7f3", "#e0e7ff", "#dbeafe"],
      night: ["#030616", "#0b1332", "#172554"],
      sunset: ["#2e1065", "#9d174d", "#fb923c"],
      lavender_star: ["#dcd2f8", "#e3dbfa", "#d6cbf5"]
    };
    const pal = palettes[theme] || palettes.cyber;
    this.scene.background = new THREE.Color(pal[1]);

    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(22, 24, 18),
      new THREE.MeshBasicMaterial({ map: createSkyDomeTexture(pal[0], pal[1], pal[2]), side: THREE.BackSide, depthWrite: false })
    );
    this.envGroup.add(dome);

    if (theme === "lavender_star") {
      // 背後の大きな白い円
      const backCircle = new THREE.Mesh(
        new THREE.CircleGeometry(1.52, 64),
        new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.94, depthWrite: false })
      );
      backCircle.position.set(0, 1.28, -2.2);
      this.envGroup.add(backCircle);

      // 白い4芒星キラキラを周囲に配置
      [
        [-1.38, 1.82, -1.3, 0.30], [1.26, 2.02, -1.3, 0.36],
        [1.46, 1.62, -1.4, 0.22], [-1.52, 1.48, -1.4, 0.16],
        [-1.32, 0.56, -1.3, 0.24], [1.34, 0.72, -1.3, 0.20]
      ].forEach(([sx, sy, sz, sc]) => {
        const star = this._makeIconSprite((ctx, s) => {
          ctx.fillStyle = "#ffffff";
          ctx.beginPath();
          const cx = s / 2, cy = s / 2, ro = s * 0.44, ri = s * 0.12;
          for (let k = 0; k < 8; k++) {
            const rad = k % 2 === 0 ? ro : ri;
            const a = (k * Math.PI) / 4;
            const px = cx + Math.cos(a) * rad;
            const py = cy + Math.sin(a) * rad;
            if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.fill();
        }, 96);
        star.position.set(sx, sy, sz);
        star.scale.set(sc, sc, 1);
        this.envGroup.add(star);
      });
    }

    if (theme === "cyber") {
      const grid = new THREE.GridHelper(18, 30, aura, 0x1e293b);
      grid.position.y = -0.25;
      this.envGroup.add(grid);

      const ring1 = new THREE.Mesh(
        new THREE.TorusGeometry(1.45, 0.014, 8, 56),
        new THREE.MeshBasicMaterial({ color: aura, transparent: true, opacity: 0.45 })
      );
      ring1.position.set(0, 1.32, -1.6);
      this.envGroup.add(ring1);

      const ring2 = new THREE.Mesh(
        new THREE.TorusGeometry(1.75, 0.008, 8, 56),
        new THREE.MeshBasicMaterial({ color: "#a855f7", transparent: true, opacity: 0.32 })
      );
      ring2.position.set(0, 1.32, -1.9);
      this.envGroup.add(ring2);
    }

    // ボケ感のある光パーティクル
    const count = theme === "night" ? 110 : 52;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 7.5;
      positions[i * 3 + 1] = Math.random() * 3.8 - 0.3;
      positions[i * 3 + 2] = -0.9 - Math.random() * 4.5;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const pMat = new THREE.PointsMaterial({
      color: theme === "pastel" ? 0xffffff : aura,
      map: this.bokehTex,
      size: theme === "night" ? 0.14 : 0.22,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    this.bgParticles = new THREE.Points(pGeo, pMat);
    this.envGroup.add(this.bgParticles);
  }

  _makeIconSprite(drawFn, size = 128) {
    const c = document.createElement("canvas");
    c.width = size;
    c.height = size;
    const ctx = c.getContext("2d");
    drawFn(ctx, size);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  }

  _buildEffects() {
    this._clearGroup(this.fxGroup);
    this.fxSprites = [];
    const fx = this.effect || "none";
    if (fx === "none") return;

    if (fx === "sparkle") {
      [[-0.64, 1.62, 0.35], [0.66, 1.56, 0.30], [-0.52, 1.18, 0.38], [0.58, 1.24, 0.35]].forEach(([x, y, z], idx) => {
        const sp = this._makeIconSprite((ctx, s) => {
          ctx.fillStyle = idx % 2 === 0 ? "#fde047" : "#7dd3fc";
          ctx.font = "bold 88px sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText("✦", s / 2, s / 2);
        });
        sp.position.set(x, y, z);
        sp.scale.set(0.24, 0.24, 1);
        this.fxGroup.add(sp);
        this.fxSprites.push({ sp, baseY: y, phase: idx * 1.4, mode: "pulse" });
      });
    } else if (fx === "sweat") {
      const sp = this._makeIconSprite((ctx, s) => {
        ctx.fillStyle = "#38bdf8";
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.moveTo(s * 0.5, s * 0.12);
        ctx.quadraticCurveTo(s * 0.85, s * 0.65, s * 0.5, s * 0.88);
        ctx.quadraticCurveTo(s * 0.15, s * 0.65, s * 0.5, s * 0.12);
        ctx.fill();
        ctx.stroke();
      });
      sp.position.set(0.48, 1.56, 0.34);
      sp.scale.set(0.20, 0.25, 1);
      this.fxGroup.add(sp);
      this.fxSprites.push({ sp, baseY: 1.56, phase: 0, mode: "drop" });
    } else if (fx === "anger") {
      const sp = this._makeIconSprite((ctx, s) => {
        ctx.strokeStyle = "#ef4444";
        ctx.lineWidth = 14;
        ctx.lineCap = "round";
        const drawArc = (cx, cy, a1, a2) => {
          ctx.beginPath();
          ctx.arc(cx, cy, 24, a1, a2);
          ctx.stroke();
        };
        drawArc(34, 34, 0, Math.PI * 0.5);
        drawArc(94, 34, Math.PI * 0.5, Math.PI);
        drawArc(94, 94, Math.PI, Math.PI * 1.5);
        drawArc(34, 94, Math.PI * 1.5, Math.PI * 2);
      });
      sp.position.set(-0.46, 1.62, 0.35);
      sp.scale.set(0.22, 0.22, 1);
      this.fxGroup.add(sp);
      this.fxSprites.push({ sp, baseY: 1.62, phase: 0, mode: "throb" });
    } else if (fx === "heart") {
      [[-0.58, 1.52, 0.34], [0.60, 1.48, 0.34], [0.44, 1.72, 0.30]].forEach(([x, y, z], idx) => {
        const sp = this._makeIconSprite((ctx, s) => {
          ctx.fillStyle = idx % 2 === 0 ? "#fb7185" : "#f472b6";
          ctx.font = "bold 84px sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText("♥", s / 2, s / 2);
        });
        sp.position.set(x, y, z);
        sp.scale.set(0.22, 0.22, 1);
        this.fxGroup.add(sp);
        this.fxSprites.push({ sp, baseY: y, phase: idx * 2.0, mode: "float" });
      });
    } else if (fx === "cyber_hud") {
      const aura = new THREE.Color(this.recipe.auraColor || "#38bdf8");
      const hud = new THREE.Mesh(
        new THREE.TorusGeometry(0.24, 0.008, 6, 36, Math.PI * 1.4),
        new THREE.MeshBasicMaterial({ color: aura, transparent: true, opacity: 0.8 })
      );
      hud.position.set(0.62, 1.48, 0.22);
      this.fxGroup.add(hud);
      this.spinParts.push({ obj: hud, speed: 1.4 });
    }
  }

  // ===== 1024x1024 高精細アニメ顔レンダリング =====
  _drawFace() {
    const ctx = this.faceCtx;
    const r = this.recipe;
    const c = this.curr;
    ctx.clearRect(0, 0, 1024, 1024);

    // ほっぺの柔らかいチーク＋ハイライト光沢
    const blushAlpha = this.expression === "shy" ? 0.68 : this.expression === "happy" ? 0.44 : 0.26;
    [276, 748].forEach((bx) => {
      const grad = ctx.createRadialGradient(bx, 608, 12, bx, 608, 92);
      grad.addColorStop(0, r.blushColor || "#ff88a8");
      grad.addColorStop(1, "rgba(255,136,168,0)");
      ctx.globalAlpha = blushAlpha;
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(bx, 608, 92, 0, Math.PI * 2);
      ctx.fill();

      // アニメ頬の小さな白ツヤ
      ctx.globalAlpha = blushAlpha * 0.7;
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.ellipse(bx - 18, 594, 10, 6, -0.25, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;

    // ほっぺマーク
    if (r.cheekMark && r.cheekMark !== "none") {
      ctx.save();
      if (r.cheekMark === "lines") {
        ctx.strokeStyle = "#d96b78";
        ctx.lineWidth = 7;
        ctx.lineCap = "round";
        for (let i = 0; i < 4; i++) {
          const lx = 242 + i * 21;
          ctx.beginPath();
          ctx.moveTo(lx + 8, 586);
          ctx.lineTo(lx - 6, 626);
          ctx.stroke();
        }
      } else if (r.cheekMark === "bandaid") {
        ctx.translate(284, 610);
        ctx.rotate(-0.18);
        ctx.fillStyle = "#f5d0a9";
        ctx.strokeStyle = "#c99b6d";
        ctx.lineWidth = 5;
        ctx.fillRect(-52, -20, 104, 40);
        ctx.strokeRect(-52, -20, 104, 40);
      } else if (r.cheekMark === "heart") {
        ctx.fillStyle = "#f43f5e";
        ctx.font = "bold 52px sans-serif";
        ctx.fillText("♥", 254, 632);
      } else if (r.cheekMark === "star") {
        ctx.fillStyle = "#fbbf24";
        ctx.font = "bold 56px sans-serif";
        ctx.fillText("★", 252, 632);
      } else if (r.cheekMark === "exclamation4") {
        ctx.strokeStyle = "#3a2326";
        ctx.fillStyle = "#3a2326";
        ctx.lineWidth = 6.5;
        ctx.lineCap = "round";
        for (let i = 0; i < 4; i++) {
          const lx = 280 + i * 21;
          const ly = 568 - i * 3;
          ctx.beginPath();
          ctx.moveTo(lx, ly);
          ctx.lineTo(lx + 4, ly + 36);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(lx + 5.5, ly + 50, 3.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }

    const eyeScale = Number(r.eyeSize || 1.0);

    const drawEye = (cx, isLeft) => {
      const blink = Math.min(1, Math.max(0, isLeft ? c.blinkL : c.blinkR));
      const baseCol = new THREE.Color(isLeft ? (r.eyeColorLeft || "#38bdf8") : (r.eyeColorRight || "#38bdf8"));
      const darkCol = baseCol.clone().multiplyScalar(0.32).getStyle();
      const midCol = baseCol.getStyle();
      const brightCol = baseCol.clone().lerp(new THREE.Color("#ffffff"), 0.58).getStyle();

      const gx = THREE.MathUtils.clamp(c.gazeX * 26, -26, 26);
      const gy = THREE.MathUtils.clamp(c.gazeY * 18, -18, 18);
      const dir = isLeft ? -1 : 1;

      ctx.save();
      ctx.translate(cx, 466);
      ctx.scale(eyeScale, eyeScale);

      // 笑顔閉眼 or まばたき
      if (this.expression === "happy" || blink > 0.82) {
        ctx.strokeStyle = "#1b1726";
        ctx.lineWidth = 18;
        ctx.lineCap = "round";
        ctx.beginPath();
        if (this.expression === "happy") {
          ctx.arc(0, 22, 68, Math.PI * 1.12, Math.PI * 1.88);
        } else {
          ctx.moveTo(-70, 8);
          ctx.quadraticCurveTo(0, 32, 70, 8);
        }
        ctx.stroke();
        ctx.restore();
        return;
      }

      const openY = Math.max(0.14, 1 - blink) * (this.expression === "smug" ? 0.66 : this.expression === "surprised" ? 1.10 : 1.0);
      ctx.scale(1, openY);

      const ew = 82;
      const eh = r.eyeShape === "sharp" ? 72 : r.eyeShape === "cat" ? 76 : 86;

      // 白目
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.ellipse(0, 4, ew, eh, 0, 0, Math.PI * 2);
      ctx.fill();

      // 目の内部クリッピング
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(0, 4, ew - 2, eh - 2, 0, 0, Math.PI * 2);
      ctx.clip();

      // 白目上部の柔らかい影
      const scleraGrad = ctx.createLinearGradient(0, -eh, 0, -eh + 48);
      scleraGrad.addColorStop(0, "rgba(148, 163, 184, 0.42)");
      scleraGrad.addColorStop(1, "rgba(148, 163, 184, 0)");
      ctx.fillStyle = scleraGrad;
      ctx.fillRect(-ew, -eh, ew * 2, 56);

      // 多層グラデ虹彩
      const ix = gx, iy = gy + 6;
      const iw = 54, ih = 64;
      const irisGrad = ctx.createLinearGradient(ix, iy - ih, ix, iy + ih);
      irisGrad.addColorStop(0.0, darkCol);
      irisGrad.addColorStop(0.42, midCol);
      irisGrad.addColorStop(0.84, brightCol);
      irisGrad.addColorStop(1.0, "#ffffff");
      ctx.fillStyle = irisGrad;
      ctx.beginPath();
      ctx.ellipse(ix, iy, iw, ih, 0, 0, Math.PI * 2);
      ctx.fill();

      // 虹彩の縁取りリング
      ctx.strokeStyle = darkCol;
      ctx.lineWidth = 6;
      ctx.stroke();

      // 下部の三日月反射光
      ctx.fillStyle = "rgba(255,255,255,0.45)";
      ctx.beginPath();
      ctx.ellipse(ix, iy + ih * 0.46, iw * 0.62, ih * 0.24, 0, 0, Math.PI * 2);
      ctx.fill();

      // 瞳孔
      ctx.fillStyle = "#111322";
      ctx.beginPath();
      ctx.ellipse(ix, iy - 2, 22, 28, 0, 0, Math.PI * 2);
      ctx.fill();

      // ハイライト演出
      ctx.fillStyle = "#ffffff";
      if (r.eyeHighlightStyle === "cyber") {
        ctx.strokeStyle = "rgba(255,255,255,0.9)";
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(ix, iy, 36, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(ix - 24, iy - 24, 13, 0, Math.PI * 2);
        ctx.fill();
      } else if (r.eyeHighlightStyle === "star") {
        ctx.font = "bold 46px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("✦", ix - 22, iy - 10);
        ctx.beginPath();
        ctx.arc(ix + 20, iy + 22, 9, 0, Math.PI * 2);
        ctx.fill();
      } else if (r.eyeHighlightStyle === "heart") {
        ctx.font = "bold 40px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("♥", ix - 20, iy - 10);
        ctx.beginPath();
        ctx.arc(ix + 20, iy + 22, 9, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // 王道アニメキラキラ2点＋微粒子
        ctx.beginPath();
        ctx.ellipse(ix - 24, iy - 26, 17, 15, -0.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(ix + 21, iy + 22, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 0.7;
        ctx.beginPath();
        ctx.arc(ix + 16, iy - 22, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      ctx.restore();

      // 上まつ毛（太めのアニメ曲線＋目尻のハネ）
      const tilt = r.eyeShape === "sharp" ? 18 : r.eyeShape === "droopy" ? -18 : r.eyeShape === "cat" ? 26 : 4;
      ctx.strokeStyle = "#171422";
      ctx.lineWidth = 20;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(-ew - 6, -14 + dir * tilt);
      ctx.quadraticCurveTo(0, -eh - 12, ew + 6, -14 - dir * tilt);
      ctx.stroke();

      // 目尻のアイライン＆まつ毛ハネ（赤い跳ね上げライン対応）
      const linerCol = r.eyelinerColor || "#171422";
      const outerX = dir < 0 ? -ew - 4 : ew + 4;
      const outerY = -14 - tilt;
      ctx.fillStyle = linerCol;
      ctx.beginPath();
      ctx.moveTo(outerX - dir * 32, outerY - 10);
      ctx.quadraticCurveTo(outerX + dir * 4, outerY - 2, outerX + dir * 28, outerY - 22);
      ctx.quadraticCurveTo(outerX + dir * 8, outerY + 14, outerX - dir * 18, outerY + 12);
      ctx.closePath();
      ctx.fill();

      // 下目尻のさりげない差し色ライン
      if (linerCol.toLowerCase() !== "#171422") {
        ctx.strokeStyle = linerCol;
        ctx.globalAlpha = 0.65;
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(outerX - dir * 6, outerY + 26);
        ctx.lineTo(outerX - dir * 32, outerY + 46);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      // 下まつ毛の繊細なライン
      ctx.strokeStyle = "rgba(40, 30, 50, 0.45)";
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(-ew * 0.55, eh - 8);
      ctx.quadraticCurveTo(0, eh + 4, ew * 0.55, eh - 8);
      ctx.stroke();

      // 二重まぶたライン
      ctx.strokeStyle = "rgba(120, 75, 70, 0.55)";
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(-ew * 0.62, -eh - 14);
      ctx.quadraticCurveTo(0, -eh - 32, ew * 0.62, -eh - 14);
      ctx.stroke();

      ctx.restore();

      // 眉
      ctx.save();
      ctx.strokeStyle = r.hairColor || "#242c44";
      ctx.lineWidth = 12;
      ctx.lineCap = "round";
      const browY = this.expression === "surprised" ? 304 : 330;
      const browAng = this.expression === "angry" ? 28 * (isLeft ? 1 : -1) : this.expression === "shy" ? -20 * (isLeft ? 1 : -1) : 0;
      ctx.beginPath();
      ctx.moveTo(cx - 66, browY - browAng);
      ctx.quadraticCurveTo(cx, browY - 22, cx + 66, browY + browAng);
      ctx.stroke();
      ctx.restore();
    };

    drawEye(344, true);
    drawEye(680, false);

    // アニメ調の小さな鼻（影＋点ハイライト）
    ctx.fillStyle = "rgba(145, 88, 76, 0.45)";
    ctx.beginPath();
    ctx.moveTo(510, 578);
    ctx.lineTo(503, 598);
    ctx.lineTo(516, 596);
    ctx.closePath();
    ctx.fill();

    // 口（声量＋口スタイル連動）
    const open = Math.min(1, Math.max(0, c.mouth));
    ctx.save();
    ctx.translate(512, 706);
    ctx.strokeStyle = "#4d2329";
    ctx.lineWidth = 10;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    if (open > 0.08) {
      const mw = 40 + open * 32 + c.smile * 14;
      const mh = 16 + open * 52;
      ctx.fillStyle = "#881337";
      ctx.beginPath();
      ctx.ellipse(0, 0, mw, mh, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // 上歯
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.ellipse(0, -mh * 0.62, mw * 0.62, mh * 0.22, 0, 0, Math.PI);
      ctx.fill();
      // 舌
      ctx.fillStyle = "#fb7185";
      ctx.beginPath();
      ctx.ellipse(0, mh * 0.46, mw * 0.64, mh * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      if (this.expression === "angry") {
        ctx.moveTo(-42, 12);
        ctx.quadraticCurveTo(0, -14, 42, 12);
      } else if (this.expression === "surprised") {
        ctx.fillStyle = "#9f1239";
        ctx.arc(0, 4, 20, 0, Math.PI * 2);
        ctx.fill();
      } else if (r.mouthStyle === "cat") {
        ctx.moveTo(-44, -2);
        ctx.quadraticCurveTo(-22, 22, 0, 0);
        ctx.quadraticCurveTo(22, 22, 44, -2);
      } else if (r.mouthStyle === "cool") {
        ctx.moveTo(-38, 2);
        ctx.quadraticCurveTo(0, 6, 38, -2);
      } else {
        const curve = (this.expression === "happy" || this.expression === "smug" || r.mouthStyle === "smile" || c.smile > 0.35) ? 28 : 14;
        ctx.moveTo(-46, -4);
        ctx.quadraticCurveTo(0, curve, 46, -4);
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
      this.target.yaw = THREE.MathUtils.clamp(nx * 0.58, -0.68, 0.68);
      this.target.pitch = THREE.MathUtils.clamp(ny * 0.36, -0.45, 0.45);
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
        const phase = -this.blinkTimer / 0.15;
        if (phase < 1) {
          const v = Math.sin(phase * Math.PI);
          this.target.blinkL = v;
          this.target.blinkR = v;
        } else {
          this.target.blinkL = 0;
          this.target.blinkR = 0;
          this.blinkTimer = 2.0 + Math.random() * 3.2;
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

    // カメラズームのスムーズ補間
    const cLerp = 1 - Math.exp(-7 * dt);
    this.camCurr.y += (this.camGoal.y - this.camCurr.y) * cLerp;
    this.camCurr.z += (this.camGoal.z - this.camCurr.z) * cLerp;
    this.camCurr.lookY += (this.camGoal.lookY - this.camCurr.lookY) * cLerp;
    this.camera.position.set(0, this.camCurr.y, this.camCurr.z);
    this.camera.lookAt(0, this.camCurr.lookY, 0);

    // 呼吸と自然な揺れ
    const breath = Math.sin(t * 2.1) * 0.016;
    const talkBounce = this.curr.mouth * 0.022;
    this.rootGroup.position.y = breath + talkBounce;

    if (this.headPivot) {
      this.headPivot.rotation.y = this.curr.yaw;
      this.headPivot.rotation.x = this.curr.pitch;
      this.headPivot.rotation.z = this.curr.roll;
      this.torsoGroup.rotation.y = this.curr.yaw * 0.26;
      this.torsoGroup.rotation.z = this.curr.roll * 0.20;
    }
    if (this.armGroups) {
      this.armGroups.forEach(({ obj, side }) => {
        obj.rotation.z = side * (Math.sin(t * 2.1) * 0.028);
      });
    }

    // 髪・ピアスのバネ物理
    const yawVel = (this.curr.yaw - prevYaw) / Math.max(0.008, dt);
    this.spring.vx += (-yawVel * 0.26 - this.spring.x * 28 - this.spring.vx * 6.5) * dt;
    this.spring.x += this.spring.vx * dt;
    this.swayParts.forEach((p) => {
      p.obj.rotation.z = p.baseZ + this.spring.x * p.factor + Math.sin(t * 2.5) * 0.018 * p.factor;
    });
    this.spinParts.forEach((p) => {
      p.obj.rotation.z += dt * p.speed;
      p.obj.rotation.y += dt * p.speed * 0.4;
    });

    // 感情エフェクトアニメ
    this.fxSprites.forEach((f) => {
      if (f.mode === "pulse") {
        const s = 0.20 + Math.sin(t * 3.8 + f.phase) * 0.06;
        f.sp.scale.set(s, s, 1);
        f.sp.position.y = f.baseY + Math.sin(t * 2.2 + f.phase) * 0.04;
      } else if (f.mode === "drop") {
        const cyc = (t * 0.85) % 1;
        f.sp.position.y = f.baseY - cyc * 0.14;
        f.sp.material.opacity = 1 - cyc * 0.7;
      } else if (f.mode === "throb") {
        const s = 0.22 + Math.abs(Math.sin(t * 7)) * 0.07;
        f.sp.scale.set(s, s, 1);
      } else if (f.mode === "float") {
        const cyc = (t * 0.45 + f.phase) % 1;
        f.sp.position.y = f.baseY + cyc * 0.26;
        f.sp.material.opacity = Math.sin(cyc * Math.PI);
      }
    });

    if (this.bgParticles) {
      this.bgParticles.rotation.y = t * 0.035;
    }

    this._drawFace();
    this.renderer.render(this.scene, this.camera);
  }
}
