// The Christmas party panel. Drawing the castle stays in the 3D view; this is
// only the buttons and the private role card.

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// The locked-vote box can be closed for the rest of this open round.
// A later round starts open again. Reveal is a different box, so it ignores this.
export function lockedVoteNotice(prev, vote) {
  const open = !!vote?.open;
  const fresh = open && !prev?.roundOpen;
  const dismissed = fresh ? false : !!prev?.dismissed;
  return {
    roundOpen: open,
    dismissed,
    showLocked: open && !!vote?.locked && !vote?.host && !dismissed,
  };
}

function clockText(endsAt, now) {
  if (!endsAt) return '';
  const left = Math.ceil((endsAt - now) / 1000);
  if (left <= 0) return "Guess Who · time's up";
  const m = Math.floor(left / 60);
  const s = left % 60;
  return `Guess Who · ${m}:${String(s).padStart(2, '0')}`;
}

export function createPartyUI({ send, getMe, getPlayers, atTable }) {
  const style = document.createElement('style');
  style.textContent = `
    #btnParty, #btnStatus { position: fixed; left: 14px; z-index: 8; border: 1px solid #4a2030; background: rgba(22,16,28,.92); color: #f3e2a4; border-radius: 999px; padding: 6px 14px; font-weight: 800; font-size: 15px; }
    #btnParty { top: 78px; }
    #btnStatus { top: 78px; }
    #btnParty.on, #btnStatus.on { background: #6e1020; border-color: #c9a227; }
    #partyRole { position: fixed; top: 12px; right: 14px; z-index: 9; max-width: min(280px, calc(100vw - 28px)); border-radius: 14px; padding: 8px 12px; color: #f6efe2; box-shadow: 0 8px 24px rgba(0,0,0,.35); }
    #partyRole[data-role="traitor"] { background: rgba(74, 16, 24, .94); border: 1px solid #c9a227; }
    #partyRole[data-role="faithful"] { background: rgba(16, 48, 36, .94); border: 1px solid #3ecf8e; }
    #partyRole b { display: block; font-size: 15px; }
    #partyRole small { display: block; color: #e6d7c4; margin-top: 2px; }
    #partyClock, #partyBanner { position: fixed; left: 50%; transform: translateX(-50%); z-index: 9; pointer-events: none; background: rgba(20, 8, 12, .92); color: #f3e2a4; border: 1px solid #6e1020; border-radius: 999px; padding: 6px 14px; font-weight: 800; letter-spacing: .03em; }
    #partyClock { top: 116px; }
    #partyBanner { top: 154px; font-weight: 650; font-size: 13px; }
    #partyPanel, #statusPanel { position: fixed; top: 108px; bottom: 88px; width: min(340px, calc(100vw - 24px)); z-index: 12; display: none; flex-direction: column; background: rgba(22, 16, 28, .97); border: 1px solid #4a2030; border-radius: 16px; box-shadow: 0 16px 40px rgba(0,0,0,.45); color: #f6efe2; }
    #partyPanel { right: 12px; }
    #statusPanel { left: 12px; }
    #partyPanel.open, #statusPanel.open { display: flex; }
    #partyPanel header, #statusPanel header { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-bottom: 1px solid #3a2430; }
    #partyPanel header h2, #statusPanel header h2 { margin: 0; font-size: 16px; flex: 1; }
    #partyPanel header button, #statusPanel header button { border: 0; background: transparent; color: inherit; font-size: 20px; }
    #partyBody, #statusBody { overflow: auto; padding: 12px; display: flex; flex-direction: column; gap: 10px; }
    #partyBody h3, #statusBody h3 { margin: 4px 0 0; font-size: 13px; letter-spacing: .04em; text-transform: uppercase; color: #e7c56a; }
    #partyBody p, #partyBody li, #statusBody p { margin: 0; color: #e6d7c4; }
    #partyBody .row, #statusBody .row { display: flex; gap: 6px; align-items: center; }
    #partyBody button, #statusBody button { border: 1px solid #4a3040; background: #2a2030; color: inherit; border-radius: 10px; padding: 8px 10px; font-weight: 700; }
    #partyBody button.primary, #statusBody button.primary { background: #6e1020; border-color: #c9a227; color: #f3e2a4; }
    #partyBody button.big { width: 100%; padding: 14px 12px; font-size: 17px; font-weight: 800; }
    #partyBody button.namebtn { flex: 1; text-align: left; font-size: 16px; }
    #partyBody button.namebtn.on { background: #6e1020; border-color: #c9a227; color: #f3e2a4; }
    #partyBody textarea, #partyBody input, #statusBody input { width: 100%; box-sizing: border-box; background: #1a1218; border: 1px solid #4a3040; border-radius: 8px; color: inherit; padding: 8px; }
    #partyBody textarea { min-height: 96px; resize: vertical; font: inherit; }
    #partyBody .person, #statusBody .person { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding: 6px 0; border-bottom: 1px solid rgba(255,255,255,.06); }
    #partyBody .person .status, #statusBody .person .status { margin-left: auto; color: #e7c56a; font-size: 13px; }
    #partyBody .count { font-weight: 800; font-size: 16px; color: #f3e2a4; }
    #statusBody .clue { white-space: pre-wrap; }
    #partyTally { position: fixed; top: 48px; left: 14px; z-index: 8; background: rgba(15,12,30,.8); border: 1px solid #3a3363; border-radius: 999px; padding: 4px 10px; font-weight: 700; }
    #voteBar { position: fixed; left: 50%; top: 168px; transform: translateX(-50%); z-index: 15; width: min(560px, calc(100vw - 24px)); background: rgba(22,10,14,.96); border: 1px solid #c9a227; border-radius: 16px; padding: 12px 14px; display: flex; flex-direction: column; gap: 8px; color: #f6efe2; box-shadow: 0 12px 32px rgba(0,0,0,.45); }
    #voteBar[hidden] { display: none !important; }
    #voteBar b { font-size: 16px; }
    #voteBar p { margin: 0; color: #e6d7c4; }
    #voteBar .names { display: flex; flex-wrap: wrap; gap: 6px; }
    #voteBar button { border: 1px solid #4a3040; background: #2a2030; color: #f6efe2; border-radius: 999px; padding: 8px 12px; font-weight: 700; }
    #voteBar button.primary { background: #6e1020; border-color: #c9a227; }
    #voteBar .barhead { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    #voteBar button.x { min-width: 40px; min-height: 40px; padding: 0; font-size: 22px; line-height: 1; }
    #voteBar button.close { font-size: 16px; padding: 10px 14px; }
  `;
  document.head.append(style);

  const btn = document.createElement('button');
  btn.id = 'btnParty';
  btn.type = 'button';
  btn.title = 'Host controls';
  btn.textContent = 'Party';
  btn.hidden = true;
  const statusBtn = document.createElement('button');
  statusBtn.id = 'btnStatus';
  statusBtn.type = 'button';
  statusBtn.title = 'Who is still in';
  statusBtn.textContent = 'Status';
  statusBtn.hidden = true;
  document.body.append(btn, statusBtn);

  const role = document.createElement('div');
  role.id = 'partyRole';
  role.hidden = true;
  const clock = document.createElement('div');
  clock.id = 'partyClock';
  clock.hidden = true;
  const banner = document.createElement('div');
  banner.id = 'partyBanner';
  banner.hidden = true;
  const tally = document.createElement('div');
  tally.id = 'partyTally';
  tally.hidden = true;
  const voteBar = document.createElement('div');
  voteBar.id = 'voteBar';
  voteBar.hidden = true;
  const panel = document.createElement('aside');
  panel.id = 'partyPanel';
  panel.innerHTML = '<header><h2>Party</h2><button type="button" id="partyClose" aria-label="Close">×</button></header><div id="partyBody"></div>';
  const statusPanel = document.createElement('aside');
  statusPanel.id = 'statusPanel';
  statusPanel.innerHTML = '<header><h2>Status</h2><button type="button" id="statusClose" aria-label="Close">×</button></header><div id="statusBody"></div>';
  document.body.append(role, clock, banner, tally, voteBar, panel, statusPanel);
  panel.querySelector('#partyClose').onclick = () => panel.classList.remove('open');
  statusPanel.querySelector('#statusClose').onclick = () => statusPanel.classList.remove('open');
  btn.onclick = () => { if (view?.host) panel.classList.toggle('open'); };
  statusBtn.onclick = () => statusPanel.classList.toggle('open');

  let view = null;
  let lockNote = { roundOpen: false, dismissed: false };
  const me = () => getMe();
  const players = () => [...getPlayers().values()];
  const nameOf = (id) => players().find((p) => p.id === id)?.name || 'Someone';

  function renderChrome() {
    const mine = me();
    const host = !!view?.host;
    btn.hidden = !mine || !host;
    statusBtn.hidden = !mine;
    statusBtn.style.top = host ? '116px' : '78px';
    if (!host) panel.classList.remove('open');
    btn.classList.toggle('on', !!(view?.game?.vote?.open || view?.game?.vote?.tie || view?.parcel?.running));
    statusBtn.classList.toggle('on', !!view?.game?.on);
    if (!view || !mine) { role.hidden = clock.hidden = banner.hidden = tally.hidden = true; return; }
    const found = view.presents?.found?.length || 0;
    tally.hidden = false;
    tally.textContent = `Presents ${found}/${view.presents?.total || 0}`;
    if (view.role) {
      role.hidden = false;
      role.dataset.role = view.role;
      const fellows = view.role === 'traitor' ? (view.fellow || []) : [];
      role.innerHTML = `<b>You are a ${view.role === 'traitor' ? 'Traitor' : 'Faithful'}</b><small>${
        view.role === 'traitor'
          ? (fellows.length ? `Fellow Traitors: ${esc(fellows.map((f) => f.name).join(', '))}` : 'You are the only Traitor here')
          : 'Find the Traitors'
      }. Only you can see this.</small>`;
    } else role.hidden = true;
    if (view.guess?.endsAt) {
      clock.hidden = false;
      clock.textContent = clockText(view.guess.endsAt, Date.now());
    } else clock.hidden = true;
    const lines = [];
    if (view.parcel?.running) lines.push(`Parcel: ${nameOf(view.parcel.holderId)}`);
    else if (view.doubleId) lines.push(`${view.doubleId === mine.id ? 'You have' : `${nameOf(view.doubleId)} has`} a double vote`);
    if (view.vote?.locked && !view.host) lines.push('Your vote is locked in');
    const shownOut = (view.out || []).filter((p) => p.shown && p.role);
    if (shownOut.length) lines.push(shownOut.map((p) => `${p.name} was ${p.role === 'traitor' ? 'a Traitor' : p.role === 'faithful' ? 'a Faithful' : 'not assigned a role'}`).join(' · '));
    banner.hidden = !lines.length;
    banner.textContent = lines.join(' · ');
    renderVoteBar(mine);
  }

  function dismissLocked() {
    lockNote = { roundOpen: true, dismissed: true };
    voteBar.hidden = true;
    voteBar.innerHTML = '';
  }
  function wireLockedClose() {
    voteBar.querySelectorAll('[data-close-vote]').forEach((b) => { b.onclick = () => dismissLocked(); });
  }
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || voteBar.hidden || !voteBar.querySelector('[data-close-vote]')) return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    dismissLocked();
  });

  function renderVoteBar(mine) {
    if (view?.game?.vote && (view.game.vote.open || view.game.vote.tally || view.game.vote.tie)) {
      renderRoundVote(mine, view.game.vote);
      return;
    }
    lockNote = lockedVoteNotice(lockNote, { open: false });
    const vote = view?.vote;
    if (!vote?.open) { voteBar.hidden = true; voteBar.innerHTML = ''; return; }
    if (!view.host && vote.locked) {
      voteBar.hidden = false;
      voteBar.innerHTML = '<b>Your vote is locked in</b>';
      return;
    }
    if (!view.host && !vote.choices?.length) { voteBar.hidden = true; voteBar.innerHTML = ''; return; }
    const bits = ['<b>Vote</b>'];
    if (view.doubleId === mine.id) bits.push('<p>Your vote counts as 2.</p>');
    if (!view.host) bits.push('<p>Click a name. The host is the only person who sees the votes.</p>');
    const names = vote.choices || [];
    bits.push(`<div class="names">${names.map((p) => {
      const sel = vote.yourVote === p.id;
      return `<button type="button" data-vote="${esc(p.id)}" class="${sel ? 'primary' : ''}">${esc(p.name)}${p.id === mine.id ? ' (you)' : ''}</button>`;
    }).join('')}</div>`);
    if (view.host) {
      const waiting = vote.waiting || [];
      bits.push(`<p>Still to vote: ${waiting.length ? esc(waiting.map((p) => p.name).join(', ')) : 'everyone has voted'} (${waiting.length} left).</p>`);
      if (vote.ballots?.length) {
        bits.push(`<p>${vote.ballots.map((b) => `${esc(b.voterName)} → ${esc(b.targetName)}`).join('<br>')}</p>`);
      }
      if (vote.tally?.length) bits.push(`<p>${vote.tally.map((row) => `${esc(row.name)}: ${row.votes}`).join(' · ')}</p>`);
    }
    voteBar.hidden = false;
    voteBar.innerHTML = bits.join('');
    voteBar.querySelectorAll('[data-vote]').forEach((b) => { b.onclick = () => send({ t: 'traitors', op: 'vote', target: b.dataset.vote }); });
  }

  function renderRoundVote(mine, vote) {
    lockNote = lockedVoteNotice(lockNote, { open: vote.open, locked: vote.locked, host: !!view.host });
    if (vote.open && !view.host && vote.locked && !lockNote.showLocked) {
      voteBar.hidden = true;
      voteBar.innerHTML = '';
      return;
    }
    const bits = ['<b>Vote</b>'];
    const tallyLine = vote.tally?.length
      ? `<p>${vote.tally.map((row) => `${esc(row.name)}: ${row.votes}`).join(' · ')}</p>`
      : '';
    if (vote.tie?.length) {
      bits.push(`<p>Tie: ${esc(vote.tie.map((p) => p.name).join(', '))}.</p>`);
      if (tallyLine) bits.push(tallyLine);
      if (view.host) {
        bits.push(`<div class="names">${vote.tie.map((p) => `<button type="button" class="primary" data-pick="${esc(p.key)}">Banish ${esc(p.name)}</button>`).join('')}</div>`);
      }
    } else if (!vote.open && vote.tally?.length) {
      bits.push(tallyLine);
    } else if (vote.open) {
      if (view.doubleId === mine.id) bits.push('<p>Your vote counts as 2.</p>');
      if (vote.canVote && !vote.locked) {
        bits.push('<p>Click a name.</p>');
        bits.push(`<div class="names">${(vote.choices || []).map((p) => `<button type="button" data-round="${esc(p.id)}">${esc(p.name)}</button>`).join('')}</div>`);
      } else if (vote.locked) {
        bits.push('<p>Your vote is locked in.</p>');
      }
      if (view.host) {
        const waiting = vote.waiting || [];
        bits.push(`<p>Still to vote: ${waiting.length ? esc(waiting.map((p) => p.name).join(', ')) : 'everyone has voted'} (${waiting.length} left).</p>`);
        if (vote.ballots?.length) bits.push(`<p>${vote.ballots.map((b) => `${esc(b.voterName)} → ${esc(b.targetName)}`).join('<br>')}</p>`);
      }
      if (!view.host && !vote.canVote) { voteBar.hidden = true; voteBar.innerHTML = ''; return; }
      if (!view.host && vote.locked) {
        voteBar.hidden = false;
        const bonus = view.doubleId === mine.id ? '<p>Your vote counts as 2.</p>' : '';
        voteBar.innerHTML = `<div class="barhead"><b>Your vote is locked in</b><button type="button" class="x" data-close-vote aria-label="Close">×</button></div>${bonus}<button type="button" class="close" data-close-vote>Close</button>`;
        wireLockedClose();
        return;
      }
    } else {
      voteBar.hidden = true;
      voteBar.innerHTML = '';
      return;
    }
    voteBar.hidden = false;
    voteBar.innerHTML = bits.join('');
    voteBar.querySelectorAll('[data-round]').forEach((b) => { b.onclick = () => send({ t: 'traitors', op: 'round-vote', target: b.dataset.round }); });
    voteBar.querySelectorAll('[data-pick]').forEach((b) => { b.onclick = () => send({ t: 'traitors', op: 'round-reveal', pick: b.dataset.pick }); });
  }

  function statusList(players) {
    if (!players?.length) return '<p>Walk into the circle to join.</p>';
    return players.map((p) => `<div class="person"><span>${esc(p.name)}</span><b class="status">${esc(p.status)}</b></div>`).join('');
  }

  function renderPanel() {
    const body = panel.querySelector('#partyBody');
    const statusBody = statusPanel.querySelector('#statusBody');
    const mine = me();
    if (!view || !mine) { body.innerHTML = ''; statusBody.innerHTML = ''; return; }
    const game = view.game;
    const publicBits = [];
    if (!game?.on) publicBits.push('<p>No game yet.</p>');
    else {
      publicBits.push(statusList(game.players));
      if (game.clues) publicBits.push(`<h3>Clues</h3><p class="clue">${esc(game.clues)}</p>`);
      if (game.vote?.tally?.length) {
        publicBits.push(`<h3>Vote</h3><p>${game.vote.tally.map((row) => `${esc(row.name)}: ${row.votes}`).join(' · ')}</p>`);
        if (game.vote.tie?.length) publicBits.push(`<p>Tie: ${esc(game.vote.tie.map((p) => p.name).join(', '))}.</p>`);
      }
    }
    if (!view.host && view.codeEnabled) {
      publicBits.push('<p><button type="button" id="partyCodeShow">I have the host code</button></p><div id="partyCodeBox" hidden><input id="partyCode" type="password" maxlength="80" placeholder="Host code" autocomplete="off"><button type="button" class="primary" id="partyHost">Become the host</button></div>');
    }
    statusBody.innerHTML = publicBits.join('');
    const showCode = statusBody.querySelector('#partyCodeShow');
    if (showCode) showCode.onclick = () => { statusBody.querySelector('#partyCodeBox').hidden = false; showCode.hidden = true; };
    const hostBtn = statusBody.querySelector('#partyHost');
    if (hostBtn) hostBtn.onclick = () => send({ t: 'traitors', op: 'host', code: statusBody.querySelector('#partyCode')?.value || '' });

    if (!view.host) { body.innerHTML = ''; return; }
    const parcel = '<button type="button" class="big" id="partyParcel">Pass the parcel</button>';
    const bits = [
      '<button type="button" class="big primary" id="partyNew">Start New Game</button>',
      '<button type="button" class="big" id="partySummon">Summon to the Round Table</button>',
    ];
    if (game?.on) {
      bits.push(`<p class="count">Traitors: ${game.traitorCount}/2</p>`);
      if (!game.players.length) bits.push('<p>Walk into the circle to join.</p>');
      for (const p of game.players) {
        const name = p.status === 'Unknown'
          ? `<button type="button" class="namebtn${p.traitor ? ' on' : ''}" data-traitor="${esc(p.key)}">${esc(p.name)}</button>`
          : `<span>${esc(p.name)}</span>`;
        const actions = p.status === 'Unknown'
          ? `<button type="button" data-banish="${esc(p.key)}">Banished</button><button type="button" data-murder="${esc(p.key)}">Murdered</button>`
          : `<button type="button" data-undo="${esc(p.key)}">Undo</button>`;
        bits.push(`<div class="person">${name}<b class="status">${esc(p.status)}</b><span class="row">${actions}</span></div>`);
      }
      bits.push('<button type="button" class="big primary" id="partyVote">Open vote</button>');
      bits.push('<button type="button" class="big" id="partyReveal">Reveal vote</button>');
      if (game.vote?.tie?.length) {
        bits.push(`<p>Tie: ${esc(game.vote.tie.map((p) => p.name).join(', '))}.</p>`);
        bits.push(`<div class="row">${game.vote.tie.map((p) => `<button type="button" class="primary" data-pick="${esc(p.key)}">Banish ${esc(p.name)}</button>`).join('')}</div>`);
      }
      bits.push('<p>It moves around the circle, then one vote counts as 2.</p>');
      bits.push(parcel);
      bits.push(`<textarea id="partyClues" maxlength="4000" placeholder="Clues">${esc(game.clues || '')}</textarea>`);
      bits.push('<button type="button" class="big" id="partyClueSave">Save</button>');
    } else bits.push(parcel);
    body.innerHTML = bits.join('');
    body.querySelector('#partyNew')?.addEventListener('click', () => send({ t: 'traitors', op: 'new-game' }));
    body.querySelector('#partySummon')?.addEventListener('click', () => send({ t: 'traitors', op: 'summon' }));
    body.querySelectorAll('[data-traitor]').forEach((b) => { b.onclick = () => send({ t: 'traitors', op: 'toggle-traitor', key: b.dataset.traitor }); });
    body.querySelectorAll('[data-banish]').forEach((b) => { b.onclick = () => send({ t: 'traitors', op: 'banish', key: b.dataset.banish }); });
    body.querySelectorAll('[data-murder]').forEach((b) => { b.onclick = () => send({ t: 'traitors', op: 'murder', key: b.dataset.murder }); });
    body.querySelectorAll('[data-undo]').forEach((b) => { b.onclick = () => send({ t: 'traitors', op: 'undo', key: b.dataset.undo }); });
    body.querySelector('#partyParcel')?.addEventListener('click', () => send({ t: 'traitors', op: 'parcel' }));
    body.querySelector('#partyVote')?.addEventListener('click', () => send({ t: 'traitors', op: 'round-open' }));
    body.querySelector('#partyReveal')?.addEventListener('click', () => send({ t: 'traitors', op: 'round-reveal' }));
    body.querySelectorAll('[data-pick]').forEach((b) => { b.onclick = () => send({ t: 'traitors', op: 'round-reveal', pick: b.dataset.pick }); });
    body.querySelector('#partyClueSave')?.addEventListener('click', () => send({ t: 'traitors', op: 'clue-note', text: body.querySelector('#partyClues')?.value || '' }));
  }

  function focusedInPanel() {
    const el = document.activeElement;
    const box = el && (panel.contains(el) || statusPanel.contains(el));
    return !!(box && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT'));
  }

  let wasVote = false;
  let drawn = '';
  const signature = (v) => JSON.stringify(v ? { ...v, parcel: v.parcel ? { running: v.parcel.running } : null } : null);
  function setView(next) {
    const opening = !wasVote && next?.vote?.open;
    wasVote = !!next?.vote?.open;
    view = next;
    renderChrome();
    const sig = signature(view);
    if (sig !== drawn && !focusedInPanel()) { drawn = sig; renderPanel(); }
    if (opening) panel.classList.add('open');
  }
  setInterval(() => { if (view?.guess?.endsAt) { clock.hidden = false; clock.textContent = clockText(view.guess.endsAt, Date.now()); } }, 250);

  return {
    setView,
    close() { panel.classList.remove('open'); },
    pressPanel() {
      if (!view?.host) { statusPanel.classList.add('open'); return; }
      panel.classList.add('open');
      // The lectern still starts Who Am I. A second press while the clock is running leaves it alone.
      if (view.guess?.endsAt > Date.now()) return;
      send({ t: 'traitors', op: 'guess-start' });
    },
    foundName(id) { return view?.presents?.found?.find((f) => f.id === id)?.byName || ''; },
  };
}
