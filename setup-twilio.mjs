import { randomBytes, randomUUID } from 'node:crypto';
import { readFile, rename, writeFile } from 'node:fs/promises';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(fileURLToPath(import.meta.url));
const envPath = path.join(root, '.env');

function parseExisting(contents) {
  const values = new Map();
  for (const line of contents.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!match) continue;
    let value = match[2];
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    else value = value.replace(/\s+#.*$/, '');
    values.set(match[1], value);
  }
  return values;
}

let rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = prompt => rl.question(prompt);

async function askHidden(prompt) {
  const input = process.stdin;
  if (!input.isTTY || typeof input.setRawMode !== 'function') {
    throw new Error('The Auth Token prompt needs an interactive terminal so it can stay hidden. Run `node setup-twilio.mjs` in a terminal.');
  }

  // Close readline before raw input so its key handler cannot echo the token.
  rl.close();
  readline.emitKeypressEvents(input);
  process.stdout.write(prompt);
  input.setRawMode(true);
  input.resume();
  return new Promise((resolve, reject) => {
    let value = '';
    let settled = false;
    const cleanup = () => {
      input.removeListener('keypress', onKeypress);
      input.setRawMode(false);
      process.stdout.write('\n');
      rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    };
    const onKeypress = (character, key = {}) => {
      if (settled) return;
      if (key.ctrl && key.name === 'c') {
        settled = true;
        cleanup();
        reject(new Error('Setup cancelled. No credentials were saved.'));
        return;
      }
      if (key.name === 'return' || key.name === 'enter') {
        settled = true;
        cleanup();
        resolve(value);
      } else if (key.name === 'backspace') {
        value = value.slice(0, -1);
      } else if (!key.ctrl && !key.meta && character) {
        value += character;
      }
    };
    input.on('keypress', onKeypress);
  });
}

async function twilioApi(accountSid, authToken, resource, { method = 'GET', form } = {}) {
  const authorization = Buffer.from(`${accountSid}:${authToken}`).toString('base64');
  const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/${resource}`, {
    method,
    headers: {
      authorization: `Basic ${authorization}`,
      ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {})
    },
    ...(form ? { body: new URLSearchParams(form) } : {}),
    signal: AbortSignal.timeout(10_000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = response.status === 401
      ? 'Twilio rejected the Account SID or Auth Token.'
      : `Twilio returned HTTP ${response.status}${data.message ? `: ${data.message}` : '.'}`;
    throw new Error(message);
  }
  return data;
}

async function writeSettings(settings) {
  const reserved = new Set([
    'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_PHONE_NUMBER', 'PUBLIC_PHONE_NUMBER',
    'PUBLIC_URL', 'APP_SECRET', 'PORT', 'TWILIO_WEBHOOK_CONFIGURED', 'TWILIO_CONVERSATION_RELAY_ENABLED'
  ]);
  const preservedLines = existingText.replace(/^\uFEFF/, '').split(/\r?\n/).filter(line => {
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/);
    return !match || !reserved.has(match[1]);
  });
  while (preservedLines.length && !preservedLines[preservedLines.length - 1].trim()) preservedLines.pop();
  if (preservedLines.length) preservedLines.push('');
  for (const key of [
    'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_PHONE_NUMBER', 'PUBLIC_PHONE_NUMBER',
    'PUBLIC_URL', 'TWILIO_WEBHOOK_CONFIGURED', 'TWILIO_CONVERSATION_RELAY_ENABLED', 'APP_SECRET', 'PORT'
  ]) preservedLines.push(`${key}=${settings.get(key) || ''}`);

  const temporary = `${envPath}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, `${preservedLines.join('\n')}\n`, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    await rename(temporary, envPath);
  } catch (error) {
    try { await import('node:fs/promises').then(fs => fs.rm(temporary, { force: true })); } catch {}
    throw error;
  }
}

try {
  let existingText = '';
  try { existingText = await readFile(envPath, 'utf8'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const existing = parseExisting(existingText);

  process.stdout.write('\nLostSignal local Twilio setup\n');
  process.stdout.write('Values are saved in this project’s ignored .env file. The Auth Token is hidden while you type.\n\n');

  let accountSid = (await ask('Twilio Account SID (AC...): ')).trim();
  while (!/^AC[a-f0-9]{32}$/i.test(accountSid)) {
    process.stdout.write('The Account SID should start with AC and contain 32 more letters or digits.\n');
    accountSid = (await ask('Twilio Account SID (AC...): ')).trim();
  }

  let authToken = (await askHidden('Twilio Auth Token (hidden): ')).trim();
  while (authToken.length < 32 || /[\r\n]/.test(authToken)) {
    process.stdout.write('The Auth Token must contain at least 32 characters.\n');
    authToken = (await askHidden('Twilio Auth Token (hidden): ')).trim();
  }

  let phoneNumber = (await ask('Twilio voice number in international format, e.g. +14155550123: ')).trim();
  while (!/^\+[1-9]\d{7,14}$/.test(phoneNumber)) {
    process.stdout.write('Use an E.164 number starting with + and the country code.\n');
    phoneNumber = (await ask('Twilio voice number: ')).trim();
  }

  const currentUrl = existing.get('PUBLIC_URL') || '';
  const urlPrompt = currentUrl
    ? `Public HTTPS URL, or Enter to keep ${currentUrl}: `
    : 'Public HTTPS URL for this app, e.g. https://your-host.example: ';
  let publicUrl = (await ask(urlPrompt)).trim();
  if (!publicUrl) publicUrl = currentUrl;
  while (!/^https:\/\//i.test(publicUrl) || !URL.canParse(publicUrl) || new URL(publicUrl).pathname !== '/' || new URL(publicUrl).search || new URL(publicUrl).hash) {
    process.stdout.write('Use a public HTTPS origin with no path, query or fragment. A public host is required for a live call.\n');
    publicUrl = (await ask('Public HTTPS URL: ')).trim();
  }
  publicUrl = publicUrl.replace(/\/$/, '');
  const relayAccepted = await ask('Have you completed Twilio ConversationRelay onboarding and accepted the AI/ML addendum? (y/n): ');
  if (!/^y(?:es)?$/i.test(relayAccepted.trim())) throw new Error('Complete ConversationRelay onboarding in Twilio Console, then run setup again.');

  process.stdout.write('\nChecking the public app and Twilio number. No call will be placed.\n');
  const health = await fetch(`${publicUrl}/healthz`, { signal: AbortSignal.timeout(5_000) });
  const healthData = await health.json().catch(() => ({}));
  if (!health.ok || healthData.status !== 'ok') throw new Error('The public app did not pass its health check. Start or deploy it first, then run setup again.');

  const numbers = await twilioApi(accountSid, authToken, `IncomingPhoneNumbers.json?PhoneNumber=${encodeURIComponent(phoneNumber)}`);
  const number = (numbers.incoming_phone_numbers || []).find(item => item.phone_number === phoneNumber);
  if (!number) throw new Error('This Twilio account does not own the supplied phone number. No settings were changed.');
  const webhookUrl = `${publicUrl}/voice`;
  let updateWebhook = number.voice_url !== webhookUrl || String(number.voice_method || '').toUpperCase() !== 'POST';
  if (updateWebhook && number.voice_url) {
    process.stdout.write(`\nThis number currently sends calls to ${number.voice_url}.\n`);
    const replace = await ask('Replace that incoming-call destination with LostSignal? (y/n): ');
    if (!/^y(?:es)?$/i.test(replace.trim())) throw new Error('The existing phone routing was kept unchanged. No settings were saved.');
  }

  existing.set('TWILIO_ACCOUNT_SID', accountSid);
  existing.set('TWILIO_AUTH_TOKEN', authToken);
  existing.set('TWILIO_PHONE_NUMBER', phoneNumber);
  existing.set('PUBLIC_PHONE_NUMBER', phoneNumber);
  existing.set('PUBLIC_URL', publicUrl);
  existing.set('TWILIO_WEBHOOK_CONFIGURED', 'false');
  existing.set('TWILIO_CONVERSATION_RELAY_ENABLED', 'true');
  if (!(existing.get('APP_SECRET') || '').trim()) existing.set('APP_SECRET', randomBytes(32).toString('hex'));
  if (!(existing.get('PORT') || '').trim()) existing.set('PORT', '3000');
  await writeSettings(existing);
  if (updateWebhook) {
    await twilioApi(accountSid, authToken, `IncomingPhoneNumbers/${number.sid}.json`, {
      method: 'POST', form: { VoiceUrl: webhookUrl, VoiceMethod: 'POST' }
    });
  }
  existing.set('TWILIO_WEBHOOK_CONFIGURED', 'true');
  await writeSettings(existing);
  rl.close();
  process.stdout.write('\nTwilio setup is complete. Credential values were not printed.\n');
  process.stdout.write('The incoming voice webhook now points to LostSignal using HTTP POST.\n');
  process.stdout.write('Restart the Node server to load the verified settings. No test call was placed.\n');
} catch (error) {
  rl.close();
  process.stderr.write(`Setup not completed. ${error.message}\n`);
  process.exitCode = 1;
}
