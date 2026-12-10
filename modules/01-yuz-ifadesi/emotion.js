// Yüz hareketlerinden (blendshape) gösterge ve duygu tahmini üretir.
// Bilerek basit ve şeffaf tutuldu: öğrenciye "sistem neye bakıyor?" sorusunun
// cevabı Düşün adımında gösterilebilsin diye kurallar okunabilir.
import { CONFIG } from "./config.js";

export const EMOTIONS = [
  { id: "mutlu", label: "Mutlu", icon: "😊", color: "var(--c-green)" },
  { id: "saskin", label: "Şaşkın", icon: "😮", color: "var(--c-purple)" },
  { id: "notr", label: "Nötr", icon: "😐", color: "#c9d6ee" },
  { id: "uzgun", label: "Üzgün", icon: "😢", color: "var(--c-blue)" },
  { id: "kizgin", label: "Kızgın", icon: "😠", color: "var(--c-red)" },
];

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const avg = (bs, ...names) => names.reduce((s, n) => s + (bs[n] ?? 0), 0) / names.length;

/** MediaPipe blendshape listesini {ad: skor} nesnesine çevirir. */
export function blendshapeMap(categories) {
  const out = {};
  for (const c of categories || []) out[c.categoryName] = c.score;
  return out;
}

/** Ham yüz özellikleri */
export function features(bs) {
  return {
    smile: avg(bs, "mouthSmileLeft", "mouthSmileRight"),
    cheek: avg(bs, "cheekSquintLeft", "cheekSquintRight"),
    browUp: Math.max(bs.browInnerUp ?? 0, avg(bs, "browOuterUpLeft", "browOuterUpRight")),
    browDown: avg(bs, "browDownLeft", "browDownRight"),
    blink: avg(bs, "eyeBlinkLeft", "eyeBlinkRight"),
    eyeWide: avg(bs, "eyeWideLeft", "eyeWideRight"),
    jawOpen: bs.jawOpen ?? 0,
    frown: avg(bs, "mouthFrownLeft", "mouthFrownRight"),
    sneer: avg(bs, "noseSneerLeft", "noseSneerRight"),
    press: avg(bs, "mouthPressLeft", "mouthPressRight"),
  };
}

/** Baş yönünü yüz noktalarından tahmin eder (-1..1). */
export function headPose(lm) {
  if (!lm) return { yaw: 0, pitch: 0 };
  const nose = lm[1], l = lm[234], r = lm[454], top = lm[10], chin = lm[152];
  const yaw = ((nose.x - l.x) / (r.x - l.x || 1) - 0.5) * 2.4;
  const pitch = ((nose.y - top.y) / (chin.y - top.y || 1) - 0.55) * 3.2;
  return { yaw: clamp(yaw, -1, 1), pitch: clamp(pitch, -1, 1) };
}

/** Ekrandaki 5 gösterge (0..1) */
export function indicators(f, pose) {
  const up = f.browUp, down = f.browDown;
  const browDir = up > down * 1.1 && up > 0.25 ? "up" : down > 0.22 ? "down" : "rest";
  const head = Math.max(Math.abs(pose.yaw), Math.abs(pose.pitch));
  let headDir = "Düz";
  if (head > 0.28) {
    if (Math.abs(pose.yaw) >= Math.abs(pose.pitch)) headDir = pose.yaw < 0 ? "Sağa" : "Sola"; // ayna görüntüsü
    else headDir = pose.pitch < 0 ? "Yukarı" : "Aşağı";
  }
  return {
    smile: clamp(f.smile * 1.25),
    brow: clamp(Math.max(up, down * 1.4) * 1.3),
    browDir,
    eye: clamp((1 - f.blink) * 0.85 + f.eyeWide * 0.8),
    mouth: clamp(f.jawOpen * 1.7),
    head: clamp(head),
    headDir,
  };
}

/** Duygu tahmini: basit puanlar → softmax → yüzde */
export function predict(f) {
  const noSmile = 1 - clamp(f.smile * 1.5);
  const logits = {
    mutlu: 2.5 * f.smile + 0.5 * f.cheek,
    saskin: (1.4 * f.jawOpen + 1.0 * f.browUp + 1.2 * f.eyeWide) * noSmile,
    notr: CONFIG.neutralBias,
    uzgun: (2.8 * f.frown + 0.8 * f.browUp * (1 - f.jawOpen) + 0.4 * f.press) * noSmile,
    kizgin: (2.4 * f.browDown + 1.2 * f.sneer + 0.5 * f.press) * noSmile,
  };
  const g = CONFIG.softmaxGain;
  const ex = Object.fromEntries(Object.entries(logits).map(([k, v]) => [k, Math.exp(v * g)]));
  const sum = Object.values(ex).reduce((a, b) => a + b, 0);
  return Object.fromEntries(Object.entries(ex).map(([k, v]) => [k, v / sum]));
}

/** 0..1 olasılıkları toplamı tam 100 olan tamsayı yüzdelere çevirir. */
export function toPercents(p) {
  const keys = Object.keys(p);
  const raw = keys.map((k) => p[k] * 100);
  const floor = raw.map(Math.floor);
  let rest = 100 - floor.reduce((a, b) => a + b, 0);
  raw
    .map((v, i) => [v - floor[i], i])
    .sort((a, b) => b[0] - a[0])
    .forEach(([, i]) => { if (rest-- > 0) floor[i]++; });
  return Object.fromEntries(keys.map((k, i) => [k, floor[i]]));
}

/** Üstel hareketli ortalama — titremeyi azaltır */
export class Smoother {
  constructor(alpha) { this.alpha = alpha; this.state = null; }
  push(obj) {
    if (!this.state) { this.state = { ...obj }; return this.state; }
    for (const k in obj) {
      const v = obj[k];
      this.state[k] = typeof v === "number" ? this.state[k] + (v - this.state[k]) * this.alpha : v;
    }
    return this.state;
  }
  reset() { this.state = null; }
}
