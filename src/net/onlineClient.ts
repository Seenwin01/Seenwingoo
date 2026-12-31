import type { Color, PieceSymbol, Square } from 'chess.js';
import type {
  GameId,
  OnlineRoomSnapshot,
  OnlineRoomSummary,
  TimeControlKey,
} from '../types/boardGame.ts';

type ServerEvent =
  | {
      type: 'room:joined';
      code: string;
      playerToken: string | null;
      snapshot: OnlineRoomSnapshot;
    }
  | { type: 'room:state'; snapshot: OnlineRoomSnapshot }
  | { type: 'room:clock'; clocks: { w: number; b: number }; turn: Color }
  | { type: 'error'; message: string }
  | { type: 'pong' };

export type OnlineConnectionStatus = 'disconnected' | 'connecting' | 'connected';

export interface OnlineClientHandlers {
  onStatusChange?: (status: OnlineConnectionStatus) => void;
  onJoined?: (snapshot: OnlineRoomSnapshot) => void;
  onState?: (snapshot: OnlineRoomSnapshot) => void;
  onClock?: (clocks: { w: number; b: number }, turn: Color) => void;
  onError?: (message: string) => void;
}

const TOKEN_PREFIX = 'royal_board_token_';
const NICKNAME_KEY = 'royal_board_nickname';

export function getSavedNickname(): string {
  try {
    return localStorage.getItem(NICKNAME_KEY) || '';
  } catch {
    return '';
  }
}

export function saveNickname(name: string) {
  try {
    localStorage.setItem(NICKNAME_KEY, name.trim().slice(0, 24));
  } catch {
    // ignore
  }
}

function getStoredRoomToken(code: string): string | null {
  try {
    return sessionStorage.getItem(`${TOKEN_PREFIX}${code}`);
  } catch {
    return null;
  }
}

function setStoredRoomToken(code: string, token: string | null) {
  try {
    if (token) {
      sessionStorage.setItem(`${TOKEN_PREFIX}${code}`, token);
    } else {
      sessionStorage.removeItem(`${TOKEN_PREFIX}${code}`);
    }
  } catch {
    // ignore
  }
}

export async function fetchOpenRooms(): Promise<OnlineRoomSummary[]> {
  try {
    const res = await fetch('/api/rooms', { cache: 'no-store' });
    if (!res.ok) return [];
    const data = (await res.json()) as { rooms?: OnlineRoomSummary[] };
    return Array.isArray(data.rooms) ? data.rooms : [];
  } catch {
    return [];
  }
}

export class OnlineGameClient {
  private ws: WebSocket | null = null;
  private handlers: OnlineClientHandlers = {};
  private activeRoomCode: string | null = null;
  private activeName = 'ผู้เล่น';
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private manualClose = false;
  private retryAttempt = 0;
  private lastPongAt = 0;
  private networkListenersBound = false;

  constructor() {
    if (typeof window !== 'undefined' && !this.networkListenersBound) {
      this.networkListenersBound = true;
      const checkReconnect = () => {
        if (this.manualClose || !this.activeRoomCode) return;
        if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
          this.scheduleReconnect(200);
        } else {
          this.sendRaw({ type: 'ping' });
        }
      };
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) checkReconnect();
      });
      window.addEventListener('online', checkReconnect);
    }
  }

  public setHandlers(handlers: OnlineClientHandlers) {
    this.handlers = handlers;
  }

  private getWsUrl(): string {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws`;
  }

  private ensureSocket(): Promise<void> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      return Promise.resolve();
    }

    if (this.ws && this.ws.readyState === WebSocket.CONNECTING) {
      return new Promise((resolve, reject) => {
        const sock = this.ws!;
        const onOpen = () => {
          cleanup();
          resolve();
        };
        const onErr = () => {
          cleanup();
          reject(new Error('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้'));
        };
        const cleanup = () => {
          sock.removeEventListener('open', onOpen);
          sock.removeEventListener('error', onErr);
        };
        sock.addEventListener('open', onOpen);
        sock.addEventListener('error', onErr);
      });
    }

    this.manualClose = false;
    this.handlers.onStatusChange?.('connecting');

    return new Promise((resolve, reject) => {
      const sock = new WebSocket(this.getWsUrl());
      this.ws = sock;
      let settled = false;

      const connectTimeout = window.setTimeout(() => {
        if (!settled && sock.readyState === WebSocket.CONNECTING) {
          try {
            sock.close();
          } catch {
            // ignore
          }
          settled = true;
          reject(new Error('หมดเวลาเชื่อมต่อเซิร์ฟเวอร์'));
        }
      }, 10000);

      sock.addEventListener('open', () => {
        window.clearTimeout(connectTimeout);
        this.retryAttempt = 0;
        this.lastPongAt = Date.now();
        this.handlers.onStatusChange?.('connected');
        this.startHeartbeat();
        if (!settled) {
          settled = true;
          resolve();
        }
      });

      sock.addEventListener('message', (event) => {
        this.lastPongAt = Date.now();
        try {
          const msg = JSON.parse(String(event.data)) as ServerEvent;
          if (msg.type === 'room:joined') {
            this.activeRoomCode = msg.code;
            setStoredRoomToken(msg.code, msg.playerToken);
            this.handlers.onJoined?.(msg.snapshot);
          } else if (msg.type === 'room:state') {
            this.handlers.onState?.(msg.snapshot);
          } else if (msg.type === 'room:clock') {
            this.handlers.onClock?.(msg.clocks, msg.turn);
          } else if (msg.type === 'error') {
            this.handlers.onError?.(msg.message);
          }
        } catch {
          // ignore malformed messages
        }
      });

      sock.addEventListener('close', () => {
        this.stopHeartbeat();
        this.ws = null;
        this.handlers.onStatusChange?.('disconnected');
        if (!settled) {
          settled = true;
          reject(new Error('การเชื่อมต่อขาดหาย'));
        }
        if (!this.manualClose && this.activeRoomCode) {
          this.scheduleReconnect();
        }
      });

      sock.addEventListener('error', () => {
        if (!settled) {
          settled = true;
          reject(new Error('ไม่สามารถเชื่อมต่อ WebSocket ได้'));
        }
      });
    });
  }

  private startHeartbeat() {
    this.stopHeartbeat();
    this.lastPongAt = Date.now();
    this.pingTimer = window.setInterval(() => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
      if (Date.now() - this.lastPongAt > 50000) {
        // Half-open dead mobile socket — force clean reconnect
        try {
          this.ws.close();
        } catch {
          // ignore
        }
        return;
      }
      try {
        this.ws.send(JSON.stringify({ type: 'ping' }));
      } catch {
        // ignore
      }
    }, 15000);
  }

  private stopHeartbeat() {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private scheduleReconnect(overrideDelayMs?: number) {
    if (this.reconnectTimer !== null) window.clearTimeout(this.reconnectTimer);
    const delay = overrideDelayMs ?? Math.min(800 * Math.pow(1.6, this.retryAttempt), 6000);
    this.retryAttempt++;
    this.reconnectTimer = window.setTimeout(async () => {
      this.reconnectTimer = null;
      if (!this.activeRoomCode || this.manualClose) return;
      try {
        await this.ensureSocket();
        if (this.activeRoomCode) {
          this.sendRaw({
            type: 'room:join',
            code: this.activeRoomCode,
            name: this.activeName,
            playerToken: getStoredRoomToken(this.activeRoomCode),
          });
        }
      } catch {
        this.scheduleReconnect();
      }
    }, delay);
  }

  private sendRaw(payload: Record<string, unknown>) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify(payload));
    return true;
  }

  public async createRoom(params: {
    gameId: GameId;
    timeControl: TimeControlKey;
    name: string;
    preferredSide?: Color | 'random';
    isPublic?: boolean;
  }) {
    this.activeName = params.name.trim() || 'ผู้เล่น';
    saveNickname(this.activeName);
    await this.ensureSocket();
    this.sendRaw({
      type: 'room:create',
      gameId: params.gameId,
      timeControl: params.timeControl,
      name: this.activeName,
      preferredSide: params.preferredSide === 'random' ? undefined : params.preferredSide,
      isPublic: params.isPublic ?? true,
    });
  }

  public async joinRoom(code: string, name: string) {
    const cleanCode = code.trim().toUpperCase();
    this.activeName = name.trim() || 'ผู้เล่น';
    saveNickname(this.activeName);
    this.activeRoomCode = cleanCode;
    await this.ensureSocket();
    this.sendRaw({
      type: 'room:join',
      code: cleanCode,
      name: this.activeName,
      playerToken: getStoredRoomToken(cleanCode),
    });
  }

  public sendMove(input: { from?: Square; to: Square; promotion?: PieceSymbol }) {
    return this.sendRaw({
      type: 'room:move',
      from: input.from,
      to: input.to,
      promotion: input.promotion,
    });
  }

  public resign() {
    return this.sendRaw({ type: 'room:resign' });
  }

  public requestRematch() {
    return this.sendRaw({ type: 'room:rematch' });
  }

  public leaveRoom() {
    this.manualClose = true;
    this.activeRoomCode = null;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.stopHeartbeat();
    if (this.ws) {
      if (this.ws.readyState === WebSocket.OPEN) {
        this.sendRaw({ type: 'room:leave' });
      }
      this.ws.close();
      this.ws = null;
    }
    this.handlers.onStatusChange?.('disconnected');
  }
}
