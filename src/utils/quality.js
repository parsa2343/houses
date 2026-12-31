/**
 * How much detail to draw. Auto gives touch devices smaller maps and lowers the sharpness when frames come
 * late; Best uses full detail everywhere and takes the time it needs. Belongs to the device, not the project.
 */
const is = (q) => typeof window !== 'undefined' && Boolean(window.matchMedia?.(q).matches);

export const quality = {
  best: false,
  /** Full-size light maps, sky and contact shadows. */
  get fine() { return this.best || is('(pointer: fine)'); },
  get smallTextures() { return !this.best && is('(pointer: coarse)'); },
  /** Pixels drawn per CSS pixel. Best draws more than the screen shows, which smooths every edge. */
  get density() { const d = (typeof window !== 'undefined' && window.devicePixelRatio) || 1; return this.best ? Math.min(Math.max(d, 1.5), 3) : Math.min(d, 2); },
};
