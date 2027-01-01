import * as THREE from "three";
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.1.0/firebase-app.js";
import {
  getAuth, onAuthStateChanged, signOut,
  GoogleAuthProvider, OAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult,
  signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail
} from "https://www.gstatic.com/firebasejs/11.1.0/firebase-auth.js";
import {
  getFirestore, collection, doc, getDocs, setDoc, deleteDoc, serverTimestamp, query, orderBy
} from "https://www.gstatic.com/firebasejs/11.1.0/firebase-firestore.js";

import { FIREBASE_CONFIG } from "./firebase-config.js";
import { DairiAvatarEngine, DEFAULT_RECIPE } from "./avatar3d.js";

const $ = (id) => document.getElementById(id);
const STORAGE_KEY_API = "dairi_gemini_api_key";
const STORAGE_KEY_MODEL = "dairi_gemini_model";
const STORAGE_KEY_LOCAL_SLOTS = "dairi_local_slots_v1";

// ===== 状態管理 =====
const state = {
  engine: null,
  auth: null,
  db: null,
  user: null,
  firebaseReady: false,
  slots: [],
  activeSlotId: null,
  selectedImageB64: null,
  selectedImageMime: "image/jpeg",
  // カメラ＆トラッキング
  camActive: false,
  camStream: null,
  faceLandmarker: null,
  camRaf: null,
  lastVideoTime: -1,
  recenterOffset: { yaw: 0, pitch: 0, roll: 0 },
  lastRawHead: { yaw: 0, pitch: 0, roll: 0 },
  // マイク
  micActive: false,
  micStream: null,
  audioCtx: null,
  analyser: null,
  micRaf: null,
  // 録画
  recorder: null,
  recChunks: []
};

function toast(msg) {
  const el = $("toast");
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.add("hidden"), 3200);
}

// ===== 初期化 =====
window.addEventListener("DOMContentLoaded", async () => {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }

  state.engine = new DairiAvatarEngine($("viewport-canvas"));
  bindTabs();
  bindStudioControls();
  bindCustomControls();
  bindAIControls();
  bindSlotControls();
  bindSettingsControls();
  syncFormFromRecipe(state.engine.recipe);
  initFirebase();
});

// ===== Firebase 初期化（Google / Apple / Email） =====
function initFirebase() {
  const configured = FIREBASE_CONFIG && FIREBASE_CONFIG.apiKey && !FIREBASE_CONFIG.apiKey.includes("YOUR_");
  if (!configured) {
    $("firebase-warn").classList.remove("hidden");
    loadLocalSlots();
    return;
  }
  try {
    const app = initializeApp(FIREBASE_CONFIG);
    state.auth = getAuth(app);
    state.db = getFirestore(app);
    state.firebaseReady = true;

    getRedirectResult(state.auth).catch((e) => console.warn("Redirect auth:", e));

    onAuthStateChanged(state.auth, async (user) => {
      state.user = user;
      if (user) {
        $("auth-logged-out").classList.add("hidden");
        $("auth-logged-in").classList.remove("hidden");
        $("user-display").textContent = user.displayName || user.email || "ログイン済みユーザー";
        $("user-uid").textContent = `UID: ${user.uid}`;
        $("btn-account").textContent = `👤 ${(user.displayName || user.email || "アカウント").slice(0, 8)}`;
        $("slots-status").textContent = "☁️ クラウド同期";
        await loadCloudSlots();
      } else {
        $("auth-logged-out").classList.remove("hidden");
        $("auth-logged-in").classList.add("hidden");
        $("btn-account").textContent = "👤 ゲスト";
        $("slots-status").textContent = "📱 ローカル保存";
        loadLocalSlots();
      }
    });
  } catch (err) {
    console.error(err);
    $("firebase-warn").classList.remove("hidden");
    loadLocalSlots();
  }
}

async function loginWithProvider(provider) {
  if (!state.firebaseReady) return toast("Firebase設定がまだ完了していません");
  try {
    await signInWithPopup(state.auth, provider);
    toast("ログインしました！");
  } catch (err) {
    if (err.code === "auth/popup-blocked") {
      await signInWithRedirect(state.auth, provider);
    } else {
      toast(`ログイン失敗: ${err.code || err.message}`);
    }
  }
}

// ===== タブ切り替え =====
function bindTabs() {
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".panel").forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      $(`panel-${btn.dataset.tab}`).classList.add("active");
    });
  });
  $("btn-account").addEventListener("click", () => {
    document.querySelector('.tab-btn[data-tab="settings"]').click();
  });
}

// ===== スタジオ（表情・背景・カメラ・マイク・録画） =====
function bindStudioControls() {
  document.querySelectorAll(".expr-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".expr-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.engine.setExpression(btn.dataset.expr);
    });
  });

  document.querySelectorAll(".bg-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".bg-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.engine.setRecipe({ ...state.engine.recipe, bgTheme: btn.dataset.bg });
    });
  });

  $("mic-sensitivity").addEventListener("input", (e) => {
    $("mic-sens-val").textContent = `${Number(e.target.value).toFixed(1)}x`;
  });

  $("toggle-pip").addEventListener("change", (e) => {
    $("cam-pip").classList.toggle("hidden", !e.target.checked || !state.camActive);
  });

  $("toggle-autoblink").addEventListener("change", (e) => {
    state.engine.autoBlink = e.target.checked && !state.camActive;
  });

  $("toggle-demo-talk").addEventListener("change", (e) => {
    state.engine.demoTalk = e.target.checked;
  });

  $("btn-cam").addEventListener("click", toggleCamera);
  $("btn-mic").addEventListener("click", toggleMic);
  $("btn-recenter").addEventListener("click", () => {
    state.recenterOffset = { ...state.lastRawHead };
    toast("正面の向きをリセットしました");
  });
  $("btn-shot").addEventListener("click", takeScreenshot);
  $("btn-rec").addEventListener("click", toggleRecording);
}

async function toggleCamera() {
  if (state.camActive) {
    stopCamera();
    return;
  }
  const btn = $("btn-cam");
  btn.disabled = true;
  $("status-badge").textContent = "カメラ＆AI顔認識を読み込み中...";

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
      audio: false
    });
    const video = $("cam-video");
    video.srcObject = stream;
    await video.play();
    state.camStream = stream;

    if (!state.faceLandmarker) {
      const visionMod = await import("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs");
      const { FaceLandmarker, FilesetResolver } = visionMod;
      const fileset = await FilesetResolver.forVisionTasks(
        "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm"
      );
      const modelUrl = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
      try {
        state.faceLandmarker = await FaceLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: modelUrl, delegate: "GPU" },
          runningMode: "VIDEO",
          outputFaceBlendshapes: true,
          outputFacialTransformationMatrixes: true,
          numFaces: 1
        });
      } catch {
        state.faceLandmarker = await FaceLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: modelUrl, delegate: "CPU" },
          runningMode: "VIDEO",
          outputFaceBlendshapes: true,
          outputFacialTransformationMatrixes: true,
          numFaces: 1
        });
      }
    }

    state.camActive = true;
    state.engine.autoBlink = false;
    btn.classList.add("active");
    if ($("toggle-pip").checked) $("cam-pip").classList.remove("hidden");
    $("status-badge").textContent = "📷 顔トラッキング中（🎯で正面調整）";
    runCameraLoop();
  } catch (err) {
    console.error(err);
    toast("カメラ起動に失敗しました（HTTPSとカメラ権限を確認してください）");
    $("status-badge").textContent = "カメラ起動に失敗しました";
    stopCamera();
  } finally {
    btn.disabled = false;
  }
}

function stopCamera() {
  state.camActive = false;
  cancelAnimationFrame(state.camRaf);
  if (state.camStream) {
    state.camStream.getTracks().forEach((t) => t.stop());
    state.camStream = null;
  }
  $("cam-video").srcObject = null;
  $("cam-pip").classList.add("hidden");
  $("btn-cam").classList.remove("active");
  state.engine.autoBlink = $("toggle-autoblink").checked;
  $("status-badge").textContent = state.micActive ? "🎙️ マイク連動中" : "ドラッグで視点操作・カメラ/マイクで連動";
}

function runCameraLoop() {
  if (!state.camActive) return;
  const video = $("cam-video");
  if (video.readyState >= 2 && video.currentTime !== state.lastVideoTime) {
    state.lastVideoTime = video.currentTime;
    const res = state.faceLandmarker.detectForVideo(video, performance.now());

    if (res.facialTransformationMatrixes && res.facialTransformationMatrixes.length > 0) {
      const mat = new THREE.Matrix4().fromArray(res.facialTransformationMatrixes[0].data);
      const euler = new THREE.Euler().setFromRotationMatrix(mat, "YXZ");
      state.lastRawHead = { yaw: -euler.y, pitch: euler.x, roll: -euler.z };

      const yaw = THREE.MathUtils.clamp(state.lastRawHead.yaw - state.recenterOffset.yaw, -0.75, 0.75);
      const pitch = THREE.MathUtils.clamp(state.lastRawHead.pitch - state.recenterOffset.pitch, -0.5, 0.5);
      const roll = THREE.MathUtils.clamp(state.lastRawHead.roll - state.recenterOffset.roll, -0.45, 0.45);
      state.engine.setTracking({ yaw, pitch, roll });
    }

    if (res.faceBlendshapes && res.faceBlendshapes.length > 0) {
      const bs = {};
      for (const c of res.faceBlendshapes[0].categories) bs[c.categoryName] = c.score;
      const gazeX = ((bs.eyeLookOutLeft || 0) - (bs.eyeLookInLeft || 0) + (bs.eyeLookInRight || 0) - (bs.eyeLookOutRight || 0)) * 0.7;
      const gazeY = ((bs.eyeLookDownLeft || 0) - (bs.eyeLookUpLeft || 0)) * 0.9;
      const update = {
        blinkL: bs.eyeBlinkRight || 0,
        blinkR: bs.eyeBlinkLeft || 0,
        smile: ((bs.mouthSmileLeft || 0) + (bs.mouthSmileRight || 0)) * 0.5,
        gazeX: -gazeX,
        gazeY
      };
      if (!state.micActive) {
        update.mouth = Math.min(1, (bs.jawOpen || 0) * 1.45);
      }
      state.engine.setTracking(update);
    }
  }
  state.camRaf = requestAnimationFrame(runCameraLoop);
}

async function toggleMic() {
  if (state.micActive) {
    stopMic();
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx();
    await ctx.resume();
    const src = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.5;
    src.connect(analyser);

    state.micStream = stream;
    state.audioCtx = ctx;
    state.analyser = analyser;
    state.micActive = true;
    $("btn-mic").classList.add("active");
    $("status-badge").textContent = state.camActive ? "📷 顔＋🎙️ マイク連動中" : "🎙️ マイクで口パク連動中";

    const buf = new Uint8Array(analyser.frequencyBinCount);
    const loop = () => {
      if (!state.micActive) return;
      analyser.getByteTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) {
        const v = (buf[i] - 128) / 128;
        sum += v * v;
      }
      const rms = Math.sqrt(sum / buf.length);
      const sens = Number($("mic-sensitivity").value || 1.8);
      const open = Math.min(1, Math.max(0, (rms - 0.012) * 8.5 * sens));
      $("mic-meter-fill").style.width = `${Math.round(open * 100)}%`;
      state.engine.setTracking({ mouth: open });
      state.micRaf = requestAnimationFrame(loop);
    };
    loop();
  } catch (err) {
    console.error(err);
    toast("マイク権限が許可されませんでした");
  }
}

function stopMic() {
  state.micActive = false;
  cancelAnimationFrame(state.micRaf);
  if (state.micStream) state.micStream.getTracks().forEach((t) => t.stop());
  if (state.audioCtx) state.audioCtx.close().catch(() => {});
  state.micStream = null;
  state.audioCtx = null;
  $("mic-meter-fill").style.width = "0%";
  $("btn-mic").classList.remove("active");
  state.engine.setTracking({ mouth: 0 });
}

function takeScreenshot() {
  const url = $("viewport-canvas").toDataURL("image/png");
  const a = document.createElement("a");
  a.href = url;
  a.download = `${state.engine.recipe.name || "dairi"}_${Date.now()}.png`;
  a.click();
  toast("PNGスクリーンショットを保存しました");
}

function toggleRecording() {
  const btn = $("btn-rec");
  if (state.recorder && state.recorder.state === "recording") {
    state.recorder.stop();
    btn.classList.remove("recording");
    return;
  }
  const canvas = $("viewport-canvas");
  if (!canvas.captureStream || typeof MediaRecorder === "undefined") {
    return toast("このブラウザは画面録画に対応していません");
  }
  const tracks = [...canvas.captureStream(30).getVideoTracks()];
  if (state.micStream) tracks.push(...state.micStream.getAudioTracks());
  const stream = new MediaStream(tracks);
  const mime = MediaRecorder.isTypeSupported("video/webm;codecs=vp9") ? "video/webm;codecs=vp9" : "video/webm";
  state.recChunks = [];
  state.recorder = new MediaRecorder(stream, { mimeType: mime });
  state.recorder.ondataavailable = (e) => { if (e.data.size > 0) state.recChunks.push(e.data); };
  state.recorder.onstop = () => {
    const blob = new Blob(state.recChunks, { type: mime });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${state.engine.recipe.name || "dairi"}_${Date.now()}.webm`;
    a.click();
    toast("録画ファイルを保存しました");
  };
  state.recorder.start();
  btn.classList.add("recording");
  toast("録画を開始しました（もう一度押すと停止・保存）");
}

// ===== Gemini BYOK 2Dイラスト→3D化 =====
function bindAIControls() {
  $("ai-image-input").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const resized = await resizeImageToBase64(file, 1024);
    state.selectedImageB64 = resized.base64;
    state.selectedImageMime = resized.mime;
    $("ai-preview-img").src = resized.dataUrl;
    $("ai-preview-img").classList.remove("hidden");
    $("ai-drop-text").classList.add("hidden");
  });

  $("btn-ai-generate").addEventListener("click", generateAvatarWithGemini);
}

function resizeImageToBase64(file, maxSide) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = Math.round(img.width * scale);
        c.height = Math.round(img.height * scale);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        const dataUrl = c.toDataURL("image/jpeg", 0.85);
        resolve({ dataUrl, base64: dataUrl.split(",")[1], mime: "image/jpeg" });
      };
      img.onerror = reject;
      img.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

const SHARED_AI_PROXY_URL = "https://dairi-maker-ai.asterism1246.workers.dev";

async function generateAvatarWithGemini() {
  const apiKey = (localStorage.getItem(STORAGE_KEY_API) || "").trim();
  const extraPrompt = $("ai-extra-prompt").value.trim();
  if (!state.selectedImageB64 && !extraPrompt) {
    return toast("2Dイラストを選ぶか、イメージ指示を入力してください");
  }

  const model = localStorage.getItem(STORAGE_KEY_MODEL) || "gemini-3.8-flash";
  const usePersonalKey = Boolean(apiKey);
  const btn = $("btn-ai-generate");
  const log = $("ai-log");
  btn.disabled = true;
  btn.textContent = "✨ Geminiがイラストを解析中...";
  log.classList.remove("hidden");
  log.textContent = `${usePersonalKey ? "自分のAPIキー" : "共通AIサーバー"}（${model}）で特徴と配色を抽出しています...`;

  try {
    let parsed;

    if (usePersonalKey) {
      // BYOK（自分のAPIキーが設定されている場合は直接呼び出し）
      const systemPrompt = `あなたは2Dキャラクターイラストや説明文から3D VTuberアバターの設計JSONを作る専門家です。
必ず次のJSONスキーマのみを厳密に返してください（マークダウンや余分な文章は不要）。
{
  "name": "日本語のキャラ名または代理名(15文字以内)",
  "tagline": "キャラの雰囲気を表す短いフレーズ(25文字以内)",
  "analysisNote": "イラストから読み取った特徴の簡潔な日本語コメント(80文字以内)",
  "skinColor": "#HEX",
  "blushColor": "#HEX",
  "hairStyle": "short | wolf | bob | long | twintail | ponytail | spiky",
  "bangsStyle": "parted | straight | side | asymmetric",
  "hairColor": "#HEX",
  "hairSubColor": "#HEX",
  "ahoge": true または false,
  "eyeShape": "round | sharp | droopy | cat",
  "eyeColorLeft": "#HEX",
  "eyeColorRight": "#HEX",
  "eyeHighlightStyle": "circle | star | cyber | heart",
  "outfitStyle": "cyber_jacket | hoodie | blazer | sailor | tshirt",
  "outfitPrimaryColor": "#HEX",
  "outfitSecondaryColor": "#HEX",
  "outfitAccentColor": "#HEX",
  "glasses": "none | underrim | round | square | cyber_visor",
  "glassesColor": "#HEX",
  "headwear": "none | headphones | cat_ears | fox_ears | halo | horns | ribbon",
  "headwearColor": "#HEX",
  "neckwear": "none | choker | scarf | tie",
  "bgTheme": "cyber | studio | pastel | night",
  "auraColor": "#HEX"
}`;
      const parts = [{ text: systemPrompt + (extraPrompt ? `\n追加のユーザー希望: ${extraPrompt}` : "") }];
      if (state.selectedImageB64) {
        parts.push({ inline_data: { mime_type: state.selectedImageMime, data: state.selectedImageB64 } });
      }
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: { responseMimeType: "application/json", temperature: 0.45 }
        })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || `HTTP ${res.status}`);
      const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text || "";
      const cleaned = rawText.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
      parsed = JSON.parse(cleaned);
    } else {
      // 全員共通キー（Cloudflare Worker中継）
      const res = await fetch(SHARED_AI_PROXY_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageBase64: state.selectedImageB64 || "",
          imageMime: state.selectedImageMime || "image/jpeg",
          extraPrompt,
          model
        })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      parsed = json.result;
    }

    const { analysisNote, ...recipe } = parsed;
    state.engine.setRecipe(recipe);
    syncFormFromRecipe(state.engine.recipe);
    log.textContent = `✅ 生成完了：「${state.engine.recipe.name}」\n${analysisNote || "3Dアバターに反映しました！マイ代理タブから保存できます。"}`;
    toast("Geminiで3Dアバターを生成しました！");
  } catch (err) {
    console.error(err);
    log.textContent = `❌ エラー: ${err.message}`;
    toast("AI生成に失敗しました");
  } finally {
    btn.disabled = false;
    btn.textContent = "✨ Geminiで3Dアバターを生成";
  }
}

// ===== カスタムUI双方向同期 =====
const FIELD_MAP = [
  ["c-name", "name"], ["c-tagline", "tagline"], ["c-skin", "skinColor"],
  ["c-hair-style", "hairStyle"], ["c-bangs-style", "bangsStyle"],
  ["c-hair-color", "hairColor"], ["c-hair-sub", "hairSubColor"], ["c-ahoge", "ahoge"],
  ["c-eye-shape", "eyeShape"], ["c-eye-left", "eyeColorLeft"],
  ["c-eye-right", "eyeColorRight"], ["c-eye-highlight", "eyeHighlightStyle"],
  ["c-outfit-style", "outfitStyle"], ["c-outfit-primary", "outfitPrimaryColor"],
  ["c-outfit-secondary", "outfitSecondaryColor"], ["c-outfit-accent", "outfitAccentColor"],
  ["c-glasses", "glasses"], ["c-glasses-color", "glassesColor"],
  ["c-headwear", "headwear"], ["c-headwear-color", "headwearColor"],
  ["c-neckwear", "neckwear"], ["c-aura-color", "auraColor"]
];

function syncFormFromRecipe(r) {
  $("active-avatar-name").textContent = r.name || "無名の代理";
  for (const [id, key] of FIELD_MAP) {
    const el = $(id);
    if (!el) continue;
    if (el.type === "checkbox") el.checked = Boolean(r[key]);
    else el.value = r[key] ?? "";
  }
  document.querySelectorAll(".bg-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.bg === r.bgTheme);
  });
}

function bindCustomControls() {
  for (const [id, key] of FIELD_MAP) {
    const el = $(id);
    if (!el) continue;
    const ev = el.type === "text" || el.type === "color" ? "input" : "change";
    el.addEventListener(ev, () => {
      const val = el.type === "checkbox" ? el.checked : el.value;
      const next = { ...state.engine.recipe, [key]: val };
      state.engine.setRecipe(next);
      if (key === "name") $("active-avatar-name").textContent = val || "無名の代理";
    });
  }

  $("btn-random-avatar").addEventListener("click", () => {
    const pick = (a) => a[Math.floor(Math.random() * a.length)];
    const colors = ["#38bdf8", "#a855f7", "#f472b6", "#34d399", "#fbbf24", "#f87171", "#e2e8f0", "#1e293b"];
    const next = {
      ...state.engine.recipe,
      name: `代理#${Math.floor(100 + Math.random() * 900)}`,
      hairStyle: pick(["short", "wolf", "bob", "long", "twintail", "ponytail", "spiky"]),
      bangsStyle: pick(["parted", "straight", "side", "asymmetric"]),
      hairColor: pick(["#1e293b", "#312e81", "#7c2d12", "#e2e8f0", "#be185d", "#0f766e"]),
      hairSubColor: pick(colors),
      eyeColorLeft: pick(colors),
      eyeColorRight: pick(colors),
      outfitStyle: pick(["cyber_jacket", "hoodie", "blazer", "sailor", "tshirt"]),
      outfitAccentColor: pick(colors),
      glasses: pick(["none", "underrim", "round", "cyber_visor"]),
      headwear: pick(["none", "headphones", "cat_ears", "fox_ears", "halo", "horns"]),
      auraColor: pick(colors)
    };
    state.engine.setRecipe(next);
    syncFormFromRecipe(next);
  });

  $("btn-export-json").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(state.engine.recipe, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${state.engine.recipe.name || "dairi"}_recipe.json`;
    a.click();
  });

  $("btn-import-json").addEventListener("click", () => $("import-json-input").click());
  $("import-json-input").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      state.engine.setRecipe(parsed);
      syncFormFromRecipe(state.engine.recipe);
      toast("レシピを読み込みました");
    } catch {
      toast("JSONの形式が正しくありません");
    }
  });
}

// ===== 複数アバター保存（Firestore / LocalStorage） =====
function bindSlotControls() {
  $("btn-save-new").addEventListener("click", () => saveSlot(true));
  $("btn-save-overwrite").addEventListener("click", () => saveSlot(false));
}

function loadLocalSlots() {
  try {
    state.slots = JSON.parse(localStorage.getItem(STORAGE_KEY_LOCAL_SLOTS) || "[]");
  } catch {
    state.slots = [];
  }
  renderSlots();
}

async function loadCloudSlots() {
  if (!state.db || !state.user) return;
  try {
    const q = query(collection(state.db, "users", state.user.uid, "avatars"), orderBy("updatedAt", "desc"));
    const snap = await getDocs(q);
    state.slots = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderSlots();
  } catch (err) {
    console.error(err);
    toast("クラウド一覧の取得に失敗（Firestoreルールを確認してください）");
  }
}

async function saveSlot(asNew) {
  const id = (asNew || !state.activeSlotId) ? `av_${Date.now()}` : state.activeSlotId;
  const thumb = state.engine.captureThumbnail(192);
  const payload = {
    name: state.engine.recipe.name || "無名の代理",
    tagline: state.engine.recipe.tagline || "",
    recipe: { ...state.engine.recipe },
    thumbnail: thumb,
    updatedAt: Date.now()
  };

  if (state.user && state.db) {
    try {
      await setDoc(doc(state.db, "users", state.user.uid, "avatars", id), {
        ...payload,
        updatedAt: serverTimestamp()
      });
      state.activeSlotId = id;
      await loadCloudSlots();
      toast(asNew ? "クラウドに新しい代理を保存しました！" : "クラウドの代理を上書き保存しました！");
    } catch (err) {
      console.error(err);
      toast(`保存エラー: ${err.message}`);
    }
  } else {
    const idx = state.slots.findIndex((s) => s.id === id);
    const entry = { id, ...payload };
    if (idx >= 0) state.slots[idx] = entry;
    else state.slots.unshift(entry);
    state.activeSlotId = id;
    localStorage.setItem(STORAGE_KEY_LOCAL_SLOTS, JSON.stringify(state.slots));
    renderSlots();
    toast(asNew ? "端末に新しい代理を保存しました" : "端末の代理を上書き保存しました");
  }
}

async function deleteSlot(id) {
  if (!confirm("この代理アバターを削除しますか？")) return;
  if (state.user && state.db) {
    await deleteDoc(doc(state.db, "users", state.user.uid, "avatars", id));
    if (state.activeSlotId === id) state.activeSlotId = null;
    await loadCloudSlots();
  } else {
    state.slots = state.slots.filter((s) => s.id !== id);
    if (state.activeSlotId === id) state.activeSlotId = null;
    localStorage.setItem(STORAGE_KEY_LOCAL_SLOTS, JSON.stringify(state.slots));
    renderSlots();
  }
  toast("削除しました");
}

function renderSlots() {
  const grid = $("slots-grid");
  grid.innerHTML = "";
  if (state.slots.length === 0) {
    grid.innerHTML = `<div class="hint" style="grid-column:1/-1; text-align:center; padding:24px 0;">まだ保存された代理がありません。<br>上の「＋ 新しいスロットに保存」から複数種類コレクションできます！</div>`;
    return;
  }
  state.slots.forEach((slot) => {
    const card = document.createElement("div");
    card.className = `slot-card ${slot.id === state.activeSlotId ? "active" : ""}`;
    card.innerHTML = `
      <img class="slot-thumb" src="${slot.thumbnail || ""}" alt="" />
      <div class="slot-body">
        <div class="slot-name"></div>
        <div class="slot-tag"></div>
        <div class="slot-actions">
          <button class="load">切替</button>
          <button class="del">削除</button>
        </div>
      </div>
    `;
    card.querySelector(".slot-name").textContent = slot.name || "無名の代理";
    card.querySelector(".slot-tag").textContent = slot.tagline || " ";
    card.querySelector(".load").addEventListener("click", (e) => {
      e.stopPropagation();
      state.activeSlotId = slot.id;
      state.engine.setRecipe(slot.recipe || DEFAULT_RECIPE);
      syncFormFromRecipe(state.engine.recipe);
      renderSlots();
      toast(`「${slot.name}」に切り替えました`);
    });
    card.querySelector(".del").addEventListener("click", (e) => {
      e.stopPropagation();
      deleteSlot(slot.id);
    });
    grid.appendChild(card);
  });
}

// ===== 設定（認証ボタン・BYOK APIキー） =====
function bindSettingsControls() {
  $("btn-login-google").addEventListener("click", () => {
    loginWithProvider(new GoogleAuthProvider());
  });
  $("btn-login-apple").addEventListener("click", () => {
    const apple = new OAuthProvider("apple.com");
    apple.addScope("email");
    apple.addScope("name");
    loginWithProvider(apple);
  });
  $("btn-login-email").addEventListener("click", async () => {
    if (!state.firebaseReady) return toast("Firebase設定が未完了です");
    const email = $("auth-email").value.trim();
    const pw = $("auth-password").value;
    if (!email || pw.length < 6) return toast("メールアドレスと6文字以上のパスワードを入力してください");
    try {
      await signInWithEmailAndPassword(state.auth, email, pw);
      toast("ログインしました！");
    } catch (e) {
      toast(`ログイン失敗: ${e.code}`);
    }
  });
  $("btn-signup-email").addEventListener("click", async () => {
    if (!state.firebaseReady) return toast("Firebase設定が未完了です");
    const email = $("auth-email").value.trim();
    const pw = $("auth-password").value;
    if (!email || pw.length < 6) return toast("メールアドレスと6文字以上のパスワードを入力してください");
    try {
      await createUserWithEmailAndPassword(state.auth, email, pw);
      toast("アカウントを作成してログインしました！");
    } catch (e) {
      toast(`登録失敗: ${e.code}`);
    }
  });
  $("btn-reset-pw").addEventListener("click", async () => {
    if (!state.firebaseReady) return toast("Firebase設定が未完了です");
    const email = $("auth-email").value.trim();
    if (!email) return toast("リセットしたいメールアドレスを入力してください");
    try {
      await sendPasswordResetEmail(state.auth, email);
      toast("パスワード再設定メールを送信しました");
    } catch (e) {
      toast(`送信失敗: ${e.code}`);
    }
  });
  $("btn-logout").addEventListener("click", async () => {
    if (state.auth) await signOut(state.auth);
    state.activeSlotId = null;
    toast("ログアウトしました");
  });

  // BYOK 設定読み込み
  $("gemini-api-key").value = localStorage.getItem(STORAGE_KEY_API) || "";
  const savedModel = localStorage.getItem(STORAGE_KEY_MODEL) || "gemini-3.8-flash";
  const presets = ["gemini-3.8-flash", "gemini-3.5-flash-lite", "gemini-4-argon"];
  if (presets.includes(savedModel)) {
    $("gemini-model").value = savedModel;
  } else {
    $("gemini-model").value = "custom";
    $("gemini-model-custom").value = savedModel;
    $("gemini-model-custom").classList.remove("hidden");
  }
  $("gemini-model").addEventListener("change", (e) => {
    $("gemini-model-custom").classList.toggle("hidden", e.target.value !== "custom");
  });
  $("btn-save-api").addEventListener("click", () => {
    const key = $("gemini-api-key").value.trim();
    const model = $("gemini-model").value === "custom"
      ? ($("gemini-model-custom").value.trim() || "gemini-3.8-flash")
      : $("gemini-model").value;
    localStorage.setItem(STORAGE_KEY_API, key);
    localStorage.setItem(STORAGE_KEY_MODEL, model);
    toast("Gemini設定をこの端末に保存しました");
  });
  $("btn-clear-api").addEventListener("click", () => {
    localStorage.removeItem(STORAGE_KEY_API);
    $("gemini-api-key").value = "";
    toast("APIキーを削除しました");
  });
}
