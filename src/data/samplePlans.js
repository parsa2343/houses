/**
 * Built-in architectural sample floor plans so users can immediately explore
 * the 2D editor, 3D walkthrough (WASD + Mouse + E for doors), and Blender export.
 */

import { newItem } from '../furniture/catalog.js';

/** A catalogue piece at x, y (metres), turned by degrees. */
const piece = (id, x, y, deg, over) => ({ ...newItem(id, over), x, y, rotation: (deg * Math.PI) / 180 });

export const SAMPLE_PLANS = {
  apartment: {
    label: 'Modern 1BR Apartment',
    walls: [
      // Outer shell (10m x 7.5m)
      { id: 'w_north', x1: -5, y1: -3.75, x2: 5, y2: -3.75, thickness: 0.22, height: 2.8 },
      { id: 'w_south', x1: -5, y1: 3.75, x2: 5, y2: 3.75, thickness: 0.22, height: 2.8 },
      { id: 'w_west', x1: -5, y1: -3.75, x2: -5, y2: 3.75, thickness: 0.22, height: 2.8 },
      { id: 'w_east', x1: 5, y1: -3.75, x2: 5, y2: 3.75, thickness: 0.22, height: 2.8 },
      // Bedroom partition (right side)
      { id: 'w_bed_v', x1: 1.0, y1: -3.75, x2: 1.0, y2: 1.1, thickness: 0.16, height: 2.8 },
      { id: 'w_bed_h', x1: 1.0, y1: 1.1, x2: 5.0, y2: 1.1, thickness: 0.16, height: 2.8 },
      // Bathroom partition (bottom-right)
      { id: 'w_bath_v', x1: 2.0, y1: 1.1, x2: 2.0, y2: 3.75, thickness: 0.16, height: 2.8 },
      // Kitchen peninsula divider (top-left)
      { id: 'w_kit_v', x1: -1.6, y1: -3.75, x2: -1.6, y2: -1.2, thickness: 0.16, height: 2.8 },
    ],
    doors: [
      // Entry door on south wall
      { id: 'd_entry', wallId: 'w_south', t: 0.32, width: 0.96, height: 2.15, swingDir: -1, hingeSide: 'start' },
      // Bedroom door
      { id: 'd_bed', wallId: 'w_bed_v', t: 0.72, width: 0.9, height: 2.1, swingDir: -1, hingeSide: 'end' },
      // Bathroom door
      { id: 'd_bath', wallId: 'w_bath_v', t: 0.5, width: 0.82, height: 2.1, swingDir: -1, hingeSide: 'start' },
    ],
    windows: [
      // Living room panoramic windows
      { id: 'win_1', wallId: 'w_west', t: 0.34, width: 1.8, height: 1.5, sillHeight: 0.8 },
      { id: 'win_2', wallId: 'w_west', t: 0.72, width: 1.8, height: 1.5, sillHeight: 0.8 },
      // Kitchen window
      { id: 'win_3', wallId: 'w_north', t: 0.18, width: 1.5, height: 1.2, sillHeight: 1.05 },
      // Bedroom windows
      { id: 'win_4', wallId: 'w_north', t: 0.8, width: 1.7, height: 1.45, sillHeight: 0.85 },
      { id: 'win_5', wallId: 'w_east', t: 0.32, width: 1.6, height: 1.45, sillHeight: 0.85 },
      // Bathroom frosted/high window
      { id: 'win_6', wallId: 'w_east', t: 0.82, width: 0.9, height: 0.7, sillHeight: 1.55 },
    ],
    focusAt: [-2, 1],
    roomMeta: [
      { x: -2, y: 1, name: 'Living and kitchen' },
      { x: 3, y: -1.5, name: 'Bedroom' },
      { x: 3.4, y: 2.4, name: 'Bathroom', floorStyle: 'tile' },
    ],
    furniture: [
      // Living
      piece('rug', -3.3, 1.95, 0, { width: 3, depth: 2.1, slots: { main: { color: '#d8d0c1' }, border: { color: '#a89a86' } } }),
      piece('sofa', -3.3, 0.72, 0, { width: 2.2, depth: 0.92, slots: { main: { color: '#8f9b8a' }, accent: { color: '#c98f5c' } } }),
      piece('coffee-table', -3.3, 1.98, 0, { width: 1.1, depth: 0.6, options: { shape: 'pill' }, slots: { top: { color: '#7a5238' }, legs: { color: '#7a5238' } } }),
      piece('tv-stand', -3.45, 3.425, 180, { width: 1.8 }),
      piece('tv', -3.45, 3.425, 180, { elevation: 0.5 }),
      piece('lounge', -1.45, 1.75, 75, { slots: {} }),
      piece('side-table', -1.9, 0.72, 0),
      piece('table-lamp', -1.9, 0.72, 0, { elevation: 0.52 }),
      piece('floor-lamp', -4.64, 0.72, 0, { options: { style: 'tripod' } }),
      piece('plant', -4.5, 2.75, 0, { width: 0.6, depth: 0.6, height: 1.45 }),
      // Kitchen
      piece('fridge', -4.43, -3.26, 0, { width: 0.88 }),
      piece('base-cabinet', -3.22, -3.32, 0, { width: 1.5 }),
      piece('range', -2.08, -3.29, 0),
      piece('island', -3.3, -1.75, 180, { width: 1.8, depth: 0.8 }),
      piece('stool', -3.75, -1.1, 180), piece('stool', -2.85, -1.1, 180),
      piece('pendant', -3.75, -1.75, 0, { width: 0.36, depth: 0.36, height: 0.95, elevation: 1.85, options: { style: 'dome' }, slots: { shade: { kind: 'metal', color: '#2f3a36' } } }),
      piece('pendant', -2.85, -1.75, 0, { width: 0.36, depth: 0.36, height: 0.95, elevation: 1.85, options: { style: 'dome' }, slots: { shade: { kind: 'metal', color: '#2f3a36' } } }),
      // Dining
      piece('round-table', -0.3, -2.3, 0, { width: 1.15, depth: 1.15 }),
      piece('wishbone', -0.3, -3.1, 0), piece('wishbone', -0.3, -1.5, 180), piece('wishbone', 0.5, -2.3, 90), piece('wishbone', -1.1, -2.3, -90),
      piece('pendant', -0.3, -2.3, 0, { elevation: 1.9 }),
      piece('picture', -0.3, -3.62, 0, { width: 0.9, height: 1.1, elevation: 1.15 }),
      // Hall
      piece('sideboard', 0.75, 3.41, 180, { width: 1.5 }),
      piece('mirror', 0.75, 3.622, 180, { width: 0.8, height: 0.8, elevation: 1.15, options: { shape: 'round' } }),
      // Bedroom
      piece('rug', 3.3, -0.45, 0, { width: 2.6, depth: 1.9, slots: { main: { color: '#e4ddd0' }, border: { color: '#c7b9a3' } } }),
      piece('bed', 3.3, -0.065, 180),
      piece('nightstand', 2.2, 0.81, 180), piece('nightstand', 4.4, 0.81, 180),
      piece('table-lamp', 2.2, 0.81, 180, { elevation: 0.55, width: 0.28, depth: 0.28, height: 0.42 }), piece('table-lamp', 4.4, 0.81, 180, { elevation: 0.55, width: 0.28, depth: 0.28, height: 0.42 }),
      piece('wardrobe', 1.39, -2.8, -90, { width: 1.6 }),
      piece('dresser', 3.1, -3.39, 0, { width: 1.5 }),
      // Bathroom
      piece('vanity', 3.6, 1.435, 0),
      piece('mirror', 3.6, 1.2, 0, { width: 0.7, height: 0.7, elevation: 1.2, options: { shape: 'round' } }),
      piece('toilet', 4.54, 1.9, 90),
      piece('bathtub', 4.03, 3.24, 180),
    ],
    spawn: { x: -2.2, y: 1.8, angle: -0.55 },
    settings: {
      wallHeight: 2.8,
      wallThickness: 0.18,
      showCeiling: true,
      wallStyle: 'plaster',
      floorStyle: 'oak',
    },
  },

  loft: {
    label: 'Open Studio Loft',
    walls: [
      { id: 'l_n', x1: -4.5, y1: -3.2, x2: 4.5, y2: -3.2, thickness: 0.22, height: 3.1 },
      { id: 'l_s', x1: -4.5, y1: 3.2, x2: 4.5, y2: 3.2, thickness: 0.22, height: 3.1 },
      { id: 'l_w', x1: -4.5, y1: -3.2, x2: -4.5, y2: 3.2, thickness: 0.22, height: 3.1 },
      { id: 'l_e', x1: 4.5, y1: -3.2, x2: 4.5, y2: 3.2, thickness: 0.22, height: 3.1 },
      // Study / Bath nook
      { id: 'l_p1', x1: 1.4, y1: -3.2, x2: 1.4, y2: 0.4, thickness: 0.16, height: 3.1 },
      { id: 'l_p2', x1: 1.4, y1: 0.4, x2: 4.5, y2: 0.4, thickness: 0.16, height: 3.1 },
    ],
    doors: [
      { id: 'ld_1', wallId: 'l_s', t: 0.22, width: 0.98, height: 2.2, swingDir: -1, hingeSide: 'start' },
      { id: 'ld_2', wallId: 'l_p2', t: 0.42, width: 0.88, height: 2.1, swingDir: 1, hingeSide: 'start' },
    ],
    windows: [
      { id: 'lw_1', wallId: 'l_n', t: 0.22, width: 2.2, height: 1.85, sillHeight: 0.65 },
      { id: 'lw_2', wallId: 'l_n', t: 0.52, width: 1.8, height: 1.85, sillHeight: 0.65 },
      { id: 'lw_3', wallId: 'l_w', t: 0.5, width: 2.4, height: 1.85, sillHeight: 0.65 },
      { id: 'lw_4', wallId: 'l_e', t: 0.72, width: 1.5, height: 1.6, sillHeight: 0.8 },
    ],
    spawn: { x: -2.0, y: 1.6, angle: -0.45 },
    settings: {
      wallHeight: 3.1,
      wallThickness: 0.18,
      showCeiling: true,
      wallStyle: 'brick',
      floorStyle: 'walnut',
    },
  },

  unite2: {
    label: 'Unité 2 (2e niveau)',
    walls: [
      { id: 'u2_w0', x1: 0.44, y1: -7.58, x2: 3.72, y2: -7.58, thickness: 0.22, height: 2.75 },
      { id: 'u2_w1', x1: 3.72, y1: -7.58, x2: 3.72, y2: 3.82, thickness: 0.22, height: 2.75 },
      { id: 'u2_w2', x1: 3.72, y1: 3.82, x2: 2.63, y2: 3.82, thickness: 0.22, height: 2.75 },
      { id: 'u2_w3', x1: 2.63, y1: 3.82, x2: 2.63, y2: 7.58, thickness: 0.22, height: 2.75 },
      { id: 'u2_w4', x1: -3.72, y1: 7.58, x2: 2.63, y2: 7.58, thickness: 0.22, height: 2.75 },
      { id: 'u2_w5', x1: -3.72, y1: -3.06, x2: -3.72, y2: 7.58, thickness: 0.22, height: 2.75 },
      { id: 'u2_w6', x1: -3.72, y1: -3.06, x2: -0.27, y2: -3.06, thickness: 0.22, height: 2.75 },
      { id: 'u2_w7', x1: -0.27, y1: -3.06, x2: 0.44, y2: -3.74, thickness: 0.22, height: 2.75 },
      { id: 'u2_w8', x1: 0.44, y1: -7.58, x2: 0.44, y2: -3.74, thickness: 0.22, height: 2.75 },
      { id: 'u2_w9', x1: 0.44, y1: -6.41, x2: 3.72, y2: -6.41, thickness: 0.15, height: 2.75 },
      { id: 'u2_w10', x1: 0.44, y1: -2.6, x2: 3.72, y2: -2.6, thickness: 0.15, height: 2.75 },
      { id: 'u2_w11', x1: 0.44, y1: -3.74, x2: 0.99, y2: -2.6, thickness: 0.16, height: 2.75 },
      { id: 'u2_w12', x1: -0.27, y1: -3.06, x2: -0.27, y2: 7.58, thickness: 0.16, height: 2.75 },
      { id: 'u2_w13', x1: -3.72, y1: 0.78, x2: -0.27, y2: 0.78, thickness: 0.14, height: 2.75 },
      { id: 'u2_w14', x1: -3.72, y1: 1.44, x2: -0.27, y2: 1.44, thickness: 0.14, height: 2.75 },
      { id: 'u2_w15', x1: -1.995, y1: 0.78, x2: -1.995, y2: 1.44, thickness: 0.14, height: 2.75 },
      { id: 'u2_w16', x1: -3.72, y1: 4.51, x2: -0.27, y2: 4.51, thickness: 0.15, height: 2.75 },
      { id: 'u2_w17', x1: -0.27, y1: 6.44, x2: 2.63, y2: 6.44, thickness: 0.15, height: 2.75 },
    ],
    doors: [
      { id: 'u2_d0', wallId: 'u2_w9', t: 0.22, width: 0.78, height: 2.1, style: 'single', swingDir: 1, hingeSide: 'start' },
      { id: 'u2_d1', wallId: 'u2_w10', t: 0.36, width: 1.35, height: 2.1, style: 'double', swingDir: 1, hingeSide: 'start' },
      { id: 'u2_d2', wallId: 'u2_w12', t: 0.28, width: 0.85, height: 2.1, style: 'single', swingDir: 1, hingeSide: 'start' },
      { id: 'u2_d3', wallId: 'u2_w12', t: 0.62, width: 0.9, height: 2.1, style: 'single', swingDir: 1, hingeSide: 'start' },
      { id: 'u2_d4', wallId: 'u2_w12', t: 0.84, width: 0.88, height: 2.1, style: 'single', swingDir: 1, hingeSide: 'start' },
      { id: 'u2_d5', wallId: 'u2_w16', t: 0.5, width: 1.55, height: 2.1, style: 'double', swingDir: 1, hingeSide: 'start' },
      { id: 'u2_d6', wallId: 'u2_w17', t: 0.32, width: 0.88, height: 2.1, style: 'single', swingDir: -1, hingeSide: 'start' },
      { id: 'u2_d7', wallId: 'u2_w4', t: 0.74, width: 0.9, height: 2.1, style: 'single', swingDir: 1, hingeSide: 'start' },
      { id: 'u2_d8', wallId: 'u2_w14', t: 0.25, width: 0.95, height: 2.1, style: 'closet', swingDir: 1, hingeSide: 'start' },
      { id: 'u2_d9', wallId: 'u2_w14', t: 0.75, width: 0.95, height: 2.1, style: 'closet', swingDir: 1, hingeSide: 'start' },
    ],
    windows: [
      { id: 'u2_win0', wallId: 'u2_w0', t: 0.5, width: 1.15, height: 1.4, sillHeight: 0.85 },
      { id: 'u2_win1', wallId: 'u2_w8', t: 0.56, width: 1.45, height: 1.4, sillHeight: 0.85 },
      { id: 'u2_win2', wallId: 'u2_w6', t: 0.32, width: 1.1, height: 1.4, sillHeight: 0.85 },
      { id: 'u2_win3', wallId: 'u2_w6', t: 0.72, width: 1.1, height: 1.4, sillHeight: 0.85 },
      { id: 'u2_win4', wallId: 'u2_w4', t: 0.27, width: 1.65, height: 1.4, sillHeight: 0.85 },
      { id: 'u2_win5', wallId: 'u2_w4', t: 0.91, width: 0.62, height: 1.4, sillHeight: 0.85 },
    ],
    furniture: [],
    spawn: { x: 1.48, y: 3.92, angle: -1.57 },
    settings: {
      wallHeight: 2.75,
      wallThickness: 0.18,
      showCeiling: true,
      wallStyle: 'plaster',
      floorStyle: 'oak',
      wallColor: null,
      floorColor: null,
    },
  },
};
