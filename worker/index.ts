// Cloudflare Worker port of server.ts (Express + ws) — same room logic and wire protocol.
// All rooms live in one Durable Object ("lobby"), mirroring the single in-memory Node process.
import { citySocket } from './cityroom';
import { DurableObject } from 'cloudflare:workers';
import type { Color, PieceSymbol, Square } from 'chess.js';
import { BoardGameSession } from '../src/engine/boardSession';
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
} from '../src/types/boardGame';
import { TIME_CONTROLS } from '../src/types/chess';
import { handleCity } from './city';
import { handlePolyHaven } from './assets';

export interface Env {
  ASSETS: Fetcher;
  LOBBY: DurableObjectNamespace<Lobby>;
  /** Optional secret: set with `wrangler secret put GEMINI_API_KEY` or in the dashboard. */
  GEMINI_API_KEY?: string;
  /** Local testing only: point /api/city at a mock Overpass server. */
  OVERPASS_URL?: string;
  /** Local testing only: mirror Poly Haven files from a mock server. */
  PH_URL?: string;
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

// ---------------------------------------------------------------------------
// City race rooms (/ws-race): a thin relay for racing friends round the Tha Phae track.
// Up to 4 cats per room; positions are relayed as-is (no server simulation), in-game coins only.
// ---------------------------------------------------------------------------
interface RacePeer { id: number; name: string; coat: string; ws: WebSocket; n: number; t0: number }
const raceRooms = new Map<string, { peers: Map<number, RacePeer>; area: string; goAt: number; touched: number }>();
let racePeerId = 1;
function raceSend(ws: WebSocket, m: unknown) { try { ws.send(JSON.stringify(m)); } catch { /* closed */ } }
function raceSocket(ws: WebSocket) {
  let me: RacePeer | null = null;
  let code = '';
  const leave = () => {
    const room = raceRooms.get(code);
    if (!room || !me) return;
    room.peers.delete(me.id);
    for (const p of room.peers.values()) raceSend(p.ws, { t: 'left', id: me.id });
    if (!room.peers.size) raceRooms.delete(code);
    me = null;
  };
  ws.addEventListener('message', (ev) => {
    if (typeof ev.data !== 'string' || ev.data.length > 600) return;
    let m: Record<string, unknown>;
    try { m = JSON.parse(ev.data); } catch { return; }
    const now = Date.now();
    if (m.t === 'join' && !me) {
      code = String(m.room ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      if (code.length < 4) return raceSend(ws, { t: 'err', msg: 'รหัสห้องไม่ถูกต้อง' });
      const area = String(m.area ?? 'thaphae').slice(0, 20);
      // tidy up rooms nobody touched for an hour
      for (const [k, r] of raceRooms) if (now - r.touched > 3600_000) raceRooms.delete(k);
      if (raceRooms.size > 500 && !raceRooms.has(code)) return raceSend(ws, { t: 'err', msg: 'ห้องเต็ม ลองใหม่ภายหลัง' });
      let room = raceRooms.get(code);
      if (!room) { room = { peers: new Map(), area, goAt: 0, touched: now }; raceRooms.set(code, room); }
      if (room.area !== area) return raceSend(ws, { t: 'err', msg: 'ห้องนี้อยู่คนละย่าน' });
      if (room.peers.size >= 4) return raceSend(ws, { t: 'err', msg: 'ห้องนี้ครบ 4 คนแล้ว' });
      me = { id: racePeerId++, name: String(m.name ?? 'แมว').slice(0, 16), coat: String(m.coat ?? 'golden').slice(0, 12), ws, n: 0, t0: now };
      raceSend(ws, { t: 'hello', id: me.id, peers: [...room.peers.values()].map((p) => ({ id: p.id, name: p.name, coat: p.coat })), racing: room.goAt > now - 180_000 && room.goAt > 0 });
      for (const p of room.peers.values()) raceSend(p.ws, { t: 'peer', id: me.id, name: me.name, coat: me.coat });
      room.peers.set(me.id, me);
      return;
    }
    const room = raceRooms.get(code);
    if (!room || !me) return;
    room.touched = now;
    // at most ~20 messages a second per cat
    if (now - me.t0 > 1000) { me.t0 = now; me.n = 0; }
    if (++me.n > 20) return;
    if (m.t === 'pos') {
      const out = { t: 'pos', id: me.id, x: Number(m.x) || 0, z: Number(m.z) || 0, h: Number(m.h) || 0, s: Number(m.s) || 0, p: Number(m.p) || 0 };
      for (const p of room.peers.values()) if (p !== me) raceSend(p.ws, out);
    } else if (m.t === 'start') {
      if (room.goAt && now < room.goAt + 150_000) return;
      room.goAt = now + 5000;
      for (const p of room.peers.values()) raceSend(p.ws, { t: 'go', in: 5000 });
    } else if (m.t === 'fin') {
      const time = Math.max(0, Math.min(999, Number(m.time) || 0));
      for (const p of room.peers.values()) raceSend(p.ws, { t: 'fin', id: me.id, time });
    } else if (m.t === 'reset') {
      room.goAt = 0;
      for (const p of room.peers.values()) raceSend(p.ws, { t: 'reset' });
    }
  });
  ws.addEventListener('close', leave);
  ws.addEventListener('error', leave);
}

/** what an earlier cloud save held, for the "restore an earlier version" list */
function saveSummary(d: Record<string, string>) {
  let shops = 0, rooms = 0;
  for (const [k, v] of Object.entries(d)) {
    try {
      if (k.startsWith('city_biz') && !k.endsWith('_backup')) shops += (JSON.parse(v) as { shops?: Array<{ owner?: string }> }).shops?.filter((x) => x.owner === 'me').length ?? 0;
      if (k === 'city_rent') rooms = Object.keys((JSON.parse(v) as { owned?: object }).owned ?? {}).length;
    } catch { /* */ }
  }
  return { coins: Number(d.city_coins ?? 0) || 0, shops, rooms };
}

export class Lobby extends DurableObject<Env> {
  /** city cloud saves: one 16-letter save code → a copy of the player's city_* data (in-game progress only) */
  private saveHits = new Map<string, { t: number; n: number }>();
  private async citySave(request: Request, url: URL): Promise<Response> {
    const noStore = { 'cache-control': 'no-store' };
    const ip = request.headers.get('CF-Connecting-IP') || 'local';
    const now = Date.now();
    const hit = this.saveHits.get(ip);
    if (hit && now - hit.t < 60_000) { if (++hit.n > 30) return Response.json({ error: 'slow_down' }, { status: 429 }); } else this.saveHits.set(ip, { t: now, n: 1 });
    if (this.saveHits.size > 5000) this.saveHits.clear();
    const keyFor = async (code: string) => {
      const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('city-save:' + code));
      return 'save:' + [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join('');
    };
    const okCode = (c: string) => /^[A-HJ-NP-Z2-9]{16}$/.test(c);
    if (request.method === 'GET') {
      const code = (url.searchParams.get('code') ?? '').toUpperCase();
      if (!okCode(code)) return Response.json({ error: 'bad_code' }, { status: 400 });
      const key = await keyFor(code);
      // ?list=1 → earlier versions (newest first) with a short summary; ?v=N → that earlier version
      if (url.searchParams.has('list') || url.searchParams.has('v')) {
        const hist = (await this.ctx.storage.get<Array<{ data: Record<string, string>; at: number }>>(key + ':h')) ?? [];
        if (url.searchParams.has('v')) {
          const h = hist[Number(url.searchParams.get('v'))];
          return h ? Response.json(h, { headers: noStore }) : Response.json({ error: 'not_found' }, { status: 404, headers: noStore });
        }
        return Response.json({ versions: hist.map((h, i) => ({ v: i, at: h.at, ...saveSummary(h.data) })) }, { headers: noStore });
      }
      const v = await this.ctx.storage.get<{ data: Record<string, string>; at: number }>(key);
      if (!v) return Response.json({ error: 'not_found' }, { status: 404, headers: noStore });
      return Response.json(v, { headers: noStore });
    }
    if (request.method !== 'POST') return Response.json({ error: 'method_not_allowed' }, { status: 405 });
    const text = await request.text();
    if (text.length > 120_000) return Response.json({ error: 'too_big' }, { status: 413 });
    let body: { code?: unknown; data?: unknown };
    try { body = JSON.parse(text); } catch { return Response.json({ error: 'bad_json' }, { status: 400 }); }
    const code = String(body.code ?? '').toUpperCase();
    if (!okCode(code)) return Response.json({ error: 'bad_code' }, { status: 400 });
    const data: Record<string, string> = {};
    if (!body.data || typeof body.data !== 'object') return Response.json({ error: 'bad_data' }, { status: 400 });
    for (const [k, v] of Object.entries(body.data as Record<string, unknown>)) {
      if (/^city_[a-z0-9_]{1,40}$/.test(k) && typeof v === 'string') data[k] = v;
    }
    const key = await keyFor(code);
    // keep earlier versions (one every 20 minutes, the last 8) so an accidental reset can be rolled back
    const prev = await this.ctx.storage.get<{ data: Record<string, string>; at: number }>(key);
    if (prev) {
      const hist = (await this.ctx.storage.get<Array<{ data: Record<string, string>; at: number }>>(key + ':h')) ?? [];
      if (!hist.length || prev.at - hist[0].at >= 20 * 60_000) { hist.unshift(prev); await this.ctx.storage.put(key + ':h', hist.slice(0, 8)); }
    }
    await this.ctx.storage.put(key, { data, at: now });
    return Response.json({ ok: true, at: now }, { headers: noStore });
  }

  /** city leaderboards: top 20 per board ("race:<district>" fastest first, "fish" / "rich" biggest first) */
  private lbHits = new Map<string, { t: number; n: number }>();
  private async leaderboard(request: Request, url: URL): Promise<Response> {
    const okBoard = (b: string) => /^(race:[a-z]{3,12}|fish|rich)$/.test(b);
    const noStore = { 'cache-control': 'no-store' };
    if (request.method === 'GET') {
      const b = url.searchParams.get('b') ?? '';
      if (!okBoard(b)) return Response.json({ error: 'bad_board' }, { status: 400 });
      const top = (await this.ctx.storage.get<Array<{ name: string; v: number; at: number }>>('lb:' + b)) ?? [];
      return Response.json({ top: top.map(({ name, v }) => ({ name, v })) }, { headers: noStore });
    }
    if (request.method !== 'POST') return Response.json({ error: 'method_not_allowed' }, { status: 405 });
    const ip = request.headers.get('CF-Connecting-IP') || 'local';
    const now = Date.now();
    const hit = this.lbHits.get(ip);
    if (hit && now - hit.t < 60_000) { if (++hit.n > 20) return Response.json({ error: 'slow_down' }, { status: 429 }); } else this.lbHits.set(ip, { t: now, n: 1 });
    if (this.lbHits.size > 5000) this.lbHits.clear();
    let body: { b?: unknown; name?: unknown; v?: unknown };
    try { body = await request.json(); } catch { return Response.json({ error: 'bad_json' }, { status: 400 }); }
    const b = String(body.b ?? '');
    if (!okBoard(b)) return Response.json({ error: 'bad_board' }, { status: 400 });
    const name = String(body.name ?? '').replace(/[<>&"\u0000-\u001f]/g, '').trim().slice(0, 16) || 'แมว';
    const v = Number(body.v);
    const lower = b.startsWith('race:');
    const max = lower ? 600 : b === 'fish' ? 100 : 10_000_000;
    if (!Number.isFinite(v) || v <= (lower ? 5 : 0) || v > max) return Response.json({ error: 'bad_value' }, { status: 400 });
    const key = 'lb:' + b;
    const top = (await this.ctx.storage.get<Array<{ name: string; v: number; at: number }>>(key)) ?? [];
    const mine = top.find((e) => e.name === name);
    if (mine) { if (lower ? v < mine.v : v > mine.v) { mine.v = Math.round(v * 100) / 100; mine.at = now; } }
    else top.push({ name, v: Math.round(v * 100) / 100, at: now });
    top.sort((x, y) => (lower ? x.v - y.v : y.v - x.v));
    top.length = Math.min(top.length, 20);
    await this.ctx.storage.put(key, top);
    return Response.json({ ok: true, rank: top.findIndex((e) => e.name === name) + 1 }, { headers: noStore });
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/api/lb') return this.leaderboard(request, url);
    if (url.pathname === '/api/save') return this.citySave(request, url);
    if (url.pathname === '/ws-city' && request.headers.get('Upgrade') === 'websocket') {
      const pair = new WebSocketPair();
      pair[1].accept();
      citySocket(pair[1], url.searchParams.get('zone') ?? 'thaphae');
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    if (url.pathname === '/ws-race' && request.headers.get('Upgrade') === 'websocket') {
      const pair = new WebSocketPair();
      pair[1].accept();
      raceSocket(pair[1]);
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    if (url.pathname === '/api/health') {
      // Public endpoint: expose only what the game UI needs, no server internals.
      return Response.json(
        { ok: true, aiCoachReady: Boolean(this.env.GEMINI_API_KEY) },
        { headers: { 'cache-control': 'no-store' } }
      );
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


// ---------------------------------------------------------------------------
// POST /api/ai-coach — port of the Express handler in server.ts (Gemini REST API).
// ---------------------------------------------------------------------------
const AI_COACH_MODEL = 'gemini-4-hydrogen';
const aiCoachRateLimits = new Map<string, { windowStart: number; count: number }>();

function checkAiCoachRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = aiCoachRateLimits.get(ip);
  if (!entry || now - entry.windowStart > 60_000) {
    aiCoachRateLimits.set(ip, { windowStart: now, count: 1 });
    if (aiCoachRateLimits.size > 5000) aiCoachRateLimits.clear();
    return true;
  }
  if (entry.count >= 12) return false;
  entry.count++;
  return true;
}

async function handleAiCoach(request: Request, env: Env): Promise<Response> {
  const clientIp = request.headers.get('CF-Connecting-IP') || 'unknown';
  if (!checkAiCoachRateLimit(clientIp)) {
    return Response.json({ error: 'เรียกใช้ AI Coach ถี่เกินไป กรุณารอสักครู่แล้วลองใหม่' }, { status: 429 });
  }
  if (!env.GEMINI_API_KEY) {
    return Response.json(
      { error: 'AI Coach ยังไม่เปิดให้บริการในขณะนี้' },
      { status: 503 }
    );
  }

  const raw = await request.text();
  if (raw.length > 32 * 1024) {
    return Response.json({ error: 'รูปแบบคำขอไม่ถูกต้อง' }, { status: 413 });
  }
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return Response.json({ error: 'รูปแบบคำขอไม่ถูกต้อง' }, { status: 400 });
  }
  if (!body || typeof body !== 'object') {
    return Response.json({ error: 'รูปแบบคำขอไม่ถูกต้อง' }, { status: 400 });
  }

  const gameId = isValidGameId(body.gameId) ? body.gameId : 'chess';
  const outcome =
    body.outcome === 'win' || body.outcome === 'loss' || body.outcome === 'draw' ? body.outcome : 'draw';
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
  const moveNotationText = cleanedMoves.length > 0 ? cleanedMoves.join(' ') : 'จบเกมก่อนเดินหมากมากพอ';
  const prompt = [
    `ข้อมูลกระดานล่าสุด:`,
    `- เกม: ${gameMeta.nameTh} (${gameMeta.subtitleTh})`,
    `- ฝั่งของผู้เล่น: ${sideText}`,
    `- ผลลัพธ์: ${outcomeText} (เดินรวม ${totalMoves} ตา)`,
    `- บันทึกการเดิน: ${moveNotationText}`,
    `กรุณาวิเคราะห์เป็นภาษาไทยที่อ่านง่าย กระชับ และนำไปฝึกต่อได้จริง`,
  ].join('\n');

  try {
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${AI_COACH_MODEL}:generateContent`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          systemInstruction: {
            parts: [
              {
                text: 'คุณคือโค้ชหมากกระดานระดับปรมาจารย์ วิเคราะห์ภาพรวม จุดเด่น จุดเปลี่ยนสำคัญ และคำแนะนำฝึกต่อเป็นภาษาไทยอย่างแม่นยำและสร้างสรรค์',
              },
            ],
          },
          generationConfig: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: 'OBJECT',
              properties: {
                accuracyEstimate: { type: 'INTEGER', description: 'Estimated play accuracy percentage between 35 and 99' },
                summaryTh: { type: 'STRING', description: 'Concise 1-2 sentence Thai match summary' },
                strengthTh: { type: 'STRING', description: 'One concrete strength observed in Thai' },
                turningPointTh: { type: 'STRING', description: 'Key turning point or tactical focus to improve in Thai' },
                nextDrillTh: { type: 'STRING', description: 'Actionable training tip for the next match in Thai' },
              },
              required: ['accuracyEstimate', 'summaryTh', 'strengthTh', 'turningPointTh', 'nextDrillTh'],
            },
          },
        }),
      }
    );
    if (!resp.ok) throw new Error(`Gemini HTTP ${resp.status}: ${(await resp.text()).slice(0, 300)}`);
    const data = (await resp.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') || '{}';
    const parsed = JSON.parse(text) as Record<string, unknown>;
    const accuracyRaw = Number(parsed.accuracyEstimate);
    const accuracyEstimate = Number.isFinite(accuracyRaw) ? Math.max(35, Math.min(99, Math.round(accuracyRaw))) : 76;
    return Response.json({
      accuracyEstimate,
      summaryTh: String(parsed.summaryTh || 'วิเคราะห์ภาพรวมกระดานเรียบร้อยแล้ว'),
      strengthTh: String(parsed.strengthTh || 'คุมจังหวะเกมและพัฒนาหมากได้ดี'),
      turningPointTh: String(parsed.turningPointTh || 'ควรทบทวนตาเดินช่วงกลางกระดานเพิ่มเติม'),
      nextDrillTh: String(parsed.nextDrillTh || 'ลองฝึกโจทย์รุกฆาตประจำวันเพื่อเพิ่มความคมชัด'),
    });
  } catch (error) {
    console.error('AI Coach generation error:', error);
    return Response.json({ error: 'AI Coach ไม่พร้อมใช้งานชั่วคราว กรุณาลองใหม่ภายหลัง' }, { status: 502 });
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === '/api/city') {
      if (request.method !== 'GET') return Response.json({ error: 'method_not_allowed' }, { status: 405 });
      return handleCity(request, ctx, env.OVERPASS_URL);
    }
    if (pathname.startsWith('/api/ph/')) {
      return handlePolyHaven(request, ctx, env.PH_URL);
    }
    if (pathname === '/api/ai-coach') {
      if (request.method !== 'POST') return Response.json({ error: 'method_not_allowed' }, { status: 405 });
      return handleAiCoach(request, env);
    }
    if (pathname === '/api/save') {
      const stub = env.LOBBY.get(env.LOBBY.idFromName('race'));
      return stub.fetch(request);
    }
    if (pathname === '/api/lb') {
      const stub = env.LOBBY.get(env.LOBBY.idFromName('race'));
      return stub.fetch(request);
    }
    if (pathname === '/ws-race') {
      const stub = env.LOBBY.get(env.LOBBY.idFromName('race'));
      return stub.fetch(request);
    }
    if (pathname === '/ws-city') {
      // every district's shared room lives in one Durable Object, so invites and shards stay in one place
      const stub = env.LOBBY.get(env.LOBBY.idFromName('city'));
      return stub.fetch(request);
    }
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
