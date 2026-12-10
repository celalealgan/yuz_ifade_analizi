// Modül 1 — ayarlar. Duvar kurulumunda yalnızca bu dosya ile oynamak yeterli olmalı.
export const CONFIG = {
  // MediaPipe: önce yerel (çevrimdışı) kopya, olmazsa CDN
  vision: {
    local: "../../vendor/mediapipe/tasks-vision/",
    cdn: "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/",
    localModel: "../../vendor/models/face_landmarker.task",
    cdnModel:
      "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
  },

  camera: { width: 1280, height: 720, facingMode: "user" },

  // Yüz kaybolduktan kaç saniye sonra ekran sıfırlansın (gizlilik + sıradaki öğrenci)
  idleResetSeconds: 12,

  // Gösterge yumuşatma (0 = donuk, 1 = ham/titrek)
  smoothing: 0.22,

  // Duygu tahmini: softmax sıcaklığı ve "Nötr" taban puanı
  softmaxGain: 1.7,
  neutralBias: 1.15,

  // Adım 2: "İfadeni Değiştir" mini görevleri (gösterge eşikleri, 0..1)
  changeTasks: [
    { id: "smile", label: "Gülümse", icon: "😊", test: (ind) => ind.smile >= 0.55 },
    { id: "browUp", label: "Kaşlarını kaldır", icon: "🤨", test: (ind) => ind.browDir === "up" && ind.brow >= 0.45 },
    { id: "mouth", label: "Ağzını aç", icon: "😮", test: (ind) => ind.mouth >= 0.55 },
    { id: "browDown", label: "Kaşlarını çat", icon: "😠", test: (ind) => ind.browDir === "down" && ind.brow >= 0.4 },
  ],

  // Adım 3: "Sistemi Kandır" hedefleri
  trickTargets: [
    { emotion: "mutlu", min: 70 },
    { emotion: "saskin", min: 60 },
    { emotion: "kizgin", min: 50 },
    { emotion: "uzgun", min: 40 },
  ],
  trickHoldMs: 1200,
};
