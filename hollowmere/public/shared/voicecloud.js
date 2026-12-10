// Real voices and real ears, from ElevenLabs or Fish Audio. Shared by the Node server and the
// browser (for players who paste their own key), so both speak to the providers the same way.
//
//   tts(...)  text -> a streaming audio Response (MP3)
//   stt(...)  recorded speech -> text
//
// Every character has a recorded human voice, not a synthetic system one. The defaults below can
// be swapped with HOLLOWMERE_VOICE_MIRA / _THEO / _ELIAS on the server.

export const PROVIDERS = ['elevenlabs', 'fish'];

export const VOICES = {
  elevenlabs: {
    // Default ElevenLabs voices, each a real actor. Mira: a warm, expressive young woman.
    // Theo: a relaxed, friendly young man. Elias: an older American man, gentle and slow.
    mira: { id: 'cgSgspJ2msm6clMCkdW9', gender: 'female', age: 'young' },
    theo: { id: 'bIHbv24MWmeRgasZH58o', gender: 'male', age: 'young' },
    elias: { id: 'pqHfZKP75CvOlQylNhV4', gender: 'male', age: 'old' },
  },
  fish: {
    mira: { id: '933563129e564b19a115bedd57b7406a', gender: 'female', age: 'young' }, // soft, sincere, conversational
    theo: { id: '1d52151a55eb4878a997bd06e816b5f6', gender: 'male', age: 'young' }, // calm, clear storyteller
    elias: { id: 'f8dfe9c83081432386f143e2fe9767ef', gender: 'male', age: 'old' }, // old, raspy, calm
  },
};

// How each character sounds: Mira steady, Theo a touch quicker, Elias slow and warm.
const STYLE = {
  mira: { stability: 0.42, similarity_boost: 0.8, style: 0.25, speed: 1.0 },
  theo: { stability: 0.38, similarity_boost: 0.8, style: 0.3, speed: 1.04 },
  elias: { stability: 0.55, similarity_boost: 0.85, style: 0.2, speed: 0.92 },
};

// Newest real-time model first; if an account cannot use it, the next one.
export const EL_TTS_MODELS = ['eleven_v4_turbo', 'eleven_flash_v2_5'];
export const EL_STT_MODEL = 'scribe_v3';
export const FISH_TTS_MODEL = 's3-pro';
export const FISH_STT_MODEL = 'transcribe-2-pro';

// Words the game uses a lot, so speech recognition spells them right ("sun up", not "son up").
export const KEYTERMS = ['Mira', 'Theo', 'Elias', 'Rose', 'Hollowmere', 'sun', 'moon', 'star', 'diamond', 'triangle', 'up', 'down', 'fuse', 'fuse box', 'lever', 'glyph', 'chalkboard', 'organ', 'pipe', 'valve', 'gauge', 'red', 'blue', 'green', 'boiler', 'Resonator', 'conservatory', 'library', 'study', 'cellar', 'notes', 'countdown'];

/** One spoken line, cleaned for a voice: no curly quotes, stage dashes or shouting caps. */
export function speakable(text) {
  return String(text || '')
    // Stage directions (*static*, [sighs]) are not words to say.
    .replace(/\*[^*]{0,40}\*|\[[^\]]{0,40}\]/g, ' ')
    .replace(/[*_#]/g, '')
    .replace(/[“”"]/g, '')
    .replace(/[‘’]/g, "'")
    .replace(/…/g, '...')
    .replace(/\s+—\s+|—/g, ', ')
    .replace(/\b(UP|DOWN)\b/g, (m) => m.toLowerCase())
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 600);
}

function voiceFor(provider, who, overrides = {}) {
  const v = VOICES[provider][who] || VOICES[provider].mira;
  return overrides[who] || v.id;
}

/**
 * Text to speech. Returns a fetch Response whose body is MP3 audio, streaming as it is made.
 * Throws an Error with .status on failure. `base` overrides the provider's address (tests).
 */
export async function tts({ provider, key, who = 'mira', text, prev = '', voices = {}, model, base, signal, fetchFn = fetch }) {
  const line = speakable(text);
  if (!line) throw Object.assign(new Error('empty'), { status: 400 });
  if (provider === 'fish') {
    const r = await fetchFn(`${base || 'https://api.fish.audio'}/v1/tts`, {
      method: 'POST',
      signal,
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', model: model || FISH_TTS_MODEL },
      body: JSON.stringify({ text: line, reference_id: voiceFor('fish', who, voices), format: 'mp3', mp3_bitrate: 128, latency: 'balanced', normalize: true, prosody: { speed: STYLE[who]?.speed || 1 } }),
    });
    if (!r.ok) throw await fail(r, 'Fish Audio');
    return r;
  }
  // ElevenLabs
  const models = model ? [model] : EL_TTS_MODELS;
  let last;
  for (const m of models) {
    const r = await fetchFn(`${base || 'https://api.elevenlabs.io'}/v1/text-to-speech/${encodeURIComponent(voiceFor('elevenlabs', who, voices))}/stream?output_format=mp3_44100_128`, {
      method: 'POST',
      signal,
      headers: { 'xi-api-key': key, 'content-type': 'application/json', accept: 'audio/mpeg' },
      body: JSON.stringify({ text: line, model_id: m, voice_settings: { ...STYLE[who], use_speaker_boost: true }, ...(prev ? { previous_text: speakable(prev).slice(-300) } : {}) }),
    });
    if (r.ok) return r;
    last = await fail(r, 'ElevenLabs');
    // A model this account cannot use: try the next one. Anything else is final.
    if (!(r.status === 400 || r.status === 422 || r.status === 404) || /voice/i.test(last.message)) break;
  }
  throw last;
}

/**
 * Speech to text. `audio` is a Blob (browser) or a Blob made from a Buffer (Node).
 * Returns the words, or '' when nothing was said.
 */
export async function stt({ provider, key, audio, lang = '', base, signal, fetchFn = fetch }) {
  const form = new FormData();
  if (provider === 'fish') {
    form.append('audio', audio, 'speech.wav');
    if (lang) form.append('language', lang.slice(0, 2).toLowerCase());
    form.append('ignore_timestamps', 'true');
    form.append('tag_audio_events', 'false');
    form.append('verbatim', 'false');
    for (const k of KEYTERMS) form.append('keyterms', k);
    const r = await fetchFn(`${base || 'https://api.fish.audio'}/v1/asr`, { method: 'POST', signal, headers: { authorization: `Bearer ${key}`, model: FISH_STT_MODEL }, body: form });
    if (!r.ok) throw await fail(r, 'Fish Audio');
    const j = await r.json();
    return cleanHeard(j.text);
  }
  form.append('model_id', EL_STT_MODEL);
  form.append('file', audio, 'speech.wav');
  if (lang) form.append('language_code', lang.slice(0, 2).toLowerCase());
  form.append('tag_audio_events', 'false');
  form.append('no_verbatim', 'true');
  for (const k of KEYTERMS) form.append('keyterms', k);
  const r = await fetchFn(`${base || 'https://api.elevenlabs.io'}/v1/speech-to-text`, { method: 'POST', signal, headers: { 'xi-api-key': key }, body: form });
  if (!r.ok) throw await fail(r, 'ElevenLabs');
  const j = await r.json();
  return cleanHeard(j.text);
}

/** Transcripts can carry speaker marks or bracketed sound cues: keep the words. */
export function cleanHeard(t) {
  return String(t || '')
    .replace(/<\|[^|]*\|>/g, ' ')
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 400);
}

async function fail(r, who) {
  let detail = '';
  try {
    const t = await r.text();
    try {
      const j = JSON.parse(t);
      detail = j?.detail?.message || j?.message || (typeof j?.detail === 'string' ? j.detail : '') || t;
    } catch {
      detail = t;
    }
  } catch {}
  return Object.assign(new Error(`${who} ${r.status}: ${String(detail).slice(0, 200)}`), { status: r.status });
}
