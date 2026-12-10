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

// Seven Who Am I rooms along the north wall: six for groups of 3, one wider
// room for the pair, which is 20 people. Each room is walled off and has a pillar.
export const ROOM_COUNT = 7;
export const ROOMS = [
  { group: 1, x0: 1, x1: 4, y0: 1, y1: 7, door: 2, pillar: [3, 5], spot: [1, 2] },
  { group: 2, x0: 6, x1: 9, y0: 1, y1: 7, door: 8, pillar: [7, 5], spot: [6, 2] },
  { group: 3, x0: 11, x1: 14, y0: 1, y1: 7, door: 13, pillar: [12, 5], spot: [11, 2] },
  { group: 4, x0: 16, x1: 19, y0: 1, y1: 7, door: 18, pillar: [17, 5], spot: [16, 2] },
  { group: 5, x0: 21, x1: 24, y0: 1, y1: 7, door: 23, pillar: [22, 5], spot: [21, 2] },
  { group: 6, x0: 26, x1: 29, y0: 1, y1: 7, door: 28, pillar: [27, 5], spot: [26, 2] },
  { group: 7, x0: 31, x1: 40, y0: 1, y1: 7, door: 36, pillar: [33, 5], spot: [38, 3] },
];
export const GROUP_SPOTS = ROOMS.map((r) => ({ group: r.group, x: OX + r.spot[0], y: OY + r.spot[1] }));
function roomWalls() {
  const walls = [];
  for (let n = 0; n < ROOMS.length - 1; n++) {
    walls.push({ id: `castle-room-wall-${n}`, x: ROOMS[n].x1 + 1, y: 1, w: 1, d: 7 });
  }
  const doors = new Set(ROOMS.map((r) => r.door));
  let x = 1, seg = 0;
  while (x <= 40) {
    if (doors.has(x)) { x++; continue; }
    let x2 = x;
    while (x2 <= 40 && !doors.has(x2)) x2++;
    walls.push({ id: `castle-door-${seg++}`, x, y: 8, w: x2 - x, d: 1 });
    x = x2;
  }
  return walls;
}
export const HALL_SPOTS = [
  { x: OX + 10, y: OY + 18 },
  { x: OX + 28, y: OY + 18 },
];
// Three hangouts. The rectangle is the room inside the fence. The gate is the
// one gap, and standing in it counts as inside.
const HANGOUTS = [
  { id: 'traitors-sofas', name: 'Castle lounge', x0: 2, y0: 16, x1: 7, y1: 20, gate: [8, 18] },
  { id: 'traitors-bar', name: 'Castle bar', x0: 33, y0: 16, x1: 39, y1: 20, gate: [32, 18] },
  { id: 'traitors-lunch', name: 'Castle supper table', x0: 32, y0: 28, x1: 39, y1: 32, gate: [31, 30] },
];
function hangoutAt(i, j) {
  for (const h of HANGOUTS) {
    if ((i >= h.x0 && i <= h.x1 && j >= h.y0 && j <= h.y1) || (i === h.gate[0] && j === h.gate[1])) return h;
  }
  return null;
}
function fenceTiles(h) {
  const tiles = [];
  const gate = `${h.gate[0]},${h.gate[1]}`;
  const add = (x, y) => { if (`${x},${y}` !== gate) tiles.push([x, y]); };
  for (let x = h.x0 - 1; x <= h.x1 + 1; x++) { add(x, h.y0 - 1); add(x, h.y1 + 1); }
  for (let y = h.y0; y <= h.y1; y++) { add(h.x0 - 1, y); add(h.x1 + 1, y); }
  return tiles;
}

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
function centrepieceTree() {
  const boxes = [
    B(1.25, 1.25, 0, 0.5, 0.5, 0.55, '#3a2418'),
    B(0.15, 0.15, 0.45, 2.7, 2.7, 1.05, '#10281c'),
    B(0.45, 0.45, 1.35, 2.1, 2.1, 0.95, '#163628'),
    B(0.75, 0.75, 2.15, 1.5, 1.5, 0.85, '#1c4630'),
    B(1.05, 1.05, 2.85, 0.9, 0.9, 0.7, '#245838'),
    B(1.22, 1.22, 3.5, 0.56, 0.56, 0.16, '#c9a227', true),
    B(1.38, 1.38, 3.64, 0.24, 0.24, 0.42, '#ffe28a', true),
    B(0.15, 0.2, 0, 0.45, 0.4, 0.32, '#6e1020'),
    B(2.35, 0.25, 0, 0.42, 0.38, 0.26, '#1a3a6e'),
    B(0.25, 2.3, 0, 0.4, 0.38, 0.24, '#c9a227'),
    B(2.2, 2.25, 0, 0.4, 0.4, 0.3, '#3a6b3a'),
  ];
  const lights = [[0.35, 0.5, 0.9, '#e23b3b'], [2.3, 0.55, 1.15, '#ffd24a'], [0.5, 2.2, 1.5, '#39c98a'], [2.15, 2.1, 1.85, '#e23b3b'], [1.15, 0.35, 2.2, '#ffd24a'], [1.7, 2.25, 2.55, '#fff4c2'], [0.85, 1.15, 3.15, '#e23b3b'], [1.9, 0.85, 3.05, '#39c98a']];
  for (const [x, y, z, color] of lights) boxes.push(B(x, y, z, 0.16, 0.16, 0.16, color, true));
  return boxes;
}
function picket() {
  const boxes = [];
  for (let i = 0; i < 3; i++) {
    boxes.push(B(0.14 + i * 0.3, 0.38, 0, 0.1, 0.1, 0.7, '#efe6d6'));
    boxes.push(B(0.11 + i * 0.3, 0.35, 0.64, 0.16, 0.16, 0.1, '#efe6d6'));
  }
  boxes.push(B(0.08, 0.4, 0.28, 0.84, 0.06, 0.07, '#6e1020'));
  boxes.push(B(0.4, 0.38, 0.46, 0.14, 0.12, 0.1, '#1d4a32'));
  return boxes;
}
function mulledStation() {
  return [
    B(0.08, 0.16, 0, 0.84, 0.68, 0.4, '#3a2420'),
    B(0.2, 0.28, 0.4, 0.38, 0.36, 0.28, '#6a2a22'),
    B(0.28, 0.36, 0.66, 0.22, 0.2, 0.18, '#ffb060', true),
    B(0.64, 0.42, 0.4, 0.14, 0.14, 0.16, '#f4efe6'),
    B(0.64, 0.42, 0.54, 0.14, 0.14, 0.05, '#7a1e2a'),
    B(0.08, 0.1, 0.95, 0.12, 0.1, 0.1, '#e23b3b', true),
    B(0.4, 0.08, 1.02, 0.12, 0.1, 0.1, '#ffd24a', true),
    B(0.72, 0.1, 0.95, 0.12, 0.1, 0.1, '#39c98a', true),
    B(0.42, 0.02, 0, 0.08, 0.08, 1.2, '#3a2418'),
    B(0.08, 0, 1.12, 0.78, 0.06, 0.22, '#6e1020'),
  ];
}
function tinselRug() {
  const boxes = [B(0.08, 0.22, 0.02, 1.84, 0.56, 0.05, '#4a1020')];
  const colors = ['#c9a227', '#e23b3b', '#39c98a', '#f4efe6', '#c9a227', '#e23b3b', '#39c98a'];
  colors.forEach((color, i) => boxes.push(B(0.16 + i * 0.24, 0.38, 0.06, 0.14, 0.14, 0.1, color, true)));
  return boxes;
}
function lightStrand(w) {
  const boxes = [B(0, 0.4, 1.15, w, 0.06, 0.04, '#1d4a32')];
  const colors = ['#e23b3b', '#ffd24a', '#39c98a', '#f4efe6'];
  for (let x = 0.3; x < w - 0.2; x += 0.8) boxes.push(B(x, 0.36, 1.02, 0.12, 0.12, 0.12, colors[(x * 5 | 0) % colors.length], true));
  return boxes;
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
function stairBack(w, d) {
  const boxes = [];
  const steps = 6;
  for (let s = 0; s < steps; s++) {
    const depth = (d - 0.2) / steps;
    boxes.push(B(0.28, 0.08 + s * depth, s * 0.2, w - 0.56, depth + 0.02, 0.2, s % 2 ? '#d9d0c4' : '#8d8478'));
    boxes.push(B(0.28, 0.08 + s * depth, s * 0.2 + 0.16, w - 0.56, 0.06, 0.05, '#ffe2a0', true));
  }
  boxes.push(B(0, 0, 0, 0.22, d, 1.55, '#3a342f'));
  boxes.push(B(w - 0.22, 0, 0, 0.22, d, 1.55, '#3a342f'));
  boxes.push(B(0.02, 0.15, 1.35, 0.18, 0.18, 0.28, '#ffe2a0', true));
  boxes.push(B(w - 0.2, 0.15, 1.35, 0.18, 0.18, 0.28, '#ffe2a0', true));
  return boxes;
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
function sofaDark() {
  return [
    B(0.05, 0.12, 0, 1.9, 0.78, 0.12, '#1a1214'),
    B(0.05, 0.12, 0.12, 1.9, 0.78, 0.28, '#3a1820'),
    B(0.05, 0.12, 0.4, 1.9, 0.22, 0.42, '#4a2030'),
    B(0.05, 0.34, 0.4, 0.16, 0.52, 0.28, '#4a2030'),
    B(1.79, 0.34, 0.4, 0.16, 0.52, 0.28, '#4a2030'),
    B(0.3, 0.4, 0.46, 0.28, 0.16, 0.16, '#c9a227'),
  ];
}
function armour() {
  return [
    B(0.28, 0.28, 0, 0.44, 0.44, 0.12, '#2a241c'),
    B(0.34, 0.34, 0.12, 0.32, 0.32, 0.72, '#9aa3b2'),
    B(0.3, 0.3, 0.84, 0.4, 0.4, 0.3, '#d5dbe4'),
    B(0.16, 0.38, 0.5, 0.16, 0.14, 0.42, '#9aa3b2'),
    B(0.68, 0.38, 0.5, 0.16, 0.14, 0.42, '#9aa3b2'),
    B(0.4, 0.7, 0.95, 0.08, 0.04, 0.16, '#c9a227', true),
  ];
}
function brazier() {
  return [
    B(0.12, 0.12, 0, 0.76, 0.76, 0.12, '#2a2118'),
    B(0.26, 0.26, 0.12, 0.48, 0.48, 0.55, '#3a3028'),
    B(0.14, 0.14, 0.67, 0.72, 0.72, 0.16, '#4a3828'),
    B(0.24, 0.24, 0.8, 0.52, 0.52, 0.28, '#ff6a1a', true),
    B(0.36, 0.36, 1.02, 0.28, 0.28, 0.24, '#ffd24a', true),
  ];
}
function fireplace() {
  return [
    B(0, 0.1, 0, 2, 0.9, 1.55, '#5c554c'),
    B(0.18, 0.32, 0.18, 1.64, 0.52, 0.95, '#1a100c'),
    B(0.4, 0.42, 0.22, 1.2, 0.32, 0.48, '#ff7a2a', true),
    B(0.7, 0.48, 0.58, 0.55, 0.22, 0.32, '#ffd24a', true),
    B(0.12, 0.18, 1.28, 0.32, 0.16, 0.42, '#6e1020'),
    B(1.55, 0.18, 1.28, 0.32, 0.16, 0.42, '#1d4a32'),
    B(0.15, 0.12, 1.62, 1.7, 0.16, 0.12, '#1d4a32'),
    B(0.4, 0.1, 1.7, 0.12, 0.12, 0.12, '#c9a227', true),
    B(1.4, 0.1, 1.7, 0.12, 0.12, 0.12, '#6e1020', true),
  ];
}
function namePillar() {
  return [
    B(0.18, 0.18, 0, 0.64, 0.64, 0.14, '#3a342f'),
    B(0.26, 0.26, 0.14, 0.48, 0.48, 1.7, '#7a7168'),
    B(0.12, 0.12, 1.84, 0.76, 0.76, 0.16, '#4a433c'),
    B(0.22, 0.7, 1.15, 0.56, 0.08, 0.36, '#2a1814'),
    B(0.34, 0.76, 1.24, 0.32, 0.04, 0.1, '#c9a227', true),
    B(0.3, 0.28, 1.95, 0.4, 0.4, 0.08, '#1d4a32'),
  ];
}
function castleBar() {
  return [
    B(0, 0.12, 0, 4, 0.78, 0.95, '#2a2030'),
    B(0, 0.05, 0.95, 4, 0.88, 0.08, '#120e14'),
    B(0.3, 0.25, 1.03, 0.16, 0.16, 0.22, '#c9a227', true),
    B(1.4, 0.22, 1.03, 0.14, 0.14, 0.28, '#6e1020', true),
    B(2.5, 0.25, 1.03, 0.16, 0.16, 0.2, '#ffd24a', true),
    B(3.3, 0.22, 1.03, 0.14, 0.14, 0.26, '#1d4a32', true),
  ];
}
function supperTable() {
  return [
    B(0.2, 0.2, 0, 0.2, 0.2, 0.62, '#2a2118'),
    B(1.6, 0.2, 0, 0.2, 0.2, 0.62, '#2a2118'),
    B(0.2, 1.6, 0, 0.2, 0.2, 0.62, '#2a2118'),
    B(1.6, 1.6, 0, 0.2, 0.2, 0.62, '#2a2118'),
    B(0.08, 0.08, 0.62, 1.84, 1.84, 0.1, '#4a3828'),
    B(0.45, 0.5, 0.72, 0.4, 0.35, 0.08, '#f4f0e6'),
    B(1.1, 0.9, 0.72, 0.35, 0.35, 0.1, '#6e1020'),
    B(0.7, 1.2, 0.72, 0.2, 0.2, 0.16, '#1d4a32'),
  ];
}
function chandelier() {
  return [
    B(0.46, 0.46, 1.7, 0.08, 0.08, 0.7, '#c9a227'),
    B(0.15, 0.15, 1.55, 0.7, 0.7, 0.08, '#c9a227', true),
    B(0.2, 0.2, 1.35, 0.12, 0.12, 0.22, '#e6d2a8'),
    B(0.68, 0.2, 1.35, 0.12, 0.12, 0.22, '#e6d2a8'),
    B(0.2, 0.68, 1.35, 0.12, 0.12, 0.22, '#e6d2a8'),
    B(0.68, 0.68, 1.35, 0.12, 0.12, 0.22, '#e6d2a8'),
    B(0.2, 0.2, 1.52, 0.12, 0.12, 0.1, '#ffb060', true),
    B(0.68, 0.68, 1.52, 0.12, 0.12, 0.1, '#ffb060', true),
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
for (const w of roomWalls()) block(w.x, w.y, w.w, w.d);
block(TABLE_X, TABLE_Y, TABLE_W, TABLE_D);
block(3, 30, 1, 1);
for (const [x, y] of [[2, 14], [38, 14], [2, 30], [38, 30]]) block(x, y, 1, 1);
block(20, 11, 1, 1);
block(17, 33, 6, 2);
block(16, 33, 1, 1);
block(23, 33, 1, 1);
// Pillars in the seven Who Am I rooms, and the hangout furniture.
for (const r of ROOMS) block(r.pillar[0], r.pillar[1], 1, 1);
for (const [x, y] of [[2, 12], [39, 12], [2, 26], [3, 26], [10, 15], [31, 15], [8, 27], [37, 27], [7, 17]]) block(x, y, 1, 1);
block(2, 16, 2, 1);
block(5, 16, 2, 1);
block(33, 16, 4, 1);
block(33, 29, 2, 2);
block(5, 23, 3, 3);
block(12, 30, 1, 1);
for (const h of HANGOUTS) for (const [x, y] of fenceTiles(h)) if (!blocked.has(`${OX + x},${OY + y}`)) block(x, y, 1, 1);

const seats = ringSeats(blocked);
for (const [x, y, face] of [[2, 18, 'y-'], [4, 18, 'y-'], [6, 18, 'y-'], [3, 19, 'y-'], [34, 18, 'y-'], [36, 18, 'y-'], [32, 29, 'x+'], [35, 29, 'x-'], [33, 28, 'y+'], [34, 31, 'y-']]) {
  seats.push({ x: OX + x, y: OY + y, face, type: 'armchair', color: '#3a2428' });
}

const objects = [];
const add = (id, x, y, w, d, boxes, extra = {}) => objects.push({ id, x, y, w, d, boxes, ...extra });

add('castle-north', OX, OY, DW, 1, northWall());
add('castle-south', OX, OY + DH - 1, DW, 1, sideSpanSouth());
add('castle-west', OX, OY + 1, 1, DH - 2, sideWall(DH - 2, 'west'));
add('castle-east', OX + DW - 1, OY + 1, 1, DH - 2, sideWall(DH - 2, 'east'));
for (const w of roomWalls()) add(w.id, OX + w.x, OY + w.y, w.w, w.d, divider(w.w, w.d));
add('round-table', OX + TABLE_X, OY + TABLE_Y, TABLE_W, TABLE_D, [], { decor: 'round-table' });
add('castle-tree', OX + 5, OY + 23, 3, 3, centrepieceTree());
for (const [n, [x, y]] of [[2, 14], [38, 14], [2, 30], [38, 30]].entries()) {
  add(`castle-candle-${n}`, OX + x, OY + y, 1, 1, candle());
}
add('traitors-down', 9, 10, 2, 2, hatch(), { kind: 'portal', portal: 'down', label: 'Go down to the Christmas party', decor: 'traitors-hatch' });
add('traitors-up', OX + 17, OY + 33, 6, 2, stairBack(6, 2), { kind: 'portal', portal: 'up', label: 'Stairs up to Supreme Town' });
add('stair-torch-w', OX + 16, OY + 33, 1, 1, brazier());
add('stair-torch-e', OX + 23, OY + 33, 1, 1, brazier());
add('guess-panel', OX + 20, OY + 11, 1, 1, lectern(), { kind: 'host-panel', label: 'Start Guess Who', decor: 'guess-panel' });
for (const r of ROOMS) add(`pillar-${r.group}`, OX + r.pillar[0], OY + r.pillar[1], 1, 1, namePillar(), { kind: 'pillar', group: r.group, label: 'Clue givers: press E. Guesser: stay away!' });
add('castle-fireplace', OX + 2, OY + 26, 2, 1, fireplace());
add('armour-w', OX + 2, OY + 12, 1, 1, armour());
add('armour-e', OX + 39, OY + 12, 1, 1, armour());
add('brazier-w', OX + 10, OY + 15, 1, 1, brazier());
add('brazier-e', OX + 31, OY + 15, 1, 1, brazier());
add('castle-tree-2', OX + 8, OY + 27, 1, 1, tree());
add('castle-tree-3', OX + 37, OY + 27, 1, 1, tree());
add('hang-sofa-1', OX + 2, OY + 16, 2, 1, sofaDark());
add('hang-sofa-2', OX + 5, OY + 16, 2, 1, sofaDark());
add('hang-lamp', OX + 7, OY + 17, 1, 1, chandelier());
add('castle-bar', OX + 33, OY + 16, 4, 1, castleBar());
add('supper-table', OX + 33, OY + 29, 2, 2, supperTable());
for (const h of HANGOUTS) for (const [x, y] of fenceTiles(h)) {
  if (objects.some((o) => x >= o.x - OX && x < o.x - OX + o.w && y >= o.y - OY && y < o.y - OY + o.d)) continue;
  add(`fence-${h.id}-${x}-${y}`, OX + x, OY + y, 1, 1, picket());
}
add('mulled-wine', OX + 12, OY + 30, 1, 1, mulledStation(), { kind: 'pickup', item: 'wine', label: 'Grab a mulled wine' });
add('tinsel-corner', OX + 15, OY + 30, 2, 1, tinselRug(), { kind: 'tinsel', label: 'Tinsel', passable: true });
add('hall-lights', OX + 12, OY + 13, 16, 1, lightStrand(16), { passable: true });

for (const p of PRESENTS) add(`present-${p.id}`, p.x, p.y, 1, 1, cupboard(), { kind: 'cupboard', presentId: p.id });

add('maze-cane-w', 3, 43, 1, 1, cane());
add('maze-cane-e', 5, 43, 1, 1, cane());
rowRuns(maze.solid).forEach((run, n) => {
  add(`hedge-${n}`, MX + run.x, MY + run.y, run.w, 1, hedgeBoxes(run.w));
});
add('maze-decoy', MX + decoyLocal[0], MY + decoyLocal[1], 1, 1, fakePresent(), { kind: 'decoy', label: 'A present?' });

function sideSpanSouth() {
  const boxes = [B(0, 0, 0, DW, 1, 3.15, '#6a6158'), B(0, 0, 3.15, DW, 1, 0.1, '#3a342f')];
  boxes.push(...wreath(8.2, 0.08));
  for (const x of [6, 14, 26, 34]) boxes.push(...torch(x, 0.08));
  return boxes;
}

export const DECOY = { x: MX + decoyLocal[0], y: MY + decoyLocal[1] };
export const PORTALS = [
  { id: 'down', x: 9, y: 10, w: 2, d: 2, to: [OX + 19, OY + 32] },
  { id: 'up', x: OX + 17, y: OY + 33, w: 6, d: 2, to: [11, 12] },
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
  const room = ROOMS.find((r) => i >= r.x0 && i <= r.x1 && j >= r.y0 && j <= r.y1);
  return room ? room.group : 0;
}
// The gold ring on the floor. Anyone inside hears the others inside it, and
// nobody across the ring.
export const TABLE_RADIUS = 8;
export function tableCenter() {
  return { x: OX + TABLE_CX, y: OY + TABLE_CY };
}
// Standing room just outside the gold circle, for someone the host has marked out.
// They can see the table. They are not on a chair, and they are not inside the circle.
export const SPECTATOR_SPOTS = [
  { x: OX + 20, y: OY + 31, face: 'y-' },
  { x: OX + 11, y: OY + 22, face: 'x+' },
  { x: OX + 30, y: OY + 22, face: 'x-' },
];
export function inTableCircle(x, y) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  const c = tableCenter();
  return Math.hypot(x - c.x, y - c.y) <= TABLE_RADIUS;
}
export const HANGOUT_SPOTS = [
  { zone: 'traitors-sofas', x: OX + 4, y: OY + 18 },
  { zone: 'traitors-bar', x: OX + 35, y: OY + 18 },
  { zone: 'traitors-lunch', x: OX + 35, y: OY + 30 },
];
export const PILLARS = ROOMS.map((r) => ({ group: r.group, x: OX + r.pillar[0], y: OY + r.pillar[1] }));
export function nearPillar(x, y) {
  let group = 0, best = 2.4;
  for (const p of PILLARS) {
    const d = Math.hypot(x - (p.x + 0.5), y - (p.y + 0.5));
    if (d <= best) { best = d; group = p.group; }
  }
  return group;
}
// Shared-room id for the castle, or null when this tile is ordinary town.
// Guess Who rooms, the round-table circle, and the three hangouts are each
// their own room. The rest of the hall is one room.
export function traitorsZone(x, y) {
  if (!inDungeon(x, y)) return null;
  const g = guessGroup(x, y);
  if (g) return `traitors-g${g}`;
  if (inTableCircle(x, y)) return 'traitors-table';
  const i = Math.floor(x) - OX, j = Math.floor(y) - OY;
  const hang = hangoutAt(i, j);
  if (hang) return hang.id;
  return 'traitors';
}
export function wearingCloak(x, y) { return inDungeon(x, y); }

export function atRoundTable(x, y) {
  return inTableCircle(x, y);
}
export function isBesideTile(o, i, j) {
  const w = o.w ?? 1, d = o.d ?? 1;
  return i >= o.x - 1 && i <= o.x + w && j >= o.y - 1 && j <= o.y + d;
}
export function areaName(x, y) {
  const g = guessGroup(x, y);
  if (g) return `Guess Who, group ${g}`;
  if (inTableCircle(x, y)) return 'Round Table';
  const i = Math.floor(x) - OX, j = Math.floor(y) - OY;
  const hang = inDungeon(x, y) ? hangoutAt(i, j) : null;
  if (hang) return hang.name;
  if (inDungeon(x, y)) return "The Traitors' castle";
  if (inMazeTile(i, j)) return 'Present maze';
  if (inCorridorTile(i, j)) return 'Path to the present maze';
  return null;
}

export const PLAQUES = [
  ...ROOMS.map((r) => ({ text: `ROOM ${r.group}`, x: OX + r.x0 + 0.2, y: OY + 2.4, z: 2.15, h: 0.22, color: '#e6d0d0' })),
  { text: 'WHO AM I', x: OX + 16, y: OY + 10.2, z: 2.15, h: 0.32, color: '#e7c56a' },
  { text: 'MULLED WINE', x: OX + 12.1, y: OY + 30.15, z: 1.35, h: 0.16, color: '#f3e2a4' },
  { text: 'TINSEL', x: OX + 15.3, y: OY + 30.15, z: 0.55, h: 0.14, color: '#f3e2a4' },
  { text: 'STAIRS UP TO SUPREME TOWN  ↑', x: OX + 17.1, y: OY + 33.3, z: 2.35, h: 0.48, color: '#ffe2a0' },
];
