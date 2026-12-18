# LostSignal

**The line remembers.**

LostSignal is a voice-first science-fiction mystery told across two calls. A stranded astronaut asks the caller to choose a private signal word. The word carries into the next call, where questions and small actions build trust and shape the ending. It is designed for the Twilio Voice AI Hackathon, Track 2, Voice-First NPC.

The project includes a working browser simulation, a Twilio ConversationRelay voice agent, optional OpenAI dialogue, an original key visual, and a complete submission and recording kit. Lin's revised performance uses warmer dialogue, gentler pauses and quieter reassurance. In supported browsers, playback prefers Microsoft's natural US-English Ava voice. The real telephone line uses Twilio's supported Google Chirp 3 HD US-English Aoede voice. Phone service requires an enabled, configured Twilio account and must be auditioned live before release.

## Start the experience

**Play without setup** — Open `LostSignal.html` in Edge, or serve the project with `node server.mjs` and open `http://127.0.0.1:3000`. Select **Answer the call**, type a word or pick the sample, then select **Hang up & call back**. The story works locally with no account or installation. Edge offers a natural US-English female voice. In other browsers, the available English voice varies by device. Captions and clickable replies work without audio. The single-file demo never contacts Twilio or an AI text API. It uses browser storage when available and otherwise keeps progress in this tab.

**Run the server** — Use Node.js 20 or later. No `npm install` is needed. The default local binding is `127.0.0.1`. Run `node build-offline.mjs` to rebuild the single-file edition.

**Run automated checks** — `npm run check` verifies JavaScript syntax. `npm test` runs the server, story and voice configuration checks with an isolated temporary data directory.

```sh
node server.mjs
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000) while the service is running. The server-backed version uses the same controls. Ask Lin about the previous call, use the two-knock prompt, and choose what happens to the airlock. In supported browsers, the app prefers the natural English US Ava voice. This remains an interactive browser simulation, separate from the live Twilio telephone call.

An optional OpenAI API key adds generated character dialogue to the rule-based story. Without a key, the built-in dialogue runs locally.

## Live Twilio setup

1. Create a Twilio account, buy or configure a voice-enabled number, and complete ConversationRelay onboarding in the Twilio console. Accept the required AI/ML features addendum. ConversationRelay is not available on trial accounts under the current hackathon rules. Ask for the hackathon credit by **January 22, 2027 at 12:00 p.m. Pacific Time** if eligible. Credits are limited and requests are not guaranteed.
2. Deploy this Node service to an HTTPS host that supports WebSocket upgrades. Attach persistent storage at `/app/data` so a call's signal remains available after restarts. Set `PUBLIC_URL` to the exact public HTTPS origin without a trailing slash.
3. Copy `.env.example` settings into the host's secret environment configuration. Set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`, `PUBLIC_PHONE_NUMBER`, and a stable random `APP_SECRET`. `OPENAI_API_KEY` is optional. Use a separate, high-entropy `OUTBOUND_TRIGGER_TOKEN` only if you plan to share the protected outbound trigger.
4. In Twilio's phone-number configuration, set the incoming voice webhook to `https://YOUR-HOST/voice`, HTTP POST. The app returns TwiML and connects the call to `wss://YOUR-HOST/conversationrelay` through ConversationRelay.
5. Test from a permitted phone number. Check the Twilio debugger and service logs if the call is rejected. Signature verification uses the canonical `PUBLIC_URL`, including its host and path. Behind a proxy, make sure the Twilio URL matches the public URL exactly.

Do not check in `.env`, account credentials, phone numbers used for private demos, outbound tokens, or caller transcripts. An optional outbound judge call is enabled through `POST /api/outbound`, with an `Authorization: Bearer YOUR_OUTBOUND_TRIGGER_TOKEN` header and a JSON body containing an international E.164 number. Add the browser session's `sessionId` to that body to continue the same story on the phone, so a caller who chose a word online does not start over. For judges, the public callback page at `/call` does the same thing without a token: they enter a number, the relay rings it, and their browser session carries over. It is limited to two calls per hour per IP and twenty calls per day (`CALLBACK_PER_IP`, `CALLBACK_DAILY_LIMIT`). The public endpoints are also rate limited with `TURN_PER_IP` and `TURN_PER_SESSION`. It accepts at most three requests per source IP every ten minutes. The token must be shared securely with testers. Twilio account and number restrictions still apply.

## Architecture

```text
Caller
  │ PSTN voice call
  ▼
Twilio Voice number ── POST /voice ──► TwiML <Connect><ConversationRelay>
                                            │
                               wss://HOST/conversationrelay
                                            │ setup + final prompt turns
                                            ▼
                              Node.js story and trust engine
                                   │              │
                    optional OpenAI API       local browser simulation
                                   │
                     persistent game state in data/sessions.json
```

Twilio handles speech recognition, speech synthesis, and live call turn-taking. The server validates Twilio's signature on both the incoming voice webhook and the WebSocket handshake. The agent processes completed ConversationRelay prompt turns and returns speakable text. The story rules, trust checks, and three outcomes remain deterministic even when OpenAI dialogue is enabled.

Game state is keyed by an HMAC of the caller's number, with an `APP_SECRET`. The number and call transcript are not saved. The signal phrase and a small amount of game state are saved for up to 72 hours. It is automatically removed on a later save after expiration. Browser-session state is kept in local storage and expires on the same schedule. No call recording is configured. The product is an interactive fiction experience and is not an emergency service.

## Deploy with Railway

Railway supplies HTTPS, a public domain and WebSocket upgrades, which is exactly what ConversationRelay needs. `railway.json` already builds from the included `Dockerfile`.

1. Push this folder to a public GitHub repository. `LICENSE` and `README.md` stay at the root so the license badge shows on the repository page.
2. In Railway: **New Project → Deploy from GitHub repo** and pick the repository. The first build takes about two minutes.
3. **Settings → Networking → Generate Domain.** Copy that domain; it is `PUBLIC_URL`. Use the exact origin, lower-case, with no trailing slash.
4. Under **Variables**, add:
   - `PUBLIC_URL` — the generated domain, `https://…`
   - `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` — from the Twilio console
   - `TWILIO_PHONE_NUMBER`, `PUBLIC_PHONE_NUMBER` — the same E.164 number unless the public one differs
   - `APP_SECRET` — a long random value, for example `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
   - optional: `OPENAI_API_KEY`, `OPENAI_MODEL`, `OUTBOUND_TRIGGER_TOKEN`, `CALLBACK_PER_IP`, `CALLBACK_DAILY_LIMIT`
5. Add a **Volume** mounted at `/app/data`. Without it, every redeploy forgets the signal word and the callback starts over.
6. Redeploy, then open `https://YOUR-DOMAIN/healthz`. It should answer `{"status":"ok"}`.
7. In the Twilio console, set the number's **A call comes in** webhook to `https://YOUR-DOMAIN/voice`, HTTP POST.
8. Open `https://YOUR-DOMAIN/call` on a phone and request a callback.

Do not set the port yourself: the container listens on the `PORT` Railway injects, and binding moves to `0.0.0.0` as soon as `PUBLIC_URL` exists. If `/voice` answers "Call verification failed", `PUBLIC_URL` and the console webhook differ somewhere — check scheme, host, and any `/voice` path duplication.

## Deploy with Docker (alternative)

```sh
docker build -t lostsignal .
docker run --rm -p 3000:3000 \
  -e PUBLIC_URL=https://YOUR-HOST \
  -e TWILIO_ACCOUNT_SID=AC... \
  -e TWILIO_AUTH_TOKEN=... \
  -e TWILIO_PHONE_NUMBER=+1... \
  -e PUBLIC_PHONE_NUMBER=+1... \
  -e APP_SECRET=REPLACE_WITH_A_LONG_RANDOM_VALUE \
  -v lostsignal_data:/app/data \
  lostsignal
```

Without a persistent `/app/data` volume, calls made after a restart cannot recover the prior signal. Health checks can use `GET /healthz`.

## Submission kit

- [Devpost description](SUBMISSION.md)
- [Demo recording script and shot list](DEMO.md)
- [Architecture and setup notes](ARCHITECTURE.md)
- [MIT License](LICENSE)

The live call number, publicly accessible repository URL, and public YouTube demo must be filled in after an account owner connects Twilio, deploys this app, and records a working live call. No Twilio credentials, live phone number, public repository, or YouTube upload are included in this local project.

## License

MIT. See [LICENSE](LICENSE).
