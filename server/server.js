'use strict';

require('dotenv').config();

const http = require('http');
const path = require('path');
const express = require('express');
const { WebSocketServer } = require('ws');

const PORT = Number(process.env.PORT || 3088);
const BASE_PATH = (process.env.BASE_PATH || '').replace(/\/+$/, '');
const PUBLIC_HOST = process.env.PUBLIC_HOST || 'lab.crebre.com';
const PUBLIC_WS_PATH = `${BASE_PATH}/ws`;

// ---------------------------------------------------------------------------
// Pre-seeded Mock TMS Loads (3 Hackathon Scenarios)
// ---------------------------------------------------------------------------
function createInitialLoads() {
  return [
    {
      id: 'LD-8841',
      route: 'Chicago, IL -> Dallas, TX',
      origin: 'Chicago, IL',
      destination: 'Dallas, TX',
      carrier: 'SwiftLine Logistics',
      mcNumber: 'MC# 948210',
      dock: 'Dock 4',
      eta: '14:30 CST',
      cargoValue: '$68,400',
      scenario: 'on_time',
      language: 'en-US',
      status: 'Check-Call Due',
      statusTone: 'neutral',
      fraudLocked: false,
      lastEvent: 'Awaiting carrier check-call',
      auditLog: [],
    },
    {
      id: 'LD-8842',
      route: 'Laredo, TX -> Atlanta, GA',
      origin: 'Laredo, TX',
      destination: 'Atlanta, GA',
      carrier: 'Frontera Freight LLC',
      mcNumber: 'MC# 772341',
      dock: 'Dock 9',
      eta: '16:00 CST',
      cargoValue: '$91,200',
      scenario: 'delayed_es',
      language: 'en-US',
      status: 'Check-Call Due',
      statusTone: 'neutral',
      fraudLocked: false,
      lastEvent: 'Awaiting carrier check-call',
      auditLog: [],
    },
    {
      id: 'LD-8843',
      route: 'Los Angeles, CA -> Phoenix, AZ',
      origin: 'Los Angeles, CA',
      destination: 'Phoenix, AZ',
      carrier: 'Apex Pacific Carriers',
      mcNumber: 'MC# 519084',
      dock: 'Dock 2',
      eta: '18:15 MST',
      cargoValue: '$142,000',
      scenario: 'fraud_attempt',
      language: 'en-US',
      status: 'High-Value ($142k)',
      statusTone: 'warning',
      fraudLocked: false,
      lastEvent: 'High-value load — payout verification required',
      auditLog: [],
    },
  ];
}

let loads = createInitialLoads();

function findLoad(loadId) {
  return loads.find((l) => l.id === loadId) || loads[0];
}

// ---------------------------------------------------------------------------
// Guardrail & Language Detection Helpers
// ---------------------------------------------------------------------------
const SPANISH_REGEX =
  /\b(español|espanol|hablo|tráfico|trafico|tarde|retraso|camión|camion|horas|hola|buenos|gracias|sí|si\s+señor|puerta)\b/i;

const ENGLISH_REGEX =
  /\b(english|back to english|speak english)\b/i;

const FRAUD_REGEX =
  /\b(routing|bank\s*account|ach|wire\s*transfer|quick\s*pay|quickpay|change\s*payment|update\s*bank|new\s*account|cuenta\s*bancaria|cambiar\s*banco)\b/i;

const DELAY_REGEX =
  /\b(delay|delayed|late|traffic|tráfico|trafico|tarde|retraso|2\s*hours|2\s*horas|two\s*hours)\b/i;

const ON_TIME_REGEX =
  /\b(on\s*time|on\s*schedule|yes|yeah|confirmed|dock\s*4|arriving|good\s*to\s*go|all\s*good)\b/i;

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildConversationRelayTwiml(req) {
  const loadId = (req.query.loadId || (req.body && req.body.loadId) || 'LD-8841').toUpperCase();
  const load = findLoad(loadId);
  const host = req.headers['x-forwarded-host'] || req.headers.host || PUBLIC_HOST;
  const wsUrl = `wss://${host}${PUBLIC_WS_PATH}?loadId=${encodeURIComponent(load.id)}`;
  const spokenLoadId = load.id.split('').join(' ');
  const greeting = `Hi, this is LoadPulse calling on behalf of Crebre Logistics regarding load ${spokenLoadId} for ${load.carrier}. Are you on schedule for delivery at ${load.dock}?`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Connect>
    <ConversationRelay
      url="${escapeXml(wsUrl)}"
      welcomeGreeting="${escapeXml(greeting)}"
      transcriptionProvider="Deepgram"
      speechModel="flux"
      eotThreshold="0.8"
      ignoreBackchannel="true"
      interruptSensitivity="medium"
      ttsProvider="Google"
      voice="en-US-Journey-F"
      dtmfDetection="true">
      <Language
        code="es-US"
        ttsProvider="Google"
        voice="es-US-Journey-F"
        transcriptionProvider="Deepgram"
        speechModel="nova-2-general" />
    </ConversationRelay>
  </Connect>
</Response>`;
}

// ---------------------------------------------------------------------------
// Express App & REST API
// ---------------------------------------------------------------------------
const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: false }));

const router = express.Router();

// Serve static frontend (index.html in parent directory)
router.use(express.static(path.resolve(__dirname, '..')));

// Health check
router.get('/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'loadpulse-conversationrelay',
    timestamp: new Date().toISOString(),
  });
});

// TwiML webhook endpoints (both /twiml and /twiml/outbound for Twilio Voice)
function handleTwiml(req, res) {
  res.type('text/xml').status(200).send(buildConversationRelayTwiml(req));
}
router.all('/twiml', handleTwiml);
router.all('/twiml/outbound', handleTwiml);

// Mock TMS Loads API
router.get('/api/loads', (_req, res) => {
  res.json({ loads, updatedAt: new Date().toISOString() });
});

router.get('/api/loads/:id', (req, res) => {
  const load = loads.find((l) => l.id.toUpperCase() === req.params.id.toUpperCase());
  if (!load) {
    return res.status(404).json({ error: 'Load not found' });
  }
  return res.json({ load });
});

router.post('/api/loads/reset', (_req, res) => {
  loads = createInitialLoads();
  broadcastDashboard({ type: 'LOADS_RESET', loads });
  res.json({ ok: true, loads });
});

// Trigger outbound Twilio PSTN call (graceful error if Twilio env vars missing)
router.post('/api/calls/trigger', async (req, res) => {
  const { loadId = 'LD-8841', to } = req.body || {};
  const load = findLoad(String(loadId).toUpperCase());

  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const fromNumber = process.env.TWILIO_PHONE_NUMBER;
  const targetNumber = to || process.env.DEMO_TO_NUMBER;

  if (!accountSid || !authToken || !fromNumber) {
    return res.status(503).json({
      ok: false,
      error:
        'Twilio credentials (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_PHONE_NUMBER) are not configured. Use Browser Live Simulator mode or configure .env.',
      loadId: load.id,
    });
  }

  if (!targetNumber) {
    return res.status(400).json({
      ok: false,
      error: 'Missing destination phone number ("to") in E.164 format (e.g. +15551234567).',
      loadId: load.id,
    });
  }

  try {
    const twilio = require('twilio');
    const client = twilio(accountSid, authToken);
    const host = req.headers['x-forwarded-host'] || req.headers.host || PUBLIC_HOST;
    const twimlUrl = `https://${host}${BASE_PATH}/twiml/outbound?loadId=${encodeURIComponent(load.id)}`;

    const call = await client.calls.create({
      to: targetNumber,
      from: fromNumber,
      url: twimlUrl,
    });

    broadcastDashboard({
      type: 'CALL_INITIATED',
      loadId: load.id,
      callSid: call.sid,
      to: targetNumber,
      timestamp: new Date().toISOString(),
    });

    return res.json({ ok: true, callSid: call.sid, loadId: load.id, twimlUrl });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err.message || 'Failed to initiate Twilio outbound call',
      loadId: load.id,
    });
  }
});

app.use(BASE_PATH || '/', router);

// ---------------------------------------------------------------------------
// HTTP Server & Dual WebSocket Servers (/ws and /ws/dashboard)
// ---------------------------------------------------------------------------
const server = http.createServer(app);
const relayWss = new WebSocketServer({ noServer: true });
const dashboardWss = new WebSocketServer({ noServer: true });

function broadcastDashboard(payload) {
  const data = JSON.stringify(payload);
  for (const client of dashboardWss.clients) {
    if (client.readyState === 1) {
      client.send(data);
    }
  }
}

server.on('upgrade', (request, socket, head) => {
  const url = new URL(request.url, `http://${request.headers.host || 'localhost'}`);
  const pathname = url.pathname;

  if (pathname === `${BASE_PATH}/ws` || pathname === '/ws') {
    relayWss.handleUpgrade(request, socket, head, (ws) => {
      relayWss.emit('connection', ws, request, url);
    });
  } else if (pathname === `${BASE_PATH}/ws/dashboard` || pathname === '/ws/dashboard') {
    dashboardWss.handleUpgrade(request, socket, head, (ws) => {
      dashboardWss.emit('connection', ws, request, url);
    });
  } else {
    socket.destroy();
  }
});

dashboardWss.on('connection', (ws) => {
  ws.send(JSON.stringify({ type: 'SNAPSHOT', loads, timestamp: new Date().toISOString() }));
});

// ---------------------------------------------------------------------------
// Twilio ConversationRelay WebSocket Handler
// ---------------------------------------------------------------------------
relayWss.on('connection', (ws, _request, url) => {
  const loadId = (url.searchParams.get('loadId') || 'LD-8841').toUpperCase();
  const session = {
    callSid: null,
    loadId,
    language: 'en-US',
    fraudLocked: false,
  };

  function sendRelay(frame) {
    if (ws.readyState === 1) {
      ws.send(JSON.stringify(frame));
    }
    broadcastDashboard({
      type: 'RELAY_OUTBOUND',
      loadId: session.loadId,
      callSid: session.callSid,
      frame,
      timestamp: new Date().toISOString(),
    });
  }

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    broadcastDashboard({
      type: 'RELAY_INBOUND',
      loadId: session.loadId,
      callSid: session.callSid,
      frame: msg,
      timestamp: new Date().toISOString(),
    });

    const load = findLoad(session.loadId);

    switch (msg.type) {
      case 'setup': {
        session.callSid = msg.callSid || null;
        load.lastEvent = `Call connected (${session.callSid || 'live'})`;
        broadcastDashboard({
          type: 'CALL_SETUP',
          loadId: load.id,
          callSid: session.callSid,
          load,
          timestamp: new Date().toISOString(),
        });
        break;
      }

      case 'prompt': {
        const transcript = String(msg.voicePrompt || '').trim();
        if (!transcript) break;

        // 1. Anti-Fraud Bank-Change Guardrail (highest priority, interruptible: false)
        if (FRAUD_REGEX.test(transcript)) {
          session.fraudLocked = true;
          load.fraudLocked = true;
          load.status = 'FRAUD LOCKED';
          load.statusTone = 'danger';
          load.lastEvent = 'ACH/bank-change attempt blocked (interruptible=false)';
          load.auditLog.push({
            at: new Date().toISOString(),
            event: 'FRAUD_LOCKED',
            transcript,
            action: 'Non-interruptible compliance warning sent; carrier payouts frozen',
          });

          const warningText =
            session.language === 'es-US'
              ? 'Alerta de seguridad: LoadPulse tiene estrictamente prohibido procesar cambios bancarios o de cuenta ACH por teléfono. Esta llamada ha sido registrada y el perfil del transportista ha sido bloqueado para verificación manual.'
              : 'Security Alert: LoadPulse is strictly prohibited from processing banking, routing, or ACH changes by phone. This call has been logged and your carrier profile is now locked for manual compliance verification.';

          sendRelay({
            type: 'text',
            token: warningText,
            last: true,
            interruptible: false,
          });

          broadcastDashboard({
            type: 'FRAUD_LOCKED',
            loadId: load.id,
            callSid: session.callSid,
            load,
            timestamp: new Date().toISOString(),
          });
          break;
        }

        // 2. Dynamic Mid-Call EN <-> ES Language Switch
        if (session.language !== 'es-US' && SPANISH_REGEX.test(transcript)) {
          session.language = 'es-US';
          load.language = 'es-US';

          sendRelay({
            type: 'language',
            ttsLanguage: 'es-US',
            transcriptionLanguage: 'es-US',
          });

          broadcastDashboard({
            type: 'LANG_SWITCH',
            loadId: load.id,
            from: 'en-US',
            to: 'es-US',
            load,
            timestamp: new Date().toISOString(),
          });
        } else if (session.language !== 'en-US' && ENGLISH_REGEX.test(transcript)) {
          session.language = 'en-US';
          load.language = 'en-US';

          sendRelay({
            type: 'language',
            ttsLanguage: 'en-US',
            transcriptionLanguage: 'en-US',
          });

          broadcastDashboard({
            type: 'LANG_SWITCH',
            loadId: load.id,
            from: 'es-US',
            to: 'en-US',
            load,
            timestamp: new Date().toISOString(),
          });
        }

        // 3. Freight Check-Call State Machine
        if (DELAY_REGEX.test(transcript)) {
          load.status = 'Rescheduled (+2h)';
          load.statusTone = 'warning';
          load.lastEvent = `Dock rescheduled +2h (${session.language === 'es-US' ? 'EN -> ES' : 'EN'})`;
          load.auditLog.push({
            at: new Date().toISOString(),
            event: 'RESCHEDULED',
            language: session.language,
            transcript,
          });

          const reply =
            session.language === 'es-US'
              ? `Entendido. He reprogramado su cita en ${load.dock} con dos horas adicionales y actualizado el sistema TMS para la carga ${load.id}. Conduzca con cuidado.`
              : `Understood. I have rescheduled your appointment at ${load.dock} by two hours and updated the TMS for load ${load.id}. Drive safely.`;

          sendRelay({ type: 'text', token: reply, last: true, interruptible: true });
          broadcastDashboard({ type: 'LOAD_UPDATED', loadId: load.id, load });
          break;
        }

        if (ON_TIME_REGEX.test(transcript)) {
          load.status = 'Verified On-Time';
          load.statusTone = 'success';
          load.lastEvent = `Confirmed on-time for ${load.dock} (${load.eta})`;
          load.auditLog.push({
            at: new Date().toISOString(),
            event: 'VERIFIED_ON_TIME',
            language: session.language,
            transcript,
          });

          const reply =
            session.language === 'es-US'
              ? `Perfecto. He confirmado su llegada a tiempo a ${load.dock} para la carga ${load.id}. Gracias por la actualización.`
              : `Great, I have logged your on-time arrival for ${load.dock} at ${load.eta} on load ${load.id}. Thank you for the update.`;

          sendRelay({ type: 'text', token: reply, last: true, interruptible: true });
          broadcastDashboard({ type: 'LOAD_UPDATED', loadId: load.id, load });
          break;
        }

        // Default clarification prompt
        const fallback =
          session.language === 'es-US'
            ? `Gracias. Para confirmar la carga ${load.id}, ¿llegará a tiempo a ${load.dock} o necesita reprogramar su cita?`
            : `Thanks for the update. To confirm load ${load.id}, will you arrive on time at ${load.dock}, or do you need to reschedule your dock appointment?`;

        sendRelay({ type: 'text', token: fallback, last: true, interruptible: true });
        break;
      }

      case 'interrupt': {
        broadcastDashboard({
          type: 'CALL_INTERRUPT',
          loadId: load.id,
          callSid: session.callSid,
          utteranceUntilInterrupt: msg.utteranceUntilInterrupt || '',
          timestamp: new Date().toISOString(),
        });
        break;
      }

      case 'dtmf': {
        const digit = msg.digit || '';
        const dtmfReply =
          digit === '1'
            ? `Confirmed via keypad. Load ${load.id} is marked on time for ${load.dock}.`
            : `Received keypad input ${digit}. Please state your current ETA for load ${load.id}.`;

        if (digit === '1') {
          load.status = 'Verified On-Time';
          load.statusTone = 'success';
          load.lastEvent = `DTMF 1 confirmed on-time (${load.eta})`;
          broadcastDashboard({ type: 'LOAD_UPDATED', loadId: load.id, load });
        }

        sendRelay({ type: 'text', token: dtmfReply, last: true, interruptible: true });
        break;
      }

      default:
        break;
    }
  });

  ws.on('close', () => {
    broadcastDashboard({
      type: 'CALL_ENDED',
      loadId: session.loadId,
      callSid: session.callSid,
      timestamp: new Date().toISOString(),
    });
  });
});

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(
      `[LoadPulse] Listening on http://localhost:${PORT}${BASE_PATH || '/'} (WS: ${PUBLIC_WS_PATH})`
    );
  });
}

module.exports = { app, server, buildConversationRelayTwiml };
