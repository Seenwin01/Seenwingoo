#!/usr/bin/env node
/**
 * Shrink a .glb model for the web game with glTF Transform.
 *   node scripts/optimize-glb.mjs input.glb public/models/output.glb [--simplify 0.5]
 * Steps: dedup + prune unused data, weld and (optionally) simplify meshes with meshoptimizer, resize textures to
 * at most 1024 px, reorder for the GPU cache, then meshopt-compress (EXT_meshopt_compression: the game decodes it
 * with three's MeshoptDecoder, see src/city/models.ts).
 * Only use models you have the rights to (CC0, bought, or your own).
 */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, weld, simplify, reorder, meshopt, resample, textureCompress, quantize } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { statSync } from 'node:fs';

const [, , input, output, ...rest] = process.argv;
if (!input || !output) {
  console.error('usage: node scripts/optimize-glb.mjs input.glb output.glb [--simplify 0.5]');
  process.exit(1);
}
const si = rest.indexOf('--simplify');
const ratio = si >= 0 ? Number(rest[si + 1]) : 1;

await MeshoptEncoder.ready;
await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(input);
const steps = [dedup(), prune(), resample(), weld()];
if (ratio < 1) steps.push(simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.001 }));
// textures: cap at 1024 px (no re-encoding here: install `sharp` and add `encoder: sharp, targetFormat: 'webp'` for WebP)
steps.push(textureCompress({ resize: [1024, 1024] }));
steps.push(reorder({ encoder: MeshoptEncoder }), quantize(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
await doc.transform(...steps);
await io.write(output, doc);
const a = statSync(input).size, b = statSync(output).size;
console.log(`${input} ${(a / 1024).toFixed(1)} KB → ${output} ${(b / 1024).toFixed(1)} KB (${Math.round((1 - b / a) * 100)}% smaller)`);
