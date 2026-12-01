import test from 'node:test';
import assert from 'node:assert/strict';
import { iceAction } from './media-health.js';
import {
  glareAction, linkState, mediaHealAction, nextRecoveryDelay, offerGeneration,
  pickFaceStream, proximityHold, retryDelayMs, sanitizeIceServers, signalCurrent,
  tuneVoiceSdp, voiceLevel,
} from './call-health.js';

test('connection state follows whichever side is worse', () => {
  assert.equal(linkState('connected', 'connected'), 'connected');
  assert.equal(linkState('completed', 'completed'), 'connected');
  assert.equal(linkState('connected', 'disconnected'), 'disconnected');
  assert.equal(linkState('failed', 'connected'), 'failed');
  assert.equal(linkState('connecting', 'checking'), 'connecting');
  assert.equal(linkState('new', 'new'), 'new');
  assert.equal(linkState('closed', 'connected'), 'closed');
});

test('recovery waits, restarts, then builds a new connection, and never gives up', () => {
  assert.equal(iceAction('disconnected', 0, 0), 'wait');
  assert.equal(iceAction('failed', 0, 0), 'restart');
  assert.equal(iceAction('failed', 0, 3), 'recreate');
  assert.equal(iceAction('connecting', 12000, 3), 'recreate');
  assert.equal(iceAction('connected', 99999, 9), 'none');
  assert.ok(nextRecoveryDelay('restart', 0) < nextRecoveryDelay('restart', 2));
  assert.ok(retryDelayMs(1) < retryDelayMs(4));
  assert.ok(retryDelayMs(20) <= 8000);
});

test('a connected call with no returning packets is healed, and silence is not', () => {
  // One-way: we are still sending, nothing comes back.
  assert.equal(mediaHealAction({
    connectionState: 'connected', pairBytesReceived: 0, pairBytesSent: 200,
    lastPairReceived: 0, lastPairSent: 10, stalledForMs: 6000, attempts: 0,
  }), 'restart');
  assert.equal(mediaHealAction({
    connectionState: 'connected', pairBytesReceived: 0, pairBytesSent: 400,
    lastPairReceived: 0, lastPairSent: 200, stalledForMs: 6000, attempts: 2,
  }), 'recreate');
  // Bytes moving: someone is getting through, including quiet DTX comfort.
  assert.equal(mediaHealAction({
    connectionState: 'connected', pairBytesReceived: 50, pairBytesSent: 50,
    lastPairReceived: 40, lastPairSent: 40, stalledForMs: 0, attempts: 0,
  }), 'none');
  // Both directions quiet, but not for long enough to call the path dead.
  assert.equal(mediaHealAction({
    connectionState: 'connected', pairBytesReceived: 10, pairBytesSent: 10,
    lastPairReceived: 10, lastPairSent: 10, stalledForMs: 3000, attempts: 0,
  }), 'none');
  // Not even connected: the ICE state machine handles that, not this one.
  assert.equal(mediaHealAction({
    connectionState: 'disconnected', pairBytesReceived: 0, pairBytesSent: 100,
    lastPairReceived: 0, lastPairSent: 0, stalledForMs: 9000, attempts: 0,
  }), 'none');
});

test('the polite peer rolls back when offers cross', () => {
  assert.equal(glareAction({ polite: true, makingOffer: true, signalingState: 'have-local-offer' }), 'rollback');
  assert.equal(glareAction({ polite: false, makingOffer: true, signalingState: 'have-local-offer' }), 'ignore');
  assert.equal(glareAction({ polite: false, makingOffer: false, signalingState: 'stable' }), 'accept');
  assert.equal(glareAction({ polite: true, descriptionType: 'answer', makingOffer: true }), 'accept');
});

test('a message from a replaced connection is ignored', () => {
  assert.equal(signalCurrent(3, 3), true);
  assert.equal(signalCurrent(3, 2), false);
  assert.equal(signalCurrent(3, null), true);
  assert.equal(offerGeneration(3, 3), 'current');
  assert.equal(offerGeneration(3, 4), 'newer');
  assert.equal(offerGeneration(3, 1), 'stale');
  assert.equal(offerGeneration(null, 1), 'fresh');
});

test('standing on the edge of earshot does not hang up immediately', () => {
  assert.equal(proximityHold({ inRange: true, outsideForMs: 5000 }), 'stay');
  assert.equal(proximityHold({ inRange: false, outsideForMs: 400 }), 'stay');
  assert.equal(proximityHold({ inRange: false, outsideForMs: 1500 }), 'leave');
});

test('voice level stays between 0 and 1, and never becomes NaN', () => {
  assert.equal(voiceLevel({ shared: true, same: true }), 1);
  assert.equal(voiceLevel({ shared: true, same: false }), 0);
  assert.equal(voiceLevel({ distance: 0, radius: 4.5 }), 1);
  assert.equal(voiceLevel({ distance: 100, radius: 4.5 }), 0);
  assert.equal(voiceLevel({ distance: 0, radius: 0 }), 0);
  assert.equal(voiceLevel({ distance: NaN, radius: 4.5 }), 0);
  assert.equal(voiceLevel({ distance: 0, radius: NaN }), 0);
  const mid = voiceLevel({ distance: 2, radius: 4.5 });
  assert.ok(mid > 0 && mid <= 1);
});

test('voice opus asks for FEC, DTX and a speech bitrate without touching ptime', () => {
  const sdp = [
    'v=0',
    'm=audio 9 UDP/TLS/RTP/SAVPF 111',
    'a=rtpmap:111 opus/48000/2',
    'a=fmtp:111 minptime=10;useinbandfec=1',
    '',
  ].join('\r\n');
  const once = tuneVoiceSdp(sdp);
  const opus = once.split('\r\n').find((l) => l.startsWith('a=fmtp:111'));
  assert.match(opus, /useinbandfec=1/);
  assert.match(opus, /usedtx=1/);
  assert.match(opus, /maxaveragebitrate=48000/);
  assert.match(opus, /stereo=0/);
  assert.match(opus, /minptime=10/);
  assert.equal(tuneVoiceSdp(once), once);
  assert.equal(tuneVoiceSdp(''), '');
});

test('the face stream is the one carrying a voice, not the screen', () => {
  const screen = { id: 'screen', getAudioTracks: () => [], getVideoTracks: () => [{ readyState: 'live' }] };
  const voice = {
    id: 'voice',
    getAudioTracks: () => [{ readyState: 'live' }],
    getVideoTracks: () => [{ readyState: 'ended' }],
  };
  assert.equal(pickFaceStream([screen, voice], 'screen'), voice);
  assert.equal(pickFaceStream([screen, voice], null).id, 'voice');
  assert.equal(pickFaceStream([screen], 'screen'), null);
});

test('ice servers are reduced to stun and turn entries', () => {
  const clean = sanitizeIceServers([
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: ['turn:example.com:3478', 'javascript:alert(1)'], username: 'u', credential: 'c' },
    { urls: 'http://example.com' },
    null,
  ]);
  assert.equal(clean.length, 2);
  assert.equal(clean[1].urls, 'turn:example.com:3478');
  assert.equal(clean[1].username, 'u');
  assert.equal(clean[1].credential, 'c');
});
