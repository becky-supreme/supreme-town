// The Traitors Christmas party, laid out as extra ground rather than a change
// to the town. The castle sits far south of the map so the town's fog hides it,
// and a hedge maze hangs off the south edge of the lounge. Neither one touches
// a tile the office already uses. Stairs are a portal: the walk between them
// would have to cross that gap, which is not part of the map.
import { B } from './presets.js';

// Town size, same numbers as W and H in world.js. Kept here so this file does
// not import world.js (world.js imports this one).
const TOWN_W = 59;
const TOWN_H = 44;

export const OX = 4;
export const OY = 320;
const DW = 42;
const DH = 36;

const MX = 1;
const MY = 46;
const MW = 13;
const MH = 11;

export const DUNGEON_FLOOR = { x: OX, y: OY, w: DW, h: DH };
export const MAZE_FLOOR = { x: MX, y: MY, w: MW, h: MH };
export const CORRIDOR_FLOOR = { x: 4, y: 44, w: 1, h: 2 };

export const GROUP_SPOTS = [
  { group: 1, x: OX + 6, y: OY + 4 },
  { group: 2, x: OX + 20, y: OY + 4 },
  { group: 3, x: OX + 34, y: OY + 4 },
];
export const HALL_SPOTS = [
  { x: OX + 8, y: OY + 16 },
  { x: OX + 32, y: OY + 18 },
];

// Cupboards in the town. Plain on purpose: the hunt is to go looking.
export const PRESENTS = [
  { id: 'shelf', x: 0, y: 32 },
  { id: 'lounge', x: 0, y: 42 },
  { id: 'meeting', x: 40, y: 2 },
  { id: 'kitchen', x: 34, y: 24 },
  { id: 'globe', x: 20, y: 10 },
  { id: 'street', x: 27, y: 25 },
  { id: 'bar', x: 58, y: 42 },
];

const TABLE_X = 19;
const TABLE_Y = 21;
const TABLE_W = 3;
const TABLE_D = 3;
const TABLE_CX = TABLE_X + TABLE_W / 2;
const TABLE_CY = TABLE_Y + TABLE_D / 2;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeMaze() {
  const random = mulberry32(20261225);
  const CW = 6;
  const CH = 5;
  const solid = new Set();
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) solid.add(`${x},${y}`);
  const seen = new Set();
  const cell = (cx, cy) => [1 + cx * 2, 1 + cy * 2];
  const carve = (cx, cy) => {
    seen.add(`${cx},${cy}`);
    const [x, y] = cell(cx, cy);
    solid.delete(`${x},${y}`);
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (let i = dirs.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [dirs[i], dirs[j]] = [dirs[j], dirs[i]];
    }
    for (const [dx, dy] of dirs) {
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= CW || ny >= CH || seen.has(`${nx},${ny}`)) continue;
      solid.delete(`${x + dx},${y + dy}`);
      carve(nx, ny);
    }
  };
  carve(1, 0);
  solid.delete('3,0'); // the gap the corridor arrives at
  const open = [];
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) if (!solid.has(`${x},${y}`)) open.push([x, y]);
  const start = '3,1';
  const prev = new Map([[start, null]]);
  const queue = [[3, 1]];
  for (let n = 0; n < queue.length; n++) {
    const [x, y] = queue[n];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const k = `${x + dx},${y + dy}`;
      if (solid.has(k) || prev.has(k) || x + dx < 0 || y + dy < 0 || x + dx >= MW || y + dy >= MH) continue;
      prev.set(k, `${x},${y}`);
      queue.push([x + dx, y + dy]);
    }
  }
  let far = [3, 1], best = 0;
  for (const [x, y] of open) {
    let steps = 0;
    for (let k = `${x},${y}`; k && k !== start; k = prev.get(k)) steps++;
    if (steps > best && !(x === 3 && y <= 1)) { best = steps; far = [x, y]; }
  }
  return { solid, decoy: far };
}

function faceToward(x, y, cx, cy) {
  const dx = cx - (x + 0.5), dy = cy - (y + 0.5);
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 'x+' : 'x-';
  return dy > 0 ? 'y+' : 'y-';
}

function ringSeats(blocked) {
  const seats = [];
  const used = new Set(blocked);
  const cx = OX + TABLE_CX, cy = OY + TABLE_CY;
  for (let i = 0; i < 20; i++) {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / 20;
    let placed = null;
    for (let r = 4.15; r <= 7.4; r += 0.12) {
      const x = Math.round(cx + Math.cos(a) * r - 0.5);
      const y = Math.round(cy + Math.sin(a) * r - 0.5);
      const lx = x - OX, ly = y - OY;
      if (lx < 2 || ly < 12 || lx > DW - 3 || ly > 31) continue;
      if (used.has(`${x},${y}`)) continue;
      placed = { x, y, face: faceToward(x, y, cx, cy), type: 'dining', color: i % 2 ? '#3a2428' : '#1a1418' };
      break;
    }
    if (!placed) break;
    used.add(`${placed.x},${placed.y}`);
    seats.push(placed);
  }
  if (seats.length !== 20) throw new Error(`Round Table seated ${seats.length}, not 20`);
  return seats;
}

function wreath(x, y) {
  return [
    B(x, y, 1.25, 0.72, 0.14, 0.72, '#1c3a28'),
    B(x + 0.16, y + 0.02, 1.43, 0.4, 0.08, 0.38, '#120c0e'),
    B(x + 0.28, y, 1.2, 0.16, 0.16, 0.14, '#6e1020', true),
    B(x + 0.26, y, 1.88, 0.18, 0.12, 0.1, '#c9a227', true),
  ];
}
function torch(x, y) {
  return [
    B(x, y, 1.25, 0.14, 0.14, 0.32, '#2a2118'),
    B(x - 0.02, y - 0.02, 1.52, 0.18, 0.18, 0.18, '#ff9a3c', true),
  ];
}
function northWall() {
  const boxes = [B(0, 0, 0, DW, 1, 3.15, '#6a6158'), B(0, 0, 3.15, DW, 1, 0.1, '#3a342f')];
  boxes.push(B(0.3, 0.78, 2.62, DW - 0.6, 0.16, 0.14, '#1d4030'));
  for (let x = 1; x < DW - 1; x += 2) boxes.push(B(x, 0.8, 2.58, 0.1, 0.12, 0.1, x % 4 === 1 ? '#6e1020' : '#c9a227', true));
  for (const x of [4.2, 18.6, 32.4]) boxes.push(...wreath(x, 0.72));
  for (const x of [2, 10, 16, 24, 30, 38]) boxes.push(...torch(x, 0.7));
  return boxes;
}
function sideWall(len, side) {
  const boxes = [B(0, 0, 0, 1, len, 3.15, '#6a6158'), B(0, 0, 3.15, 1, len, 0.1, '#3a342f')];
  const x = side === 'west' ? 0.72 : 0.08;
  for (let y = 3; y < len - 1; y += 7) boxes.push(...torch(x, y));
  return boxes;
}
function divider(w, d) {
  const boxes = [B(0, 0, 0, w, d, 2.45, '#5c554c'), B(0, 0, 2.45, w, d, 0.08, '#6e2430')];
  const alongX = w >= d;
  const span = alongX ? w : d;
  for (let i = 0.4; i < span - 0.2; i += 1.6) {
    if (alongX) boxes.push(B(i, 0.2, 2.15, 0.12, 0.12, 0.12, i % 3 < 1.6 ? '#6e1020' : '#c9a227', true));
    else boxes.push(B(0.2, i, 2.15, 0.12, 0.12, 0.12, '#c9a227', true));
  }
  return boxes;
}
function candle() {
  return [
    B(0.38, 0.38, 0, 0.24, 0.24, 0.08, '#2a2118'),
    B(0.44, 0.44, 0.08, 0.12, 0.12, 0.28, '#e6d2a8'),
    B(0.46, 0.46, 0.34, 0.08, 0.08, 0.12, '#ffb060', true),
  ];
}
function tree() {
  return [
    B(0.42, 0.42, 0, 0.16, 0.16, 0.28, '#2a1c14'),
    B(0.12, 0.12, 0.22, 0.76, 0.76, 0.42, '#14241c'),
    B(0.2, 0.2, 0.58, 0.6, 0.6, 0.36, '#1b3024'),
    B(0.28, 0.28, 0.88, 0.44, 0.44, 0.3, '#24382c'),
    B(0.36, 0.36, 1.12, 0.28, 0.28, 0.22, '#2c4034'),
    B(0.18, 0.2, 0.4, 0.12, 0.12, 0.12, '#6e1020', true),
    B(0.66, 0.28, 0.7, 0.12, 0.12, 0.12, '#c9a227', true),
    B(0.22, 0.62, 0.95, 0.12, 0.12, 0.12, '#1a1a1a'),
    B(0.6, 0.58, 1.05, 0.1, 0.1, 0.1, '#6e1020', true),
    B(0.4, 0.4, 1.32, 0.2, 0.2, 0.14, '#c9a227', true),
  ];
}
function hatch() {
  return [
    B(0, 0, 0, 2, 0.18, 0.42, '#6d655c'),
    B(0, 1.82, 0, 2, 0.18, 0.42, '#6d655c'),
    B(0, 0.18, 0, 0.18, 1.64, 0.42, '#6d655c'),
    B(1.82, 0.18, 0, 0.18, 1.64, 0.42, '#6d655c'),
    B(0.22, 0.22, 0, 1.56, 1.56, 0.06, '#100c0c'),
    B(0.36, 0.4, 0.06, 1.28, 0.28, 0.2, '#4a453f'),
    B(0.48, 0.78, 0.06, 1.04, 0.26, 0.12, '#3a3530'),
    B(0.58, 1.14, 0.06, 0.84, 0.24, 0.07, '#2a2622'),
    B(0.04, 0.02, 0.42, 1.92, 0.18, 0.16, '#1d4a32'),
    B(0.04, 1.8, 0.42, 1.92, 0.18, 0.16, '#1d4a32'),
    B(0.02, 0.16, 0.42, 0.18, 1.68, 0.16, '#1d4a32'),
    B(1.8, 0.16, 0.42, 0.18, 1.68, 0.16, '#1d4a32'),
    B(0.28, 0, 0.52, 0.1, 0.1, 0.1, '#e23b3b', true),
    B(0.7, 0, 0.56, 0.1, 0.1, 0.1, '#ffd24a', true),
    B(1.15, 0, 0.52, 0.1, 0.1, 0.1, '#39c98a', true),
    B(1.55, 0, 0.56, 0.1, 0.1, 0.1, '#e23b3b', true),
    B(0.4, 1.88, 0.54, 0.1, 0.1, 0.1, '#ffd24a', true),
    B(1.2, 1.88, 0.5, 0.1, 0.1, 0.1, '#e23b3b', true),
    B(0.7, 1.42, 0.62, 0.6, 0.16, 0.62, '#1d4a32'),
    B(0.86, 1.46, 0.78, 0.28, 0.1, 0.28, '#100c0c'),
    B(0.9, 1.44, 1.08, 0.2, 0.14, 0.14, '#c9a227', true),
  ];
}
function stairBack() {
  return [
    B(0.05, 0.05, 0, 1.9, 0.9, 0.16, '#3c3834'),
    B(0.15, 0.15, 0.16, 0.7, 0.7, 0.12, '#2a2622'),
    B(0.55, 0.2, 0.16, 0.55, 0.55, 0.2, '#4a453f'),
    B(0.85, 0.28, 0.28, 0.4, 0.4, 0.16, '#6d655c'),
    B(0, 0.72, 0.3, 2, 0.2, 0.18, '#1d4a32'),
    B(0.2, 0.78, 0.42, 0.12, 0.12, 0.12, '#e23b3b', true),
    B(0.9, 0.78, 0.44, 0.12, 0.12, 0.12, '#ffd24a', true),
    B(1.6, 0.78, 0.42, 0.12, 0.12, 0.12, '#c9a227', true),
  ];
}
function cupboard() {
  return [
    B(0.16, 0.22, 0, 0.68, 0.5, 0.86, '#5c3b28'),
    B(0.2, 0.68, 0.12, 0.28, 0.06, 0.62, '#3d2618'),
    B(0.52, 0.68, 0.12, 0.28, 0.06, 0.62, '#3d2618'),
    B(0.44, 0.72, 0.4, 0.08, 0.06, 0.08, '#c9a227'),
    B(0.22, 0.7, 0.62, 0.16, 0.05, 0.08, '#6e1020'),
  ];
}
function fakePresent() {
  return [
    B(0.18, 0.18, 0, 0.64, 0.64, 0.52, '#6e1020', true),
    B(0.42, 0.12, 0, 0.16, 0.76, 0.52, '#c9a227', true),
    B(0.12, 0.42, 0, 0.76, 0.16, 0.52, '#c9a227', true),
    B(0.32, 0.32, 0.52, 0.36, 0.36, 0.22, '#c9a227', true),
    B(0.4, 0.4, 0.7, 0.2, 0.2, 0.12, '#f2e2a0', true),
  ];
}
function lectern() {
  return [
    B(0.22, 0.18, 0, 0.56, 0.64, 0.95, '#2a2420'),
    B(0.1, 0.1, 0.95, 0.8, 0.78, 0.08, '#1a1412'),
    B(0.32, 0.62, 1.03, 0.32, 0.14, 0.08, '#8d1d2c', true),
    B(0.4, 0.66, 1.11, 0.16, 0.1, 0.05, '#c9a227', true),
  ];
}
function cane() {
  return [
    B(0.42, 0.42, 0, 0.16, 0.16, 1.15, '#f4f6f9'),
    B(0.42, 0.42, 0.15, 0.16, 0.16, 0.16, '#e23b3b'),
    B(0.42, 0.42, 0.45, 0.16, 0.16, 0.16, '#e23b3b'),
    B(0.42, 0.42, 0.75, 0.16, 0.16, 0.16, '#e23b3b'),
    B(0.42, 0.28, 1.15, 0.16, 0.3, 0.16, '#f4f6f9'),
    B(0.42, 0.28, 1.15, 0.16, 0.16, 0.16, '#e23b3b'),
  ];
}
function hedgeBoxes(w) {
  const boxes = [B(0.08, 0.08, 0, Math.max(0.2, w - 0.16), 0.84, 1.35, '#1b4630'), B(0.14, 0.14, 1.35, Math.max(0.16, w - 0.28), 0.72, 0.22, '#2f6a48')];
  if (w >= 2) boxes.push(B(0.4, 0.3, 1.15, 0.12, 0.12, 0.12, '#c9a227', true));
  return boxes;
}
function rowRuns(solid) {
  const runs = [];
  for (let y = 0; y < MH; y++) {
    let x = 0;
    while (x < MW) {
      if (!solid.has(`${x},${y}`)) { x++; continue; }
      let x2 = x;
      while (x2 < MW && solid.has(`${x2},${y}`)) x2++;
      runs.push({ x, y, w: x2 - x });
      x = x2;
    }
  }
  return runs;
}

const maze = makeMaze();
const decoyLocal = maze.decoy;

const blocked = new Set();
const block = (x, y, w, d) => { for (let i = 0; i < w; i++) for (let j = 0; j < d; j++) blocked.add(`${OX + x + i},${OY + y + j}`); };
block(0, 0, DW, 1);
block(0, DH - 1, DW, 1);
block(0, 1, 1, DH - 2);
block(DW - 1, 1, 1, DH - 2);
block(1, 9, 5, 1);
block(7, 9, 13, 1);
block(21, 9, 13, 1);
block(35, 9, 6, 1);
block(13, 1, 1, 8);
block(27, 1, 1, 8);
block(TABLE_X, TABLE_Y, TABLE_W, TABLE_D);
block(3, 30, 1, 1);
for (const [x, y] of [[2, 14], [38, 14], [2, 30], [38, 30], [2, 2], [11, 2], [15, 2], [25, 2], [29, 2], [39, 2]]) block(x, y, 1, 1);
block(20, 11, 1, 1);
block(19, 33, 2, 1);

const seats = ringSeats(blocked);

const objects = [];
const add = (id, x, y, w, d, boxes, extra = {}) => objects.push({ id, x, y, w, d, boxes, ...extra });

add('castle-north', OX, OY, DW, 1, northWall());
add('castle-south', OX, OY + DH - 1, DW, 1, sideSpanSouth());
add('castle-west', OX, OY + 1, 1, DH - 2, sideWall(DH - 2, 'west'));
add('castle-east', OX + DW - 1, OY + 1, 1, DH - 2, sideWall(DH - 2, 'east'));
add('castle-door-a', OX + 1, OY + 9, 5, 1, divider(5, 1));
add('castle-door-b', OX + 7, OY + 9, 13, 1, divider(13, 1));
add('castle-door-c', OX + 21, OY + 9, 13, 1, divider(13, 1));
add('castle-door-d', OX + 35, OY + 9, 6, 1, divider(6, 1));
add('castle-split-a', OX + 13, OY + 1, 1, 8, divider(1, 8));
add('castle-split-b', OX + 27, OY + 1, 1, 8, divider(1, 8));
add('round-table', OX + TABLE_X, OY + TABLE_Y, TABLE_W, TABLE_D, [], { decor: 'round-table' });
add('castle-tree', OX + 3, OY + 30, 1, 1, tree());
for (const [n, [x, y]] of [[2, 14], [38, 14], [2, 30], [38, 30], [2, 2], [11, 2], [15, 2], [25, 2], [29, 2], [39, 2]].entries()) {
  add(`castle-candle-${n}`, OX + x, OY + y, 1, 1, candle());
}
add('traitors-down', 9, 10, 2, 2, hatch(), { kind: 'portal', portal: 'down', label: 'Go down to the Christmas party', decor: 'traitors-hatch' });
add('traitors-up', OX + 19, OY + 33, 2, 1, stairBack(), { kind: 'portal', portal: 'up', label: 'Back up to town' });
add('guess-panel', OX + 20, OY + 11, 1, 1, lectern(), { kind: 'host-panel', label: 'Start Guess Who', decor: 'guess-panel' });

for (const p of PRESENTS) add(`present-${p.id}`, p.x, p.y, 1, 1, cupboard(), { kind: 'cupboard', presentId: p.id });

add('maze-cane-w', 3, 43, 1, 1, cane());
add('maze-cane-e', 5, 43, 1, 1, cane());
rowRuns(maze.solid).forEach((run, n) => {
  add(`hedge-${n}`, MX + run.x, MY + run.y, run.w, 1, hedgeBoxes(run.w));
});
add('maze-decoy', MX + decoyLocal[0], MY + decoyLocal[1], 1, 1, fakePresent(), { kind: 'decoy', label: 'A present?' });

function sideSpanSouth() {
  const boxes = [B(0, 0, 0, DW, 1, 3.15, '#6a6158'), B(0, 0, 3.15, DW, 1, 0.1, '#3a342f')];
  boxes.push(...wreath(18.6, 0.08));
  for (const x of [6, 14, 26, 34]) boxes.push(...torch(x, 0.08));
  return boxes;
}

export const DECOY = { x: MX + decoyLocal[0], y: MY + decoyLocal[1] };
export const PORTALS = [
  { id: 'down', x: 9, y: 10, w: 2, d: 2, to: [OX + 20, OY + 32] },
  { id: 'up', x: OX + 19, y: OY + 33, w: 2, d: 1, to: [11, 12] },
];

export function traitorsObjects() { return objects; }
export function traitorsChairs() { return seats; }

export function inDungeon(x, y) {
  const i = Math.floor(x), j = Math.floor(y);
  return i >= OX && i < OX + DW && j >= OY && j < OY + DH;
}
function inMazeTile(i, j) {
  return i >= MX && i < MX + MW && j >= MY && j < MY + MH;
}
function inCorridorTile(i, j) {
  return i === 4 && (j === 44 || j === 45);
}
export function insideMap(i, j) {
  if (i >= 0 && i < TOWN_W && j >= 0 && j < TOWN_H) return true;
  if (inMazeTile(i, j) || inCorridorTile(i, j)) return true;
  return i >= OX && i < OX + DW && j >= OY && j < OY + DH;
}
export function guessGroup(x, y) {
  const i = Math.floor(x) - OX, j = Math.floor(y) - OY;
  if (j < 1 || j > 8) return 0;
  if (i >= 1 && i <= 12) return 1;
  if (i >= 14 && i <= 26) return 2;
  if (i >= 28 && i <= 40) return 3;
  return 0;
}
// Shared-room id for the castle, or null when this tile is ordinary town.
// The three Guess Who rooms are their own rooms so a group cannot hear the others.
export function traitorsZone(x, y) {
  if (!inDungeon(x, y)) return null;
  const g = guessGroup(x, y);
  return g ? `traitors-g${g}` : 'traitors';
}
export function wearingCloak(x, y) { return inDungeon(x, y); }

const seatKeys = new Set(seats.map((s) => `${s.x},${s.y}`));
export function atRoundTable(x, y) {
  return seatKeys.has(`${Math.floor(x)},${Math.floor(y)}`);
}
export function isBesideTile(o, i, j) {
  const w = o.w ?? 1, d = o.d ?? 1;
  return i >= o.x - 1 && i <= o.x + w && j >= o.y - 1 && j <= o.y + d;
}
export function areaName(x, y) {
  const g = guessGroup(x, y);
  if (g) return `Guess Who, group ${g}`;
  if (inDungeon(x, y)) return "The Traitors' castle";
  const i = Math.floor(x), j = Math.floor(y);
  if (inMazeTile(i, j)) return 'Present maze';
  if (inCorridorTile(i, j)) return 'Path to the present maze';
  return null;
}

export const PLAQUES = [
  { text: 'CHRISTMAS PARTY', x: OX + 3.2, y: OY + 2.2, z: 2.05, h: 0.28, color: '#e7c56a' },
  { text: 'CHRISTMAS PARTY', x: OX + 16.4, y: OY + 2.2, z: 2.05, h: 0.28, color: '#e7c56a' },
  { text: 'CHRISTMAS PARTY', x: OX + 30.2, y: OY + 2.2, z: 2.05, h: 0.28, color: '#e7c56a' },
  { text: 'GROUP 1', x: OX + 6.2, y: OY + 5.4, z: 1.45, h: 0.24, color: '#e6d0d0' },
  { text: 'GROUP 2', x: OX + 19.6, y: OY + 5.4, z: 1.45, h: 0.24, color: '#e6d0d0' },
  { text: 'GROUP 3', x: OX + 33.2, y: OY + 5.4, z: 1.45, h: 0.24, color: '#e6d0d0' },
  { text: 'CHRISTMAS PARTY', x: OX + 14.5, y: OY + 17.2, z: 2.55, h: 0.46, color: '#e7c56a' },
];
