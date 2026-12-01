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

// The face to show in the tile. Prefer the stream that actually carries a
// voice, so a screen (or a video-only stream that arrived first) cannot
// become the only thing we try to listen to.
export function pickFaceStream(streams, screenId) {
  const list = [...(streams || [])].filter((s) => s && s.id !== screenId);
  const live = (s, kind) => s[`get${kind}Tracks`]?.().some((t) => t && t.readyState !== 'ended');
  return list.find((s) => live(s, 'Audio')) || list.find((s) => live(s, 'Video')) || null;
}
