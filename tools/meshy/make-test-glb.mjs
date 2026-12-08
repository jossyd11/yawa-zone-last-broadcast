// Writes a synthetic 2048 px textured sphere GLB. Used to test the optimize and check tools without spending Meshy credits.
//   node tools/meshy/make-test-glb.mjs <out.glb>
import { Document, NodeIO } from '@gltf-transform/core';
import sharp from 'sharp';

const doc = new Document();
const buf = doc.createBuffer();
const png = await sharp({ create: { width: 2048, height: 2048, channels: 3, background: { r: 120, g: 90, b: 60 } } }).png().toBuffer();
const tex = doc.createTexture('c').setImage(new Uint8Array(png)).setMimeType('image/png');
const mat = doc.createMaterial('m').setBaseColorTexture(tex);
const N = 40;
const pos = [];
const idx = [];
const uv = [];
for (let j = 0; j <= N; j++) {
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI * 2;
    const b = (j / N) * Math.PI;
    pos.push(Math.cos(a) * Math.sin(b), Math.cos(b), Math.sin(a) * Math.sin(b));
    uv.push(i / N, j / N);
  }
}
for (let j = 0; j < N; j++) {
  for (let i = 0; i < N; i++) {
    const a = j * (N + 1) + i;
    idx.push(a, a + N + 1, a + 1, a + 1, a + N + 1, a + N + 2);
  }
}
const prim = doc.createPrimitive().setMaterial(mat)
  .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(pos)).setBuffer(buf))
  .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(uv)).setBuffer(buf))
  .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(idx)).setBuffer(buf));
const mesh = doc.createMesh('s').addPrimitive(prim);
doc.createScene('s').addChild(doc.createNode('n').setMesh(mesh));
await new NodeIO().write(process.argv[2], doc);
