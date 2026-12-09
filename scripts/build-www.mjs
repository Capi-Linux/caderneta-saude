// Copia os arquivos do app web para www/ (usado pelo app Android). O service worker fica de fora.
import { rmSync, mkdirSync, cpSync } from 'node:fs';
rmSync('www', { recursive: true, force: true }); mkdirSync('www');
for (const f of ['index.html', 'manifest.webmanifest', 'js', 'vendor', 'icons']) cpSync(f, 'www/' + f, { recursive: true });
console.log('www pronto');
