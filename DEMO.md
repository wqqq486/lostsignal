# LostSignal · live-demo recording script

**Target runtime: 1 minute 50 seconds.** The Twilio number, host, and OpenAI credentials must be configured before recording. Film one continuous end-to-end phone interaction and show a real inbound call. Do not present the browser simulation as a Twilio phone call.

## Script and shots

**0:00–0:12 · Start with the live call.** Show a phone dialing the real Twilio number. Show the agent answering, then let Lin's first line play through the phone.

> “Hello? Can you hear me? My name is Lin Che. I've been alone on this channel for a while. Stay with me for a moment. Would you give me one small word we can use to find each other again?”

**0:12–0:32 · The first call.** Say a word that you have not used elsewhere in the demo, such as “northstar.” Lin reacts to the signal. Show that the call ends.

**0:32–0:40 · The callback.** Dial the same number again. Start with a question about what happened before the line went quiet. Lin must recognize the event without repeating the private signal.

**0:40–1:18 · Test the clues.** Ask what happened on the first call. Then use the double-knock clue. Show the call carrying game state across the disconnect and a natural interruption or caller turn if possible.

**1:18–1:35 · Make the choice.** Tell Lin whether to open the hatch. Capture one complete story ending on the call.

**1:35–1:50 · Show the project.** Cut to the live architecture panel. Briefly point out Twilio ConversationRelay, the public repository, and the MIT license.

## Recording checklist

- Keep the final public video under three minutes. Make it viewable without sign-in.
- Show the live Twilio call in the first 10–15 seconds.
- Prepare the Twilio number and a quiet environment. Close noisy tabs and turn off notifications.
- Dial from a line Twilio can reach. Twilio does not support calls to or from mainland China, so record with a non-mainland number, a network phone service, or a remote tester on a video call.
- Have a second device film the phone speaker, or use a clear permitted screen recording of the real call.
- The signal state persists for 72 hours. Reset the demo via the in-app control between complete takes.
- Caption the video and verify the published link in a signed-out browser.

## Before recording

Confirm ConversationRelay is enabled on the Twilio account, the inbound webhook is reachable over HTTPS, the WebSocket connects, and a second inbound call remembers the first call's state. If using the optional language model, verify fallback behavior before filming. Do not include API keys, dashboard secrets, personal call details, or an unconfigured phone number in the video.
