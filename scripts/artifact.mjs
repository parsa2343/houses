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
// Sharing is reviewed, and the review takes only JPEG, PNG, GIF and WebP pictures. claude.ai draws the tab icon itself.
html = html.replace(/\s*<link rel="icon"[^>]*data:image\/svg[^>]*>/, '');
// The 3D file loader tests for AVIF with a one-pixel AVIF; every browser this page runs in has it, so a one-pixel GIF answers yes
html = html.replace(/data:image\/avif;base64,[A-Za-z0-9+/=]+/g, 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7');
const odd = html.match(/data:(?:image\/(?!(?:jpeg|png|gif|webp)\b)|video\/(?!(?:mp4|webm)\b)|audio\/(?!(?:mpeg|mp3|wav)\b))[\w.+-]+[;,][^`]{20}/);
if (odd) throw new Error(`Sharing would refuse this file type: ${odd[0]}`);
writeFileSync(`${dir}/index.html`, html);
for (const f of ['assets', 'icons', 'manifest.webmanifest', 'sw.js']) rmSync(`${dir}/${f}`, { recursive: true, force: true });
