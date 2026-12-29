# PlanWalk 3D

A 100% client-side web app (ready for GitHub Pages) that turns uploaded floor plan images into interactive 3D walkthroughs and Blender-ready 3D models.

## Features

- **Upload Any Floor Plan Image** (PNG, JPG, WebP, SVG) with automatic in-browser wall detection (adjustable darkness threshold, minimum wall length, and 2-point real-world scale calibration).
- **2D Architectural Blueprint Editor** — Draw walls (`W`) with endpoint & orthogonal snapping, place hinged doors (`D`) with swing arcs, cut window openings (`N`), set spawn direction (`S`), and undo/redo (`Ctrl+Z` / `Ctrl+Y`).
- **3D First-Person Walkthrough & Dollhouse Orbit** — Walk inside with `WASD` + `Shift` sprint, look around with mouse (Pointer Lock), collide smoothly with walls and closed doors, and press `E` to smoothly open/close doors.
- **Export for Blender** — Download `.glb` (glTF 2.0 — `File → Import → glTF 2.0` in Blender), `.obj`, or a native Blender Python script (`.py`) that reconstructs the walls, window cutouts, glass, and doors in Blender collections.

## Local Development

```bash
npm install
npm run dev
```

## Deploying to GitHub Pages

This repository includes `.github/workflows/deploy.yml`.

1. Push to `main`.
2. In your GitHub repository, open **Settings → Pages** and set **Source** to **GitHub Actions**.
3. The workflow automatically builds `dist/` and publishes your site to GitHub Pages.
