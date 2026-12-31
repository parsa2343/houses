# PlanWalk 3D

A room planner that runs entirely in the browser. Draw or upload a floor plan, furnish it at exact dimensions, look at it in 3D and walk through it.

## Features

- **3D view**: orbit one room or the whole home. Walls between you and the room are cut away. Drag furniture on the floor; it snaps to walls and shows its width, depth, height and the free space around it. Pieces that overlap, hit a wall or block a door are flagged.
- **Furniture library**: parametric pieces for every room, with baths, showers, toilets, kitchen and laundry appliances and TVs. Change size, design options, material and colour; the model is rebuilt at exactly the size you type (cm or inches).
- **Add from any shop**: import the maker's `.glb` (true size is read from the file), or have Claude model a piece from a product link or photo. On claude.ai this happens in the page; on GitHub Pages you copy the request into a Claude chat and paste the answer back.
- **Floor plan**: draw walls (`W`), doors (`D`) and windows (`N`), or upload a picture and let the app find the walls. Set the scale from one known length (`C`). Rooms are measured between wall faces.
- **Rooms from photos**: add photos of one or more rooms and mark something of known size, such as a TV. Claude works out the walls, openings and furniture to that scale. Without Claude, the four corners of the far wall give a plain room.
- **Design a house**: give a listing link (Centris or another), its text, pictures, or all three. Claude looks the listing up and lays out every storey; the app makes the rooms share walls, adds stairs that fit and says which sizes are estimates. The room sizes in the listing's table are used where they can be found. Listing sites often keep their photos and room table to themselves, so adding those gives a closer result. A link gives text only, never photos: add the listing's pictures (paste or choose, up to 100; icons and copies are left out) and Claude first notes what each one shows, in sets of 24 when there are more, then matches layout, colours, kitchen, fireplace, ceiling trim and recessed lights to them. Every room can be walked to, and stairs are never placed where they would shut one off.
- **As in the pictures**: rooms seen as one space have no wall between them, stairs lie one above the other, and bay windows, glass doors, sliding patio doors and white window frames are built as such. Claude then compares the finished plan with the pictures and corrects it before furnishing.
- **Roof and entrance**: sloped ceilings on the top storey with dormers and skylights, balconies and terraces outside any outer door, and a raised ground floor with steps and a drive down to the garage. Set them under Home, or let Claude read them from the pictures.
- **The outside**: a house gets its walls, roof, garden, street and front door, in the finishes the listing shows. Outside in the storey list takes you there, in the 3D view and in Walk.
- **My houses**: save a home under a name, and open, rename or delete the ones you saved. On claude.ai they are kept with your account, elsewhere in the browser.
- **Storeys and stairs**: add storeys above or below, switch between them, and climb the stairs in Walk.
- **Walk**: first person with `WASD` and mouse, or a joystick on touch screens. `E` opens doors. The front door opens where the home has an outside. All storeys are lit once, up front. Daylight, lamps with soft shadows and light bounced off the walls are ray traced once per layout and stay put while you walk. Each lamp has its own warmth, 1000 K to 5000 K. In walk mode, look at a lamp, door or toilet and press E, click or tap to use it. Reflections line up with the room they are in, and the mirror you look into shows the room as it is. Windows look out on a valley with woods, fields, a lake and mountains, or on your own picture. Finished light is stored on the device, so day, evening and lamps you switched before come back at once. Sunbeams come through the panes.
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

## Texture credits

All photographs are public domain (CC0 1.0).

- Wood: Wood027 by [ambientCG](https://ambientcg.com)
- Brick (large_red_bricks) and leather (brown_leather): Rob Tuytel, [Poly Haven](https://polyhaven.com)
- Velvet (velour_velvet) and wool (poly_wool_herringbone): colormass and Rico Cilliers, Poly Haven

## Shop products

`src/products` holds real products from IKEA, Structube, Castlery, Article, Mobilia, Urban Barn, Bouclair, JYSK, Ruggable and Home Depot Canada. Sizes and prices were read from each store's page on the date in the file and do not update. Listing photos belong to the stores and are not covered by this project's licence. The 3D models were made for this project from the photos and the listed sizes. The file format is in `src/products/README.md`; `scripts/model-check.mjs` draws models beside their photos.
