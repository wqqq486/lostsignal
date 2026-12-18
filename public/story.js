// Shared by the Node relay, the local HTML file and the hosted web experience.
// Decisions are object-aware: "open" only counts when the caller names what to
// open, and a refusal cancels it. Ordinary phrases ("I don't know", "wait, what
// was that?") fall through to the hints instead of ending the story.
(() => {
  'use strict';
  const lifetime = 72 * 60 * 60 * 1000;
  const endings = {
    safe: "All right. The hatch stays sealed. I hear you. Take a slow breath. There's no rush. I'm right here with you. We'll wait for the rescue pod together.",
    rescued: "The rescue pod is docked. Pressure is steady. I can finally let my shoulders drop. I'm safe. You came back for me. We're going home together.",
    breached: "Wait... that isn't you. The seal is open. Something is just beyond the hatch. Stay with me. I'm still here. I can hear you... the signal is fading."
  };

  // Intent vocabulary. Keep these narrow: a broad word like "no" or "wait"
  // turns a worried caller into an instant ending.
  const OPEN_VERB = /\b(open|opening|opened|unlock|unlocking|unlocked|unseal|unsealing|release|releasing|cycle|cycling)\b/;
  const HATCH_NOUN = /\b(hatch|hatchway|door|airlock|seal|lock|pod|outside)\b/;
  const LET_IN = /\blet (her|him|it|them|me) (in|inside|through)\b/;
  const OPEN_ZH = /打开|开门|开舱|解锁|放进来|放她进来/;
  const HATCH_ZH = /舱门|舱盖|气闸门|门/;
  const NEGATION = /\b(no|not|dont|never|cant|cannot|wont|without)\b|不|别|勿/;
  const KEEP_SEALED = /\b(keep|leave|hold|remain|stay)\b[^.]{0,26}\b(sealed|closed|shut|locked|inside|put)\b/;
  const WAIT_OUT = /\b(wait (it )?out|lets wait|we wait|wait for (the )?rescue|hold position|stand by|sit tight)\b/;
  const SEAL_ZH = /别开|不要开|不开|关好|封住|等救援/;
  const MODAL = /\b(could|can|would|should|shall|maybe|is it safe|are you sure|do you think)\b/;
  const YES = /^(yes|yeah|yep|yup|sure|ok|okay|affirmative|do it|go ahead|please do|open it|打开|开吧)\b/;
  const NO = /^(no|nope|nah|not yet|dont|do not|keep it|leave it|stay|不|别)\b/;
  const MEMORY = /\b(who (chose|picked|made|said|gave)|what (did i|did we|was the last|were the last|was our|happened|do you remember)|how (did|was) (the call|we|it)|before (the line|we disconnected|it went quiet)|last call|first call|earlier call|remember|remind me|our word|the word i gave)\b|上次|第一次|发生了什么|还记得|谁想的|暗号/;
  const KNOCK = /\b(knock|knocks|knocking|tap|taps|twice|two times|double tap)\b|敲|轻拍/;
  // The first turn only counts as the signal word when it really is one. A
  // caller who opens with "hello?", "I'm not sure" or a full sentence should be
  // answered in character and asked again, not have the mystery collapse in
  // their first five seconds.
  const ASK = /\?|^(what|who|where|when|why|how|can|could|do|does|did|are|is|am|will|would|should|may|hello|hi|hey|anyone|anybody|somebody|sorry)\b|吗|呢|什么|谁|为什么|怎么|你在|有人/;
  const UNSURE = /\b(i dont know|dont know|not sure|unsure|no idea|i cant|cant decide|confused|what do you mean|i dont understand|whatever)\b|不知道|不确定|不明白|随便/;

  function freshSession() {
    const now = Date.now();
    return { calls: 0, phase: 'awaiting_signal', secret: '', trust: 0, intrusion: false,
      memoryChecked: false, knocksChecked: false, pending: null, turns: 0, createdAt: now, expiresAt: now + lifetime };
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
    state.pending = null;
    return { reply: endings[ending], ending };
  }

  function openEnding(state) {
    return state.trust >= 2 && !state.intrusion ? finish(state, 'rescued') : finish(state, 'breached');
  }

  // Returns 'open', 'seal', 'confirm-open' or null.
  function decisionIntent(n) {
    const openVerb = OPEN_VERB.test(n) || OPEN_ZH.test(n);
    const target = HATCH_NOUN.test(n) || LET_IN.test(n) || HATCH_ZH.test(n) || /\bopen it\b/.test(n);
    if (openVerb && target) {
      if (NEGATION.test(n)) return 'seal';
      return MODAL.test(n) ? 'confirm-open' : 'open';
    }
    if (KEEP_SEALED.test(n) || WAIT_OUT.test(n) || SEAL_ZH.test(n)) return 'seal';
    return null;
  }

  const fallbacks = [
    "The line is breaking up a little. That's all right. When you're ready, ask me what happened last time, ask for two knocks, or tell me what feels safest.",
    "I'm here. Take your time. Ask me what I remember, or have me test the seal with two knocks. When you know what you want, tell me about the hatch.",
    "I didn't catch that clearly. If it helps: ask what happened on our first call, ask me to knock twice, or tell me to keep the hatch sealed or open it."
  ];

  function addTurn(state, rawText) {
    state.expiresAt = Date.now() + lifetime;
    if (Object.hasOwn(endings, state.phase)) return finish(state, state.phase);
    const text = String(rawText || '').trim().slice(0, 500);
    const n = normalize(text);
    if (state.phase === 'awaiting_signal') {
      if (!n) return { reply: 'Take your time. Any small word will do. Something just for us.' };
      if (UNSURE.test(n)) {
        return { reply: "Then don't reach for a clever one. Anything you won't forget. A colour. A street. A name. One word, and I'll keep it." };
      }
      if (ASK.test(n)) {
        return { reply: "No, don't ask me that yet. Questions carry further than words out here. First, one small word. Something only we two know." };
      }
      const words = n.split(' ').filter(Boolean);
      if (words.length > 4) {
        return { reply: "That's a sentence. A sentence is too heavy to carry through this much static. Give me one word instead." };
      }
      state.secret = text.slice(0, 60);
      state.phase = 'signal_leaked';
      return { reply: `Thank you. I heard you — “${state.secret}”. Wait... something outside just said it back in my voice. Okay. We don't need to say it again. Hang up, then call me back when you're ready. I'll remember you.`, mode: 'recorded-signal' };
    }

    if (state.calls < 2) return { reply: greeting(state) };
    state.turns += 1;

    const signal = normalize(state.secret);
    const repeated = Boolean(signal) && (' ' + n + ' ').includes(' ' + signal + ' ');
    if (repeated) state.intrusion = true;

    // 1. Answer to the question Lin just asked ("Do you want me to open it?").
    if (state.pending) {
      const pending = state.pending;
      state.pending = null;
      if (YES.test(n)) return pending === 'open' ? openEnding(state) : finish(state, 'safe');
      if (NO.test(n)) return pending === 'open' ? finish(state, 'safe') : openEnding(state);
    }

    // 2. An explicit decision about the hatch.
    const decision = decisionIntent(n);
    if (decision === 'seal') return finish(state, 'safe');
    if (decision === 'open') return openEnding(state);
    if (decision === 'confirm-open') {
      state.pending = 'open';
      return { reply: "Say the word and I'll cycle it. Do you want me to open the hatch?" };
    }

    // 3. The thing outside repeating the caller's word.
    if (repeated) return { reply: "It heard our word again. I think it's trying the lock. Stay with me. Should I keep the hatch sealed?" };

    // 4. Clues the caller can test in either order.
    if (MEMORY.test(n)) {
      state.memoryChecked = true;
      state.trust = 1 + Number(Boolean(state.knocksChecked));
      const next = state.knocksChecked ? 'The rescue pod is here. Would you like me to open the hatch?' : 'Would you ask me to knock twice? That will let me test the seal.';
      return { reply: 'You gave me the word. I heard you, and then something outside repeated it. You were right to be careful. ' + next };
    }
    if (KNOCK.test(n)) {
      state.knocksChecked = true;
      state.trust = 1 + Number(Boolean(state.memoryChecked));
      const next = state.memoryChecked ? 'The rescue pod is here. Would you like me to open the hatch?' : 'One more check. Would you ask me what happened on our first call?';
      return { reply: 'Two knocks. Nice and clear. The hull sensors agree with you. Thank you for staying with me. ' + next };
    }

    // 5. Nothing matched. Keep the line warm and point at the next step.
    if (OPEN_VERB.test(n)) return { reply: "Open what? Say it plainly and I'll do it. The hatch is the only door I have left." };
    return { reply: fallbacks[(state.turns - 1) % fallbacks.length] };
  }

  globalThis.LostSignalStory = { freshSession, addTurn, greeting };
})();
