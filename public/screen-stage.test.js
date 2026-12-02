import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createScreenSession, createScreenStage, restoreLabel, screenControlLabels, shareLabel,
} from './screen-stage.js';

const nikki = { id: 'n', trackId: 't1', name: 'Nikki', at: 1 };
const sam = { id: 's', trackId: 't2', name: 'Sam', at: 2 };

test('a remote share opens large, and the newest one is the one on stage', () => {
  const session = createScreenSession();
  const first = session.sync([nikki]);
  assert.equal(first.mode, 'large');
  assert.equal(first.activeId, 'n');
  assert.equal(shareLabel(first.active.name), "Nikki's screen");
  const both = session.sync([nikki, sam]);
  assert.equal(both.mode, 'large');
  assert.equal(both.activeId, 's');
  assert.deepEqual(both.tabs.map((t) => t.id), ['s', 'n']);
  assert.equal(both.tabs[0].selected, true);
  assert.equal(both.tabs[1].selected, false);
});

test('shrink and hide are remembered until a new share starts', () => {
  const session = createScreenSession();
  session.sync([nikki]);
  session.choose('mini');
  const held = session.sync([{ ...nikki, name: 'Nikki' }]);
  assert.equal(held.mode, 'mini');
  assert.equal(held.activeId, 'n');
  session.choose('hidden');
  const hidden = session.sync([nikki]);
  assert.equal(hidden.mode, 'hidden');
  assert.equal(hidden.count, 1);
  assert.equal(hidden.active.name, 'Nikki');
  const again = session.sync([nikki, sam]);
  assert.equal(again.mode, 'large');
  assert.equal(again.activeId, 's');
  assert.equal(again.count, 2);
});

test('the same share coming back stays as the viewer left it', () => {
  const session = createScreenSession();
  session.sync([nikki]);
  session.choose('hidden');
  assert.equal(session.sync([]).mode, 'hidden');
  assert.equal(session.sync([]).count, 0);
  const back = session.sync([nikki]);
  assert.equal(back.mode, 'hidden');
  assert.equal(back.activeId, 'n');
  const replaced = session.sync([{ ...nikki, trackId: 't9', at: 9 }]);
  assert.equal(replaced.mode, 'large');
  assert.equal(replaced.active.trackId, 't9');
});

test('tabs switch shares without changing a shrunk view, and the next share fills in', () => {
  const session = createScreenSession();
  session.sync([nikki, sam]);
  session.choose('mini');
  session.select('n');
  const picked = session.sync([nikki, sam]);
  assert.equal(picked.mode, 'mini');
  assert.equal(picked.activeId, 'n');
  const left = session.sync([sam]);
  assert.equal(left.activeId, 's');
  assert.equal(left.mode, 'mini');
});

test('choosing a hidden share shows it large again', () => {
  const session = createScreenSession();
  session.sync([nikki, sam]);
  session.choose('hidden');
  session.select('n');
  const shown = session.sync([nikki, sam]);
  assert.equal(shown.mode, 'large');
  assert.equal(shown.activeId, 'n');
});

test('viewer controls name the size, full screen, and a local hide', () => {
  const large = screenControlLabels({ mode: 'large' });
  assert.equal(large.size, 'Shrink');
  assert.match(large.sizeTitle, /map/i);
  assert.equal(large.full, 'Full screen');
  assert.match(large.fullTitle, /Esc/);
  assert.equal(large.hide, 'Hide');
  assert.match(large.hideTitle, /keep sharing/i);
  const mini = screenControlLabels({ mode: 'mini', fullscreen: true });
  assert.equal(mini.size, 'Enlarge');
  assert.equal(mini.full, 'Exit full screen');
  assert.equal(restoreLabel(['Nikki']), "Show Nikki's screen");
  assert.equal(restoreLabel(['Nikki', 'Sam']), 'Show shared screens (2)');
  assert.equal(restoreLabel([]), 'Show shared screen');
});

test('the stage is inert where there is no page to draw on', () => {
  const stage = createScreenStage({ append() {} });
  assert.equal(stage.upsert('n', { track: { id: 't', readyState: 'live' }, name: 'Nikki' }), false);
  stage.remove('n');
  stage.setLocal({ getVideoTracks: () => [] });
  stage.choose('mini');
  assert.equal(stage.mode(), '');
  assert.equal(stage.videoEl(), null);
});
