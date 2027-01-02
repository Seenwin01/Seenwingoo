/**
 * /api/ph/<path> — same-origin, edge-cached mirror of a fixed set of CC0 files from Poly Haven
 * (https://polyhaven.com, all assets CC0). Only the files listed in ALLOWED can be fetched,
 * so this is not an open proxy.
 */

const UPSTREAM = 'https://dl.polyhaven.org/file/ph-assets/';

const TEXTURES = ['leafy_grass', 'asphalt_02', 'red_brick_plaster_patch_02', 'plastered_wall_04', 'grey_plaster_02'];
const MAPS = ['diff', 'nor_gl', 'arm'];
const SKY = 'kloofendal_48d_partly_cloudy_puresky';

/**
 * CC0 3D models from Poly Haven (glTF). The .gltf refers to its .bin and to textures/… next to it; upstream the
 * .bin sits in a higher-resolution folder and the textures under Models/jpg/1k, so those paths are mapped here.
 * Only these ids and their listed files are served.
 */
export const MODELS: Record<string, { bin: string; tex: string[] }> = {
  plastic_crate_01: { bin: '4k', tex: ['diff', 'nor_gl', 'arm'] },
  wicker_basket_01: { bin: '8k', tex: ['diff', 'nor_gl', 'arm'] },
  bananas: { bin: '8k', tex: ['diff', 'nor_gl', 'arm'] },
  food_lychee_01: { bin: '8k', tex: ['diff', 'nor_gl', 'rough'] },
  cardboard_box_01: { bin: '4k', tex: ['diff', 'nor_gl', 'arm'] },
  wooden_crate_01: { bin: '8k', tex: ['diff', 'nor_gl', 'arm'] },
};
const MODEL_PATHS = new Map<string, string>();
for (const [id, m] of Object.entries(MODELS)) {
  MODEL_PATHS.set(`Models/gltf/1k/${id}/${id}_1k.gltf`, `Models/gltf/1k/${id}/${id}_1k.gltf`);
  MODEL_PATHS.set(`Models/gltf/1k/${id}/${id}.bin`, `Models/gltf/${m.bin}/${id}/${id}.bin`);
  for (const t of m.tex) MODEL_PATHS.set(`Models/gltf/1k/${id}/textures/${id}_${t}_1k.jpg`, `Models/jpg/1k/${id}/${id}_${t}_1k.jpg`);
}

const ALLOWED = new Set<string>([
  ...TEXTURES.flatMap((id) => MAPS.map((m) => `Textures/jpg/1k/${id}/${id}_${m}_1k.jpg`)),
  // plaza paving (this asset names its colour map "diffuse")
  'Textures/jpg/1k/brick_floor_003/brick_floor_003_diffuse_1k.jpg',
  'Textures/jpg/1k/brick_floor_003/brick_floor_003_nor_gl_1k.jpg',
  'Textures/jpg/1k/brick_floor_003/brick_floor_003_arm_1k.jpg',
  `HDRIs/hdr/1k/${SKY}_1k.hdr`,
  `HDRIs/hdr/2k/${SKY}_2k.hdr`,
]);

export async function handlePolyHaven(request: Request, ctx: ExecutionContext, upstreamOverride?: string): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('method not allowed', { status: 405 });
  const url = new URL(request.url);
  const path = url.pathname.slice('/api/ph/'.length);
  const mapped = MODEL_PATHS.get(path);
  if (!ALLOWED.has(path) && !mapped) return new Response('not found', { status: 404 });

  const cache = caches.default;
  const cacheKey = new Request(`https://city-assets.cache/${path}`);
  const hit = await cache.match(cacheKey);
  if (hit) {
    const r = new Response(hit.body, hit);
    r.headers.set('x-asset-cache', 'hit');
    return r;
  }

  const upstream = (upstreamOverride || UPSTREAM) + (mapped ?? path);
  let up: Response;
  try {
    up = await fetch(upstream, { headers: { 'User-Agent': 'seenwingoo-city/1.0 (+https://seenwingoo-online.punseen.workers.dev)' } });
  } catch {
    return new Response('upstream unavailable', { status: 502, headers: { 'cache-control': 'no-store' } });
  }
  if (!up.ok || !up.body) return new Response('upstream error', { status: 502, headers: { 'cache-control': 'no-store' } });

  const type = path.endsWith('.jpg') ? 'image/jpeg' : path.endsWith('.gltf') ? 'model/gltf+json' : 'application/octet-stream';
  const resp = new Response(up.body, {
    headers: {
      'content-type': type,
      'cache-control': 'public, max-age=31536000, immutable',
      'x-asset-source': 'Poly Haven (CC0)',
    },
  });
  ctx.waitUntil(cache.put(cacheKey, resp.clone()));
  const out = new Response(resp.body, resp);
  out.headers.set('x-asset-cache', 'miss');
  return out;
}
