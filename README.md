# daniel bock is over.

A walkable 3D room. Objects in the room open links. Built with Three.js, no build step.

## Files

- `index.html`: the page (loading screen, menu, controls).
- `main.js`: the room code (walking, collisions, clicking objects).
- `links.json`: the site title, plus the label and URL for each link object.
- `room.glb`: the room, exported from Blender (posters/records/screens up to 1024 px, other textures 512, normal/roughness maps 256).
- `room-mobile.glb`: the same room for phones and tablets, with half those sizes. iPhones run out of graphics memory with big textures and show the room almost black.
- `tools/`: the script that makes both files from one export (see below).

## Updating the room from Blender

1. Clickable objects are listed by their **Blender object name** under `"objects"` in `links.json`:

   ```json
   "Poster-Horeb": { "label": "Horeb", "sub": "Book · Amazon", "url": "https://www.amazon.de/dp/3754338617" }
   ```

   To add a link, add a line with the object's exact name. Objects named `link_<id>` also work, with their URL under `"links"`.
2. Objects whose names end in **`-col`** (Godot's rule) are solid: you bump into them and they stay visible. `-colonly` makes an object solid but hidden.
3. The Empty named **`spawn`** (in the `Web` collection) is where visitors start. They look along its **green Y arrow**.
4. The lights `Lamp01_Light` … `Lamp03_Light` export with the model. If the room looks too dark or too bright on the web, change `lightScale` at the top of `main.js`.
5. File → Export → glTF 2.0: format **glTF Binary (.glb)**, Include → **Punctual Lights** on, Data → Mesh → **Apply Modifiers** on, Material → Images → **WebP**. Then make the two web files from it (below).

The room is modelled at about 3 Blender units per metre. `unit: 3` in `main.js` scales walking speed, eye height and so on to match.

## Making room.glb and room-mobile.glb (after every export)

Needs Node.js. In this folder, with the Blender export saved as `export.glb`:

```
npx @gltf-transform/cli optimize export.glb room-full.glb --compress meshopt --texture-compress webp --texture-size 2048
cd tools
npm install
node shrink-textures.mjs ../room-full.glb
```

`npm install` is only needed the first time. The script writes `room.glb` and `room-mobile.glb` with the texture sizes listed above: the room is drawn at about half the screen's resolution, so bigger textures only cost download time and graphics memory. Posters, records and screens are recognised from `links.json` and keep the most detail. The limits are at the top of `tools/shrink-textures.mjs`. Don't commit `export.glb` or `room-full.glb`, and don't use Draco compression.

## Settings

The pixel look is set in `index.html` (`window.SITE_LOOK`). Each room pixel is a whole number of screen pixels, as close to 1.5 points as the screen allows, so the grid is always even. On slow devices the pixels get bigger by themselves, and then shadows switch off. Add `?debug=1` to the address to see the current pixel size and quality.

The top of `main.js` has a `CFG` block with eye height, walk speed, run speed, step height, click distance, field of view, exposure and the hover glow colour.

## Hosting on GitHub Pages

Repo → Settings → Pages → Deploy from branch → `main` / root. To try it on your own computer, run `npx serve` in this folder and open the address it prints. Opening `index.html` directly from disk doesn't work, because browsers block loading the model that way.
