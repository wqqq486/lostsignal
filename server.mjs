import http from 'node:http';
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const DATA = path.join(ROOT, 'data');
const PORT = Number(process.env.PORT || 3000);
const BASE_URL = (process.env.PUBLIC_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
const AUTH_TOKEN = process.env.TWILIO_AUTH_TOKEN || '';
const OPENAI_KEY = process.env.OPENAI_API_KEY || '';
const MODEL = process.env.OPENAI_MODEL || 'gpt-4o-mini';
const jsonHeaders = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
const RATE_WINDOW = 10 * 60 * 1000;
const sessions = new Map();
const outboundRates = new Map();
let appSecret = process.env.APP_SECRET || '';
let saveChain = Promise.resolve();

await mkdir(DATA, { recursive: true });
if (!appSecret) {
  try { appSecret = (await readFile(path.join(DATA, '.app-secret'), 'utf8')).trim(); }
  catch {
    appSecret = randomBytes(32).toString('hex');
    await writeFile(path.join(DATA, '.app-secret'), appSecret, { mode: 0o600 });
  }
}
try {
  const saved = JSON.parse(await readFile(path.join(DATA, 'sessions.json'), 'utf8'));
  const now = Date.now();
  for (const [key, session] of Object.entries(saved)) if (session.expiresAt > now) sessions.set(key, session);
} catch { /* First start has no saved calls. */ }

function reply(res, status, data) {
  res.writeHead(status, jsonHeaders);
  res.end(JSON.stringify(data));
}

function twiml(res, xml) {
  res.writeHead(200, { 'content-type': 'text/xml; charset=utf-8', 'cache-control': 'no-store' });
  res.end(`<?xml version="1.0" encoding="UTF-8"?><Response>${xml}</Response>`);
}

function xmlEscape(text) {
  return String(text).replace(/[<>&'\"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]);
}

function hashCaller(number) {
  return createHmac('sha256', appSecret).update(String(number)).digest('hex');
}

function freshSession() {
  return { calls: 0, phase: 'awaiting_signal', secret: '', trust: 0, intrusion: false, createdAt: Date.now(), expiresAt: Date.now() + 72 * 60 * 60 * 1000 };
}

function getSession(key) {
  let state = sessions.get(key);
  if (!state || state.expiresAt <= Date.now()) {
    state = freshSession();
    sessions.set(key, state);
  }
  return state;
}

function saveSessions() {
  const data = Object.fromEntries([...sessions.entries()].filter(([, v]) => v.expiresAt > Date.now()));
  saveChain = saveChain.then(async () => {
    const target = path.join(DATA, 'sessions.json');
    const temp = `${target}.${randomUUID()}.tmp`;
    await writeFile(temp, JSON.stringify(data), { mode: 0o600 });
    await rename(temp, target);
  }).catch(error => console.error('Could not persist story state:', error.message));
  return saveChain;
}

function twilioSignature(url, params = {}) {
  let payload = url;
  for (const key of Object.keys(params).sort()) {
    const value = params[key];
    if (Array.isArray(value)) for (const item of value.sort()) payload += key + item;
    else payload += key + String(value);
  }
  return createHmac('sha1', AUTH_TOKEN).update(payload).digest('base64');
}

function validSignature(signature, candidates, params = {}) {
  if (!AUTH_TOKEN) return process.env.NODE_ENV !== 'production';
  if (!signature) return false;
  const supplied = Buffer.from(signature);
  return candidates.some(url => {
    const expected = Buffer.from(twilioSignature(url, params));
    return supplied.length === expected.length && timingSafeEqual(supplied, expected);
  });
}

async function readBody(req, limit = 16_384) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error('Request body too large.'), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function bodyParams(req) {
  const raw = await readBody(req);
  return Object.fromEntries(new URLSearchParams(raw).entries());
}

async function bodyJson(req) {
  const raw = await readBody(req, 32_768);
  try { return JSON.parse(raw || '{}'); }
  catch { throw Object.assign(new Error('Send a valid JSON request.'), { status: 400 }); }
}

function normalize(text) {
  return String(text || '').toLocaleLowerCase('en-US').replace(/[^a-z0-9]+/g, ' ').trim();
}

function storyTurn(state, rawText, callCount = state.calls || 1) {
  const text = String(rawText || '').trim().slice(0, 500);
  const n = normalize(text);
  const secret = normalize(state.secret);
  const opening = callCount < 2;

  if (state.phase === 'awaiting_signal') {
    if (text.length < 2) return { reply: 'A word, anything. Something we can use to find each other in the noise.' };
    state.secret = text.slice(0, 60);
    state.phase = 'signal_leaked';
    return {
      reply: `Got it. I have your signal. Wait. I just heard it come back through the hatch in my own voice. That isn't an echo. If the line cuts, call me again. On the next call, don't repeat it. Ask me what you told me before the signal went quiet.`,
      mode: 'recorded-signal'
    };
  }

  if (opening) {
    if (secret && n.includes(secret) && secret.length >= 2) {
      state.intrusion = true;
      return { reply: `No. It said the same thing. You just gave it the signal again. Please, tell me how our last call ended.` };
    }
    if (/who (chose|picked|made|said|gave)|who was (it|the)|what (did i|was the last|were the last)|how (did|was) (the call|we|it)|before (the line|we disconnected|it went quiet)|what did you ask|what did i tell|last call|remember|remembered/.test(n)) {
      state.trust += 1;
      return { reply: `You gave me the signal yourself. I heard you, I saved it, and then the voice outside said it back. That is how I know the thing at the hatch is listening through this line. One more thing, then tell me what to do.` };
    }
    if (/knock|tap|twice|two times/.test(n)) {
      state.trust += 1;
      return { reply: `Two knocks. I heard them. Only the inside panel has a double-tap relay, so that was you reaching me, not it. I can try to cycle the outer hatch if you tell me to.` };
    }
    if (/do not|don't|never|keep (it|the hatch) (closed|shut)|stay (inside|put)|wait|hold position|no opening/.test(n)) {
      state.trust += 1;
      return { reply: `Understood. Hatch stays sealed. I'm cutting the external microphone now. I hate leaving you on the other side of this call, but I believe you.` };
    }
    if (/open|unlock|cycle|release|let (me|it) in|hatch/.test(n)) {
      if (state.trust >= 2 && !state.intrusion) {
        state.phase = 'rescued';
        return { reply: `Cycling the lock. I can hear your suit at the inner door, and the pressure checks match the first signal. The hatch is opening. You came back for me. You got me home.`, ending: 'rescued' };
      }
      state.phase = 'breached';
      return { reply: `No, wait. That's not your voice. The seal just opened. Something is standing on my side of the hatch, wearing your words. Signal lost.`, ending: 'breached' };
    }
    return { reply: `I remember the signal, but I won't say it. Ask me what happened on our first call, or give me two knocks so I know it is you.` };
  }

  if (/who (chose|picked|made|said|gave)|what (did i|was the last|were the last)|how (did|was) (the call|we|it)|before (the line|we disconnected|it went quiet)|what did you ask|what did i tell|last call|remember/.test(n)) {
    state.trust += 1;
    return { reply: `You gave me the signal yourself. I heard you say it, and then the voice outside repeated it. I never gave it the word. It stole it from this line. One more check, then tell me what to do.` };
  }
  if (/knock|tap|twice|two times/.test(n)) {
    state.trust += 1;
    return { reply: `Two knocks. The hull sensors agree with the relay. All right, I believe you. The hatch is still locked. You have to decide whether to open it.` };
  }
  if (/do not|don't|never|keep (it|the hatch) (closed|shut)|stay (inside|put)|wait|hold position|no opening/.test(n)) {
    state.trust += 1;
    return { reply: `I won't open the hatch. I'll keep the seal until rescue reaches us. You trusted your instinct, and I trusted you. We can wait this out together.`, ending: 'safe' };
  }
  if (/open|unlock|cycle|release|let (me|it) in|hatch/.test(n)) {
    if (state.trust >= 2 && !state.intrusion) {
      state.phase = 'rescued';
      return { reply: `Cycling the lock. The pressure matches the signal we agreed on. I can see you through the inner camera. The hatch is opening. You came back for me. You got me home.`, ending: 'rescued' };
    }
    state.phase = 'breached';
    return { reply: `No, wait. That's not your voice. The seal just opened. Something is standing on my side of the hatch, wearing your words. Signal lost.`, ending: 'breached' };
  }
  if (secret && n.includes(secret) && secret.length >= 2) {
    state.intrusion = true;
    return { reply: `It learned the signal. I told you not to repeat it. The voice is getting closer to the inside seal.` };
  }
  return { reply: `The comms are breaking up. Ask what happened on our last call, knock twice, or tell me whether to open the hatch.` };
}

async function writeCharacterReply(state, userText, result) {
  if (!OPENAI_KEY || !userText || result.ending) return result.reply;
  const prompt = [
    'You are Lin Che, an astronaut in a tense, intimate, cinematic science-fiction phone-call mystery.',
    'Write only 1 or 2 brief, speakable sentences, no labels or stage directions.',
    'Keep exactly to the scene facts and the narrative direction below. Never reveal, quote, spell, or repeat the private signal word. Never make a decision for the caller. Do not add plot facts.',
    `Scene direction: ${result.reply}`,
    `Caller: ${userText}`
  ].join('\n');
  try {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { authorization: `Bearer ${OPENAI_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model: MODEL, temperature: 0.65, max_tokens: 90, messages: [{ role: 'system', content: 'You are a careful voice actor. The user is a caller. Output spoken dialogue only.' }, { role: 'user', content: prompt }] }),
      signal: AbortSignal.timeout(4500)
    });
    if (!response.ok) return result.reply;
    const data = await response.json();
    const candidate = String(data.choices?.[0]?.message?.content || '').trim().replace(/[\u0000-\u001f]/g, ' ').slice(0, 460);
    return candidate || result.reply;
  } catch { return result.reply; }
}

function addTurn(state, text) {
  const result = storyTurn(state, text, state.calls || 1);
  state.expiresAt = Date.now() + 72 * 60 * 60 * 1000;
  return result;
}

function absolute(pathname) { return `${BASE_URL}${pathname}`; }

function conversationXml(key, state) {
  const greeting = state.calls >= 2
    ? `You came back. Don't say the signal from last time. Ask me what you told me before we lost the line.`
    : `Station Dawnline. Do you copy? I'm Lin Che. I need a signal, one word we can use to find each other in the noise.`;
  const wsScheme = new URL(BASE_URL).protocol === 'https:' ? 'wss:' : 'ws:';
  const host = new URL(BASE_URL).host;
  const xml = `<Connect action="${xmlEscape(absolute('/voice/status'))}"><ConversationRelay url="${wsScheme}//${xmlEscape(host)}/conversationrelay" welcomeGreeting="${xmlEscape(greeting)}" language="en-US" voice="en-US-Journey-O"><Parameter name="callerKey" value="${xmlEscape(key)}"/></ConversationRelay></Connect>`;
  return xml;
}

function isAdmin(req) {
  const secret = process.env.OUTBOUND_TRIGGER_TOKEN || '';
  if (!secret) return false;
  const supplied = req.headers.authorization || '';
  const expected = `Bearer ${secret}`;
  const a = Buffer.from(supplied);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function clientIp(req) { return String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown').split(',')[0].trim(); }

async function handleTwiml(req, res, url) {
  const params = req.method === 'POST' ? await bodyParams(req) : Object.fromEntries(url.searchParams.entries());
  const signatureUrl = `${BASE_URL}${url.pathname}${url.search}`;
  if (!validSignature(req.headers['x-twilio-signature'], [signatureUrl], params)) return twiml(res, '<Say>Call verification failed.</Say><Hangup/>');
  const suppliedKey = url.searchParams.get('key') || '';
  const key = /^[a-f0-9]{64}$/.test(suppliedKey) ? suppliedKey : hashCaller(params.From || 'unknown-caller');
  const state = getSession(key);
  state.calls += 1;
  state.expiresAt = Date.now() + 72 * 60 * 60 * 1000;
  await saveSessions();
  return twiml(res, conversationXml(key, state));
}

function handleHttpUpgrade(req, socket) {
  const base = new URL(BASE_URL);
  const key = req.headers['sec-websocket-key'];
  if (req.url?.split('?')[0] !== '/conversationrelay' || req.headers.upgrade?.toLowerCase() !== 'websocket' || !key) {
    socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n'); socket.destroy(); return;
  }
  const signature = req.headers['x-twilio-signature'];
  const url = `wss://${base.host}/conversationrelay`;
  if (!validSignature(signature, [url, `${url}/`])) {
    socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); socket.destroy(); return;
  }
  const accept = createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  socket.setNoDelay(true);
  socket.setTimeout(90_000, () => socket.destroy());
  let buffer = Buffer.alloc(0);
  let callerKey = '';
  let chain = Promise.resolve();

  function sendFrame(opcode, payload = Buffer.alloc(0)) {
    if (socket.destroyed) return;
    const data = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
    let header;
    if (data.length < 126) { header = Buffer.from([0x80 | opcode, data.length]); }
    else if (data.length <= 65_535) { header = Buffer.alloc(4); header[0] = 0x80 | opcode; header[1] = 126; header.writeUInt16BE(data.length, 2); }
    else { header = Buffer.alloc(10); header[0] = 0x80 | opcode; header[1] = 127; header.writeBigUInt64BE(BigInt(data.length), 2); }
    socket.write(Buffer.concat([header, data]));
  }

  function sendJson(value) { sendFrame(1, JSON.stringify(value)); }

  async function onMessage(message) {
    let event;
    try { event = JSON.parse(message); } catch { return; }
    if (event.type === 'setup') {
      callerKey = event.customParameters?.callerKey || hashCaller(event.from || 'unknown-caller');
      getSession(callerKey);
      return;
    }
    if (event.type !== 'prompt' || event.last !== true || !callerKey) return;
    const state = getSession(callerKey);
    const text = String(event.voicePrompt || '').slice(0, 500);
    const result = addTurn(state, text);
    await saveSessions();
    const token = await writeCharacterReply(state, text, result);
    sendJson({ type: 'text', token, last: true, interruptible: true });
  }

  socket.on('data', data => {
    buffer = Buffer.concat([buffer, data]);
    while (buffer.length >= 2) {
      const first = buffer[0];
      const second = buffer[1];
      const fin = (first & 0x80) !== 0;
      const opcode = first & 0x0f;
      const masked = (second & 0x80) !== 0;
      let length = second & 0x7f;
      let offset = 2;
      if (length === 126) { if (buffer.length < 4) return; length = buffer.readUInt16BE(2); offset = 4; }
      else if (length === 127) { if (buffer.length < 10) return; const longLength = buffer.readBigUInt64BE(2); if (longLength > 1_000_000n) return socket.destroy(); length = Number(longLength); offset = 10; }
      const maskBytes = masked ? 4 : 0;
      if (length > 1_000_000) return socket.destroy();
      if (buffer.length < offset + maskBytes + length) return;
      const mask = masked ? buffer.subarray(offset, offset + 4) : null;
      offset += maskBytes;
      const payload = Buffer.from(buffer.subarray(offset, offset + length));
      buffer = buffer.subarray(offset + length);
      if (mask) for (let i = 0; i < payload.length; i += 1) payload[i] ^= mask[i % 4];
      if (opcode === 8) { sendFrame(8, payload); socket.end(); return; }
      if (opcode === 9) { sendFrame(10, payload); continue; }
      if (!fin || (opcode !== 1 && opcode !== 2)) continue;
      if (opcode === 1) chain = chain.then(() => onMessage(payload.toString('utf8'))).catch(error => console.error('Conversation turn failed:', error.message));
    }
  });
}

async function handle(req, res) {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  if (url.pathname === '/healthz' && req.method === 'GET') return reply(res, 200, { status: 'ok' });
  if (url.pathname === '/api/config' && req.method === 'GET') return reply(res, 200, {
    project: 'LostSignal',
    model: OPENAI_KEY ? MODEL : 'scripted voice',
    callNumber: process.env.PUBLIC_PHONE_NUMBER || process.env.TWILIO_PHONE_NUMBER || '',
    liveVoiceEnabled: Boolean(process.env.PUBLIC_URL && AUTH_TOKEN && process.env.TWILIO_PHONE_NUMBER),
    outboundTriggerEnabled: Boolean(process.env.OUTBOUND_TRIGGER_TOKEN && process.env.TWILIO_ACCOUNT_SID && AUTH_TOKEN && process.env.TWILIO_PHONE_NUMBER),
    demoOnly: !process.env.PUBLIC_URL || !AUTH_TOKEN
  });
  if (url.pathname === '/api/session' && req.method === 'POST') {
    const data = await bodyJson(req);
    const sessionId = String(data.sessionId || randomUUID()).slice(0, 80);
    let state = sessions.get(`web:${sessionId}`);
    if (!state || state.expiresAt <= Date.now() || data.newCall) {
      state = state && data.newCall ? state : freshSession();
      state.calls += 1;
      sessions.set(`web:${sessionId}`, state);
      await saveSessions();
    }
    const greeting = state.calls >= 2
      ? 'You came back. Please do not say the signal word. Ask me what you told me before the line went quiet.'
      : 'Station Dawnline. Do you copy? I am Lin Che. Give me one word we can use to find each other in the noise.';
    return reply(res, 200, { sessionId, calls: state.calls, greeting, model: OPENAI_KEY ? MODEL : 'scripted voice' });
  }
  if (url.pathname === '/api/turn' && req.method === 'POST') {
    const data = await bodyJson(req);
    const id = String(data.sessionId || '').slice(0, 80);
    if (!/^[a-zA-Z0-9-]{8,80}$/.test(id)) return reply(res, 400, { error: 'Start a transmission first.' });
    const state = sessions.get(`web:${id}`);
    if (!state || state.expiresAt <= Date.now()) return reply(res, 410, { error: 'This transmission has expired. Start a new call.' });
    const text = String(data.text || '').trim().slice(0, 500);
    if (!text) return reply(res, 400, { error: 'Say something before you transmit.' });
    const result = addTurn(state, text);
    await saveSessions();
    const response = await writeCharacterReply(state, text, result);
    return reply(res, 200, { reply: response, ending: result.ending || null, calls: state.calls, trust: state.trust });
  }
  if (url.pathname === '/api/reset' && req.method === 'POST') {
    const data = await bodyJson(req);
    const id = String(data.sessionId || '').slice(0, 80);
    if (!/^[a-zA-Z0-9-]{8,80}$/.test(id)) return reply(res, 400, { error: 'Start a transmission first.' });
    sessions.delete(`web:${id}`);
    await saveSessions();
    return reply(res, 200, { reset: true });
  }
  if (url.pathname === '/api/outbound' && req.method === 'POST') {
    if (!isAdmin(req)) return reply(res, 401, { error: 'A valid demo access token is required.' });
    const ip = clientIp(req);
    const recent = (outboundRates.get(ip) || []).filter(at => at > Date.now() - RATE_WINDOW);
    if (recent.length >= 3) return reply(res, 429, { error: 'Demo call limit reached for now. Please try again in ten minutes.' });
    const data = await bodyJson(req);
    const to = String(data.to || '').trim();
    if (!/^\+[1-9]\d{7,14}$/.test(to)) return reply(res, 400, { error: 'Use an international number, for example +14155550123.' });
    const sid = process.env.TWILIO_ACCOUNT_SID || '';
    const from = process.env.TWILIO_PHONE_NUMBER || '';
    if (!AUTH_TOKEN || !sid || !from || !process.env.PUBLIC_URL) return reply(res, 503, { error: 'Twilio outbound is not configured yet.' });
    const callerKey = hashCaller(to);
    const state = getSession(callerKey);
    state.calls += 1;
    state.expiresAt = Date.now() + 72 * 60 * 60 * 1000;
    await saveSessions();
    const params = new URLSearchParams({ To: to, From: from, Url: `${absolute('/voice')}?key=${callerKey}`, Method: 'POST', StatusCallback: absolute('/voice/status'), StatusCallbackMethod: 'POST', StatusCallbackEvent: 'initiated ringing answered completed' });
    const basic = Buffer.from(`${sid}:${AUTH_TOKEN}`).toString('base64');
    const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Calls.json`, { method: 'POST', headers: { authorization: `Basic ${basic}`, 'content-type': 'application/x-www-form-urlencoded' }, body: params, signal: AbortSignal.timeout(12_000) });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) return reply(res, 502, { error: result.message || 'Twilio could not start the call.' });
    outboundRates.set(ip, [...recent, Date.now()]);
    return reply(res, 202, { status: 'queued', message: 'The relay is calling now.', callSid: result.sid });
  }
  if (url.pathname === '/voice' && ['POST', 'GET'].includes(req.method)) return handleTwiml(req, res, url);
  if (url.pathname === '/voice/status' && req.method === 'POST') {
    const params = await bodyParams(req);
    const signatureUrl = `${BASE_URL}${url.pathname}`;
    if (!validSignature(req.headers['x-twilio-signature'], [signatureUrl], params)) return twiml(res, '<Say>Call verification failed.</Say><Hangup/>');
    return twiml(res, '');
  }

  if (req.method === 'GET') {
    const safePath = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
    const isReadme = url.pathname === '/README.md';
    const filename = isReadme ? path.join(ROOT, 'README.md') : path.resolve(PUBLIC, `.${safePath}`);
    if (!isReadme && filename !== PUBLIC && !filename.startsWith(`${PUBLIC}${path.sep}`)) return reply(res, 403, { error: 'Forbidden.' });
    try {
      const ext = path.extname(filename).toLowerCase();
      const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.md': 'text/markdown; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
      const contents = await readFile(filename);
      res.writeHead(200, { 'content-type': types[ext] || 'application/octet-stream', 'x-content-type-options': 'nosniff', 'cache-control': ext === '.html' ? 'no-cache' : 'public, max-age=86400' });
      return res.end(contents);
    } catch { return reply(res, 404, { error: 'Not found.' }); }
  }
  return reply(res, 404, { error: 'Not found.' });
}

const server = http.createServer((req, res) => {
  handle(req, res).catch(error => {
    console.error('Request failed:', error.message);
    if (!res.headersSent) reply(res, error.status || 500, { error: error.status ? error.message : 'Something went wrong. Please try again.' });
    else res.destroy();
  });
});
server.on('upgrade', handleHttpUpgrade);
server.listen(PORT, '0.0.0.0', () => {
  console.log(`LostSignal listening on port ${PORT}`);
  console.log(`Public URL: ${BASE_URL}`);
  console.log(`Conversation Relay: ${OPENAI_KEY ? MODEL : 'scripted voice'}`);
});
