// Folds the build into one self-contained page for claude.ai: no manifest, icons or service worker.
import { readFileSync, rmSync, writeFileSync } from 'node:fs';

const dir = 'dist-artifact';
let html = readFileSync(`${dir}/index.html`, 'utf8');
html = html.replace(/\s*<!-- web-only -->[\s\S]*?<!-- \/web-only -->/, '');
html = html.replace(/<link rel="stylesheet"[^>]*href="\.\/(assets\/[^"]+\.css)"[^>]*>/, (_, f) => `<style>${readFileSync(`${dir}/${f}`, 'utf8')}</style>`);
let js = '';
html = html.replace(/<script type="module"[^>]*src="\.\/(assets\/[^"]+\.js)"[^>]*><\/script>/, (_, f) => { js = readFileSync(`${dir}/${f}`, 'utf8'); return ''; });
if (!js || html.includes('./assets/')) throw new Error('The build layout changed; update scripts/artifact.mjs');
html = html.replace('</body>', () => `<script type="module">${js.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--')}</script>\n  </body>`);
writeFileSync(`${dir}/index.html`, html);
for (const f of ['assets', 'icons', 'manifest.webmanifest', 'sw.js']) rmSync(`${dir}/${f}`, { recursive: true, force: true });
