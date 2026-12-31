/** Photographed surfaces, public domain (CC0). Credits are in the README. Evened out so 150/255 is average. */
import wood from '../textures/wood.webp?inline';
import leather from '../textures/leather.webp?inline';
import leatherN from '../textures/leather-n.webp?inline';
import velvet from '../textures/velvet.webp?inline';
import velvetN from '../textures/velvet-n.webp?inline';
import wool from '../textures/wool.webp?inline';
import woolN from '../textures/wool-n.webp?inline';
import brick from '../textures/brick.webp?inline';
import brickN from '../textures/brick-n.webp?inline';
import { photos } from './shaderPaint.js';

const files = { wood, leather, leatherN, velvet, velvetN, wool, woolN, brick, brickN };

/** Decodes the photos before the first material is made. One that fails leaves the drawn surface in place. */
export const loadPhotos = () => Promise.all(Object.entries(files).map(async ([name, src]) => {
  const img = new Image();
  img.src = src;
  try { await img.decode(); photos.set(name, img); } catch { /* drawn instead */ }
}));
