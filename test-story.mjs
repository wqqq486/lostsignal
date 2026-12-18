// Regression suite for the story engine's intent matching.
// Every phrase below is something a real caller might say. If a benign phrase
// ends the story, that is a failed run: it means a worried player gets cut off.
import assert from 'node:assert/strict';
import './public/story.js';

const S = globalThis.LostSignalStory;

function call2(overrides = {}) {
  const state = S.freshSession();
  state.secret = 'Northstar';
  state.calls = 2;
  state.phase = 'signal_leaked';
  return Object.assign(state, overrides);
}

const cluesDone = () => call2({ memoryChecked: true, knocksChecked: true, trust: 2 });

// 1. Ordinary speech must never end the story.
const benign = [
  "I don't know",
  'no idea',
  'not sure',
  "I'm not sure, what do you think?",
  "I don't understand",
  "Don't be scared",
  'Wait, what was that noise?',
  "You're close, hang on",
  "Close the channel for a second, I can't hear",
  'No, no, tell me more first',
  'open up, talk to me',
  'Can you hear me?',
  'Are you okay?',
  'How long have you been alone?',
  'Tell me about the station',
  'nothing happened',
  "I'm scared",
  'what should I do?',
  "Don't hang up",
  'I cant hear you',
  'hello',
  'No problem',
  "I don't know what to do"
];
for (const phrase of benign) {
  const result = S.addTurn(cluesDone(), phrase);
  assert.equal(result.ending, undefined, `benign phrase ended the story: "${phrase}"`);
}

// 2. Clear decisions do end the story, with the right outcome.
const decisions = [
  // phrase, starting state, expected ending
  ['Open the hatch.', cluesDone(), 'rescued'],
  ['open the rescue hatch', cluesDone(), 'rescued'],
  ['Keep the hatch sealed.', cluesDone(), 'safe'],
  ["Don't open the hatch", cluesDone(), 'safe'],
  ['do not open it yet, wait', cluesDone(), 'safe'],
  ['I do not want to open it', cluesDone(), 'safe'],
  ['leave it closed', cluesDone(), 'safe'],
  ["let's wait it out", cluesDone(), 'safe'],
  ['别开舱门', cluesDone(), 'safe'],
  ['打开舱门', cluesDone(), 'rescued'],
  // Opening with no verified clues is the bad ending.
  ['open the hatch', call2(), 'breached'],
  ['open the hatch', call2({ memoryChecked: true, trust: 1 }), 'breached'],
  // The thing outside repeating the signal spoils the rescue.
  ['open the hatch', call2({ memoryChecked: true, knocksChecked: true, trust: 2, intrusion: true }), 'breached']
];
for (const [phrase, state, expected] of decisions) {
  const result = S.addTurn(state, phrase);
  assert.equal(result.ending, expected, `"${phrase}" should end as ${expected}, got ${result.ending}`);
}

// 3. A question about opening asks first, then obeys the answer.
{
  const state = cluesDone();
  const ask = S.addTurn(state, 'could you open the door?');
  assert.equal(ask.ending, undefined, 'a question should not open the hatch by itself');
  assert.equal(state.pending, 'open', 'the question should wait for a yes/no');
  assert.match(ask.reply, /do you want me to open/i);
  assert.equal(S.addTurn(state, 'yes').ending, 'rescued');
}
{
  const state = cluesDone();
  S.addTurn(state, 'should I open the hatch?');
  assert.equal(S.addTurn(state, 'no').ending, 'safe', 'answering no must seal the hatch');
}
{
  const state = cluesDone();
  S.addTurn(state, 'would you open the hatch?');
  const other = S.addTurn(state, 'what happened on our first call?');
  assert.equal(state.pending, null, 'an unrelated answer should clear the pending question');
  assert.match(other.reply, /gave me the word/i);
}

// 4. The signal word itself is remembered, and saying it is not a decision.
{
  const state = cluesDone();
  const result = S.addTurn(state, 'Northstar');
  assert.equal(result.ending, undefined);
  assert.equal(state.intrusion, true);
  assert.match(result.reply, /heard our word again/i);
}

// 5. Clues work in either order and build the same trust.
{
  const state = call2();
  const first = S.addTurn(state, 'What happened before the line went quiet?');
  assert.match(first.reply, /gave me the word/i);
  assert.match(first.reply, /knock twice/i);
  assert.equal(state.trust, 1);
  const second = S.addTurn(state, 'knock twice on the panel');
  assert.match(second.reply, /two knocks/i);
  assert.match(second.reply, /open the hatch/i);
  assert.equal(state.trust, 2);

  const reverse = call2();
  S.addTurn(reverse, 'knock twice');
  assert.equal(reverse.trust, 1);
  const later = S.addTurn(reverse, 'what happened last call?');
  assert.match(later.reply, /gave me the word/i);
  assert.equal(reverse.trust, 2);
}

// 6. The first call records the signal and hands off to the callback.
{
  const state = S.freshSession();
  state.calls = 1; // the /voice webhook and /api/session set this before the turn
  const result = S.addTurn(state, 'Northstar');
  assert.match(result.reply, /call me back when you're ready/i);
  assert.equal(state.phase, 'signal_leaked');
  const again = S.addTurn(state, 'anything else');
  assert.match(again.reply, /call me back|glad you came back/i);
}

// 7. An ending is stable: further turns repeat it instead of drifting.
{
  const state = cluesDone();
  S.addTurn(state, 'open the hatch');
  const again = S.addTurn(state, 'open the hatch');
  assert.equal(again.ending, 'rescued');
}

// 8. Opening chatter must not be swallowed as the signal word.
{
  const chatty = ['Hello?', 'Are you there?', "I'm not sure", 'What do you mean?',
    'I do not know what to say', 'Hi, this is weird', 'sorry, who is this'];
  for (const phrase of chatty) {
    const state = S.freshSession();
    state.calls = 1;
    const result = S.addTurn(state, phrase);
    assert.equal(state.phase, 'awaiting_signal', `"${phrase}" must not become the word`);
    assert.equal(state.secret, '', `"${phrase}" must not be stored`);
    assert.equal(result.ending, undefined);
    assert.match(result.reply, /word/i, `"${phrase}" should be answered with a nudge`);
  }

  // A real one-to-four word answer still records and hands off.
  const ok = S.freshSession();
  ok.calls = 1;
  assert.match(S.addTurn(ok, 'lighthouse').reply, /call me back when you're ready/i);
  assert.equal(ok.secret, 'lighthouse');

  // Sentences are too long to carry.
  const long = S.freshSession();
  long.calls = 1;
  S.addTurn(long, 'I think maybe the light above the door is blinking again');
  assert.equal(long.phase, 'awaiting_signal');
}

console.log(JSON.stringify({
  status: 'PASS',
  checks: [
    `${benign.length} ordinary phrases stay in the story`,
    `${decisions.length} explicit decisions resolve to the right ending`,
    'open questions wait for a yes/no',
    'saying the signal word is not a decision',
    'clues work in either order',
    'first call hands off to the callback',
    'endings stay stable',
    'opening chatter is answered instead of becoming the word'
  ]
}, null, 2));
