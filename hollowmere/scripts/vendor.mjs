// Copy the parts of three.js the game imports (and everything they import) into public/vendor,
// so the game runs from any static host with no build step and no node_modules.
//   node scripts/vendor.mjs
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'node_modules/three');
const out = join(root, 'public/vendor/three');
const entries = [
  'build/three.module.js',
  'examples/jsm/geometries/RoundedBoxGeometry.js',
  'examples/jsm/postprocessing/EffectComposer.js',
  'examples/jsm/postprocessing/FXAAPass.js',
  'examples/jsm/postprocessing/GTAOPass.js',
  'examples/jsm/postprocessing/OutputPass.js',
  'examples/jsm/postprocessing/RenderPass.js',
  'examples/jsm/postprocessing/SMAAPass.js',
  'examples/jsm/postprocessing/ShaderPass.js',
  'examples/jsm/postprocessing/UnrealBloomPass.js',
  'examples/jsm/utils/BufferGeometryUtils.js',
  'examples/jsm/utils/SkeletonUtils.js',
  'examples/jsm/loaders/GLTFLoader.js',
];

rmSync(out, { recursive: true, force: true });
const seen = new Set();
const queue = [...entries];
while (queue.length) {
  const rel = queue.shift();
  if (seen.has(rel)) continue;
  seen.add(rel);
  const file = join(src, rel);
  if (!existsSync(file)) throw new Error(`missing ${rel}`);
  const code = readFileSync(file, 'utf8');
  mkdirSync(dirname(join(out, rel)), { recursive: true });
  writeFileSync(join(out, rel), code);
  for (const m of code.matchAll(/(?:import|export)[^'"]*?from\s*['"]([^'"]+)['"]|import\s*['"]([^'"]+)['"]/g)) {
    const spec = m[1] || m[2];
    if (spec === 'three') queue.push('build/three.module.js');
    else if (spec.startsWith('three/addons/')) queue.push('examples/jsm/' + spec.slice('three/addons/'.length));
    else if (spec.startsWith('.')) queue.push(relative(src, resolve(dirname(file), spec)));
  }
}
writeFileSync(join(out, 'LICENSE'), readFileSync(join(src, 'LICENSE')));
console.log(`vendored ${seen.size} files from three ${JSON.parse(readFileSync(join(src, 'package.json'))).version}`);
