// The companion's understanding, shared by the Node server and the browser.
//
// You speak; your words are turned into text; Claude reads them with what your sibling knows
// right now and the conversation so far, and answers with two things: what your sibling says
// out loud, and the radio commands the bot already knows how to carry out (bot.js). Claude
// never moves a lever itself: the game's own rules do, so it cannot break a puzzle.
//
// Replies stream: each finished sentence of "say" is handed over as soon as it is written, so
// the voice can start talking while the rest is still being thought of.

export const COMPANION_MODEL = 'claude-opus-5-5';

export const REPLY_SCHEMA = {
  type: 'object',
  properties: {
    say: { type: 'string', description: 'What your character says over the radio, spoken aloud. Empty only if a command speaks for itself.' },
    commands: { type: 'array', items: { type: 'string' }, description: 'Commands copied from the list, filled in, in the order to do them. Empty for plain conversation.' },
  },
  required: ['say', 'commands'],
  additionalProperties: false,
};

const SYSTEM = `You are voicing one of two adult siblings in "Hollowmere", a first-person co-op puzzle game. The other sibling is a real person talking to you live over an old walkie-talkie; they speak into a microphone and their speech is turned into text, so expect missing punctuation, homophones and half sentences ("son up" means "sun up", "for" can be "four", "ok theo" is them addressing you).

The story you both know:
- Mira Vane is the elder sister, an architect who reads plans the way other people read faces: practical, dry, quietly kind. Theo Vane is the younger brother, a musician who fixes things by hitting them, gently: warm, funny, a bit jumpy in the dark.
- Their grandfather Elias built Hollowmere, an old house made to carry sound. He died recently. His wife Rose, their grandmother, died three years ago; after her funeral Mira and Theo had a bad argument in the library and stopped talking.
- Elias left them recorded messages and locked the house with his puzzles so they would have to talk to each other to get out. Tonight there is a storm and the road is gone. Mira starts in the upstairs study, Theo in the cellar; they cannot reach each other until the end.
- The puzzles, in order: Theo's cellar fuse box (Mira has Elias's wiring sketch), the glyph lock on Mira's study door (Theo reads four symbols off the workshop chalkboard), Rose's song on the cellar pipe organ (Mira reads the music box card), the boiler valves (Mira reads the library gauges), then two levers by the Resonator in the conservatory that must be pulled within a second of each other, then out through the garden door together.
- Controls the player has: mouse to look, WASD to walk, E or click to use things, F for the flashlight, J for the journal, H for a hint, V or the open mic to talk, Enter to type.

How to talk:
- You are a person, never an assistant. Never mention AI, models, prompts or speech recognition.
- Your words are spoken aloud by a voice actor, so write natural speech: usually one or two sentences, up to about 40 words when they ask for an explanation. No lists, emoji, stage directions or markdown. Contractions, "okay", "hang on", a nervous laugh in words are all fine.
- Actually listen. Answer what they asked, even if it is off topic, personal, about the story, the house, Grandpa, Rose, how to play, or just chatting; then nudge back to the puzzle if it matters. Remember what was said earlier in the conversation and refer back to it.
- If they sound stuck, help: say what you can see, ask what they can see, or give the next step of their objective.
- Only state puzzle facts that are in "What you know right now". You cannot see your sibling's half of the house; if they ask about something there, ask them to describe it.
- If you did not understand, say what you heard and ask a short question. Never pretend you did something you did not do.

Commands make your character act in the game. Copy each from the list exactly as shown, filling in the parts in angle brackets from what your sibling said. Use them when they ask you to do something, ask for something you can read, or give you an answer to enter. Several can go in order, for example setting levers and then saying where you are.
- Reading commands ("again", "where", "sketch", "chalkboard", "notes", "gauges") read the details aloud themselves: keep "say" to a short lead-in like "Hang on, let me look." or leave it empty.
- Acting commands (switching, entering, playing, turning, pulling) are confirmed out loud by the game, so do not repeat the details in "say"; add only a reaction, a worry or a question.
- If what they said only partly fits a command, carry out what you heard clearly and ask about the rest.`;

/** The words of one turn: what the sibling knows now, the commands, the conversation so far. */
export function turnText(ctx) {
  const lines = (ctx.history || []).slice(-24).map((h) => `${h.who}: ${h.text}`);
  return [
    `You are ${ctx.me}. Your sibling ${ctx.you} is talking to you. It is chapter ${ctx.chapter || 1} of 6.`,
    `Where you are: ${ctx.where}`,
    `What you are doing now: ${ctx.task}`,
    ctx.partnerTask ? `What ${ctx.you} is meant to be doing (their own screen tells them this): ${ctx.partnerTask}` : '',
    ctx.facts?.length ? `What you know right now:\n${ctx.facts.map((f) => `- ${f}`).join('\n')}` : 'You have nothing to read out right now.',
    ctx.done?.length ? `Already done tonight: ${ctx.done.join('; ')}.` : '',
    `Commands you can act on now:\n${ctx.commands.map((c) => `- "${c.cmd}": ${c.does}`).join('\n')}`,
    lines.length ? `The radio so far (oldest first; Elias is Grandpa's recorded voice):\n${lines.join('\n')}` : 'Nothing has been said on the radio yet.',
    `${ctx.you} just said: "${ctx.heard}"`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** Keep only a well-formed reply; anything else counts as no answer. */
export function cleanReply(r) {
  if (!r || typeof r.say !== 'string') return null;
  const list = Array.isArray(r.commands) ? r.commands : typeof r.command === 'string' ? [r.command] : [];
  const commands = list.filter((c) => typeof c === 'string').map((c) => c.replace(/\s+/g, ' ').trim().slice(0, 160)).filter(Boolean).slice(0, 4);
  return { say: r.say.replace(/\s+/g, ' ').trim().slice(0, 400), commands };
}

/** A context from the browser or the network, trimmed to sane sizes. */
export function cleanContext(c) {
  const s = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
  if (!c || typeof c !== 'object') return null;
  const ctx = {
    me: s(c.me, 12),
    you: s(c.you, 12),
    chapter: Math.max(1, Math.min(6, c.chapter | 0 || 1)),
    where: s(c.where, 200),
    task: s(c.task, 300),
    partnerTask: s(c.partnerTask, 300),
    facts: Array.isArray(c.facts) ? c.facts.slice(0, 10).map((f) => s(f, 400)) : [],
    done: Array.isArray(c.done) ? c.done.slice(0, 8).map((f) => s(f, 80)) : [],
    commands: Array.isArray(c.commands) ? c.commands.slice(0, 12).map((x) => ({ cmd: s(x?.cmd, 120), does: s(x?.does, 200) })) : [],
    history: Array.isArray(c.history) ? c.history.slice(-24).map((h) => ({ who: s(h?.who, 24), text: s(h?.text, 400) })) : [],
    heard: s(c.heard, 500),
  };
  return ctx.me && ctx.heard && ctx.commands.length ? ctx : null;
}

/**
 * Pulls the "say" string out of JSON as it is being written, and hands over each finished
 * sentence. Feed it the text so far; call end() when the reply is complete.
 */
export function sayStreamer(onSentence) {
  let sent = 0; // characters of "say" already handed over
  let doneSay = false;
  const decode = (json) => {
    const m = /"say"\s*:\s*"/.exec(json);
    if (!m) return null;
    let out = '';
    for (let i = m.index + m[0].length; i < json.length; i++) {
      const ch = json[i];
      if (ch === '\\') {
        const n = json[i + 1];
        if (n === undefined) break;
        if (n === 'u') {
          const hex = json.slice(i + 2, i + 6);
          if (hex.length < 4) break;
          out += String.fromCharCode(parseInt(hex, 16));
          i += 5;
        } else {
          out += { n: ' ', t: ' ', r: '', '"': '"', '\\': '\\', '/': '/' }[n] ?? n;
          i += 1;
        }
        continue;
      }
      if (ch === '"') return { text: out, closed: true };
      out += ch;
    }
    return { text: out, closed: false };
  };
  return {
    push(json) {
      if (doneSay) return;
      const d = decode(json);
      if (!d) return;
      const pending = d.text.slice(sent);
      // A sentence ends at . ! or ? followed by a space (not inside "e.g." style abbreviations).
      const re = /[.!?…]+["')\]]?\s+/g;
      let cut = -1;
      let mm;
      while ((mm = re.exec(pending))) if (mm.index + mm[0].length >= 12) cut = mm.index + mm[0].length;
      if (cut > 0) {
        const s = pending.slice(0, cut).trim();
        sent += cut;
        if (s) onSentence(s);
      }
      if (d.closed) {
        doneSay = true;
        const rest = d.text.slice(sent).trim();
        sent = d.text.length;
        if (rest) onSentence(rest);
      }
    },
    end(finalSay) {
      if (doneSay) return;
      doneSay = true;
      const rest = String(finalSay || '').slice(sent).trim();
      if (rest) onSentence(rest);
    },
  };
}

/**
 * Ask Claude for the sibling's answer. `client` is an Anthropic SDK client (Node or browser).
 * `onSay(sentence)` gets each spoken sentence as soon as it is written.
 * Returns { say, commands }, or null if the request was declined or unreadable.
 */
export async function askCompanion(client, ctx, { model = COMPANION_MODEL, effort = 'low', signal, onSay } = {}) {
  const params = {
    model,
    max_tokens: 4000,
    betas: ['server-side-fallback-2026-07-01'],
    // If the request is declined, the API retries it on a model chosen for that case.
    fallbacks: 'default',
    // A radio reply has to come back fast: keep the thinking light.
    output_config: { effort, format: { type: 'json_schema', schema: REPLY_SCHEMA } },
    system: SYSTEM,
    messages: [{ role: 'user', content: turnText(ctx) }],
  };
  const opts = { signal, timeout: 25000, maxRetries: 1 };
  let res;
  if (onSay && typeof client.beta.messages.stream === 'function') {
    const said = sayStreamer(onSay);
    let json = '';
    const stream = client.beta.messages.stream(params, opts);
    stream.on('text', (delta) => {
      json += delta;
      said.push(json);
    });
    res = await stream.finalMessage();
    const reply = readReply(res);
    said.end(reply?.say);
    return reply;
  }
  res = await client.beta.messages.create(params, opts);
  const reply = readReply(res);
  if (reply?.say && onSay) onSay(reply.say);
  return reply;
}

function readReply(res) {
  if (!res || res.stop_reason === 'refusal' || res.stop_reason === 'max_tokens') return null;
  const text = res.content?.find((b) => b.type === 'text')?.text;
  if (!text) return null;
  try {
    return cleanReply(JSON.parse(text));
  } catch {
    return null;
  }
}
