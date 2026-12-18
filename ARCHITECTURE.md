# LostSignal · technical architecture

## Voice path

1. A caller dials the configured Twilio Voice number.
2. Twilio calls the signed `POST /voice` webhook. The server maps the inbound phone number to a pseudonymous HMAC key and creates or restores a time-limited story state.
3. The app returns TwiML that starts `<Connect><ConversationRelay>` and connects to `wss://PUBLIC_URL/conversationrelay`.
4. ConversationRelay sends a setup message and live transcription prompt messages over WebSocket. The Node server processes completed turns and returns JSON `text` messages for speech output.
5. The conversation ends when the caller hangs up. The compact story state remains for 72 hours so the callback can continue the mystery.

ConversationRelay uses Twilio's supported US-English Google Chirp 3 HD Aoede voice. In Microsoft Edge, the browser preview prefers the available US-English Microsoft Ava Natural neural voice. Voice names and playback support can vary between other browsers and devices.

## Request security

The inbound webhook and callback validate `X-Twilio-Signature` against the configured Twilio Auth Token and canonical `PUBLIC_URL`. The WebSocket upgrade validates the signature before switching protocols and accepts the ConversationRelay endpoint with either supported trailing-slash form. The public URL must match the externally configured Twilio URL, including scheme and hostname. The service fails closed in production when the Twilio Auth Token is missing.

`POST /api/outbound` requires a separate bearer token, validates E.164 numbers, and limits calls to three per source IP per ten minutes. It is disabled until Twilio credentials, a public URL, and an outbound trigger token are configured.

## Dialogue and game state

The built-in state machine controls the signal, remembered calls, evidence, trust, and three possible endings. It runs without an API key. With an OpenAI key, a short optional character-writing request is added to each non-ending turn. The model receives the scene direction and caller's latest utterance, but the state transitions and decisions stay in the local story engine. Calls time out after 72 hours. A mounted `/app/data` volume preserves state through redeploys.

## Components

- Node.js built-in HTTP server and RFC 6455 WebSocket framing. There are no runtime npm dependencies.
- Twilio Programmable Voice and ConversationRelay for telephony, STT, TTS, and turn-taking.
- Optional OpenAI Chat Completions API for dialogue variation.
- Static responsive web application for the project page and keyboard-accessible browser simulation.
- Local JSON state store for short-lived game state. Call transcripts, recordings, model usage, and caller numbers are not stored.
