import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';
import { zoneOf, spatiallyNear, staticObjects, CHAIRS } from './world.js';
import { cloakBoxes } from './avatar.js';
import {
  atRoundTable, wearingCloak, guessGroup, GROUP_SPOTS, HALL_SPOTS, DECOY, PRESENTS, inDungeon,
} from './traitors-map.js';
import { createParty, codeOk, emailIsHost, tallyVotes, buildRoute, DEFAULT_FOREHEADS } from './traitors.js';

const person = (id, name, x, y, key = id) => ({ id, name, key, x, y, host: false });

test('the town hears the same rooms it did before the party', () => {
  assert.equal(zoneOf(42, 4), 'room');
  assert.equal(zoneOf(3, 4), 'desks');
  assert.equal(zoneOf(11, 3), 'social:dev');
  assert.equal(zoneOf(5, 33), 'lounge');
  assert.equal(zoneOf(40, 35), 'bar');
  assert.equal(zoneOf(30, 18), 'floor');
  assert.equal(zoneOf(38, 18), 'lunch');
  assert.equal(spatiallyNear({ x: 42.5, y: 4.5 }, { x: 44.5, y: 6.5 }), true);
  assert.equal(spatiallyNear({ x: 42.5, y: 4.5 }, { x: 20.5, y: 12.5 }), false);
  assert.equal(spatiallyNear({ x: 10.5, y: 12.5 }, { x: 12.5, y: 12.5 }), true);
});

test('Guess Who rooms are isolated from each other and from the hall', () => {
  const [a, b, c] = GROUP_SPOTS.map((s) => ({ x: s.x + 0.5, y: s.y + 0.5 }));
  const hall = { x: HALL_SPOTS[0].x + 0.5, y: HALL_SPOTS[0].y + 0.5 };
  const hall2 = { x: HALL_SPOTS[1].x + 0.5, y: HALL_SPOTS[1].y + 0.5 };
  assert.equal(zoneOf(a.x, a.y), 'traitors-g1');
  assert.equal(zoneOf(b.x, b.y), 'traitors-g2');
  assert.equal(zoneOf(c.x, c.y), 'traitors-g3');
  assert.equal(zoneOf(hall.x, hall.y), 'traitors');
  assert.equal(spatiallyNear(a, b), false);
  assert.equal(spatiallyNear(a, c), false);
  assert.equal(spatiallyNear(b, c), false);
  assert.equal(spatiallyNear(a, hall), false);
  assert.equal(spatiallyNear(hall, hall2), true);
  assert.equal(spatiallyNear(a, { x: 10.5, y: 12.5 }), false);
});

test('cloaks are only worn underground and leave the face clear', () => {
  assert.equal(wearingCloak(10.5, 12.5), false);
  assert.equal(wearingCloak(HALL_SPOTS[0].x + 0.5, HALL_SPOTS[0].y + 0.5), true);
  assert.equal(wearingCloak(DECOY.x + 0.5, DECOY.y + 0.5), false);
  assert.equal(inDungeon(DECOY.x, DECOY.y), false);
  for (const b of cloakBoxes('#ff00aa')) {
    const overFace = b.y + b.d > 0.12 && b.z < 1.25 && b.z + b.h > 0.98 && b.x < 0.12 && b.x + b.w > -0.12;
    assert.equal(overFace, false, `cloak box covers the face ${JSON.stringify(b)}`);
  }
  assert.ok(cloakBoxes('#ff00aa').some((b) => b.color === '#ff00aa'));
});

test('the round table has 20 seats and the maze decoy is not a present', () => {
  const seats = CHAIRS.filter((c) => c.y > 300);
  assert.equal(seats.length, 20);
  const seen = new Set(seats.map((c) => `${c.x},${c.y}`));
  assert.equal(seen.size, 20);
  for (const c of seats) assert.equal(atRoundTable(c.x + 0.5, c.y + 0.5), true);
  assert.equal(PRESENTS.some((p) => p.x === DECOY.x && p.y === DECOY.y), false);
  const solid = new Set();
  for (const o of staticObjects()) for (let i = 0; i < o.w; i++) for (let j = 0; j < o.d; j++) solid.add(`${o.x + i},${o.y + j}`);
  for (const s of [...GROUP_SPOTS, ...HALL_SPOTS]) assert.equal(solid.has(`${s.x},${s.y}`), false, `${s.x},${s.y} is blocked`);
  assert.equal(guessGroup(GROUP_SPOTS[0].x + 0.5, GROUP_SPOTS[0].y + 0.5), 1);
});

test('votes count a double vote as two, and a tie is visible', () => {
  assert.deepEqual(tallyVotes({ a: 'b', c: 'b' }, null), [{ id: 'b', votes: 2 }]);
  assert.deepEqual(tallyVotes({ a: 'b', c: 'd' }, 'a'), [{ id: 'b', votes: 2 }, { id: 'd', votes: 1 }]);
  const route = buildRoute(['a', 'b', 'c'], 'b', () => 0);
  assert.equal(route.at(-1), 'b');
  assert.ok(route.length >= 6);
});

test('roles, foreheads and clues stay private', () => {
  const steps = [];
  const game = createParty({
    schedule: (fn) => { steps.push(fn); return steps.length; },
    clearTimer: () => {},
    random: () => 0,
    now: () => 1_000,
    guessMs: 600_000,
  });
  const seats = CHAIRS.filter((c) => c.y > 300);
  const alex = person('alex', 'Alex', seats[0].x + 0.5, seats[0].y + 0.5, 'ka');
  const blair = person('blair', 'Blair', seats[1].x + 0.5, seats[1].y + 0.5, 'kb');
  const cam = person('cam', 'Cam', GROUP_SPOTS[0].x + 0.5, GROUP_SPOTS[0].y + 0.5, 'kc');
  const dee = person('dee', 'Dee', GROUP_SPOTS[1].x + 0.5, GROUP_SPOTS[1].y + 0.5, 'kd');
  const evie = person('evie', 'Evie', GROUP_SPOTS[2].x + 0.5, GROUP_SPOTS[2].y + 0.5, 'ke');
  const people = [alex, blair, cam, dee, evie];
  assert.equal(game.setRoles(false, { alex: 'traitor' }, people).ok, false);
  game.setRoles(true, { alex: 'traitor', blair: 'traitor', cam: 'faithful' }, people);
  const asAlex = game.view(alex, people);
  assert.equal(asAlex.role, 'traitor');
  assert.deepEqual(asAlex.fellow, [{ id: 'blair', name: 'Blair' }]);
  assert.equal(asAlex.roles, undefined);
  const asCam = game.view(cam, people);
  assert.equal(asCam.role, 'faithful');
  assert.deepEqual(asCam.fellow, []);
  assert.equal(asCam.roles, undefined);
  const asHost = game.view({ ...alex, host: true }, people);
  assert.equal(asHost.roles.blair, 'traitor');
  assert.equal(asHost.roles.cam, 'faithful');

  assert.match(game.startGuess(false, people).error, /host/);
  assert.equal(game.startGuess(true, people).ok, true);
  const wearer = game.view(cam, people);
  assert.equal(wearer.guess.foreheads.some((f) => f.id === 'cam'), false);
  const other = game.view(dee, people);
  const cams = other.guess.foreheads.find((f) => f.id === 'cam');
  assert.equal(cams.name, DEFAULT_FOREHEADS[0]);
  assert.equal(other.guess.foreheads.some((f) => f.id === 'dee'), false);
  const hostWearer = game.view({ ...cam, host: true }, people);
  assert.equal(hostWearer.foreheadNames[0], null);
  assert.equal(hostWearer.foreheadNames[1], DEFAULT_FOREHEADS[1]);

  game.setClues(true, ['one', 'two', 'three']);
  assert.equal(game.markGuess(true, 1, people).ok, true);
  assert.match(game.markGuess(true, 1, people).error, /already/);
  assert.equal(game.markGuess(true, 2, people).ok, true);
  assert.equal(game.markGuess(true, 3, people).ok, true);
  assert.match(game.markGuess(true, 1, people).error, /already|3/);
  assert.equal(game.view(cam, people).yourClues.some((c) => c.text === 'one'), true);
  assert.equal(game.view(dee, people).yourClues.some((c) => c.text === 'one'), false);
  assert.equal(game.view(dee, people).yourClues.some((c) => c.text === 'two'), true);
  assert.equal(game.view({ ...alex, host: true }, people).yourClues.length, 3);

  assert.match(game.castVote(alex, blair.id, people).error, /No vote/);
  game.openVote(true);
  assert.match(game.castVote(cam, alex.id, people).error, /Round Table/);
  assert.equal(game.castVote(alex, blair.id, people).ok, true);
  assert.equal(game.castVote(blair, alex.id, people).ok, true);
  const revealed = game.revealVote(true, null, people);
  assert.equal(revealed.ok, false);
  assert.ok(revealed.tie.includes('alex'));
  assert.equal(game.revealVote(true, 'blair', people).ok, true);
  const shown = game.view(cam, people);
  assert.equal(shown.banished.name, 'Blair');
  assert.equal(shown.banished.shown, false);
  game.revealRole(true);
  assert.equal(game.view(cam, people).banished.role, 'traitor');
  assert.equal(game.view(cam, people).banished.shown, true);
});

test('the parcel grants one double vote and a present can only be found once', () => {
  let queued = null;
  const game = createParty({
    schedule: (fn) => { queued = fn; return 1; },
    clearTimer: () => { queued = null; },
    random: () => 0,
  });
  const seats = CHAIRS.filter((c) => c.y > 300);
  const alex = person('alex', 'Alex', seats[0].x + 0.5, seats[0].y + 0.5, 'ka');
  const blair = person('blair', 'Blair', seats[1].x + 0.5, seats[1].y + 0.5, 'kb');
  const people = [alex, blair];
  assert.equal(game.startParcel(true, people).ok, true);
  assert.equal(game.view(alex, people).doubleId, null);
  let guard = 0;
  while (queued && guard < 30) { const fn = queued; queued = null; fn(); guard++; }
  const done = game.view(alex, people);
  assert.equal(done.parcel.running, false);
  assert.equal(done.doubleId, 'alex');
  game.openVote(true);
  game.castVote(alex, blair.id, people);
  game.castVote(blair, blair.id, people);
  game.revealVote(true, null, people);
  const tally = game.view(blair, people).vote.tally.find((row) => row.id === 'blair');
  assert.equal(tally.votes, 3);

  const spot = PRESENTS[0];
  const near = person('alex', 'Alex', spot.x + 1.5, spot.y + 0.5, 'ka');
  const far = person('blair', 'Blair', spot.x + 3.5, spot.y + 0.5, 'kb');
  assert.match(game.findPresent(far, spot.id).error, /closer/);
  assert.equal(game.findPresent(near, spot.id).ok, true);
  assert.match(game.findPresent(near, spot.id).error, /already/);
  assert.equal(game.view(near, [near]).presents.found.length, 1);
  game.resetPresents(true);
  assert.equal(game.view(near, [near]).presents.found.length, 0);
});

test('host code and email allowlist', () => {
  assert.equal(codeOk('party', 'party'), true);
  assert.equal(codeOk('Party', 'party'), false);
  assert.equal(codeOk('party', ''), false);
  assert.equal(emailIsHost('Ada@SupremeOpti.com', ['ada@supremeopti.com']), true);
  assert.equal(emailIsHost('ada@supremeopti.com', []), false);
});

function start(port) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'town-party-'));
  const child = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(path.dirname(new URL(import.meta.url).pathname), '..'),
    env: {
      PATH: process.env.PATH || '', HOME: process.env.HOME || '',
      PORT: String(port), DATA_DIR: dir, TRAITORS_HOST_CODE: 'party',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`server did not start\n${out}`)), 20000);
    const on = (buf) => {
      out += buf.toString();
      if (out.includes('Supreme Town is open') && out.includes('Traitors host is on')) { clearTimeout(timer); resolve(out); }
    };
    child.stdout.on('data', on);
    child.stderr.on('data', on);
    child.on('exit', (code) => reject(new Error(`server exited ${code}\n${out}`)));
  });
  return { child, ready, output: () => out, stop() { child.kill('SIGTERM'); } };
}
function join(port, name, output) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    const inbox = [];
    let settled = false;
    const fail = (error) => { if (settled) return; settled = true; reject(new Error(`${error}\n${output?.() || ''}`)); };
    const timer = setTimeout(() => fail('join timed out'), 8000);
    ws.on('error', (e) => fail(`websocket ${e.message}`));
    ws.on('open', () => ws.send(JSON.stringify({ t: 'join', name, look: {} })));
    ws.on('close', (code) => { if (!settled) fail(`socket closed ${code}`); });
    ws.on('message', (raw) => {
      const m = JSON.parse(raw.toString());
      if (m.t === 'init') {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({
          ws, id: m.you.id, inbox,
          send: (msg) => ws.send(JSON.stringify(msg)),
        });
      } else inbox.push(m);
    });
  });
}
function waitFor(client, pred) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no matching message: ${client.inbox.map((m) => m.t || m.error).join(', ')}`)), 4000);
    const pull = () => {
      const i = client.inbox.findIndex(pred);
      if (i >= 0) { clearTimeout(timer); resolve(client.inbox.splice(i, 1)[0]); return; }
      setTimeout(pull, 20);
    };
    pull();
  });
}

test('the server keeps roles private and ignores a player who is not the host', async () => {
  const server = start(39221);
  try {
    await server.ready;
    const alex = await join(39221, 'Alex', server.output);
    const blair = await join(39221, 'Blair', server.output);
    alex.send({ t: 'traitors', op: 'host', code: 'nope' });
    const denied = await waitFor(alex, (m) => m.t === 'traitors-error');
    assert.match(denied.error, /host code/);
    alex.send({ t: 'traitors', op: 'host', code: 'party' });
    const hosted = await waitFor(alex, (m) => m.t === 'traitors' && m.view?.host);
    assert.equal(hosted.view.host, true);
    blair.send({ t: 'traitors', op: 'vote-open' });
    const blocked = await waitFor(blair, (m) => m.t === 'traitors-error');
    assert.match(blocked.error, /host/);
    alex.send({ t: 'traitors', op: 'roles', roles: { [alex.id]: 'traitor', [blair.id]: 'faithful' } });
    const mine = await waitFor(alex, (m) => m.t === 'traitors' && m.view?.role === 'traitor');
    assert.equal(mine.view.roles[blair.id], 'faithful');
    const theirs = await waitFor(blair, (m) => m.t === 'traitors' && m.view?.role === 'faithful');
    assert.equal(theirs.view.roles, undefined);
    assert.deepEqual(theirs.view.fellow, []);
    alex.ws.close();
    blair.ws.close();
  } finally {
    server.stop();
  }
});
