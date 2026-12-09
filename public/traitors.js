// Rules for the Traitors Christmas party. No sockets and no drawing in here,
// so the server and the tests share one copy of the game.
import { PRESENTS, atRoundTable, guessGroup, isBesideTile } from './traitors-map.js';

export const DEFAULT_FOREHEADS = ['Britney Spears', 'Johnny Depp', 'Santa Claus'];
export const GUESS_MS = 10 * 60 * 1000;
export const CLUE_LIMIT = 3;
export const PARCEL_HOP_MS = 420;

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

export function buildRoute(ids, winnerId, random) {
  if (!ids.length) return [];
  const start = Math.floor(random() * ids.length);
  const laps = 2;
  const route = [];
  for (let n = 0; n < ids.length * laps; n++) route.push(ids[(start + n) % ids.length]);
  let guard = 0;
  while (route[route.length - 1] !== winnerId && guard <= ids.length) {
    route.push(ids[(start + route.length) % ids.length]);
    guard++;
  }
  if (route[route.length - 1] !== winnerId) route.push(winnerId);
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
  const names = [0, 1, 2].map((i) => clean(foreheads[i] || DEFAULT_FOREHEADS[i], 40) || DEFAULT_FOREHEADS[i]);
  const state = {
    roles: {}, // stable key -> 'traitor' | 'faithful'
    vote: null,
    banished: null,
    doubleKey: null,
    parcel: null,
    guess: null,
    clues: ['', '', ''],
    awarded: [],
    found: {},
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
    const vote = state.vote ? {
      open: !!state.vote.open,
      yourVote: state.vote.ballots[self.id] || null,
      tally: state.vote.open ? null : (state.vote.tally || []).map((row) => ({ ...row, name: nameOf(people, row.id) })),
      tie: state.vote.tie || null,
      doubleId: state.vote.doubleId || null,
    } : null;
    const g = guessGroup(self.x, self.y);
    const yourClues = state.awarded
      .filter((a) => a.members.includes(self.key) || a.group === g)
      .map((a) => ({ group: a.group, text: a.text }));
    const foreheads = [];
    if (state.guess) {
      for (const [id, info] of Object.entries(state.guess.assigned)) {
        if (id === self.id) continue; // the wearer never receives their own name
        foreheads.push({ id, name: info.name, group: info.group });
      }
    }
    const mine = state.guess?.assigned[self.id] || null;
    return {
      host,
      role,
      fellow,
      roster: people.map((p) => ({ id: p.id, name: p.name })),
      roles: host ? Object.fromEntries(people.filter((p) => state.roles[p.key]).map((p) => [p.id, state.roles[p.key]])) : undefined,
      vote,
      banished: state.banished ? {
        id: state.banished.id,
        name: state.banished.name,
        role: state.banished.shown ? state.banished.role : null,
        shown: !!state.banished.shown,
      } : null,
      doubleId: doubleId(people),
      parcel: state.parcel ? { holderId: state.parcel.holderId, running: !!state.parcel.running } : null,
      guess: state.guess ? {
        endsAt: state.guess.endsAt,
        foreheads,
        correct: { ...state.guess.correct },
      } : null,
      awards: state.awarded.map((a) => ({ group: a.group })),
      yourClues: host ? state.awarded.map((a) => ({ group: a.group, text: a.text })) : yourClues,
      clueDrafts: host ? state.clues.slice() : undefined,
      // The three room names are not a secret from the host, except the one
      // written on the host's own forehead.
      foreheadNames: host ? names.map((name, i) => (mine && mine.group === i + 1 ? null : name)) : undefined,
      presents: {
        total: PRESENTS.length,
        found: PRESENTS.filter((p) => state.found[p.id]).map((p) => ({ id: p.id, byId: state.found[p.id].byId, byName: state.found[p.id].name })),
      },
      cluesFound: state.awarded.length,
      clueLimit: CLUE_LIMIT,
    };
  }

  return {
    view,
    noteLeave(id) {
      if (!state.vote?.open) return;
      delete state.vote.ballots[id];
      for (const k of Object.keys(state.vote.ballots)) if (state.vote.ballots[k] === id) delete state.vote.ballots[k];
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
      state.clues = [0, 1, 2].map((i) => clean(next[i], 240));
      return ok();
    },
    openVote(host) {
      if (!host) return fail('Only the host can do that.');
      if (state.vote?.open) return fail('A vote is already open.');
      if (state.parcel?.running) return fail('Wait for the parcel to stop.');
      state.vote = { open: true, ballots: {}, tally: null, tie: null, doubleId: null };
      state.banished = null;
      return ok();
    },
    castVote(player, targetId, people) {
      if (!state.vote?.open) return fail('No vote is open.');
      const here = seated(people);
      if (!here.some((p) => p.id === player.id)) return fail('Sit at the Round Table to vote.');
      if (!here.some((p) => p.id === targetId)) return fail('That person is not at the table.');
      state.vote.ballots[player.id] = targetId;
      return ok();
    },
    revealVote(host, pickId, people) {
      if (!host) return fail('Only the host can do that.');
      if (!state.vote?.open) return fail('No vote is open.');
      const ballots = state.vote.ballots;
      if (!Object.keys(ballots).length) return fail('Nobody has voted yet.');
      const doubled = doubleId(people);
      const rows = tallyVotes(ballots, doubled);
      const top = rows.filter((r) => r.votes === rows[0].votes).map((r) => r.id);
      if (top.length > 1 && !top.includes(pickId)) {
        state.vote.tie = top;
        return { ok: false, error: 'It is a tie. Choose who is banished.', changed: true, tie: top };
      }
      const id = top.length === 1 ? top[0] : pickId;
      const person = people.find((p) => p.id === id);
      state.vote.open = false;
      state.vote.tally = rows;
      state.vote.tie = null;
      state.vote.doubleId = doubled && ballots[doubled] ? doubled : null;
      state.banished = {
        id,
        name: person?.name || nameOf(people, id),
        key: person?.key || null,
        role: null,
        shown: false,
      };
      state.doubleKey = null;
      if (state.parcel && !state.parcel.running) state.parcel = null;
      return ok();
    },
    revealRole(host) {
      if (!host) return fail('Only the host can do that.');
      if (!state.banished) return fail('Nobody has been banished yet.');
      state.banished.role = (state.banished.key && state.roles[state.banished.key]) || null;
      state.banished.shown = true;
      return ok();
    },
    startParcel(host, people) {
      if (!host) return fail('Only the host can do that.');
      if (state.vote?.open) return fail('Close the vote first.');
      if (state.parcel?.running) return fail('The parcel is already going round.');
      const here = seated(people);
      if (here.length < 2) return fail('At least two people need to be at the Round Table.');
      const ids = here.map((p) => p.id);
      const winner = here[Math.floor(random() * here.length)];
      const route = buildRoute(ids, winner.id, random);
      state.parcel = { running: true, route, i: 0, holderId: route[0], winnerId: winner.id, winnerKey: winner.key };
      state.doubleKey = null;
      armParcel();
      return ok();
    },
    startGuess(host, people) {
      if (!host) return fail('Only the host can do that.');
      const assigned = {};
      let any = false;
      for (let g = 1; g <= 3; g++) {
        const inG = people.filter((p) => guessGroup(p.x, p.y) === g);
        if (!inG.length) continue;
        any = true;
        const pick = inG[Math.floor(random() * inG.length)];
        assigned[pick.id] = { name: names[g - 1], group: g };
      }
      if (!any) return fail('Nobody is in the Guess Who rooms yet.');
      state.guess = {
        endsAt: now() + guessMs,
        assigned,
        correct: {
          1: state.awarded.some((a) => a.group === 1),
          2: state.awarded.some((a) => a.group === 2),
          3: state.awarded.some((a) => a.group === 3),
        },
      };
      return ok();
    },
    markGuess(host, group, people) {
      if (!host) return fail('Only the host can do that.');
      const g = Number(group);
      if (g !== 1 && g !== 2 && g !== 3) return fail('That is not a group.');
      if (!state.guess) return fail('Start a Guess Who round first.');
      if (state.awarded.some((a) => a.group === g)) return fail(`Group ${g} already has a clue.`);
      if (state.awarded.length >= CLUE_LIMIT) return fail('All 3 clues have been given out.');
      const text = state.clues[state.awarded.length] || 'The host has not written this clue yet.';
      const members = people.filter((p) => guessGroup(p.x, p.y) === g).map((p) => p.key);
      state.awarded.push({ group: g, text, members });
      state.guess.correct[g] = true;
      return ok();
    },
    clearGuess(host) {
      if (!host) return fail('Only the host can do that.');
      state.guess = null;
      return ok();
    },
    resetClues(host) {
      if (!host) return fail('Only the host can do that.');
      state.awarded = [];
      if (state.guess) state.guess.correct = { 1: false, 2: false, 3: false };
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
