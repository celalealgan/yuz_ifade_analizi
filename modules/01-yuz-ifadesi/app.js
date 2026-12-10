// Modül 1 — Yüz İfadesi Analizi: ana akış
import { CONFIG } from "./config.js";
import { EMOTIONS, blendshapeMap, features, headPose, indicators, predict, toPercents, Smoother } from "./emotion.js";
import { FaceMap } from "./facemap.js";
import { demoFrame } from "./demo.js";

const $ = (s) => document.querySelector(s);
const app = $("#app");
const video = $("#video");
const facemap = new FaceMap($("#facemap"));
const params = new URLSearchParams(location.search);

let mode = params.has("demo") ? "demo" : "camera";
let landmarker = null;
let stream = null;
let rafId = 0;
let lastVideoTime = -1;
const indSm = new Smoother(CONFIG.smoothing);
const probSm = new Smoother(CONFIG.smoothing);

const state = {
  step: 1,
  faceVisible: false,
  lastFaceAt: 0,
  dirty: false, // oturumda etkileşim oldu mu (sıfırlama için)
  changeDone: new Set(),
  trickIdx: 0,
  trickHoldStart: 0,
  trickWon: false,
  thinkIdx: 0,
  answers: {},
  lastInd: null,
  lastPct: null,
};

/* ------------------------------------------------------------------ */
/* Gösterge ve tahmin listeleri                                         */
/* ------------------------------------------------------------------ */
const ICONS = {
  smile: '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="19" fill="none" stroke="currentColor" stroke-width="3.5"/><circle cx="17" cy="19" r="2.6" fill="currentColor"/><circle cx="31" cy="19" r="2.6" fill="currentColor"/><path d="M15 28c5 6 13 6 18 0" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round"/></svg>',
  brow: '<svg viewBox="0 0 48 48"><path d="M8 30c8-14 24-14 32 0" fill="none" stroke="currentColor" stroke-width="4.5" stroke-linecap="round"/><path d="M24 8v8M14 11l3 6M34 11l-3 6" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>',
  eye: '<svg viewBox="0 0 48 48"><path d="M4 24s7-12 20-12 20 12 20 12-7 12-20 12S4 24 4 24z" fill="none" stroke="currentColor" stroke-width="3.5"/><circle cx="24" cy="24" r="6" fill="currentColor"/></svg>',
  mouth: '<svg viewBox="0 0 48 48"><path d="M6 22c6-6 12-7 18-4 6-3 12-2 18 4-6 10-12 13-18 13S12 32 6 22z" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linejoin="round"/><path d="M8 23c10 3 22 3 32 0" stroke="currentColor" stroke-width="3"/></svg>',
  head: '<svg viewBox="0 0 48 48"><path d="M24 6c-9 0-15 7-15 15 0 5 2 8 4 11v10h16v-5h5c2 0 3-1 3-3v-5l4-1-4-8c0-8-5-14-13-14z" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linejoin="round"/></svg>',
};
const INDICATORS = [
  { id: "smile", label: "Gülümseme", color: "var(--c-green)" },
  { id: "brow", label: "Kaş Hareketi", color: "var(--c-yellow)" },
  { id: "eye", label: "Göz Açıklığı", color: "var(--c-blue)" },
  { id: "mouth", label: "Ağız Açıklığı", color: "var(--c-pink)" },
  { id: "head", label: "Baş Yönü", color: "var(--c-purple)" },
];

const indEls = {};
for (const d of INDICATORS) {
  const row = document.createElement("div");
  row.className = "ind-row";
  row.style.setProperty("--c", d.color);
  row.innerHTML = `<span class="ico">${ICONS[d.id]}</span><span class="name">${d.label}</span><span class="val">–</span><span class="bar"></span>`;
  $("#indicatorList").append(row);
  indEls[d.id] = { row, val: row.querySelector(".val"), bar: row.querySelector(".bar") };
}
const emoEls = {};
for (const e of EMOTIONS) {
  const row = document.createElement("div");
  row.className = "emo-row";
  row.style.setProperty("--c", e.color);
  row.innerHTML = `<span class="ico">${e.icon}</span><span class="name">${e.label}</span><span class="val">%–</span><span class="bar"></span>`;
  $("#emotionList").append(row);
  emoEls[e.id] = { row, val: row.querySelector(".val"), bar: row.querySelector(".bar") };
}

function renderReadouts(ind, pct) {
  const browTxt = { up: "Yukarı", down: "Çatık", rest: "Sakin" }[ind.browDir];
  const txt = {
    smile: `%${Math.round(ind.smile * 100)}`,
    brow: browTxt,
    eye: `%${Math.round(ind.eye * 100)}`,
    mouth: `%${Math.round(ind.mouth * 100)}`,
    head: ind.headDir,
  };
  for (const d of INDICATORS) {
    const el = indEls[d.id];
    el.bar.style.setProperty("--v", ind[d.id].toFixed(3));
    el.val.textContent = txt[d.id];
    el.row.classList.toggle("hot", ind[d.id] > 0.55);
  }
  const top = Object.entries(pct).sort((a, b) => b[1] - a[1])[0][0];
  for (const e of EMOTIONS) {
    const el = emoEls[e.id];
    el.val.textContent = `%${pct[e.id]}`;
    el.bar.style.setProperty("--v", (pct[e.id] / 100).toFixed(3));
    el.row.classList.toggle("lead", e.id === top);
  }
}

function clearReadouts() {
  for (const d of INDICATORS) { indEls[d.id].bar.style.setProperty("--v", 0); indEls[d.id].val.textContent = "–"; indEls[d.id].row.classList.remove("hot"); }
  for (const e of EMOTIONS) { emoEls[e.id].bar.style.setProperty("--v", 0); emoEls[e.id].val.textContent = "%–"; emoEls[e.id].row.classList.remove("lead"); }
}

/* ------------------------------------------------------------------ */
/* Adımlar                                                              */
/* ------------------------------------------------------------------ */
const task = $("#task");
const emoById = Object.fromEntries(EMOTIONS.map((e) => [e.id, e]));

const THINK = [
  {
    q: "Sistem neyi ölçtü?",
    type: "reveal",
    a: "Kaşlarının, gözlerinin ve ağzının çevresindeki <b>noktaların konumunu</b>. Örneğin “Mutlu” tahmini çoğunlukla <b>Gülümseme</b> göstergesinden gelir.",
  },
  {
    q: "Peki neyi ölçemedi?",
    type: "reveal",
    a: "<b>Ne hissettiğini</b>, ne düşündüğünü ve <b>nedenini</b>. Yüz ifadesi ile içindeki duygu aynı şey değildir.",
  },
  {
    q: "Gülümseyen biri her zaman mutlu mudur?",
    type: "choice",
    options: ["Evet", "Hayır", "Bazen"],
    feedback: () =>
      "<b>Gülümsemek her zaman mutlu olmak demek değildir.</b> İnsanlar kibarlıktan, utançtan ya da gerginlikten de gülümseyebilir. Sistem bu farkı göremez.",
  },
  {
    q: "Okulda kameralar öğrencilerin duygularını tahmin edip öğretmene bildirse ne olur?",
    type: "choice",
    options: ["İyi olur", "Emin değilim", "Sorun olabilir"],
    feedback: (i) =>
      [
        "Yorgunluğu fark etmek gibi yararları olabilir. Ama sistem <b>yanılırsa</b>? Gülümseyen ama üzgün bir arkadaşını “mutlu” sanabilir.",
        "Şüphe etmek iyi bir başlangıç! Yanlış tahminler, <b>gizlilik</b> ve <b>izin</b> konularını birlikte düşünmek gerekir.",
        "Haklı bir endişe: yanlış tahminler <b>haksız yargılara</b> yol açabilir ve izlenmek kimseyi rahat hissettirmez.",
      ][i] + " Böyle bir sistem ancak yardımcı olabilir — <b>kararı insan verir.</b>",
  },
];

function setStep(n) {
  state.step = n;
  app.dataset.step = n;
  document.querySelectorAll(".step").forEach((b) => {
    const k = +b.dataset.go;
    b.classList.toggle("active", k === n);
    b.classList.toggle("done", k < n);
  });
  if (n === 3) { state.trickHoldStart = 0; state.trickWon = false; }
  if (n === 4) state.thinkIdx = 0;
  renderTask();
}

function renderTask() {
  task.style.animation = "none"; void task.offsetWidth; task.style.animation = "";
  const s = state.step;
  if (s === 1) {
    task.innerHTML = `
      <div class="t-num">1</div>
      <div><h3>Kameraya Bak</h3>
        <p>Yüzündeki noktaların ekranda nasıl belirdiğini gör. Sistem senin fotoğrafını değil, yalnızca <b>yüzündeki noktaları</b> görüyor.</p>
        <span class="pill" id="facePill">🔎 Yüzün aranıyor…</span></div>
      <div class="t-actions"><button class="kiosk-btn" id="next">Sonraki: İfadeni Değiştir ›</button></div>`;
  } else if (s === 2) {
    task.innerHTML = `
      <div class="t-num">2</div>
      <div><h3>İfadeni Değiştir</h3>
        <p>Gülümse, kaşlarını kaldır, ağzını aç… <b>Göstergeler ve tahmin nasıl değişiyor?</b></p>
        <div class="chips">${CONFIG.changeTasks
          .map((t) => `<span class="chip ${state.changeDone.has(t.id) ? "done" : ""}" data-id="${t.id}"><span class="e">${t.icon}</span>${t.label}</span>`)
          .join("")}</div></div>
      <div class="t-actions"><button class="kiosk-btn" id="next">Sonraki: Sistemi Kandır ›</button></div>`;
  } else if (s === 3) {
    const t = CONFIG.trickTargets[state.trickIdx % CONFIG.trickTargets.length];
    const e = emoById[t.emotion];
    task.innerHTML = `
      <div class="t-num">3</div>
      <div style="min-width:0"><h3>Sistemi Kandır</h3>
        <p id="trickText">Gerçekte öyle hissetmeden sistemin <b>“${e.label}” ${e.icon}</b> demesini sağla. Hedef: <b>%${t.min}</b></p>
        <div class="meter" style="--mc:${e.color};--t:${t.min}"><div class="fill"></div><div class="target"></div><div class="hold"></div><div class="lbl">%0</div></div></div>
      <div class="t-actions">
        <button class="kiosk-btn ghost" id="otherTarget">Başka hedef ↻</button>
        <button class="kiosk-btn" id="next">Sonraki: Düşün ›</button></div>`;
  } else {
    renderThink();
    return;
  }
  bindTaskButtons();
}

function renderThink() {
  const i = state.thinkIdx;
  if (i >= THINK.length) {
    task.innerHTML = `
      <div class="t-num">✓</div>
      <div><h3>Kararı insan verir</h3>
        <p>Yapay zekâ yüz hareketlerinden <b>tahmin</b> üretir. Ama ne hissettiğini en iyi <b>sen</b> bilirsin. Bu tür sistemlerin nerede, nasıl kullanılacağına <b>insanlar</b> karar vermelidir.</p></div>
      <div class="t-actions"><button class="kiosk-btn" id="restart">Baştan başla ↺</button></div>`;
    bindTaskButtons();
    return;
  }
  const q = THINK[i];
  const ans = state.answers[i];
  let body = "";
  if (q.type === "reveal") {
    body = ans !== undefined ? `<div class="reveal">${q.a}</div>` : `<div class="choices"><button class="choice" data-reveal>Cevabı göster 👀</button></div>`;
  } else {
    body = `<div class="choices">${q.options.map((o, k) => `<button class="choice ${ans === k ? "sel" : ""}" data-k="${k}">${o}</button>`).join("")}</div>
      ${ans !== undefined ? `<div class="reveal">${q.feedback(ans)}</div>` : ""}`;
  }
  task.innerHTML = `
    <div class="t-num">4</div>
    <div style="min-width:0"><h3>${q.q}<span class="dots">${THINK.map((_, k) => `<i class="${k <= i ? "on" : ""}"></i>`).join("")}</span></h3>${body}</div>
    <div class="t-actions"><button class="kiosk-btn ${ans !== undefined ? "pulse" : ""}" id="nextQ">${i === THINK.length - 1 ? "Bitir ›" : "Sonraki soru ›"}</button></div>`;
  task.querySelector("[data-reveal]")?.addEventListener("click", () => { state.answers[i] = true; state.dirty = true; renderThink(); });
  task.querySelectorAll("[data-k]").forEach((b) => b.addEventListener("click", () => { state.answers[i] = +b.dataset.k; state.dirty = true; renderThink(); }));
  $("#nextQ").addEventListener("click", () => { state.thinkIdx++; renderThink(); });
}

function bindTaskButtons() {
  $("#next")?.addEventListener("click", () => setStep(Math.min(4, state.step + 1)));
  $("#restart")?.addEventListener("click", () => resetSession(false));
  $("#otherTarget")?.addEventListener("click", () => { state.trickIdx++; setStep(3); });
}

// Her karede adıma özel canlı güncellemeler
function updateTask(ind, pct) {
  if (state.step === 1) {
    const pill = $("#facePill");
    if (pill) {
      pill.classList.toggle("ok", state.faceVisible);
      pill.textContent = state.faceVisible ? "✓ Yüzün bulundu! Noktalar yüz hareketlerini takip ediyor." : "🔎 Yüzün aranıyor…";
    }
    if (state.faceVisible) $("#next")?.classList.add("pulse");
  } else if (state.step === 2 && ind) {
    for (const t of CONFIG.changeTasks) {
      if (!state.changeDone.has(t.id) && t.test(ind)) {
        state.changeDone.add(t.id);
        state.dirty = true;
        task.querySelector(`.chip[data-id="${t.id}"]`)?.classList.add("done");
        if (state.changeDone.size === CONFIG.changeTasks.length) {
          toast("Harika! Hepsini denedin 🎉");
          $("#next")?.classList.add("pulse");
        }
      }
    }
  } else if (state.step === 3 && pct) {
    const t = CONFIG.trickTargets[state.trickIdx % CONFIG.trickTargets.length];
    const v = pct[t.emotion];
    const meter = task.querySelector(".meter");
    if (!meter) return;
    meter.style.setProperty("--v", v);
    meter.querySelector(".lbl").textContent = `${emoById[t.emotion].label} %${v}`;
    if (state.trickWon) return;
    const now = performance.now();
    if (v >= t.min) {
      if (!state.trickHoldStart) state.trickHoldStart = now;
      const h = Math.min(1, (now - state.trickHoldStart) / CONFIG.trickHoldMs);
      meter.style.setProperty("--h", h);
      if (h >= 1) {
        state.trickWon = true;
        state.dirty = true;
        const e = emoById[t.emotion];
        $("#trickText").innerHTML = `🎉 <b>Başardın!</b> Sistem “${e.label} %${v}” dedi. Ama sen gerçekten ${e.label.toLowerCase()} miydin? <b>Sistem farkı anlayamadı.</b>`;
        toast(`Sistem kandırıldı: ${e.label} %${v}`);
        $("#next")?.classList.add("pulse");
      }
    } else {
      state.trickHoldStart = 0;
      meter.style.setProperty("--h", 0);
    }
  }
}

document.querySelectorAll(".step").forEach((b) => b.addEventListener("click", () => setStep(+b.dataset.go)));

/* ------------------------------------------------------------------ */
/* Kare işleme                                                          */
/* ------------------------------------------------------------------ */
function processFrame(bs, lm, poseOverride) {
  const f = features(bs);
  const pose = poseOverride ?? headPose(lm);
  const ind = indSm.push(indicators(f, pose));
  const probs = probSm.push(predict(f));
  const pct = toPercents(probs);

  if (lm) facemap.drawLandmarks(lm, video.videoWidth / video.videoHeight, ind);
  else facemap.drawParametric(f, pose, ind);

  state.lastInd = ind;
  state.lastPct = pct;
  renderReadouts(ind, pct);
  updateTask(ind, pct);
}

function setFaceVisible(v) {
  if (state.faceVisible === v) return;
  state.faceVisible = v;
  $("#attract").classList.toggle("show", !v);
  $("#liveBadge").classList.toggle("on", v);
  $("#liveText").textContent = v ? "Yüz algılandı" : "Yüz bekleniyor";
  if (!v) { facemap.clear(); facemap.resetView(); clearReadouts(); indSm.reset(); probSm.reset(); }
  updateTask(null, null);
}

function cameraLoop() {
  rafId = requestAnimationFrame(cameraLoop);
  if (video.readyState < 2 || video.currentTime === lastVideoTime) return;
  lastVideoTime = video.currentTime;
  const now = performance.now();
  const res = landmarker.detectForVideo(video, now);
  if (res.faceLandmarks?.length) {
    state.lastFaceAt = now;
    setFaceVisible(true);
    processFrame(blendshapeMap(res.faceBlendshapes?.[0]?.categories), res.faceLandmarks[0]);
  } else {
    if (now - state.lastFaceAt > 500) setFaceVisible(false);
    if (state.dirty && now - state.lastFaceAt > CONFIG.idleResetSeconds * 1000) resetSession(true);
  }
}

function demoLoop() {
  rafId = requestAnimationFrame(demoLoop);
  const { bs, pose } = demoFrame(performance.now());
  setFaceVisible(true);
  processFrame(bs, null, pose);
}

/* ------------------------------------------------------------------ */
/* Oturum sıfırlama — sıradaki öğrenci için                              */
/* ------------------------------------------------------------------ */
function resetSession(auto) {
  state.dirty = false;
  state.changeDone.clear();
  state.answers = {};
  state.thinkIdx = 0;
  state.trickIdx = Math.floor(Math.random() * CONFIG.trickTargets.length);
  indSm.reset(); probSm.reset();
  facemap.clear(); facemap.resetView();
  setStep(1);
  if (auto) toast("Ekran sıfırlandı — sıradaki keşifçi! 👋");
}

let toastTimer;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 2600);
}

/* ------------------------------------------------------------------ */
/* Başlatma                                                             */
/* ------------------------------------------------------------------ */
function overlay({ title, text, spinner = false, actions = [] } = {}) {
  const ov = $("#overlay");
  if (!title) { ov.hidden = true; return; }
  ov.hidden = false;
  $("#ovTitle").textContent = title;
  $("#ovText").textContent = text ?? "";
  $("#ovSpinner").hidden = !spinner;
  const box = $("#ovActions");
  box.innerHTML = "";
  for (const a of actions) {
    const b = document.createElement("button");
    b.className = "kiosk-btn" + (a.ghost ? " ghost" : "");
    b.textContent = a.label;
    b.onclick = a.onClick;
    box.append(b);
  }
}

async function loadVision() {
  const { local, cdn, localModel, cdnModel } = CONFIG.vision;
  for (const [base, model] of [[local, localModel], [cdn, cdnModel]]) {
    try {
      const mod = await import(new URL(base + "vision_bundle.mjs", import.meta.url).href);
      const fileset = await mod.FilesetResolver.forVisionTasks(new URL(base + "wasm", import.meta.url).href);
      return { mod, fileset, model: new URL(model, import.meta.url).href };
    } catch (err) {
      console.warn("MediaPipe yüklenemedi:", base, err);
    }
  }
  throw new Error("Yapay zekâ kütüphanesi yüklenemedi.");
}

async function createLandmarker({ mod, fileset, model }) {
  const opts = (delegate) => ({
    baseOptions: { modelAssetPath: model, delegate },
    runningMode: "VIDEO",
    numFaces: 1,
    outputFaceBlendshapes: true,
  });
  let lm;
  try { lm = await mod.FaceLandmarker.createFromOptions(fileset, opts("GPU")); }
  catch { lm = await mod.FaceLandmarker.createFromOptions(fileset, opts("CPU")); }
  const F = mod.FaceLandmarker;
  facemap.setConnections({
    tess: F.FACE_LANDMARKS_TESSELATION,
    oval: F.FACE_LANDMARKS_FACE_OVAL,
    lips: F.FACE_LANDMARKS_LIPS,
    leftEye: F.FACE_LANDMARKS_LEFT_EYE,
    rightEye: F.FACE_LANDMARKS_RIGHT_EYE,
    leftBrow: F.FACE_LANDMARKS_LEFT_EYEBROW,
    rightBrow: F.FACE_LANDMARKS_RIGHT_EYEBROW,
  });
  return lm;
}

function stopAll() {
  cancelAnimationFrame(rafId);
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
}

function startDemo() {
  stopAll();
  mode = "demo";
  $("#modeBadge").hidden = false;
  overlay();
  demoLoop();
}

// Bir adım takılırsa sonsuza dek beklemek yerine hata verelim
function withTimeout(promise, ms, name) {
  return Promise.race([
    promise,
    new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error(name), { name })), ms)),
  ]);
}

function setStage(text) { $("#liveText").textContent = text; }

const CAMERA_HELP = {
  NotAllowedError: [
    "Kamera izni verilmedi",
    "1) Adres çubuğunun solundaki simgeye tıkla → Kamera: İzin ver. " +
      "2) Mac'te: Sistem Ayarları → Gizlilik ve Güvenlik → Kamera → Google Chrome'u aç, sonra Chrome'u Cmd+Q ile kapatıp yeniden aç.",
  ],
  CameraTimeout: [
    "Kamera yanıt vermiyor",
    "İzin penceresi açık kalmış olabilir: adres çubuğunun altında “Kamera kullanılsın mı?” sorusu varsa “İzin ver”e bas. " +
      "Değilse kamerayı kullanan Zoom, Teams, FaceTime gibi uygulamaları kapat. Mac'te Sistem Ayarları → Gizlilik ve Güvenlik → Kamera bölümünde Chrome açık olmalı.",
  ],
  NotReadableError: [
    "Kamera başka bir uygulamada açık",
    "Zoom, Teams, FaceTime, Photo Booth gibi kamerayı kullanan uygulamaları kapatıp “Tekrar dene”ye bas.",
  ],
  NotSupportedError: null,
  NotFoundError: ["Kamera bulunamadı", "Bilgisayara bağlı bir kamera görünmüyor. Kamerayı takıp “Tekrar dene”ye bas."],
  ModelTimeout: [
    "Yapay zekâ modeli yüklenemedi",
    "Uygulamayı “bilfen-duvar” klasörünün tamamıyla birlikte açtığından emin ol (vendor klasörü silinmemiş olmalı) ve sayfayı yenile.",
  ],
};

async function startCamera() {
  stopAll();
  mode = "camera";
  $("#modeBadge").hidden = true;
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    overlay({
      title: "Sayfa yanlış açılmış",
      text: "Kamera yalnızca http://localhost:8080 adresinden açılan sayfada çalışır. Dosyaya çift tıklayarak açma; Terminal'de sunucuyu başlatıp bu adresi kullan.",
      actions: [{ label: "Demo modunda devam et", ghost: true, onClick: startDemo }],
    });
    return;
  }
  overlay({ title: "Yapay zekâ modeli yükleniyor…", text: "Birkaç saniye sürebilir.", spinner: true });
  setStage("Model yükleniyor");
  try {
    landmarker ??= await withTimeout(createLandmarker(await loadVision()), 40000, "ModelTimeout");
    overlay({
      title: "Kamera açılıyor…",
      text: "Tarayıcı “Kamera kullanılsın mı?” diye sorarsa (adres çubuğunun altında) “İzin ver”e bas.",
      spinner: true,
    });
    setStage("Kamera izni bekleniyor");
    stream = await withTimeout(
      navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: CONFIG.camera.width }, height: { ideal: CONFIG.camera.height }, facingMode: CONFIG.camera.facingMode },
        audio: false,
      }),
      15000,
      "CameraTimeout",
    );
    video.srcObject = stream;
    await withTimeout(video.play(), 10000, "CameraTimeout");
    overlay();
    state.faceVisible = true; setFaceVisible(false);
    cameraLoop();
  } catch (err) {
    console.error(err);
    stopAll();
    setStage("Kamera kapalı");
    const [title, text] = CAMERA_HELP[err?.name] ?? (err?.name === "NotSupportedError" ? CAMERA_HELP.NotAllowedError : null) ?? ["Bir sorun oluştu", `${err?.name ?? ""}: ${err?.message ?? err}`];
    overlay({
      title,
      text,
      actions: [
        { label: "Tekrar dene", onClick: startCamera },
        { label: "Demo modunda devam et", ghost: true, onClick: startDemo },
      ],
    });
  }
}

// Kısayollar (bakım personeli için): 1-4 adım, D demo, C kamera, R sıfırla
window.addEventListener("keydown", (e) => {
  if (e.key >= "1" && e.key <= "4") setStep(+e.key);
  else if (e.key === "d" || e.key === "D") startDemo();
  else if (e.key === "c" || e.key === "C") startCamera();
  else if (e.key === "r" || e.key === "R") resetSession(true);
});

// Ekran dışına geçince kamerayı kapat (gizlilik)
document.addEventListener("visibilitychange", () => {
  if (document.hidden && mode === "camera") stopAll();
  else if (!document.hidden && mode === "camera" && !stream) startCamera();
});

setStep(1);
mode === "demo" ? startDemo() : startCamera();
