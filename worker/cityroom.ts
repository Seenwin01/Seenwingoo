/**
 * Shared city rooms (/ws-city): everyone in the same district sees each other's cats walk about, with emotes,
 * free-typed chat and invites to race. A thin relay inside the Lobby Durable Object:
 *  - one room per district, at most ROOM_CAP cats; when full, the next shard ("thaphae#2"…) opens
 *  - positions are kept server-side and sent to the room as one snapshot 5 times a second
 *  - chat is cleaned on the server before anyone sees it (length, links, phone/account numbers, rude words),
 *    rate-limited, and a cat reported by 3 different players is muted in that room for 15 minutes
 * Nothing here is stored: a room lives only while cats are in it.
 */

const ROOM_CAP = 40;
const ZONES = new Set(['thaphae', 'kadluang']);

interface CityPeer {
  id: number; ws: WebSocket; name: string; coat: string;
  x: number; z: number; h: number; s: number; y: number; at: number;
  msgT: number; msgN: number; chatAt: number[]; mutedUntil: number;
  reportedBy: Set<number>;
}
interface CityRoom { key: string; zone: string; peers: Map<number, CityPeer>; timer: ReturnType<typeof setInterval> | null }

const rooms = new Map<string, CityRoom>();
let nextId = 1;
const send = (ws: WebSocket, m: unknown) => { try { ws.send(JSON.stringify(m)); } catch { /* closed */ } };

// ---- chat cleaning -------------------------------------------------------------------------------------------------
// Thai has no spaces between words, so rude words are matched as substrings. The list is deliberately short and
// obvious; players can also report and mute.
const RUDE = [
  'ควย', 'เหี้ย', 'สัส', 'เย็ด', 'หี', 'แตด', 'ระยำ', 'ชาติหมา', 'อีดอก', 'ส้นตีน', 'จัญไร', 'เงี่ยน', 'ไอ้สัตว์', 'อีสัตว์', 'ดอกทอง', 'กะหรี่', 'แม่ง',
  'fuck', 'fck', 'shit', 'bitch', 'cunt', 'dick', 'pussy', 'nigg', 'fag', 'asshole', 'porn', 'sex', 'nude', 'whore', 'slut',
];
/** words also caught when spelt with gaps or symbols — only ones that can't appear across two ordinary words */
const SQUASH = ['fuck', 'shit', 'bitch', 'cunt', 'pussy', 'nigg', 'whore', 'slut', 'asshole', 'ควย', 'เหี้ย', 'เย็ด'];
const FOLD: Array<[RegExp, string]> = [[/0/g, 'o'], [/1|!/g, 'i'], [/3/g, 'e'], [/4|@/g, 'a'], [/5|\$/g, 's'], [/7/g, 't']];
export function cleanChat(raw: string): string {
  let t = String(raw ?? '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e]/g, '').replace(/\s+/g, ' ').trim().slice(0, 120);
  // links and contact details are never relayed (strangers, scams, personal data)
  t = t.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[อีเมล]');
  t = t.replace(/\b(?:https?:\/\/|www\.)\S+/gi, '[ลิงก์]').replace(/\b[\w.-]+\.(?:com|net|org|co|th|io|me|ly|gg|xyz|app|link)\b\S*/gi, '[ลิงก์]');
  t = t.replace(/(?:\d[\s-]?){7,}/g, '[ตัวเลข]');
  t = t.replace(/(?:line|ไลน์|ig|fb|เฟส)\s*(?:id)?\s*[:：]\s*\S+/gi, '[บัญชี]');
  // rude words → ***
  const low = t.toLowerCase();
  let folded = low; for (const [re, c] of FOLD) folded = folded.replace(re, c);
  const mask = new Array(t.length).fill(false);
  for (const w of RUDE) for (const src of [low, folded]) { let i = src.indexOf(w); while (i >= 0) { for (let k = i; k < i + w.length && k < t.length; k++) mask[k] = true; i = src.indexOf(w, i + 1); } }
  // the same words spelt with gaps or symbols between the letters ("f u c k", "f*ck", "เ-หี้-ย")
  const keep: number[] = [];
  let squash = '';
  for (let i = 0; i < folded.length; i++) if (/[a-z\u0E00-\u0E7F]/.test(folded[i])) { keep.push(i); squash += folded[i]; }
  for (const w of SQUASH) { let i = squash.indexOf(w); while (i >= 0) { for (let k = keep[i]; k <= keep[i + w.length - 1]; k++) mask[k] = true; i = squash.indexOf(w, i + 1); } }
  if (mask.some(Boolean)) t = [...t].map((ch, i) => (mask[i] ? '*' : ch)).join('').replace(/\*{2,}/g, '***');
  return t;
}
export function cleanName(raw: string, id: number): string {
  const n = cleanChat(raw).replace(/\[[^\]]*\]/g, '').slice(0, 16).trim();
  return !n || n.includes('*') ? `แมว${id}` : n;
}

// ---- rooms ---------------------------------------------------------------------------------------------------------
function pickRoom(zone: string): CityRoom {
  for (let n = 1; n < 100; n++) {
    const key = n === 1 ? zone : `${zone}#${n}`;
    let r = rooms.get(key);
    if (!r) { r = { key, zone, peers: new Map(), timer: null }; rooms.set(key, r); }
    if (r.peers.size < ROOM_CAP) return r;
  }
  throw new Error('full');
}
function tick(room: CityRoom) {
  const now = Date.now();
  const list: number[] = [];
  for (const p of room.peers.values()) {
    // a cat that sent nothing for 40 s is gone (closed laptop, lost phone signal)
    if (now - p.at > 40_000) { try { p.ws.close(1000, 'idle'); } catch { /* */ } leave(room, p); continue; }
    list.push(p.id, Math.round(p.x * 10) / 10, Math.round(p.z * 10) / 10, Math.round(p.h * 100) / 100, Math.round(p.s * 10) / 10, Math.round(p.y * 100) / 100);
  }
  const msg = JSON.stringify({ t: 's', c: list });
  for (const p of room.peers.values()) { try { p.ws.send(msg); } catch { /* */ } }
}
function leave(room: CityRoom, me: CityPeer) {
  if (!room.peers.delete(me.id)) return;
  for (const p of room.peers.values()) send(p.ws, { t: 'leave', id: me.id });
  if (!room.peers.size) { if (room.timer) clearInterval(room.timer); rooms.delete(room.key); }
}

export function citySocket(ws: WebSocket, zoneParam: string) {
  const zone = ZONES.has(zoneParam) ? zoneParam : 'thaphae';
  let room: CityRoom | null = null;
  let me: CityPeer | null = null;
  ws.addEventListener('message', (ev) => {
    if (typeof ev.data !== 'string' || ev.data.length > 800) return;
    let m: Record<string, unknown>;
    try { m = JSON.parse(ev.data); } catch { return; }
    const now = Date.now();
    if (m.t === 'hi' && !me) {
      try { room = pickRoom(zone); } catch { return send(ws, { t: 'err', msg: 'ทุกห้องเต็ม ลองใหม่ภายหลัง' }); }
      const id = nextId++;
      me = { id, ws, name: cleanName(String(m.name ?? ''), id), coat: String(m.coat ?? 'white').replace(/[^a-z]/g, '').slice(0, 12), x: Number(m.x) || 0, z: Number(m.z) || 0, h: 0, s: 0, y: 0, at: now, msgT: now, msgN: 0, chatAt: [], mutedUntil: 0, reportedBy: new Set() };
      send(ws, { t: 'welcome', id, room: room.key, name: me.name, cap: ROOM_CAP, peers: [...room.peers.values()].map((p) => ({ id: p.id, name: p.name, coat: p.coat, x: p.x, z: p.z })) });
      for (const p of room.peers.values()) send(p.ws, { t: 'join', id, name: me.name, coat: me.coat, x: me.x, z: me.z });
      room.peers.set(id, me);
      if (!room.timer) { const r = room; r.timer = setInterval(() => tick(r), 200); }
      return;
    }
    if (!me || !room) return;
    me.at = now;
    if (now - me.msgT > 1000) { me.msgT = now; me.msgN = 0; }
    if (++me.msgN > 15) return;
    if (m.t === 'p') {
      const f = (v: unknown, lim: number) => { const n = Number(v); return Number.isFinite(n) ? Math.max(-lim, Math.min(lim, n)) : 0; };
      me.x = f(m.x, 2000); me.z = f(m.z, 2000); me.h = f(m.h, 100); me.s = f(m.s, 30); me.y = f(m.y, 10);
    } else if (m.t === 'emo') {
      const i = Math.floor(Number(m.i)); if (!(i >= 0 && i < 16)) return;
      for (const p of room.peers.values()) send(p.ws, { t: 'emo', id: me.id, i });
    } else if (m.t === 'chat') {
      if (now < me.mutedUntil) return send(ws, { t: 'sys', msg: 'คุณถูกปิดแชทชั่วคราว (มีผู้เล่นรายงาน) ลองใหม่ภายหลัง' });
      me.chatAt = me.chatAt.filter((t0) => now - t0 < 10_000);
      if (me.chatAt.length >= 5 || (me.chatAt.length && now - me.chatAt[me.chatAt.length - 1] < 1200)) return send(ws, { t: 'sys', msg: 'พิมพ์เร็วไป รอสักครู่นะ' });
      const text = cleanChat(String(m.text ?? ''));
      if (!text) return;
      me.chatAt.push(now);
      for (const p of room.peers.values()) send(p.ws, { t: 'chat', id: me.id, name: me.name, text });
    } else if (m.t === 'report') {
      const target = room.peers.get(Math.floor(Number(m.id)));
      if (!target || target === me) return;
      target.reportedBy.add(me.id);
      if (target.reportedBy.size >= 3 && now >= target.mutedUntil) {
        target.mutedUntil = now + 15 * 60_000;
        target.reportedBy.clear();
        send(target.ws, { t: 'sys', msg: 'มีผู้เล่นหลายคนรายงานข้อความของคุณ ปิดแชท 15 นาที' });
      }
      send(ws, { t: 'sys', msg: 'ขอบคุณที่รายงาน เราซ่อนข้อความของผู้เล่นนี้ให้คุณแล้ว' });
    } else if (m.t === 'invite') {
      const target = room.peers.get(Math.floor(Number(m.id)));
      const code = String(m.room ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      if (!target || target === me || code.length < 4) return;
      send(target.ws, { t: 'invite', id: me.id, name: me.name, kind: 'race', room: code });
    }
  });
  const bye = () => { if (room && me) leave(room, me); me = null; };
  ws.addEventListener('close', bye);
  ws.addEventListener('error', bye);
}
