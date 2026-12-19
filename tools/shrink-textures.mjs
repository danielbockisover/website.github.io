// Makes room.glb (computers) and room-mobile.glb (phones) from one optimized export,
// with texture sizes that fit the pixel look:
//
//   node tools/shrink-textures.mjs room-full.glb   (see README: "Updating the room from Blender")
//
// Limits (longest side, in pixels):        computers   phones
//   posters, records, screens (links.json)    1024        512
//   other colour textures                      512        256
//   normal and roughness maps                  256        128
// The site draws the room at roughly half the screen's resolution, so bigger textures
// only cost download time and graphics memory (iPhones show a black room when it runs out).
// Textures that are already small enough are left exactly as they are.

import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const LIMITS = {
  'room.glb':        { link: 1024, color: 512, detail: 256 },
  'room-mobile.glb': { link: 512,  color: 256, detail: 128 },
};

const input = process.argv[2];
if (!input) { console.log('usage: node tools/shrink-textures.mjs room-full.glb'); process.exit(1); }
const site = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'); // the website folder

// objects that are links (and their "also" objects), named as in Blender
const links = JSON.parse(fs.readFileSync(path.join(site, 'links.json'), 'utf8'));
const linkNames = new Set();
for (const [name, v] of Object.entries(links.objects || {})) {
  linkNames.add(name);
  for (const extra of [].concat(v.also || [])) linkNames.add(extra);
}
const isLinkName = n => linkNames.has(n) || /^link[_-]/i.test(n);

await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

for (const [outName, lim] of Object.entries(LIMITS)) {
  const doc = await io.read(input);
  const root = doc.getRoot();

  // materials used by link objects (a link node and everything under it)
  const linkMats = new Set();
  const mark = (node, inLink) => {
    const on = inLink || isLinkName(node.getName());
    const mesh = node.getMesh();
    if (on && mesh) for (const p of mesh.listPrimitives()) if (p.getMaterial()) linkMats.add(p.getMaterial());
    for (const c of node.listChildren()) mark(c, on);
  };
  for (const scene of root.listScenes()) for (const n of scene.listChildren()) mark(n, false);

  let before = 0, after = 0, changed = 0;
  for (const tex of root.listTextures()) {
    const img = tex.getImage();
    if (!img) continue;
    before += img.byteLength;
    let max = 0;
    for (const m of root.listMaterials()) {
      const kind =
        m.getBaseColorTexture() === tex || m.getEmissiveTexture() === tex ? (linkMats.has(m) ? 'link' : 'color')
        : m.getNormalTexture() === tex || m.getMetallicRoughnessTexture() === tex || m.getOcclusionTexture() === tex ? 'detail'
        : null;
      if (kind) max = Math.max(max, lim[kind]);
    }
    if (!max) max = lim.color; // used somewhere else (an extension): treat as colour
    const meta = await sharp(img).metadata();
    if (Math.max(meta.width, meta.height) <= max) { after += img.byteLength; continue; }
    const out = await sharp(img)
      .resize({ width: max, height: max, fit: 'inside', kernel: 'lanczos3' })
      .webp({ quality: 88, effort: 6 })
      .toBuffer();
    tex.setImage(new Uint8Array(out)).setMimeType('image/webp');
    if (tex.getURI()) tex.setURI(tex.getURI().replace(/\.\w+$/, '.webp'));
    after += out.byteLength; changed++;
  }

  const file = path.join(site, outName);
  await io.write(file, doc);
  console.log(`${outName}: ${changed} textures made smaller, textures ${(before / 1e6).toFixed(1)} → ${(after / 1e6).toFixed(1)} MB, file ${(fs.statSync(file).size / 1e6).toFixed(1)} MB`);
}
