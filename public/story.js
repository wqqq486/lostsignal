// Shared by the Node relay, the local HTML file and the hosted web experience.
(() => {
  'use strict';
  const lifetime = 72 * 60 * 60 * 1000;
  const endings = {
    safe: "All right. The hatch stays sealed. I hear you. Take a slow breath. There's no rush. I'm right here with you. We'll wait for the rescue pod together.",
    rescued: "The rescue pod is docked. Pressure is steady. I can finally let my shoulders drop. I'm safe. You came back for me. We're going home together.",
    breached: "Wait... that isn't you. The seal is open. Something is just beyond the hatch. Stay with me. I'm still here. I can hear you... the signal is fading."
  };

  function freshSession() {
    const now = Date.now();
    return { calls: 0, phase: 'awaiting_signal', secret: '', trust: 0, intrusion: false,
      memoryChecked: false, knocksChecked: false, createdAt: now, expiresAt: now + lifetime };
  }

  function greeting(state) {
    if (state.phase === 'awaiting_signal') {
      return "Hello? Can you hear me? My name is Lin Che. I've been alone on this channel for a while. Stay with me for a moment. Would you give me one small word we can use to find each other again?";
    }
    if (state.calls < 2) return "I heard something outside the hatch repeat our word. You don't need to say it again. I'm all right for now. When you're ready, call me back. I'll remember you.";
    return "I'm so glad you came back. Stay with me. I won't ask you to say our word again. Would you ask me what happened before the line went quiet?";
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
      if (!n) return { reply: 'Take your time. Any small word will do. Something just for us.' };
      state.secret = text.slice(0, 60);
      state.phase = 'signal_leaked';
      return { reply: "Thank you. I heard you. Wait... something outside just said it back in my voice. Okay. We don't need to say it again. Hang up, then call me back when you're ready. I'll remember you.", mode: 'recorded-signal' };
    }

    if (state.calls < 2) return { reply: greeting(state) };
    const signal = normalize(state.secret);
    const repeated = signal && (' ' + n + ' ').includes(' ' + signal + ' ');
    if (repeated) state.intrusion = true;

    if (/\b(do not|dont|never|not|no|keep (it|the hatch|the door) (closed|shut|locked|sealed)|close|seal|stay (inside|put)|wait|hold position)\b/.test(n) || /别开|不要开|不开|关闭|等救援/.test(n)) {
      return finish(state, 'safe');
    }
    if (repeated) return { reply: "It heard our word again. I think it's trying the lock. Stay with me. Should I keep the hatch sealed?" };
    if (/\b(who (chose|picked|made|said|gave)|what (did i|was the last|were the last|happened)|how (did|was) (the call|we|it)|before (the line|we disconnected|it went quiet)|what did you ask|last call|first call|remember)\b/.test(n) || /上次|第一次|发生了什么|还记得|谁想的/.test(n)) {
      state.memoryChecked = true;
      state.trust = 1 + Number(Boolean(state.knocksChecked));
      const next = state.knocksChecked ? 'The rescue pod is here. Would you like me to open the hatch?' : 'Would you ask me to knock twice? That will let me test the seal.';
      return { reply: 'You gave me the word. I heard you, and then something outside repeated it. You were right to be careful. ' + next };
    }
    if (/\b(knock|knocks|tap|twice|two times)\b/.test(n) || /敲|轻拍/.test(n)) {
      state.knocksChecked = true;
      state.trust = 1 + Number(Boolean(state.memoryChecked));
      const next = state.memoryChecked ? 'The rescue pod is here. Would you like me to open the hatch?' : 'One more check. Would you ask me what happened on our first call?';
      return { reply: 'Two knocks. Nice and clear. The hull sensors agree with you. Thank you for staying with me. ' + next };
    }
    if (/\b(open|unlock|cycle|release|let (me|it) in)\b/.test(n) || /开门|打开|开启/.test(n)) {
      return finish(state, state.trust >= 2 && !state.intrusion ? 'rescued' : 'breached');
    }
    return { reply: "The line is breaking up a little. That's all right. When you're ready, ask me what happened last time, ask for two knocks, or tell me what feels safest." };
  }

  globalThis.LostSignalStory = { freshSession, addTurn, greeting };
})();
