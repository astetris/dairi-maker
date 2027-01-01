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
const SHARED_AI_PROXY_URL = "https://dairi-maker-ai.asterism1246.workers.dev";
const ADMIN_PASSCODE = "dairi-admin";
const STORAGE_KEY_API = "dairi_gemini_api_key";
const STORAGE_KEY_MODEL = "dairi_gemini_model";
const STORAGE_KEY_AI_MODE = "dairi_ai_gen_mode";
const STORAGE_KEY_LOCAL_SLOTS = "dairi_local_slots_v1";
const STORAGE_KEY_USAGE = "dairi_model_usage_v1";
const STORAGE_KEY_MIGRATED_103 = "dairi_migrated_v103";

const MODEL_CATALOG = [
  { id: "auto", label: "⚡ 自動リレー（無料枠モデルを自動選択・推奨）", group: "auto", rpmLimit: 55, freeAvailable: true },
  { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash（高精度 / 5 RPM）", group: "free", rpmLimit: 5, freeAvailable: true },
  { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash Lite（広枠 / 15 RPM）", group: "free", rpmLimit: 15, freeAvailable: true },
  { id: "gemini-3.6-flash", label: "Gemini 3.6 Flash（5 RPM）", group: "free", rpmLimit: 5, freeAvailable: true },
  { id: "gemini-3.1-flash-lite", label: "Gemini 3.1 Flash Lite（広枠 / 15 RPM）", group: "free", rpmLimit: 15, freeAvailable: true },
  { id: "gemini-3-flash", label: "Gemini 3 Flash（5 RPM）", group: "free", rpmLimit: 5, freeAvailable: true },
  { id: "gemini-helium", label: "Gemini Helium（最新 / 5 RPM）", group: "free", rpmLimit: 5, freeAvailable: true },
  { id: "gemini-4-hydrogen", label: "Gemini 4 Hydrogen（5 RPM）", group: "free", rpmLimit: 5, freeAvailable: true },
  { id: "gemini-2.5-flash-lite", label: "Gemini 2.5 Flash Lite（10 RPM）", group: "free", rpmLimit: 10, freeAvailable: true },
  { id: "gemma-4-31b-it", label: "Gemma 4 31B（30 RPM / 実験枠）", group: "free", rpmLimit: 30, freeAvailable: true },
  { id: "gemma-4-26b-a4b-it", label: "Gemma 4 26B（30 RPM / 実験枠）", group: "free", rpmLimit: 30, freeAvailable: true },
  { id: "gemini-4-carbon", label: "Gemini 4 Carbon（無料枠 0 / 有料向け）", group: "paid", rpmLimit: 0, freeAvailable: false },
  { id: "gemini-4-neon", label: "Gemini 4 Neon（無料枠 0 / 有料向け）", group: "paid", rpmLimit: 0, freeAvailable: false },
  { id: "gemini-4-argon", label: "Gemini 4 Argon（無料枠 0 / 有料向け）", group: "paid", rpmLimit: 0, freeAvailable: false },
  { id: "gemini-3.1-pro", label: "Gemini 3.1 Pro（無料枠 0 / 有料向け）", group: "paid", rpmLimit: 0, freeAvailable: false },
  { id: "gemini-2.0-flash", label: "Gemini 2 Flash（無料枠 0 / 終了枠）", group: "paid", rpmLimit: 0, freeAvailable: false },
  { id: "gemini-2.0-flash-lite", label: "Gemini 2 Flash Lite（無料枠 0 / 終了枠）", group: "paid", rpmLimit: 0, freeAvailable: false },
  { id: "gemini-omni-1.2-flash", label: "Gemini Omni 1.2 Flash（無料枠 0）", group: "paid", rpmLimit: 0, freeAvailable: false },
  { id: "deep-research-pro-preview", label: "Deep Research Pro Preview（無料枠 0）", group: "paid", rpmLimit: 0, freeAvailable: false }
];

const SYSTEM_PROMPT = `あなたは2Dキャラクターイラストや説明文から「代理メーカー v1.2」用の高精細3D VTuberアバター設計JSONを作る専門家です。
以下のJSON形式のみを厳密に出力してください（余分な解説文は不要）。
{
  "name": "日本語のキャラ名(15文字以内)",
  "tagline": "雰囲気を表す短いフレーズ(25文字以内)",
  "analysisNote": "イラストから読み取った特徴のコメント(80文字以内)",
  "skinColor": "#HEX",
  "blushColor": "#HEX",
  "cheekMark": "none | lines | bandaid | heart | star",
  "mouthStyle": "normal | smile | cat | cool",
  "hairStyle": "short | wolf | bob | long | twintail | ponytail | spiky",
  "bangsStyle": "parted | straight | side | asymmetric",
  "hairColor": "#HEX",
  "hairSubColor": "#HEX",
  "hairGloss": true,
  "ahoge": true,
  "outlineEnabled": true,
  "outlineColor": "#HEX",
  "eyeShape": "round | sharp | droopy | cat",
  "eyeSize": 1.0,
  "eyeColorLeft": "#HEX",
  "eyeColorRight": "#HEX",
  "eyeHighlightStyle": "circle | star | cyber | heart",
  "outfitStyle": "cyber_jacket | hoodie | blazer | sailor | tshirt",
  "outfitPrimaryColor": "#HEX",
  "outfitSecondaryColor": "#HEX",
  "outfitAccentColor": "#HEX",
  "glasses": "none | underrim | round | square | cyber_visor",
  "glassesColor": "#HEX",
  "earring": "none | diamond_left | diamond | ring | cross",
  "earringColor": "#HEX",
  "headwear": "none | headphones | cat_ears | fox_ears | halo | horns | ribbon",
  "headwearColor": "#HEX",
  "neckwear": "none | choker | scarf | tie",
  "effect": "none | sparkle | sweat | anger | heart | cyber_hud",
  "bgTheme": "cyber | studio | pastel | night | sunset",
  "auraColor": "#HEX",
  "customParts": []
}`;

const PASTE_PROMPT_TEMPLATE = `添付したキャラクターイラスト（または以下のイメージ）を「代理メーカー v1.2」の高精細アニメ調3DアバターにするためのJSONコードを作ってください。
以下のJSONスキーマで、コードブロック（json）だけを出力してください。

【高クオリティ再現のコツ】
・髪色(hairColor)と毛先/インナー(hairSubColor)は少し明度差をつけると立体感が増します。
・特徴的な小物（髪ピン・帽子・星飾り・浮遊クリスタル・肩パーツ・バッジなど）は customParts に最大24個まで自由に追加してください。
  customParts各要素: {"attach":"head または torso","shape":"sphere|box|cone|cylinder|capsule|torus|ring|diamond","color":"#HEX","pos":[x,y,z],"scale":[x,y,z],"rot":[rx,ry,rz],"emissive":false,"sway":false,"spin":0}
  座標目安: head中心は [0, 0.36, 0]（頭頂y=0.82, 顔前面z=0.42, 耳x=±0.40）、torso中心は [0, 0.55, 0]（胸前z=0.25, 肩x=±0.35,y=0.78）。

{
  "name": "キャラ名(15文字以内)",
  "tagline": "短い説明(25文字以内)",
  "analysisNote": "再現ポイント(80文字以内)",
  "skinColor": "#HEX",
  "blushColor": "#HEX",
  "cheekMark": "none | lines | bandaid | heart | star",
  "mouthStyle": "normal | smile | cat | cool",
  "hairStyle": "short | wolf | bob | long | twintail | ponytail | spiky",
  "bangsStyle": "parted | straight | side | asymmetric",
  "hairColor": "#HEX",
  "hairSubColor": "#HEX",
  "hairGloss": true,
  "ahoge": true,
  "outlineEnabled": true,
  "outlineColor": "#1b1d30",
  "eyeShape": "round | sharp | droopy | cat",
  "eyeSize": 1.0,
  "eyeColorLeft": "#HEX",
  "eyeColorRight": "#HEX",
  "eyeHighlightStyle": "circle | star | cyber | heart",
  "outfitStyle": "cyber_jacket | hoodie | blazer | sailor | tshirt",
  "outfitPrimaryColor": "#HEX",
  "outfitSecondaryColor": "#HEX",
  "outfitAccentColor": "#HEX",
  "glasses": "none | underrim | round | square | cyber_visor",
  "glassesColor": "#HEX",
  "earring": "none | diamond_left | diamond | ring | cross",
  "earringColor": "#HEX",
  "headwear": "none | headphones | cat_ears | fox_ears | halo | horns | ribbon",
  "headwearColor": "#HEX",
  "neckwear": "none | choker | scarf | tie",
  "effect": "none | sparkle | sweat | anger | heart | cyber_hud",
  "bgTheme": "cyber | studio | pastel | night | sunset",
  "auraColor": "#HEX",
  "customParts": []
}`;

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
  } catch (e) {
    console.warn("Worker status取得スキップ:", e);
  }
  renderUsageMonitor();
}

function getSelectedModelId() {
  const sel = $("gemini-model").value;
  if (sel === "custom") return ($("gemini-model-custom").value || "").trim() || "gemini-3.8-flash";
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
    if (lastOk === true) {
      badgeClass = "ok";
      badgeText = "🟢 利用確認済";
    } else if (lastOk === false) {
      if (lastStatus === 429) {
        badgeClass = item.freeAvailable ? "warn" : "ng";
        badgeText = item.freeAvailable ? "🟡 上限(429)" : "🔴 枠0(429)";
      } else {
        badgeClass = "ng";
        badgeText = `🔴 不可(${lastStatus || "ERR"})`;
      }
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
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }

  if (!localStorage.getItem(STORAGE_KEY_MIGRATED_103)) {
    const oldM = localStorage.getItem(STORAGE_KEY_MODEL);
    if (!oldM || oldM === "gemini-4-carbon" || oldM === "gemini-4-argon") {
      localStorage.setItem(STORAGE_KEY_MODEL, "auto");
    }
    localStorage.setItem(STORAGE_KEY_MIGRATED_103, "1");
  }

  state.engine = new DairiAvatarEngine($("viewport-canvas"));
  populateModelSelect();
  bindTabs();
  bindStudioControls();
  bindCustomControls();
  bindAIControls();
  bindSlotControls();
  bindSettingsControls();
  bindAdminControls();
  syncFormFromRecipe(state.engine.recipe);
  initFirebase();
  fetchWorkerStatus();
});

function populateModelSelect() {
  const sel = $("gemini-model");
  sel.innerHTML = "";
  const gAuto = document.createElement("optgroup");
  gAuto.label = "⚡ おすすめ（自動フォールバック）";
  const gFree = document.createElement("optgroup");
  gFree.label = "🟢 無料枠あり（画像・テキスト解析）";
  const gPaid = document.createElement("optgroup");
  gPaid.label = "🔴 無料枠 0（有料キー向け・テスト用）";

  MODEL_CATALOG.forEach((m) => {
    const opt = document.createElement("option");
    opt.value = m.id;
    opt.textContent = m.label;
    if (m.group === "auto") gAuto.appendChild(opt);
    else if (m.group === "free") gFree.appendChild(opt);
    else gPaid.appendChild(opt);
  });

  const optCustom = document.createElement("option");
  optCustom.value = "custom";
  optCustom.textContent = "✏️ カスタムモデル名を自由入力...";

  sel.appendChild(gAuto);
  sel.appendChild(gFree);
  sel.appendChild(gPaid);
  sel.appendChild(optCustom);
}

// ===== 隠し管理者ページ =====
function bindAdminControls() {
  $("brand-trigger").addEventListener("click", () => {
    state.brandTapCount += 1;
    clearTimeout(state.brandTapTimer);
    state.brandTapTimer = setTimeout(() => { state.brandTapCount = 0; }, 1600);
    if (state.brandTapCount >= 5) {
      state.brandTapCount = 0;
      openAdminModal();
    }
  });

  $("btn-admin-close").addEventListener("click", () => $("admin-modal").classList.add("hidden"));
  $("admin-modal").addEventListener("click", (e) => {
    if (e.target === $("admin-modal")) $("admin-modal").classList.add("hidden");
  });

  $("btn-admin-unlock").addEventListener("click", () => {
    if ($("admin-pass-input").value.trim() === ADMIN_PASSCODE) {
      state.adminUnlocked = true;
      $("admin-pass-input").value = "";
      renderAdminView();
      toast("管理者ページのロックを解除しました");
    } else {
      toast("パスコードが違います");
    }
  });

  $("btn-admin-lock").addEventListener("click", () => {
    state.adminUnlocked = false;
    renderAdminView();
    toast("管理者ページをロックしました");
  });

  $("btn-save-api").addEventListener("click", () => {
    const key = $("gemini-api-key").value.trim();
    if (key) {
      localStorage.setItem(STORAGE_KEY_API, key);
      toast("管理者用の個人APIキーを保存しました");
    } else {
      localStorage.removeItem(STORAGE_KEY_API);
      toast("共通AIモードに切り替えました");
    }
    renderUsageMonitor();
  });

  $("btn-clear-api").addEventListener("click", () => {
    localStorage.removeItem(STORAGE_KEY_API);
    $("gemini-api-key").value = "";
    renderUsageMonitor();
    toast("APIキーを削除し、共通AIモードに戻しました");
  });

  $("btn-admin-check-worker").addEventListener("click", async () => {
    const log = $("admin-debug-log");
    log.classList.remove("hidden");
    log.textContent = "Workerの状態を確認中...";
    try {
      const t0 = performance.now();
      const res = await fetch(`${SHARED_AI_PROXY_URL}/status`);
      const ms = Math.round(performance.now() - t0);
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        state.workerStats = json.stats || {};
        renderUsageMonitor();
        log.textContent = `🟢 Worker接続OK（${ms}ms）\nURL: ${SHARED_AI_PROXY_URL}\nシークレットキー設定: ${json.hasKey ? "あり ✅" : "未設定 ❌"}\nリレー対象: ${(json.fallbackModels || []).length}モデル`;
      } else {
        log.textContent = `🔴 Worker応答エラー (HTTP ${res.status})\n${JSON.stringify(json)}`;
      }
    } catch (err) {
      log.textContent = `❌ 通信失敗: ${err.message}`;
    }
  });

  $("btn-admin-clear-cache").addEventListener("click", async () => {
    try {
      if ("caches" in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      if ("serviceWorker" in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
      toast("キャッシュを削除しました。再読み込みします...");
      setTimeout(() => location.reload(), 800);
    } catch {
      toast("キャッシュ削除に失敗しました");
    }
  });
}

function openAdminModal() {
  $("gemini-api-key").value = localStorage.getItem(STORAGE_KEY_API) || "";
  renderAdminView();
  $("admin-modal").classList.remove("hidden");
}

function renderAdminView() {
  $("admin-lock-view").classList.toggle("hidden", state.adminUnlocked);
  $("admin-main-view").classList.toggle("hidden", !state.adminUnlocked);
  updateModeBadge();
}

// ===== Firebase 初期化 =====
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
  $("btn-account").addEventListener("click", () => {
    document.querySelector('.tab-btn[data-tab="settings"]').click();
  });
  const dockBtn = $("btn-toggle-dock");
  if (dockBtn) {
    dockBtn.addEventListener("click", () => {
      const expanded = $("app").classList.toggle("dock-expanded");
      dockBtn.textContent = expanded ? "▼ 3D表示を広く戻す" : "▲ パネルを広くする";
      setTimeout(() => state.engine && state.engine.resize(), 60);
    });
  }
}

// ===== スタジオ =====
function bindStudioControls() {
  document.querySelectorAll(".expr-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".expr-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.engine.setExpression(btn.dataset.expr);
    });
  });

  document.querySelectorAll(".fx-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".fx-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.engine.setEffect(btn.dataset.fx);
    });
  });

  document.querySelectorAll(".cam-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".cam-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.engine.setCameraPreset(btn.dataset.cam);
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
  if (state.camActive) { stopCamera(); return; }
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
      if (!state.micActive) update.mouth = Math.min(1, (bs.jawOpen || 0) * 1.45);
      state.engine.setTracking(update);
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

// ===== AI 3D化（搭載AI / コード直貼り 切替） =====
function setAiGenMode(mode) {
  state.aiGenMode = mode === "paste" ? "paste" : "api";
  localStorage.setItem(STORAGE_KEY_AI_MODE, state.aiGenMode);
  document.querySelectorAll(".ai-mode-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.aiMode === state.aiGenMode);
  });
  $("ai-view-api").classList.toggle("hidden", state.aiGenMode !== "api");
  $("ai-view-paste").classList.toggle("hidden", state.aiGenMode !== "paste");
  updateModeBadge();
}

function extractJsonObject(raw) {
  const text = String(raw || "").trim();
  if (!text) throw new Error("コードが空です");
  const fenceMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : text;
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(candidate.slice(start, end + 1));
    }
    throw new Error("JSON形式のデータが見つかりませんでした。Geminiが出力した { ... } を貼り付けてください。");
  }
}

function bindAIControls() {
  const savedMode = localStorage.getItem(STORAGE_KEY_AI_MODE) || "api";
  setAiGenMode(savedMode);

  document.querySelectorAll(".ai-mode-btn").forEach((btn) => {
    btn.addEventListener("click", () => setAiGenMode(btn.dataset.aiMode));
  });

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

  $("btn-copy-prompt").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(PASTE_PROMPT_TEMPLATE);
      toast("v1.2プロンプトをコピーしました！Geminiにイラストと一緒に送ってね");
    } catch {
      $("ai-paste-input").value = PASTE_PROMPT_TEMPLATE;
      $("ai-paste-input").select();
      document.execCommand("copy");
      toast("v1.2プロンプトをコピーしました！");
    }
  });

  $("btn-apply-paste").addEventListener("click", () => {
    const raw = $("ai-paste-input").value;
    const log = $("ai-paste-log");
    log.classList.remove("hidden");
    try {
      const parsed = extractJsonObject(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("アバターのJSONオブジェクトではありません");
      }
      const { analysisNote, ...recipe } = parsed;
      state.engine.setRecipe(recipe);
      syncFormFromRecipe(state.engine.recipe);
      const customCount = Array.isArray(state.engine.recipe.customParts) ? state.engine.recipe.customParts.length : 0;
      log.textContent = `✅ 直貼りコードから3D生成しました！「${state.engine.recipe.name}」${customCount ? `（カスタム3Dパーツ: ${customCount}個）` : ""}\n${analysisNote || "「マイ代理」タブから保存できます。"}`;
      toast("直貼りコードから3Dアバターを生成しました！");
    } catch (err) {
      log.textContent = `❌ 読み込みエラー: ${err.message}`;
      toast("コードの形式を確認してください");
    }
    setTimeout(() => log.scrollIntoView({ behavior: "smooth", block: "end" }), 60);
  });

  $("btn-clear-paste").addEventListener("click", () => {
    $("ai-paste-input").value = "";
    $("ai-paste-log").classList.add("hidden");
  });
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

async function fetchWithTimeout(url, options, timeoutMs = 25000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function generateAvatarWithGemini() {
  const apiKey = (localStorage.getItem(STORAGE_KEY_API) || "").trim();
  const extraPrompt = $("ai-extra-prompt").value.trim();
  if (!state.selectedImageB64 && !extraPrompt) {
    return toast("2Dイラストを選ぶか、イメージ指示を入力してください");
  }

  const selectedModel = localStorage.getItem(STORAGE_KEY_MODEL) || "auto";
  const usePersonalKey = Boolean(apiKey);
  const btn = $("btn-ai-generate");
  const log = $("ai-log");
  btn.disabled = true;
  btn.textContent = "✨ Geminiがイラストを解析中...";
  log.classList.remove("hidden");
  log.textContent = `${usePersonalKey ? "管理者APIキー" : "共通AIサーバー"}（${selectedModel}）で解析中...`;
  log.scrollIntoView({ behavior: "smooth", block: "end" });

  try {
    let parsed, usedModel, usageMeta;

    if (usePersonalKey) {
      const queue = selectedModel === "auto"
        ? ["gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-3.1-flash-lite", "gemini-3.6-flash", "gemini-2.5-flash-lite"]
        : [selectedModel];
      const parts = [{ text: SYSTEM_PROMPT + (extraPrompt ? `\n追加のユーザー希望: ${extraPrompt}` : "") }];
      if (state.selectedImageB64) {
        parts.push({ inline_data: { mime_type: state.selectedImageMime, data: state.selectedImageB64 } });
      }
      let lastErr = "生成失敗";
      for (const m of queue) {
        log.textContent = `管理者APIキー（${m}）で解析中...`;
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const res = await fetchWithTimeout(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts }],
            generationConfig: { responseMimeType: "application/json", temperature: 0.45 }
          })
        }, 25000);
        const json = await res.json().catch(() => ({}));
        if (res.ok) {
          const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text || "";
          parsed = extractJsonObject(rawText);
          usedModel = m;
          usageMeta = json.usageMetadata || null;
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
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageBase64: state.selectedImageB64 || "",
          imageMime: state.selectedImageMime || "image/jpeg",
          extraPrompt,
          model: selectedModel
        })
      }, 25000);
      const json = await res.json().catch(() => ({}));
      if (json.stats) state.workerStats = json.stats;
      if (!res.ok) {
        recordLocalUsage(selectedModel, false, res.status, null, json.error || `HTTP ${res.status}`);
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      parsed = json.result;
      usedModel = json.usedModel || selectedModel;
      usageMeta = json.usage || null;
      recordLocalUsage(usedModel, true, 200, usageMeta);
    }

    const { analysisNote, ...recipe } = parsed;
    state.engine.setRecipe(recipe);
    syncFormFromRecipe(state.engine.recipe);
    const tokInfo = usageMeta?.totalTokenCount ? ` / ${usageMeta.totalTokenCount} tok` : "";
    log.textContent = `✅ 3Dに反映しました！「${state.engine.recipe.name}」（使用: ${usedModel}${tokInfo}）\n${analysisNote || ""}`;
    toast("Geminiで3Dアバターを生成しました！");
  } catch (err) {
    console.error(err);
    const msg = err.name === "AbortError" ? "タイムアウト（応答なし）。モデルを変えるか「📋 コード直貼り生成」を使ってください。" : err.message;
    log.textContent = `❌ エラー: ${msg}`;
    toast("AI生成に失敗しました");
  } finally {
    btn.disabled = false;
    btn.textContent = "✨ 搭載Geminiで3Dアバターを生成";
    setTimeout(() => log.scrollIntoView({ behavior: "smooth", block: "end" }), 80);
  }
}

async function pingSelectedModel() {
  const model = getSelectedModelId();
  const apiKey = (localStorage.getItem(STORAGE_KEY_API) || "").trim();
  const out = $("ping-result");
  const btn = $("btn-ping-model");
  btn.disabled = true;
  out.classList.remove("hidden");
  out.textContent = `🧪 ${model} の疎通を確認中...`;

  try {
    const t0 = performance.now();
    if (apiKey) {
      const target = model === "auto" ? "gemini-3.5-flash-lite" : model;
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(target)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const res = await fetchWithTimeout(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contents: [{ parts: [{ text: "OK" }] }], generationConfig: { maxOutputTokens: 8 } })
      }, 15000);
      const json = await res.json().catch(() => ({}));
      const ms = Math.round(performance.now() - t0);
      if (res.ok) {
        recordLocalUsage(target, true, 200, json.usageMetadata);
        out.textContent = `🟢 利用可能！\nモデル: ${target}（管理者キー） / 応答: ${ms}ms`;
      } else {
        const msg = json.error?.message || `HTTP ${res.status}`;
        recordLocalUsage(target, false, res.status, null, msg);
        out.textContent = `🔴 利用不可（HTTP ${res.status}）\n${msg}`;
      }
    } else {
      const res = await fetchWithTimeout(SHARED_AI_PROXY_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "ping", model })
      }, 15000);
      const json = await res.json().catch(() => ({}));
      if (json.stats) state.workerStats = json.stats;
      const target = json.model || model;
      if (res.ok && json.ok) {
        recordLocalUsage(target, true, 200, json.usage);
        out.textContent = `🟢 利用可能！\nモデル: ${target}（共通AI） / 応答: ${json.latencyMs || "-"}ms`;
      } else {
        recordLocalUsage(target, false, res.status, null, json.error || `HTTP ${res.status}`);
        out.textContent = `🔴 利用不可（HTTP ${res.status}）\n${json.error || "エラー"}`;
      }
    }
  } catch (err) {
    out.textContent = `❌ 通信エラー: ${err.message}`;
  } finally {
    btn.disabled = false;
  }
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
  document.querySelectorAll(".bg-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.bg === r.bgTheme);
  });
  document.querySelectorAll(".fx-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.fx === (r.effect || "none"));
  });
}

function bindCustomControls() {
  for (const [id, key] of FIELD_MAP) {
    const el = $(id);
    if (!el) continue;
    const ev = (el.type === "text" || el.type === "color" || el.type === "range") ? "input" : "change";
    el.addEventListener(ev, () => {
      const val = el.type === "checkbox" ? el.checked : el.type === "range" ? Number(el.value) : el.value;
      const next = { ...state.engine.recipe, [key]: val };
      state.engine.setRecipe(next);
      if (key === "name") $("active-avatar-name").textContent = val || "無名の代理";
      if (key === "eyeSize" && $("c-eye-size-val")) $("c-eye-size-val").textContent = Number(val).toFixed(2);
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
      cheekMark: pick(["none", "none", "lines", "bandaid", "heart", "star"]),
      mouthStyle: pick(["normal", "smile", "cat", "cool"]),
      eyeShape: pick(["round", "sharp", "droopy", "cat"]),
      eyeColorLeft: pick(colors),
      eyeColorRight: pick(colors),
      outfitStyle: pick(["cyber_jacket", "hoodie", "blazer", "sailor", "tshirt"]),
      outfitAccentColor: pick(colors),
      glasses: pick(["none", "underrim", "round", "cyber_visor"]),
      earring: pick(["none", "diamond_left", "diamond", "ring", "cross"]),
      headwear: pick(["none", "headphones", "cat_ears", "fox_ears", "halo", "horns"]),
      effect: pick(["none", "sparkle", "heart", "cyber_hud"]),
      auraColor: pick(colors),
      customParts: []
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

// ===== 複数アバター保存 =====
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

// ===== 設定 =====
function bindSettingsControls() {
  $("btn-login-google").addEventListener("click", () => loginWithProvider(new GoogleAuthProvider()));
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
    } catch (e) { toast(`ログイン失敗: ${e.code}`); }
  });
  $("btn-signup-email").addEventListener("click", async () => {
    if (!state.firebaseReady) return toast("Firebase設定が未完了です");
    const email = $("auth-email").value.trim();
    const pw = $("auth-password").value;
    if (!email || pw.length < 6) return toast("メールアドレスと6文字以上のパスワードを入力してください");
    try {
      await createUserWithEmailAndPassword(state.auth, email, pw);
      toast("アカウントを作成してログインしました！");
    } catch (e) { toast(`登録失敗: ${e.code}`); }
  });
  $("btn-reset-pw").addEventListener("click", async () => {
    if (!state.firebaseReady) return toast("Firebase設定が未完了です");
    const email = $("auth-email").value.trim();
    if (!email) return toast("リセットしたいメールアドレスを入力してください");
    try {
      await sendPasswordResetEmail(state.auth, email);
      toast("パスワード再設定メールを送信しました");
    } catch (e) { toast(`送信失敗: ${e.code}`); }
  });
  $("btn-logout").addEventListener("click", async () => {
    if (state.auth) await signOut(state.auth);
    state.activeSlotId = null;
    toast("ログアウトしました");
  });

  const savedModel = localStorage.getItem(STORAGE_KEY_MODEL) || "auto";
  const catalogIds = MODEL_CATALOG.map((m) => m.id);
  if (catalogIds.includes(savedModel)) {
    $("gemini-model").value = savedModel;
  } else {
    $("gemini-model").value = "custom";
    $("gemini-model-custom").value = savedModel;
    $("gemini-model-custom").classList.remove("hidden");
  }

  $("gemini-model").addEventListener("change", (e) => {
    $("gemini-model-custom").classList.toggle("hidden", e.target.value !== "custom");
  });

  $("btn-save-model").addEventListener("click", () => {
    const model = getSelectedModelId();
    localStorage.setItem(STORAGE_KEY_MODEL, model);
    renderUsageMonitor();
    toast(`使用モデルを ${model} に保存しました`);
  });

  $("btn-ping-model").addEventListener("click", pingSelectedModel);
  $("btn-refresh-usage").addEventListener("click", () => {
    fetchWorkerStatus();
    toast("使用量モニターを更新しました");
  });
  $("btn-reset-local-usage").addEventListener("click", () => {
    localStorage.removeItem(STORAGE_KEY_USAGE);
    renderUsageMonitor();
    toast("端末内の使用履歴をリセットしました");
  });
}
