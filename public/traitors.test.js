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
  atRoundTable, wearingCloak, guessGroup, GROUP_SPOTS, HALL_SPOTS, HANGOUT_SPOTS, DECOY, PRESENTS, inDungeon, PILLARS, nearPillar, inTableCircle, SPECTATOR_SPOTS, PORTALS, isBesideTile,
} from './traitors-map.js';
import { viewFog } from './view-fog.js';
import { createParty, codeOk, emailIsHost, tallyVotes, buildRoute, parcelDurationMs, parcelHops, PARCEL_HOP_MS, PARCEL_MIN_MS, PARCEL_MAX_MS, DEFAULT_FOREHEADS } from './traitors.js';
import { lockedVoteNotice } from './traitors-ui.js';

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
  assert.equal(GROUP_SPOTS.length, 7);
  const spots = GROUP_SPOTS.map((s) => ({ x: s.x + 0.5, y: s.y + 0.5 }));
  const [a] = spots;
  const hall = { x: HALL_SPOTS[0].x + 0.5, y: HALL_SPOTS[0].y + 0.5 };
  const hall2 = { x: HALL_SPOTS[1].x + 0.5, y: HALL_SPOTS[1].y + 0.5 };
  spots.forEach((s, i) => assert.equal(zoneOf(s.x, s.y), `traitors-g${i + 1}`));
  for (let i = 0; i < spots.length; i++) {
    for (let j = i + 1; j < spots.length; j++) assert.equal(spatiallyNear(spots[i], spots[j]), false);
  }
  assert.equal(zoneOf(hall.x, hall.y), 'traitors');
  assert.equal(zoneOf(tableCenterish().x, tableCenterish().y), 'traitors-table');
  assert.equal(spatiallyNear(a, hall), false);
  assert.equal(spatiallyNear(hall, hall2), true);
  assert.equal(spatiallyNear(a, { x: 10.5, y: 12.5 }), false);
  const inside = { x: HALL_SPOTS[0].x + 0.5, y: HALL_SPOTS[0].y + 0.5 };
  const table = tableCenterish();
  assert.equal(spatiallyNear(table, { x: table.x + 2, y: table.y }), true);
  assert.equal(spatiallyNear(table, inside), false);
  assert.equal(spatiallyNear(inside, table), false);
  for (const h of HANGOUT_SPOTS) {
    const p = { x: h.x + 0.5, y: h.y + 0.5 };
    assert.equal(zoneOf(p.x, p.y), h.zone, h.zone);
    assert.equal(spatiallyNear(p, table), false);
    assert.equal(spatiallyNear(p, inside), false);
  }
  assert.equal(spatiallyNear(
    { x: HANGOUT_SPOTS[0].x + 0.5, y: HANGOUT_SPOTS[0].y + 0.5 },
    { x: HANGOUT_SPOTS[1].x + 0.5, y: HANGOUT_SPOTS[1].y + 0.5 },
  ), false);
  assert.equal(zoneOf(HANGOUT_SPOTS[0].x + 4.5, HANGOUT_SPOTS[0].y + 0.5), 'traitors-sofas');
  assert.equal(zoneOf(HANGOUT_SPOTS[0].x + 5.5, HANGOUT_SPOTS[0].y + 0.5), 'traitors');
  assert.equal(spatiallyNear({ x: HANGOUT_SPOTS[0].x + 0.5, y: HANGOUT_SPOTS[0].y + 0.5 }, { x: HANGOUT_SPOTS[0].x + 5.5, y: HANGOUT_SPOTS[0].y + 0.5 }), false);
});

function tableCenterish() {
  const spot = CHAIRS.find((c) => c.y > 300 && inTableCircle(c.x + 0.5, c.y + 0.5));
  return { x: spot.x + 0.5, y: spot.y + 0.5 };
}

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

test('zooming out cannot hide the world behind the fog', () => {
  for (const distance of [12, 31, 103]) {
    for (const underground of [false, true]) {
      const fog = viewFog({ distance, underground });
      assert.ok(fog.far > distance + 24, `far ${fog.far} distance ${distance}`);
      assert.ok(fog.near < fog.far);
    }
  }
});

test('the round table has 20 seats and the maze decoy is not a present', () => {
  const seats = CHAIRS.filter((c) => c.y > 300 && inTableCircle(c.x + 0.5, c.y + 0.5));
  assert.equal(seats.length, 20);
  const seen = new Set(seats.map((c) => `${c.x},${c.y}`));
  assert.equal(seen.size, 20);
  for (const c of seats) assert.equal(atRoundTable(c.x + 0.5, c.y + 0.5), true);
  assert.equal(PRESENTS.some((p) => p.x === DECOY.x && p.y === DECOY.y), false);
  const solid = new Set();
  for (const o of staticObjects()) for (let i = 0; i < o.w; i++) for (let j = 0; j < o.d; j++) solid.add(`${o.x + i},${o.y + j}`);
  for (const s of [...GROUP_SPOTS, ...HALL_SPOTS, ...SPECTATOR_SPOTS]) assert.equal(solid.has(`${s.x},${s.y}`), false, `${s.x},${s.y} is blocked`);
  for (const s of SPECTATOR_SPOTS) {
    assert.equal(inTableCircle(s.x + 0.5, s.y + 0.5), false);
    assert.equal(inDungeon(s.x + 0.5, s.y + 0.5), true);
    assert.equal(seats.some((c) => c.x === s.x && c.y === s.y), false);
  }
  assert.equal(guessGroup(GROUP_SPOTS[0].x + 0.5, GROUP_SPOTS[0].y + 0.5), 1);
  const up = PORTALS.find((p) => p.id === 'up');
  const down = PORTALS.find((p) => p.id === 'down');
  assert.ok(up.w >= 5 && up.d >= 2);
  assert.equal(isBesideTile(up, down.to[0], down.to[1]), true);
  assert.equal(solid.has(`${down.to[0]},${down.to[1]}`), false);
  assert.equal(down.to[0] >= up.x && down.to[0] < up.x + up.w && down.to[1] >= up.y && down.to[1] < up.y + up.d, false);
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

  assert.match(game.startGuess(false).error, /host/);
  assert.equal(game.startGuess(true).ok, true);
  const pillar = PILLARS[0];
  const guesser = { ...cam, x: pillar.x + 1.5, y: pillar.y + 0.5 };
  assert.equal(nearPillar(guesser.x, guesser.y), 1);
  assert.equal(guessGroup(guesser.x, guesser.y), 1);
  const atPillar = game.view(guesser, people.map((p) => (p.id === 'cam' ? guesser : p)));
  assert.equal(atPillar.atPillar, 1);
  assert.equal(JSON.stringify(atPillar).includes(DEFAULT_FOREHEADS[0]), false);
  const peeked = game.peek(guesser);
  assert.equal(peeked.peek.name, DEFAULT_FOREHEADS[0]);
  assert.equal(game.view(guesser, people).peek, undefined);
  const bystander = { ...dee, x: PILLARS[0].x + 1.5, y: PILLARS[0].y + 0.5 };
  assert.equal(JSON.stringify(game.view(bystander, people)).includes(DEFAULT_FOREHEADS[0]), false);
  assert.equal(game.peek(bystander).peek.name, DEFAULT_FOREHEADS[0]);
  assert.equal(game.peek({ ...dee, x: PILLARS[1].x + 1.5, y: PILLARS[1].y + 0.5 }).peek.name, DEFAULT_FOREHEADS[1]);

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
  assert.equal(game.markGuess(true, 7, people).ok, true);
  assert.equal(game.view({ ...alex, host: true }, people).clueLimit, 7);

  assert.match(game.castVote(alex, blair.id, people).error, /No vote/);
  game.openVote(true);
  const ballot = game.view(cam, people).vote;
  assert.equal(ballot.open, true);
  assert.deepEqual(ballot.choices.map((c) => c.name).sort(), ['Alex', 'Blair', 'Cam']);
  assert.equal(ballot.tally, undefined);
  assert.equal(JSON.stringify(ballot).includes('ballots'), false);
  assert.equal(game.castVote(evie, alex.id, people).ok, false);
  assert.equal(game.castVote(alex, blair.id, people).ok, true);
  const locked = game.view(alex, people).vote;
  assert.equal(locked.locked, true);
  assert.deepEqual(locked.choices, []);
  assert.equal(locked.tally, undefined);
  const progress = game.view({ ...alex, host: true }, people);
  assert.equal(progress.vote.ballots.find((b) => b.voterId === 'alex').targetName, 'Blair');
  assert.equal(progress.vote.waiting.some((p) => p.id === 'blair'), true);
  assert.equal(game.castVote(blair, alex.id, people).ok, true);
  assert.equal(game.revealVote(true, people).ok, true);
  const playerAfter = game.view(cam, people);
  assert.equal(playerAfter.vote.tally, undefined);
  assert.equal(JSON.stringify(playerAfter.vote).includes('ballots'), false);
  assert.equal(playerAfter.vote.choices.length, 0);
  const hostAfter = game.view({ ...alex, host: true }, people);
  assert.equal(hostAfter.vote.tally.find((row) => row.id === 'blair').votes, 1);
  assert.equal(hostAfter.vote.ballots.length, 2);
  assert.equal(game.setOut(false, 'blair', 'banished', people).ok, false);
  assert.equal(game.setOut(true, 'blair', 'banished', people).ok, true);
  assert.equal(game.setOut(true, 'cam', 'murdered', people).ok, true);
  game.openVote(true);
  const next = game.view(alex, people).vote;
  assert.deepEqual(next.choices.map((c) => c.id), ['alex']);
  assert.match(game.castVote(blair, alex.id, people).error, /out/);
  assert.match(game.castVote(cam, alex.id, people).error, /out/);
  assert.equal(game.restore(true, 'blair', people).ok, true);
  const restored = game.view(alex, people).vote.choices.map((c) => c.id).sort();
  assert.deepEqual(restored, ['alex', 'blair']);
  assert.equal(game.revealRole(true, 'cam', people).ok, true);
  assert.equal(game.view(dee, people).out.find((p) => p.id === 'cam').role, 'faithful');
  assert.equal(game.view(dee, people).out.find((p) => p.id === 'cam').reason, undefined);
});

test('anyone at a pillar can peek, and the name stays off everyone else\'s view', () => {
  const game = createParty();
  const pillar = PILLARS[0];
  const ada = person('ada', 'Ada', pillar.x + 1.5, pillar.y + 0.5, 'ka');
  const bo = person('bo', 'Bo', pillar.x + 0.5, pillar.y + 1.5, 'kb');
  const cy = person('cy', 'Cy', 2.5, 12.5, 'kc');
  const people = [ada, bo, cy];
  assert.equal(game.peek(ada).peek.name, DEFAULT_FOREHEADS[0]);
  assert.equal(game.peek(bo).peek.name, DEFAULT_FOREHEADS[0]);
  assert.equal(JSON.stringify(game.view(ada, people)).includes(DEFAULT_FOREHEADS[0]), false);
  assert.equal(JSON.stringify(game.view(bo, people)).includes(DEFAULT_FOREHEADS[0]), false);
  assert.equal(JSON.stringify(game.view(cy, people)).includes(DEFAULT_FOREHEADS[0]), false);
  assert.match(game.peek(cy).error, /pillar/);
  assert.equal(game.peek(ada).peek.blocked, undefined);
});

test('Who Am I defaults to the seven names, and the host can edit or reshuffle them', () => {
  assert.deepEqual(DEFAULT_FOREHEADS, [
    'Britney Spears', 'Johnny Depp', 'Santa Claus', 'Taylor Swift',
    'Kim Kardashian', 'Beyoncé', 'Dwayne "The Rock" Johnson',
  ]);
  const host = person('h', 'Host', 0, 0);
  const game = createParty({ random: () => 0 });
  assert.deepEqual(game.view({ ...host, host: true }, [host]).foreheadNames, DEFAULT_FOREHEADS);
  assert.equal(game.setNames(false, ['Ada']).ok, false);
  assert.equal(game.setNames(true, ['Ada', '', 'Santa Claus', 'Taylor Swift', 'Kim Kardashian', 'Beyoncé', 'Dwayne "The Rock" Johnson']).ok, true);
  const edited = game.view({ ...host, host: true }, [host]).foreheadNames;
  assert.equal(edited[0], 'Ada');
  assert.equal(edited[1], 'Johnny Depp');
  assert.equal(game.reshuffleNames(false).ok, false);
  assert.equal(game.reshuffleNames(true).ok, true);
  const shuffled = game.view({ ...host, host: true }, [host]).foreheadNames;
  assert.deepEqual([...shuffled].sort(), [...edited].sort());
  assert.notDeepEqual(shuffled, edited);

  const quiet = createParty();
  const pillar = PILLARS[0];
  const editor = { id: 'h', name: 'Host', key: 'h', host: true, x: pillar.x + 1.5, y: pillar.y + 0.5 };
  assert.equal(quiet.setNames(true, ['Nope', 'Johnny Depp', 'Santa Claus', 'Taylor Swift', 'Kim Kardashian', 'Beyoncé', 'Dwayne "The Rock" Johnson']).ok, true);
  const looking = quiet.view(editor, [editor]);
  assert.equal(looking.foreheadNames[0], 'Nope');
  assert.equal(JSON.stringify({ ...looking, foreheadNames: undefined }).includes('Nope'), false);
  assert.equal(quiet.peek(editor).peek.name, 'Nope');
  assert.equal(JSON.stringify(quiet.view({ id: 'o', name: 'Other', key: 'o', x: pillar.x + 0.5, y: pillar.y + 1.5 }, [host])).includes('Nope'), false);
});

test('summon seats everyone at the round table and leaves the game as it is', () => {
  const game = createParty({ now: () => 10_000 });
  const seats = CHAIRS.filter((c) => c.y > 300 && inTableCircle(c.x + 0.5, c.y + 0.5));
  const host = person('host', 'Host', 20.5, 10.5, 'kh');
  const fay = person('fay', 'Fay', 0.5, 32.5, 'kf');
  const tia = person('tia', 'Tia', GROUP_SPOTS[3].x + 0.5, GROUP_SPOTS[3].y + 0.5, 'kt');
  const bea = person('bea', 'Bea', 58.5, 42.5, 'kb');
  const una = person('una', 'Una', seats[0].x + 0.5, seats[0].y + 0.5, 'ku');
  const people = [host, fay, tia, bea, una];
  assert.match(game.summon(false, people, seats).error, /host/);
  bea.x = seats[1].x + 0.5; bea.y = seats[1].y + 0.5;
  assert.equal(game.startGame(true, [una, bea]).ok, true);
  assert.equal(game.toggleTraitor(true, 'kb').ok, true);
  assert.equal(game.markBanished(true, 'kb').ok, true);
  bea.x = 58.5; bea.y = 42.5;
  const before = game.view({ ...host, host: true }, people).game;
  assert.equal(before.players.find((p) => p.key === 'kb').status, 'Traitor');
  assert.equal(before.players.find((p) => p.key === 'kb').traitor, true);
  assert.equal(before.players.some((p) => p.key === 'kf'), false);

  const result = game.summon(true, people, seats);
  assert.equal(result.ok, true, result.error);
  const byId = new Map(result.moves.map((m) => [m.id, m]));
  assert.equal(byId.has('una'), false);
  const used = new Set([`${seats[0].x},${seats[0].y}`]);
  for (const id of ['host', 'fay', 'tia', 'bea']) {
    const m = byId.get(id);
    assert.equal(m.kind, 'seat');
    assert.equal(inTableCircle(m.x, m.y), true);
    assert.equal(wearingCloak(m.x, m.y), true);
    const tile = `${Math.floor(m.x)},${Math.floor(m.y)}`;
    assert.equal(used.has(tile), false);
    used.add(tile);
    const who = people.find((p) => p.id === id);
    who.x = m.x; who.y = m.y;
    game.notePlace(who);
  }
  const after = game.view({ ...una, host: true }, people).game;
  assert.equal(after.players.find((p) => p.key === 'kb').status, 'Traitor');
  assert.equal(after.players.find((p) => p.key === 'kb').traitor, true);
  assert.equal(after.players.find((p) => p.key === 'kf').status, 'Unknown');
  assert.equal(after.players.find((p) => p.key === 'kf').traitor, false);
  assert.equal(after.vote, null);
  const hidden = game.view(fay, people).game;
  assert.equal(hidden.players.every((p) => !Object.hasOwn(p, 'traitor')), true);
  assert.equal(game.view(una, people).notice.text, 'The Round Table is called');
  assert.match(game.summon(true, people, seats.slice(0, 2)).error, /chair/);
});

test('Who Am I starts at 5 minutes and the host can change it', () => {
  const game = createParty({ now: () => 5000 });
  const host = person('h', 'Host', 0, 0);
  assert.equal(game.view({ ...host, host: true }, [host]).guessMinutes, 5);
  assert.equal(game.setRoundMinutes(false, 8).ok, false);
  assert.match(game.setRoundMinutes(true, 0).error, /1 and 30/);
  assert.equal(game.startGuess(true, 8).ok, true);
  let view = game.view({ ...host, host: true }, [host]);
  assert.equal(view.guess.minutes, 8);
  assert.equal(view.guess.endsAt, 5000 + 8 * 60 * 1000);
  assert.equal(game.setRoundMinutes(true, 3).ok, true);
  view = game.view({ ...host, host: true }, [host]);
  assert.equal(view.guess.endsAt, 5000 + 3 * 60 * 1000);
  assert.equal(view.guessMinutes, 3);
});

test('pass the parcel is scheduled for 20 to 35 seconds', () => {
  const seen = new Set();
  for (let i = 0; i <= 15; i++) {
    const ms = parcelDurationMs(() => i / 15);
    assert.ok(ms >= PARCEL_MIN_MS && ms <= PARCEL_MAX_MS, String(ms));
    assert.equal(ms % 1000, 0);
    seen.add(ms);
    const hops = parcelHops(ms);
    const stop = hops * PARCEL_HOP_MS;
    assert.ok(stop >= PARCEL_MIN_MS && stop <= PARCEL_MAX_MS, `stop ${stop} from ${ms}`);
  }
  assert.equal(seen.has(PARCEL_MIN_MS), true);
  assert.equal(seen.has(PARCEL_MAX_MS), true);
  assert.ok(seen.size > 2);
  const route = buildRoute(['a', 'b', 'c'], 'b', () => 0, parcelHops(20_000));
  assert.equal(route.at(-1), 'b');
  assert.equal(route.length * PARCEL_HOP_MS >= PARCEL_MIN_MS, true);
  assert.equal(route.length * PARCEL_HOP_MS <= PARCEL_MAX_MS, true);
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
  while (queued && guard < 120) { const fn = queued; queued = null; fn(); guard++; }
  const done = game.view(alex, people);
  assert.equal(done.parcel.running, false);
  assert.equal(done.doubleId, 'alex');
  const elapsed = guard * PARCEL_HOP_MS;
  assert.ok(elapsed >= PARCEL_MIN_MS && elapsed <= PARCEL_MAX_MS, `parcel ran ${elapsed}ms`);
  game.setRoles(true, { alex: 'faithful', blair: 'faithful' }, people);
  game.openVote(true);
  game.castVote(alex, blair.id, people);
  game.castVote(blair, blair.id, people);
  game.revealVote(true, people);
  const tally = game.view({ ...alex, host: true }, people).vote.tally.find((row) => row.id === 'blair');
  assert.equal(tally.votes, 3);
  assert.equal(game.view(blair, people).vote.tally, undefined);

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

test('the parcel double vote counts on the round-table ballot and is used once', () => {
  let queued = null;
  const game = createParty({
    schedule: (fn) => { queued = fn; return 1; },
    clearTimer: () => { queued = null; },
    random: () => 0,
  });
  const seats = CHAIRS.filter((c) => c.y > 300 && inTableCircle(c.x + 0.5, c.y + 0.5));
  const alex = person('alex', 'Alex', seats[0].x + 0.5, seats[0].y + 0.5, 'ka');
  const blair = person('blair', 'Blair', seats[1].x + 0.5, seats[1].y + 0.5, 'kb');
  const people = [alex, blair];
  assert.match(game.startParcel(false, people).error, /host/);
  assert.equal(game.startGame(true, people).ok, true);
  assert.equal(game.startParcel(true, people).ok, true);
  assert.match(game.openRoundVote(true, people).error, /parcel/);
  let guard = 0;
  while (queued && guard < 120) { const fn = queued; queued = null; fn(); guard++; }
  assert.equal(game.view(alex, people).doubleId, 'alex');
  assert.equal(game.view(blair, people).game.players.every((p) => !Object.hasOwn(p, 'traitor')), true);
  assert.equal(game.openRoundVote(true, people).ok, true);
  assert.match(game.startParcel(true, people).error, /vote/);
  assert.equal(game.castRoundVote(alex, blair.id, people).ok, true);
  assert.equal(game.castRoundVote(blair, alex.id, people).ok, true);
  assert.equal(game.revealRoundVote(true, null, people).ok, true);
  const shown = game.view(blair, people);
  assert.equal(shown.doubleId, null);
  assert.equal(shown.game.vote.tally.find((row) => row.name === 'Blair').votes, 2);
  assert.equal(shown.game.vote.tally.find((row) => row.name === 'Alex').votes, 1);
  assert.equal(shown.game.players.find((p) => p.key === 'kb').status, 'Faithful');
  assert.equal(game.undoStatus(true, 'kb').ok, true);
  assert.equal(game.openRoundVote(true, people).ok, true);
  assert.equal(game.castRoundVote(alex, blair.id, people).ok, true);
  assert.equal(game.castRoundVote(blair, alex.id, people).ok, true);
  assert.equal(game.revealRoundVote(true, null, people).ok, true);
  const again = game.view(blair, people).game.vote.tally;
  assert.equal(again.find((row) => row.name === 'Blair').votes, 1);
  assert.equal(again.find((row) => row.name === 'Alex').votes, 1);
});

test('a closed locked-vote box stays shut until the next round', () => {
  let note = { roundOpen: false, dismissed: false };
  note = lockedVoteNotice(note, { open: true, locked: false, host: false });
  assert.equal(note.showLocked, false);
  note = lockedVoteNotice(note, { open: true, locked: true, host: false });
  assert.equal(note.showLocked, true);
  note = { ...note, dismissed: true };
  note = lockedVoteNotice(note, { open: true, locked: true, host: false });
  assert.equal(note.showLocked, false);
  note = lockedVoteNotice(note, { open: true, locked: true, host: false });
  assert.equal(note.showLocked, false);
  note = lockedVoteNotice(note, { open: false, locked: true, host: false });
  assert.equal(note.showLocked, false);
  assert.equal(note.roundOpen, false);
  note = lockedVoteNotice(note, { open: true, locked: true, host: false });
  assert.equal(note.showLocked, true);
  assert.equal(note.dismissed, false);
  const host = lockedVoteNotice({ roundOpen: false, dismissed: false }, { open: true, locked: true, host: true });
  assert.equal(host.showLocked, false);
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

test('a new game joins the circle, keeps traitors private, and banishes on the reveal', () => {
  const game = createParty({ random: () => 0, now: () => 1_000 });
  const seats = CHAIRS.filter((c) => c.y > 300 && inTableCircle(c.x + 0.5, c.y + 0.5));
  const far = { x: HALL_SPOTS[0].x + 0.5, y: HALL_SPOTS[0].y + 0.5 };
  assert.equal(atRoundTable(far.x, far.y), false);
  const alex = person('alex', 'Alex', seats[0].x + 0.5, seats[0].y + 0.5, 'ka');
  const blair = person('blair', 'Blair', seats[1].x + 0.5, seats[1].y + 0.5, 'kb');
  const dee = person('dee', 'Dee', seats[2].x + 0.5, seats[2].y + 0.5, 'kd');
  const cam = person('cam', 'Cam', far.x, far.y, 'kc');
  const people = () => [alex, blair, dee, cam];
  assert.match(game.startGame(false, people()).error, /host/);
  assert.equal(game.startGame(true, people()).ok, true);
  const started = game.view(alex, people()).game;
  assert.deepEqual(started.players.map((p) => p.name), ['Alex', 'Blair', 'Dee']);
  assert.equal(game.notePlace(cam), false);
  cam.x = seats[3].x + 0.5;
  cam.y = seats[3].y + 0.5;
  assert.equal(game.notePlace(cam), true);
  cam.x = far.x;
  cam.y = far.y;
  assert.equal(game.notePlace(cam), false);
  assert.deepEqual(game.view(alex, people()).game.players.map((p) => p.name), ['Alex', 'Blair', 'Dee', 'Cam']);

  assert.equal(game.toggleTraitor(false, 'ka').ok, false);
  assert.equal(game.toggleTraitor(true, 'ka').ok, true);
  assert.equal(game.toggleTraitor(true, 'kb').ok, true);
  assert.equal(game.toggleTraitor(true, 'kc').ok, true);
  const host = game.view({ ...alex, host: true }, people());
  assert.equal(host.game.traitorCount, 3);
  assert.equal(host.game.players.find((p) => p.key === 'ka').traitor, true);
  assert.equal(host.game.players.find((p) => p.key === 'kd').traitor, false);
  const hidden = game.view(blair, people());
  assert.equal(hidden.game.traitorCount, undefined);
  assert.equal(hidden.game.players.every((p) => !Object.hasOwn(p, 'traitor')), true);
  assert.equal(JSON.stringify(hidden.game).toLowerCase().includes('traitor'), false);

  assert.equal(game.markMurdered(true, 'kc').ok, true);
  assert.equal(game.view(blair, people()).game.players.find((p) => p.key === 'kc').status, 'Faithful (murdered)');
  assert.equal(game.view({ ...alex, host: true }, people()).game.players.find((p) => p.key === 'kc').traitor, true);
  assert.equal(JSON.stringify(game.view(dee, people()).game).toLowerCase().includes('traitor'), false);
  assert.equal(game.markBanished(true, 'kb').ok, true);
  assert.equal(game.view(dee, people()).game.players.find((p) => p.key === 'kb').status, 'Traitor');
  assert.equal(game.undoStatus(true, 'kb').ok, true);
  assert.equal(game.view(dee, people()).game.players.find((p) => p.key === 'kb').status, 'Unknown');
  assert.equal(game.view({ ...alex, host: true }, people()).game.players.find((p) => p.key === 'kb').traitor, true);
  assert.equal(JSON.stringify(game.view(dee, people()).game).toLowerCase().includes('traitor'), false);
  assert.equal(game.markBanished(true, 'kd').ok, true);
  assert.equal(game.view(alex, people()).game.players.find((p) => p.key === 'kd').status, 'Faithful');
  assert.equal(game.undoStatus(false, 'kd').ok, false);
  assert.equal(game.undoStatus(true, 'kd').ok, true);

  assert.match(game.setClueNote(false, 'nope').error, /host/);
  assert.equal(game.setClueNote(true, 'the wine\nsecond line').ok, true);
  assert.equal(game.view(cam, people()).game.clues, 'the wine\nsecond line');
  assert.equal(game.setClueNote(false, 'changed').ok, false);
  assert.equal(game.view(cam, people()).game.clues, 'the wine\nsecond line');

  assert.equal(game.openRoundVote(false, people()).ok, false);
  assert.equal(game.openRoundVote(true, people()).ok, true);
  assert.equal(game.castRoundVote(alex, dee.id, people()).ok, true);
  assert.equal(game.castRoundVote(blair, dee.id, people()).ok, true);
  assert.equal(game.revealRoundVote(true, null, people()).ok, true);
  const revealed = game.view(blair, people()).game;
  assert.equal(revealed.players.find((p) => p.key === 'kd').status, 'Faithful');
  assert.equal(revealed.vote.tally.find((row) => row.name === 'Dee').votes, 2);
  assert.equal(revealed.vote.tie, undefined);
  assert.equal(revealed.vote.ballots, undefined);
  assert.equal(game.view({ ...alex, host: true }, people()).game.vote.ballots.length, 2);
  assert.equal(game.undoStatus(true, 'kd').ok, true);

  assert.equal(game.openRoundVote(true, people()).ok, true);
  const ballot = game.view(alex, people()).game.vote;
  assert.deepEqual(ballot.choices.map((c) => c.name).sort(), ['Blair', 'Dee']);
  assert.equal(ballot.ballots, undefined);
  assert.equal(game.castRoundVote(alex, alex.id, people()).ok, false);
  assert.equal(game.castRoundVote(cam, blair.id, people()).ok, false);
  assert.equal(game.castRoundVote(alex, blair.id, people()).ok, true);
  assert.equal(game.castRoundVote(blair, alex.id, people()).ok, true);
  const locked = game.view(alex, people()).game.vote;
  assert.equal(locked.locked, true);
  assert.deepEqual(locked.choices, []);
  assert.equal(locked.tally, undefined);
  assert.equal(locked.ballots, undefined);
  const progress = game.view({ ...alex, host: true }, people()).game.vote;
  assert.equal(progress.ballots.length, 2);
  assert.equal(progress.waiting.some((p) => p.id === 'dee'), true);
  assert.equal(game.revealRoundVote(false, null, people()).ok, false);
  assert.equal(game.revealRoundVote(true, null, people()).ok, true);
  const tied = game.view(dee, people()).game;
  assert.equal(tied.players.find((p) => p.key === 'ka').status, 'Unknown');
  assert.equal(tied.players.find((p) => p.key === 'kb').status, 'Unknown');
  assert.deepEqual(tied.vote.tie.map((p) => p.name).sort(), ['Alex', 'Blair']);
  assert.equal(tied.vote.tally.find((row) => row.name === 'Alex').votes, 1);
  assert.equal(tied.vote.ballots, undefined);
  assert.match(game.revealRoundVote(true, 'kd', people()).error, /tie/);
  assert.equal(game.revealRoundVote(true, 'kb', people()).ok, true);
  assert.equal(game.view(dee, people()).game.players.find((p) => p.key === 'kb').status, 'Traitor');
  assert.equal(game.view(dee, people()).game.players.find((p) => p.key === 'ka').status, 'Unknown');
  assert.equal(game.view(dee, people()).game.vote.tally.length, 2);

  blair.x = far.x; blair.y = far.y;
  dee.x = far.x; dee.y = far.y;
  assert.equal(game.startGame(true, people()).ok, true);
  const fresh = game.view({ ...alex, host: true }, people()).game;
  assert.deepEqual(fresh.players.map((p) => p.name), ['Alex']);
  assert.equal(fresh.players[0].traitor, false);
  assert.equal(fresh.players[0].status, 'Unknown');
  assert.equal(fresh.clues, '');
  assert.equal(fresh.vote, null);
  assert.match(game.openRoundVote(true, people()).error, /two/);
});

test('the server shares a new game with everyone and keeps the host tools private', async () => {
  const server = start(39223);
  try {
    await server.ready;
    const alex = await join(39223, 'Alex', server.output);
    const blair = await join(39223, 'Blair', server.output);
    alex.send({ t: 'traitors', op: 'host', code: 'party' });
    await waitFor(alex, (m) => m.t === 'traitors' && m.view?.host);
    blair.send({ t: 'traitors', op: 'new-game' });
    const blocked = await waitFor(blair, (m) => m.t === 'traitors-error');
    assert.match(blocked.error, /host/);
    alex.send({ t: 'traitors', op: 'new-game' });
    const mine = await waitFor(alex, (m) => m.t === 'traitors' && m.view?.game?.on);
    assert.equal(mine.view.game.traitorCount, 0);
    const theirs = await waitFor(blair, (m) => m.t === 'traitors' && m.view?.game?.on);
    assert.equal(theirs.view.game.traitorCount, undefined);
    assert.equal(theirs.view.host, false);
    alex.send({ t: 'traitors', op: 'clue-note', text: 'look under the tree\nthen the bar' });
    const shared = await waitFor(blair, (m) => m.t === 'traitors' && m.view?.game?.clues);
    assert.equal(shared.view.game.clues, 'look under the tree\nthen the bar');
    blair.send({ t: 'traitors', op: 'clue-note', text: 'nope' });
    const denied = await waitFor(blair, (m) => m.t === 'traitors-error');
    assert.match(denied.error, /host/);
    blair.send({ t: 'traitors', op: 'round-open' });
    const noVote = await waitFor(blair, (m) => m.t === 'traitors-error' && /host/.test(m.error));
    assert.match(noVote.error, /host/);
    alex.ws.close();
    blair.ws.close();
  } finally {
    server.stop();
  }
});
