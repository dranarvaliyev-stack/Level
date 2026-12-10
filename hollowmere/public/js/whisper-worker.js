// Whisper speech recognition in a worker (see LocalWhisper in mic.js). The library and the
// model come from public CDNs the first time, then from the browser's cache.

const LIB = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.web.js';
const MODEL = 'onnx-community/whisper-base.en';

let asr = null;

self.onmessage = async (e) => {
  const m = e.data;
  if (m.type === 'load') {
    try {
      const { pipeline, env } = await import(LIB);
      env.allowLocalModels = false;
      const progress = (p) => {
        if (p.status === 'progress' && p.total) self.postMessage({ type: 'progress', progress: { file: p.file, loaded: p.loaded, total: p.total } });
      };
      const device = self.navigator?.gpu ? 'webgpu' : 'wasm';
      try {
        asr = await pipeline('automatic-speech-recognition', MODEL, { dtype: device === 'webgpu' ? 'fp32' : 'q8', device, progress_callback: progress });
      } catch {
        asr = await pipeline('automatic-speech-recognition', MODEL, { dtype: 'q8', device: 'wasm', progress_callback: progress });
      }
      self.postMessage({ type: 'ready' });
    } catch (err) {
      self.postMessage({ type: 'error', message: String(err?.message || err) });
    }
    return;
  }
  if (m.type === 'hear') {
    try {
      const out = await asr(m.pcm, { language: 'english', task: 'transcribe' }).catch(() => asr(m.pcm));
      self.postMessage({ type: 'text', id: m.id, text: String(out?.text || '').trim() });
    } catch (err) {
      self.postMessage({ type: 'error', id: m.id, message: String(err?.message || err) });
    }
  }
};
