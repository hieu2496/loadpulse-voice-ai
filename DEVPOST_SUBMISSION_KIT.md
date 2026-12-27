# LoadPulse — Devpost Submission Kit

> **Hackathon:** Twilio $30,000 Voice AI Hackathon (Submission Deadline: January 25, 2027)  
> **Prepared for:** Direct copy-paste into Devpost submission form + 2-minute demo video recording

---

## 1. Quick-Fill Metadata

- **Project Name:** LoadPulse
- **Tagline (Elevator Pitch):** Autonomous freight broker check-call & anti-fraud Voice AI agent powered by Twilio ConversationRelay and Deepgram Flux—featuring mid-call EN ↔ ES switching and a non-interruptible ACH fraud guardrail.
- **Live Demo / Interactive Simulator URL:** https://lab.crebre.com/loadpulse/
- **Public GitHub Repository:** https://github.com/hieu2496/loadpulse-voice-ai
- **License:** MIT

---

## 2. Built With (Devpost Tags)

`twilio` · `twilio-conversationrelay` · `deepgram` · `deepgram-flux` · `google-cloud-tts` · `node.js` · `express` · `websockets` · `javascript` · `html5` · `css3` · `twiml`

---

## 3. Devpost Markdown Story Sections

*(Copy each section below directly into the corresponding Devpost submission fields.)*

### Inspiration

In U.S. freight brokerage, operations teams spend hours every day making repetitive **carrier check-calls** ("Are you on time for Dock 4?", "What is your updated ETA?") across noisy highway connections, bilingual driver fleets, and high-value loads.

At the same time, the logistics industry is facing a surge in **wire, QuickPay, and ACH payment-diversion fraud**, where bad actors impersonate carriers over the phone and pressure dispatchers or automated workflows into changing bank routing numbers mid-call.

We built **LoadPulse** to solve both problems at once using **Twilio `ConversationRelay`**:
1. Give drivers a natural, low-latency voice experience on noisy roadways with **Deepgram Flux** turn-taking and instant mid-call **English ↔ Spanish (`en-US` ↔ `es-US`)** switching.
2. Give brokers deterministic, zero-tolerance compliance protection with a **non-interruptible (`interruptible: false`) anti-fraud guardrail** that locks payouts the moment a caller asks to change banking, routing, or ACH details.

---

### What it does

**LoadPulse** is an end-to-end Voice AI Freight Check-Call & Anti-Fraud Compliance Agent paired with a live Transportation Management System (TMS) dashboard (`https://lab.crebre.com/loadpulse/`):

- **Automated Outbound & Interactive Check-Calls:** Connects to carriers via Twilio PSTN (`POST /api/calls/trigger` → `POST /twiml/outbound`) or runs directly in the **Browser Simulator** with live WebSocket frame inspection and optional Web Speech API audio playback.
- **Noise-Resilient Turn-Taking (Deepgram Flux):** Configured with `speechModel="flux"`, `eotThreshold="0.8"`, `ignoreBackchannel="true"`, and `interruptSensitivity="medium"` so highway road noise and driver backchannels ("uh-huh", "yeah") do not prematurely cut off responses.
- **Dynamic Mid-Call EN ↔ ES Language Switching:** When a driver responds in Spanish (e.g., reporting traffic on I-10), LoadPulse emits a `ConversationRelay` `{ "type": "language", "ttsLanguage": "es-US", "transcriptionLanguage": "es-US" }` control frame mid-call—continuing the conversation seamlessly in Spanish without dropping or transferring the call.
- **Non-Interruptible Anti-Fraud Bank-Change Guardrail:** If a caller mentions ACH, routing numbers, wire transfers, QuickPay updates, or bank account changes, LoadPulse immediately locks the carrier profile (`FRAUD LOCKED`), writes an audit entry, and transmits a `{ "type": "text", ..., "interruptible": false }` compliance warning so the caller cannot barge in or talk over the security notice.
- **Real-Time TMS State & Telemetry:** Exposes `/api/loads`, `/api/loads/:id`, `/api/loads/reset`, and a live `/ws/dashboard` telemetry stream that updates the Active Loads TMS Board, KPI strip, and Live TMS JSON State panel in real time.

#### Pre-Seeded Hackathon Scenarios
| Load ID | Route & Carrier | Scenario | Expected Outcome |
| :--- | :--- | :--- | :--- |
| **`LD-8841`** | Chicago, IL → Dallas, TX · SwiftLine Logistics (`MC# 948210`) | **On-Time Check-Call (EN)** | Confirms Dock 4 arrival at 14:30 CST → `Verified On-Time` |
| **`LD-8842`** | Laredo, TX → Atlanta, GA · Frontera Freight LLC (`MC# 772341`) | **Mid-Call EN → ES Switch** | Driver reports I-10 delay in Spanish → `{ type: "language", ttsLanguage: "es-US" }` → `Rescheduled (+2h)` |
| **`LD-8843`** | Los Angeles, CA → Phoenix, AZ · Apex Pacific Carriers (`MC# 519084`) | **Anti-Fraud Guardrail ($142k Load)** | Caller requests QuickPay/ACH update → `{ type: "text", interruptible: false }` → `FRAUD LOCKED` |

---

### How we built it

LoadPulse consists of a single-process Node.js (`>=18`) server (`server/server.js`) using **Express** and **`ws`** alongside a zero-build single-file TMS web dashboard (`index.html`).

1. **TwiML & Twilio `ConversationRelay` Configuration (`buildConversationRelayTwiml`):**
   - `POST /twiml` and `POST /twiml/outbound` return a `<Connect><ConversationRelay>` XML document pointing to `wss://<host>/loadpulse/ws?loadId=<LOAD_ID>`.
   - Key attributes configured in TwiML:
     - `transcriptionProvider="Deepgram"`
     - `speechModel="flux"`
     - `eotThreshold="0.8"`
     - `ignoreBackchannel="true"`
     - `interruptSensitivity="medium"`
     - `ttsProvider="Google"`, `voice="en-US-Journey-F"`
     - `dtmfDetection="true"` (allowing keypad `1` fallback confirmation)
     - Nested `<Language code="es-US" ttsProvider="Google" voice="es-US-Journey-F" transcriptionProvider="Deepgram" speechModel="nova-2-general" />`

2. **Dual WebSocket Architecture (`relayWss` & `dashboardWss`):**
   - A single HTTP server upgrades `/ws` for **Twilio `ConversationRelay`** media/control frames (`setup`, `prompt`, `interrupt`, `dtmf`) and `/ws/dashboard` to broadcast live `RELAY_INBOUND`, `RELAY_OUTBOUND`, `LANG_SWITCH`, `FRAUD_LOCKED`, and `LOAD_UPDATED` events to the browser.

3. **Deterministic Guardrail & Language Pipeline (in `/ws` `prompt` handler):**
   - **Priority 1 — Anti-Fraud Bank-Change Guardrail:** Evaluates `FRAUD_REGEX` (`routing`, `bank account`, `ach`, `wire transfer`, `quickpay`, `change payment`, `update bank`, `new account`, `cuenta bancaria`, `cambiar banco`) *before* any scheduling logic. Marks `load.fraudLocked = true`, sets `status = 'FRAUD LOCKED'`, appends to `load.auditLog`, and emits `{ type: 'text', token: warningText, last: true, interruptible: false }`.
   - **Priority 2 — Dynamic EN ↔ ES Switcher:** Matches `SPANISH_REGEX` / `ENGLISH_REGEX` and sends `{ type: 'language', ttsLanguage: 'es-US', transcriptionLanguage: 'es-US' }` (or `'en-US'`) over the active WebSocket.
   - **Priority 3 — Check-Call State Machine:** Evaluates `DELAY_REGEX` (`Rescheduled (+2h)`) and `ON_TIME_REGEX` (`Verified On-Time`), mutates the `/api/loads` state, and responds with a localized confirmation prompt.

4. **TMS REST API & Interactive Simulator (`index.html` + `/api/loads`):**
   - `GET /api/loads` and `GET /api/loads/:id` serve live load records; `POST /api/loads/reset` restores the three pre-seeded loads; `POST /api/calls/trigger` initiates real outbound PSTN calls via the `twilio` Node SDK when credentials are configured.
   - The frontend (`index.html`) provides a **Browser Simulator** and **Live Twilio PSTN** toggle, a **Deepgram Flux Turn-Taking** waveform indicator, a **ConversationRelay WebSocket Frame Inspector**, and a **Live TMS JSON State** viewer.

---

### Challenges we ran into

- **Preventing false turn completions in highway noise:** Drivers frequently pause mid-sentence or say "uh-huh" / "yeah" while checking traffic. Tuning `speechModel="flux"` with `eotThreshold="0.8"` and `ignoreBackchannel="true"` kept the agent from cutting drivers off prematurely.
- **Ensuring the fraud warning cannot be talked over:** Social-engineering callers often try to interrupt or redirect the agent as soon as a policy refusal begins. Enforcing the fraud check ahead of all state-machine branches and explicitly setting `interruptible: false` on the outbound `ConversationRelay` `text` frame guarantees the compliance warning plays to completion while the carrier profile is locked.
- **Making the hackathon demo instantly verifiable without PSTN friction:** Judges and reviewers don't always have a Twilio phone number or ngrok tunnel handy when evaluating submissions. Building a 1:1 **Browser Simulator** alongside the real Twilio `ConversationRelay` WebSocket & `/api/calls/trigger` backend lets anyone inspect the exact JSON control frames and TMS mutations in seconds at `https://lab.crebre.com/loadpulse/`.

---

### Accomplishments that we're proud of

- **Zero-drop bilingual mid-call switching:** Switching `ttsLanguage` and `transcriptionLanguage` between `en-US` and `es-US` live inside a single `ConversationRelay` session via `{ "type": "language" }`.
- **Protocol-level compliance enforcement:** Using `ConversationRelay`'s native `interruptible: false` flag paired with an immediate TMS `FRAUD LOCKED` state transition and audit log entry.
- **Full-stack transparency:** Shipping an open-source, MIT-licensed server (`server/server.js`) and live interactive TMS (`https://lab.crebre.com/loadpulse/`) with a real-time WebSocket Frame Inspector so every `setup`, `prompt`, `language`, and `text` frame is visible as it happens.

---

### What we learned

- **`ConversationRelay` is ideal for compliance-critical voice workflows:** Separating speech/turn-taking (`Deepgram Flux` + `eotThreshold` + `ignoreBackchannel`) from deterministic business rules over a plain WebSocket lets us enforce hard security guardrails in code rather than relying solely on LLM prompt adherence.
- **Inspectable protocol telemetry accelerates debugging:** Streaming `RELAY_INBOUND` and `RELAY_OUTBOUND` frames to `/ws/dashboard` made verifying edge cases—like `interruptible: false` and `language` switches—dramatically faster.

---

### What's next

- **Carrier Caller-ID & MC# Reputation Scoring:** Cross-referencing inbound/outbound `callSid` metadata and carrier MC numbers against FMCSA verification records before unlocking QuickPay.
- **PostgreSQL / Webhook TMS Persistence:** Backing `/api/loads` and `auditLog` with durable storage and outbound webhooks for production freight brokerages.
- **DTMF + Voice Multi-Factor Confirmation:** Expanding `dtmfDetection="true"` into a PIN verification step for high-value loads (`>$100k`) prior to releasing dock codes.

---

## 4. 2-Minute Demo Video Script (Voiceover + Screen-Recording Plan)

**Target Runtime:** `02:00` (120 seconds)  
**Resolution / Recording Target:** `1920x1080`, browser open to `https://lab.crebre.com/loadpulse/` (with `Audio: On` optional, **ConversationRelay WebSocket Frame Inspector** expanded, and **Reset Demo** clicked before recording).

| Time | On-Screen Action (Screen Capture / Veo) | Voiceover Script |
| :--- | :--- | :--- |
| **0:00 – 0:18** | Show full **LoadPulse** dashboard at `https://lab.crebre.com/loadpulse/`. Hover slowly over the top bar (`ConversationRelay Ready`, `Browser Simulator` / `Live Twilio PSTN`) and the 4 KPI cards (`Active Loads Monitored`, `Check-Calls Automated`, `Mid-Call EN ↔ ES Switches`, `Fraud Attempts Blocked`). | *"Freight brokers spend hours on carrier check-calls every day—while phone-based ACH and QuickPay fraud is costing the industry millions. Meet **LoadPulse**: an autonomous Voice AI check-call and anti-fraud agent built on **Twilio ConversationRelay** and **Deepgram Flux**."* |
| **0:18 – 0:42** | Click **Trigger Interactive Check Call** on **`LD-8841`** (`SwiftLine Logistics`, `Chicago, IL -> Dallas, TX`). Watch the **Deepgram Flux Turn-Taking** waveform animate (`eotThreshold="0.8"`, `ignoreBackchannel="true"`), transcript bubbles populate, and `LD-8841` turn green to **`Verified On-Time`** in both the table and **Live TMS JSON State**. | *"Let's run our first load, LD-8841. LoadPulse connects over ConversationRelay with Deepgram Flux (`speechModel="flux"`), `eotThreshold="0.8"`, and `ignoreBackchannel="true"` so road noise or quick 'uh-huhs' don't interrupt the driver. Once the driver confirms Dock 4 at 14:30, the TMS JSON state updates immediately to Verified On-Time."* |
| **0:42 – 1:12** | Click **Trigger Interactive Check Call** on **`LD-8842`** (`Frontera Freight LLC`, `Laredo, TX -> Atlanta, GA`). Highlight the driver's Spanish message (*"Hola, prefiero español..."*), the copper event chip **`CONVERSATIONRELAY LANGUAGE SWITCH: en-US -> es-US`**, the top-right pill switching to `LANG: ES-US`, and the WebSocket Frame Inspector showing `{"type": "language", "ttsLanguage": "es-US", "transcriptionLanguage": "es-US"}`. Watch `LD-8842` update to **`Rescheduled (+2h)`**. | *"Next, load LD-8842. LoadPulse starts in English, but the driver replies in Spanish reporting heavy traffic on I-10. Instantly, our server sends a ConversationRelay `language` control frame switching both TTS and transcription to `es-US` mid-call—no transfer, no dropped audio. LoadPulse confirms the two-hour delay in Spanish and reschedules Dock 2 in the TMS."* |
| **1:12 – 1:42** | Click **Trigger Interactive Check Call** on **`LD-8843`** (`Apex Pacific Carriers`, `High-Value $142k`). When the caller asks to update the QuickPay bank account and ACH routing number, point cursor to the red **`GUARDRAIL ACTIVE (interruptible="false")`** banner, the crimson transcript bubble, the WS Inspector showing `"interruptible": false`, and `LD-8843` changing to **`FRAUD LOCKED`**. | *"Finally, high-value load LD-8843—worth $142,000. When the caller asks to change the QuickPay bank account and ACH routing number, LoadPulse triggers its highest-priority anti-fraud guardrail. It locks the carrier profile in the TMS, logs the audit trail, and sends a security alert with `interruptible: false`—so a social engineer cannot barge in or talk over the warning."* |
| **1:42 – 2:00** | Briefly scroll the **Live TMS JSON State** showing all 3 updated loads, then pan to the top bar (`Live Twilio PSTN` toggle) or briefly flash `server/server.js` `<ConversationRelay>` TwiML lines, ending back on `https://lab.crebre.com/loadpulse/`. | *"Every frame you saw is powered by the same Node.js `ConversationRelay` WebSocket backend ready for live Twilio PSTN calls via `/twiml/outbound`. LoadPulse is open-source on GitHub and live right now at `lab.crebre.com/loadpulse`. Thanks for watching!"* |
