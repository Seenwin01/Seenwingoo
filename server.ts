import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, Type } from '@google/genai';
import type { Color, PieceSymbol, Square } from 'chess.js';
import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import { BoardGameSession } from './src/engine/boardSession.ts';
import {
  GAME_CATALOG,
  GAME_ORDER,
  type GameId,
  type OnlineRoomSnapshot,
  type OnlineRoomSummary,
  type TimeControlKey,
  type UnifiedBoardSyncOptions,
  type UnifiedGameOverState,
  type UnifiedMoveRecord,
} from './src/types/boardGame.ts';
import { TIME_CONTROLS } from './src/types/chess.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MAX_ROOMS = 500;
const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

interface PlayerSeat {
  name: string;
  token: string;
  socket: WebSocket | null;
  connected: boolean;
}

interface RoomState {
  code: string;
  gameId: GameId;
  timeControl: TimeControlKey;
  isPublic: boolean;
  session: BoardGameSession;
  players: {
    w: PlayerSeat | null;
    b: PlayerSeat | null;
  };
  spectators: Set<WebSocket>;
  moves: UnifiedMoveRecord[];
  clocks: { w: number; b: number };
  gameOver: UnifiedGameOverState | null;
  lastMove?: UnifiedBoardSyncOptions['lastMove'];
  passedPlayer?: Color | null;
  rematchVotes: Set<Color>;
  createdAt: number;
  lastActivityAt: number;
}

interface SocketSessionMeta {
  roomCode: string | null;
  role: Color | 'spectator' | null;
  token: string | null;
  msgWindowStart: number;
  msgCount: number;
  roomsCreated: number;
}

const rooms = new Map<string, RoomState>();
const socketMeta = new WeakMap<WebSocket, SocketSessionMeta>();

function sanitizePlayerName(raw: unknown): string {
  if (typeof raw !== 'string') return 'ผู้เล่น';
  const cleaned = raw.replace(/[\u0000-\u001F\u007F<>]/g, '').trim().slice(0, 24);
  return cleaned || 'ผู้เล่น';
}

function isValidGameId(val: unknown): val is GameId {
  return typeof val === 'string' && (GAME_ORDER as readonly string[]).includes(val);
}

function isValidTimeControl(val: unknown): val is TimeControlKey {
  return typeof val === 'string' && Object.prototype.hasOwnProperty.call(TIME_CONTROLS, val);
}

function isValidSquare(val: unknown): val is Square {
  return typeof val === 'string' && /^[a-h][1-8]$/.test(val);
}

function isValidPromotion(val: unknown): val is PieceSymbol {
  return typeof val === 'string' && ['q', 'r', 'b', 'n', 'k'].includes(val);
}

function generateRoomCode(): string {
  for (let attempt = 0; attempt < 20; attempt++) {
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += ROOM_CODE_CHARS[crypto.randomInt(ROOM_CODE_CHARS.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

function generateToken(): string {
  return crypto.randomBytes(18).toString('hex');
}

function sendJson(ws: WebSocket | null, payload: unknown) {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  try {
    ws.send(JSON.stringify(payload));
  } catch {
    // Ignore closed socket errors
  }
}

function buildRoomSnapshot(
  room: RoomState,
  yourRole: Color | 'spectator'
): OnlineRoomSnapshot {
  return {
    code: room.code,
    gameId: room.gameId,
    timeControl: room.timeControl,
    yourRole,
    players: {
      w: room.players.w
        ? { name: room.players.w.name, connected: room.players.w.connected }
        : null,
      b: room.players.b
        ? { name: room.players.b.name, connected: room.players.b.connected }
        : null,
    },
    spectatorsCount: room.spectators.size,
    turn: room.session.getTurn(),
    inCheck: room.session.isInCheck(),
    checkSquare: room.session.getCheckSquare(),
    chainSquare: room.session.getChainSquare(),
    board: room.session.getBoardGrid(),
    moves: room.moves,
    clocks: { ...room.clocks },
    gameOver: room.gameOver,
    lastMove: room.lastMove,
    passedPlayer: room.passedPlayer ?? null,
    rematchVotes: Array.from(room.rematchVotes),
    totalInitialPieces: room.session.getTotalInitialPieces(),
    serialized: room.session.serialize(),
  };
}

function broadcastRoomState(room: RoomState) {
  if (room.players.w?.socket) {
    sendJson(room.players.w.socket, {
      type: 'room:state',
      snapshot: buildRoomSnapshot(room, 'w'),
    });
  }
  if (room.players.b?.socket) {
    sendJson(room.players.b.socket, {
      type: 'room:state',
      snapshot: buildRoomSnapshot(room, 'b'),
    });
  }
  if (room.spectators.size > 0) {
    const specPayload = JSON.stringify({
      type: 'room:state',
      snapshot: buildRoomSnapshot(room, 'spectator'),
    });
    room.spectators.forEach((ws) => {
      if (ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(specPayload);
        } catch {
          // ignore
        }
      }
    });
  }
}

function broadcastClock(room: RoomState) {
  const payload = JSON.stringify({
    type: 'room:clock',
    clocks: room.clocks,
    turn: room.session.getTurn(),
  });
  [room.players.w?.socket, room.players.b?.socket, ...room.spectators].forEach((ws) => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(payload);
      } catch {
        // ignore
      }
    }
  });
}

function detachSocketFromRoom(ws: WebSocket) {
  const meta = socketMeta.get(ws);
  if (!meta || !meta.roomCode) return;

  const room = rooms.get(meta.roomCode);
  meta.roomCode = null;
  meta.role = null;
  meta.token = null;

  if (!room) return;

  let changed = false;
  if (room.players.w?.socket === ws) {
    room.players.w.socket = null;
    room.players.w.connected = false;
    changed = true;
  } else if (room.players.b?.socket === ws) {
    room.players.b.socket = null;
    room.players.b.connected = false;
    changed = true;
  } else if (room.spectators.delete(ws)) {
    changed = true;
  }

  if (changed) {
    room.lastActivityAt = Date.now();
    broadcastRoomState(room);
  }
}

function listOpenRooms(): OnlineRoomSummary[] {
  const list: OnlineRoomSummary[] = [];
  for (const room of rooms.values()) {
    if (!room.isPublic || room.gameOver) continue;
    const playersCount = (room.players.w ? 1 : 0) + (room.players.b ? 1 : 0);
    if (playersCount >= 2) continue;
    const hostName = room.players.w?.name ?? room.players.b?.name ?? 'ผู้เล่น';
    list.push({
      code: room.code,
      gameId: room.gameId,
      timeControl: room.timeControl,
      hostName,
      playersCount,
      createdAt: room.createdAt,
    });
  }
  list.sort((a, b) => b.createdAt - a.createdAt);
  return list.slice(0, 30);
}

const aiCoachRateLimits = new Map<string, { windowStart: number; count: number }>();

function checkAiCoachRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = aiCoachRateLimits.get(ip);
  if (!entry || now - entry.windowStart > 60_000) {
    aiCoachRateLimits.set(ip, { windowStart: now, count: 1 });
    return true;
  }
  if (entry.count >= 12) return false;
  entry.count++;
  return true;
}

async function bootstrap() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '32kb' }));

  const geminiApiKey = process.env.GEMINI_API_KEY;
  const geminiClient = geminiApiKey
    ? new GoogleGenAI({
        apiKey: geminiApiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      })
    : null;

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: rooms.size, aiCoachReady: Boolean(geminiClient) });
  });

  app.get('/api/rooms', (_req, res) => {
    res.json({ rooms: listOpenRooms() });
  });

  app.post('/api/ai-coach', async (req, res) => {
    const clientIp = req.ip || 'unknown';
    if (!checkAiCoachRateLimit(clientIp)) {
      res.status(429).json({ error: 'เรียกใช้ AI Coach ถี่เกินไป กรุณารอสักครู่แล้วลองใหม่' });
      return;
    }

    if (!geminiClient) {
      res.status(503).json({
        error: 'ยังไม่ได้ตั้งค่า GEMINI_API_KEY บนเซิร์ฟเวอร์สำหรับวิเคราะห์เกมด้วย AI Coach',
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'รูปแบบคำขอไม่ถูกต้อง' });
      return;
    }

    const gameId = isValidGameId(body.gameId) ? body.gameId : 'chess';
    const outcome =
      body.outcome === 'win' || body.outcome === 'loss' || body.outcome === 'draw'
        ? body.outcome
        : 'draw';
    const playerSide = body.playerSide === 'b' ? 'b' : 'w';
    const totalMoves =
      typeof body.totalMoves === 'number' && Number.isFinite(body.totalMoves)
        ? Math.max(0, Math.min(500, Math.round(body.totalMoves)))
        : 0;

    const rawMoves = Array.isArray(body.moves) ? body.moves : [];
    const cleanedMoves = rawMoves
      .slice(0, 160)
      .filter((m): m is string => typeof m === 'string')
      .map((m) => m.replace(/[\u0000-\u001F\u007F<>]/g, '').trim().slice(0, 24))
      .filter(Boolean);

    const gameMeta = GAME_CATALOG[gameId];
    const outcomeText = outcome === 'win' ? 'ชนะ' : outcome === 'loss' ? 'แพ้' : 'เสมอ';
    const sideText = playerSide === 'w' ? 'ฝ่ายขาว' : 'ฝ่ายดำ';
    const moveNotationText =
      cleanedMoves.length > 0 ? cleanedMoves.join(' ') : 'จบเกมก่อนเดินหมากมากพอ';

    try {
      const response = await geminiClient.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: [
          `ข้อมูลกระดานล่าสุด:`,
          `- เกม: ${gameMeta.nameTh} (${gameMeta.subtitleTh})`,
          `- ฝั่งของผู้เล่น: ${sideText}`,
          `- ผลลัพธ์: ${outcomeText} (เดินรวม ${totalMoves} ตา)`,
          `- บันทึกการเดิน: ${moveNotationText}`,
          `กรุณาวิเคราะห์เป็นภาษาไทยที่อ่านง่าย กระชับ และนำไปฝึกต่อได้จริง`,
        ].join('\n'),
        config: {
          systemInstruction:
            'คุณคือโค้ชหมากกระดานระดับปรมาจารย์ วิเคราะห์ภาพรวม จุดเด่น จุดเปลี่ยนสำคัญ และคำแนะนำฝึกต่อเป็นภาษาไทยอย่างแม่นยำและสร้างสรรค์',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              accuracyEstimate: {
                type: Type.INTEGER,
                description: 'Estimated play accuracy percentage between 35 and 99',
              },
              summaryTh: {
                type: Type.STRING,
                description: 'Concise 1-2 sentence Thai match summary',
              },
              strengthTh: {
                type: Type.STRING,
                description: 'One concrete strength observed in Thai',
              },
              turningPointTh: {
                type: Type.STRING,
                description: 'Key turning point or tactical focus to improve in Thai',
              },
              nextDrillTh: {
                type: Type.STRING,
                description: 'Actionable training tip for the next match in Thai',
              },
            },
            required: [
              'accuracyEstimate',
              'summaryTh',
              'strengthTh',
              'turningPointTh',
              'nextDrillTh',
            ],
          },
        },
      });

      const parsed = JSON.parse(response.text || '{}') as Record<string, unknown>;
      const accuracyRaw = Number(parsed.accuracyEstimate);
      const accuracyEstimate = Number.isFinite(accuracyRaw)
        ? Math.max(35, Math.min(99, Math.round(accuracyRaw)))
        : 76;

      res.json({
        accuracyEstimate,
        summaryTh: String(parsed.summaryTh || 'วิเคราะห์ภาพรวมกระดานเรียบร้อยแล้ว'),
        strengthTh: String(parsed.strengthTh || 'คุมจังหวะเกมและพัฒนาหมากได้ดี'),
        turningPointTh: String(parsed.turningPointTh || 'ควรทบทวนตาเดินช่วงกลางกระดานเพิ่มเติม'),
        nextDrillTh: String(parsed.nextDrillTh || 'ลองฝึกโจทย์รุกฆาตประจำวันเพื่อเพิ่มความคมชัด'),
      });
    } catch (error) {
      console.error('AI Coach generation error:', error);
      res.status(502).json({
        error: 'ไม่สามารถติดต่อ AI Coach ได้ชั่วคราว กรุณาลองใหม่อีกครั้ง',
      });
    }
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 32 * 1024,
  });

  server.on('upgrade', (req, socket, head) => {
    const pathname = (req.url || '').split('?')[0];
    if (pathname !== '/ws') {
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (ws) => {
    socketMeta.set(ws, {
      roomCode: null,
      role: null,
      token: null,
      msgWindowStart: Date.now(),
      msgCount: 0,
      roomsCreated: 0,
    });

    ws.on('message', (rawData) => {
      const meta = socketMeta.get(ws);
      if (!meta) return;

      const now = Date.now();
      if (now - meta.msgWindowStart > 1000) {
        meta.msgWindowStart = now;
        meta.msgCount = 0;
      }
      meta.msgCount++;
      if (meta.msgCount > 25) {
        sendJson(ws, { type: 'error', message: 'ส่งคำสั่งถี่เกินไป กรุณารอสักครู่' });
        return;
      }

      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(rawData.toString('utf8')) as Record<string, unknown>;
      } catch {
        sendJson(ws, { type: 'error', message: 'รูปแบบข้อมูลไม่ถูกต้อง' });
        return;
      }

      const type = msg.type;
      if (typeof type !== 'string') return;

      if (type === 'ping') {
        sendJson(ws, { type: 'pong' });
        return;
      }

      // CREATE ROOM
      if (type === 'room:create') {
        if (rooms.size >= MAX_ROOMS) {
          sendJson(ws, { type: 'error', message: 'เซิร์ฟเวอร์มีห้องเต็มจำนวนชั่วคราว' });
          return;
        }
        if (meta.roomsCreated >= 12) {
          sendJson(ws, { type: 'error', message: 'สร้างห้องเกินจำนวนที่กำหนดต่อเซสชัน' });
          return;
        }

        const gameId = isValidGameId(msg.gameId) ? msg.gameId : 'chess';
        const timeControl = isValidTimeControl(msg.timeControl) ? msg.timeControl : 'rapid10';
        const hostName = sanitizePlayerName(msg.name);
        const preferredSide =
          msg.preferredSide === 'w' || msg.preferredSide === 'b'
            ? msg.preferredSide
            : Math.random() < 0.5
              ? 'w'
              : 'b';
        const isPublic = msg.isPublic !== false;

        detachSocketFromRoom(ws);

        const code = generateRoomCode();
        const token = generateToken();
        const initialSec = TIME_CONTROLS[timeControl].initialSeconds;
        const session = new BoardGameSession(gameId);

        const seat: PlayerSeat = {
          name: hostName,
          token,
          socket: ws,
          connected: true,
        };

        const room: RoomState = {
          code,
          gameId,
          timeControl,
          isPublic,
          session,
          players: {
            w: preferredSide === 'w' ? seat : null,
            b: preferredSide === 'b' ? seat : null,
          },
          spectators: new Set(),
          moves: [],
          clocks: { w: initialSec, b: initialSec },
          gameOver: null,
          rematchVotes: new Set(),
          createdAt: now,
          lastActivityAt: now,
        };

        rooms.set(code, room);
        meta.roomCode = code;
        meta.role = preferredSide;
        meta.token = token;
        meta.roomsCreated++;

        sendJson(ws, {
          type: 'room:joined',
          code,
          playerToken: token,
          snapshot: buildRoomSnapshot(room, preferredSide),
        });
        return;
      }

      // JOIN / RECONNECT ROOM
      if (type === 'room:join') {
        const rawCode = typeof msg.code === 'string' ? msg.code.trim().toUpperCase() : '';
        if (!/^[A-Z0-9]{4,8}$/.test(rawCode)) {
          sendJson(ws, { type: 'error', message: 'รหัสห้องไม่ถูกต้อง' });
          return;
        }
        const room = rooms.get(rawCode);
        if (!room) {
          sendJson(ws, { type: 'error', message: `ไม่พบห้อง ${rawCode} หรือห้องปิดไปแล้ว` });
          return;
        }

        const playerName = sanitizePlayerName(msg.name);
        const providedToken = typeof msg.playerToken === 'string' ? msg.playerToken : null;

        detachSocketFromRoom(ws);

        let assignedRole: Color | 'spectator' = 'spectator';
        let issuedToken: string | null = null;

        // 1. Check reconnect by secret playerToken
        if (providedToken && room.players.w?.token === providedToken) {
          if (room.players.w.socket && room.players.w.socket !== ws) {
            room.players.w.socket.close();
          }
          room.players.w.socket = ws;
          room.players.w.connected = true;
          if (msg.name) room.players.w.name = playerName;
          assignedRole = 'w';
          issuedToken = providedToken;
        } else if (providedToken && room.players.b?.token === providedToken) {
          if (room.players.b.socket && room.players.b.socket !== ws) {
            room.players.b.socket.close();
          }
          room.players.b.socket = ws;
          room.players.b.connected = true;
          if (msg.name) room.players.b.name = playerName;
          assignedRole = 'b';
          issuedToken = providedToken;
        } else if (!room.players.w) {
          // 2. Take open White seat
          issuedToken = generateToken();
          room.players.w = {
            name: playerName,
            token: issuedToken,
            socket: ws,
            connected: true,
          };
          assignedRole = 'w';
        } else if (!room.players.b) {
          // 3. Take open Black seat
          issuedToken = generateToken();
          room.players.b = {
            name: playerName,
            token: issuedToken,
            socket: ws,
            connected: true,
          };
          assignedRole = 'b';
        } else {
          // 4. Join as Spectator
          room.spectators.add(ws);
          assignedRole = 'spectator';
        }

        room.lastActivityAt = now;
        meta.roomCode = room.code;
        meta.role = assignedRole;
        meta.token = issuedToken;

        sendJson(ws, {
          type: 'room:joined',
          code: room.code,
          playerToken: issuedToken,
          snapshot: buildRoomSnapshot(room, assignedRole),
        });
        broadcastRoomState(room);
        return;
      }

      // LEAVE ROOM
      if (type === 'room:leave') {
        detachSocketFromRoom(ws);
        return;
      }

      // AUTHORITATIVE ACTIONS BELOW REQUIRE ACTIVE ROOM SEAT
      if (!meta.roomCode) {
        sendJson(ws, { type: 'error', message: 'คุณยังไม่ได้เข้าร่วมห้อง' });
        return;
      }
      const room = rooms.get(meta.roomCode);
      if (!room) {
        sendJson(ws, { type: 'error', message: 'ห้องนี้ปิดไปแล้ว' });
        return;
      }

      // MOVE
      if (type === 'room:move') {
        if (meta.role !== 'w' && meta.role !== 'b') {
          sendJson(ws, { type: 'error', message: 'ผู้ชมไม่สามารถเดินหมากได้' });
          return;
        }
        if (room.gameOver) {
          sendJson(ws, { type: 'error', message: 'กระดานนี้จบลงแล้ว' });
          return;
        }
        if (room.session.getTurn() !== meta.role) {
          sendJson(ws, { type: 'error', message: 'ยังไม่ถึงตาเดินของคุณ' });
          return;
        }

        const to = msg.to;
        if (!isValidSquare(to)) {
          sendJson(ws, { type: 'error', message: 'ตำแหน่งปลายทางไม่ถูกต้อง' });
          return;
        }
        const from = msg.from !== undefined ? msg.from : undefined;
        if (from !== undefined && !isValidSquare(from)) {
          sendJson(ws, { type: 'error', message: 'ตำแหน่งต้นทางไม่ถูกต้อง' });
          return;
        }
        const promotion = msg.promotion !== undefined ? msg.promotion : undefined;
        if (promotion !== undefined && !isValidPromotion(promotion)) {
          sendJson(ws, { type: 'error', message: 'ตัวเลื่อนขั้นหมากไม่ถูกต้อง' });
          return;
        }

        const res = room.session.tryMove({ from, to, promotion });
        if (!res.ok || !res.record || !res.syncOptions) {
          sendJson(ws, { type: 'error', message: 'ตาเดินผิดกติกา' });
          return;
        }

        const tc = TIME_CONTROLS[room.timeControl];
        if (tc.initialSeconds > 0 && tc.incrementSeconds > 0 && !res.chainContinues) {
          room.clocks[res.record.color] += tc.incrementSeconds;
        }

        room.moves.push(res.record);
        room.lastMove = res.syncOptions.lastMove;
        room.passedPlayer = res.passedPlayer ?? null;
        if (res.gameOver) {
          room.gameOver = res.gameOver;
        }
        room.lastActivityAt = now;
        broadcastRoomState(room);
        return;
      }

      // RESIGN
      if (type === 'room:resign') {
        if (meta.role !== 'w' && meta.role !== 'b') return;
        if (room.gameOver) return;
        const winner: Color = meta.role === 'w' ? 'b' : 'w';
        const loserName =
          room.players[meta.role]?.name ?? (meta.role === 'w' ? 'ฝ่ายขาว' : 'ฝ่ายดำ');
        room.gameOver = {
          winner,
          reasonTitle: 'ยอมแพ้ (Resignation)',
          reasonDetail: `${loserName} (${meta.role === 'w' ? 'ขาว' : 'ดำ'}) ขอยอมแพ้`,
          totalMoves: room.moves.length,
        };
        room.lastActivityAt = now;
        broadcastRoomState(room);
        return;
      }

      // REMATCH VOTE
      if (type === 'room:rematch') {
        if (meta.role !== 'w' && meta.role !== 'b') return;
        room.rematchVotes.add(meta.role);
        room.lastActivityAt = now;

        const bothPresent = Boolean(room.players.w && room.players.b);
        if (bothPresent && room.rematchVotes.has('w') && room.rematchVotes.has('b')) {
          // Swap sides for fairness!
          const oldW = room.players.w;
          const oldB = room.players.b;
          room.players.w = oldB;
          room.players.b = oldW;

          if (room.players.w?.socket) {
            const m = socketMeta.get(room.players.w.socket);
            if (m) m.role = 'w';
          }
          if (room.players.b?.socket) {
            const m = socketMeta.get(room.players.b.socket);
            if (m) m.role = 'b';
          }

          const initialSec = TIME_CONTROLS[room.timeControl].initialSeconds;
          room.session = new BoardGameSession(room.gameId);
          room.moves = [];
          room.clocks = { w: initialSec, b: initialSec };
          room.gameOver = null;
          room.lastMove = undefined;
          room.passedPlayer = null;
          room.rematchVotes.clear();
        }

        broadcastRoomState(room);
      }
    });

    ws.on('close', () => {
      detachSocketFromRoom(ws);
    });

    ws.on('error', () => {
      detachSocketFromRoom(ws);
    });
  });

  // Authoritative 1s clock tick + periodic room garbage collection
  let gcCounter = 0;
  setInterval(() => {
    const now = Date.now();
    gcCounter++;

    for (const [code, room] of rooms.entries()) {
      const tc = TIME_CONTROLS[room.timeControl];
      if (
        tc.initialSeconds > 0 &&
        !room.gameOver &&
        room.players.w &&
        room.players.b &&
        room.moves.length > 0
      ) {
        const turn = room.session.getTurn();
        room.clocks[turn] = Math.max(0, room.clocks[turn] - 1);
        if (room.clocks[turn] <= 0) {
          const winner: Color = turn === 'w' ? 'b' : 'w';
          const flaggedName =
            room.players[turn]?.name ?? (turn === 'w' ? 'ฝ่ายขาว' : 'ฝ่ายดำ');
          room.gameOver = {
            winner,
            reasonTitle: 'หมดเวลา (Flag Fall)',
            reasonDetail: `${flaggedName} (${turn === 'w' ? 'ขาว' : 'ดำ'}) ใช้เวลาหมดก่อนจบกระดาน`,
            totalMoves: room.moves.length,
          };
          broadcastRoomState(room);
        } else {
          broadcastClock(room);
        }
      }

      if (gcCounter % 60 === 0) {
        const wConn = room.players.w?.connected ?? false;
        const bConn = room.players.b?.connected ?? false;
        const anyConn = wConn || bConn || room.spectators.size > 0;
        const ageMs = now - room.lastActivityAt;
        if ((!anyConn && ageMs > 15 * 60 * 1000) || ageMs > 2 * 60 * 60 * 1000) {
          rooms.delete(code);
        }
      }
    }
  }, 1000);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build artifacts not found');
      }
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(
      `Royal 3D Board Games server listening on http://0.0.0.0:${PORT} (${Object.keys(GAME_CATALOG).length} games)`
    );
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
