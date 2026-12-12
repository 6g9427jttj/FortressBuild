# FortressBuild

[Demo Website](https://6g9427jttj.github.io/FortressBuild/)

A 3D HTML5 siege game for phone and PC browsers. Build a fortress around your treasure,
hire an army, and have a swordsman carry the enemy treasure back to your keep.

## Play

- Locally: `python3 -m http.server 8000 --bind 127.0.0.1`, then open http://localhost:8000 (opening `index.html` as a file does not work).
- Online: enable GitHub Pages (Settings → Pages → Deploy from a branch → `main`, `/root`).
- Your own server: see [Self-hosting with Docker](#self-hosting-with-docker).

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

## Self-hosting with Docker

```sh
docker compose up -d --build
```

Then open `http://<your-computer>:8080` on every device (not `localhost` on the host, or the QR
code points your friend at their own device). Change the port with `FORTRESS_PORT=9000 docker compose up -d`.
Stop it with `docker compose down`.

It starts two containers: `web` (the game, on port 8080) and `peer` (the PeerJS server that
introduces the two browsers). Only `web` is reachable from outside; it passes `/peerjs` on to `peer`,
so everything is one address and one port. Both containers run without root rights, with a
read-only filesystem and no extra capabilities, and `web` sends a strict Content-Security-Policy.
Game data still goes directly between the two browsers.

On the internet, put an HTTPS proxy in front of port 8080 (for example
`caddy reverse-proxy --from game.example.com --to 127.0.0.1:8080`). Browsers refuse a
plain `ws://` connection from an `https://` page, and the game picks `wss://` by itself when
the page is opened over HTTPS. Use `127.0.0.1:8080:8080` as the port in `docker-compose.yml` so only
the proxy can reach it.

Not included: a TURN relay. Two players on strict networks may need one; without it the game uses
the PeerJS defaults (Google STUN, PeerJS relays). To update, run `docker compose pull && docker compose up -d --build`.

*This setup has not been built or run yet, so expect to fix small things on the first try.*

## Controls for a shared keyboard

| | Swords | Archers | Breakers | Cannon | In the cannon |
|---|---|---|---|---|---|
| Blue | A | S | D | F | A/D turn, W/S up and down, F fire, Q leave |
| Red | H | J | K | L | H/L turn, K/J up and down, Enter fire, Backspace leave |

When publishing changes, raise the `?v=` number in `index.html` and the imports in `js/`, so browsers load the new files.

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

Third-party code is copied into `vendor/` (Three.js 180, PeerJS 1.5.5, qrcode-generator 2.0.4), so
there is no package manager and nothing is downloaded when the game runs.

## Not built yet

Rejoining a dropped online match.
