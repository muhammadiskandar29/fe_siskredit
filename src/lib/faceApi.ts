'use client';

let faceApiModule: any = null;
let detectorLoaded = false;
let allModelsLoaded = false;
let detectorPromise: Promise<any> | null = null;
let allModelsPromise: Promise<any> | null = null;

async function initFaceApiEngine(onProgress?: (msg: string) => void): Promise<any> {
  if (typeof window === 'undefined') return null;
  if (faceApiModule) return faceApiModule;

  onProgress?.('Menyiapkan verifikasi wajah...');
  const imported: any = await import('@vladmandic/face-api');
  const faceapi = imported?.nets ? imported : imported?.default || imported;

  if (!faceapi?.nets) {
    throw new Error('Layanan verifikasi wajah tidak dapat dimuat. Silakan muat ulang halaman.');
  }

  if (faceapi.tf) {
    try {
      const current = faceapi.tf.getBackend?.();
      if (!current || (current !== 'webgl' && current !== 'cpu')) {
        try {
          await faceapi.tf.setBackend('webgl');
        } catch {
          await faceapi.tf.setBackend('cpu');
        }
      }
      await faceapi.tf.ready();
    } catch {
      try {
        await faceapi.tf.setBackend('cpu');
        await faceapi.tf.ready();
      } catch {
        // Proceed with default backend
      }
    }
  }

  faceApiModule = faceapi;
  return faceapi;
}

export async function loadDetectorModels(onProgress?: (msg: string) => void): Promise<any> {
  if (typeof window === 'undefined') return null;
  if (detectorLoaded && faceApiModule) return faceApiModule;
  if (detectorPromise) return detectorPromise;

  detectorPromise = (async () => {
    const faceapi = await initFaceApiEngine(onProgress);
    const MODEL_URL = '/models';
    onProgress?.('Menyiapkan kamera verifikasi...');
    await Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
      faceapi.nets.faceLandmark68TinyNet.loadFromUri(MODEL_URL),
    ]);
    detectorLoaded = true;
    return faceapi;
  })();

  try {
    return await detectorPromise;
  } catch (err) {
    detectorPromise = null;
    throw err;
  }
}

/**
 * Loads all 3 models cleanly in parallel without competing inference loops.
 */
export async function loadFaceModels(onProgress?: (msg: string) => void): Promise<any> {
  if (typeof window === 'undefined') return null;
  if (allModelsLoaded && faceApiModule) return faceApiModule;
  if (allModelsPromise) return allModelsPromise;

  allModelsPromise = (async () => {
    const faceapi = await initFaceApiEngine(onProgress);
    const MODEL_URL = '/models';
    onProgress?.('Menyiapkan verifikasi wajah...');
    await Promise.all([
      detectorLoaded ? Promise.resolve() : faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
      detectorLoaded ? Promise.resolve() : faceapi.nets.faceLandmark68TinyNet.loadFromUri(MODEL_URL),
      faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL),
    ]);
    detectorLoaded = true;
    allModelsLoaded = true;
    return faceapi;
  })();

  try {
    return await allModelsPromise;
  } catch (err) {
    allModelsPromise = null;
    throw err;
  }
}

export function isAllFaceModelsReady(): boolean {
  return allModelsLoaded && Boolean(faceApiModule);
}

export async function requestWebcamStream(): Promise<MediaStream> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error(
      'Browser ini tidak mendukung akses kamera atau situs tidak dibuka melalui HTTPS.'
    );
  }

  try {
    return await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: 'user' },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
      audio: false,
    });
  } catch (firstErr: any) {
    if (
      firstErr?.name === 'OverconstrainedError' ||
      firstErr?.name === 'ConstraintNotSatisfiedError' ||
      firstErr?.name === 'NotFoundError'
    ) {
      return await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: false,
      });
    }
    throw firstErr;
  }
}

export async function attachAndPlayVideo(
  videoEl: HTMLVideoElement,
  stream: MediaStream
): Promise<void> {
  videoEl.srcObject = stream;
  videoEl.muted = true;
  videoEl.playsInline = true;

  await new Promise<void>((resolve) => {
    if (videoEl.readyState >= 1) {
      resolve();
      return;
    }
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      videoEl.removeEventListener('loadedmetadata', done);
      videoEl.removeEventListener('canplay', done);
      resolve();
    };
    videoEl.addEventListener('loadedmetadata', done);
    videoEl.addEventListener('canplay', done);
    setTimeout(done, 2500);
  });

  try {
    await videoEl.play();
  } catch {
    // autoPlay handles playback even if play() rejects with AbortError
  }
}

export function formatCameraError(err: any): string {
  const name = err?.name || '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Izin kamera ditolak oleh browser. Klik ikon kamera di address bar lalu pilih Izinkan (Allow), kemudian klik Reset Kamera.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'Perangkat kamera tidak ditemukan di HP/Laptop Anda.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Kamera sedang digunakan oleh aplikasi atau tab browser lain. Tutup tab/aplikasi lain yang memakai kamera lalu klik Reset Kamera.';
  }
  return err?.message || 'Kamera tidak dapat diakses. Pastikan izin kamera pada browser sudah diaktifkan.';
}

export interface FaceGuidanceResult {
  detected: boolean;
  wellPositioned: boolean;
  confidence: number;
  guidance: string;
}

export interface FaceLivenessMetrics {
  detected: boolean;
  wellPositioned: boolean;
  confidence: number;
  guidance: string;
  /** Normalized 3D nose-to-jaw horizontal ratio: ~0.50 straight, >0.60 turned left (mirror), <0.40 turned right (mirror) */
  yawRatio: number;
  /** Normalized 3D nose vertical ratio between eyes and chin: ~0.46 straight, smaller when looking up, larger when looking down */
  pitchRatio: number;
  /** Inner-lip vertical opening divided by mouth width: ~0.04-0.14 closed, >0.26 open */
  mouthOpenRatio: number;
  /** Average Eye Aspect Ratio (EAR) */
  eyeAspectRatio: number;
}

export interface FaceExtractionResult {
  detected: boolean;
  confidence: number;
  descriptor: number[] | null;
}

function ptDist(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Detects face + 68 facial landmarks in real time to verify genuine 3D live presence
 * (head turn yaw & mouth movement), preventing static photo / phone-screen spoofing.
 */
export async function detectFaceWithLiveness(
  videoEl: HTMLVideoElement
): Promise<FaceLivenessMetrics> {
  const empty: FaceLivenessMetrics = {
    detected: false,
    wellPositioned: false,
    confidence: 0,
    guidance: 'Posisikan wajah lurus di dalam lingkaran',
    yawRatio: 0.5,
    pitchRatio: 0.46,
    mouthOpenRatio: 0,
    eyeAspectRatio: 0.3,
  };

  if (!videoEl || videoEl.readyState < 2 || videoEl.videoWidth === 0) {
    return empty;
  }

  const faceapi = await loadDetectorModels();
  if (!faceapi) {
    return { ...empty, guidance: 'Menyiapkan verifikasi wajah...' };
  }

  const options = new faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.38 });
  const res = await faceapi.detectSingleFace(videoEl, options).withFaceLandmarks(true);

  if (!res || !res.detection || !res.landmarks) {
    return empty;
  }

  const vw = videoEl.videoWidth || 640;
  const vh = videoEl.videoHeight || 480;
  const box = res.detection.box;
  const widthRatio = box.width / vw;
  const centerX = (box.x + box.width / 2) / vw;
  const centerY = (box.y + box.height / 2) / vh;
  const confidence = Math.round(res.detection.score * 100);

  const pts: Array<{ x: number; y: number }> = res.landmarks.positions;

  // 1. 3D Head Yaw Ratio: nose tip (30) relative to left jaw edge (0) and right jaw edge (16)
  const jawLeft = pts[0];
  const jawRight = pts[16];
  const noseTip = pts[30];
  const jawSpan = Math.max(1, jawRight.x - jawLeft.x);
  const yawRatio = (noseTip.x - jawLeft.x) / jawSpan;

  // 1b. 3D Head Pitch Ratio: nose tip vertical position between eye center and chin (8)
  const eyeMidY = (pts[36].y + pts[39].y + pts[42].y + pts[45].y) / 4;
  const chinY = pts[8].y;
  const faceHeight = Math.max(1, chinY - eyeMidY);
  const pitchRatio = (noseTip.y - eyeMidY) / faceHeight;

  // 2. Mouth Aspect Ratio (MAR): inner lip opening (62-66) & outer lip (51-57) vs mouth width (48-54)
  const mouthWidth = Math.max(1, ptDist(pts[48], pts[54]));
  const innerLipOpen = ptDist(pts[62], pts[66]);
  const outerLipOpen = ptDist(pts[51], pts[57]);
  // Use inner opening primarily; blend small outer signal for low-res webcams
  const mouthOpenRatio = Math.max(innerLipOpen / mouthWidth, (outerLipOpen / mouthWidth) - 0.28);

  // 3. Eye Aspect Ratio (EAR)
  const leftEar = (ptDist(pts[37], pts[41]) + ptDist(pts[38], pts[40])) / (2 * Math.max(1, ptDist(pts[36], pts[39])));
  const rightEar = (ptDist(pts[43], pts[47]) + ptDist(pts[44], pts[46])) / (2 * Math.max(1, ptDist(pts[42], pts[45])));
  const eyeAspectRatio = (leftEar + rightEar) / 2;

  let wellPositioned = true;
  let guidance = 'Posisi wajah sudah pas';

  if (widthRatio < 0.17) {
    wellPositioned = false;
    guidance = 'Dekatkan wajah sedikit ke kamera';
  } else if (widthRatio > 0.78) {
    wellPositioned = false;
    guidance = 'Jauhkan wajah sedikit dari kamera';
  } else if (Math.abs(centerX - 0.5) > 0.25 || Math.abs(centerY - 0.5) > 0.26) {
    wellPositioned = false;
    guidance = 'Geser wajah ke tengah bingkai oval';
  }

  return {
    detected: true,
    wellPositioned,
    confidence,
    guidance,
    yawRatio,
    pitchRatio,
    mouthOpenRatio: Math.max(0, mouthOpenRatio),
    eyeAspectRatio,
  };
}

/**
 * Detects face and gives clear human instructions (distance & centering)
 * instead of confusing raw neural-network percentages.
 */
export async function detectFaceWithGuidance(
  videoEl: HTMLVideoElement
): Promise<FaceGuidanceResult> {
  if (!videoEl || videoEl.readyState < 2 || videoEl.videoWidth === 0) {
    return {
      detected: false,
      wellPositioned: false,
      confidence: 0,
      guidance: 'Arahkan wajah ke dalam bingkai oval',
    };
  }
  const faceapi = await loadDetectorModels();
  if (!faceapi) {
    return {
      detected: false,
      wellPositioned: false,
      confidence: 0,
      guidance: 'Menyiapkan verifikasi wajah...',
    };
  }

  const options = new faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.35 });
  const det = await faceapi.detectSingleFace(videoEl, options);
  if (!det) {
    return {
      detected: false,
      wellPositioned: false,
      confidence: 0,
      guidance: 'Posisikan wajah lurus di dalam bingkai oval',
    };
  }

  const vw = videoEl.videoWidth || 640;
  const vh = videoEl.videoHeight || 480;
  const box = det.box;
  const widthRatio = box.width / vw;
  const centerX = (box.x + box.width / 2) / vw;
  const centerY = (box.y + box.height / 2) / vh;
  const confidence = Math.round(det.score * 100);

  if (widthRatio < 0.17) {
    return {
      detected: true,
      wellPositioned: false,
      confidence,
      guidance: 'Dekatkan wajah sedikit ke kamera',
    };
  }
  if (widthRatio > 0.78) {
    return {
      detected: true,
      wellPositioned: false,
      confidence,
      guidance: 'Jauhkan wajah sedikit dari kamera',
    };
  }
  if (Math.abs(centerX - 0.5) > 0.24 || Math.abs(centerY - 0.5) > 0.25) {
    return {
      detected: true,
      wellPositioned: false,
      confidence,
      guidance: 'Geser wajah ke tengah bingkai oval',
    };
  }

  return {
    detected: true,
    wellPositioned: true,
    confidence,
    guidance: 'Wajah Terdeteksi Pas — Klik Tombol di Bawah!',
  };
}

export async function detectFaceOnly(
  videoEl: HTMLVideoElement
): Promise<{ detected: boolean; confidence: number }> {
  const res = await detectFaceWithGuidance(videoEl);
  return { detected: res.detected, confidence: res.confidence };
}

export async function extractFaceDescriptor(
  videoEl: HTMLVideoElement
): Promise<FaceExtractionResult> {
  if (!videoEl || videoEl.readyState < 2 || videoEl.videoWidth === 0) {
    return { detected: false, confidence: 0, descriptor: null };
  }
  const faceapi = await loadFaceModels();
  if (!faceapi) return { detected: false, confidence: 0, descriptor: null };

  const options = new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.35 });
  const result = await faceapi
    .detectSingleFace(videoEl, options)
    .withFaceLandmarks(true)
    .withFaceDescriptor();

  if (!result || !result.descriptor) {
    return { detected: false, confidence: 0, descriptor: null };
  }

  return {
    detected: true,
    confidence: Math.round(result.detection.score * 100),
    descriptor: Array.from(result.descriptor),
  };
}

export function captureWatermarkedSelfie(
  videoEl: HTMLVideoElement,
  tag = 'VERIFIKASI WAJAH'
): string {
  const canvas = document.createElement('canvas');
  const w = 360;
  const h = 270;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.save();
  ctx.scale(-1, 1);
  ctx.drawImage(videoEl, -w, 0, w, h);
  ctx.restore();

  const now = new Date();
  const stamp = now.toLocaleString('id-ID', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
  ctx.fillRect(0, h - 28, w, 28);
  ctx.fillStyle = '#34d399';
  ctx.font = 'bold 10px sans-serif';
  ctx.fillText(`KOPKAR AL-AZHAR BSD • ${tag}`, 10, h - 10);
  ctx.fillStyle = '#e2e8f0';
  ctx.textAlign = 'right';
  ctx.fillText(stamp, w - 10, h - 10);

  return canvas.toDataURL('image/jpeg', 0.78);
}
