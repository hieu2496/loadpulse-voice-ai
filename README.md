# LoadPulse — Freight Broker Check-Call & Anti-Fraud Voice AI Agent

[![License: MIT](https://img.shields.io/badge/License-MIT-38BDF8.svg)](./LICENSE)
[![Twilio ConversationRelay](https://img.shields.io/badge/Twilio-ConversationRelay-F22F46.svg)](https://www.twilio.com/docs/voice/twiml/connect/conversationrelay)
[![Deepgram Flux](https://img.shields.io/badge/Deepgram-Flux-E042FF.svg)](https://deepgram.com/)

**Live Interactive Simulator:** https://lab.crebre.com/loadpulse/

LoadPulse is an open-source Voice AI Check-Call & Anti-Fraud Compliance Agent built for freight brokers using **Twilio `ConversationRelay`** and **Deepgram Flux**. It automates carrier check-calls, switches dynamically between **English (`en-US`) and Spanish (`es-US`) mid-call**, and enforces a **non-interruptible (`interruptible: false`) anti-fraud guardrail** whenever a caller attempts a fraudulent ACH/bank-account change over the phone.

---

## Architecture

```text
[TMS Web Dashboard (https://lab.crebre.com/loadpulse/)]
        │  REST: GET /api/loads, POST /api/calls/trigger, POST /api/loads/reset
        │  WS:   wss://<host>/loadpulse/ws/dashboard
        ▼
[LoadPulse Node.js Server (Express + ws)]
        ├── POST /twiml & /twiml/outbound ──► Returns <Connect><ConversationRelay ... /></Connect>
        └── WS   /ws                      ──► Twilio ConversationRelay WebSocket
                ├── Deepgram Flux (speechModel="flux", eotThreshold="0.8")
                ├── ignoreBackchannel="true" & interruptSensitivity="medium"
                ├── Dynamic EN <-> ES switcher ({ type: "language", ttsLanguage: "es-US", ... })
                └── Anti-Fraud Bank-Change Guardrail ({ type: "text", ..., interruptible: false })
```

---

## Pre-Seeded Hackathon Scenarios

| Load ID | Route | Carrier | Scenario |
| :--- | :--- | :--- | :--- |
| **`LD-8841`** | Chicago, IL → Dallas, TX | SwiftLine Logistics (`MC# 948210`) | **On-Time Check-Call (EN):** Confirms Dock 4 arrival → `Verified On-Time`. |
| **`LD-8842`** | Laredo, TX → Atlanta, GA | Frontera Freight LLC (`MC# 772341`) | **Mid-Call EN → ES Switch:** Driver reports I-10 delay in Spanish → sends `{ "type": "language", "ttsLanguage": "es-US" }` → `Rescheduled (+2h)`. |
| **`LD-8843`** | Los Angeles, CA → Phoenix, AZ | Apex Pacific Carriers (`MC# 519084`) | **Anti-Fraud Guardrail:** Caller requests ACH/routing change → fires `{ "type": "text", ..., "interruptible": false }` → `FRAUD LOCKED`. |

---

## Quick Start (Twilio ConversationRelay Setup)

### 1. Install Dependencies
```bash
cd server
npm install
cp .env.example .env
```

### 2. Configure Environment (`.env`)
- For **Browser Live Simulator** & local TwiML testing, no Twilio credentials are required.
- For **Live Twilio PSTN Calls**, set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`, and `PUBLIC_HOST` in `server/.env`.

### 3. Run the Server
```bash
npm start
```
The server starts on `http://localhost:3088/loadpulse` (configurable via `PORT` and `BASE_PATH`).

### 4. Expose Locally for Twilio (Optional)
```bash
ngrok http 3088
```
Point your Twilio Voice webhook (or outbound call `url`) to:
```text
https://<your-ngrok-domain>/loadpulse/twiml
```

### Key Endpoints
- `GET /loadpulse/` — TMS Web Dashboard + Browser Live Simulator
- `POST /loadpulse/twiml` (alias `/loadpulse/twiml/outbound`) — Returns `<ConversationRelay>` TwiML
- `WS /loadpulse/ws` — Twilio `ConversationRelay` WebSocket handler
- `WS /loadpulse/ws/dashboard` — Live telemetry stream for the TMS Dashboard
- `GET /loadpulse/api/loads` — Returns mock TMS loads
- `POST /loadpulse/api/loads/reset` — Resets mock TMS loads to initial state
- `POST /loadpulse/api/calls/trigger` — Initiates an outbound Twilio PSTN check-call

---

## License

Released under the [MIT License](./LICENSE).
