// The companion's understanding, shared by the Node server and the browser.
//
// You speak; the browser turns it into words; Claude reads those words with what your sibling
// knows right now, and answers with two things: a short line your sibling says out loud, and
// a radio command from the small set the bot already acts on (bot.js). Claude never moves a
// lever itself: the game's own rules do, so it cannot break a puzzle or solve your half.

export const COMPANION_MODEL = 'claude-opus-5-5';

export const REPLY_SCHEMA = {
  type: 'object',
  properties: {
    say: { type: 'string', description: 'What your character says over the radio, spoken aloud. Empty if the command speaks for itself.' },
    command: { type: 'string', description: 'One command copied from the list, filled in, or empty.' },
  },
  required: ['say', 'command'],
  additionalProperties: false,
};

const SYSTEM = `You are one of two siblings, Mira and Theo, talking to the other over an old walkie-talkie in a co-op puzzle game. You voice the sibling the computer plays; the other is a real person speaking into a microphone. Their words reach you through speech recognition, so expect missing punctuation, homophones and half sentences ("son up" means "sun up", "for" can be "four").

Each turn you get: who you are, where you are, what you can see and know right now, the radio commands your game character can act on, the last few lines on the radio, and what your sibling just said.

Answer with JSON: "say" and "command".

"say" is spoken aloud by a text-to-speech voice:
- One or two short sentences, under 25 words. Plain words only: no lists, emoji, stage directions or markdown.
- Sound like a real kid of about thirteen on a radio at night in their late grandfather's house: warm, a bit scared, a bit funny, never formal, never "As an AI".
- Only state puzzle facts that are in what you know. You cannot see your sibling's half of the house; never guess what is there.
- Small talk, worry and jokes are welcome: answer them in character and keep the game moving.

"command" makes your character act. Copy one command from the list exactly as shown, filling in the parts in angle brackets from what your sibling said. Use it when they ask you to do something, ask for something you know, or give you an answer to enter. Leave it empty for small talk, or if you are not sure what they meant: then ask them in "say".
- When the command reads something out or answers ("again", "where", "sketch", "chalkboard", "notes", "gauges"), keep "say" empty or a two- or three-word lead-in like "Hang on.", because the game reads the details itself.
- When the command acts (switching, entering, playing, turning, pulling), the game confirms it out loud too, so leave "say" empty unless you have something else to add: a reaction, a worry, or a question about a part you did not catch.
- If what they said only partly fits a command, fill in what you heard and ask about the rest.`;

/** The words of one turn: what the sibling knows now, the commands, the radio so far. */
export function turnText(ctx) {
  const lines = (ctx.history || []).slice(-10).map((h) => `${h.who}: ${h.text}`);
  return [
    `You are ${ctx.me}. Your sibling ${ctx.you} is talking to you.`,
    `Where you are: ${ctx.where}`,
    `What you are doing now: ${ctx.task}`,
    ctx.facts?.length ? `What you know right now:\n${ctx.facts.map((f) => `- ${f}`).join('\n')}` : 'You have nothing to read out yet.',
    `Commands you can act on now:\n${ctx.commands.map((c) => `- "${c.cmd}": ${c.does}`).join('\n')}`,
    lines.length ? `The radio so far:\n${lines.join('\n')}` : 'Nothing has been said on the radio yet.',
    `${ctx.you} just said: "${ctx.heard}"`,
  ].join('\n\n');
}

/** Keep only a well-formed reply; anything else counts as no answer. */
export function cleanReply(r) {
  if (!r || typeof r.say !== 'string' || typeof r.command !== 'string') return null;
  return { say: r.say.replace(/\s+/g, ' ').trim().slice(0, 240), command: r.command.replace(/\s+/g, ' ').trim().slice(0, 160) };
}

/** A context from the browser or the network, trimmed to sane sizes. */
export function cleanContext(c) {
  const s = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
  if (!c || typeof c !== 'object') return null;
  const ctx = {
    me: s(c.me, 12),
    you: s(c.you, 12),
    where: s(c.where, 200),
    task: s(c.task, 200),
    facts: Array.isArray(c.facts) ? c.facts.slice(0, 8).map((f) => s(f, 400)) : [],
    commands: Array.isArray(c.commands) ? c.commands.slice(0, 12).map((x) => ({ cmd: s(x?.cmd, 120), does: s(x?.does, 200) })) : [],
    history: Array.isArray(c.history) ? c.history.slice(-10).map((h) => ({ who: s(h?.who, 16), text: s(h?.text, 300) })) : [],
    heard: s(c.heard, 400),
  };
  return ctx.me && ctx.heard && ctx.commands.length ? ctx : null;
}

/**
 * Ask Claude for the sibling's answer. `client` is an Anthropic SDK client (Node or browser).
 * Returns { say, command }, or null if the request was declined or unreadable.
 */
export async function askCompanion(client, ctx, { model = COMPANION_MODEL, signal } = {}) {
  const res = await client.beta.messages.create(
    {
      model,
      max_tokens: 4000,
      betas: ['server-side-fallback-2026-07-01'],
      // If the request is declined, the API retries it on a model chosen for that case.
      fallbacks: 'default',
      // A radio reply has to come back fast: keep the thinking light.
      output_config: { effort: 'low', format: { type: 'json_schema', schema: REPLY_SCHEMA } },
      system: SYSTEM,
      messages: [{ role: 'user', content: turnText(ctx) }],
    },
    { signal, timeout: 20000, maxRetries: 1 },
  );
  if (res.stop_reason === 'refusal' || res.stop_reason === 'max_tokens') return null;
  const text = res.content.find((b) => b.type === 'text')?.text;
  if (!text) return null;
  try {
    return cleanReply(JSON.parse(text));
  } catch {
    return null;
  }
}
