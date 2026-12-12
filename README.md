# daniel bock is over.

A walkable 3D room. Objects in the room open links. Built with Three.js, no build step.

## Files

- `index.html`: the page (loading screen, menu, controls).
- `main.js`: the room code (walking, collisions, clicking objects).
- `links.json`: the site title, plus the label and URL for each link object.
- `room.glb`: the room, exported from Blender (textures up to 1024 px, posters/records/screens up to 2048).
- `room-mobile.glb`: the same room for phones and tablets, with smaller textures (512 px, posters 1024). iPhones run out of graphics memory with the big textures and show the room almost black.

## Updating the room from Blender

1. Clickable objects are listed by their **Blender object name** under `"objects"` in `links.json`:

   ```json
   "Poster-Horeb": { "label": "Horeb", "sub": "Book · Amazon", "url": "https://www.amazon.de/dp/3754338617" }
   ```

   To add a link, add a line with the object's exact name. Objects named `link_<id>` also work, with their URL under `"links"`.
2. Objects whose names end in **`-col`** (Godot's rule) are solid: you bump into them and they stay visible. `-colonly` makes an object solid but hidden.
3. The Empty named **`spawn`** (in the `Web` collection) is where visitors start. They look along its **green Y arrow**.
4. The lights `Lamp01_Light` … `Lamp03_Light` export with the model. If the room looks too dark or too bright on the web, change `lightScale` at the top of `main.js`.
5. File → Export → glTF 2.0: format **glTF Binary (.glb)**, Include → **Punctual Lights** on, Data → Mesh → **Apply Modifiers** on, Material → Images → **WebP**. Then shrink it (below) and save it here as `room.glb`.

The room is modelled at about 3 Blender units per metre. `unit: 3` in `main.js` scales walking speed, eye height and so on to match.

## Making the model smaller (recommended once the room is detailed)

Compress the model with meshopt and turn the textures into WebP. The site already reads meshopt-compressed files. Don't use Draco compression. Needs Node.js:

```
npx @gltf-transform/cli optimize room.glb room.glb --compress meshopt --texture-compress webp --texture-size 2048
```

GitHub refuses files over 100 MB, and the room should load fast, so aim for a few MB.

## Settings

The top of `main.js` has a `CFG` block with eye height, walk speed, run speed, step height, click distance, field of view, exposure and the hover glow colour.

## Hosting on GitHub Pages

Repo → Settings → Pages → Deploy from branch → `main` / root. To try it on your own computer, run `npx serve` in this folder and open the address it prints. Opening `index.html` directly from disk doesn't work, because browsers block loading the model that way.
