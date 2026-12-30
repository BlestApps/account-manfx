import fs from 'fs';
import path from 'path';

const rootDir = path.resolve(import.meta.dirname, '..');
const rootDist = path.join(rootDir, 'dist');
const frontendDist = path.join(rootDir, 'frontend', 'dist');
const action = process.argv[2] || '';

if (action === 'clean') {
  fs.rmSync(rootDist, { recursive: true, force: true });
  fs.rmSync(frontendDist, { recursive: true, force: true });
  console.log('Clean complete (dist, frontend/dist).');
} else if (action === 'copy-dist') {
  if (!fs.existsSync(frontendDist)) {
    console.error('frontend/dist introuvable. Executez le build frontend d’abord.');
    process.exit(1);
  }
  fs.rmSync(rootDist, { recursive: true, force: true });
  fs.cpSync(frontendDist, rootDist, { recursive: true, force: true });
  console.log('Copied frontend/dist -> dist.');
} else {
  console.error('Usage: node scripts/build-utils.mjs <clean|copy-dist>');
  process.exit(1);
}
