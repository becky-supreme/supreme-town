// Decisions for a proximity call that do not touch the browser: when silence is
// a real stall, how loud a voice is, and how to describe the microphone.
// Whether to restart or rebuild the peer connection lives in media-health.js.

export const STUN_SERVERS = [{ urls: 'stun:stun.l.google.com:19302' }];

// Speech, not music. echoCancellation / noiseSuppression / autoGainControl once,
// mono when the browser can do it. sampleRate is left unset on purpose: forcing
// it makes some machines resample the mic and the voice goes robotic.
export const MIC_AUDIO = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
  channelCount: { ideal: 1 },
};

// A talking-head picture. ideal (never exact) so a camera that cannot do
// 640×360 still opens; the sender cap below is what keeps the bitrate down.
export const CAMERA_VIDEO = {
  width: { ideal: 640 },
  height: { ideal: 360 },
  frameRate: { ideal: 24 },
};

export const CAMERA_MAX_BITRATE = 450000;
// Text on a shared screen needs more bits than a talking-head camera.
// 2.5 Mbps is about one 1080p picture at 15 frames a second. A crowd still
// divides this, the same way the camera cap is divided.
export const SCREEN_MAX_BITRATE = 2500000;

// Up to 1080p at 15fps. ideal asks for that size; max stops a 4K desktop
// from being sent whole. A browser that refuses the cap is asked again
// with a plain video: true (see startShare).
export const SCREEN_VIDEO = {
  width: { ideal: 1920, max: 1920 },
  height: { ideal: 1080, max: 1080 },
  frameRate: { ideal: 15, max: 15 },
};

// Sharper text, not a moving face. Set before the track is given to a sender.
export function markScreenTrack(track) {
  if (track && track.kind === 'video') {
    try { track.contentHint = 'detail'; } catch { /* older browsers */ }
  }
  return track;
}

// Speech Opus. In-band FEC repairs loss, DTX stays quiet when nobody is talking,
// and the cap keeps a noisy room from flooding the link. ptime is left alone:
// forcing a tiny packet time is a common cause of choppy, robotic audio.
const VOICE_BITRATE = 48000;

export const LEAVE_GRACE_MS = 1500;

export function voiceLevel({ shared = false, same = false, distance = 0, radius = 0 } = {}) {
  if (shared) return same ? 1 : 0;
  const d = Number(distance);
  const r = Number(radius);
  if (!Number.isFinite(d) || !Number.isFinite(r) || r <= 0) return 0;
  if (d >= r + 0.8) return 0;
  const raw = 1 - (d - r * 0.35) / (r * 0.9);
  if (!Number.isFinite(raw)) return 0;
  return Math.max(0.08, Math.min(1, raw));
}

// The single connection state the recovery loop should look at. A "connected"
// peer connection with a "disconnected" ICE transport is not healthy.
export function linkState(connectionState, iceConnectionState) {
  const conn = connectionState || 'new';
  const ice = iceConnectionState || 'new';
  if (conn === 'failed' || ice === 'failed') return 'failed';
  if (conn === 'closed' || ice === 'closed') return 'closed';
  if (conn === 'disconnected' || ice === 'disconnected') return 'disconnected';
  const connUp = conn === 'connected' || conn === 'completed';
  const iceUp = ice === 'connected' || ice === 'completed';
  if (connUp && iceUp) return 'connected';
  if (conn === 'connecting' || ice === 'checking' || connUp || iceUp) return 'connecting';
  return 'new';
}

// How long to wait before trying the same recovery again, so a stuck state
// cannot restart the call on every timer tick.
export function nextRecoveryDelay(action, attempts = 0) {
  const n = Math.max(0, attempts | 0);
  if (action === 'wait') return 1000;
  if (action === 'restart') return Math.min(6000, 1200 * (n + 1));
  if (action === 'recreate') return Math.min(8000, 400 * (2 ** Math.min(n, 5)));
  return 0;
}

// Pause before the person who places calls opens a fresh one. Grows, then caps,
// and never becomes "give up until they reload".
export function retryDelayMs(recreates = 1) {
  const n = Math.max(1, recreates | 0);
  return Math.min(8000, 400 * (2 ** Math.min(n - 1, 5)));
}

// ICE can say "connected" while no packets are arriving (one-way audio).
// RTCP keeps the candidate-pair byte counters moving during ordinary silence,
// including when Opus DTX sends nothing, so a frozen counter is a dead path.
export function mediaHealAction({
  connectionState = 'new',
  pairBytesReceived = 0,
  pairBytesSent = 0,
  lastPairReceived = 0,
  lastPairSent = 0,
  stalledForMs = 0,
  attempts = 0,
} = {}) {
  if (connectionState !== 'connected' && connectionState !== 'completed') return 'none';
  const recv = Number(pairBytesReceived) || 0;
  const sent = Number(pairBytesSent) || 0;
  const prevRecv = Number(lastPairReceived) || 0;
  const prevSent = Number(lastPairSent) || 0;
  if (recv > prevRecv) return 'none';
  const sentMoved = sent > prevSent;
  const giveUp = (attempts || 0) >= 2 ? 'recreate' : 'restart';
  // We are still sending, and not even RTCP is coming back.
  if (sentMoved && stalledForMs >= 6000) return giveUp;
  // Neither direction has moved, but this call had already sent something.
  if (!sentMoved && stalledForMs >= 8000 && sent > 0 && prevSent > 0) return giveUp;
  return 'none';
}

// Perfect negotiation. The larger id is polite and rolls back; the smaller id
// ignores the colliding offer and keeps the one it already sent.
export function glareAction({ polite = false, makingOffer = false, signalingState = 'stable', descriptionType = 'offer' } = {}) {
  if (descriptionType !== 'offer') return 'accept';
  const collision = !!makingOffer || signalingState !== 'stable';
  if (!collision) return 'accept';
  return polite ? 'rollback' : 'ignore';
}

// Missing generation is an older client: still accept it. A number from a
// previous peer connection is stale and must not be applied.
export function signalCurrent(peerGen, messageGen) {
  if (messageGen == null) return true;
  const g = Number(messageGen);
  const p = Number(peerGen);
  return Number.isInteger(g) && Number.isInteger(p) && g === p;
}

export function offerGeneration(peerGen, messageGen) {
  if (messageGen == null) return 'current';
  const g = Number(messageGen);
  if (!Number.isInteger(g) || g < 0) return 'stale';
  if (peerGen == null) return 'fresh';
  const p = Number(peerGen);
  if (g === p) return 'current';
  if (g > p) return 'newer';
  return 'stale';
}

// Standing on the border of earshot used to hang up and redial every tick.
export function proximityHold({ inRange = false, outsideForMs = 0, graceMs = LEAVE_GRACE_MS } = {}) {
  if (inRange) return 'stay';
  return outsideForMs >= graceMs ? 'leave' : 'stay';
}

const ICE_URL = /^(stun|stuns|turn|turns):/i;

export function sanitizeIceServers(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const s of list) {
    if (!s || typeof s !== 'object') continue;
    const raw = Array.isArray(s.urls) ? s.urls : [s.urls];
    const urls = raw.map((u) => String(u || '').trim()).filter((u) => ICE_URL.test(u) && u.length < 300);
    if (!urls.length) continue;
    const item = { urls: urls.length === 1 ? urls[0] : urls };
    if (typeof s.username === 'string' && s.username && s.username.length < 512) item.username = s.username;
    if (typeof s.credential === 'string' && s.credential && s.credential.length < 2048) item.credential = s.credential;
    out.push(item);
    if (out.length >= 8) break;
  }
  return out;
}

export function tuneVoiceSdp(sdp) {
  if (typeof sdp !== 'string' || !sdp) return sdp;
  const nl = sdp.includes('\r\n') ? '\r\n' : '\n';
  const lines = sdp.split(nl);
  const opus = new Set();
  for (const line of lines) {
    const m = /^a=rtpmap:(\d+)\s+opus\/48000/i.exec(line);
    if (m) opus.add(m[1]);
  }
  return lines.map((line) => {
    const m = /^a=fmtp:(\d+)\s+(.*)$/.exec(line);
    if (!m || !opus.has(m[1])) return line;
    const have = new Set(m[2].split(';').map((s) => s.trim().split('=')[0]).filter(Boolean));
    const add = [];
    if (!have.has('useinbandfec')) add.push('useinbandfec=1');
    if (!have.has('usedtx')) add.push('usedtx=1');
    if (!have.has('maxaveragebitrate')) add.push(`maxaveragebitrate=${VOICE_BITRATE}`);
    if (!have.has('stereo')) add.push('stereo=0');
    if (!have.has('sprop-stereo')) add.push('sprop-stereo=0');
    if (!add.length) return line;
    return `a=fmtp:${m[1]} ${m[2]};${add.join(';')}`;
  }).join(nl);
}

// How hard to push a camera or a shared screen on one peer connection.
// More people means more encoders (this is a mesh), so the picture gets
// smaller instead of one weak link dropping frames entirely.
export function videoEncode({ peers = 1, screen = false } = {}) {
  const n = Math.max(1, peers | 0);
  const scale = n >= 6 ? 2 : n >= 3 ? 1.5 : 1;
  const base = screen ? SCREEN_MAX_BITRATE : CAMERA_MAX_BITRATE;
  return {
    maxBitrate: Math.round(base / scale),
    scaleResolutionDownBy: scale,
    degradationPreference: screen ? 'maintain-resolution' : 'maintain-framerate',
    maxFramerate: screen ? 15 : 24,
  };
}

// A connected call can still have a dead picture: audio and RTCP keep the
// candidate-pair counters moving, so the audio stall check never fires.
// 'renegotiate' puts the current camera back into the offer. Then ICE restart,
// then a new peer connection. A local offer nobody answered is rebuilt: the
// other side still has the old call, and rolling back would cross with a late
// answer for the same attempt.
export function videoHealAction({
  connectionState = 'new',
  signalingState = 'stable',
  offerPendingMs = 0,
  sending = false,
  expecting = false,
  outboundMoved = true,
  inboundMoved = true,
  stalledForMs = 0,
  attempts = 0,
} = {}) {
  if (connectionState !== 'connected' && connectionState !== 'completed') return 'none';
  if ((signalingState === 'have-local-offer' || signalingState === 'have-local-pranswer') && offerPendingMs >= 8000) {
    return 'recreate';
  }
  const outboundStuck = !!sending && outboundMoved === false && stalledForMs >= 6000;
  const inboundStuck = !!expecting && inboundMoved === false && stalledForMs >= 6000;
  if (!outboundStuck && !inboundStuck) return 'none';
  const n = attempts | 0;
  if (n <= 0) return 'renegotiate';
  if (n === 1) return 'restart';
  return 'recreate';
}

// One video counter (frames out, frames decoded). The first sample only
// remembers the value. A later sample that has not grown, while we are
// actually sending or expecting a picture, is a stall once stallMs has passed.
export function counterStalled({ active = false, value = 0, last = null, since = 0, now = 0, stallMs = 6000 } = {}) {
  const current = Number(value) || 0;
  if (!active) return { stalled: false, last: current, since: 0 };
  if (last == null || current > last) return { stalled: false, last: current, since: now };
  const started = since || now;
  return { stalled: now - started >= stallMs, last, since: started };
}

const RECOVERY_RANK = { none: 0, wait: 0, renegotiate: 1, restart: 2, recreate: 3 };

export function strongerRecovery(a, b) {
  const left = RECOVERY_RANK[a] || 0;
  const right = RECOVERY_RANK[b] || 0;
  if (right > left) return b || 'none';
  return a || 'none';
}

// The face to show in the tile. A live picture wins, including one that is
// not on the same stream as the voice. The screen is left out when its id
// is known. A voice with no picture is only a fallback for the stream list.
export function pickFaceStream(streams, screenId) {
  const list = [...(streams || [])].filter((s) => s && s.id !== screenId);
  const live = (s, kind) => s[`get${kind}Tracks`]?.().some((t) => t && t.readyState !== 'ended');
  return list.find((s) => live(s, 'Video') && live(s, 'Audio'))
    || list.find((s) => live(s, 'Video'))
    || list.find((s) => live(s, 'Audio'))
    || null;
}

// The camera track itself. `loose` is a track that arrived with no stream
// (ontrack with an empty streams list, which is what replaceTrack produces
// when the sender was never given a stream).
export function pickCameraTrack(streams, { screenId = null, loose = [] } = {}) {
  const list = [...(streams || [])].filter((s) => s && (!screenId || s.id !== screenId));
  const seen = new Set();
  const found = [];
  const add = (t) => {
    if (!t || t.kind === 'audio' || t.readyState === 'ended') return;
    const key = t.id || t;
    if (seen.has(key)) return;
    seen.add(key);
    found.push(t);
  };
  const liveVideo = (s) => (s.getVideoTracks?.() || []).some((t) => t && t.readyState !== 'ended');
  const liveAudio = (s) => (s.getAudioTracks?.() || []).some((t) => t && t.readyState !== 'ended');
  const ranked = [...list].sort((a, b) => {
    const score = (s) => (liveVideo(s) ? 2 : 0) + (liveVideo(s) && liveAudio(s) ? 1 : 0);
    return score(b) - score(a);
  });
  for (const s of ranked) for (const t of s.getVideoTracks?.() || []) add(t);
  for (const t of loose || []) add(t);
  return found.find((t) => t.muted === false) || found[0] || null;
}

// Video m-lines are always camera, then screen. Index 0 is the face.
export function slotForVideoIndex(index) {
  return (index | 0) > 0 ? 'screen' : 'camera';
}
