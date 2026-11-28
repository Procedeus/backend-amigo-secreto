import { mkdirSync, writeFileSync } from 'node:fs';

mkdirSync('dist', { recursive: true });
writeFileSync('dist/_keep', '');
console.log('✓ Diretório dist preparado para o deploy no Netlify.');
