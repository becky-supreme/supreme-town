// Rules for the Traitors Christmas party. No sockets and no drawing in here,
// so the server and the tests share one copy of the game.
import { PRESENTS, atRoundTable, guessGroup, isBesideTile, nearPillar, ROOM_COUNT } from './traitors-map.js';

export const DEFAULT_FOREHEADS = [
  'Britney Spears',
  'Johnny Depp',
  'Santa Claus',
  'Taylor Swift',
  'Kim Kardashian',
  'Beyoncé',
  'Dwayne "The Rock" Johnson',
];
export const GUESS_MS = 5 * 60 * 1000;
export const GUESS_MIN_MINUTES = 1;
export const GUESS_MAX_MINUTES = 30;
export const CLUE_LIMIT = ROOM_COUNT;
export const PARCEL_HOP_MS = 420;
export const PARCEL_MIN_MS = 20_000;
export const PARCEL_MAX_MS = 35_000;

// A whole number of seconds from 20 to 35, chosen once on the server.
export function parcelDurationMs(random = Math.random) {
  const steps = (PARCEL_MAX_MS - PARCEL_MIN_MS) / 1000;
  const pick = Math.min(steps, Math.floor(Number(random()) * (steps + 1)));
  return (PARCEL_MIN_MS / 1000 + pick) * 1000;
}

// How many hops fit that duration. The parcel moves on every hop, and the last
// hop is the one that stops it, so every client sees the same length.
export function parcelHops(durationMs, hopMs = PARCEL_HOP_MS) {
  const minHops = Math.ceil(PARCEL_MIN_MS / hopMs);
  const maxHops = Math.floor(PARCEL_MAX_MS / hopMs);
  const hops = Math.round(Number(durationMs) / hopMs);
  return Math.min(maxHops, Math.max(minHops, hops));
}

export function codeOk(code, expected) {
  if (!expected || typeof code !== 'string') return false;
  const got = String(code).slice(0, 80);
  if (got.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < got.length; i++) diff |= got.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}
export function emailIsHost(email, list) {
  if (!email || !list?.length) return false;
  return list.includes(String(email).trim().toLowerCase());
}

const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);

function seated(people) {
  return people.filter((p) => atRoundTable(p.x, p.y));
}
function hasRole(state, p) {
  return state.roles[p.key] === 'traitor' || state.roles[p.key] === 'faithful';
}
function clampRoundMs(ms) {
  const minutes = Math.round(Number(ms) / 60000);
  if (!Number.isFinite(minutes) || minutes < GUESS_MIN_MINUTES || minutes > GUESS_MAX_MINUTES) return 0;
  return minutes * 60000;
}
function nameOf(people, id) {
  return people.find((p) => p.id === id)?.name || 'Someone who left';
}

// ballots: voter id -> target id. The holder of the parcel counts as two.
export function tallyVotes(ballots, doubleId) {
  const scores = new Map();
  for (const [voter, target] of Object.entries(ballots || {})) {
    if (!target) continue;
    const w = voter === doubleId ? 2 : 1;
    scores.set(target, (scores.get(target) || 0) + w);
  }
  return [...scores.entries()]
    .map(([id, votes]) => ({ id, votes }))
    .sort((a, b) => b.votes - a.votes || (a.id < b.id ? -1 : 1));
}

export function buildRoute(ids, winnerId, random, hops = ids.length * 2) {
  if (!ids.length) return [];
  const count = Math.max(1, hops);
  const start = Math.floor(random() * ids.length);
  const route = [];
  for (let n = 0; n < count; n++) route.push(ids[(start + n) % ids.length]);
  route[route.length - 1] = winnerId;
  return route;
}

export function createParty({
  foreheads = DEFAULT_FOREHEADS,
  guessMs = GUESS_MS,
  hopMs = PARCEL_HOP_MS,
  schedule = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id),
  onChange = () => {},
  now = () => Date.now(),
  random = Math.random,
} = {}) {
  let names = DEFAULT_FOREHEADS.map((d, i) => clean(foreheads[i] || d, 48) || d);
  let roundMs = clampRoundMs(guessMs);
  let noticeSeq = 0;
  const state = {
    roles: {}, // stable key -> 'traitor' | 'faithful'
    vote: null,
    doubleKey: null,
    parcel: null,
    guess: null,
    clues: Array.from({ length: CLUE_LIMIT }, () => ''),
    awarded: [],
    found: {},
    guessers: {}, // group -> { id, key, name }
    notice: null, // { text, at } shown once to everyone
    out: {}, // stable key -> { name, reason: 'banished' | 'murdered', shown, role }
  };
  let timer = null;
  const stopTimer = () => { if (timer) { clearTimer(timer); timer = null; } };
  const fail = (error) => ({ ok: false, error, changed: false });
  const ok = (extra = {}) => ({ ok: true, changed: true, ...extra });

  function doubleId(people) {
    if (!state.doubleKey) return null;
    return people.find((p) => p.key === state.doubleKey)?.id || null;
  }

  function armParcel() {
    stopTimer();
    timer = schedule(() => {
      const p = state.parcel;
      if (!p?.running) return;
      p.i += 1;
      if (p.i >= p.route.length) {
        p.running = false;
        p.holderId = p.winnerId;
        state.doubleKey = p.winnerKey;
        onChange();
        return;
      }
      p.holderId = p.route[p.i];
      onChange();
      armParcel();
    }, hopMs);
  }

  function view(self, people) {
    const host = !!self.host;
    const role = state.roles[self.key] || null;
    const fellow = role === 'traitor'
      ? people.filter((p) => p.key !== self.key && state.roles[p.key] === 'traitor').map((p) => ({ id: p.id, name: p.name }))
      : [];
    const live = people.filter((p) => hasRole(state, p) && !state.out[p.key]);
    const myBallot = state.vote?.ballots[self.id] || null;
    const stillIn = hasRole(state, self) && !state.out[self.key];
    let vote = null;
    if (state.vote) {
      if (host) {
        const scores = state.vote.tally || tallyVotes(state.vote.ballots, doubleId(people));
        vote = {
          open: !!state.vote.open,
          yourVote: myBallot,
          choices: live.map((p) => ({ id: p.id, name: p.name })),
          ballots: Object.entries(state.vote.ballots).map(([voterId, targetId]) => ({
            voterId, voterName: nameOf(people, voterId), targetId, targetName: nameOf(people, targetId),
          })),
          tally: scores.map((row) => ({ ...row, name: nameOf(people, row.id) })),
          waiting: live.filter((p) => !state.vote.ballots[p.id]).map((p) => ({ id: p.id, name: p.name })),
        };
      } else {
        vote = {
          open: !!state.vote.open && stillIn,
          locked: !!myBallot || (!state.vote.open && !!myBallot),
          choices: state.vote.open && stillIn && !myBallot ? live.map((p) => ({ id: p.id, name: p.name })) : [],
          yourVote: state.vote.open ? myBallot : null,
        };
      }
    }
    const g = guessGroup(self.x, self.y);
    const yourClues = state.awarded
      .filter((a) => a.members.includes(self.key) || a.group === g)
      .map((a) => ({ group: a.group, text: a.text }));
    const guesserGroup = Number(Object.entries(state.guessers).find(([, info]) => info.key === self.key)?.[0]) || 0;
    const beside = nearPillar(self.x, self.y);
    // The guesser of a room never receives that room's name. Anyone else
    // standing at the pillar does.
    const pillar = state.guess && beside && beside !== guesserGroup
      ? { group: beside, name: names[beside - 1] }
      : null;
    return {
      host,
      role,
      fellow,
      roster: people.map((p) => ({ id: p.id, name: p.name })),
      roles: host ? Object.fromEntries(people.filter((p) => state.roles[p.key]).map((p) => [p.id, state.roles[p.key]])) : undefined,
      vote,
      voting: !!state.vote?.open,
      out: people.filter((p) => state.out[p.key]).map((p) => {
        const info = state.out[p.key];
        return {
          id: p.id,
          name: p.name,
          reason: host ? info.reason : undefined,
          role: info.shown ? (info.role || null) : undefined,
          shown: !!info.shown,
        };
      }),
      doubleId: doubleId(people),
      parcel: state.parcel ? { holderId: state.parcel.holderId, running: !!state.parcel.running } : null,
      guess: state.guess ? {
        endsAt: state.guess.endsAt,
        minutes: state.guess.minutes,
        correct: { ...state.guess.correct },
        youAreGuesser: guesserGroup || null,
      } : null,
      pillar,
      guessers: host ? Object.fromEntries(Object.entries(state.guessers).map(([group, info]) => [group, info.name])) : undefined,
      awards: state.awarded.map((a) => ({ group: a.group })),
      yourClues: host ? state.awarded.map((a) => ({ group: a.group, text: a.text })) : yourClues,
      clueDrafts: host ? state.clues.slice() : undefined,
      // Room names for the host, except the room they themselves are guessing.
      foreheadNames: host ? names.map((name, i) => (guesserGroup === i + 1 ? null : name)) : undefined,
      presents: {
        total: PRESENTS.length,
        found: PRESENTS.filter((p) => state.found[p.id]).map((p) => ({ id: p.id, byId: state.found[p.id].byId, byName: state.found[p.id].name })),
      },
      cluesFound: state.awarded.length,
      clueLimit: CLUE_LIMIT,
      guessMinutes: Math.round(roundMs / 60000),
      notice: state.notice ? { text: state.notice.text, at: state.notice.at } : null,
    };
  }

  return {
    view,
    noteLeave(id) {
      if (state.vote?.open) {
        delete state.vote.ballots[id];
        for (const k of Object.keys(state.vote.ballots)) if (state.vote.ballots[k] === id) delete state.vote.ballots[k];
      }
      for (const g of Object.keys(state.guessers)) if (state.guessers[g].id === id) delete state.guessers[g];
    },
    setRoles(host, assignments, people) {
      if (!host) return fail('Only the host can do that.');
      const byId = new Map(people.map((p) => [p.id, p]));
      for (const [id, role] of Object.entries(assignments || {})) {
        const person = byId.get(id);
        if (!person) continue;
        if (role !== 'traitor' && role !== 'faithful') continue;
        state.roles[person.key] = role;
      }
      return ok();
    },
    setClues(host, clues) {
      if (!host) return fail('Only the host can do that.');
      const next = Array.isArray(clues) ? clues : [];
      state.clues = Array.from({ length: CLUE_LIMIT }, (_, i) => clean(next[i], 240));
      return ok();
    },
    setNames(host, list, player) {
      if (!host) return fail('Only the host can do that.');
      const next = Array.isArray(list) ? list : [];
      const mine = player ? Number(Object.entries(state.guessers).find(([, g]) => g.id === player.id)?.[0]) : 0;
      names = DEFAULT_FOREHEADS.map((d, i) => (mine === i + 1 ? names[i] : (clean(next[i] || d, 48) || d)));
      return ok();
    },
    reshuffleNames(host) {
      if (!host) return fail('Only the host can do that.');
      for (let i = names.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [names[i], names[j]] = [names[j], names[i]];
      }
      return ok();
    },
    openVote(host) {
      if (!host) return fail('Only the host can do that.');
      if (state.vote?.open) return fail('A vote is already open.');
      if (state.parcel?.running) return fail('Wait for the parcel to stop.');
      state.vote = { open: true, ballots: {}, tally: null };
      return ok();
    },
    castVote(player, targetId, people) {
      if (!state.vote?.open) return fail('No vote is open.');
      if (!hasRole(state, player)) return fail('You are not in this round.');
      if (state.out[player.key]) return fail('You are out of this round.');
      const live = people.filter((p) => hasRole(state, p) && !state.out[p.key]);
      if (!live.some((p) => p.id === targetId)) return fail('That person is not on the ballot.');
      state.vote.ballots[player.id] = targetId;
      return ok();
    },
    revealVote(host, people) {
      if (!host) return fail('Only the host can do that.');
      if (!state.vote?.open) return fail('No vote is open.');
      const ballots = state.vote.ballots;
      if (!Object.keys(ballots).length) return fail('Nobody has voted yet.');
      const doubled = doubleId(people);
      state.vote.open = false;
      state.vote.tally = tallyVotes(ballots, doubled);
      state.vote.doubleId = doubled && ballots[doubled] ? doubled : null;
      state.doubleKey = null;
      if (state.parcel && !state.parcel.running) state.parcel = null;
      return ok();
    },
    setOut(host, id, reason, people) {
      if (!host) return fail('Only the host can do that.');
      const person = people.find((p) => p.id === id);
      if (!person) return fail('That person is not here.');
      state.out[person.key] = { name: person.name, reason: reason === 'murdered' ? 'murdered' : 'banished', shown: false, role: null };
      if (state.vote?.open) {
        delete state.vote.ballots[person.id];
        for (const k of Object.keys(state.vote.ballots)) if (state.vote.ballots[k] === person.id) delete state.vote.ballots[k];
      }
      return ok();
    },
    restore(host, id, people) {
      if (!host) return fail('Only the host can do that.');
      const person = people.find((p) => p.id === id);
      if (!person || !state.out[person.key]) return fail('They are not out.');
      delete state.out[person.key];
      return ok();
    },
    revealRole(host, id, people) {
      if (!host) return fail('Only the host can do that.');
      const person = people.find((p) => p.id === id) || people.find((p) => state.out[p.key]);
      if (!person || !state.out[person.key]) return fail('Mark someone out first.');
      state.out[person.key].role = state.roles[person.key] || null;
      state.out[person.key].shown = true;
      return ok();
    },
    startParcel(host, people) {
      if (!host) return fail('Only the host can do that.');
      if (state.vote?.open) return fail('Close the vote first.');
      if (state.parcel?.running) return fail('The parcel is already going round.');
      const here = seated(people);
      if (here.length < 2) return fail('At least two people need to be inside the Round Table circle.');
      const ids = here.map((p) => p.id);
      const winner = here[Math.floor(random() * here.length)];
      const durationMs = parcelDurationMs(random);
      const route = buildRoute(ids, winner.id, random, parcelHops(durationMs, hopMs));
      state.parcel = { running: true, route, i: 0, holderId: route[0], winnerId: winner.id, winnerKey: winner.key };
      state.doubleKey = null;
      armParcel();
      return ok();
    },
    setRoundMinutes(host, minutes) {
      if (!host) return fail('Only the host can do that.');
      const ms = clampRoundMs(Number(minutes) * 60000);
      if (!ms) return fail(`Choose between ${GUESS_MIN_MINUTES} and ${GUESS_MAX_MINUTES} minutes.`);
      roundMs = ms;
      if (state.guess) {
        state.guess.minutes = Math.round(roundMs / 60000);
        state.guess.endsAt = now() + roundMs;
      }
      return ok();
    },
    startGuess(host, minutes) {
      if (!host) return fail('Only the host can do that.');
      if (minutes !== undefined && minutes !== null && minutes !== '') {
        const ms = clampRoundMs(Number(minutes) * 60000);
        if (!ms) return fail(`Choose between ${GUESS_MIN_MINUTES} and ${GUESS_MAX_MINUTES} minutes.`);
        roundMs = ms;
      }
      state.guess = {
        endsAt: now() + roundMs,
        minutes: Math.round(roundMs / 60000),
        correct: Object.fromEntries(Array.from({ length: ROOM_COUNT }, (_, i) => [i + 1, state.awarded.some((a) => a.group === i + 1)])),
      };
      return ok();
    },
    // Seats are free Round Table chairs. Anyone the host has marked out stands
    // just outside the circle, close enough to watch and not close enough to vote.
    summon(host, people, seats, spectators) {
      if (!host) return fail('Only the host can do that.');
      const playing = people.filter((p) => hasRole(state, p));
      if (!playing.length) return fail('Give someone a Faithful or Traitor role first.');
      const watchers = playing.filter((p) => state.out[p.key]);
      const sitters = playing.filter((p) => !state.out[p.key]);
      const moving = new Set(playing.map((p) => p.id));
      const occupied = new Set(people.filter((p) => !moving.has(p.id)).map((p) => `${Math.floor(p.x)},${Math.floor(p.y)}`));
      const freeSeats = (seats || []).filter((s) => atRoundTable(s.x + 0.5, s.y + 0.5) && !occupied.has(`${s.x},${s.y}`));
      if (freeSeats.length < sitters.length) return fail('Not enough free chairs at the Round Table.');
      const freeWatch = (spectators || []).filter((s) => {
        const x = s.x + 0.5, y = s.y + 0.5;
        return !occupied.has(`${s.x},${s.y}`) && !atRoundTable(x, y);
      });
      if (watchers.length && freeWatch.length < watchers.length) return fail('There is nowhere beside the table for them to stand.');
      const moves = [];
      sitters.forEach((p, i) => {
        const s = freeSeats[i];
        moves.push({ id: p.id, x: s.x + 0.5, y: s.y + 0.5, f: s.face || 'y+', kind: 'seat' });
      });
      watchers.forEach((p, i) => {
        const s = freeWatch[i];
        moves.push({ id: p.id, x: s.x + 0.5, y: s.y + 0.5, f: s.face || 'y-', kind: 'spectator' });
      });
      state.notice = { text: 'The Round Table is called', at: ++noticeSeq };
      return ok({ moves });
    },
    claimGuesser(player) {
      if (!state.guess) return fail('The host has not started Guess Who yet.');
      const g = guessGroup(player.x, player.y);
      if (!g) return fail('Stand in a Guess Who room.');
      if (nearPillar(player.x, player.y) !== g) return fail('Walk up to your room\'s pillar.');
      state.guessers[g] = { id: player.id, key: player.key, name: player.name };
      return ok();
    },
    setGuesser(host, id, people) {
      if (!host) return fail('Only the host can do that.');
      const person = people.find((p) => p.id === id);
      if (!person) return fail('That person is not here.');
      const g = guessGroup(person.x, person.y);
      if (!g) return fail('They need to be standing in a Guess Who room.');
      state.guessers[g] = { id: person.id, key: person.key, name: person.name };
      return ok();
    },
    markGuess(host, group, people) {
      if (!host) return fail('Only the host can do that.');
      const g = Number(group);
      if (!(g >= 1 && g <= ROOM_COUNT)) return fail('That is not a room.');
      if (!state.guess) return fail('Start a Guess Who round first.');
      if (state.awarded.some((a) => a.group === g)) return fail(`Group ${g} already has a clue.`);
      if (state.awarded.length >= CLUE_LIMIT) return fail(`All ${CLUE_LIMIT} clues have been given out.`);
      const text = state.clues[state.awarded.length] || 'The host has not written this clue yet.';
      const members = people.filter((p) => guessGroup(p.x, p.y) === g).map((p) => p.key);
      state.awarded.push({ group: g, text, members });
      state.guess.correct[g] = true;
      return ok();
    },
    clearGuess(host) {
      if (!host) return fail('Only the host can do that.');
      state.guess = null;
      state.guessers = {};
      return ok();
    },
    resetClues(host) {
      if (!host) return fail('Only the host can do that.');
      state.awarded = [];
      if (state.guess) state.guess.correct = Object.fromEntries(Array.from({ length: ROOM_COUNT }, (_, i) => [i + 1, false]));
      return ok();
    },
    findPresent(player, presentId) {
      const spec = PRESENTS.find((p) => p.id === presentId);
      if (!spec) return fail('There is no present there.');
      if (state.found[presentId]) return fail(`${state.found[presentId].name} already found that one.`);
      if (!isBesideTile(spec, Math.floor(player.x), Math.floor(player.y))) return fail('Get a little closer.');
      state.found[presentId] = { key: player.key, byId: player.id, name: player.name };
      return ok();
    },
    resetPresents(host) {
      if (!host) return fail('Only the host can do that.');
      state.found = {};
      return ok();
    },
  };
}
