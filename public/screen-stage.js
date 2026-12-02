// How a shared screen is shown. The decisions (which share, how big, whether
// it is hidden) do not touch the page, so they can be tested. The DOM half
// below only runs in the browser.
//
// A viewer's choice is remembered for this page, not saved. A share they have
// not seen before opens large again. Hiding or shrinking never tells the
// person who is sharing to stop.

export function shareLabel(name) {
  return `${name || 'Someone'}'s screen`;
}

export function restoreLabel(names) {
  const list = [...(names || [])].filter(Boolean);
  if (list.length === 1) return `Show ${list[0]}'s screen`;
  if (list.length > 1) return `Show shared screens (${list.length})`;
  return 'Show shared screen';
}

export function screenControlLabels({ mode = 'large', fullscreen = false } = {}) {
  const mini = mode === 'mini';
  return {
    size: mini ? 'Enlarge' : 'Shrink',
    sizeTitle: mini ? 'Fill the space under the cameras' : 'Shrink to a corner and show the map',
    full: fullscreen ? 'Exit full screen' : 'Full screen',
    fullTitle: fullscreen ? 'Leave full screen' : 'Fill the browser window. Press Esc to leave.',
    hide: 'Hide',
    hideTitle: 'Hide this screen on your side only. They keep sharing.',
  };
}

export function createScreenSession() {
  const known = new Set();
  let mode = 'large';
  let activeId = null;

  function keyOf(share) {
    return `${share.id}:${share.trackId}`;
  }
  function newest(list) {
    return [...list].sort((a, b) => (b.at || 0) - (a.at || 0))[0] || null;
  }
  function view(list) {
    const active = list.find((s) => s.id === activeId) || null;
    const tabs = [...list].sort((a, b) => (b.at || 0) - (a.at || 0)).map((s) => ({
      id: s.id,
      name: s.name || 'Someone',
      at: s.at || 0,
      selected: !!active && s.id === active.id,
    }));
    return {
      mode: list.length ? mode : 'hidden',
      activeId: active ? active.id : null,
      active,
      tabs,
      count: list.length,
    };
  }

  // shares: { id, trackId, name, at, track? }
  // A track id that has not been seen this page is a new share and opens large,
  // even when an older one was shrunk or hidden. The same id keeps the choice.
  function sync(shares) {
    const list = [...(shares || [])].filter((s) => s && s.id && s.trackId);
    const fresh = list.filter((s) => !known.has(keyOf(s)));
    for (const s of list) known.add(keyOf(s));
    if (fresh.length) {
      mode = 'large';
      activeId = newest(fresh).id;
    } else if (!list.some((s) => s.id === activeId)) {
      activeId = newest(list)?.id || null;
    }
    return view(list);
  }

  function choose(next) {
    if (next === 'large' || next === 'mini' || next === 'hidden') mode = next;
    return mode;
  }
  function select(id) {
    if (!id) return;
    activeId = id;
    if (mode === 'hidden') mode = 'large';
  }
  function currentMode() { return mode; }

  return { sync, choose, select, currentMode, keyOf };
}

// The page. One picture for every remote share, plus a small preview of your
// own screen. Voice is not in here: the call keeps its own audio elements.
export function createScreenStage(root, { onStopShare, wake } = {}) {
  if (!root || typeof document === 'undefined') {
    const noop = () => {};
    return { root: null, upsert: () => false, remove: noop, setLocal: noop, videoEl: () => null, localVideoEl: () => null, choose: noop, mode: () => '' };
  }
  const session = createScreenSession();
  const shares = new Map();
  let seq = 0;
  let bound = null;
  let localBound = null;
  let lastSig = '';

  const host = root;
  host.replaceChildren();

  const restore = button('screen-restore');
  restore.hidden = true;
  const panel = div('screen-panel');
  const toolbar = div('screen-toolbar');
  const tabs = div('screen-tabs');
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', 'Shared screens');
  const controls = div('screen-controls');
  const sizeBtn = button();
  const fullBtn = button();
  const hideBtn = button();
  controls.append(sizeBtn, fullBtn, hideBtn);
  toolbar.append(tabs, controls);
  const frame = div('screen-frame');
  const video = document.createElement('video');
  video.autoplay = true;
  video.playsInline = true;
  video.muted = true;
  video.setAttribute('playsinline', '');
  const label = document.createElement('span');
  label.className = 'nm';
  frame.append(video, label);
  panel.append(toolbar, frame);
  host.append(restore, panel);

  const mine = div('');
  mine.id = 'myScreen';
  mine.hidden = true;
  const mineLabel = document.createElement('span');
  mineLabel.className = 'nm';
  mineLabel.textContent = 'Your screen';
  const mineVideo = document.createElement('video');
  mineVideo.autoplay = true;
  mineVideo.playsInline = true;
  mineVideo.muted = true;
  mineVideo.setAttribute('playsinline', '');
  const stopBtn = button('stop');
  stopBtn.textContent = 'Stop sharing';
  stopBtn.title = 'Stop sharing your screen with everyone';
  stopBtn.setAttribute('aria-label', 'Stop sharing your screen');
  mine.append(mineLabel, mineVideo, stopBtn);
  document.body.append(mine);

  stopBtn.addEventListener('click', () => { try { onStopShare?.(); } catch { /* stopping the share is the town's job */ } });
  sizeBtn.addEventListener('click', () => {
    const next = session.currentMode() === 'mini' ? 'large' : 'mini';
    if (next === 'mini') void exitFs();
    session.choose(next);
    render();
  });
  hideBtn.addEventListener('click', () => {
    void exitFs();
    session.choose('hidden');
    render();
  });
  restore.addEventListener('click', () => {
    session.choose('large');
    render();
  });
  fullBtn.addEventListener('click', async () => {
    try { await toggleFs(); } catch { /* the browser refused full screen */ }
    refreshFs();
  });
  tabs.addEventListener('click', (e) => {
    const btn = e.target.closest?.('button[data-share-id]');
    if (!btn) return;
    session.select(btn.dataset.shareId);
    render();
  });
  frame.addEventListener('click', (e) => {
    if (session.currentMode() !== 'mini') return;
    if (e.target.closest?.('button')) return;
    session.choose('large');
    render();
  });
  document.addEventListener('fullscreenchange', () => requestAnimationFrame(refreshFs));
  document.addEventListener('webkitfullscreenchange', () => requestAnimationFrame(refreshFs));
  // Esc leaves the browser's own full screen. The town's other Esc handling
  // does not cancel that; this asks as well so the button label stays honest.
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !isFs()) return;
    void exitFs();
  });
  window.addEventListener('resize', () => requestAnimationFrame(() => requestAnimationFrame(place)));
  window.visualViewport?.addEventListener('resize', () => place());
  if (typeof ResizeObserver === 'function') {
    const observer = new ResizeObserver(() => place());
    const bar = document.getElementById('toolbar');
    const videos = document.getElementById('videos');
    if (bar) observer.observe(bar);
    if (videos) observer.observe(videos);
  }

  function div(className) {
    const node = document.createElement('div');
    if (className) node.className = className;
    return node;
  }
  function button(className) {
    const node = document.createElement('button');
    node.type = 'button';
    if (className) node.className = className;
    return node;
  }
  function fsElement() {
    return document.fullscreenElement || document.webkitFullscreenElement || null;
  }
  function isFs() { return fsElement() === panel; }
  function exitFs() {
    if (!isFs()) return undefined;
    const exit = document.exitFullscreen || document.webkitExitFullscreen;
    if (exit) return exit.call(document);
    return undefined;
  }
  function toggleFs() {
    if (isFs()) return exitFs();
    const req = panel.requestFullscreen || panel.webkitRequestFullscreen;
    if (req) return req.call(panel);
    return undefined;
  }
  function play(el) {
    if (wake) wake(el);
    else el?.play?.().catch(() => {});
  }
  function bind(track) {
    const next = track || null;
    if (bound === next) {
      if (next) play(video);
      return;
    }
    bound = next;
    video.srcObject = next ? new MediaStream([next]) : null;
    if (next) play(video);
  }
  function paint(view, fs) {
    if (!view.count) {
      delete host.dataset.mode;
      host.classList.remove('on');
      restore.hidden = true;
      tabs.replaceChildren();
      label.textContent = '';
      return;
    }
    host.classList.add('on');
    host.dataset.mode = view.mode;
    const labels = screenControlLabels({ mode: view.mode, fullscreen: fs });
    sizeBtn.textContent = labels.size;
    sizeBtn.title = labels.sizeTitle;
    sizeBtn.setAttribute('aria-label', labels.sizeTitle);
    fullBtn.textContent = labels.full;
    fullBtn.title = labels.fullTitle;
    fullBtn.setAttribute('aria-label', labels.fullTitle);
    hideBtn.textContent = labels.hide;
    hideBtn.title = labels.hideTitle;
    hideBtn.setAttribute('aria-label', labels.hideTitle);
    const showTabs = view.tabs.length > 1;
    tabs.hidden = !showTabs;
    tabs.replaceChildren();
    if (showTabs) {
      for (const tab of view.tabs) {
        const b = button();
        b.dataset.shareId = tab.id;
        b.textContent = shareLabel(tab.name);
        b.title = shareLabel(tab.name);
        b.setAttribute('role', 'tab');
        b.setAttribute('aria-selected', tab.selected ? 'true' : 'false');
        tabs.append(b);
      }
    }
    label.textContent = shareLabel(view.active?.name);
    restore.hidden = view.mode !== 'hidden';
    restore.textContent = restoreLabel(view.tabs.map((t) => t.name));
    restore.title = 'Show the shared screen again. They keep sharing.';
  }
  // Keep the picture out from under the camera strip and the bottom bar,
  // including when that bar wraps on a narrow window.
  function place() {
    const bar = document.getElementById('toolbar');
    const videos = document.getElementById('videos');
    const barTop = bar?.getBoundingClientRect().top;
    const aboveBar = barTop != null && barTop < window.innerHeight
      ? Math.round(window.innerHeight - barTop + 8)
      : 92;
    const belowCameras = Math.round((videos?.getBoundingClientRect().bottom || 110) + 8);
    const lift = `${Math.max(64, aboveBar)}px`;
    const mode = host.dataset.mode || '';
    if (!mode || isFs()) {
      panel.style.top = panel.style.right = panel.style.bottom = panel.style.left = '';
      restore.style.bottom = '';
      mine.style.bottom = '';
      return;
    }
    mine.style.bottom = lift;
    if (mode === 'large') {
      panel.style.top = `${Math.max(64, belowCameras)}px`;
      panel.style.bottom = lift;
      panel.style.left = '8px';
      panel.style.right = '8px';
      restore.style.bottom = '';
    } else if (mode === 'mini') {
      panel.style.top = panel.style.left = '';
      panel.style.right = '12px';
      panel.style.bottom = lift;
      restore.style.bottom = '';
    } else {
      panel.style.top = panel.style.right = panel.style.bottom = panel.style.left = '';
      restore.style.bottom = lift;
    }
  }
  function refreshFs() {
    lastSig = '';
    render();
  }
  function render() {
    const view = session.sync([...shares.values()]);
    const fs = isFs();
    const track = view.count ? (view.active?.track || null) : null;
    const sig = [
      view.mode,
      view.activeId || '',
      fs ? 1 : 0,
      view.count,
      ...view.tabs.map((t) => `${t.id}:${t.name}:${t.selected ? 1 : 0}`),
    ].join('|');
    if (!(sig === lastSig && bound === track && (host.dataset.mode || '') === (view.count ? view.mode : ''))) {
      lastSig = sig;
      paint(view, fs);
      bind(track);
    }
    place();
  }

  function upsert(id, { track, name } = {}) {
    const live = track && track.readyState !== 'ended' ? track : null;
    if (!live) { remove(id); return false; }
    const trackId = live.id || String(id);
    const safeName = name || 'Someone';
    const prev = shares.get(id);
    if (prev && prev.track === live && prev.trackId === trackId && prev.name === safeName) {
      place();
      return true;
    }
    const at = prev && prev.trackId === trackId ? prev.at : ++seq;
    shares.set(id, { id, track: live, trackId, name: safeName, at });
    render();
    return true;
  }
  function remove(id) {
    if (!shares.has(id)) return;
    shares.delete(id);
    render();
  }
  function setLocal(stream) {
    const track = stream?.getVideoTracks?.().find((t) => t && t.kind === 'video' && t.readyState === 'live') || null;
    mine.hidden = !track;
    mine.classList.toggle('on', !!track);
    if (localBound === track) {
      if (track) play(mineVideo);
      return;
    }
    localBound = track;
    mineVideo.srcObject = track ? new MediaStream([track]) : null;
    if (track) play(mineVideo);
  }

  return {
    root: host,
    upsert,
    remove,
    setLocal,
    videoEl: () => video,
    localVideoEl: () => mineVideo,
    choose(next) { session.choose(next); render(); },
    mode: () => host.dataset.mode || '',
  };
}
