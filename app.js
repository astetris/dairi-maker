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
import { DairiLive2DEngine, DEFAULT_RECIPE } from "./live2d_engine.js?v=2.2.0";

const $ = (id) => document.getElementById(id);
const SHARED_AI_PROXY_URL = "https://dairi-maker-ai.asterism1246.workers.dev";
const ADMIN_PASSCODE = "dairi-admin";
const STORAGE_KEY_API = "dairi_gemini_api_key";
const STORAGE_KEY_MODEL = "dairi_gemini_model";
const STORAGE_KEY_AI_MODE = "dairi_ai_gen_mode";
const STORAGE_KEY_LOCAL_SLOTS = "dairi_local_slots_v1";
const STORAGE_KEY_USAGE = "dairi_model_usage_v1";

const MODEL_CATALOG = [
  { id: "auto", label: "⚡ 自動リレー（使えるモデルを自動探索・推奨）", group: "auto", rpmLimit: 55, freeAvailable: true },
  { id: "gemini-2.5-flash-lite", label: "Gemini 2.5 Flash Lite（安定版 / 10 RPM）", group: "free", rpmLimit: 10, freeAvailable: true },
  { id: "gemini-2.5-flash", label: "Gemini 2.5 Flash（安定版）", group: "free", rpmLimit: 10, freeAvailable: true },
  { id: "gemini-3-flash-preview", label: "Gemini 3 Flash Preview（5 RPM）", group: "free", rpmLimit: 5, freeAvailable: true },
  { id: "gemini-3.1-flash-lite-preview", label: "Gemini 3.1 Flash Lite Preview（15 RPM）", group: "free", rpmLimit: 15, freeAvailable: true },
  { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash Lite（15 RPM）", group: "free", rpmLimit: 15, freeAvailable: true },
  { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash（5 RPM）", group: "free", rpmLimit: 5, freeAvailable: true },
  { id: "gemma-4-31b-it", label: "Gemma 4 31B（30 RPM）", group: "free", rpmLimit: 30, freeAvailable: true },
  { id: "gemma-4-26b-a4b-it", label: "Gemma 4 26B（30 RPM）", group: "free", rpmLimit: 30, freeAvailable: true },
  { id: "gemini-4-carbon", label: "Gemini 4 Carbon（無料枠 0 / 有料向け）", group: "paid", rpmLimit: 0, freeAvailable: false },
  { id: "gemini-3.1-pro", label: "Gemini 3.1 Pro（無料枠 0 / 有料向け）", group: "paid", rpmLimit: 0, freeAvailable: false }
];

const SYSTEM_PROMPT = `あなたは2Dキャラクターイラストから「代理メーカー v2.0（高精細Live2D風エンジン）」用の設計JSONを作る専門家です。
以下のJSON形式のみを厳密に出力してください（余分な解説文は不要）。
{
  "name": "日本語のキャラ名(15文字以内)",
  "tagline": "雰囲気を表す短いフレーズ(25文字以内)",
  "analysisNote": "読み取った特徴のコメント(80文字以内)",
  "skinColor": "#HEX",
  "blushColor": "#HEX",
  "cheekMark": "none | exclamation4 | lines | bandaid | heart | star",
  "mouthStyle": "smile | normal | cat | cool",
  "hairStyle": "wolf | short | bob | long | twintail | ponytail | spiky",
  "bangsStyle": "parted | straight | side | asymmetric",
  "hairColor": "#HEX",
  "hairSubColor": "#HEX",
  "hairGloss": true,
  "ahoge": true,
  "outlineEnabled": true,
  "outlineColor": "#HEX",
  "eyeShape": "sharp | round | droopy | cat",
  "eyeSize": 1.0,
  "eyeColorLeft": "#HEX",
  "eyeColorRight": "#HEX",
  "eyeHighlightStyle": "circle | star | cyber | heart",
  "eyelinerColor": "#HEX",
  "outfitStyle": "hoodie | cyber_jacket | blazer | sailor | tshirt",
  "outfitPrimaryColor": "#HEX",
  "outfitSecondaryColor": "#HEX",
  "outfitAccentColor": "#HEX",
  "outfitInnerColor": "#HEX",
  "glasses": "none | underrim | round | square | cyber_visor",
  "glassesColor": "#HEX",
  "earring": "none | hollow_diamond | diamond_left | diamond | ring | cross",
  "earringColor": "#HEX",
  "headwear": "none | headphones | cat_ears | fox_ears | halo | horns | ribbon",
  "headwearColor": "#HEX",
  "neckwear": "none | choker | scarf | tie",
  "effect": "none | sparkle | sweat | anger | heart | cyber_hud",
  "bgTheme": "lavender_star | cyber | studio | pastel | night | sunset",
  "auraColor": "#HEX",
  "customParts": []
}`;

const PASTE_PROMPT_TEMPLATE = `添付したキャラクターイラストを「代理メーカー v2.0（高精細Live2D風エンジン）」で再現するためのJSONコードを作ってください。
以下のJSONスキーマで、jsonコードブロックのみを出力してください。
特徴的な目尻アイライン色(eyelinerColor)、パーカーのインナー色(outfitInnerColor)、頬マーク(exclamation4等)、中抜きダイヤピアス(hollow_diamond)まで細密に再現してください。

${SYSTEM_PROMPT.slice(SYSTEM_PROMPT.indexOf("{"))}`;

const state = {
  engine2d: null,
  engineVrm: null,
  activeEngineMode: "anime25d", // "anime25d" | "photo25d" | "vrm3d"
  auth: null,
  db: null,
  user: null,
  firebaseReady: false,
  slots: [],
  activeSlotId: null,
  selectedImageB64: null,
  selectedImageMime: "image/jpeg",
  selectedImageDataUrl: null,
  aiGenMode: "api",
  workerStats: {},
  adminUnlocked: false,
  brandTapCount: 0,
  brandTapTimer: null,
  camActive: false,
  camStream: null,
  faceLandmarker: null,
  camRaf: null,
  lastVideoTime: -1,
  recenterOffset: { yaw: 0, pitch: 0, roll: 0 },
  lastRawHead: { yaw: 0, pitch: 0, roll: 0 },
  micActive: false,
  micStream: null,
  audioCtx: null,
  analyser: null,
  micRaf: null,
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

function getActiveCanvas() {
  return state.activeEngineMode === "vrm3d" ? $("viewport-vrm") : $("viewport-2d");
}

function broadcastTracking(data) {
  if (state.engine2d) state.engine2d.setTracking(data);
  if (state.engineVrm) state.engineVrm.setTracking(data);
}

// ===== 描画エンジン切替 =====
async function switchEngineMode(mode) {
  state.activeEngineMode = mode;
  document.querySelectorAll(".engine-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.engine === mode);
  });
  $("box-photo25d").classList.toggle("hidden", mode !== "photo25d");
  $("box-vrm3d").classList.toggle("hidden", mode !== "vrm3d");

  if (mode === "vrm3d") {
    $("viewport-2d").classList.add("hidden");
    $("viewport-vrm").classList.remove("hidden");
    state.engine2d.setActive(false);
    if (!state.engineVrm) {
      $("vrm-status-text").textContent = "VRMエンジンを初期化中...";
      const mod = await import("./vrm_engine.js?v=2.2.0");
      state.engineVrm = new mod.DairiVRMEngine($("viewport-vrm"));
      state.engineVrm.setBackground(state.engine2d.recipe.bgTheme);
      $("vrm-status-text").textContent = "準備完了：上のボタンから .vrm ファイルを選んでください";
    }
    state.engineVrm.setActive(true);
  } else {
    $("viewport-vrm").classList.add("hidden");
    $("viewport-2d").classList.remove("hidden");
    if (state.engineVrm) state.engineVrm.setActive(false);
    state.engine2d.setActive(true);
    state.engine2d.setRenderMode(mode);
    state.engine2d.resize();
  }
}

// ===== 使用量トラッカー =====
function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

function loadUsageStore() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY_USAGE) || "{}");
    if (raw.day !== todayStr()) return { day: todayStr(), totalReqs: 0, totalTokens: 0, models: {} };
    return raw;
  } catch {
    return { day: todayStr(), totalReqs: 0, totalTokens: 0, models: {} };
  }
}

function recordLocalUsage(modelId, ok, status, usageMeta = null, errMsg = "") {
  const store = loadUsageStore();
  const now = Date.now();
  if (!store.models[modelId]) {
    store.models[modelId] = { hits: [], todayCount: 0, tokens: 0, lastOk: null, lastStatus: null, lastError: "" };
  }
  const m = store.models[modelId];
  m.hits = (m.hits || []).filter((t) => now - t < 60_000);
  m.hits.push(now);
  m.todayCount = (m.todayCount || 0) + 1;
  const tok = Number(usageMeta?.totalTokenCount || 0);
  m.tokens = (m.tokens || 0) + tok;
  m.lastOk = ok;
  m.lastStatus = status;
  m.lastError = String(errMsg || "").slice(0, 100);
  store.totalReqs = (store.totalReqs || 0) + 1;
  store.totalTokens = (store.totalTokens || 0) + tok;
  localStorage.setItem(STORAGE_KEY_USAGE, JSON.stringify(store));
  renderUsageMonitor();
}

async function fetchWorkerStatus() {
  try {
    const res = await fetch(`${SHARED_AI_PROXY_URL}/status`);
    if (res.ok) {
      const json = await res.json();
      state.workerStats = json.stats || {};
    }
  } catch {}
  renderUsageMonitor();
}

function getSelectedModelId() {
  const sel = $("gemini-model").value;
  if (sel === "custom") return ($("gemini-model-custom").value || "").trim() || "gemini-3.5-flash-lite";
  return sel || "auto";
}

function updateModeBadge() {
  const hasKey = Boolean((localStorage.getItem(STORAGE_KEY_API) || "").trim());
  const model = localStorage.getItem(STORAGE_KEY_MODEL) || "auto";
  if (state.aiGenMode === "paste") {
    $("ai-active-mode-badge").textContent = "📋 コード直貼り（制限なし）";
  } else {
    $("ai-active-mode-badge").textContent = `${hasKey ? "管理者キー" : "共通AI"} · ${model}`;
  }
  $("stat-conn-mode").textContent = hasKey ? "管理者キー" : "共通AI";
  const adminBadge = $("admin-conn-status");
  if (adminBadge) adminBadge.textContent = hasKey ? "個人キー有効" : "共通AI動作中";
}

function renderUsageMonitor() {
  const store = loadUsageStore();
  const now = Date.now();
  const currentModel = localStorage.getItem(STORAGE_KEY_MODEL) || "auto";
  $("stat-today-reqs").textContent = `${store.totalReqs || 0} 回`;
  $("stat-today-tokens").textContent = `${(store.totalTokens || 0).toLocaleString()} tok`;
  updateModeBadge();
  syncModelTriggerBar();

  const list = $("model-usage-list");
  list.innerHTML = "";
  const hasPersonalKey = Boolean((localStorage.getItem(STORAGE_KEY_API) || "").trim());

  MODEL_CATALOG.forEach((item) => {
    const localM = store.models[item.id] || {};
    const workerM = state.workerStats[item.id] || {};
    const localRpm = (localM.hits || []).filter((t) => now - t < 60_000).length;
    const rpmUsed = hasPersonalKey ? localRpm : Math.max(localRpm, workerM.rpmUsed || 0);
    const lastOk = localM.lastOk !== undefined && localM.lastOk !== null ? localM.lastOk : workerM.lastOk;
    const lastStatus = localM.lastStatus || workerM.lastStatus;

    let badgeClass = "ok";
    let badgeText = item.freeAvailable ? "🟢 無料枠あり" : "🔴 無料枠 0";
    if (lastOk === true) { badgeClass = "ok"; badgeText = "🟢 利用確認済"; }
    else if (lastOk === false) {
      badgeClass = lastStatus === 429 && item.freeAvailable ? "warn" : "ng";
      badgeText = lastStatus === 429 ? (item.freeAvailable ? "🟡 上限(429)" : "🔴 枠0(429)") : `🔴 不可(${lastStatus || "ERR"})`;
    }

    const pct = item.rpmLimit > 0 ? Math.min(100, Math.round((rpmUsed / item.rpmLimit) * 100)) : 100;
    const barClass = item.rpmLimit === 0 ? "zero" : pct >= 80 ? "warn" : "";

    const row = document.createElement("div");
    row.className = `usage-row ${currentModel === item.id ? "selected" : ""}`;
    row.innerHTML = `
      <div class="usage-row-top">
        <span>${item.id}</span>
        <span class="pill-status ${badgeClass}">${badgeText}</span>
      </div>
      <div class="usage-row-meta">
        <span>直近1分: ${rpmUsed} / ${item.rpmLimit} RPM</span>
        <span>本日: ${localM.todayCount || 0}回</span>
      </div>
      <div class="usage-bar"><div class="usage-bar-fill ${barClass}" style="width:${pct}%"></div></div>
    `;
    row.addEventListener("click", () => {
      $("gemini-model").value = item.id;
      $("gemini-model-custom").classList.add("hidden");
      localStorage.setItem(STORAGE_KEY_MODEL, item.id);
      renderUsageMonitor();
      toast(`モデルを ${item.id} に切り替えました`);
    });
    list.appendChild(row);
  });
}

// ===== 初期化 =====
window.addEventListener("DOMContentLoaded", async () => {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js?v=2.2.0").then((reg) => reg.update()).catch(() => {});
  }

  state.engine2d = new DairiLive2DEngine($("viewport-2d"));
  populateModelSelect();
  bindTabs();
  bindStudioControls();
  bindCustomControls();
  bindAIControls();
  bindSlotControls();
  bindSettingsControls();
  bindAdminControls();
  bindMcModelModal();
  syncFormFromRecipe(state.engine2d.recipe);
  initFirebase();
  fetchWorkerStatus();
});

function populateModelSelect() {
  const sel = $("gemini-model");
  sel.innerHTML = "";
  const gAuto = document.createElement("optgroup"); gAuto.label = "⚡ おすすめ（自動フォールバック）";
  const gFree = document.createElement("optgroup"); gFree.label = "🟢 無料枠あり";
  const gPaid = document.createElement("optgroup"); gPaid.label = "🔴 無料枠 0（有料キー向け）";
  MODEL_CATALOG.forEach((m) => {
    const opt = document.createElement("option");
    opt.value = m.id; opt.textContent = m.label;
    if (m.group === "auto") gAuto.appendChild(opt);
    else if (m.group === "free") gFree.appendChild(opt);
    else gPaid.appendChild(opt);
  });
  const optCustom = document.createElement("option");
  optCustom.value = "custom"; optCustom.textContent = "✏️ カスタムモデル名を入力...";
  sel.append(gAuto, gFree, gPaid, optCustom);
}

// ===== 隠し管理者ページ =====
function bindAdminControls() {
  $("brand-trigger").addEventListener("click", () => {
    state.brandTapCount += 1;
    clearTimeout(state.brandTapTimer);
    state.brandTapTimer = setTimeout(() => { state.brandTapCount = 0; }, 1600);
    if (state.brandTapCount >= 5) {
      state.brandTapCount = 0;
      $("gemini-api-key").value = localStorage.getItem(STORAGE_KEY_API) || "";
      $("admin-lock-view").classList.toggle("hidden", state.adminUnlocked);
      $("admin-main-view").classList.toggle("hidden", !state.adminUnlocked);
      updateModeBadge();
      $("admin-modal").classList.remove("hidden");
    }
  });
  $("btn-admin-close").addEventListener("click", () => $("admin-modal").classList.add("hidden"));
  $("admin-modal").addEventListener("click", (e) => { if (e.target === $("admin-modal")) $("admin-modal").classList.add("hidden"); });
  $("btn-admin-unlock").addEventListener("click", () => {
    if ($("admin-pass-input").value.trim() === ADMIN_PASSCODE) {
      state.adminUnlocked = true;
      $("admin-pass-input").value = "";
      $("admin-lock-view").classList.add("hidden");
      $("admin-main-view").classList.remove("hidden");
      updateModeBadge();
      toast("管理者ページのロックを解除しました");
    } else toast("パスコードが違います");
  });
  $("btn-admin-lock").addEventListener("click", () => {
    state.adminUnlocked = false;
    $("admin-lock-view").classList.remove("hidden");
    $("admin-main-view").classList.add("hidden");
  });
  $("btn-save-api").addEventListener("click", () => {
    const key = $("gemini-api-key").value.trim();
    if (key) { localStorage.setItem(STORAGE_KEY_API, key); toast("個人APIキーを保存しました"); }
    else { localStorage.removeItem(STORAGE_KEY_API); toast("共通AIモードに切り替えました"); }
    renderUsageMonitor();
  });
  $("btn-clear-api").addEventListener("click", () => {
    localStorage.removeItem(STORAGE_KEY_API);
    $("gemini-api-key").value = "";
    renderUsageMonitor();
    toast("APIキーを削除し、共通AIに戻しました");
  });
  $("btn-admin-check-worker").addEventListener("click", async () => {
    const log = $("admin-debug-log");
    log.classList.remove("hidden");
    log.textContent = "Worker確認中...";
    try {
      const t0 = performance.now();
      const res = await fetch(`${SHARED_AI_PROXY_URL}/status`);
      const ms = Math.round(performance.now() - t0);
      const json = await res.json().catch(() => ({}));
      log.textContent = res.ok
        ? `🟢 Worker接続OK（${ms}ms）\nシークレットキー: ${json.hasKey ? "あり ✅" : "未設定 ❌"}`
        : `🔴 HTTP ${res.status}`;
    } catch (e) { log.textContent = `❌ ${e.message}`; }
  });
  $("btn-admin-clear-cache").addEventListener("click", async () => {
    if ("caches" in window) { const ks = await caches.keys(); await Promise.all(ks.map((k) => caches.delete(k))); }
    if ("serviceWorker" in navigator) { const rs = await navigator.serviceWorker.getRegistrations(); await Promise.all(rs.map((r) => r.unregister())); }
    toast("キャッシュを削除しました。再読み込みします...");
    setTimeout(() => location.reload(), 700);
  });
}

// ===== Firebase 初期化 =====
function initFirebase() {
  const configured = FIREBASE_CONFIG && FIREBASE_CONFIG.apiKey && !FIREBASE_CONFIG.apiKey.includes("YOUR_");
  if (!configured) { $("firebase-warn").classList.remove("hidden"); loadLocalSlots(); return; }
  try {
    const app = initializeApp(FIREBASE_CONFIG);
    state.auth = getAuth(app);
    state.db = getFirestore(app);
    state.firebaseReady = true;
    getRedirectResult(state.auth).catch(() => {});
    onAuthStateChanged(state.auth, async (user) => {
      state.user = user;
      if (user) {
        $("auth-logged-out").classList.add("hidden");
        $("auth-logged-in").classList.remove("hidden");
        $("user-display").textContent = user.displayName || user.email || "ログイン済み";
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
  } catch { $("firebase-warn").classList.remove("hidden"); loadLocalSlots(); }
}

async function loginWithProvider(provider) {
  if (!state.firebaseReady) return toast("Firebase未設定です");
  try { await signInWithPopup(state.auth, provider); toast("ログインしました！"); }
  catch (err) {
    if (err.code === "auth/popup-blocked") await signInWithRedirect(state.auth, provider);
    else toast(`ログイン失敗: ${err.code || err.message}`);
  }
}

// ===== タブ＆パネル拡大 =====
function bindTabs() {
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".panel").forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      $(`panel-${btn.dataset.tab}`).classList.add("active");
      if (btn.dataset.tab === "settings") fetchWorkerStatus();
    });
  });
  $("btn-account").addEventListener("click", () => document.querySelector('.tab-btn[data-tab="settings"]').click());
  $("btn-toggle-dock").addEventListener("click", () => {
    const exp = $("app").classList.toggle("dock-expanded");
    $("btn-toggle-dock").textContent = exp ? "▼ アバター表示を広く戻す" : "▲ パネルを広くする";
    setTimeout(() => { state.engine2d.resize(); if (state.engineVrm) state.engineVrm.resize(); }, 60);
  });
}

// ===== スタジオ =====
function bindStudioControls() {
  document.querySelectorAll(".engine-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchEngineMode(btn.dataset.engine));
  });

  // 原画Live画像読み込み
  $("btn-pick-photo").addEventListener("click", () => $("photo-live-input").click());
  $("photo-live-input").addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => loadPhotoLiveFromDataUrl(reader.result);
    reader.readAsDataURL(file);
  });

  const syncPhotoCfg = () => {
    state.engine2d.setPhotoConfig({
      enableBlink: $("photo-blink").checked,
      enableMouth: $("photo-mouth").checked,
      eyeY: Number($("photo-eye-y").value),
      eyeSpan: Number($("photo-eye-span").value),
      eyeScale: Number($("photo-eye-scale").value),
      mouthY: Number($("photo-mouth-y").value)
    });
  };
  ["photo-blink", "photo-mouth", "photo-eye-y", "photo-eye-span", "photo-eye-scale", "photo-mouth-y"].forEach((id) => {
    $(id).addEventListener("input", syncPhotoCfg);
    $(id).addEventListener("change", syncPhotoCfg);
  });

  // VRMファイル読み込み
  $("btn-pick-vrm").addEventListener("click", () => $("vrm-file-input").click());
  $("vrm-file-input").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    await switchEngineMode("vrm3d");
    $("vrm-status-text").textContent = `読み込み中: ${file.name}...`;
    try {
      await state.engineVrm.loadVRMFile(file);
      $("vrm-status-text").textContent = `✅ 読み込み完了: ${file.name}`;
      $("active-avatar-name").textContent = file.name.replace(/\.vrm$/i, "");
      toast("VRMモデルを読み込みました！");
    } catch (err) {
      $("vrm-status-text").textContent = `❌ エラー: ${err.message}`;
      toast("VRMの読み込みに失敗しました");
    }
  });

  document.querySelectorAll(".expr-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".expr-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.engine2d.setExpression(btn.dataset.expr);
      if (state.engineVrm) state.engineVrm.setExpression(btn.dataset.expr);
    });
  });

  document.querySelectorAll(".fx-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".fx-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.engine2d.setEffect(btn.dataset.fx);
    });
  });

  document.querySelectorAll(".cam-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".cam-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.engine2d.setCameraPreset(btn.dataset.cam);
      if (state.engineVrm) state.engineVrm.setCameraPreset(btn.dataset.cam);
    });
  });

  document.querySelectorAll(".bg-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".bg-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.engine2d.setRecipe({ ...state.engine2d.recipe, bgTheme: btn.dataset.bg });
      if (state.engineVrm) state.engineVrm.setBackground(btn.dataset.bg);
    });
  });

  $("mic-sensitivity").addEventListener("input", (e) => { $("mic-sens-val").textContent = `${Number(e.target.value).toFixed(1)}x`; });
  if ($("motion-smooth")) {
    $("motion-smooth").addEventListener("input", (e) => {
      const v = Number(e.target.value);
      $("motion-smooth-val").textContent = `${v.toFixed(1)}x`;
      state.engine2d.setSmoothness(v);
    });
  }
  $("toggle-pip").addEventListener("change", (e) => { $("cam-pip").classList.toggle("hidden", !e.target.checked || !state.camActive); });
  $("toggle-autoblink").addEventListener("change", (e) => { state.engine2d.autoBlink = e.target.checked && !state.camActive; });
  $("toggle-demo-talk").addEventListener("change", (e) => { state.engine2d.demoTalk = e.target.checked; });

  $("btn-cam").addEventListener("click", toggleCamera);
  $("btn-mic").addEventListener("click", toggleMic);
  $("btn-recenter").addEventListener("click", () => { state.recenterOffset = { ...state.lastRawHead }; toast("正面の向きをリセットしました"); });
  $("btn-shot").addEventListener("click", takeScreenshot);
  $("btn-rec").addEventListener("click", toggleRecording);
}

function loadPhotoLiveFromDataUrl(dataUrl) {
  const img = new Image();
  img.onload = () => {
    state.engine2d.setPhotoImage(img);
    switchEngineMode("photo25d");
    toast("原画イラストをLive2D風モードで読み込みました！");
  };
  img.src = dataUrl;
}

// ===== カメラ＆マイク =====
async function toggleCamera() {
  if (state.camActive) { stopCamera(); return; }
  const btn = $("btn-cam");
  btn.disabled = true;
  $("status-badge").textContent = "カメラ＆AI顔認識を読み込み中...";
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
    const video = $("cam-video");
    video.srcObject = stream;
    await video.play();
    state.camStream = stream;

    if (!state.faceLandmarker) {
      const visionMod = await import("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs");
      const { FaceLandmarker, FilesetResolver } = visionMod;
      const fileset = await FilesetResolver.forVisionTasks("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm");
      const modelUrl = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
      try {
        state.faceLandmarker = await FaceLandmarker.createFromOptions(fileset, { baseOptions: { modelAssetPath: modelUrl, delegate: "GPU" }, runningMode: "VIDEO", outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true, numFaces: 1 });
      } catch {
        state.faceLandmarker = await FaceLandmarker.createFromOptions(fileset, { baseOptions: { modelAssetPath: modelUrl, delegate: "CPU" }, runningMode: "VIDEO", outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true, numFaces: 1 });
      }
    }

    state.camActive = true;
    state.engine2d.autoBlink = false;
    btn.classList.add("active");
    if ($("toggle-pip").checked) $("cam-pip").classList.remove("hidden");
    $("status-badge").textContent = "📷 顔トラッキング中（🎯で正面調整）";
    runCameraLoop();
  } catch (err) {
    console.error(err);
    toast("カメラ起動に失敗しました");
    stopCamera();
  } finally { btn.disabled = false; }
}

function stopCamera() {
  state.camActive = false;
  cancelAnimationFrame(state.camRaf);
  if (state.camStream) { state.camStream.getTracks().forEach((t) => t.stop()); state.camStream = null; }
  $("cam-video").srcObject = null;
  $("cam-pip").classList.add("hidden");
  $("btn-cam").classList.remove("active");
  state.engine2d.autoBlink = $("toggle-autoblink").checked;
  $("status-badge").textContent = state.micActive ? "🎙️ マイク連動中" : "ドラッグで視点操作・カメラ/マイクで連動";
}

function runCameraLoop() {
  if (!state.camActive) return;
  const video = $("cam-video");
  if (video.readyState >= 2 && video.currentTime !== state.lastVideoTime) {
    state.lastVideoTime = video.currentTime;
    const res = state.faceLandmarker.detectForVideo(video, performance.now());
    if (res.facialTransformationMatrixes?.length > 0) {
      const mat = new THREE.Matrix4().fromArray(res.facialTransformationMatrixes[0].data);
      const euler = new THREE.Euler().setFromRotationMatrix(mat, "YXZ");
      state.lastRawHead = { yaw: -euler.y, pitch: euler.x, roll: -euler.z };
      broadcastTracking({
        yaw: THREE.MathUtils.clamp(state.lastRawHead.yaw - state.recenterOffset.yaw, -0.75, 0.75),
        pitch: THREE.MathUtils.clamp(state.lastRawHead.pitch - state.recenterOffset.pitch, -0.5, 0.5),
        roll: THREE.MathUtils.clamp(state.lastRawHead.roll - state.recenterOffset.roll, -0.45, 0.45)
      });
    }
    if (res.faceBlendshapes?.length > 0) {
      const bs = {};
      for (const c of res.faceBlendshapes[0].categories) bs[c.categoryName] = c.score;
      const gazeX = ((bs.eyeLookOutLeft || 0) - (bs.eyeLookInLeft || 0) + (bs.eyeLookInRight || 0) - (bs.eyeLookOutRight || 0)) * 0.7;
      const gazeY = ((bs.eyeLookDownLeft || 0) - (bs.eyeLookUpLeft || 0)) * 0.9;
      const update = { blinkL: bs.eyeBlinkRight || 0, blinkR: bs.eyeBlinkLeft || 0, smile: ((bs.mouthSmileLeft || 0) + (bs.mouthSmileRight || 0)) * 0.5, gazeX: -gazeX, gazeY };
      if (!state.micActive) update.mouth = Math.min(1, (bs.jawOpen || 0) * 1.45);
      broadcastTracking(update);
    }
  }
  state.camRaf = requestAnimationFrame(runCameraLoop);
}

async function toggleMic() {
  if (state.micActive) { stopMic(); return; }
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
    state.micStream = stream; state.audioCtx = ctx; state.analyser = analyser; state.micActive = true;
    $("btn-mic").classList.add("active");
    const buf = new Uint8Array(analyser.frequencyBinCount);
    const loop = () => {
      if (!state.micActive) return;
      analyser.getByteTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; sum += v * v; }
      const rms = Math.sqrt(sum / buf.length);
      const sens = Number($("mic-sensitivity").value || 1.8);
      const open = Math.min(1, Math.max(0, (rms - 0.012) * 8.5 * sens));
      $("mic-meter-fill").style.width = `${Math.round(open * 100)}%`;
      broadcastTracking({ mouth: open });
      state.micRaf = requestAnimationFrame(loop);
    };
    loop();
  } catch { toast("マイク権限が許可されませんでした"); }
}

function stopMic() {
  state.micActive = false;
  cancelAnimationFrame(state.micRaf);
  if (state.micStream) state.micStream.getTracks().forEach((t) => t.stop());
  if (state.audioCtx) state.audioCtx.close().catch(() => {});
  state.micStream = null; state.audioCtx = null;
  $("mic-meter-fill").style.width = "0%";
  $("btn-mic").classList.remove("active");
  broadcastTracking({ mouth: 0 });
}

function takeScreenshot() {
  const url = getActiveCanvas().toDataURL("image/png");
  const a = document.createElement("a");
  a.href = url;
  a.download = `${state.engine2d.recipe.name || "dairi"}_${Date.now()}.png`;
  a.click();
  toast("高解像度PNGスクショを保存しました");
}

function toggleRecording() {
  const btn = $("btn-rec");
  if (state.recorder && state.recorder.state === "recording") { state.recorder.stop(); btn.classList.remove("recording"); return; }
  const canvas = getActiveCanvas();
  if (!canvas.captureStream || typeof MediaRecorder === "undefined") return toast("録画非対応ブラウザです");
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
    a.download = `${state.engine2d.recipe.name || "dairi"}_${Date.now()}.webm`;
    a.click();
    toast("録画ファイルを保存しました");
  };
  state.recorder.start();
  btn.classList.add("recording");
  toast("録画を開始しました（もう一度押すと保存）");
}

// ===== AI生成（搭載AI / コード直貼り切替） =====
function setAiGenMode(mode) {
  state.aiGenMode = mode === "paste" ? "paste" : "api";
  localStorage.setItem(STORAGE_KEY_AI_MODE, state.aiGenMode);
  document.querySelectorAll(".ai-mode-btn").forEach((b) => b.classList.toggle("active", b.dataset.aiMode === state.aiGenMode));
  $("ai-view-api").classList.toggle("hidden", state.aiGenMode !== "api");
  $("ai-view-paste").classList.toggle("hidden", state.aiGenMode !== "paste");
  updateModeBadge();
}

function extractJsonObject(raw) {
  const text = String(raw || "").trim();
  if (!text) throw new Error("コードが空です");
  const fenceMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : text;
  try { return JSON.parse(candidate); }
  catch {
    const s = candidate.indexOf("{"), e = candidate.lastIndexOf("}");
    if (s >= 0 && e > s) return JSON.parse(candidate.slice(s, e + 1));
    throw new Error("JSONオブジェクトが見つかりませんでした");
  }
}

function bindAIControls() {
  setAiGenMode(localStorage.getItem(STORAGE_KEY_AI_MODE) || "api");
  document.querySelectorAll(".ai-mode-btn").forEach((btn) => btn.addEventListener("click", () => setAiGenMode(btn.dataset.aiMode)));

  $("ai-image-input").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const resized = await resizeImageToBase64(file, 1024);
    state.selectedImageB64 = resized.base64;
    state.selectedImageMime = resized.mime;
    state.selectedImageDataUrl = resized.dataUrl;
    $("ai-preview-img").src = resized.dataUrl;
    $("ai-preview-img").classList.remove("hidden");
    $("ai-drop-text").classList.add("hidden");
  });

  $("btn-use-as-photo").addEventListener("click", () => {
    if (!state.selectedImageDataUrl) return toast("先に2Dイラストを選択してください");
    loadPhotoLiveFromDataUrl(state.selectedImageDataUrl);
  });

  $("btn-ai-generate").addEventListener("click", generateAvatarWithGemini);

  $("btn-copy-prompt").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(PASTE_PROMPT_TEMPLATE); toast("v2.0プロンプトをコピーしました！"); }
    catch { $("ai-paste-input").value = PASTE_PROMPT_TEMPLATE; $("ai-paste-input").select(); document.execCommand("copy"); toast("コピーしました！"); }
  });

  $("btn-apply-paste").addEventListener("click", () => {
    const log = $("ai-paste-log");
    log.classList.remove("hidden");
    try {
      const parsed = extractJsonObject($("ai-paste-input").value);
      const { analysisNote, ...recipe } = parsed;
      switchEngineMode("anime25d");
      state.engine2d.setRecipe(recipe);
      syncFormFromRecipe(state.engine2d.recipe);
      log.textContent = `✅ 生成完了：「${state.engine2d.recipe.name}」\n${analysisNote || "高精細2.5D代理に反映しました！"}`;
      toast("直貼りコードから代理を生成しました！");
    } catch (err) { log.textContent = `❌ 読み込みエラー: ${err.message}`; }
    setTimeout(() => log.scrollIntoView({ behavior: "smooth", block: "end" }), 60);
  });

  $("btn-clear-paste").addEventListener("click", () => { $("ai-paste-input").value = ""; $("ai-paste-log").classList.add("hidden"); });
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
        const dataUrl = c.toDataURL("image/jpeg", 0.9);
        resolve({ dataUrl, base64: dataUrl.split(",")[1], mime: "image/jpeg" });
      };
      img.onerror = reject; img.src = reader.result;
    };
    reader.onerror = reject; reader.readAsDataURL(file);
  });
}

async function fetchWithTimeout(url, options, timeoutMs = 25000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try { return await fetch(url, { ...options, signal: ctrl.signal }); }
  finally { clearTimeout(timer); }
}

async function generateAvatarWithGemini() {
  const apiKey = (localStorage.getItem(STORAGE_KEY_API) || "").trim();
  const extraPrompt = $("ai-extra-prompt").value.trim();
  if (!state.selectedImageB64 && !extraPrompt) return toast("イラストを選ぶかイメージ指示を入力してください");

  const selectedModel = localStorage.getItem(STORAGE_KEY_MODEL) || "auto";
  const btn = $("btn-ai-generate");
  const log = $("ai-log");
  btn.disabled = true;
  btn.textContent = "✨ 解析中...";
  log.classList.remove("hidden");
  log.textContent = `${apiKey ? "管理者キー" : "共通AI"}（${selectedModel}）で解析中...`;

  try {
    let parsed, usedModel, usageMeta;
    if (apiKey) {
      const queue = selectedModel === "auto" ? ["gemini-2.5-flash-lite", "gemini-2.5-flash", "gemini-3-flash-preview", "gemini-3.1-flash-lite-preview", "gemini-3.5-flash-lite"] : [selectedModel];
      const parts = [{ text: SYSTEM_PROMPT + (extraPrompt ? `\n追加希望: ${extraPrompt}` : "") }];
      if (state.selectedImageB64) parts.push({ inline_data: { mime_type: state.selectedImageMime, data: state.selectedImageB64 } });
      let lastErr = "失敗";
      for (const m of queue) {
        const res = await fetchWithTimeout(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent?key=${encodeURIComponent(apiKey)}`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ contents: [{ parts }], generationConfig: { responseMimeType: "application/json", temperature: 0.45 } })
        }, 25000);
        const json = await res.json().catch(() => ({}));
        if (res.ok) {
          parsed = extractJsonObject(json.candidates?.[0]?.content?.parts?.[0]?.text || "");
          usedModel = m; usageMeta = json.usageMetadata || null;
          recordLocalUsage(m, true, 200, usageMeta);
          break;
        }
        lastErr = json.error?.message || `HTTP ${res.status}`;
        recordLocalUsage(m, false, res.status, null, lastErr);
        if (selectedModel !== "auto") throw new Error(lastErr);
      }
      if (!parsed) throw new Error(lastErr);
    } else {
      const res = await fetchWithTimeout(SHARED_AI_PROXY_URL, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageBase64: state.selectedImageB64 || "", imageMime: state.selectedImageMime || "image/jpeg", extraPrompt, model: selectedModel })
      }, 25000);
      const json = await res.json().catch(() => ({}));
      if (json.stats) state.workerStats = json.stats;
      if (!res.ok) { recordLocalUsage(selectedModel, false, res.status, null, json.error); throw new Error(json.error || `HTTP ${res.status}`); }
      parsed = json.result; usedModel = json.usedModel || selectedModel; usageMeta = json.usage || null;
      recordLocalUsage(usedModel, true, 200, usageMeta);
    }

    const { analysisNote, ...recipe } = parsed;
    switchEngineMode("anime25d");
    state.engine2d.setRecipe(recipe);
    syncFormFromRecipe(state.engine2d.recipe);
    log.textContent = `✅ 生成完了：「${state.engine2d.recipe.name}」（${usedModel}）\n${analysisNote || ""}`;
    toast("代理アバターを生成しました！");
  } catch (err) {
    log.textContent = `❌ エラー: ${err.name === "AbortError" ? "タイムアウト。「📋 コード直貼り生成」をお試しください。" : err.message}`;
  } finally {
    btn.disabled = false;
    btn.textContent = "✨ 搭載Geminiで代理生成";
    setTimeout(() => log.scrollIntoView({ behavior: "smooth", block: "end" }), 80);
  }
}


async function fetchLiveModelList() {
  const out = $("ping-result");
  out.classList.remove("hidden");
  const apiKey = (localStorage.getItem(STORAGE_KEY_API) || "").trim();
  if (!apiKey) {
    out.textContent = "ℹ️ 現在は「共通AI」モードです。\n実際のモデルID一覧を取得するには、管理者ページに自分のAPIキーを入れるか、使用モデルを「gemini-2.5-flash-lite」にしてテストしてください。";
    return;
  }
  out.textContent = "📡 Google APIから実際に使えるモデルID一覧を取得中...";
  try {
    const res = await fetchWithTimeout(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`, {}, 15000);
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error?.message || `HTTP ${res.status}`);
    const ids = (json.models || [])
      .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes("generateContent"))
      .map((m) => String(m.name || "").replace(/^models\//, ""))
      .filter((id) => /gemini|gemma/i.test(id));
    if (ids.length === 0) throw new Error("対応モデルが見つかりませんでした");

    // プルダウンに実IDを動的に追加
    const sel = $("gemini-model");
    let liveGroup = sel.querySelector('optgroup[data-live="1"]');
    if (liveGroup) liveGroup.remove();
    liveGroup = document.createElement("optgroup");
    liveGroup.dataset.live = "1";
    liveGroup.label = "📡 APIから取得した実在モデルID";
    ids.forEach((id) => {
      const opt = document.createElement("option");
      opt.value = id;
      opt.textContent = `${id}（実在確認済）`;
      liveGroup.appendChild(opt);
    });
    sel.insertBefore(liveGroup, sel.firstChild.nextSibling);
    out.textContent = `✅ ${ids.length}件の実在モデルIDを取得し、上のプルダウンに追加しました！\n代表例: ${ids.slice(0, 6).join(", ")}`;
    toast(`${ids.length}件のモデルIDを取得しました！`);
  } catch (err) {
    out.textContent = `❌ 取得失敗: ${err.message}`;
  }
}

async function pingSelectedModel() {
  const model = getSelectedModelId();
  const apiKey = (localStorage.getItem(STORAGE_KEY_API) || "").trim();
  const out = $("ping-result");
  out.classList.remove("hidden");
  out.textContent = `🧪 ${model} をテスト中...`;
  try {
    const t0 = performance.now();
    if (apiKey) {
      const target = model === "auto" ? "gemini-3.5-flash-lite" : model;
      const res = await fetchWithTimeout(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(target)}:generateContent?key=${encodeURIComponent(apiKey)}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contents: [{ parts: [{ text: "OK" }] }], generationConfig: { maxOutputTokens: 8 } })
      }, 15000);
      const json = await res.json().catch(() => ({}));
      const ms = Math.round(performance.now() - t0);
      recordLocalUsage(target, res.ok, res.status, json.usageMetadata, json.error?.message || "");
      out.textContent = res.ok ? `🟢 利用可能！（${target} / ${ms}ms）` : `🔴 利用不可（HTTP ${res.status}）\n${json.error?.message || ""}`;
    } else {
      const res = await fetchWithTimeout(SHARED_AI_PROXY_URL, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "ping", model })
      }, 15000);
      const json = await res.json().catch(() => ({}));
      if (json.stats) state.workerStats = json.stats;
      const target = json.model || model;
      recordLocalUsage(target, res.ok && json.ok, res.status, json.usage, json.error || "");
      out.textContent = (res.ok && json.ok) ? `🟢 利用可能！（${target} / ${json.latencyMs || "-"}ms）` : `🔴 利用不可（HTTP ${res.status}）\n${json.error || ""}`;
    }
  } catch (err) { out.textContent = `❌ ${err.message}`; }
}

// ===== カスタムUI =====
const FIELD_MAP = [
  ["c-name", "name"], ["c-tagline", "tagline"], ["c-skin", "skinColor"],
  ["c-cheek-mark", "cheekMark"], ["c-mouth-style", "mouthStyle"],
  ["c-hair-style", "hairStyle"], ["c-bangs-style", "bangsStyle"],
  ["c-hair-color", "hairColor"], ["c-hair-sub", "hairSubColor"],
  ["c-hair-gloss", "hairGloss"], ["c-ahoge", "ahoge"],
  ["c-outline", "outlineEnabled"], ["c-outline-color", "outlineColor"],
  ["c-eye-shape", "eyeShape"], ["c-eye-size", "eyeSize"],
  ["c-eye-left", "eyeColorLeft"], ["c-eye-right", "eyeColorRight"],
  ["c-eye-highlight", "eyeHighlightStyle"], ["c-eyeliner-color", "eyelinerColor"],
  ["c-outfit-style", "outfitStyle"], ["c-outfit-primary", "outfitPrimaryColor"],
  ["c-outfit-secondary", "outfitSecondaryColor"], ["c-outfit-accent", "outfitAccentColor"],
  ["c-outfit-inner", "outfitInnerColor"],
  ["c-glasses", "glasses"], ["c-glasses-color", "glassesColor"],
  ["c-earring", "earring"], ["c-earring-color", "earringColor"],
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
  if ($("c-eye-size-val")) $("c-eye-size-val").textContent = Number(r.eyeSize || 1.0).toFixed(2);
  document.querySelectorAll(".bg-btn").forEach((b) => b.classList.toggle("active", b.dataset.bg === r.bgTheme));
  document.querySelectorAll(".fx-btn").forEach((b) => b.classList.toggle("active", b.dataset.fx === (r.effect || "none")));
}

function bindCustomControls() {
  for (const [id, key] of FIELD_MAP) {
    const el = $(id);
    if (!el) continue;
    const ev = (el.type === "text" || el.type === "color" || el.type === "range") ? "input" : "change";
    el.addEventListener(ev, () => {
      const val = el.type === "checkbox" ? el.checked : el.type === "range" ? Number(el.value) : el.value;
      state.engine2d.setRecipe({ ...state.engine2d.recipe, [key]: val });
      if (key === "name") $("active-avatar-name").textContent = val || "無名の代理";
      if (key === "eyeSize") $("c-eye-size-val").textContent = Number(val).toFixed(2);
    });
  }

  $("btn-random-avatar").addEventListener("click", () => {
    const pick = (a) => a[Math.floor(Math.random() * a.length)];
    const colors = ["#22c55e", "#38bdf8", "#a855f7", "#f472b6", "#fbbf24", "#ef4444", "#e2e8f0", "#1e293b"];
    const next = {
      ...state.engine2d.recipe,
      name: `代理#${Math.floor(100 + Math.random() * 900)}`,
      hairStyle: pick(["wolf", "short", "bob", "long", "twintail", "ponytail", "spiky"]),
      bangsStyle: pick(["parted", "straight", "side", "asymmetric"]),
      hairColor: pick(["#252b48", "#1e293b", "#4c1d95", "#7c2d12", "#e2e8f0", "#9d174d", "#115e59"]),
      hairSubColor: pick(colors),
      cheekMark: pick(["none", "exclamation4", "lines", "bandaid", "heart", "star"]),
      mouthStyle: pick(["smile", "normal", "cat", "cool"]),
      eyeShape: pick(["sharp", "round", "droopy", "cat"]),
      eyeColorLeft: pick(colors),
      eyeColorRight: pick(colors),
      eyelinerColor: pick(["#1a1626", "#b91c1c", "#7c3aed", "#0284c7"]),
      outfitStyle: pick(["hoodie", "cyber_jacket", "blazer", "sailor", "tshirt"]),
      outfitPrimaryColor: pick(["#93949c", "#1e293b", "#312e81", "#f1f5f9", "#374151"]),
      glasses: pick(["none", "none", "underrim", "round", "cyber_visor"]),
      earring: pick(["none", "hollow_diamond", "diamond_left", "ring", "cross"]),
      headwear: pick(["none", "none", "headphones", "cat_ears", "fox_ears", "halo", "horns"]),
      bgTheme: pick(["lavender_star", "cyber", "pastel", "night", "sunset"]),
      customParts: []
    };
    switchEngineMode("anime25d");
    state.engine2d.setRecipe(next);
    syncFormFromRecipe(next);
  });

  $("btn-export-json").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(state.engine2d.recipe, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${state.engine2d.recipe.name || "dairi"}_recipe.json`;
    a.click();
  });

  $("btn-import-json").addEventListener("click", () => $("import-json-input").click());
  $("import-json-input").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      switchEngineMode("anime25d");
      state.engine2d.setRecipe(parsed);
      syncFormFromRecipe(state.engine2d.recipe);
      toast("レシピを読み込みました");
    } catch { toast("JSON形式が正しくありません"); }
  });
}

// ===== 複数スロット保存 =====
function bindSlotControls() {
  $("btn-save-new").addEventListener("click", () => saveSlot(true));
  $("btn-save-overwrite").addEventListener("click", () => saveSlot(false));
}

function loadLocalSlots() {
  try { state.slots = JSON.parse(localStorage.getItem(STORAGE_KEY_LOCAL_SLOTS) || "[]"); }
  catch { state.slots = []; }
  renderSlots();
}

async function loadCloudSlots() {
  if (!state.db || !state.user) return;
  try {
    const q = query(collection(state.db, "users", state.user.uid, "avatars"), orderBy("updatedAt", "desc"));
    const snap = await getDocs(q);
    state.slots = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderSlots();
  } catch { toast("クラウド一覧の取得に失敗しました"); }
}

async function saveSlot(asNew) {
  const id = (asNew || !state.activeSlotId) ? `av_${Date.now()}` : state.activeSlotId;
  const thumb = state.engine2d.captureThumbnail(192);
  const payload = {
    name: state.engine2d.recipe.name || "無名の代理",
    tagline: state.engine2d.recipe.tagline || "",
    recipe: { ...state.engine2d.recipe },
    thumbnail: thumb,
    updatedAt: Date.now()
  };
  if (state.user && state.db) {
    try {
      await setDoc(doc(state.db, "users", state.user.uid, "avatars", id), { ...payload, updatedAt: serverTimestamp() });
      state.activeSlotId = id;
      await loadCloudSlots();
      toast(asNew ? "クラウドに保存しました！" : "クラウドを上書き保存しました！");
    } catch (err) { toast(`保存エラー: ${err.message}`); }
  } else {
    const idx = state.slots.findIndex((s) => s.id === id);
    const entry = { id, ...payload };
    if (idx >= 0) state.slots[idx] = entry; else state.slots.unshift(entry);
    state.activeSlotId = id;
    localStorage.setItem(STORAGE_KEY_LOCAL_SLOTS, JSON.stringify(state.slots));
    renderSlots();
    toast(asNew ? "端末に保存しました" : "端末を上書き保存しました");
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
    grid.innerHTML = `<div class="hint" style="grid-column:1/-1; text-align:center; padding:24px 0;">まだ保存された代理がありません。</div>`;
    return;
  }
  state.slots.forEach((slot) => {
    const card = document.createElement("div");
    card.className = `slot-card ${slot.id === state.activeSlotId ? "active" : ""}`;
    card.innerHTML = `<img class="slot-thumb" src="${slot.thumbnail || ""}" alt="" /><div class="slot-body"><div class="slot-name"></div><div class="slot-tag"></div><div class="slot-actions"><button class="load">切替</button><button class="del">削除</button></div></div>`;
    card.querySelector(".slot-name").textContent = slot.name || "無名の代理";
    card.querySelector(".slot-tag").textContent = slot.tagline || " ";
    card.querySelector(".load").addEventListener("click", (e) => {
      e.stopPropagation();
      state.activeSlotId = slot.id;
      switchEngineMode("anime25d");
      state.engine2d.setRecipe(slot.recipe || DEFAULT_RECIPE);
      syncFormFromRecipe(state.engine2d.recipe);
      renderSlots();
      toast(`「${slot.name}」に切り替えました`);
    });
    card.querySelector(".del").addEventListener("click", (e) => { e.stopPropagation(); deleteSlot(slot.id); });
    grid.appendChild(card);
  });
}

// ===== 設定 =====
function bindSettingsControls() {
  $("btn-login-google").addEventListener("click", () => loginWithProvider(new GoogleAuthProvider()));
  $("btn-login-apple").addEventListener("click", () => {
    const apple = new OAuthProvider("apple.com"); apple.addScope("email"); apple.addScope("name");
    loginWithProvider(apple);
  });
  $("btn-login-email").addEventListener("click", async () => {
    if (!state.firebaseReady) return toast("Firebase未設定です");
    try { await signInWithEmailAndPassword(state.auth, $("auth-email").value.trim(), $("auth-password").value); toast("ログインしました！"); }
    catch (e) { toast(`失敗: ${e.code}`); }
  });
  $("btn-signup-email").addEventListener("click", async () => {
    if (!state.firebaseReady) return toast("Firebase未設定です");
    try { await createUserWithEmailAndPassword(state.auth, $("auth-email").value.trim(), $("auth-password").value); toast("登録しました！"); }
    catch (e) { toast(`失敗: ${e.code}`); }
  });
  $("btn-reset-pw").addEventListener("click", async () => {
    if (!state.firebaseReady) return toast("Firebase未設定です");
    try { await sendPasswordResetEmail(state.auth, $("auth-email").value.trim()); toast("再設定メールを送信しました"); }
    catch (e) { toast(`失敗: ${e.code}`); }
  });
  $("btn-logout").addEventListener("click", async () => { if (state.auth) await signOut(state.auth); state.activeSlotId = null; toast("ログアウトしました"); });

  const savedModel = localStorage.getItem(STORAGE_KEY_MODEL) || "auto";
  if (MODEL_CATALOG.some((m) => m.id === savedModel)) $("gemini-model").value = savedModel;
  else { $("gemini-model").value = "custom"; $("gemini-model-custom").value = savedModel; $("gemini-model-custom").classList.remove("hidden"); }

  $("gemini-model").addEventListener("change", (e) => $("gemini-model-custom").classList.toggle("hidden", e.target.value !== "custom"));
  $("btn-save-model").addEventListener("click", () => {
    const model = getSelectedModelId();
    localStorage.setItem(STORAGE_KEY_MODEL, model);
    renderUsageMonitor();
    toast(`使用モデルを ${model} に保存しました`);
  });
  $("btn-ping-model").addEventListener("click", pingSelectedModel);
  if ($("btn-list-models")) $("btn-list-models").addEventListener("click", fetchLiveModelList);
  $("btn-refresh-usage").addEventListener("click", () => { fetchWorkerStatus(); toast("使用量を更新しました"); });
  $("btn-reset-local-usage").addEventListener("click", () => { localStorage.removeItem(STORAGE_KEY_USAGE); renderUsageMonitor(); toast("履歴をリセットしました"); });
}


// ===== v2.2.0 MCメーカー風 AIモデル選択 & モニター =====
const STORAGE_KEY_CUSTOM_MODELS = "dairi_custom_models_v1";

function getAllModelIds() {
  const custom = (() => {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY_CUSTOM_MODELS) || "[]"); }
    catch { return []; }
  })();
  const base = MODEL_CATALOG.map((m) => m.id);
  return [...new Set([...base, ...custom])];
}

function addCustomModelId(id) {
  const clean = String(id || "").trim();
  if (!clean) return;
  const custom = (() => {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY_CUSTOM_MODELS) || "[]"); }
    catch { return []; }
  })();
  if (!custom.includes(clean)) {
    custom.unshift(clean);
    localStorage.setItem(STORAGE_KEY_CUSTOM_MODELS, JSON.stringify(custom));
  }
}

function getModelStatInfo(modelId) {
  const store = loadUsageStore();
  const lm = store.models[modelId] || {};
  const wm = state.workerStats[modelId] || {};
  const lastOk = lm.lastOk !== undefined && lm.lastOk !== null ? lm.lastOk : wm.lastOk;
  const status = lm.lastStatus || wm.lastStatus;
  const used = Math.max(lm.todayCount || 0, wm.total || 0);
  const okCount = lm.okCount || (lastOk === true ? 1 : 0);
  const ms = lm.latencyMs ? `${lm.latencyMs}ms` : "";

  let dot = "idle";
  let text = "未テスト";
  if (lastOk === true) { dot = "ok"; text = "利用可能"; }
  else if (lastOk === false) {
    if (status === 429) { dot = "warn"; text = "混雑/制限(429)"; }
    else if (status === 404) { dot = "ng"; text = "未対応(404)"; }
    else { dot = "ng"; text = `エラー(${status || "ERR"})`; }
  }
  const meta = `${text}・使用${used}回(成功${okCount})${ms ? "・" + ms : ""}`;
  return { dot, text, meta };
}

function syncModelTriggerBar() {
  const curr = localStorage.getItem(STORAGE_KEY_MODEL) || "auto";
  const info = getModelStatInfo(curr);
  if ($("mtb-name")) $("mtb-name").textContent = curr;
  if ($("mtb-meta")) $("mtb-meta").textContent = info.meta;
  if ($("mtb-dot")) $("mtb-dot").className = `status-dot ${info.dot}`;
}

function renderMcModelList() {
  const list = $("mc-model-list");
  if (!list) return;
  const ids = getAllModelIds();
  const curr = localStorage.getItem(STORAGE_KEY_MODEL) || "auto";
  if ($("mc-list-label")) $("mc-list-label").textContent = `モデル一覧 (${ids.length}件)`;
  list.innerHTML = "";
  ids.forEach((id) => {
    const info = getModelStatInfo(id);
    const row = document.createElement("div");
    row.className = `mc-item ${curr === id ? "selected" : ""}`;
    row.innerHTML = `
      <div class="mc-item-left">
        <span class="status-dot ${info.dot}" style="margin-top:4px;"></span>
        <div>
          <div class="mc-item-name"></div>
          <div class="mc-item-meta"></div>
        </div>
      </div>
      <button type="button" class="mc-ping-btn" title="このモデルを疎通テスト">⚡</button>
    `;
    row.querySelector(".mc-item-name").textContent = id;
    row.querySelector(".mc-item-meta").textContent = info.meta;
    row.addEventListener("click", (e) => {
      if (e.target.closest(".mc-ping-btn")) return;
      localStorage.setItem(STORAGE_KEY_MODEL, id);
      if ($("gemini-model")) {
        if ([...$("gemini-model").options].some((o) => o.value === id)) $("gemini-model").value = id;
      }
      renderMcModelList();
      syncModelTriggerBar();
      renderUsageMonitor();
    });
    row.querySelector(".mc-ping-btn").addEventListener("click", async (e) => {
      e.stopPropagation();
      await pingSpecificModelInModal(id);
    });
    list.appendChild(row);
  });
}

async function pingSpecificModelInModal(modelId) {
  const msg = $("mc-status-msg");
  if (msg) { msg.classList.remove("hidden"); msg.textContent = `${modelId} の疎通テスト中...`; }
  const apiKey = (localStorage.getItem(STORAGE_KEY_API) || "").trim();
  const t0 = performance.now();
  try {
    let ok = false, status = 0, usage = null, errText = "";
    if (apiKey) {
      const target = modelId === "auto" ? "gemini-3.5-flash-lite" : modelId;
      const res = await fetchWithTimeout(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(target)}:generateContent?key=${encodeURIComponent(apiKey)}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contents: [{ parts: [{ text: "OK" }] }], generationConfig: { maxOutputTokens: 8 } })
      }, 15000);
      const json = await res.json().catch(() => ({}));
      ok = res.ok; status = res.status; usage = json.usageMetadata || null; errText = json.error?.message || "";
    } else {
      const res = await fetchWithTimeout(SHARED_AI_PROXY_URL, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "ping", model: modelId })
      }, 15000);
      const json = await res.json().catch(() => ({}));
      if (json.stats) state.workerStats = json.stats;
      ok = res.ok && json.ok; status = res.status; usage = json.usage || null; errText = json.error || "";
    }
    const ms = Math.round(performance.now() - t0);
    // latencyMs & okCount も記録
    const store = loadUsageStore();
    if (!store.models[modelId]) store.models[modelId] = { hits: [], todayCount: 0, okCount: 0, tokens: 0 };
    const m = store.models[modelId];
    m.todayCount = (m.todayCount || 0) + 1;
    if (ok) m.okCount = (m.okCount || 0) + 1;
    m.lastOk = ok; m.lastStatus = status; m.latencyMs = ms; m.lastError = String(errText).slice(0, 100);
    localStorage.setItem(STORAGE_KEY_USAGE, JSON.stringify(store));
    if (msg) msg.textContent = ok ? `🟢 ${modelId} 利用可能（${ms}ms）` : `🔴 ${modelId} 不可 (${status})`;
  } catch (err) {
    if (msg) msg.textContent = `❌ ${modelId} 通信エラー`;
  }
  renderMcModelList();
  syncModelTriggerBar();
  renderUsageMonitor();
}

function bindMcModelModal() {
  const openBtn = $("btn-open-model-modal");
  if (openBtn) {
    openBtn.addEventListener("click", () => {
      renderMcModelList();
      $("model-modal").classList.remove("hidden");
    });
  }
  if ($("btn-mc-done")) $("btn-mc-done").addEventListener("click", () => $("model-modal").classList.add("hidden"));
  if ($("model-modal")) $("model-modal").addEventListener("click", (e) => { if (e.target === $("model-modal")) $("model-modal").classList.add("hidden"); });

  if ($("btn-mc-add")) {
    $("btn-mc-add").addEventListener("click", () => {
      const val = ($("mc-custom-input").value || "").trim();
      if (!val) return;
      addCustomModelId(val);
      localStorage.setItem(STORAGE_KEY_MODEL, val);
      $("mc-custom-input").value = "";
      renderMcModelList();
      syncModelTriggerBar();
      toast(`モデル ${val} を追加して選択しました`);
    });
  }

  if ($("btn-mc-test-curr")) {
    $("btn-mc-test-curr").addEventListener("click", () => {
      pingSpecificModelInModal(localStorage.getItem(STORAGE_KEY_MODEL) || "auto");
    });
  }

  if ($("btn-mc-fetch")) {
    $("btn-mc-fetch").addEventListener("click", async () => {
      const msg = $("mc-status-msg");
      const apiKey = (localStorage.getItem(STORAGE_KEY_API) || "").trim();
      if (!apiKey) {
        if (msg) { msg.classList.remove("hidden"); msg.textContent = "ℹ️ 管理者ページに自分のAPIキーを入れると実在全件を取得できます"; }
        return;
      }
      if (msg) { msg.classList.remove("hidden"); msg.textContent = "📡 モデル一覧を取得中..."; }
      try {
        const res = await fetchWithTimeout(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`, {}, 15000);
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error?.message || `HTTP ${res.status}`);
        const ids = (json.models || [])
          .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes("generateContent"))
          .map((m) => String(m.name || "").replace(/^models\//, ""))
          .filter((id) => /gemini|gemma/i.test(id));
        ids.forEach((id) => addCustomModelId(id));
        renderMcModelList();
        if (msg) msg.textContent = `✅ ${ids.length}件の実在モデルを取得しました！`;
      } catch (err) {
        if (msg) msg.textContent = `❌ 取得失敗: ${err.message}`;
      }
    });
  }
  syncModelTriggerBar();
}
