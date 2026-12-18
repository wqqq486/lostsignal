# LostSignal · Devpost submission

## Project description

**The line remembers.**

You dial a channel on a failing space station, and Lin Che picks up. She asks for one word she can use to recognize your voice. Then the line goes quiet. When you call back, she remembers the word without you saying it — and so does something outside the airlock.

LostSignal is a voice-first, two-call science-fiction mystery for anyone who enjoys immersive audio stories, interactive fiction, and small choices with consequences. Talk naturally with Lin Che, look for clues, and decide whether to trust what you hear. Your signal carries across the disconnect, and your choices lead to rescue, a sealed hatch, or a lost signal.

Built for the Twilio Voice AI Hackathon, Track 2. An incoming Twilio Voice call connects through Twilio ConversationRelay to a Node.js agent. ConversationRelay handles live speech recognition, speech synthesis, and conversational turn-taking. A small narrative engine keeps the character state between calls, evaluates clues, and controls the endings. Optional OpenAI dialogue can vary Lin's delivery, while the decision rules keep the mystery playable without an API key.

The project also includes a browser simulation, an optional protected outbound-call trigger, and a responsive website. Call state is kept for 72 hours. LostSignal saves no recordings or call transcripts.

## Built with

Twilio Programmable Voice, Twilio ConversationRelay, Node.js, WebSocket, and an optional OpenAI API integration.

## Links to complete for entry

- Public source repository: **[ADD PUBLIC REPOSITORY URL]**
- Live phone number, or the callback page at **[ADD /call URL]** where judges enter a number and the relay calls them back
- Public YouTube demo, under three minutes: **[ADD VIDEO URL]**

Before submitting, deploy the app, test the actual phone call, upload the video publicly, and replace every bracketed field. The browser simulation demonstrates the story and web design. It does not substitute for the live Twilio call required by the hackathon.
