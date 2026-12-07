'use client';

let faceApiModule: any = null;
let detectorLoaded = false;
let allModelsLoaded = false;
let detectorPromise: Promise<any> | null = null;
let allModelsPromise: Promise<any> | null = null;

async function initFaceApiEngine(onProgress?: (msg: string) => void): Promise<any> {
  if (typeof window === 'undefined') return null;
  if (faceApiModule) return faceApiModule;

  onProgress?.('Memuat engine AI wajah...');
  const imported: any = await import('@vladmandic/face-api');
  const faceapi = imported?.nets ? imported : imported?.default || imported;

  if (!faceapi?.nets) {
    throw new Error('Modul AI wajah gagal dimuat di browser.');
  }

  // Safely initialize TensorFlow.js backend: prefer WebGL, fallback to CPU so it never hangs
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
        // Proceed with whatever default backend is active
      }
    }
  }

  faceApiModule = faceapi;
  return faceapi;
}

/**
 * Loads only the lightweight detector + 68-tiny landmarks (~270 KB)
 * so live face detection feedback works almost immediately.
 */
export async function loadDetectorModels(onProgress?: (msg: string) => void): Promise<any> {
  if (typeof window === 'undefined') return null;
  if (detectorLoaded && faceApiModule) return faceApiModule;
  if (detectorPromise) return detectorPromise;

  detectorPromise = (async () => {
    const faceapi = await initFaceApiEngine(onProgress);
    const MODEL_URL = '/models';
    onProgress?.('Memuat detektor wajah (1/2)...');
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
 * Loads all 3 models including the 128-dim FaceRecognitionNet (~6.4 MB).
 */
export async function loadFaceModels(onProgress?: (msg: string) => void): Promise<any> {
  if (typeof window === 'undefined') return null;
  if (allModelsLoaded && faceApiModule) return faceApiModule;
  if (allModelsPromise) return allModelsPromise;

  allModelsPromise = (async () => {
    const faceapi = await loadDetectorModels(onProgress);
    const MODEL_URL = '/models';
    onProgress?.('Memuat model biometrik 128-vektor (2/2)...');
    await faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL);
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

/**
 * Requests webcam stream with automatic fallback for laptop/mobile cameras.
 */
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
        width: { ideal: 640 },
        height: { ideal: 480 },
      },
      audio: false,
    });
  } catch (firstErr: any) {
    // Fallback to generic video: true for webcams that reject facingMode/resolution constraints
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

/**
 * Attaches stream to HTMLVideoElement and ensures frames are actually playing.
 */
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
    // Safety fallback so promise never hangs indefinitely
    setTimeout(done, 2500);
  });

  try {
    await videoEl.play();
  } catch {
    // Some browsers autoplay via autoPlay attribute even if play() rejects with AbortError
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
    return 'Kamera sedang digunakan oleh aplikasi atau tab browser lain. Tutup aplikasi/tab lain yang memakai kamera lalu klik Reset Kamera.';
  }
  return err?.message || 'Kamera tidak dapat diakses. Pastikan izin kamera pada browser sudah diaktifkan.';
}

export interface FaceExtractionResult {
  detected: boolean;
  confidence: number;
  descriptor: number[] | null;
}

export async function detectFaceOnly(
  videoEl: HTMLVideoElement
): Promise<{ detected: boolean; confidence: number }> {
  if (!videoEl || videoEl.readyState < 2 || videoEl.videoWidth === 0) {
    return { detected: false, confidence: 0 };
  }
  const faceapi = await loadDetectorModels();
  if (!faceapi) return { detected: false, confidence: 0 };

  const options = new faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.4 });
  const det = await faceapi.detectSingleFace(videoEl, options);
  if (!det) return { detected: false, confidence: 0 };
  return { detected: true, confidence: Math.round(det.score * 100) };
}

export async function extractFaceDescriptor(
  videoEl: HTMLVideoElement
): Promise<FaceExtractionResult> {
  if (!videoEl || videoEl.readyState < 2 || videoEl.videoWidth === 0) {
    return { detected: false, confidence: 0, descriptor: null };
  }
  const faceapi = await loadFaceModels();
  if (!faceapi) return { detected: false, confidence: 0, descriptor: null };

  const options = new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.4 });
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
  tag = 'e-KYC LIVE'
): string {
  const canvas = document.createElement('canvas');
  const w = 360;
  const h = 270;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Mirror horizontally like a natural selfie preview
  ctx.save();
  ctx.scale(-1, 1);
  ctx.drawImage(videoEl, -w, 0, w, h);
  ctx.restore();

  // Bottom security timestamp watermark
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
