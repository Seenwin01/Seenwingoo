// Cloudflare Worker port of server.ts (Express + ws) — same room logic and wire protocol.
// All rooms live in one Durable Object ("lobby"), mirroring the single in-memory Node process.
import { DurableObject } from 'cloudflare:workers';
import type { Color, PieceSymbol, Square } from 'chess.js';
import { BoardGameSession } from '../src/engine/boardSession';
import {
  GAME_ORDER,
  type GameId,
  type OnlineRoomSnapshot,
  type OnlineRoomSummary,
  type TimeControlKey,
  type UnifiedBoardSyncOptions,
  type UnifiedGameOverState,
  type UnifiedMoveRecord,
} from '../src/types/boardGame';
import { TIME_CONTROLS } from '../src/types/chess';

export interface Env {
  ASSETS: Fetcher;
  LOBBY: DurableObjectNamespace<Lobby>;
}

const MAX_ROOMS = 500;
const MAX_PAYLOAD = 32 * 1024;
const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function randomInt(max: number): number {
  // Rejection sampling for an unbiased value in [0, max)
  const limit = Math.floor(0x100000000 / max) * max;
  const buf = new Uint32Array(1);
  do crypto.getRandomValues(buf);
  while (buf[0] >= limit);
  return buf[0] % max;
}

function randomHex(bytes: number): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, '0')).join('');
}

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
      code += ROOM_CODE_CHARS[randomInt(ROOM_CODE_CHARS.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return randomHex(3).toUpperCase();
}

function generateToken(): string {
  return randomHex(18);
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

  function handleMessage(ws: WebSocket, rawData: string) {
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
        msg = JSON.parse(rawData) as Record<string, unknown>;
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
    }

  let gcCounter = 0;
  function tick() {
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
  }

let tickTimer: ReturnType<typeof setInterval> | null = null;

function ensureTicking() {
  if (tickTimer === null) tickTimer = setInterval(tick, 1000);
}

export class Lobby extends DurableObject<Env> {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/api/health') {
      return Response.json({ ok: true, rooms: rooms.size });
    }
    if (url.pathname === '/api/rooms') {
      return Response.json({ rooms: listOpenRooms() }, { headers: { 'cache-control': 'no-store' } });
    }
    if (url.pathname !== '/ws' || request.headers.get('Upgrade') !== 'websocket') {
      return new Response('Not found', { status: 404 });
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const ws = pair[1];
    // Standard (non-hibernating) sockets: the object stays in memory while anyone is connected,
    // exactly like the original Node process.
    ws.accept();
    ensureTicking();

    socketMeta.set(ws, {
      roomCode: null,
      role: null,
      token: null,
      msgWindowStart: Date.now(),
      msgCount: 0,
      roomsCreated: 0,
    });

    ws.addEventListener('message', (event) => {
      const data = event.data;
      if (typeof data !== 'string') return;
      if (data.length > MAX_PAYLOAD) {
        try {
          ws.close(1009, 'payload too large');
        } catch {
          // ignore
        }
        return;
      }
      handleMessage(ws, data);
    });
    ws.addEventListener('close', () => detachSocketFromRoom(ws));
    ws.addEventListener('error', () => detachSocketFromRoom(ws));

    return new Response(null, { status: 101, webSocket: client });
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === '/ws' || pathname === '/api/health' || pathname === '/api/rooms') {
      const stub = env.LOBBY.get(env.LOBBY.idFromName('lobby'));
      return stub.fetch(request);
    }
    if (pathname.startsWith('/api/')) {
      return Response.json({ error: 'not_found' }, { status: 404 });
    }
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
