import test from 'node:test';
import assert from 'node:assert/strict';
import { tts, stt, speakable, cleanHeard, VOICES, EL_TTS_MODELS } from '../public/shared/voicecloud.js';

/** A stand-in for fetch that records requests and answers from a list. */
function fakeFetch(answers) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    const a = answers.shift() || { status: 200 };
    return new Response(a.body ?? 'mp3', { status: a.status, headers: { 'content-type': a.type || 'audio/mpeg' } });
  };
  fn.calls = calls;
  return fn;
}

test('ElevenLabs speech uses the character voice, the key header and the turbo model', async () => {
  const f = fakeFetch([{ status: 200 }]);
  const r = await tts({ provider: 'elevenlabs', key: 'k', who: 'theo', text: 'Mira? *static* It is dark.', fetchFn: f });
  assert.equal(r.status, 200);
  const { url, init } = f.calls[0];
  assert.match(url, new RegExp(`/v1/text-to-speech/${VOICES.elevenlabs.theo.id}/stream`));
  assert.equal(init.headers['xi-api-key'], 'k');
  const body = JSON.parse(init.body);
  assert.equal(body.model_id, EL_TTS_MODELS[0]);
  assert.ok(!body.text.includes('*'));
});

test('an ElevenLabs model the account cannot use falls back to the next one', async () => {
  const f = fakeFetch([{ status: 422, body: '{"detail":{"message":"model not available"}}', type: 'application/json' }, { status: 200 }]);
  await tts({ provider: 'elevenlabs', key: 'k', who: 'mira', text: 'Hello.', fetchFn: f });
  assert.equal(f.calls.length, 2);
  assert.equal(JSON.parse(f.calls[1].init.body).model_id, EL_TTS_MODELS[1]);
});

test('a bad key is final and carries its status', async () => {
  const f = fakeFetch([{ status: 401, body: '{"detail":{"message":"invalid api key"}}', type: 'application/json' }]);
  await assert.rejects(tts({ provider: 'elevenlabs', key: 'bad', text: 'Hi.', fetchFn: f }), (e) => e.status === 401);
  assert.equal(f.calls.length, 1);
});

test('Fish Audio speech and transcription send the bearer key, model and voice', async () => {
  const f = fakeFetch([{ status: 200 }, { status: 200, body: '{"text":"Sun up, moon down."}', type: 'application/json' }]);
  await tts({ provider: 'fish', key: 'fk', who: 'elias', text: 'Is this thing on?', fetchFn: f });
  const a = f.calls[0];
  assert.equal(a.init.headers.authorization, 'Bearer fk');
  assert.equal(JSON.parse(a.init.body).reference_id, VOICES.fish.elias.id);
  const heard = await stt({ provider: 'fish', key: 'fk', audio: new Blob([new Uint8Array(44)], { type: 'audio/wav' }), lang: 'en-GB', fetchFn: f });
  assert.equal(heard, 'Sun up, moon down.');
  const form = f.calls[1].init.body;
  assert.equal(form.get('language'), 'en');
  assert.ok(form.getAll('keyterms').includes('Theo'));
});

test('ElevenLabs transcription uses Scribe with the game words as key terms', async () => {
  const f = fakeFetch([{ status: 200, body: '{"text":"(laughs) where are you"}', type: 'application/json' }]);
  const heard = await stt({ provider: 'elevenlabs', key: 'k', audio: new Blob([new Uint8Array(44)]), fetchFn: f });
  assert.equal(heard, 'where are you');
  const form = f.calls[0].init.body;
  assert.equal(form.get('model_id'), 'scribe_v3');
  assert.ok(form.getAll('keyterms').includes('fuse box'));
});

test('text is made speakable and transcripts are cleaned', () => {
  assert.equal(speakable(''), '');
  assert.equal(cleanHeard('<|en|> [music] hello   there'), 'hello there');
});
