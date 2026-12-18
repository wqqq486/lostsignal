// Shared by the Node relay, the local HTML file and the hosted web experience.
(() => {
  'use strict';
  const lifetime = 72 * 60 * 60 * 1000;
  const endings = {
    safe: "I won't open the hatch. I'm cutting the outside mic. Stay with me until the rescue ship gets here.",
    rescued: "Cycling the lock. The rescue pod is docked. I'm inside, and the station's voice is fading. You came back for me. You got me home.",
    breached: "No, wait. That's my voice outside. The seal just opened. Something is standing on my side of the hatch, wearing your words. Signal lost."
  };

  function freshSession() {
    const now = Date.now();
    return { calls: 0, phase: 'awaiting_signal', secret: '', trust: 0, intrusion: false,
      memoryChecked: false, knocksChecked: false, createdAt: now, expiresAt: now + lifetime };
  }

  function greeting(state) {
    if (state.phase === 'awaiting_signal') {
      return "Station Dawnline. Do you copy? I'm Lin Che. Give me one word we can use to find each other in the noise.";
    }
    if (state.calls < 2) return "Something outside the hatch heard us. Hang up and call me back. Don't repeat our signal.";
    return "You came back. Don't say the signal. Ask me what happened before the line went quiet.";
  }

  function normalize(text) {
    return String(text || '').toLowerCase().replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  }

  function finish(state, ending) {
    state.phase = ending;
    return { reply: endings[ending], ending };
  }

  function addTurn(state, rawText) {
    state.expiresAt = Date.now() + lifetime;
    if (Object.hasOwn(endings, state.phase)) return finish(state, state.phase);
    const text = String(rawText || '').trim().slice(0, 500);
    const n = normalize(text);
    if (state.phase === 'awaiting_signal') {
      if (!n) return { reply: 'A word, anything. Something we can use to find each other in the noise.' };
      state.secret = text.slice(0, 60);
      state.phase = 'signal_leaked';
      return { reply: "Got it. Wait. I just heard it come back through the hatch in my own voice. Hang up and call me again. Don't repeat that word. Ask me what happened instead.", mode: 'recorded-signal' };
    }

    if (state.calls < 2) return { reply: greeting(state) };
    const signal = normalize(state.secret);
    const repeated = signal && (' ' + n + ' ').includes(' ' + signal + ' ');
    if (repeated) state.intrusion = true;

    if (/\b(do not|dont|never|not|no|keep (it|the hatch|the door) (closed|shut|locked|sealed)|close|seal|stay (inside|put)|wait|hold position)\b/.test(n) || /别开|不要开|不开|关闭|等救援/.test(n)) {
      return finish(state, 'safe');
    }
    if (repeated) return { reply: "It heard the signal again. It's trying to unlock the hatch. Should I keep it sealed?" };
    if (/\b(who (chose|picked|made|said|gave)|what (did i|was the last|were the last|happened)|how (did|was) (the call|we|it)|before (the line|we disconnected|it went quiet)|what did you ask|last call|first call|remember)\b/.test(n) || /上次|第一次|发生了什么|还记得|谁想的/.test(n)) {
      state.memoryChecked = true;
      state.trust = 1 + Number(Boolean(state.knocksChecked));
      const next = state.knocksChecked ? 'The rescue pod is here. Should I open the hatch?' : 'Ask me to knock twice. The inside panel can test the seal.';
      return { reply: 'You gave me the signal yourself. The voice outside repeated it before the line went quiet. ' + next };
    }
    if (/\b(knock|knocks|tap|twice|two times)\b/.test(n) || /敲|轻拍/.test(n)) {
      state.knocksChecked = true;
      state.trust = 1 + Number(Boolean(state.memoryChecked));
      const next = state.memoryChecked ? 'The rescue pod is here. Should I open the hatch?' : 'One more check. Ask me about our first call.';
      return { reply: 'Two knocks. The hull sensors agree with the relay. ' + next };
    }
    if (/\b(open|unlock|cycle|release|let (me|it) in)\b/.test(n) || /开门|打开|开启/.test(n)) {
      return finish(state, state.trust >= 2 && !state.intrusion ? 'rescued' : 'breached');
    }
    return { reply: 'The comms are breaking up. Ask what happened on our last call, ask me to knock twice, or tell me whether to open the hatch.' };
  }

  globalThis.LostSignalStory = { freshSession, addTurn, greeting };
})();
