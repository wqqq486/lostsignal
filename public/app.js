const $ = (selector) => document.querySelector(selector);
const elements = {
  log: $('#message-log'), input: $('#message-input'), form: $('#message-form'), start: $('#start-button'),
  callback: $('#callback-button'), reset: $('#reset-button'), quick: $('#quick-prompts'), inputWrap: $('#input-wrap'),
  status: $('#radio-status-label'), dot: $('#connection-dot'), quality: $('#link-quality'), callCount: $('#call-count'),
  subtitle: $('#transmission-subtitle'), logCount: $('#voice-log-count'), model: $('#model-label'), footnote: $('#experience-footnote'),
  phone: $('#phone-link'), sound: $('#sound-button'), soundLabel: $('#sound-label'), wave: $('.wave-bars')
};

const STORAGE_KEY = 'lostsignal-session-id';
let sessionId = localStorage.getItem(STORAGE_KEY) || crypto.randomUUID();
let calls = 0;
let messageCount = 0;
let active = false;
let audioContext;
let droneGain;

localStorage.setItem(STORAGE_KEY, sessionId);

function timestamp() {
  return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' }).format(new Date()) + ' UTC';
}

function setStatus(label, connected = false) {
  elements.status.textContent = label;
  elements.dot.classList.toggle('active', connected);
  elements.wave.classList.toggle('is-active', connected);
  elements.quality.textContent = connected ? '▰ ▰ ▰ ▰ ▱' : '— — — — —';
}

function speak(text) {
  if (!('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'en-US';
  utterance.rate = 0.89;
  utterance.pitch = 0.87;
  const voice = window.speechSynthesis.getVoices().find(candidate => /en-US/i.test(candidate.lang));
  if (voice) utterance.voice = voice;
  window.speechSynthesis.speak(utterance);
}

function addMessage(speaker, content, isUser = false) {
  const empty = elements.log.querySelector('.empty-state');
  if (empty) empty.remove();
  const item = document.getElementById('message-template').content.cloneNode(true);
  const article = item.querySelector('.message');
  const name = item.querySelector('.message-speaker');
  const text = item.querySelector('.message-text');
  article.classList.toggle('user', isUser);
  name.textContent = speaker;
  text.textContent = content;
  item.querySelector('.message-time').textContent = timestamp();
  item.querySelector('.speak-message').addEventListener('click', () => speak(content));
  elements.log.append(item);
  messageCount += 1;
  elements.logCount.textContent = String(messageCount).padStart(2, '0');
  elements.log.scrollTop = elements.log.scrollHeight;
}

function resetLog() {
  elements.log.innerHTML = '<div class="empty-state"><span class="empty-symbol">◉</span><span>THE CHANNEL IS QUIET.</span><span>THAT DOESN\'T MEAN YOU\'RE ALONE.</span></div>';
  messageCount = 0;
  elements.logCount.textContent = '00';
}

function setCallState(callNumber) {
  calls = callNumber;
  elements.callCount.textContent = `CALL ${String(calls).padStart(2, '0')} / TWO`; 
  elements.start.hidden = calls > 0;
  elements.callback.hidden = calls === 0;
  elements.quick.hidden = calls < 2;
  elements.inputWrap.hidden = !active;
  elements.callback.innerHTML = calls >= 2
    ? '<span class="button-icon">↻</span> REPLAY THE STORY <span class="button-arrow">→</span>'
    : '<span class="button-icon">↻</span> HANG UP &amp; CALL BACK <span class="button-arrow">→</span>';
}

async function beginCall(newCall = false) {
  elements.start.disabled = true;
  elements.callback.disabled = true;
  setStatus('ESTABLISHING LINK', true);
  elements.subtitle.textContent = 'Waking the comms line…';
  try {
    const response = await fetch('/api/session', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionId, newCall })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Could not open the channel.');
    calls = data.calls;
    active = true;
    resetLog();
    setCallState(calls);
    setStatus('SIGNAL ACQUIRED', true);
    elements.subtitle.textContent = calls >= 2 ? 'Incoming call · Dawnline Airlock 03' : 'Incoming call · Dawnline Airlock 03';
    addMessage('LIN CHE / INCOMING', data.greeting);
    speak(data.greeting);
    elements.input.focus();
    elements.footnote.textContent = 'Simulation mode. Use your keyboard, or listen to Lin’s browser voice. Hang up and call back to continue the story.';
    elements.footnote.classList.add('live-note');
  } catch (error) {
    setStatus('CHANNEL OFFLINE');
    elements.subtitle.textContent = error.message;
  } finally {
    elements.start.disabled = false;
    elements.callback.disabled = false;
  }
}

async function sendMessage(text) {
  const message = text.trim();
  if (!message || !active) return;
  elements.input.value = '';
  addMessage('YOU / TRANSMITTING', message, true);
  setStatus('RECEIVING', true);
  elements.input.disabled = true;
  elements.form.querySelector('button').disabled = true;
  try {
    const response = await fetch('/api/turn', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionId, text: message })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'The line went quiet.');
    setStatus('VOICE CARRIER DETECTED', true);
    addMessage('LIN CHE / INCOMING', data.reply);
    speak(data.reply);
    setCallState(data.calls);
    elements.quick.hidden = data.calls < 2;
    if (data.ending) {
      elements.subtitle.textContent = data.ending === 'rescued' ? 'AIRLOCK CYCLE / RESCUE CONFIRMED' : data.ending === 'safe' ? 'AIRLOCK SEALED / HOLDING POSITION' : 'SIGNAL LOST / END OF LOG';
      setStatus(data.ending === 'breached' ? 'SIGNAL LOST' : 'CALL ENDED', data.ending !== 'breached');
      elements.callback.innerHTML = '<span class="button-icon">↻</span> REPLAY THE STORY <span class="button-arrow">→</span>';
    } else if (data.calls === 1) {
      elements.subtitle.textContent = 'The signal just came back through the hatch.';
    } else {
      elements.subtitle.textContent = 'The next decision is yours.';
    }
  } catch (error) {
    addMessage('SYSTEM / LINK ERROR', error.message);
  } finally {
    elements.input.disabled = false;
    elements.form.querySelector('button').disabled = false;
    elements.input.focus();
  }
}

elements.start.addEventListener('click', () => beginCall(false));
elements.callback.addEventListener('click', async () => {
  if (calls >= 2) {
    await fetch('/api/reset', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sessionId }) });
    sessionId = crypto.randomUUID();
    localStorage.setItem(STORAGE_KEY, sessionId);
    calls = 0;
  }
  active = false;
  elements.inputWrap.hidden = true;
  setStatus('CHANNEL CLOSING');
  await beginCall(calls >= 1);
});

elements.form.addEventListener('submit', event => {
  event.preventDefault();
  sendMessage(elements.input.value);
});

elements.quick.addEventListener('click', event => {
  const button = event.target.closest('[data-prompt]');
  if (button) sendMessage(button.dataset.prompt);
});

elements.reset.addEventListener('click', async () => {
  active = false;
  await fetch('/api/reset', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sessionId }) });
  sessionId = crypto.randomUUID();
  localStorage.setItem(STORAGE_KEY, sessionId);
  calls = 0;
  resetLog();
  setCallState(0);
  setStatus('CHANNEL STANDBY');
  elements.subtitle.textContent = 'A voice is waiting on the other side.';
  elements.footnote.textContent = 'A 2–3 minute browser simulation. The live phone line appears here when the Twilio number is connected.';
  elements.footnote.classList.remove('live-note');
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
});

elements.sound.addEventListener('click', () => {
  const enabled = elements.sound.getAttribute('aria-pressed') === 'true';
  if (enabled) {
    droneGain?.gain.setTargetAtTime(0, audioContext.currentTime, 0.2);
    elements.sound.setAttribute('aria-pressed', 'false');
    elements.soundLabel.textContent = 'HEAR THE OPENING LINE';
    return;
  }
  if (!('speechSynthesis' in window)) {
    elements.soundLabel.textContent = 'BROWSER AUDIO UNAVAILABLE';
    return;
  }
  try {
    audioContext ||= new (window.AudioContext || window.webkitAudioContext)();
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.value = 48;
    gain.gain.value = 0.018;
    oscillator.connect(gain).connect(audioContext.destination);
    oscillator.start();
    droneGain = gain;
  } catch { /* The voice still plays if browser audio is unavailable. */ }
  elements.sound.setAttribute('aria-pressed', 'true');
  elements.soundLabel.textContent = 'TRANSMISSION PLAYING / MUTE';
  speak('Log zero one. If you can hear this, this is Lin. I am alone inside Dawnline station. Something outside the airlock is speaking in my voice. I am listening.');
});

async function loadProjectConfig() {
  try {
    const response = await fetch('/api/config');
    const config = await response.json();
    elements.model.textContent = `${config.model.toUpperCase()} / STANDBY`;
    if (config.callNumber) {
      elements.phone.href = `tel:${config.callNumber.replace(/[^+\d]/g, '')}`;
      elements.phone.hidden = false;
      elements.footnote.textContent = `Live line: ${config.callNumber}. The browser simulation is available if you cannot call the number.`;
    }
    if (config.liveVoiceEnabled && config.callNumber) {
      elements.footnote.classList.add('live-note');
      elements.footnote.textContent = `The live Twilio line is active at ${config.callNumber}. You can also try the browser simulation.`;
    }
  } catch {
    elements.model.textContent = 'BROWSER SIMULATION / READY';
  }
}

loadProjectConfig();
