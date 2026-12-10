import test from 'node:test';
import assert from 'node:assert/strict';
import { askCompanion, cleanContext, cleanReply, sayStreamer, turnText, REPLY_SCHEMA } from '../public/shared/companion.js';

const ctx = {
  me: 'Theo',
  you: 'Mira',
  where: 'In the store room, at the fuse box.',
  task: 'At the fuse box.',
  facts: ['Your fuse box symbols, left to right: sun, moon, star, diamond, triangle.'],
  commands: [{ cmd: 'sketch', does: 'read the box order' }],
  history: [{ who: 'Theo', text: 'Mira? You there?' }],
  heard: 'son up and the moon one down',
};

/** A stand-in for the SDK client that records the request and answers with `reply`. */
function fakeClient(reply, extra = {}) {
  const calls = [];
  return {
    calls,
    beta: {
      messages: {
        create: async (body, opts) => {
          calls.push({ body, opts });
          return { stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: JSON.stringify(reply) }], ...extra };
        },
      },
    },
  };
}

test('the request asks for the reply schema, low effort, with fallbacks', async () => {
  const c = fakeClient({ say: 'On it.', commands: ['sun up, moon down'] });
  const r = await askCompanion(c, ctx);
  assert.deepEqual(r, { say: 'On it.', commands: ['sun up, moon down'] });
  const { body } = c.calls[0];
  assert.equal(body.output_config.effort, 'low');
  assert.deepEqual(body.output_config.format, { type: 'json_schema', schema: REPLY_SCHEMA });
  assert.equal(body.fallbacks, 'default');
  assert.ok(body.betas.includes('server-side-fallback-2026-07-01'));
  assert.match(body.messages[0].content, /Mira just said: "son up and the moon one down"/);
  assert.match(body.messages[0].content, /- "sketch": read the box order/);
});

test('a declined or unreadable answer is no answer', async () => {
  assert.equal(await askCompanion(fakeClient({}, { stop_reason: 'refusal' }), ctx), null);
  const bad = fakeClient(null);
  bad.beta.messages.create = async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'not json' }] });
  assert.equal(await askCompanion(bad, ctx), null);
  assert.equal(cleanReply({ say: 1 }), null);
});

test('contexts are trimmed and incomplete ones refused', () => {
  assert.equal(cleanContext({ me: 'Theo' }), null);
  const long = cleanContext({ ...ctx, heard: 'x'.repeat(5000), history: Array(40).fill({ who: 'Mira', text: 'hi' }) });
  assert.equal(long.heard.length, 500);
  assert.equal(long.history.length, 24);
  assert.ok(turnText(long).includes('The radio so far'));
});

test('an older single "command" still counts, and commands are capped', () => {
  assert.deepEqual(cleanReply({ say: 'Okay.', command: 'where' }), { say: 'Okay.', commands: ['where'] });
  assert.equal(cleanReply({ say: 'Okay.', commands: ['a', 'b', 'c', 'd', 'e', 'f'] }).commands.length, 4);
  assert.deepEqual(cleanReply({ say: 'Just chatting.', commands: [] }), { say: 'Just chatting.', commands: [] });
});

test('sentences of "say" come out while the JSON is still being written', () => {
  const got = [];
  const st = sayStreamer((t) => got.push(t));
  const json = JSON.stringify({ say: 'He built this house. Did you know "Rose" planted the garden? Anyway, hi', commands: [] });
  for (let i = 1; i <= json.length; i += 7) st.push(json.slice(0, i));
  st.push(json);
  st.end();
  assert.deepEqual(got, ['He built this house.', 'Did you know "Rose" planted the garden?', 'Anyway, hi']);
});

test('with onSay the reply is streamed and spoken sentence by sentence', async () => {
  const reply = JSON.stringify({ say: 'I hear you. The fuse box is in front of me.', commands: ['where'] });
  const said = [];
  const client = {
    beta: {
      messages: {
        stream: (body) => {
          assert.equal(body.output_config.effort, 'low');
          const handlers = {};
          const s = {
            on: (ev, fn) => ((handlers[ev] = fn), s),
            finalMessage: async () => {
              for (let i = 0; i < reply.length; i += 5) handlers.text?.(reply.slice(i, i + 5));
              return { stop_reason: 'end_turn', content: [{ type: 'text', text: reply }] };
            },
            abort() {},
          };
          return s;
        },
      },
    },
  };
  const r = await askCompanion(client, ctx, { onSay: (t) => said.push(t) });
  assert.deepEqual(r, { say: 'I hear you. The fuse box is in front of me.', commands: ['where'] });
  assert.deepEqual(said, ['I hear you.', 'The fuse box is in front of me.']);
});
