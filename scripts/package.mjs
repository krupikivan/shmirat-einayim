// Zips ext/ for upload to the Chrome Web Store (run `npm run build` first; `npm run package` does both).
import { mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
mkdirSync('dist', { recursive: true });
execFileSync('rm', ['-f', 'dist/shmirat-einayim.zip']);
execFileSync('zip', ['-r', '-q', '../dist/shmirat-einayim.zip', '.', '-x', '*.DS_Store'], { cwd: 'ext' });
console.log('dist/shmirat-einayim.zip ready');
