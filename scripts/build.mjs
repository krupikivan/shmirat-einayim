// Copies the face-api bundle and the two model files the extension needs into ext/.
import { cpSync, mkdirSync } from 'node:fs';
const pkg = 'node_modules/@vladmandic/face-api';
mkdirSync('ext/lib', { recursive: true });
mkdirSync('ext/models', { recursive: true });
cpSync(`${pkg}/dist/face-api.js`, 'ext/lib/face-api.js');
for (const m of ['tiny_face_detector_model', 'age_gender_model']) {
  for (const ext of ['-weights_manifest.json', '.bin']) {
    cpSync(`${pkg}/model/${m}${ext}`, `ext/models/${m}${ext}`);
  }
}
console.log('ext/ ready: load it via chrome://extensions → Load unpacked');

// Person detector (COCO-SSD "lite" graph model, ~4 MB) used by Strict mode. Downloaded once, then cached.
import { existsSync, writeFileSync } from 'node:fs';
const BASE = 'https://storage.googleapis.com/tfjs-models/savedmodel/ssdlite_mobilenet_v2';
mkdirSync('ext/models/coco', { recursive: true });
if (!existsSync('ext/models/coco/group1-shard5of5')) {
  const files = ['model.json', ...[1, 2, 3, 4, 5].map((i) => `group1-shard${i}of5`)];
  for (const f of files) {
    const res = await fetch(`${BASE}/${f}`);
    if (!res.ok) throw new Error(`download ${f}: HTTP ${res.status}`);
    writeFileSync(`ext/models/coco/${f}`, Buffer.from(await res.arrayBuffer()));
  }
  console.log('downloaded COCO-SSD person model');
}
