import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';
import { WebSocket, WebSocketServer } from 'ws';
import { CampusDatabase } from './server/db.ts';
import { AuthService } from './server/auth.ts';
import { registerApi } from './server/api.ts';
import { ChangeFeed } from './server/realtime.ts';
import { readGoogleConfig, registerGoogleOAuth } from './server/google-oauth.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const IS_PROD = process.env.NODE_ENV === 'production';
const PORT = IS_PROD
  ? Number(process.env.PORT) || 3000
  : Number(process.env.DEFAULT_APP_PORT) || 3000;

const ALLOWED_GEMMA_MODELS = ['gemma-4-26b-a4b-it', 'gemma-4-31b-it'] as const;
type GemmaModelId = (typeof ALLOWED_GEMMA_MODELS)[number];

function resolveGemmaApiKey(): string | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key || key === 'MY_GEMINI_API_KEY') return null;
  return key;
}

function resolveGemmaModel(raw: unknown): GemmaModelId {
  if (typeof raw === 'string' && (ALLOWED_GEMMA_MODELS as readonly string[]).includes(raw)) {
    return raw as GemmaModelId;
  }
  return 'gemma-4-26b-a4b-it';
}

function getGemmaClient(): GoogleGenAI | null {
  const apiKey = resolveGemmaApiKey();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function cleanStr(val: unknown, maxLen: number, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  return val.replace(/[\r\n\t]+/g, ' ').trim().slice(0, maxLen) || fallback;
}

function extractGeminiError(err: unknown): { status: number; code: string; message: string } {
  const e = err as { status?: number; code?: string | number; message?: string };
  let status =
    typeof e?.status === 'number' && e.status >= 400 && e.status <= 599 ? e.status : 502;
  let code = typeof e?.code === 'string' ? e.code : `GEMMA_HTTP_${status}`;
  let rawMessage = typeof e?.message === 'string' ? e.message : '';

  if (rawMessage.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(rawMessage) as {
        error?: { code?: number; message?: string; status?: string };
        message?: string;
      };
      if (parsed?.error) {
        if (typeof parsed.error.code === 'number' && parsed.error.code >= 400 && parsed.error.code <= 599) {
          status = parsed.error.code;
        }
        if (typeof parsed.error.status === 'string') {
          code = parsed.error.status;
        }
        if (typeof parsed.error.message === 'string') {
          rawMessage = parsed.error.message;
        }
      } else if (typeof parsed?.message === 'string') {
        rawMessage = parsed.message;
      }
    } catch {
      // Keep rawMessage if not valid JSON
    }
  }

  const message = cleanStr(rawMessage, 240, 'Upstream Gemma 4 API request failed.');
  return { status, code, message };
}

function getAlternateGemmaModel(model: GemmaModelId): GemmaModelId {
  return model === 'gemma-4-26b-a4b-it' ? 'gemma-4-31b-it' : 'gemma-4-26b-a4b-it';
}

async function generateGemmaJsonWithRetry(
  ai: GoogleGenAI,
  primaryModel: GemmaModelId,
  contents: string,
  responseSchema: Record<string, unknown>,
): Promise<{ model: GemmaModelId; text: string }> {
  try {
    const response = await ai.models.generateContent({
      model: primaryModel,
      contents,
      config: {
        responseMimeType: 'application/json',
        responseSchema,
      },
    });
    return { model: primaryModel, text: response.text || '{}' };
  } catch (err) {
    const info = extractGeminiError(err);
    if (info.status === 503 || info.status === 429) {
      const fallbackModel = getAlternateGemmaModel(primaryModel);
      const retryResponse = await ai.models.generateContent({
        model: fallbackModel,
        contents,
        config: {
          responseMimeType: 'application/json',
          responseSchema,
        },
      });
      return { model: fallbackModel, text: retryResponse.text || '{}' };
    }
    throw err;
  }
}

interface LivePlayerPacket {
  playerId: string;
  sessionId?: string;
  name?: string;
  gender?: string;
  age?: number;
  birthday?: string;
  orientation?: string;
  role?: string;
  roleNo?: string;
  lifeGoalEn?: string;
  lifeGoalNo?: string;
  mbti?: string;
  ownerUid?: string;
  isHumanControlled: boolean;
  x: number;
  z: number;
  facing: number;
  jumpY?: number;
  carSpeed?: number;
  activity: string;
  activityTargetId?: string | null;
  insideFloor?: number;
  arrivalProgress?: number;
  chatMessage?: string | null;
  chatSentAtMs?: number;
  outfitId?: string;
  appearance?: Record<string, unknown>;
  personality?: Record<string, unknown>;
  needs?: Record<string, number>;
  updatedMs: number;
}

const VALID_ID_RE = /^[a-zA-Z0-9_\-]{1,80}$/;
const clampCoord = (v: unknown, fallback = 0) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(-135, Math.min(135, v)) : fallback;
const clampAngle = (v: unknown, fallback = 0) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(-7, Math.min(7, v)) : fallback;
const clampFloor = (v: unknown, fallback = 0) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(-2, Math.min(4, Math.round(v))) : fallback;

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  // Local backend: SQLite storage, our own auth, and a realtime change feed.
  // This replaces Firebase entirely; nothing here talks to Google except the
  // optional OAuth handler below.
  const dataDir = process.env.DATA_DIR?.trim() || path.join(process.cwd(), 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  const database = new CampusDatabase(path.join(dataDir, 'campus.sqlite'));
  const adminEmails = (process.env.ADMIN_EMAILS || 'givilamer2@gmail.com')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  const authService = new AuthService(database, adminEmails);
  const changeFeed = new ChangeFeed();

  registerApi(app, database, authService, changeFeed);

  const googleConfig = readGoogleConfig();
  if (googleConfig) {
    registerGoogleOAuth(app, authService, googleConfig);
  } else {
    app.get('/api/auth/providers', (_req, res) => {
      res.json({ password: true, google: false });
    });
  }

  const livePlayers = new Map<string, LivePlayerPacket>();
  const socketToPlayer = new Map<WebSocket, string>();
  const playerToSocket = new Map<string, WebSocket>();

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      transport: 'websocket',
      backend: 'local',
      livePlayers: livePlayers.size,
      gemmaConfigured: Boolean(resolveGemmaApiKey()),
      gemmaModels: ALLOWED_GEMMA_MODELS,
      defaultGemmaModel: 'gemma-4-26b-a4b-it',
      googleSignIn: Boolean(googleConfig),
    });
  });

  app.post('/api/npc/converse', async (req, res) => {
    const ai = getGemmaClient();
    const model = resolveGemmaModel(req.body?.model);
    if (!ai) {
      return res.status(503).json({
        error: 'GEMINI_API_KEY is not configured on the server.',
        code: 'MISSING_API_KEY',
        model,
      });
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const speaker = (body.speaker && typeof body.speaker === 'object' ? body.speaker : {}) as Record<string, unknown>;
    const partnerName = cleanStr(body.partnerName, 60, 'Student');
    const playerMessage = cleanStr(body.playerMessage, 180, 'Hei!');
    const bystander = (body.bystander && typeof body.bystander === 'object' ? body.bystander : null) as Record<string, unknown> | null;
    const weather = cleanStr(body.weather, 24, 'sun');
    const simTimeLabel = cleanStr(body.simTimeLabel, 12, '10:30');

    const spName = cleanStr(speaker.name, 60, 'Astrid');
    const spRole = cleanStr(speaker.role, 60, 'Student');
    const spMbti = cleanStr(speaker.mbti, 4, 'ENFJ');
    const spMood = cleanStr(speaker.mood, 24, 'Lykkelig');
    const spMemories = Array.isArray(speaker.recentMemories)
      ? speaker.recentMemories.slice(0, 4).map((m) => cleanStr(m, 110)).filter(Boolean)
      : [];

    const prompt = [
      `Roleplay a grounded live campus conversation at NTNU Ålesund (${simTimeLabel}, weather: ${weather}).`,
      `You are ${spName} (${spRole}, MBTI ${spMbti}, Mood ${spMood}).`,
      `Your recent memories: ${spMemories.length > 0 ? spMemories.join(' | ') : 'Just finished morning coffee at Ankeret.'}`,
      `${partnerName} just said to you: "${playerMessage}"`,
      bystander
        ? `Also standing nearby is ${cleanStr(bystander.name, 50)} (${cleanStr(bystander.role, 40)}). Optionally include a short chime-in line from them.`
        : 'Respond directly in character with natural everyday student Norwegian + matching English translation.',
    ].join('\n');

    try {
      const { model: activeModel, text } = await generateGemmaJsonWithRetry(ai, model, prompt, {
        type: Type.OBJECT,
        properties: {
          replyNo: { type: Type.STRING },
          replyEn: { type: Type.STRING },
          speakerMood: {
            type: Type.STRING,
            enum: ['Lykkelig', 'Inspirert', 'Stressa', 'Kaffetørst', 'Forelsket', 'Yr', 'Grumpy', 'Koselig'],
          },
          memoryNote: { type: Type.STRING },
          chimeInNo: { type: Type.STRING },
          chimeInEn: { type: Type.STRING },
          deltaAffinity: { type: Type.INTEGER },
        },
        required: ['replyNo', 'replyEn', 'memoryNote', 'deltaAffinity'],
      });

      const parsed = JSON.parse(text || '{}') as Record<string, unknown>;
      const rawDelta = typeof parsed.deltaAffinity === 'number' && Number.isFinite(parsed.deltaAffinity) ? parsed.deltaAffinity : 4;
      return res.json({
        model: activeModel,
        result: {
          replyNo: cleanStr(parsed.replyNo, 95, 'Hei! Hyggelig å prate her på campus!'),
          replyEn: cleanStr(parsed.replyEn, 95, 'Hey! Nice chatting here on campus!'),
          speakerMood: cleanStr(parsed.speakerMood, 24) || undefined,
          memoryNote: cleanStr(parsed.memoryNote, 110, `Chatted with ${partnerName}: "${playerMessage.slice(0, 40)}"`),
          chimeInNo: cleanStr(parsed.chimeInNo, 85) || undefined,
          chimeInEn: cleanStr(parsed.chimeInEn, 85) || undefined,
          deltaAffinity: Math.max(-15, Math.min(20, Math.round(rawDelta))),
        },
      });
    } catch (err) {
      const info = extractGeminiError(err);
      return res.status(info.status).json({
        error: info.message,
        code: info.code,
        model,
      });
    }
  });

  if (IS_PROD) {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/ws')) {
        return next();
      }
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 16 * 1024,
  });

  // Document change notifications for the browser (replaces Firestore onSnapshot).
  changeFeed.attach(wss);

  const broadcast = (payload: unknown, exclude?: WebSocket) => {
    const raw = JSON.stringify(payload);
    for (const client of wss.clients) {
      if (client !== exclude && client.readyState === WebSocket.OPEN) {
        client.send(raw);
      }
    }
  };

  // Prune idle stale packets older than 5 minutes
  setInterval(() => {
    const cutoff = Date.now() - 5 * 60 * 1000;
    for (const [pid, pkt] of livePlayers.entries()) {
      if (pkt.updatedMs < cutoff && !playerToSocket.has(pid)) {
        livePlayers.delete(pid);
      }
    }
  }, 60000);

  wss.on('connection', (ws) => {
    // Immediately hydrate newly joined client with current low-latency player positions
    ws.send(
      JSON.stringify({
        type: 'snapshot',
        players: Array.from(livePlayers.values()),
        serverTimeMs: Date.now(),
      }),
    );

    ws.on('message', (rawBuf) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(rawBuf.toString('utf8')) as Record<string, unknown>;
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;

      if (msg.type === 'ping') {
        ws.send(JSON.stringify({ type: 'pong', t: Date.now() }));
        return;
      }

      if (msg.type === 'player:upsert') {
        const p = msg.player as Record<string, unknown> | undefined;
        if (!p || typeof p.playerId !== 'string' || !VALID_ID_RE.test(p.playerId)) return;
        const playerId = p.playerId;

        const prevPid = socketToPlayer.get(ws);
        if (prevPid && prevPid !== playerId) {
          if (playerToSocket.get(prevPid) === ws) {
            playerToSocket.delete(prevPid);
          }
        }
        socketToPlayer.set(ws, playerId);
        playerToSocket.set(playerId, ws);

        const packet: LivePlayerPacket = {
          playerId,
          sessionId: typeof p.activeSessionId === 'string' ? p.activeSessionId.slice(0, 64) : undefined,
          name: typeof p.name === 'string' ? p.name.slice(0, 48) : 'Campus Player',
          gender: typeof p.gender === 'string' ? p.gender.slice(0, 20) : 'Non-binary',
          age: typeof p.age === 'number' ? Math.max(18, Math.min(99, Math.round(p.age))) : 22,
          birthday: typeof p.birthday === 'string' ? p.birthday.slice(0, 32) : 'May 17, 2004',
          orientation: typeof p.orientation === 'string' ? p.orientation.slice(0, 24) : 'Straight',
          role: typeof p.role === 'string' ? p.role.slice(0, 60) : 'Campus Student',
          roleNo: typeof p.roleNo === 'string' ? p.roleNo.slice(0, 60) : 'NTNU-student',
          lifeGoalEn: typeof p.lifeGoalEn === 'string' ? p.lifeGoalEn.slice(0, 120) : 'Explore NTNU Ålesund',
          lifeGoalNo: typeof p.lifeGoalNo === 'string' ? p.lifeGoalNo.slice(0, 120) : 'Utforske NTNU Ålesund',
          mbti: typeof p.mbti === 'string' ? p.mbti.slice(0, 4) : undefined,
          ownerUid: typeof p.ownerUid === 'string' ? p.ownerUid.slice(0, 128) : 'guest',
          isHumanControlled: Boolean(p.isHumanControlled),
          x: clampCoord(p.x, 4),
          z: clampCoord(p.z, 34),
          facing: clampAngle(p.facing, 0),
          jumpY: typeof p.jumpY === 'number' && Number.isFinite(p.jumpY) ? Math.max(0, Math.min(5, p.jumpY)) : 0,
          carSpeed: typeof p.carSpeed === 'number' && Number.isFinite(p.carSpeed) ? Math.max(-20, Math.min(30, p.carSpeed)) : 0,
          activity: typeof p.activity === 'string' ? p.activity.slice(0, 32) : 'walking',
          activityTargetId: typeof p.activityTargetId === 'string' ? p.activityTargetId.slice(0, 80) : null,
          insideFloor: clampFloor(p.insideFloor, 0),
          arrivalProgress: typeof p.arrivalProgress === 'number' ? Math.max(0, Math.min(1, p.arrivalProgress)) : 1,
          chatMessage: typeof p.chatMessage === 'string' ? p.chatMessage.slice(0, 160) : null,
          chatSentAtMs: typeof p.chatSentAtMs === 'number' ? Math.max(0, p.chatSentAtMs) : 0,
          outfitId: typeof p.outfitId === 'string' ? p.outfitId.slice(0, 48) : undefined,
          appearance: p.appearance && typeof p.appearance === 'object' ? (p.appearance as Record<string, unknown>) : undefined,
          personality: p.personality && typeof p.personality === 'object' ? (p.personality as Record<string, unknown>) : undefined,
          needs: p.needs && typeof p.needs === 'object' ? (p.needs as Record<string, number>) : undefined,
          updatedMs: Date.now(),
        };
        livePlayers.set(playerId, packet);
        broadcast({ type: 'player:upsert', player: packet }, ws);
        return;
      }

      if (msg.type === 'player:move') {
        const playerId = typeof msg.playerId === 'string' ? msg.playerId : '';
        if (!VALID_ID_RE.test(playerId)) return;

        // Bind socket ownership if not yet registered
        if (!socketToPlayer.has(ws)) {
          socketToPlayer.set(ws, playerId);
          playerToSocket.set(playerId, ws);
        }
        if (socketToPlayer.get(ws) !== playerId) return;

        const existing = livePlayers.get(playerId);
        const delta: LivePlayerPacket = {
          ...(existing || {
            playerId,
            isHumanControlled: true,
            activity: 'walking',
            x: 4,
            z: 34,
            facing: 0,
          }),
          x: clampCoord(msg.x, existing?.x ?? 4),
          z: clampCoord(msg.z, existing?.z ?? 34),
          facing: clampAngle(msg.facing, existing?.facing ?? 0),
          jumpY: typeof msg.jumpY === 'number' && Number.isFinite(msg.jumpY) ? Math.max(0, Math.min(5, msg.jumpY)) : 0,
          carSpeed: typeof msg.carSpeed === 'number' && Number.isFinite(msg.carSpeed) ? Math.max(-20, Math.min(30, msg.carSpeed)) : 0,
          activity: typeof msg.activity === 'string' ? msg.activity.slice(0, 32) : (existing?.activity || 'walking'),
          activityTargetId:
            typeof msg.activityTargetId === 'string'
              ? msg.activityTargetId.slice(0, 80)
              : msg.activityTargetId === null
                ? null
                : existing?.activityTargetId ?? null,
          insideFloor: typeof msg.insideFloor === 'number' ? clampFloor(msg.insideFloor, 0) : (existing?.insideFloor ?? 0),
          arrivalProgress:
            typeof msg.arrivalProgress === 'number'
              ? Math.max(0, Math.min(1, msg.arrivalProgress))
              : (existing?.arrivalProgress ?? 1),
          isHumanControlled:
            typeof msg.isHumanControlled === 'boolean'
              ? msg.isHumanControlled
              : (existing?.isHumanControlled ?? true),
          updatedMs: Date.now(),
        };
        livePlayers.set(playerId, delta);
        broadcast({ type: 'player:move', delta }, ws);
        return;
      }

      if (msg.type === 'player:leave') {
        const playerId = socketToPlayer.get(ws);
        if (!playerId) return;
        const pkt = livePlayers.get(playerId);
        if (pkt) {
          pkt.isHumanControlled = false;
          pkt.updatedMs = Date.now();
        }
        if (playerToSocket.get(playerId) === ws) {
          playerToSocket.delete(playerId);
        }
        socketToPlayer.delete(ws);
        broadcast({ type: 'player:leave', playerId }, ws);
        return;
      }

      if (msg.type === 'player:removed') {
        const targetId = typeof msg.playerId === 'string' ? msg.playerId : '';
        if (!VALID_ID_RE.test(targetId)) return;
        livePlayers.delete(targetId);
        broadcast({ type: 'player:removed', playerId: targetId }, ws);
      }
    });

    ws.on('close', () => {
      const pid = socketToPlayer.get(ws);
      socketToPlayer.delete(ws);
      if (pid && playerToSocket.get(pid) === ws) {
        playerToSocket.delete(pid);
        const pkt = livePlayers.get(pid);
        if (pkt) {
          pkt.isHumanControlled = false;
          pkt.updatedMs = Date.now();
        }
        broadcast({ type: 'player:leave', playerId: pid });
      }
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`NTNU Ålesund Campus Liv server running on http://0.0.0.0:${PORT} (ws:/ws)`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
