// What to do when a microphone, camera, or call drops. Kept free of the browser
// so it can be tested, and so the town can warn someone instead of going quiet.

// A track the browser has given up on. A muted track is not lost: muting is a
// choice, and operating systems mute tracks for a moment without unplugging them.
export function lossFromTrack(track) {
  if (!track || track.readyState !== 'ended') return null;
  if (track.kind === 'audio') return 'mic';
  if (track.kind === 'video') return 'camera';
  return null;
}

// True when we should keep using this device. An empty id means the browser
// didn't name it (often before permission), and an empty list means we couldn't
// ask, so neither is treated as "it vanished".
export function deviceStillPresent(deviceId, devices) {
  if (!deviceId) return true;
  if (!Array.isArray(devices) || !devices.length) return true;
  return devices.some((d) => d && d.deviceId === deviceId);
}

// The line shown on the warning the person can click.
// cause 'disconnected' is a device that was working and then went away.
// cause 'unavailable' is a microphone we never managed to open.
export function deviceWarning({ micDown = false, camDown = false, cause = 'disconnected' } = {}) {
  const unavailable = cause === 'unavailable';
  if (micDown && camDown) {
    return unavailable
      ? 'Your microphone and camera are unavailable, click to reconnect.'
      : 'Your microphone and camera disconnected, click to reconnect.';
  }
  if (micDown) {
    return unavailable
      ? 'Your microphone is unavailable, click to reconnect.'
      : 'Your microphone disconnected, click to reconnect.';
  }
  if (camDown) {
    return unavailable
      ? 'Your camera is unavailable, click to reconnect.'
      : 'Your camera disconnected, click to reconnect.';
  }
  return '';
}

// What a failed or stuck call should do.
// 'wait' — a short blip, look again shortly.
// 'restart' — ICE restart on the same peer connection.
// 'recreate' — that restart did not bring media back; throw the peer connection
// away and open a new one. This never means "stay silent until they reload".
// 'closed' is already dead. 'new' / 'checking' / 'connecting' that never finish
// (no answer, or ICE with nowhere to go) are stuck too.
export function iceAction(state, downForMs = 0, attempts = 0) {
  if (state === 'connected' || state === 'completed') return 'none';
  if (state === 'closed') return 'recreate';
  const establishing = state === 'new' || state === 'checking' || state === 'connecting';
  const stuck = state === 'failed'
    || (state === 'disconnected' && downForMs >= 2000)
    || (establishing && downForMs >= 12000);
  if (!stuck) return (state === 'disconnected' || establishing) ? 'wait' : 'none';
  return (attempts || 0) >= 3 ? 'recreate' : 'restart';
}

// The person refused the prompt, or the page is not allowed to ask. A camera
// the browser cannot open at the size we asked for is a different error and
// should be tried again with a simpler request.
export function isMediaDenied(err) {
  const name = err?.name || '';
  return name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError';
}

// The screen picker was closed or blocked. A size the browser will not capture
// (OverconstrainedError) is not a cancel: the town asks again with a plain request.
export function isShareCancelled(err) {
  return isMediaDenied(err) || err?.name === 'AbortError';
}

// A devicechange event often fires twice, and the device list can omit the
// current microphone for one of those checks. Replacing the mic on the first
// miss restarts echo cancellation and is a common cause of a robotic voice.
export function shouldReplaceDevice({ gone = false, strikes = 0, inFlight = false } = {}) {
  if (inFlight || !gone) return false;
  return (strikes | 0) >= 2;
}
