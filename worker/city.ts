// GET /api/city?area=<preset>  (or ?lat=..&lon=..)
// Fetches buildings, roads, water, green areas and city walls from OpenStreetMap (Overpass API),
// converts them to a compact local-metre format and caches the result at the edge.
// Data © OpenStreetMap contributors, ODbL 1.0 — the attribution string travels with every response.

export const CITY_ATTRIBUTION = '© OpenStreetMap contributors (ODbL)';
const FORMAT_VERSION = 2; // v2: road names (rn)
const HALF_SIZE_M = 320; // area is a 640 m × 640 m square
const CACHE_SECONDS = 7 * 24 * 3600;

export const CITY_PRESETS: Record<string, { lat: number; lon: number; nameTh: string }> = {
  thaphae: { lat: 18.78775, lon: 98.99345, nameTh: 'ประตูท่าแพ เชียงใหม่' },
  kadluang: { lat: 18.7897, lon: 99.0012, nameTh: 'กาดหลวง · ริมแม่น้ำปิง เชียงใหม่' },
  chediluang: { lat: 18.7878, lon: 98.984, nameTh: 'วัดเจดีย์หลวง · วัดพระสิงห์ เชียงใหม่' },
  siphum: { lat: 18.795, lon: 98.9932, nameTh: 'แจ่งศรีภูมิ · คูเมือง เชียงใหม่' },
};

// Public Overpass instances, tried in order (each has a fair-use policy; results are cached for a week).
const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

// ---------------------------------------------------------------------------
// Compact output format (all coordinates in metres, +x = east, +z = south, 0.1 m precision)
// ---------------------------------------------------------------------------
export interface CityData {
  v: number;
  name: string;
  center: { lat: number; lon: number };
  half: number;
  attribution: string;
  /** buildings: [flat x,z ring, height m, kind] — kind 0 house, 1 shop/commercial, 2 temple, 3 big/public, 4 hotel */
  b: Array<[number[], number, number]>;
  /** roads: [flat x,z polyline, width m, kind] — kind 0 major, 1 minor, 2 footway, 3 service */
  r: Array<[number[], number, number]>;
  /** road names, parallel to r: "Thai|English" or "" */
  rn: string[];
  /** water areas: flat x,z rings */
  w: number[][];
  /** waterways (canals, moat lines): [polyline, width] */
  ww: Array<[number[], number]>;
  /** green areas: flat x,z rings */
  g: number[][];
  /** city walls: polylines */
  cw: number[][];
  /** named points: [x, z, name] */
  p: Array<[number, number, string]>;
  fetchedAt: string;
}

interface OverpassElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  tags?: Record<string, string>;
  geometry?: Array<{ lat: number; lon: number } | null>;
  members?: Array<{ type: string; role: string; geometry?: Array<{ lat: number; lon: number } | null> }>;
}

function bboxFor(lat: number, lon: number, half: number) {
  const dLat = half / 110_574;
  const dLon = half / (111_320 * Math.cos((lat * Math.PI) / 180));
  return { s: lat - dLat, w: lon - dLon, n: lat + dLat, e: lon + dLon };
}

function buildQuery(lat: number, lon: number, half: number): string {
  const b = bboxFor(lat, lon, half);
  const bb = `${b.s.toFixed(6)},${b.w.toFixed(6)},${b.n.toFixed(6)},${b.e.toFixed(6)}`;
  return `[out:json][timeout:40][bbox:${bb}];
(
  way["building"];
  relation["building"]["type"="multipolygon"];
  way["highway"];
  way["natural"="water"];
  relation["natural"="water"];
  way["waterway"];
  way["leisure"~"^(park|garden|pitch)$"];
  way["landuse"~"^(grass|forest|recreation_ground|meadow|village_green)$"];
  way["historic"="city_wall"];
  way["barrier"="city_wall"];
  node["historic"]["name"];
  node["tourism"="attraction"]["name"];
  way["amenity"="place_of_worship"]["name"];
);
out geom qt;`;
}

const r1 = (n: number) => Math.round(n * 10) / 10;

export function compactOverpass(
  elements: OverpassElement[],
  center: { lat: number; lon: number },
  half: number,
  name: string
): CityData {
  const cosLat = Math.cos((center.lat * Math.PI) / 180);
  const project = (p: { lat: number; lon: number }): [number, number] => [
    r1((p.lon - center.lon) * 111_320 * cosLat),
    r1(-(p.lat - center.lat) * 110_574),
  ];
  const lim = half + 60;
  const inArea = (x: number, z: number) => Math.abs(x) <= lim && Math.abs(z) <= lim;

  const toFlat = (geom: Array<{ lat: number; lon: number } | null> | undefined): number[] | null => {
    if (!geom || geom.length < 2) return null;
    const out: number[] = [];
    let any = false;
    let px = NaN;
    let pz = NaN;
    for (const g of geom) {
      if (!g) continue;
      const [x, z] = project(g);
      if (x === px && z === pz) continue; // drop duplicate points after rounding
      out.push(x, z);
      px = x;
      pz = z;
      if (inArea(x, z)) any = true;
    }
    return any && out.length >= 4 ? out : null;
  };
  const toRing = (geom: OverpassElement['geometry']): number[] | null => {
    const flat = toFlat(geom);
    if (!flat || flat.length < 6) return null;
    // drop closing point
    if (flat[0] === flat[flat.length - 2] && flat[1] === flat[flat.length - 1]) flat.length -= 2;
    return flat.length >= 6 ? flat : null;
  };

  const out: CityData = {
    v: FORMAT_VERSION,
    name,
    center,
    half,
    attribution: CITY_ATTRIBUTION,
    b: [],
    r: [],
    rn: [],
    w: [],
    ww: [],
    g: [],
    cw: [],
    p: [],
    fetchedAt: new Date().toISOString(),
  };

  const buildingKind = (t: Record<string, string>): number => {
    const bt = t.building || '';
    if (t.amenity === 'place_of_worship' || /^(temple|church|mosque|shrine|chapel|religious|monastery)$/.test(bt)) return 2;
    if (t.tourism === 'hotel' || t.tourism === 'hostel' || t.tourism === 'guest_house' || bt === 'hotel') return 4;
    if (/^(commercial|retail|shop|office|supermarket|kiosk)$/.test(bt) || t.shop) return 1;
    if (/^(public|school|university|hospital|government|civic|train_station|warehouse|industrial)$/.test(bt)) return 3;
    return 0;
  };
  const buildingHeight = (t: Record<string, string>, kind: number): number => {
    const h = parseFloat((t.height || '').replace(',', '.'));
    if (Number.isFinite(h) && h > 1 && h < 300) return r1(h);
    const lv = parseFloat(t['building:levels'] || '');
    if (Number.isFinite(lv) && lv > 0 && lv < 80) return r1(lv * 3.2 + (kind === 2 ? 3 : 0.8));
    if (kind === 2) return 11;
    if (kind === 4) return 13;
    if (kind === 3) return 9;
    if (kind === 1) return 8;
    return 6.4;
  };
  const roadStyle = (hw: string): [number, number] | null => {
    if (/^(motorway|trunk|primary|secondary)(_link)?$/.test(hw)) return [11, 0];
    if (/^(tertiary)(_link)?$/.test(hw)) return [8.5, 0];
    if (/^(residential|unclassified|living_street|road)$/.test(hw)) return [6, 1];
    if (hw === 'service') return [4, 3];
    if (/^(footway|pedestrian|path|steps|cycleway|track)$/.test(hw)) return [2.4, 2];
    return null; // construction, proposed, platform...
  };

  for (const el of elements) {
    const t = el.tags || {};
    if (el.type === 'node') {
      if (el.lat !== undefined && el.lon !== undefined && t.name) {
        const [x, z] = project({ lat: el.lat, lon: el.lon });
        if (inArea(x, z)) out.p.push([x, z, String(t['name:th'] || t.name).slice(0, 60)]);
      }
      continue;
    }
    if (el.type === 'relation') {
      const outers = (el.members || []).filter((m) => m.role === 'outer');
      for (const m of outers) {
        const ring = toRing(m.geometry);
        if (!ring) continue;
        if (t.building) {
          const kind = buildingKind(t);
          out.b.push([ring, buildingHeight(t, kind), kind]);
        } else if (t.natural === 'water') out.w.push(ring);
      }
      continue;
    }
    // ways
    if (t.building && t.building !== 'no') {
      const ring = toRing(el.geometry);
      if (ring) {
        const kind = buildingKind(t);
        out.b.push([ring, buildingHeight(t, kind), kind]);
      }
      continue;
    }
    if (t.amenity === 'place_of_worship' && t.name && el.geometry?.length) {
      // temple grounds: label at its first point
      const g = el.geometry.find(Boolean);
      if (g) {
        const [x, z] = project(g);
        if (inArea(x, z)) out.p.push([x, z, String(t['name:th'] || t.name).slice(0, 60)]);
      }
    }
    if (t.historic === 'city_wall' || t.barrier === 'city_wall') {
      const line = toFlat(el.geometry);
      if (line) out.cw.push(line);
      continue;
    }
    if (t.highway) {
      const st = roadStyle(t.highway);
      const line = st && t.area !== 'yes' ? toFlat(el.geometry) : null;
      if (st && line) {
        out.r.push([line, st[0], st[1]]);
        // street name for signs: "Thai|English" (either may be empty)
        const th = String(t['name:th'] || (/[\u0E00-\u0E7F]/.test(t.name || '') ? t.name : '') || '').slice(0, 40);
        const en = String(t['name:en'] || (!/[\u0E00-\u0E7F]/.test(t.name || '') ? t.name || '' : '')).slice(0, 40);
        out.rn.push(th || en ? th + '|' + en : '');
      }
      continue;
    }
    if (t.natural === 'water') {
      const ring = toRing(el.geometry);
      if (ring) out.w.push(ring);
      continue;
    }
    if (t.waterway) {
      const line = toFlat(el.geometry);
      if (line) out.ww.push([line, t.waterway === 'river' ? 30 : t.waterway === 'canal' ? 10 : 4]);
      continue;
    }
    if (t.leisure || t.landuse) {
      const ring = toRing(el.geometry);
      if (ring) out.g.push(ring);
    }
  }
  return out;
}

async function fetchOverpass(query: string, override?: string): Promise<OverpassElement[]> {
  let lastErr = '';
  for (const endpoint of override ? [override] : OVERPASS_ENDPOINTS) {
    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          'user-agent': 'Seenwingoo-City/1.0 (board game prototype; cached 7 days)',
          accept: 'application/json',
        },
        body: 'data=' + encodeURIComponent(query),
        signal: AbortSignal.timeout(45_000),
      });
      if (!resp.ok) {
        lastErr = `${endpoint} HTTP ${resp.status}`;
        continue;
      }
      const data = (await resp.json()) as { elements?: OverpassElement[] };
      if (Array.isArray(data.elements)) return data.elements;
      lastErr = `${endpoint} no elements`;
    } catch (e) {
      lastErr = `${endpoint} ${(e as Error).message}`;
    }
  }
  throw new Error(lastErr || 'overpass unavailable');
}

const cityRate = new Map<string, { t: number; n: number }>();
function allowUncached(ip: string): boolean {
  const now = Date.now();
  const e = cityRate.get(ip);
  if (!e || now - e.t > 60_000) {
    cityRate.set(ip, { t: now, n: 1 });
    if (cityRate.size > 5000) cityRate.clear();
    return true;
  }
  return ++e.n <= 4;
}

/** `overpassOverride` (env OVERPASS_URL) is only for local testing against a mock server. */
export async function handleCity(request: Request, ctx: ExecutionContext, overpassOverride?: string): Promise<Response> {
  const url = new URL(request.url);
  let lat: number;
  let lon: number;
  let name: string;
  const area = url.searchParams.get('area');
  if (area) {
    const p = CITY_PRESETS[area];
    if (!p) return Response.json({ error: 'ไม่พบพื้นที่นี้' }, { status: 404 });
    ({ lat, lon } = p);
    name = p.nameTh;
  } else {
    lat = Number(url.searchParams.get('lat'));
    lon = Number(url.searchParams.get('lon'));
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 85 || Math.abs(lon) > 180) {
      return Response.json({ error: 'พิกัดไม่ถูกต้อง' }, { status: 400 });
    }
    // snap to ~100 m so nearby requests share one cache entry
    lat = Math.round(lat * 1000) / 1000;
    lon = Math.round(lon * 1000) / 1000;
    name = (url.searchParams.get('name') || '').slice(0, 40) || `${lat}, ${lon}`;
  }

  const cacheKey = new Request(
    `https://city-cache.seenwingoo/v${FORMAT_VERSION}/${lat.toFixed(5)},${lon.toFixed(5)}/${HALF_SIZE_M}`
  );
  const cache = (caches as unknown as { default: Cache }).default;
  const hit = await cache.match(cacheKey);
  if (hit) {
    const h = new Response(hit.body, hit);
    h.headers.set('x-city-cache', 'hit');
    return h;
  }

  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  if (!allowUncached(ip)) {
    return Response.json({ error: 'โหลดแผนที่ถี่เกินไป กรุณารอสักครู่' }, { status: 429 });
  }

  let elements: OverpassElement[];
  try {
    elements = await fetchOverpass(buildQuery(lat, lon, HALF_SIZE_M), overpassOverride);
  } catch (e) {
    console.error('city overpass error', (e as Error).message);
    return Response.json({ error: 'ดึงข้อมูลแผนที่ไม่สำเร็จชั่วคราว กรุณาลองใหม่' }, { status: 502 });
  }
  const data = compactOverpass(elements, { lat, lon }, HALF_SIZE_M, name);
  const body = JSON.stringify(data);
  const resp = new Response(body, {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': `public, max-age=3600, s-maxage=${CACHE_SECONDS}`,
      'x-city-cache': 'miss',
    },
  });
  ctx.waitUntil(cache.put(cacheKey, resp.clone()));
  return resp;
}
