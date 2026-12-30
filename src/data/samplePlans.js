/**
 * Built-in architectural sample floor plans so users can immediately explore
 * the 2D editor, 3D walkthrough (WASD + Mouse + E for doors), and Blender export.
 */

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
