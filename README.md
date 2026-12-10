# FortressBuild

[Demo Website](https://6g9427jttj.github.io/FortressBuild/)

A 3D HTML5 siege game for phone and PC browsers. Build a fortress around your treasure,
hire an army, and have a swordsman carry the enemy treasure back to your keep.

## Play

- Locally: `npm start`, then open http://localhost:8000 (opening `index.html` as a file does not work).
- Online: enable GitHub Pages (Settings → Pages → Deploy from a branch → `main`, `/root`).

## HTML5 features

Canvas with WebGL (via Three.js, included in `vendor/`), Pointer Events for touch and mouse, ES modules.

## Files

| File | Contents |
|---|---|
| `index.html`, `css/style.css` | Page and interface |
| `js/config.js` | All prices and balancing numbers |
| `js/sim.js` | Game rules, with no graphics |
| `js/ai.js` | Computer opponent |
| `js/render.js` | 3D scene and cameras |
| `js/main.js` | Screens, input, game loop |

`npm test` runs the game-rule tests.

## Not built yet

Online multiplayer, sound, saving.
