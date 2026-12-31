// Draws product models beside their listing photos: node scripts/model-check.mjs out.png src/products/a.json [b.json ...] [--url=http://localhost:4320]
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';

const { chromium } = createRequire(import.meta.url)('playwright');
const args = process.argv.slice(2);
const url = args.find((a) => a.startsWith('--url='))?.slice(6) || 'http://localhost:4320';
const [out, ...files] = args.filter((a) => !a.startsWith('--'));
const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1290, height: 340 * files.length } });
await p.goto(`${url}/scripts/preview.html`);
await p.waitForFunction('window.ready');
const rows = [];
for (const f of files) {
  const q = JSON.parse(readFileSync(f, 'utf8'));
  const photo = f.replace(/\.json$/, '.webp');
  const pic = existsSync(photo) ? `data:image/webp;base64,${readFileSync(photo).toString('base64')}` : '';
  const flat = f.replace(/\.json$/, '-top.webp');
  const top = existsSync(flat) ? `data:image/webp;base64,${readFileSync(flat).toString('base64')}` : null;
  let shots;
  try { shots = [await p.evaluate(([s, d, t]) => window.draw(s, d, t), [q, [0.62, q.height < 5 ? 1.6 : 0.5, 1], top]), await p.evaluate(([s, d, t]) => window.draw(s, d, t), [q, q.elevation || q.height < 5 ? [0, 0.6, 1] : [1, 0.25, 0.25], top])]; } catch (e) { console.log(f, 'FAILED', e.message.split('\n')[0]); shots = ['', '']; }
  rows.push(`<div style="height:340px;display:flex;font:12px sans-serif">${[pic, ...shots].map((s) => `<img src="${s}" style="width:430px;height:335px;object-fit:contain">`).join('')}</div>`);
}
await p.evaluate((h) => { document.body.innerHTML = h; }, rows.join(''));
await p.waitForTimeout(200);
await p.screenshot({ path: out });
await b.close();
