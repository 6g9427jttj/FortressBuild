# FortressBuild

[Demo Website](https://6g9427jttj.github.io/FortressBuild/)

A 3D HTML5 siege game for phone and PC browsers. Build a fortress around your treasure,
hire an army, and have a swordsman carry the enemy treasure back to your keep.

## Play

- Locally: serve this folder with any static file server and open it in a browser (opening `index.html` as a file does not work, because browsers block ES modules from `file://`). For example: `python3 -m http.server 8000 --bind 127.0.0.1`, then open http://localhost:8000.
- Hosting: it is a static site with no build step. Publish it with GitHub Pages (Settings → Pages → Deploy from a branch → `main`, `/root`).

## HTML5 features

Canvas with WebGL (via Three.js, included in `vendor/`), WebRTC data channels (online play, via PeerJS, included in `vendor/`), Web Audio (all sounds are generated in code), Web Storage (saved fortress and settings), Pointer Events for touch and mouse, ES modules.

## Play online

1. Press **Play online → Create game**.
2. Your friend scans the QR code, opens the link, or presses **Join with a code**.
3. Both build at the same time. The battle starts when both press **Ready**.

The creator plays Blue and their browser runs the match; the friend plays Red. The two
browsers connect directly with WebRTC, so each player can see the other's IP address:
play with people you know. Opening the menu or switching to another app pauses the match
for both. A lost connection ends the match; there is no rejoining.

The free [PeerJS](https://peerjs.com/) server introduces the browsers.

## Every round is different

Each round gets a new battlefield (river crossing, highlands or dark forest, mirrored so it is fair)
and one twist (bonus gold, cheaper wood or stone, gold rush, fog, forced march), shown at the top
while you build. Soldiers cannot cross deep water: they use the bridges or the slow ford, and a
cannonball can destroy a bridge. Hills slow soldiers down but give archers range, and forests slow
everyone. Neutral mines in the middle pay gold to whoever holds them: stand next to one to capture
it. Archers go for them by themselves. Online, the host picks a seed and both browsers build the
same field from it.

## Rules in short

- Each side has gold, a keep with a treasure, and a build phase with blocks (wood or stone, stacked up to 3 high), guards and cannons.
- The battle starts when both are ready. Gold comes in over time; spend it on swordsmen, archers and breakers.
- A swordsman who reaches the enemy treasure carries it home to win. Late in the match, sudden death doubles siege damage and triples income; at the time limit the match is a draw.
- Against the computer you pick easy, normal or hard. Your fortress is saved in the browser and can be reloaded.

## Controls for a shared keyboard

| | Swords | Archers | Breakers | Cannon | In the cannon |
|---|---|---|---|---|---|
| Blue | A | S | D | F | A/D turn, W/S up and down, F fire, Q leave |
| Red | H | J | K | L | H/L turn, K/J up and down, Enter fire, Backspace leave |

When publishing changes, raise the `?v=` number so browsers load the new files:
`grep -rl 'v=9' index.html js tests | xargs sed -i 's/v=9/v=10/g'` (the current number is 9).

## Files

| File | Contents |
|---|---|
| `index.html`, `css/style.css` | Page and interface |
| `js/config.js` | All prices and balancing numbers |
| `js/sim.js` | Game rules, with no graphics |
| `js/ai.js` | Computer opponent |
| `js/render.js` | 3D scene, cameras and effects |
| `js/models.js`, `js/scenery.js` | 3D models and landscape |
| `js/audio.js` | Sound effects |
| `js/online.js` | Online lobby and match |
| `js/net.js`, `js/net-config.js` | WebRTC connection and server settings |
| `js/protocol.js` | Messages between the two browsers |
| `js/main.js` | Screens, input, game loop |

Tests: `node tests/sim.test.js && node tests/protocol.test.js && node tests/terrain.test.js` (Node 22 or newer, nothing to install).

Third-party code is copied into `vendor/` (Three.js 180, PeerJS 1.5.5, qrcode-generator 2.0.4; licences next to them), so
there is no package manager and nothing is downloaded when the game runs.

## Not built yet

Rejoining a dropped online match.
