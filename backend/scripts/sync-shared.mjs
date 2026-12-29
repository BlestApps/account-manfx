import fs from 'fs';
import path from 'path';

const rootDir = path.resolve(import.meta.dirname, '..', '..');
const srcShared = path.join(rootDir, 'frontend', 'src', 'shared');
const dstShared = path.join(rootDir, 'backend', 'src', 'shared');
const srcTypes = path.join(rootDir, 'frontend', 'src', 'types.ts');
const dstTypes = path.join(rootDir, 'backend', 'src', 'types.ts');

if (!fs.existsSync(srcShared) || !fs.existsSync(srcTypes)) {
  console.error('Source frontend/src/shared ou frontend/src/types.ts introuvable.');
  process.exit(1);
}

fs.mkdirSync(dstShared, { recursive: true });
fs.cpSync(srcShared, dstShared, { recursive: true, force: true });
fs.copyFileSync(srcTypes, dstTypes);
console.log('Shared types & helpers synchronized: frontend/src -> backend/src');
