/**
 * "Play online": the lobby screens and the match between two browsers.
 *
 * Who runs what:
 *  - The creator of a game is the HOST (Blue). Only the host runs the rules (sim.step), so the
 *    two players can never disagree about what happened.
 *  - The friend is the GUEST (Red). The guest sends commands (deploy a soldier, fire the cannon),
 *    and draws the snapshots the host sends about 15 times a second (SEND_EVERY). Between
 *    snapshots the guest only moves shots along their path (guestStep) so they fly smoothly.
 *  - Both sides build the same field from a seed chosen by the host, so only the seed travels.
 *  - Network data is untrusted: protocol.js validates every command and snapshot.
 *
 * Message flow:  guest hello -> host welcome(seed) -> both build -> guest ready(fortress),
 * host starts when both are ready -> host state... / guest deploy, fire -> state with winner.
 * Pausing: either player's menu or hidden tab freezes the match for both.
 *
 * This module draws no graphics and starts no loop. main.js calls `tick`, `share` and
 * `guestStep` from its frame loop, and passes in the screen functions through `app`.
 */
import * as sim from './sim.js?v=10';
import { BALL, ARROW_SPEED } from './config.js?v=10';
import { openLink } from './net.js?v=10';
import { PROTOCOL, makeCode, readCode, makeSeed, readSeed, parseCommand, encodeState, encodeGrid, applyState } from './protocol.js?v=10';
import qrcode from '../vendor/qrcode.js';

const SEND_EVERY = 1 / 15; // seconds between state updates
const PROBLEMS = {
  'no-game': 'There is no game with that code. Check the code, and that your friend still has the game open.',
  timeout: 'Could not connect. Your friend should keep the game open. If it still fails, your network may block direct connections: try another Wi-Fi or mobile data.',
  server: 'Could not reach the connection server. Check your internet connection and try again.',
  'no-webrtc': 'This browser does not support online play (WebRTC).',
  full: 'That game already has two players.',
  version: 'The two games are different versions. Both of you reload the page and try again.',
  left: 'Your friend left the match.',
  lost: 'The connection to your friend was lost.',
};

/**
 * Create the online-play controller.
 *
 * @param {object} app What main.js lends us, so this module does not import main.js:
 *   `game()` current game state, `overlay(title, text, buttons, extra)` and `closeOverlay()` to show
 *   screens, `button(label, sub, onClick)` to make a button, `toast(text)`, `home()` back to the
 *   start screen, `reset()` clear the previous match, `enterBattle()` switch to the battle UI,
 *   `startRound(team, seed)` begin a new round, `resetView()` clear the 3D unit cache.
 * @returns {object} The controller:
 *   `lobby(back)` show the create / join screen; `join(code, back)` ask for a code (prefilled);
 *   `leave()`, `menu()`, `ready()`, `rematch()` player actions;
 *   `command(msg)` guest sends a command to the host;
 *   `share(events, dt)` host: send a snapshot when due; `tick(dt)` host: run the start countdown;
 *   `guestStep(dt)` guest: move shots between snapshots, returns the events to announce;
 *   `justEnded()` guest: true once when the host declares the match over;
 *   and the read-only values `team`, `isGuest`, `frozen`, `countdown`, `quiet`, `friendReady`.
 */
export function createOnline(app) {
  const { button } = app;
  let link = null;
  let role = null; // 'host' or 'guest'
  let s = fresh();

  function fresh() {
    return {
      iAmReady: false, friendFortress: null, friendReady: false,
      menu: false, away: document.hidden, friendPaused: false, quiet: false, toldPause: false,
      countdown: 0, since: 0, grid: '', events: [], ended: false,
      rematch: false, friendRematch: false,
    };
  }

  const el = (tag, props) => Object.assign(document.createElement(tag), props);

  // ---------- lobby ----------

  function lobby(back) {
    app.overlay('Play online', 'Each player uses their own phone or computer.', [
      primary('Create game', () => create(back)),
      button('Join with a code', '', () => askCode('', back)),
      button('Back', '', back),
    ]);
  }

  function primary(label, onClick) {
    const b = button(label, '', onClick);
    b.className = 'primary';
    return b;
  }

  function askCode(code, back) {
    const input = el('input', { id: 'code', value: code, placeholder: 'Code or link', autocomplete: 'off', spellcheck: false });
    input.setAttribute('autocapitalize', 'characters');
    input.setAttribute('aria-label', 'Game code');
    const join = () => {
      const typed = readCode(input.value);
      if (!typed) return app.toast('A game code has 6 letters and numbers');
      connect(typed, back);
    };
    input.addEventListener('keydown', (e) => e.key === 'Enter' && join());
    app.overlay('Join a game', 'Enter the code your friend sees.', [primary('Join', join), button('Back', '', back)], [input]);
    if (!code) input.focus();
  }

  function abandon(back) {
    link?.close();
    link = role = null;
    back();
  }

  function failed(reason, back) {
    link = role = null;
    app.overlay('Online play', PROBLEMS[reason] || PROBLEMS.timeout, [primary('Back', back)]);
  }

  function create(back) {
    role = 'host';
    app.overlay('Creating game…', 'Contacting the connection server.', [button('Cancel', '', () => abandon(back))]);
    link = openLink({
      ...handlers(back),
      host: true,
      code: makeCode(),
      onCode: (code) => invite(code, back),
      onConnect: () => {}, // wait for the friend's hello
    });
  }

  function invite(code, back) {
    const url = `${location.origin}${location.pathname}?join=${code}`;
    const qr = qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    const share = button(navigator.share ? 'Share link' : 'Copy link', '', async () => {
      try {
        if (navigator.share) await navigator.share({ title: 'FortressBuild', url });
        else {
          await navigator.clipboard.writeText(url);
          app.toast('Link copied');
        }
      } catch (err) {
        if (err.name !== 'AbortError') app.toast(url);
      }
    });
    share.className = 'primary';
    app.overlay('Invite your friend', 'Let them scan this, or send the link or code. Keep this page open.', [share, button('Cancel', '', () => abandon(back))], [
      el('p', { className: 'code', textContent: code }),
      el('img', { id: 'joinqr', src: qr.createDataURL(4, 12), alt: 'QR code to join this game' }),
    ]);
  }

  function connect(code, back) {
    role = 'guest';
    app.overlay('Connecting…', `Joining game ${code}.`, [button('Cancel', '', () => abandon(back))]);
    link = openLink({
      ...handlers(back),
      host: false,
      code,
      onConnect: () => link.send({ type: 'hello', v: PROTOCOL }),
    });
  }

  function handlers(back) {
    let started = false;
    const end = (reason) => {
      if (!started) return failed(reason, back);
      link = role = null;
      app.reset();
      app.overlay('Match over', PROBLEMS[reason] || PROBLEMS.lost, [primary('Back to start', app.home)]);
    };
    return {
      onError: (reason) => failed(reason, back),
      onClose: end,
      onQuiet: (quiet) => {
        s.quiet = quiet;
      },
      onMessage: (msg) => {
        try {
          if (role === 'host' && msg.type === 'hello') {
            if (msg.v !== PROTOCOL) {
              link.send({ type: 'version' });
              const old = link;
              setTimeout(() => old.close(), 500);
              return failed('version', back);
            }
            const seed = makeSeed(); // the host decides the field and the twist
            link.send({ type: 'welcome', v: PROTOCOL, seed });
            started = true;
            newRound(seed);
          } else if (role === 'guest' && msg.type === 'welcome') {
            const seed = readSeed(msg.seed);
            if (seed === null) return abandon(() => failed('version', back));
            started = true;
            newRound(seed);
          } else if (role === 'guest' && msg.type === 'version') abandon(() => failed('version', back));
          else if (started) receive(msg);
        } catch (err) {
          console.warn('Ignored a bad message', err);
        }
      },
    };
  }

  // ---------- match ----------

  const team = () => (role === 'guest' ? 1 : 0);

  function newRound(seed) {
    s = fresh();
    app.startRound(team(), seed);
  }

  function receive(msg) {
    const game = app.game();
    if (msg.type === 'pause') {
      s.friendPaused = !!msg.on;
      showPause();
    } else if (msg.type === 'rematch') {
      s.friendRematch = true;
      if (role === 'host' && s.rematch) restart();
      else if (!s.rematch) app.toast('Your friend wants a rematch');
    } else if (role === 'host') {
      if (msg.type === 'ready' && game.phase === 'build') {
        s.friendFortress = msg.fortress;
        if (s.iAmReady) begin();
        else app.toast('Your friend is ready');
      } else if (game.phase === 'battle' && !frozen()) {
        const command = parseCommand(msg);
        if (command?.type === 'deploy') sim.deploy(game, 1, command.kind);
        else if (command?.type === 'fire') sim.fire(game, 1, command.yaw, command.pitch);
      }
    } else if (msg.type === 'friendReady') {
      s.friendReady = true;
      if (!s.iAmReady) app.toast('Your friend is ready');
    } else if (msg.type === 'rebuild') newRound(readSeed(msg.seed) ?? 0);
    else if (msg.type === 'state') {
      const first = game.phase === 'build';
      if (first) app.resetView(); // the build preview used its own unit numbers
      applyState(game, msg);
      s.countdown = Number(msg.countdown) || 0;
      s.events.push(...game.events.splice(0));
      if (first) {
        app.enterBattle();
        tellPause();
      }
    }
  }

  // host: both fortresses are in, so start the match
  function begin() {
    const game = app.game();
    sim.importSide(game, 1, s.friendFortress); // checked against the normal rules
    sim.startBattle(game);
    s.countdown = 3;
    app.enterBattle();
    sendState([]);
    tellPause();
  }

  function ready() {
    const game = app.game();
    s.iAmReady = true;
    if (role === 'guest') link.send({ type: 'ready', fortress: sim.exportSide(game, 1) });
    else {
      link.send({ type: 'friendReady' });
      if (s.friendFortress) return begin();
    }
    app.overlay('Fortress ready', 'Waiting for your friend to finish building.', [button('Leave match', '', leave)]);
  }

  // host: send the whole battle state. The block grid is large and rarely changes, so it is only
  // included when it differs from what was sent last time.
  function sendState(events) {
    const game = app.game();
    const msg = { type: 'state', ...encodeState(game), countdown: Math.max(0, s.countdown), events: events.slice(-40) };
    const grid = encodeGrid(game);
    const text = JSON.stringify(grid);
    if (text !== s.grid) msg.grid = grid;
    s.grid = text;
    link.send(msg);
  }

  // host: called after each frame of the simulation
  function share(events, dt) {
    if (!link) return;
    s.events.push(...events);
    s.since += dt;
    const over = app.game().phase === 'over';
    if (!over && (s.since < SEND_EVERY || link.backlog > 200000)) return;
    s.since = 0;
    sendState(s.events.splice(0));
  }

  // guest: keep shots flying between updates and hand over what happened
  function guestStep(dt) {
    const game = app.game();
    if (game.phase === 'battle' && !frozen()) {
      for (const p of game.projectiles) {
        if (p.type === 'ball') {
          p.vy -= BALL.gravity * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.z += p.vz * dt;
        } else {
          const length = Math.hypot(p.dir.x, p.dir.y, p.dir.z) || 1;
          p.x += (p.dir.x / length) * ARROW_SPEED * dt;
          p.y += (p.dir.y / length) * ARROW_SPEED * dt;
          p.z += (p.dir.z / length) * ARROW_SPEED * dt;
        }
      }
    }
    return s.events.splice(0);
  }

  // guest: true once, when the host has declared the match over
  function justEnded() {
    if (s.ended || app.game().phase !== 'over') return false;
    return (s.ended = true);
  }

  function command(msg) {
    link?.send(msg);
  }

  // ---------- pausing: either player's menu or hidden tab stops the match ----------

  // True while the simulation must not advance: our own menu or hidden tab, the friend's pause,
  // a silent connection, or the 3-second countdown before the battle.
  function frozen() {
    return s.menu || s.away || s.friendPaused || s.quiet || s.countdown > 0;
  }

  function tellPause() {
    const mine = s.menu || s.away;
    if (!link || mine === s.toldPause) return;
    s.toldPause = mine;
    link.send({ type: 'pause', on: mine });
  }

  function showPause() {
    if (app.game().phase !== 'battle') return;
    const leaveButton = button('Leave match', '', leave);
    if (s.menu) app.overlay('Paused', 'The match is paused for both of you.', [primary('Continue', resume), leaveButton]);
    else if (s.friendPaused) app.overlay('Your friend paused', 'The match continues when they are back.', [leaveButton]);
    else app.closeOverlay();
  }

  function menu() {
    if (app.game().phase === 'build') {
      app.overlay('Menu', 'Your friend can keep building.', [primary('Continue', app.closeOverlay), button('Leave match', '', leave)]);
      return;
    }
    s.menu = true;
    tellPause();
    showPause();
  }

  function resume() {
    s.menu = false;
    tellPause();
    showPause();
  }

  document.addEventListener('visibilitychange', () => {
    s.away = document.hidden;
    if (!document.hidden) link?.resume();
    if (app.game().phase === 'battle') tellPause();
  });

  function tick(dt) {
    if (role === 'host' && app.game().phase === 'battle' && s.countdown > 0 && !(s.menu || s.away || s.friendPaused || s.quiet)) {
      s.countdown = Math.max(0, s.countdown - dt);
    }
  }

  // ---------- after the match ----------

  function restart() {
    const seed = makeSeed(); // every rematch is played on a new field
    link.send({ type: 'rebuild', seed });
    newRound(seed);
  }

  function rematch() {
    if (!link) return;
    s.rematch = true;
    if (role === 'host' && s.friendRematch) return restart();
    link.send({ type: 'rematch' });
    app.overlay('Rematch', 'Waiting for your friend.', [button('Leave match', '', leave)]);
  }

  function leave() {
    link?.close();
    link = role = null;
    app.home();
  }

  return {
    lobby,
    join: askCode,
    leave,
    menu,
    ready,
    rematch,
    command,
    share,
    tick,
    guestStep,
    justEnded,
    get team() { return team(); },
    get isGuest() { return role === 'guest'; },
    get frozen() { return frozen(); },
    get countdown() { return s.countdown; },
    get quiet() { return s.quiet; },
    get friendReady() { return s.friendReady || !!s.friendFortress; },
  };
}
