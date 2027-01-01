import * as THREE from "three";
import { GLTFLoader } from "https://cdn.jsdelivr.net/npm/three@0.168.0/examples/jsm/loaders/GLTFLoader.js";
import { VRMLoaderPlugin, VRMUtils } from "https://cdn.jsdelivr.net/npm/@pixiv/three-vrm@3.1.2/lib/three-vrm.module.min.js";

export class DairiVRMEngine {
  constructor(canvas) {
    this.canvas = canvas;
    this.active = false;
    this.vrm = null;
    this.expression = "neutral";
    this.target = { yaw: 0, pitch: 0, roll: 0, blinkL: 0, blinkR: 0, mouth: 0, smile: 0, gazeX: 0, gazeY: 0 };
    this.curr = { yaw: 0, pitch: 0, roll: 0, blinkL: 0, blinkR: 0, mouth: 0, smile: 0, gazeX: 0, gazeY: 0 };
    this.clock = new THREE.Clock();

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color("#11172a");
    this.camera = new THREE.PerspectiveCamera(28, 1, 0.1, 30);
    this.camera.position.set(0, 1.42, 1.65);
    this.camera.lookAt(0, 1.38, 0);

    this.scene.add(new THREE.HemisphereLight(0xf8fafc, 0x312e81, 1.0));
    const dir = new THREE.DirectionalLight(0xffffff, 1.4);
    dir.position.set(1.5, 2.5, 2.5);
    this.scene.add(dir);

    this.loader = new GLTFLoader();
    this.loader.register((parser) => new VRMLoaderPlugin(parser));

    this.resize();
    window.addEventListener("resize", () => this.resize());
    this._bindPointer();
    this._animate();
  }

  setActive(flag) {
    this.active = Boolean(flag);
    if (this.active) this.resize();
  }

  setBackground(theme) {
    const map = {
      chroma_green: "#00ff00",
      lavender_star: "#dfd6fa",
      pastel: "#e5e7ff",
      cyber: "#0b1128",
      studio: "#181f30",
      night: "#05091a",
      sunset: "#5c1d4c"
    };
    this.scene.background = new THREE.Color(map[theme] || "#11172a");
  }

  setCameraPreset(preset) {
    if (preset === "closeup") {
      this.camera.position.set(0, 1.46, 1.10);
      this.camera.lookAt(0, 1.45, 0);
    } else if (preset === "upper") {
      this.camera.position.set(0, 1.28, 2.35);
      this.camera.lookAt(0, 1.22, 0);
    } else {
      this.camera.position.set(0, 1.42, 1.65);
      this.camera.lookAt(0, 1.38, 0);
    }
  }

  setExpression(expr) { this.expression = expr || "neutral"; }
  setTracking(data) { Object.assign(this.target, data); }

  resize() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const w = Math.max(100, parent.clientWidth || 320);
    const h = Math.max(100, parent.clientHeight || 320);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  async loadVRMFile(file) {
    const url = URL.createObjectURL(file);
    try {
      const gltf = await this.loader.loadAsync(url);
      const vrm = gltf.userData.vrm;
      if (!vrm) throw new Error("有効なVRMデータではありません");
      VRMUtils.removeUnnecessaryVertices(gltf.scene);
      VRMUtils.removeUnnecessaryJoints(gltf.scene);
      VRMUtils.rotateVRM0(vrm);

      if (this.vrm) {
        this.scene.remove(this.vrm.scene);
        VRMUtils.deepDispose(this.vrm.scene);
      }
      this.vrm = vrm;
      this.scene.add(vrm.scene);

      // 腕を自然に下ろす
      const lArm = vrm.humanoid?.getNormalizedBoneNode("leftUpperArm");
      const rArm = vrm.humanoid?.getNormalizedBoneNode("rightUpperArm");
      if (lArm) lArm.rotation.z = 1.15;
      if (rArm) rArm.rotation.z = -1.15;

      // 頭の高さにカメラを自動合わせ
      const head = vrm.humanoid?.getNormalizedBoneNode("head");
      if (head) {
        const p = new THREE.Vector3();
        head.getWorldPosition(p);
        this.camera.position.set(0, p.y + 0.02, 1.45);
        this.camera.lookAt(0, p.y - 0.04, 0);
      }
      return true;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  _bindPointer() {
    let dragging = false;
    const onMove = (x, y) => {
      const rect = this.canvas.getBoundingClientRect();
      const nx = ((x - rect.left) / rect.width) * 2 - 1;
      const ny = ((y - rect.top) / rect.height) * 2 - 1;
      this.target.yaw = THREE.MathUtils.clamp(nx * 0.65, -0.75, 0.75);
      this.target.pitch = THREE.MathUtils.clamp(ny * 0.4, -0.5, 0.5);
    };
    this.canvas.addEventListener("pointerdown", (e) => { if (this.active) { dragging = true; onMove(e.clientX, e.clientY); } });
    window.addEventListener("pointermove", (e) => { if (dragging && this.active) onMove(e.clientX, e.clientY); });
    window.addEventListener("pointerup", () => { dragging = false; });
  }

  _animate() {
    requestAnimationFrame(() => this._animate());
    const dt = Math.min(0.05, this.clock.getDelta());
    if (!this.active) return;

    const lerp = 1 - Math.exp(-12 * dt);
    for (const k of Object.keys(this.curr)) {
      this.curr[k] += (this.target[k] - this.curr[k]) * lerp;
    }

    if (this.vrm) {
      const head = this.vrm.humanoid?.getNormalizedBoneNode("head");
      const neck = this.vrm.humanoid?.getNormalizedBoneNode("neck");
      const spine = this.vrm.humanoid?.getNormalizedBoneNode("spine");
      if (head) {
        head.rotation.y = this.curr.yaw * 0.65;
        head.rotation.x = this.curr.pitch * 0.65;
        head.rotation.z = this.curr.roll * 0.65;
      }
      if (neck) {
        neck.rotation.y = this.curr.yaw * 0.35;
        neck.rotation.x = this.curr.pitch * 0.35;
      }
      if (spine) {
        spine.rotation.y = this.curr.yaw * 0.15;
      }

      const em = this.vrm.expressionManager;
      if (em) {
        em.setValue("blinkLeft", this.curr.blinkL);
        em.setValue("blinkRight", this.curr.blinkR);
        em.setValue("aa", this.curr.mouth);
        em.setValue("happy", this.expression === "happy" ? 1 : 0);
        em.setValue("angry", this.expression === "angry" ? 1 : 0);
        em.setValue("surprised", this.expression === "surprised" ? 1 : 0);
      }
      this.vrm.update(dt);
    }

    this.renderer.render(this.scene, this.camera);
  }
}
