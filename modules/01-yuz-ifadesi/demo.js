// Kamera yokken (veya ?demo=1) ifadeler arasında dolaşan sahte blendshape üreticisi.
const KEYFRAMES = [
  { name: "nötr", bs: {} },
  { name: "gülümseme", bs: { mouthSmileLeft: 0.85, mouthSmileRight: 0.8, cheekSquintLeft: 0.5, cheekSquintRight: 0.5 } },
  { name: "şaşkınlık", bs: { jawOpen: 0.6, browInnerUp: 0.8, browOuterUpLeft: 0.7, browOuterUpRight: 0.7, eyeWideLeft: 0.6, eyeWideRight: 0.6 } },
  { name: "nötr", bs: {} },
  { name: "kızgınlık", bs: { browDownLeft: 0.75, browDownRight: 0.75, noseSneerLeft: 0.4, noseSneerRight: 0.4, mouthPressLeft: 0.5, mouthPressRight: 0.5 } },
  { name: "üzüntü", bs: { mouthFrownLeft: 0.7, mouthFrownRight: 0.7, browInnerUp: 0.6, mouthPressLeft: 0.3, mouthPressRight: 0.3 } },
];
const HOLD = 2600, MOVE = 900;

export function demoFrame(t) {
  const period = HOLD + MOVE;
  const i = Math.floor(t / period) % KEYFRAMES.length;
  const local = t % period;
  const k = local < HOLD ? 0 : (local - HOLD) / MOVE;
  const e = k * k * (3 - 2 * k);
  const a = KEYFRAMES[i].bs, b = KEYFRAMES[(i + 1) % KEYFRAMES.length].bs;
  const bs = { eyeBlinkLeft: 0.08, eyeBlinkRight: 0.08 };
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)]))
    bs[key] = (a[key] ?? 0) * (1 - e) + (b[key] ?? 0) * e;
  // ara sıra göz kırpma
  if (t % 4300 < 140) bs.eyeBlinkLeft = bs.eyeBlinkRight = 0.95;
  return { bs, pose: { yaw: Math.sin(t / 2100) * 0.25, pitch: Math.sin(t / 3300) * 0.12 } };
}
