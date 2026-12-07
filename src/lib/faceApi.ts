'use client';

let faceApiModule: any = null;
let modelsLoaded = false;
let loadingPromise: Promise<any> | null = null;

export async function loadFaceModels(): Promise<any> {
  if (typeof window === 'undefined') return null;
  if (modelsLoaded && faceApiModule) return faceApiModule;
  if (loadingPromise) return loadingPromise;

  loadingPromise = (async () => {
    const faceapi = await import('@vladmandic/face-api');
    const MODEL_URL = '/models';
    await Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
      faceapi.nets.faceLandmark68TinyNet.loadFromUri(MODEL_URL),
      faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL),
    ]);
    faceApiModule = faceapi;
    modelsLoaded = true;
    return faceapi;
  })();

  try {
    return await loadingPromise;
  } catch (err) {
    loadingPromise = null;
    throw err;
  }
}

export interface FaceExtractionResult {
  detected: boolean;
  confidence: number;
  descriptor: number[] | null;
}

export async function detectFaceOnly(videoEl: HTMLVideoElement): Promise<{ detected: boolean; confidence: number }> {
  const faceapi = await loadFaceModels();
  if (!faceapi || !videoEl || videoEl.readyState < 2) {
    return { detected: false, confidence: 0 };
  }
  const options = new faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.45 });
  const det = await faceapi.detectSingleFace(videoEl, options);
  if (!det) return { detected: false, confidence: 0 };
  return { detected: true, confidence: Math.round(det.score * 100) };
}

export async function extractFaceDescriptor(videoEl: HTMLVideoElement): Promise<FaceExtractionResult> {
  const faceapi = await loadFaceModels();
  if (!faceapi || !videoEl || videoEl.readyState < 2) {
    return { detected: false, confidence: 0, descriptor: null };
  }
  const options = new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.45 });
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

export function captureWatermarkedSelfie(videoEl: HTMLVideoElement, tag = 'e-KYC LIVE'): string {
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
