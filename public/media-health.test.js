import test from 'node:test';
import assert from 'node:assert/strict';
import { deviceStillPresent, deviceWarning, iceAction, isMediaDenied, isShareCancelled, lossFromTrack, shouldReplaceDevice } from './media-health.js';

test('a dead track is a lost mic or camera, and a mute is not', () => {
  assert.equal(lossFromTrack({ kind: 'audio', readyState: 'ended' }), 'mic');
  assert.equal(lossFromTrack({ kind: 'video', readyState: 'ended' }), 'camera');
  assert.equal(lossFromTrack({ kind: 'audio', readyState: 'live' }), null);
  assert.equal(lossFromTrack(null), null);
});

test('a device is gone only when the browser listed devices and left it out', () => {
  const devices = [{ kind: 'audioinput', deviceId: 'mic-a' }, { kind: 'audioinput', deviceId: 'mic-b' }];
  assert.equal(deviceStillPresent('mic-a', devices), true);
  assert.equal(deviceStillPresent('mic-gone', devices), false);
  assert.equal(deviceStillPresent('', devices), true);
  assert.equal(deviceStillPresent('mic-a', []), true);
});

test('the warning says what disconnected and that a click reconnects it', () => {
  assert.equal(deviceWarning({ micDown: true }), 'Your microphone disconnected, click to reconnect.');
  assert.equal(deviceWarning({ camDown: true }), 'Your camera disconnected, click to reconnect.');
  assert.equal(deviceWarning({ micDown: true, camDown: true }), 'Your microphone and camera disconnected, click to reconnect.');
  assert.equal(deviceWarning({ micDown: true, cause: 'unavailable' }), 'Your microphone is unavailable, click to reconnect.');
  assert.equal(deviceWarning({}), '');
});

test('a failed call restarts, then rebuilds itself instead of staying down', () => {
  assert.equal(iceAction('disconnected', 0, 0), 'wait');
  assert.equal(iceAction('disconnected', 1999, 0), 'wait');
  assert.equal(iceAction('disconnected', 2000, 0), 'restart');
  assert.equal(iceAction('failed', 0, 0), 'restart');
  assert.equal(iceAction('failed', 0, 2), 'restart');
  assert.equal(iceAction('failed', 0, 3), 'recreate');
  assert.equal(iceAction('new', 11999, 0), 'wait');
  assert.equal(iceAction('checking', 12000, 1), 'restart');
  assert.equal(iceAction('closed', 0, 0), 'recreate');
  assert.equal(iceAction('connected', 0, 3), 'none');
});

test('a refused camera prompt is not the same as a camera that cannot do the size we asked', () => {
  assert.equal(isMediaDenied({ name: 'NotAllowedError' }), true);
  assert.equal(isMediaDenied({ name: 'SecurityError' }), true);
  assert.equal(isMediaDenied({ name: 'OverconstrainedError' }), false);
  assert.equal(isMediaDenied(null), false);
});

test('closing the screen picker is not a reason to ask again', () => {
  assert.equal(isShareCancelled({ name: 'NotAllowedError' }), true);
  assert.equal(isShareCancelled({ name: 'AbortError' }), true);
  assert.equal(isShareCancelled({ name: 'OverconstrainedError' }), false);
  assert.equal(isShareCancelled(null), false);
});

test('a microphone is replaced only after it has been missing twice', () => {
  assert.equal(shouldReplaceDevice({ gone: true, strikes: 1 }), false);
  assert.equal(shouldReplaceDevice({ gone: true, strikes: 2 }), true);
  assert.equal(shouldReplaceDevice({ gone: true, strikes: 3, inFlight: true }), false);
  assert.equal(shouldReplaceDevice({ gone: false, strikes: 4 }), false);
});
