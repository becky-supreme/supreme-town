import test from 'node:test';
import assert from 'node:assert/strict';
import { iceAction } from './media-health.js';
import {
  CAMERA_MAX_BITRATE, CAMERA_VIDEO, SCREEN_MAX_BITRATE, SCREEN_VIDEO, counterStalled, glareAction, linkState, markScreenTrack, mediaHealAction, nextRecoveryDelay,
  offerGeneration, pickCameraTrack, pickFaceStream, proximityHold, retryDelayMs,
  sanitizeIceServers, signalCurrent, slotForVideoIndex, strongerRecovery, tuneVoiceSdp,
  videoEncode, videoHealAction, voiceLevel,
} from './call-health.js';
import { SIGNAL_SLACK, spatiallyNear } from './world.js';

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

test('the face stream is a live picture, and the screen is left out of the tile', () => {
  const screen = { id: 'screen', getAudioTracks: () => [], getVideoTracks: () => [{ id: 'sv', kind: 'video', readyState: 'live' }] };
  const voice = {
    id: 'voice',
    getAudioTracks: () => [{ id: 'a', kind: 'audio', readyState: 'live' }],
    getVideoTracks: () => [{ id: 'old', kind: 'video', readyState: 'ended' }],
  };
  const camera = {
    id: 'cam',
    getAudioTracks: () => [],
    getVideoTracks: () => [{ id: 'cv', kind: 'video', readyState: 'live', muted: false }],
  };
  assert.equal(pickFaceStream([screen, voice], 'screen'), voice);
  assert.equal(pickFaceStream([screen, voice, camera], 'screen'), camera);
  assert.equal(pickFaceStream([screen], 'screen'), null);
  assert.equal(pickCameraTrack([screen, voice, camera], { screenId: 'screen' }).id, 'cv');
  const loose = { id: 'loose', kind: 'video', readyState: 'live', muted: true };
  assert.equal(pickCameraTrack([voice], { screenId: 'screen', loose: [loose] }).id, 'loose');
  assert.equal(pickCameraTrack([screen], { screenId: 'screen' }), null);
  const audible = { id: 'heard', kind: 'video', readyState: 'live', muted: false };
  assert.equal(pickCameraTrack([], { loose: [loose, audible] }).id, 'heard');
});

test('the camera is the first video m-line and the screen is the second', () => {
  assert.equal(slotForVideoIndex(0), 'camera');
  assert.equal(slotForVideoIndex(1), 'screen');
  assert.equal(slotForVideoIndex(-1), 'camera');
});

test('a frozen picture is renegotiated, then restarted, then rebuilt', () => {
  const stuck = {
    connectionState: 'connected', sending: true, expecting: false,
    outboundMoved: false, inboundMoved: true, stalledForMs: 6000, attempts: 0,
  };
  assert.equal(videoHealAction(stuck), 'renegotiate');
  assert.equal(videoHealAction({ ...stuck, attempts: 1 }), 'restart');
  assert.equal(videoHealAction({ ...stuck, attempts: 2 }), 'recreate');
  assert.equal(videoHealAction({ ...stuck, outboundMoved: true }), 'none');
  assert.equal(videoHealAction({ ...stuck, stalledForMs: 5999 }), 'none');
  assert.equal(videoHealAction({ ...stuck, sending: false, expecting: false }), 'none');
  assert.equal(videoHealAction({
    connectionState: 'connected', sending: false, expecting: true,
    outboundMoved: true, inboundMoved: false, stalledForMs: 6000, attempts: 0,
  }), 'renegotiate');
  assert.equal(videoHealAction({
    connectionState: 'connected', signalingState: 'have-local-offer', offerPendingMs: 8000,
  }), 'recreate');
  assert.equal(videoHealAction({
    connectionState: 'connected', signalingState: 'have-local-offer', offerPendingMs: 7999,
    sending: false,
  }), 'none');
  assert.equal(videoHealAction({ ...stuck, connectionState: 'disconnected' }), 'none');
  assert.equal(strongerRecovery('none', 'renegotiate'), 'renegotiate');
  assert.equal(strongerRecovery('restart', 'renegotiate'), 'restart');
  assert.equal(strongerRecovery('recreate', 'restart'), 'recreate');
});

test('a video counter is a stall only after it has stopped growing', () => {
  const first = counterStalled({ active: true, value: 0, last: null, now: 1000 });
  assert.equal(first.stalled, false);
  const growing = counterStalled({ active: true, value: 5, last: 4, since: 1000, now: 9000 });
  assert.equal(growing.stalled, false);
  const frozen = counterStalled({ active: true, value: 4, last: 4, since: 1000, now: 7000 });
  assert.equal(frozen.stalled, true);
  assert.equal(counterStalled({ active: false, value: 0, last: 0, since: 0, now: 9000 }).stalled, false);
});

test('camera capture asks for a modest picture and senders scale it down for a crowd', () => {
  assert.equal(CAMERA_VIDEO.width.ideal, 640);
  assert.equal(CAMERA_VIDEO.height.ideal, 360);
  assert.equal(CAMERA_VIDEO.frameRate.ideal, 24);
  assert.equal(CAMERA_VIDEO.width.exact, undefined);
  const one = videoEncode({ peers: 1 });
  const crowd = videoEncode({ peers: 6 });
  assert.equal(one.scaleResolutionDownBy, 1);
  assert.equal(one.degradationPreference, 'maintain-framerate');
  assert.equal(one.maxFramerate, 24);
  assert.equal(CAMERA_MAX_BITRATE, 450000);
  assert.equal(one.maxBitrate, 450000);
  assert.equal(videoEncode({ peers: 3 }).scaleResolutionDownBy, 1.5);
  assert.equal(videoEncode({ peers: 3 }).maxBitrate, 300000);
  assert.equal(videoEncode({ peers: 3 }).degradationPreference, 'maintain-framerate');
  assert.ok(crowd.scaleResolutionDownBy > one.scaleResolutionDownBy);
  assert.ok(crowd.maxBitrate < one.maxBitrate);
  assert.equal(crowd.maxFramerate, 24);
  const screen = videoEncode({ peers: 1, screen: true });
  assert.equal(screen.degradationPreference, 'maintain-resolution');
  assert.equal(SCREEN_MAX_BITRATE, 2500000);
  assert.equal(screen.maxBitrate, 2500000);
  assert.equal(screen.maxFramerate, 15);
  assert.equal(screen.scaleResolutionDownBy, 1);
  assert.ok(screen.maxBitrate > one.maxBitrate);
  const screenCrowd = videoEncode({ peers: 6, screen: true });
  assert.equal(screenCrowd.degradationPreference, 'maintain-resolution');
  assert.equal(screenCrowd.maxFramerate, 15);
  assert.ok(screenCrowd.maxBitrate < screen.maxBitrate);
  assert.ok(screenCrowd.maxBitrate > crowd.maxBitrate);
  assert.equal(SCREEN_VIDEO.width.ideal, 1920);
  assert.equal(SCREEN_VIDEO.width.max, 1920);
  assert.equal(SCREEN_VIDEO.height.ideal, 1080);
  assert.equal(SCREEN_VIDEO.height.max, 1080);
  assert.equal(SCREEN_VIDEO.frameRate.ideal, 15);
  assert.equal(SCREEN_VIDEO.frameRate.max, 15);
  assert.equal(SCREEN_VIDEO.width.exact, undefined);
  const detail = { kind: 'video', contentHint: '' };
  markScreenTrack(detail);
  assert.equal(detail.contentHint, 'detail');
  const older = { kind: 'video' };
  Object.defineProperty(older, 'contentHint', { set() { throw new Error('unsupported'); } });
  assert.equal(markScreenTrack(older), older);
  assert.equal(markScreenTrack({ kind: 'audio' }).contentHint, undefined);
});

test('call signals are still relayed a step past where the call itself hangs up', () => {
  assert.ok(SIGNAL_SLACK >= 4);
  const a = { x: 0, y: 0 };
  const b = { x: 0, y: 8 };
  assert.equal(spatiallyNear(a, b, 2), false);
  assert.equal(spatiallyNear(a, b, SIGNAL_SLACK), true);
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
