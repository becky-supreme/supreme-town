// Proximity audio, video and screen sharing. Browsers call each other directly;
// the server only passes the set-up messages along. Of any two people, the one
// with the smaller id places the call. Either side may renegotiate later
// (a new microphone, a shared screen). If both try at once, the larger id
// rolls back and the smaller id keeps its offer.
import { zoneOf, isShared, hearRadius } from './world.js';
import { iceAction } from './media-health.js';
import {
  LEAVE_GRACE_MS, STUN_SERVERS, counterStalled, glareAction, linkState, mediaHealAction, nextRecoveryDelay,
  offerGeneration, pickCameraTrack, proximityHold, retryDelayMs, sanitizeIceServers,
  signalCurrent, slotForVideoIndex, strongerRecovery, tuneVoiceSdp, videoEncode, videoHealAction, voiceLevel,
} from './call-health.js';

const VOICE_BITRATE = 48000;

export function createRTC({ send, container, screens, onStatus, onVideo } = {}) {
  const peers = new Map(); // id -> peer
  const inbound = new Map(); // id -> promise chain, so signals cannot pass each other
  const retryAfter = new Map(); // id -> timestamp, so a fresh call waits out its backoff
  const trouble = new Map(); // id -> { gen, recreates, healthySince } survives a rebuild
  let local = null; // mic and camera
  let screen = null; // a shared screen, if we are sharing one
  let iceServers = STUN_SERVERS.map((s) => ({ ...s }));
  let selfId = '';
  let hintOn = false;
  let videoHintOn = false;
  const sleepers = new Set();

  function currentIce() {
    const clean = sanitizeIceServers(iceServers);
    return (clean.length ? clean : STUN_SERVERS).map((s) => ({ ...s }));
  }
  function hasTurn(list) {
    return list.some((s) => {
      const urls = Array.isArray(s.urls) ? s.urls : [s.urls];
      return urls.some((u) => /^turns?:/i.test(String(u || '')));
    });
  }

  function setIceServers(list) {
    const clean = sanitizeIceServers(list);
    if (!clean.length) return;
    const before = hasTurn(iceServers);
    iceServers = clean;
    if (hasTurn(clean) && !before) {
      for (const [id, peer] of [...peers]) {
        const state = linkState(peer.pc.connectionState, peer.pc.iceConnectionState);
        if (state === 'failed' || state === 'disconnected') void recover(id, peer, 'recreate');
      }
    }
  }

  function nextGen(id) {
    const t = trouble.get(id) || { gen: 0, recreates: 0 };
    t.gen = (t.gen || 0) + 1;
    trouble.set(id, t);
    return t.gen;
  }
  function adoptGen(id, gen) {
    const t = trouble.get(id) || { gen: 0, recreates: 0 };
    t.gen = gen;
    trouble.set(id, t);
  }
  function noteRecreate(id) {
    const t = trouble.get(id) || { gen: 0, recreates: 0 };
    t.recreates = (t.recreates || 0) + 1;
    t.healthySince = 0;
    trouble.set(id, t);
    return t;
  }
  function noteHealthy(id) {
    const t = trouble.get(id);
    if (!t?.recreates) return;
    if (!t.healthySince) t.healthySince = Date.now();
    else if (Date.now() - t.healthySince > 10000) t.recreates = 0;
  }

  function liveOf(stream, kind) {
    return stream?.getTracks().find((t) => t.kind === kind && t.readyState === 'live') || null;
  }

  function wake(el) {
    if (!el?.srcObject || typeof el.play !== 'function' || !el.paused) return;
    const pending = el.play();
    if (pending?.then) pending.then(() => sleepers.delete(el), () => sleepers.add(el));
  }
  function unlock() {
    for (const el of [...sleepers]) wake(el);
    for (const peer of peers.values()) {
      wake(peer.audio);
      wake(peer.video);
      wake(peer.screenEl?.querySelector('video'));
    }
  }

  function makeTile(id) {
    const tile = document.createElement('div');
    tile.className = 'tile';
    tile.dataset.id = id;
    const video = document.createElement('video');
    video.autoplay = true;
    video.playsInline = true;
    video.muted = true; // sound is played on its own element, so hiding this tile cannot silence anyone
    const badge = document.createElement('div');
    badge.className = 'initial';
    const name = document.createElement('span');
    name.className = 'nm';
    tile.append(video, badge, name);
    container.append(tile);
    const audio = document.createElement('audio');
    audio.autoplay = true;
    audio.playsInline = true;
    audio.dataset.voice = id;
    audio.style.cssText = 'position:fixed;width:0;height:0;opacity:0;pointer-events:none';
    document.body.append(audio);
    return { tile, video, audio };
  }

  function noteRemoteAudio(peer, track) {
    const mark = () => { if (track.readyState === 'ended') peer.remoteMicDown = true; };
    track.addEventListener('ended', mark);
    track.addEventListener('unmute', () => { if (track.readyState === 'live') peer.remoteMicDown = false; });
    mark();
  }

  function linkOf(peer) {
    return linkState(peer.pc.connectionState, peer.pc.iceConnectionState);
  }
  // The call itself is in trouble (ICE, or an offer that is not about the camera).
  function peerUnstable(peer) {
    const state = linkOf(peer);
    if (peer.audioTrouble) return true;
    if (peer.recovering && !peer.videoTrouble) return true;
    if (state === 'failed' || state === 'disconnected') return true;
    if ((state === 'connecting' || state === 'new') && peer.downSince && Date.now() - peer.downSince > 2500) return true;
    return false;
  }
  function peerNeedsHint(peer) {
    return peerUnstable(peer) || !!peer.videoTrouble;
  }
  function refreshHint() {
    let audio = false;
    let video = false;
    for (const peer of peers.values()) {
      if (peer.videoTrouble) video = true;
      if (peerUnstable(peer)) audio = true;
    }
    if (audio !== hintOn) {
      hintOn = audio;
      try { onStatus?.(audio); } catch { /* the hint is optional */ }
    }
    if (video !== videoHintOn) {
      videoHintOn = video;
      try { onVideo?.(video); } catch { /* the hint is optional */ }
    }
  }

  function enqueuePeer(peer, fn) {
    const prev = peer.op || Promise.resolve();
    const job = prev.then(fn, fn);
    peer.op = job.then(() => {}, () => {});
    return job;
  }

  function open(id, initiator, myId, gen) {
    if (initiator && (retryAfter.get(id) || 0) > Date.now()) return null;
    const mine = myId || selfId;
    if (peers.has(id)) drop(id);
    const pc = new RTCPeerConnection({ iceServers: currentIce() });
    const { tile, video, audio } = makeTile(id);
    const peer = {
      pc, tile, video, audio, streams: new Map(), looseAudio: [], screenEl: null, queue: [], ready: false,
      initiator, polite: mine > id, senders: { audio: null, video: null, screen: null },
      restartAttempts: 0, recoverTimer: null, negotiateTimer: null, recovering: false, negotiating: false,
      downSince: 0, outsideSince: 0, remoteMicDown: false, remoteScreenId: null, remoteName: '',
      gen: 0, wantNegotiate: false, wantIceRestart: false, makingOffer: false, offerFailures: 0,
      lastActionAt: 0, lastPairRecv: null, lastPairSent: null, stallSince: 0, statRecv: 0, statSent: 0,
      statVidDec: 0, statVidSent: 0, statVidIn: 0, statVidOut: 0,
      tunedAudio: false, tunedVideo: {}, op: Promise.resolve(),
      remoteCamera: [], remoteScreenTracks: [], looseVideo: [],
      expectVideo: false, videoAttempts: 0, videoTrouble: false, audioTrouble: false,
      offerSince: 0, vidFlows: {}, videoHealthySince: 0,
    };
    peers.set(id, peer);
    if (initiator) peer.gen = nextGen(id);
    else if (gen != null) { peer.gen = gen; adoptGen(id, gen); }
    pc.onicecandidate = (e) => { if (e.candidate && peers.get(id) === peer) send(id, { ice: e.candidate, gen: peer.gen }); };
    pc.ontrack = (e) => {
      if (peers.get(id) !== peer) return;
      for (const s of e.streams || []) peer.streams.set(s.id, s);
      if (e.track) {
        noteWatched(peer, e.track);
        if (e.track.kind === 'audio' && !(e.streams || []).length) peer.looseAudio.push(e.track);
        if (e.track.kind === 'video') rememberVideo(peer, e.track, e.transceiver, e.streams);
      }
      syncAudio(peer);
      refreshVideo(peer);
    };
    pc.onsignalingstatechange = () => {
      if (peers.get(id) === peer && peer.pc.signalingState === 'stable' && peer.wantNegotiate && !peer.negotiating) {
        queueMicrotask(() => { if (peers.get(id) === peer) void enqueuePeer(peer, () => negotiateNow(id, peer)); });
      }
    };
    const kick = () => considerConnection(id, peer);
    pc.onconnectionstatechange = () => { tile.dataset.state = pc.connectionState; kick(); };
    pc.oniceconnectionstatechange = kick;
    if (initiator) void enqueuePeer(peer, () => startOffer(id, peer));
    refreshHint();
    return peer;
  }

  function noteWatched(peer, track) {
    if (!track || track.__hqRemote) return;
    track.__hqRemote = true;
    const fix = () => {
      if (peers.get(peer.tile.dataset.id) !== peer) return;
      syncAudio(peer);
      refreshVideo(peer);
    };
    track.addEventListener('ended', fix);
    track.addEventListener('mute', fix);
    track.addEventListener('unmute', fix);
    if (track.kind === 'audio') noteRemoteAudio(peer, track);
  }

  function rememberVideo(peer, track, transceiver, streams) {
    const videos = peer.pc.getTransceivers().filter((t) => (t.receiver?.track?.kind || t.sender?.track?.kind) === 'video');
    const idx = transceiver ? videos.indexOf(transceiver) : -1;
    const onScreen = !!(peer.remoteScreenId && [...(streams || [])].some((s) => s && s.id === peer.remoteScreenId));
    const slot = idx >= 0 ? slotForVideoIndex(idx) : (onScreen ? 'screen' : 'camera');
    const list = slot === 'screen' ? peer.remoteScreenTracks : peer.remoteCamera;
    if (!list.includes(track)) list.push(track);
    if (slot === 'camera' && !(streams || []).length && !peer.looseVideo.includes(track)) peer.looseVideo.push(track);
  }

  function drop(id, { forget = false } = {}) {
    const peer = peers.get(id);
    if (!peer) {
      if (forget) trouble.delete(id);
      return;
    }
    peers.delete(id);
    clearTimeout(peer.recoverTimer);
    clearTimeout(peer.negotiateTimer);
    try { peer.pc.close(); } catch { /* already closed */ }
    peer.video.srcObject = null;
    peer.audio.srcObject = null;
    peer.audio.remove();
    sleepers.delete(peer.audio);
    peer.tile.remove();
    peer.screenEl?.remove();
    if (forget) trouble.delete(id);
    refreshHint();
  }

  function arm(peer, id, ms) {
    if (peer.recoverTimer) return;
    peer.recoverTimer = setTimeout(() => {
      peer.recoverTimer = null;
      if (peers.get(id) === peer) considerConnection(id, peer);
    }, ms);
  }
  function armNegotiate(peer, id) {
    if (peer.negotiateTimer) return;
    peer.negotiateTimer = setTimeout(() => {
      peer.negotiateTimer = null;
      if (peers.get(id) === peer && peer.wantNegotiate) void enqueuePeer(peer, () => negotiateNow(id, peer));
    }, 400);
  }

  function considerConnection(id, peer) {
    if (peers.get(id) !== peer) return;
    const state = linkState(peer.pc.connectionState, peer.pc.iceConnectionState);
    peer.tile.classList.toggle('reconnecting', peerNeedsHint(peer));
    if (state === 'connected') {
      clearTimeout(peer.recoverTimer);
      peer.recoverTimer = null;
      peer.restartAttempts = 0;
      peer.downSince = 0;
      peer.recovering = false;
      noteHealthy(id);
      refreshHint();
      void enqueuePeer(peer, () => tuneSender(peer));
      return;
    }
    if (!peer.downSince) peer.downSince = Date.now();
    const action = iceAction(state, Date.now() - peer.downSince, peer.restartAttempts);
    refreshHint();
    if (action === 'none') return;
    if (action === 'wait') { arm(peer, id, nextRecoveryDelay('wait', peer.restartAttempts)); return; }
    if (peer.recovering) return;
    const delay = nextRecoveryDelay(action, peer.restartAttempts);
    if (peer.lastActionAt && Date.now() - peer.lastActionAt < delay) {
      arm(peer, id, delay - (Date.now() - peer.lastActionAt));
      return;
    }
    void recover(id, peer, action);
  }

  // ICE restart keeps the same call. Rebuilding it is the step after that, with
  // a pause so the two browsers don't fight, and it keeps trying on its own.
  function recover(id, peer, action, why) {
    if (peers.get(id) !== peer || peer.recovering) return;
    if (action !== 'restart' && action !== 'recreate' && action !== 'renegotiate') return;
    return enqueuePeer(peer, () => doRecover(id, peer, action, why));
  }
  async function doRecover(id, peer, action, why) {
    if (peers.get(id) !== peer || peer.recovering) return;
    if (peer.lastActionAt && Date.now() - peer.lastActionAt < 500) return;
    peer.recovering = true;
    peer.lastActionAt = Date.now();
    peer.tile.classList.toggle('reconnecting', true);
    refreshHint();
    try {
      if (action === 'renegotiate') {
        if (peer.pc.signalingState === 'closed' || peer.pc.connectionState === 'closed') { recreate(id, peer); return; }
        if (peer.pc.signalingState !== 'stable') { peer.wantNegotiate = true; armNegotiate(peer, id); return; }
        if (why === 'video') peer.videoAttempts = (peer.videoAttempts || 0) + 1;
        peer.videoTrouble = why === 'video' || peer.videoTrouble;
        await attachLocal(peer);
        await negotiateNow(id, peer);
        return;
      }
      if (action === 'recreate' || peer.pc.connectionState === 'closed' || peer.pc.signalingState === 'closed') {
        if (why === 'video') peer.videoAttempts = (peer.videoAttempts || 0) + 1;
        recreate(id, peer);
        return;
      }
      if (why === 'video') peer.videoAttempts = (peer.videoAttempts || 0) + 1;
      peer.restartAttempts = (peer.restartAttempts || 0) + 1;
      if (!peer.initiator) { send(id, { restart: true, gen: peer.gen }); return; }
      peer.wantIceRestart = true;
      peer.wantNegotiate = true;
      if (peer.negotiating) { armNegotiate(peer, id); return; }
      await negotiateNow(id, peer);
    } catch (err) {
      console.warn('call reconnect failed', err);
      if (peers.get(id) === peer) recreate(id, peer);
    } finally {
      if (peers.get(id) === peer) {
        peer.recovering = false;
        arm(peer, id, 1500);
      }
      refreshHint();
    }
  }
  function recreate(id, peer) {
    const t = noteRecreate(id);
    send(id, { bye: true, gen: peer.gen });
    retryAfter.set(id, Date.now() + retryDelayMs(t.recreates));
    drop(id);
  }

  async function startOffer(id, peer) {
    // Camera, then screen, before any track is added, so every peer maps the
    // same m-line to the face. A screen that was already on used to take the
    // first video m-line and the other person put their camera on it.
    ensureSendSlots(peer);
    await attachLocal(peer);
    if (peers.get(id) !== peer) return;
    try {
      const ok = await sendOffer(id, peer, false);
      if (!ok && peers.get(id) === peer) throw new Error('offer not sent');
    } catch (err) {
      console.warn('offer failed', err);
      if (peers.get(id) !== peer) return;
      retryAfter.set(id, Date.now() + retryDelayMs(1));
      drop(id);
    }
  }

  async function sendOffer(id, peer, iceRestart) {
    if (peers.get(id) !== peer) return false;
    if (peer.pc.signalingState !== 'stable') {
      peer.wantNegotiate = true;
      if (iceRestart) peer.wantIceRestart = true;
      return false;
    }
    peer.makingOffer = true;
    try {
      if (iceRestart && typeof peer.pc.restartIce === 'function') {
        try { peer.pc.restartIce(); } catch { /* createOffer repeats the request */ }
      }
      const offer = await peer.pc.createOffer(iceRestart ? { iceRestart: true } : undefined);
      if (peers.get(id) !== peer) return false;
      await peer.pc.setLocalDescription({ type: 'offer', sdp: tuneVoiceSdp(offer.sdp) });
      if (peers.get(id) !== peer) return false;
      send(id, { sdp: peer.pc.localDescription, gen: peer.gen });
      peer.offerFailures = 0;
      return true;
    } finally {
      if (peers.get(id) === peer) peer.makingOffer = false;
    }
  }

  async function negotiateNow(id, peer) {
    if (peers.get(id) !== peer) return;
    if (peer.negotiating) { peer.wantNegotiate = true; return; }
    peer.negotiating = true;
    const iceRestart = !!peer.wantIceRestart;
    peer.wantNegotiate = false;
    peer.wantIceRestart = false;
    try {
      const sent = await sendOffer(id, peer, iceRestart);
      if (!sent && peers.get(id) === peer) {
        peer.wantNegotiate = true;
        if (iceRestart) peer.wantIceRestart = true;
        armNegotiate(peer, id);
      }
    } catch (err) {
      console.warn('renegotiation failed', err);
      if (peers.get(id) !== peer) return;
      peer.offerFailures = (peer.offerFailures || 0) + 1;
      if (peer.offerFailures >= 3) recreate(id, peer);
      else { peer.wantNegotiate = true; if (iceRestart) peer.wantIceRestart = true; armNegotiate(peer, id); }
    } finally {
      if (peers.get(id) === peer) peer.negotiating = false;
    }
  }

  function ensureSendSlots(peer) {
    if (peer.pc.remoteDescription || peer.pc.localDescription) { claimSlots(peer); return; }
    if (!peer.senders.audio) peer.senders.audio = peer.pc.addTransceiver('audio', { direction: 'recvonly' }).sender;
    if (!peer.senders.video) peer.senders.video = peer.pc.addTransceiver('video', { direction: 'recvonly' }).sender;
    if (!peer.senders.screen) peer.senders.screen = peer.pc.addTransceiver('video', { direction: 'recvonly' }).sender;
  }
  function claimSlots(peer) {
    const all = peer.pc.getTransceivers();
    const audio = all.find((t) => (t.receiver?.track?.kind || t.sender?.track?.kind) === 'audio');
    const videos = all.filter((t) => (t.receiver?.track?.kind || t.sender?.track?.kind) === 'video');
    if (!peer.senders.audio && audio) peer.senders.audio = audio.sender;
    if (!peer.senders.video && videos[0]) peer.senders.video = videos[0].sender;
    if (!peer.senders.screen && videos[1]) peer.senders.screen = videos[1].sender;
  }

  function attachStream(sender, track, stream, trackChanged) {
    if (!track || !stream || typeof sender.setStreams !== 'function') return;
    try {
      if (typeof sender.getStreams === 'function') {
        const have = sender.getStreams() || [];
        if (have.includes(stream)) return;
        sender.setStreams(stream);
        return;
      }
    } catch { /* try once more below when the track itself changed */ }
    if (!trackChanged) return;
    try { sender.setStreams(stream); } catch { /* the receiver still has the track from ontrack */ }
  }

  // True when the other browser has to be told. Swapping a live mic for another
  // live mic does not: replaceTrack carries it without a new offer. A new offer
  // for every mic recovery is what used to drop the audio. A camera needs the
  // stream id as well, or the other browser fires ontrack with no stream and
  // the tile has nothing to show.
  async function ensureSlot(peer, slot, track, stream) {
    if (track?.kind === 'video') {
      try { track.contentHint = slot === 'screen' ? 'detail' : 'motion'; } catch { /* older browsers */ }
    }
    const sender = peer.senders[slot];
    if (sender) {
      const hadLive = !!(sender.track && sender.track.readyState === 'live');
      const hasLive = !!(track && track.readyState === 'live');
      const same = (sender.track || null) === (track || null);
      const trans = peer.pc.getTransceivers().find((t) => t.sender === sender);
      let directionChanged = false;
      const setDirection = (dir) => {
        if (!trans || trans.direction === dir) return;
        try { trans.direction = dir; directionChanged = true; } catch { /* the offer may not allow it yet */ }
      };
      if (!same) {
        await sender.replaceTrack(track || null);
        if (track) peer.tunedVideo[slot] = '';
      }
      if (track && trans && (trans.direction === 'recvonly' || trans.direction === 'inactive')) setDirection('sendrecv');
      else if (!track && trans && trans.direction === 'sendrecv') setDirection('recvonly');
      attachStream(sender, track, stream, !same);
      if (!peer.pc.localDescription && !peer.pc.remoteDescription) return false;
      return directionChanged || (!same && hadLive !== hasLive);
    }
    if (!track) return false;
    const used = new Set(Object.values(peer.senders).filter(Boolean));
    const free = peer.pc.getTransceivers().find((t) => !used.has(t.sender) && (t.receiver?.track?.kind || t.sender?.track?.kind) === track.kind && !t.sender.track);
    if (free && (peer.pc.remoteDescription || peer.pc.localDescription)) {
      if (free.direction === 'recvonly' || free.direction === 'inactive') {
        try { free.direction = 'sendrecv'; } catch { /* negotiated on the next offer */ }
      }
      await free.sender.replaceTrack(track);
      attachStream(free.sender, track, stream, true);
      peer.senders[slot] = free.sender;
      return true;
    }
    peer.senders[slot] = stream ? peer.pc.addTrack(track, stream) : peer.pc.addTrack(track);
    return !!(peer.pc.localDescription || peer.pc.remoteDescription);
  }

  async function attachLocal(peer) {
    await ensureSlot(peer, 'audio', liveOf(local, 'audio'), local);
    await ensureSlot(peer, 'video', liveOf(local, 'video'), local);
    await ensureSlot(peer, 'screen', liveOf(screen, 'video'), screen);
  }
  async function pushLocal(id, peer) {
    const changed = [
      await ensureSlot(peer, 'audio', liveOf(local, 'audio'), local),
      await ensureSlot(peer, 'video', liveOf(local, 'video'), local),
      await ensureSlot(peer, 'screen', liveOf(screen, 'video'), screen),
    ];
    if (peers.get(id) !== peer || !changed.some(Boolean)) {
      await tuneSender(peer);
      return;
    }
    if (peer.pc.signalingState === 'stable' && peer.pc.localDescription) await negotiateNow(id, peer);
    else if (peer.pc.localDescription || peer.pc.remoteDescription) {
      peer.wantNegotiate = true;
      armNegotiate(peer, id);
    }
    await tuneSender(peer);
  }

  async function tuneOne(peer, sender, slot, screenSlot) {
    if (!sender?.track) return;
    const enc = videoEncode({ peers: Math.max(1, peers.size), screen: screenSlot });
    const key = `${enc.maxBitrate}:${enc.scaleResolutionDownBy}:${enc.degradationPreference}`;
    if (peer.tunedVideo[slot] === key) return;
    try {
      const params = sender.getParameters();
      if (!params.encodings?.length) params.encodings = [{}];
      params.encodings[0].maxBitrate = enc.maxBitrate;
      params.encodings[0].scaleResolutionDownBy = enc.scaleResolutionDownBy;
      if (!screenSlot) params.encodings[0].maxFramerate = 24;
      params.degradationPreference = enc.degradationPreference;
      await sender.setParameters(params);
      peer.tunedVideo[slot] = key;
    } catch { /* the capture size still bounds it */ }
  }
  async function tuneSender(peer) {
    const sender = peer.senders?.audio;
    if (sender?.track && !peer.tunedAudio) {
      try {
        const params = sender.getParameters();
        if (!params.encodings?.length) params.encodings = [{}];
        params.encodings[0].maxBitrate = VOICE_BITRATE;
        await sender.setParameters(params);
        peer.tunedAudio = true;
      } catch { /* the SDP cap still applies */ }
    }
    const state = linkOf(peer);
    if (state !== 'connected') return;
    await tuneOne(peer, peer.senders?.video, 'video', false);
    await tuneOne(peer, peer.senders?.screen, 'screen', true);
  }

  async function flushIce(peer) {
    const queued = peer.queue.splice(0);
    for (const c of queued) {
      try { await peer.pc.addIceCandidate(c); } catch { /* a candidate from the previous attempt */ }
    }
  }

  async function acceptOffer(from, peer, sdp) {
    peer.ready = false;
    await peer.pc.setRemoteDescription(sdp);
    if (peers.get(from) !== peer) return;
    peer.ready = true;
    await flushIce(peer);
    claimSlots(peer);
    await attachLocal(peer);
    if (peers.get(from) !== peer) return;
    const answer = await peer.pc.createAnswer();
    if (peers.get(from) !== peer) return;
    await peer.pc.setLocalDescription({ type: 'answer', sdp: tuneVoiceSdp(answer.sdp) });
    if (peers.get(from) !== peer) return;
    send(from, { sdp: peer.pc.localDescription, gen: peer.gen });
  }

  function allowed(me, other) {
    return !!(me && other && !me.meeting && !other.meeting && inRange(me, other, 0.8));
  }

  async function dispatch(from, data, me, players) {
    if (!data) return;
    if (me?.id) selfId = me.id;
    const existing = peers.get(from);
    if (data.bye) {
      if (existing && signalCurrent(existing.gen, data.gen)) drop(from, { forget: true });
      return;
    }
    if (data.restart) {
      if (existing?.initiator && signalCurrent(existing.gen, data.gen)) await recover(from, existing, 'restart');
      return;
    }
    if (data.sdp?.type === 'offer') {
      const other = players.get(from);
      const genState = existing ? offerGeneration(existing.gen, data.gen) : 'fresh';
      if (genState === 'stale') return;
      if (!allowed(me, other)) {
        if (existing) { send(from, { bye: true, gen: existing.gen }); drop(from, { forget: true }); }
        else send(from, { bye: true, gen: data.gen });
        return;
      }
      // A brand new call is placed by the smaller id. A higher generation is
      // that same person rebuilding it, which replaces whatever we were on.
      let peer = existing;
      if (!peer || genState === 'newer') {
        if (!(from < me.id)) { send(from, { bye: true, gen: data.gen }); if (peer) drop(from); return; }
        peer = open(from, false, me.id, Number.isInteger(data.gen) ? data.gen : undefined);
      }
      if (!peer) return;
      const glare = glareAction({
        polite: peer.polite, makingOffer: peer.makingOffer,
        signalingState: peer.pc.signalingState, descriptionType: 'offer',
      });
      if (glare === 'ignore') return;
      await enqueuePeer(peer, async () => {
        if (peers.get(from) !== peer) return;
        const glareNow = glareAction({
          polite: peer.polite, makingOffer: peer.makingOffer,
          signalingState: peer.pc.signalingState, descriptionType: 'offer',
        });
        if (glareNow === 'ignore') return;
        if (glareNow === 'rollback') {
          try { await peer.pc.setLocalDescription({ type: 'rollback' }); } catch { /* already rolled back */ }
        }
        try { await acceptOffer(from, peer, data.sdp); }
        catch (err) {
          console.warn('call update failed', err);
          if (peers.get(from) === peer) { send(from, { bye: true, gen: peer.gen }); drop(from); }
        }
      });
      return;
    }
    const peer = peers.get(from);
    if (!peer || !signalCurrent(peer.gen, data.gen)) return;
    await enqueuePeer(peer, async () => {
      if (peers.get(from) !== peer) return;
      if (data.sdp?.type === 'answer') {
        if (peer.pc.signalingState !== 'have-local-offer') return;
        await peer.pc.setRemoteDescription(data.sdp);
        peer.ready = true;
        await flushIce(peer);
      } else if (data.ice) {
        if (peer.ready) { try { await peer.pc.addIceCandidate(data.ice); } catch { /* stale */ } }
        else peer.queue.push(data.ice);
      }
    });
  }

  function handleSignal(from, data, me, players) {
    const prev = inbound.get(from) || Promise.resolve();
    // A peer connection that was closed mid-answer can leave its promise
    // pending. The next offer has to be allowed through anyway, or that
    // person never sees the camera.
    const job = Promise.race([
      prev.then(() => {}, () => {}),
      new Promise((resolve) => setTimeout(resolve, 8000)),
    ]).then(() => dispatch(from, data, me, players));
    inbound.set(from, job.then(() => {}, () => {}));
    return job;
  }

  function voiceTracks(peer) {
    const tracks = [];
    const seen = new Set();
    const add = (t) => {
      if (!t || t.kind !== 'audio' || t.readyState === 'ended' || seen.has(t.id)) return;
      seen.add(t.id);
      tracks.push(t);
    };
    for (const s of peer.streams.values()) {
      if (peer.remoteScreenId && s.id === peer.remoteScreenId) continue;
      for (const t of s.getAudioTracks()) add(t);
    }
    for (const t of peer.looseAudio) add(t);
    return tracks.length ? [tracks[tracks.length - 1]] : [];
  }
  function newestLive(list) {
    const live = (list || []).filter((t) => t && t.readyState !== 'ended');
    return live.find((t) => t.muted === false) || live[live.length - 1] || null;
  }
  function pruneTracks(list) {
    return (list || []).filter((t) => t && t.readyState !== 'ended');
  }
  function absorbStreams(peer) {
    const known = new Set([...(peer.remoteCamera || []), ...(peer.remoteScreenTracks || [])]);
    for (const s of peer.streams.values()) {
      const slot = peer.remoteScreenId && s.id === peer.remoteScreenId ? peer.remoteScreenTracks : peer.remoteCamera;
      for (const t of s.getVideoTracks?.() || []) {
        if (t && !known.has(t)) { slot.push(t); known.add(t); noteWatched(peer, t); }
      }
    }
    for (const t of peer.looseVideo || []) {
      if (t && !known.has(t)) { peer.remoteCamera.push(t); known.add(t); }
    }
    if (peer.remoteScreenId) {
      for (let i = peer.remoteCamera.length - 1; i >= 0; i--) {
        const t = peer.remoteCamera[i];
        const onScreen = [...peer.streams.values()].some((s) => s.id === peer.remoteScreenId && s.getVideoTracks?.().includes(t));
        if (!onScreen) continue;
        peer.remoteCamera.splice(i, 1);
        if (!peer.remoteScreenTracks.includes(t)) peer.remoteScreenTracks.push(t);
      }
    }
    peer.remoteCamera = pruneTracks(peer.remoteCamera);
    peer.remoteScreenTracks = pruneTracks(peer.remoteScreenTracks);
  }
  function bindVideo(el, track) {
    if (!el) return;
    const showing = el.srcObject?.getVideoTracks?.()[0] || null;
    if (showing !== (track || null)) el.srcObject = track ? new MediaStream([track]) : null;
    if (track) wake(el);
  }
  function cameraTrackFor(peer) {
    absorbStreams(peer);
    const direct = newestLive(peer.remoteCamera);
    if (direct) return direct;
    return pickCameraTrack(peer.streams.values(), { screenId: peer.remoteScreenId, loose: peer.looseVideo });
  }
  function refreshVideo(peer) {
    const track = cameraTrackFor(peer);
    bindVideo(peer.video, track);
    const screenTrack = newestLive(peer.remoteScreenTracks);
    showScreen(peer, screenTrack);
    return track;
  }
  function syncAudio(peer) {
    const tracks = voiceTracks(peer);
    const prev = peer.audio.srcObject?.getAudioTracks?.() || [];
    const same = prev.length === tracks.length && tracks.every((t, i) => prev[i] === t);
    if (!same) peer.audio.srcObject = tracks.length ? new MediaStream(tracks) : null;
    wake(peer.audio);
  }

  function reach(me, other) {
    const za = zoneOf(me.x, me.y), zb = zoneOf(other.x, other.y);
    if (isShared(za) || isShared(zb)) return { shared: true, same: za === zb };
    return { shared: false, radius: Math.min(hearRadius(za), hearRadius(zb)), d: Math.hypot(me.x - other.x, me.y - other.y) };
  }
  function volumeFor(me, other) {
    const r = reach(me, other);
    if (r.shared) return voiceLevel({ shared: true, same: r.same });
    return voiceLevel({ distance: r.d, radius: r.radius });
  }
  function inRange(me, other, slack = 0) {
    const r = reach(me, other);
    if (r.shared) return r.same;
    return Number.isFinite(r.d) && r.d <= r.radius + slack;
  }
  function considerLeave(id, peer, stay) {
    if (!peer) return;
    if (stay) { peer.outsideSince = 0; return; }
    if (!peer.outsideSince) peer.outsideSince = Date.now();
    if (proximityHold({ inRange: false, outsideForMs: Date.now() - peer.outsideSince, graceMs: LEAVE_GRACE_MS }) === 'leave') {
      send(id, { bye: true, gen: peer.gen });
      drop(id, { forget: true });
    }
  }

  function showScreen(peer, track) {
    const live = track && track.readyState !== 'ended' ? track : null;
    if (!live) { peer.screenEl?.remove(); peer.screenEl = null; return; }
    if (!peer.screenEl) {
      const el = document.createElement('div');
      el.className = 'screen';
      const video = document.createElement('video');
      video.autoplay = true; video.playsInline = true; video.muted = true;
      const label = document.createElement('span');
      label.className = 'nm';
      el.append(video, label);
      el.title = 'Click to make bigger or smaller';
      el.onclick = () => el.classList.toggle('big');
      screens.append(el);
      peer.screenEl = el;
    }
    bindVideo(peer.screenEl.querySelector('video'), live);
    peer.screenEl.querySelector('.nm').textContent = `${peer.remoteName || 'Someone'}'s screen`;
  }

  function update(me, players) {
    if (!me) return;
    selfId = me.id;
    for (const id of [...peers.keys()]) {
      const other = players.get(id);
      if (!other || me.meeting || other.meeting) {
        const peer = peers.get(id);
        send(id, { bye: true, gen: peer?.gen });
        drop(id, { forget: true });
      }
    }
    if (me.meeting) { refreshHint(); return; }
    for (const other of players.values()) {
      if (other.id === me.id || other.meeting) continue;
      const has = peers.has(other.id);
      if (me.id < other.id) {
        const want = inRange(me, other, has ? 0.8 : 0);
        if (want && !has) open(other.id, true, me.id);
        else if (has) considerLeave(other.id, peers.get(other.id), want);
      } else if (has) {
        considerLeave(other.id, peers.get(other.id), inRange(me, other, 2));
      }
      const peer = peers.get(other.id);
      if (!peer) continue;
      peer.remoteScreenId = other.screen || null;
      peer.remoteName = other.name || '';
      peer.expectVideo = !!other.hasCam;
      const level = volumeFor(me, other);
      if (peer.audio.volume !== level) {
        try { peer.audio.volume = level; } catch { /* a bad value must not stop the other calls */ }
      }
      wake(peer.audio);
      const liveAudio = voiceTracks(peer).length > 0;
      if (liveAudio && !other.micDown) peer.remoteMicDown = false;
      const face = cameraTrackFor(peer);
      peer.tile.classList.toggle('camoff', !!other.camOff);
      peer.tile.classList.toggle('notrack', !face);
      refreshVideo(peer);
      peer.tile.classList.toggle('muted', !!other.muted && !other.micDown);
      peer.tile.classList.toggle('nomic', !!other.micDown || !!peer.remoteMicDown);
      peer.tile.classList.toggle('reconnecting', peerNeedsHint(peer));
      peer.tile.querySelector('.nm').textContent = other.name;
      peer.tile.querySelector('.initial').textContent = (other.name || '?')[0].toUpperCase();
      peer.tile.querySelector('.initial').style.background = other.look?.shirt || '#555';
      const crowd = Math.max(1, peers.size);
      const videoKey = videoEncode({ peers: crowd });
      const screenKey = videoEncode({ peers: crowd, screen: true });
      const videoTuned = `${videoKey.maxBitrate}:${videoKey.scaleResolutionDownBy}:${videoKey.degradationPreference}`;
      const screenTuned = `${screenKey.maxBitrate}:${screenKey.scaleResolutionDownBy}:${screenKey.degradationPreference}`;
      const needVideo = peer.senders.video?.track && peer.tunedVideo.video !== videoTuned;
      const needScreen = peer.senders.screen?.track && peer.tunedVideo.screen !== screenTuned;
      if (linkOf(peer) === 'connected' && (needVideo || needScreen)) void enqueuePeer(peer, () => tuneSender(peer));
    }
    refreshHint();
  }

  function pairBytes(stats) {
    let selected = null;
    for (const row of stats.values()) {
      if (row.type === 'transport' && row.selectedCandidatePairId) selected = row.selectedCandidatePairId;
    }
    let recv = 0, sent = 0, found = false;
    for (const row of stats.values()) {
      if (row.type !== 'candidate-pair') continue;
      if (selected ? row.id !== selected : row.state !== 'succeeded' && !row.nominated) continue;
      recv += row.bytesReceived || 0;
      sent += row.bytesSent || 0;
      found = true;
    }
    return found ? { recv, sent } : null;
  }
  function slotLive(peer, slot) {
    const track = peer.senders?.[slot]?.track;
    return !!(track && track.readyState === 'live' && track.enabled !== false);
  }
  function videoInvolved(peer) {
    return slotLive(peer, 'video') || slotLive(peer, 'screen') || !!peer.expectVideo || !!peer.remoteScreenId;
  }
  function transceiverMid(peer, slot) {
    const sender = peer.senders?.[slot];
    if (!sender) return null;
    return peer.pc.getTransceivers().find((t) => t.sender === sender)?.mid || null;
  }
  function rtpByMid(stats, mid, direction) {
    let frames = 0;
    let bytes = 0;
    if (!stats || !mid) return { frames, bytes };
    for (const row of stats.values()) {
      if (!row || row.isRemote || row.mid !== mid) continue;
      if (direction === 'out' && row.type === 'outbound-rtp' && row.kind === 'video') {
        frames += row.framesSent || 0;
        bytes += row.bytesSent || 0;
      }
      if (direction === 'in' && row.type === 'inbound-rtp' && row.kind === 'video') {
        frames += row.framesDecoded || 0;
        bytes += row.bytesReceived || 0;
      }
    }
    return { frames, bytes };
  }
  function videoTotals(stats) {
    const tot = { inFrames: 0, inBytes: 0, outFrames: 0, outBytes: 0 };
    if (!stats) return tot;
    for (const row of stats.values()) {
      if (!row || row.isRemote) continue;
      if (row.type === 'inbound-rtp' && row.kind === 'video') {
        tot.inFrames += row.framesDecoded || 0;
        tot.inBytes += row.bytesReceived || 0;
      }
      if (row.type === 'outbound-rtp' && row.kind === 'video') {
        tot.outFrames += row.framesSent || 0;
        tot.outBytes += row.bytesSent || 0;
      }
    }
    return tot;
  }
  function watchCounter(peer, key, active, value, now) {
    const prev = peer.vidFlows[key] || { last: null, since: 0 };
    const next = counterStalled({ active, value, last: prev.last, since: prev.since, now });
    const grew = active && prev.last != null && (Number(value) || 0) > prev.last;
    peer.vidFlows[key] = { last: next.last, since: next.since };
    return { stalled: !!next.stalled, grew: active ? grew : true };
  }
  let polling = false;
  async function pollStats() {
    if (polling) return;
    polling = true;
    try {
      for (const [id, peer] of [...peers]) {
        if (peers.get(id) !== peer) continue;
        const state = linkOf(peer);
        if (state !== 'connected') continue;
        let stats = null;
        try { stats = await peer.pc.getStats(); } catch { continue; }
        if (peers.get(id) !== peer) continue;
        const bytes = pairBytes(stats);
        const now = Date.now();
        const signaling = peer.pc.signalingState;
        if (signaling === 'have-local-offer' || signaling === 'have-local-pranswer') {
          if (!peer.offerSince) peer.offerSince = now;
        } else peer.offerSince = 0;
        const offerAge = peer.offerSince ? now - peer.offerSince : 0;
        const involved = videoInvolved(peer);
        peer.audioTrouble = offerAge >= 2500 && !involved;
        let audioAction = 'none';
        if (bytes) {
          if (peer.lastPairRecv == null) {
            peer.lastPairRecv = bytes.recv;
            peer.lastPairSent = bytes.sent;
            peer.stallSince = now;
          } else {
            if (bytes.recv > peer.lastPairRecv) peer.stallSince = now;
            audioAction = mediaHealAction({
              connectionState: 'connected',
              pairBytesReceived: bytes.recv,
              pairBytesSent: bytes.sent,
              lastPairReceived: peer.lastPairRecv,
              lastPairSent: peer.lastPairSent,
              stalledForMs: now - peer.stallSince,
              attempts: peer.restartAttempts,
            });
            if (audioAction !== 'restart' && audioAction !== 'recreate') audioAction = 'none';
          }
          peer.lastPairRecv = bytes.recv;
          peer.lastPairSent = bytes.sent;
          peer.statRecv = bytes.recv;
          peer.statSent = bytes.sent;
        }
        const totals = videoTotals(stats);
        peer.statVidDec = totals.inFrames;
        peer.statVidSent = totals.outFrames;
        peer.statVidIn = totals.inBytes;
        peer.statVidOut = totals.outBytes;
        const camMid = transceiverMid(peer, 'video');
        const screenMid = transceiverMid(peer, 'screen');
        const camOut = rtpByMid(stats, camMid, 'out');
        const screenOut = rtpByMid(stats, screenMid, 'out');
        const camIn = rtpByMid(stats, camMid, 'in');
        const screenIn = rtpByMid(stats, screenMid, 'in');
        const camSend = slotLive(peer, 'video') && !!camMid;
        const screenSend = slotLive(peer, 'screen') && !!screenMid;
        const camWatch = watchCounter(peer, 'camOut', camSend, camOut.frames, now);
        const screenWatch = watchCounter(peer, 'screenOut', screenSend, screenOut.frames, now);
        const camInWatch = watchCounter(peer, 'camIn', !!peer.expectVideo && !!camMid, camIn.frames, now);
        const screenInWatch = watchCounter(peer, 'screenIn', !!peer.remoteScreenId && !!screenMid, screenIn.frames, now);
        const videoAction = videoHealAction({
          connectionState: 'connected',
          signalingState: signaling,
          offerPendingMs: offerAge,
          sending: camWatch.stalled || screenWatch.stalled,
          expecting: camInWatch.stalled || screenInWatch.stalled,
          outboundMoved: false,
          inboundMoved: false,
          stalledForMs: (camWatch.stalled || screenWatch.stalled || camInWatch.stalled || screenInWatch.stalled) ? 6000 : 0,
          attempts: peer.videoAttempts || 0,
        });
        const holding = offerAge >= 2500 && involved;
        if (videoAction !== 'none' && involved) peer.videoTrouble = true;
        if (holding) peer.videoTrouble = true;
        const outOk = camWatch.grew && screenWatch.grew;
        const inOk = camInWatch.grew && screenInWatch.grew;
        if (peer.videoTrouble && videoAction === 'none' && !holding && outOk && inOk) {
          peer.videoTrouble = false;
          if (!peer.videoHealthySince) peer.videoHealthySince = now;
          else if (now - peer.videoHealthySince > 10000) peer.videoAttempts = 0;
        } else if (videoAction !== 'none' || holding) peer.videoHealthySince = 0;
        const chosen = strongerRecovery(audioAction, videoAction);
        if (chosen !== 'none' && !peer.recovering) {
          const delay = nextRecoveryDelay(chosen === 'renegotiate' ? 'restart' : chosen, peer.restartAttempts);
          const tooSoon = chosen !== 'renegotiate' && peer.lastActionAt && now - peer.lastActionAt < delay;
          if (!tooSoon) {
            if (videoAction !== 'none' && involved) peer.videoTrouble = true;
            peer.vidFlows = {};
            const why = videoAction !== 'none' && (involved || videoAction === 'renegotiate') ? 'video' : 'audio';
            void recover(id, peer, chosen, why);
          }
        }
        refreshHint();
      }
    } finally { polling = false; }
  }
  const statsTimer = setInterval(() => { void pollStats(); }, 2000);
  if (typeof statsTimer.unref === 'function') statsTimer.unref();

  async function replaceOutgoingTrack() {
    await Promise.all([...peers].map(([id, peer]) => enqueuePeer(peer, () => pushLocal(id, peer))));
  }
  async function setScreenStream(stream) {
    screen = stream || null;
    await Promise.all([...peers].map(([id, peer]) => enqueuePeer(peer, () => pushLocal(id, peer))));
  }
  function closeAll() {
    for (const id of [...peers.keys()]) {
      const peer = peers.get(id);
      send(id, { bye: true, gen: peer?.gen });
      drop(id, { forget: true });
    }
    retryAfter.clear();
  }
  function noteSocketUp() {
    retryAfter.clear();
    trouble.clear();
  }

  function debug() {
    const turn = hasTurn(currentIce());
    return [...peers.entries()].map(([id, p]) => ({
      id, gen: p.gen, initiator: !!p.initiator,
      connection: p.pc.connectionState, ice: p.pc.iceConnectionState, signaling: p.pc.signalingState,
      bytesIn: p.statRecv || 0, bytesOut: p.statSent || 0,
      videoInFrames: p.statVidDec || 0, videoOutFrames: p.statVidSent || 0,
      videoInBytes: p.statVidIn || 0, videoOutBytes: p.statVidOut || 0,
      sendingVideo: slotLive(p, 'video'), sendingScreen: slotLive(p, 'screen'),
      expectingVideo: !!p.expectVideo, remoteScreen: !!p.remoteScreenId,
      reconnecting: peerUnstable(p), videoReconnecting: !!p.videoTrouble,
      attempts: p.restartAttempts || 0, videoAttempts: p.videoAttempts || 0,
      turn,
    }));
  }

  return {
    update, handleSignal, closeAll, drop: (id) => drop(id, { forget: true }), replaceOutgoingTrack,
    setLocalStream(stream) { local = stream; },
    setScreenStream, setIceServers, setSelf(id) { selfId = id || ''; }, unlock, noteSocketUp, debug,
    count: () => peers.size,
    has: (id) => peers.has(id),
    states: () => debug().map((row) => ({ id: row.id, state: row.connection, streams: peers.get(row.id)?.streams.size || 0, screen: !!peers.get(row.id)?.screenEl })),
  };
}
