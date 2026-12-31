# Real products

One pair of files per product: `<id>.json` and `<id>.webp` (the listing photo, longest side 360 px, quality about 72, white background is fine; aim for under 14 KB).
Rugs and wall art also have `<id>-top.webp`: the pattern or picture itself, seen flat and square-on, cropped to its edges (longest side 640 px, under 70 KB).

`id` is lower case: `<store>-<name>`, for example `ikea-lauters-floor-lamp`.

```json
{
  "id": "ikea-lauters-floor-lamp",
  "name": "LAUTERS floor lamp, ash and white",
  "brand": "IKEA",
  "price": "CA$99.00",
  "checked": "2026-12-31",
  "url": "https://www.ikea.com/ca/en/p/...",
  "description": "one short factual line",
  "group": "Lights and screens",
  "style": "Scandinavian",
  "category": "solid",
  "place": "wall",
  "width": 62, "depth": 58, "height": 151, "elevation": 0,
  "listed": "Height 151 cm, base 62 cm (as the store writes it)",
  "lamp": { "at": [0, 128, 0], "power": 9 },
  "materials": { "shade": { "kind": "light", "color": "#f6efe2", "label": "Shade" } },
  "parts": []
}
```

- `group`: one of Sofas, Chairs, Tables, Storage, Beds, Lights and screens, Decor, Rugs, Kitchen, Bath.
- `style`: one of Mid-century, Scandinavian, Japandi, Modern, Art deco, Industrial, Bohemian, Coastal, Farmhouse, Traditional, Retro.
- `category` and `place`: `solid` stands on the floor (`place` `wall` = against a wall, `centre` = in the room); `seat` is a dining or desk chair; `rug` lies flat; `small` stands on another piece; `wall` hangs on a wall (`elevation` = its usual height above the floor, in cm); `ceiling` hangs from the ceiling.
- `width`, `depth`, `height` are the overall size in cm from the store's page. If one is not published, estimate it from the photo and say which in `listed`, for example "Depth estimated".
- `lamp` only for lamps: where the bulb is, in cm (same axes as the parts), and how strong: 5 for a table lamp, 9 for a floor lamp or pendant.
- For rugs, `{"kind":"rug","color":"#..","label":"Pile","picture":true}` puts `<id>-top.webp` on that material; for wall art `{"kind":"art",...,"picture":true}`.

## Checking

`NODE_PATH=$(npm root -g) node scripts/model-check.mjs out.png src/products/a.json ...` draws each model beside its photo (front three-quarter, then side). It needs `scripts/preview.html` served at `--url` (default http://localhost:4320).

## Parts

Centimetres. Origin on the floor at the centre of the footprint. +x right, +y up, +z towards the front (the side you sit on or open). Lowest point y = 0. The parts together span the overall size.
`p` = centre `[x,y,z]`, `m` = a key of `materials`, optional `rot` = `[x,y,z]` degrees.

- `box {d:[w,h,d], r, puff, bulge}`: `r` edge radius; `puff` 0..1 domes the top; `bulge` 0..1 swells every face like upholstery. Seat cushions: r 4 to 6, bulge 0.5 to 0.8, puff 0.2.
- `pillow {d:[w,h,d], pinch}`: throw cushion or bed pillow, thin along its shortest side, sewn seam and corners.
- `loft {axis, secs:[[t,a,b,w,h,r],...], end, smooth}`: a skin over rounded-rectangle sections, for anything that curves or tapers: sofa arms, raked backs, shaped seats, wedge bases. `t` runs along the axis, `(a,b)` is the section's centre, `w` x `h` its size, `r` its corner radius, `end` rounds both ends. Axis y: a = x, b = z. Axis x: a = z, b = y. Axis z: a = x, b = y.
- `leaf {p, to, w, up, arch, fold, shape, tone}`: one real leaf with veins, from base `p` to tip `to` (`[x,y,z]` in cm), `w` wide, facing `up`. `arch` curves it along its length, `fold` lifts its sides. Shapes: oval, fiddle, lance, blade, paddle, heart, monstera; `tone` 0 to 3. Use a slot of kind `leaf`, and `bark` and `soil` for the rest of a plant.
- `cyl {d:[w,h,d], taper}`: vertical; `taper` = bottom width / top width (legs that narrow downwards: 0.5). Use `rot` to splay or lay down.
- `sph {d:[w,h,d], half}`, `tor {d:[w,tube,d]}` flat ring.
- `tube {pts:[[x,y,z],...], rad, straight, closed}`: bent legs, wire, arcs, piping.
- `ext {plane:"xy"|"xz"|"zy", pts:[[a,b],...], t, r, smooth, hole}`: an outline with thickness `t` and edge radius `r`.
- `lathe {pts:[[radius,y],...], sz}`: turned legs, vases, shades (open shades: go up the outside and stop).

Material kinds: linen, boucle, velvet, leather, cotton, wood, painted, gloss, metal, plastic, marble, stone, ceramic, glass, mirror, rattan, rug, foliage, light, screen, art. Colours are sampled from the photo's evenly lit areas.
