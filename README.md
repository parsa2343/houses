# PlanWalk 3D

A room planner that runs entirely in the browser. Draw or upload a floor plan, furnish it at exact dimensions, look at it in 3D and walk through it.

## Features

- **3D view**: orbit one room or the whole home. Walls between you and the room are cut away. Drag furniture on the floor; it snaps to walls and shows its width, depth, height and the free space around it. Pieces that overlap, hit a wall or block a door are flagged.
- **Furniture library**: 51 parametric pieces. Change size, design options, material and colour; the model is rebuilt at exactly the size you type (cm or inches).
- **Add from any shop**: import the maker's `.glb` (true size is read from the file), or have Claude model a piece from a product link or photo. On claude.ai this happens in the page; on GitHub Pages you copy the request into a Claude chat and paste the answer back.
- **Floor plan**: draw walls (`W`), doors (`D`) and windows (`N`), or upload a picture and let the app find the walls. Set the scale from one known length (`C`). Rooms are measured between wall faces.
- **Walk**: first person with `WASD` and mouse, or a joystick on touch screens. `E` opens doors. The main entrance stays shut, so you stay in the home. Stand still and the light is ray traced: daylight from the windows, lamps with soft shadows and light bounced off the walls. Sunbeams come through the panes.
- **Save**: project file, picture, `.glb`, `.obj` (zipped) and a Blender script for the shell. Work is also kept in the browser.

Shortcuts: `R` turns the selected piece, arrow keys nudge it 1 cm (Shift: 10 cm), `Ctrl+D` duplicates, hold `Alt` while dragging to turn snapping off.

## Local Development

```bash
npm install
npm run dev
npm test
npm run build:artifact   # one self-contained page in dist-artifact/ for claude.ai
```

## Deploying to GitHub Pages

This repository includes `.github/workflows/deploy.yml`.

1. Push to `main`.
2. In your GitHub repository, open **Settings → Pages** and set **Source** to **GitHub Actions**.
3. The workflow automatically builds `dist/` and publishes your site to GitHub Pages.
