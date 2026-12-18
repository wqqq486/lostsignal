(() => {
  'use strict';
  const $ = sel => document.querySelector(sel);
  const el = {
    log: $('#message-log'), input: $('#message-input'), form: $('#message-form'), start: $('#start-button'),
    callback: $('#callback-button'), reset: $('#reset-button'), quick: $('#quick-prompts'), inputWrap: $('#input-wrap'),
    status: $('#radio-status-label'), dot: $('#connection-dot'), quality: $('#link-quality'), callCount: $('#call-count'),
    subtitle: $('#transmission-subtitle'), logCount: $('#voice-log-count'), model: $('#model-label'), footnote: $('#experience-footnote'),
    phone: $('#phone-link'), sound: $('#sound-button'), soundLabel: $('#sound-label'), wave: $('.wave-bars')
  };
  const prompts = Array.from(el.quick.querySelectorAll('button'));
  const storageKey = 'lostsignal-session-id';
  const storyKey = 'lostsignal-local-state-v2';
  const story = globalThis.LostSignalStory;
  const lastWordImage = $('.last-word-image');
  if (lastWordImage) lastWordImage.src = $('.hero-image > img').src;
  const localFile = location.protocol === 'file:' || document.documentElement.hasAttribute('data-offline');
  let offline = localFile;
  let call = 0, busy = false, active = false, lastLine = '', state;
  let voice = Boolean(window.speechSynthesis && window.SpeechSynthesisUtterance);
  // Some browser file previews and privacy modes disable localStorage.
  function read(key) { try { return localStorage.getItem(key); } catch { return null; } }
  function save(key, value) {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch { /* The same open tab can still complete both calls. */ }
  }
  function newId() {
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
    return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  }
  let sessionId = read(storageKey);
  if (!offline && !/^[a-zA-Z0-9-]{8,80}$/.test(sessionId || '')) {
    sessionId = newId();
    save(storageKey, sessionId);
  }
  try {
    const saved = JSON.parse(read(storyKey));
    if (saved?.expiresAt > Date.now() && ['awaiting_signal', 'signal_leaked'].includes(saved.phase)) state = saved;
    else if (saved) save(storyKey, null);
  } catch { save(storyKey, null); }

  function runLocal(action, body) {
    if (action === 'reset') {
      state = undefined;
      save(storyKey, null);
      return {};
    }
    let result = {};
    if (action === 'session') {
      if (!state || state.expiresAt <= Date.now()) state = story.freshSession();
      state.calls = state.phase === 'signal_leaked' && (body.newCall || state.calls >= 2) ? 2 : 1;
      result.greeting = story.greeting(state);
    } else {
      result = story.addTurn(state, body.text);
    }
    save(storyKey, result.ending ? null : JSON.stringify(state));
    return { ...result, calls: state.calls, phase: state.phase };
  }
  async function request(action, body = {}) {
    if (offline) return runLocal(action, body);
    const response = await fetch('/api/' + action, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionId, ...body }), signal: AbortSignal.timeout(10000)
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Please try again.');
    return data;
  }
  function status(label, connected = false) {
    el.status.textContent = label;
    el.dot.classList.toggle('active', connected);
    el.wave.classList.toggle('is-active', connected);
    el.quality.textContent = connected ? '▰ ▰ ▰ ▰ ▱' : '— — — — —';
  }
  function speak(text, manual = false) {
    if (!window.speechSynthesis || (!manual && !voice) || !text) return;
    try {
      speechSynthesis.cancel();
      const line = new SpeechSynthesisUtterance(text);
      line.lang = 'en-US';
      line.rate = 0.94;
      line.pitch = 1;
      line.volume = 1;
      const voices = speechSynthesis.getVoices().filter(v => /^en[-_]US/i.test(v.lang));
      const match = voices.find(v => /microsoft ava multilingual online \(natural\)/i.test(v.name))
        || voices.find(v => /\bava online \(natural\)/i.test(v.name))
        || voices.find(v => /\bjenny online \(natural\)/i.test(v.name))
        || voices.find(v => /\baria online \(natural\)/i.test(v.name))
        || voices.find(v => /zira/i.test(v.name))
        || voices.find(v => v.localService && /^en[-_]US/i.test(v.lang))
        || voices.find(v => /^en[-_]US/i.test(v.lang));
      if (match) line.voice = match;
      speechSynthesis.speak(line);
    } catch { /* Captions always remain visible. */ }
  }
  function addMessage(content, isUser = false) {
    el.log.querySelector('.empty-state')?.remove();
    const item = $('#message-template').content.cloneNode(true);
    item.querySelector('.message').classList.toggle('user', isUser);
    item.querySelector('.message-speaker').textContent = isUser ? 'YOU / TRANSMITTING' : 'LIN CHE / INCOMING';
    item.querySelector('.message-text').textContent = content;
    item.querySelector('time').textContent = new Date().toISOString().slice(11, 16) + ' UTC';
    const listen = item.querySelector('button');
    if (isUser || !window.speechSynthesis) listen.remove();
    else listen.addEventListener('click', () => speak(content, true));
    el.log.append(item);
    el.logCount.textContent = String(el.log.children.length).padStart(2, '0');
    el.log.scrollTop = el.log.scrollHeight;
    if (!isUser) {
      lastLine = content;
      speak(content);
    }
  }
  function lock(value) {
    busy = value;
    for (const control of [el.start, el.callback, el.input, el.reset, el.form.querySelector('button'), ...prompts]) {
      control.disabled = value;
    }
  }
  function render(data) {
    call = data.calls || 0;
    const callback = call === 1 && data.phase === 'signal_leaked';
    const ended = Boolean(data.ending);
    active = call > 0 && !callback && !ended;
    el.callCount.textContent = call ? 'CALL 0' + call + ' / 02' : 'NO CALLS LOGGED';
    el.start.hidden = call > 0;
    el.callback.hidden = !(callback || ended);
    el.callback.textContent = ended ? '↻  REPLAY THE STORY' : '☎  HANG UP & CALL BACK  →';
    el.inputWrap.hidden = el.quick.hidden = !active;
    el.input.placeholder = call === 1 ? 'Type a secret word, e.g. Northstar' : 'Ask a question or give an order…';
    prompts.forEach((button, index) => { button.hidden = (call === 1) !== (index === 0); });
    if (ended) {
      el.subtitle.textContent = { safe: 'AIRLOCK SEALED / HOLDING POSITION', rescued: 'RESCUE CONFIRMED', breached: 'SIGNAL LOST / END OF LOG' }[data.ending];
      status(data.ending === 'breached' ? 'SIGNAL LOST' : 'CALL ENDED');
    } else if (callback) {
      el.subtitle.textContent = 'The line went quiet. Call back to continue.';
      status('SIGNAL INTERRUPTED');
    } else {
      el.subtitle.textContent = call ? 'Lin Che · Dawnline Airlock 03' : 'A voice is waiting on the other side.';
      status(call ? 'SIGNAL ACQUIRED' : 'CHANNEL STANDBY', Boolean(call));
    }
  }
  function scrollToCall() {
    $('#transmission-card').scrollIntoView({ block: 'start', behavior: 'instant' });
    if (active && matchMedia('(pointer:fine)').matches) el.input.focus({ preventScroll: true });
    if (!active && !el.callback.hidden) el.callback.focus({ preventScroll: true });
  }
  async function begin(newCall = false) {
    if (busy) return;
    if (active) return scrollToCall();
    lock(true);
    status('ESTABLISHING LINK', true);
    try {
      const data = await request('session', { newCall });
      save('lostsignal-played', '1');
      el.log.replaceChildren();
      render(data);
      addMessage(data.greeting);
    } catch (error) {
      status('CHANNEL OFFLINE');
      el.subtitle.textContent = 'Could not connect. Open LostSignal.html for the offline version.';
    } finally { lock(false); }
    scrollToCall();
  }
  async function send(text) {
    const message = text.trim();
    if (!message || !active || busy) return;
    lock(true);
    status('RECEIVING', true);
    try {
      const data = await request('turn', { text: message });
      el.input.value = '';
      addMessage(message, true);
      addMessage(data.reply);
      render(data);
    } catch (error) {
      status('LINK INTERRUPTED');
      el.subtitle.textContent = error.message + ' Retry, or reset the story.';
    } finally { lock(false); }
    if (!active) el.callback.scrollIntoView({ block: 'nearest' });
    else if (matchMedia('(pointer:fine)').matches) el.input.focus({ preventScroll: true });
  }
  const initial = el.log.firstElementChild.cloneNode(true);
  async function reset() {
    if (busy) return;
    lock(true);
    window.speechSynthesis?.cancel();
    try { await request('reset'); } catch { /* Rotate the local session even if offline. */ }
    if (!offline) { sessionId = newId(); save(storageKey, sessionId); }
    lastLine = el.input.value = '';
    el.log.replaceChildren(initial.cloneNode(true));
    el.logCount.textContent = '00';
    render({});
    lock(false);
  }
  el.start.addEventListener('click', () => begin());
  for (const link of document.querySelectorAll('.top-cta,.hero-actions .button-primary,.last-word-cta')) {
    link.addEventListener('click', event => { event.preventDefault(); if (!call) begin(); else scrollToCall(); });
  }
  el.callback.addEventListener('click', async () => {
    if (call === 2) await reset();
    await begin(call === 1);
  });
  el.form.addEventListener('submit', event => { event.preventDefault(); send(el.input.value); });
  el.quick.addEventListener('click', event => {
    const prompt = event.target.closest('button');
    if (prompt) send(prompt.dataset.prompt);
  });
  el.reset.addEventListener('click', reset);
  el.sound.hidden = !voice;
  el.sound.addEventListener('click', () => {
    voice = !voice;
    el.sound.setAttribute('aria-pressed', String(voice));
    el.soundLabel.textContent = voice ? 'VOICE ON · MUTE' : 'VOICE OFF · UNMUTE';
    if (voice) speak(lastLine);
    else window.speechSynthesis?.cancel();
  });

  function useBrowser() {
    offline = true;
    el.model.textContent = 'AVA NATURAL VOICE / READY';
    el.footnote.textContent = voice
      ? 'Voice by Microsoft Ava Natural · internet needed · turn voice off for captions only.'
      : 'Captions enabled · This browser does not expose speech synthesis.';
    if (!document.documentElement.hasAttribute('data-offline')) {
      for (const link of document.querySelectorAll('a[href="/README.md"]')) link.href = '../README.md';
    }
  }
  async function configure() {
    if (offline) return useBrowser();
    try {
      const response = await fetch('/api/config', { signal: AbortSignal.timeout(3500) });
      const config = await response.json();
      if (config.project !== 'LostSignal') throw new Error('No game server');
      el.model.textContent = config.model.toUpperCase() + ' / READY';
      if (config.liveVoiceEnabled && config.callNumber) {
        el.phone.href = 'tel:' + config.callNumber.replace(/[^+\d]/g, '');
        el.phone.hidden = false;
        el.footnote.textContent = 'Twilio line · ' + config.callNumber + ' · ';
        if (config.callbackEnabled) {
          const alt = document.createElement('a');
          alt.href = '/call';
          alt.textContent = 'or leave your number for a callback';
          el.footnote.append(alt, document.createTextNode('.'));
        } else {
          el.footnote.append('You can also play in this browser.');
        }
      } else if (config.callbackEnabled) {
        el.phone.href = '/call';
        el.phone.hidden = false;
        el.phone.innerHTML = 'GET A CALL BACK <span>↗</span>';
        el.footnote.textContent = 'Leave a number and the relay will ring you, or play the whole story in this browser.';
      }
    } catch { if (!call && !busy) useBrowser(); }
  }
  configure();
})();
