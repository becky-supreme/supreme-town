import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanSignal } from './signal-clean.js';

test('a call message keeps its generation and drops anything unexpected', () => {
  assert.deepEqual(cleanSignal({ bye: true, gen: 2, extra: 'no' }), { bye: true, gen: 2 });
  assert.deepEqual(cleanSignal({ restart: true, gen: 4 }), { restart: true, gen: 4 });
  assert.deepEqual(cleanSignal({ sdp: { type: 'offer', sdp: 'v=0' }, gen: 1 }).gen, 1);
  assert.equal(cleanSignal({ sdp: { type: 'offer', sdp: 'v=0' } }).gen, undefined);
  assert.equal(cleanSignal({ gen: -1, bye: true }).gen, undefined);
  assert.equal(cleanSignal({ ice: { candidate: 'x'.repeat(3000) } }), null);
  assert.equal(cleanSignal(null), null);
  const ice = cleanSignal({ ice: { candidate: 'candidate:1', sdpMid: '0', sdpMLineIndex: 0 }, gen: 7 });
  assert.equal(ice.gen, 7);
  assert.equal(ice.ice.candidate, 'candidate:1');
});
