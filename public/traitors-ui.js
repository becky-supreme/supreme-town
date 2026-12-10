// The Christmas party panel. Drawing the castle stays in the 3D view; this is
// only the buttons and the private role card.

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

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
    #btnParty { position: fixed; top: 78px; left: 14px; z-index: 8; border: 1px solid #4a2030; background: rgba(22,16,28,.92); color: #f3e2a4; border-radius: 999px; padding: 4px 12px; font-weight: 700; }
    #btnParty.on { background: #6e1020; border-color: #c9a227; }
    #partyRole { position: fixed; top: 12px; right: 14px; z-index: 9; max-width: min(280px, calc(100vw - 28px)); border-radius: 14px; padding: 8px 12px; color: #f6efe2; box-shadow: 0 8px 24px rgba(0,0,0,.35); }
    #partyRole[data-role="traitor"] { background: rgba(74, 16, 24, .94); border: 1px solid #c9a227; }
    #partyRole[data-role="faithful"] { background: rgba(16, 48, 36, .94); border: 1px solid #3ecf8e; }
    #partyRole b { display: block; font-size: 15px; }
    #partyRole small { display: block; color: #e6d7c4; margin-top: 2px; }
    #partyClock, #partyBanner { position: fixed; left: 50%; transform: translateX(-50%); z-index: 9; pointer-events: none; background: rgba(20, 8, 12, .92); color: #f3e2a4; border: 1px solid #6e1020; border-radius: 999px; padding: 6px 14px; font-weight: 800; letter-spacing: .03em; }
    #partyClock { top: 116px; }
    #partyBanner { top: 154px; font-weight: 650; font-size: 13px; }
    #partyPanel { position: fixed; top: 108px; right: 12px; bottom: 88px; width: min(340px, calc(100vw - 24px)); z-index: 12; display: none; flex-direction: column; background: rgba(22, 16, 28, .97); border: 1px solid #4a2030; border-radius: 16px; box-shadow: 0 16px 40px rgba(0,0,0,.45); }
    #partyPanel.open { display: flex; }
    #partyPanel header { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-bottom: 1px solid #3a2430; }
    #partyPanel header h2 { margin: 0; font-size: 16px; flex: 1; }
    #partyPanel header button { border: 0; background: transparent; color: inherit; font-size: 20px; }
    #partyBody { overflow: auto; padding: 12px; display: flex; flex-direction: column; gap: 10px; }
    #partyBody h3 { margin: 8px 0 0; font-size: 13px; letter-spacing: .04em; text-transform: uppercase; color: #e7c56a; }
    #partyBody p, #partyBody li { margin: 0; color: #e6d7c4; }
    #partyBody .row { display: flex; gap: 6px; align-items: center; }
    #partyBody button, #partyBody select { border: 1px solid #4a3040; background: #2a2030; color: inherit; border-radius: 8px; padding: 6px 8px; }
    #partyBody button.primary { background: #6e1020; border-color: #6e1020; color: #f3e2a4; font-weight: 700; }
    #partyBody button.summon { width: 100%; background: #c9a227; border-color: #e7c56a; color: #1a1008; font-weight: 800; font-size: 15px; padding: 12px 10px; }
    #partyBody input.minutes { width: 4.5em; }
    #partyBody button.good { background: #1f6b45; border-color: #1f6b45; }
    #partyBody textarea, #partyBody input { width: 100%; box-sizing: border-box; background: #1a1218; border: 1px solid #4a3040; border-radius: 8px; color: inherit; padding: 7px 8px; }
    #partyBody .person { display: flex; justify-content: space-between; gap: 8px; align-items: center; padding: 4px 0; border-bottom: 1px solid rgba(255,255,255,.06); }
    #partyTally { position: fixed; top: 48px; left: 14px; z-index: 8; background: rgba(15,12,30,.8); border: 1px solid #3a3363; border-radius: 999px; padding: 4px 10px; font-weight: 700; }
    #voteBar { position: fixed; left: 50%; top: 168px; transform: translateX(-50%); z-index: 15; width: min(560px, calc(100vw - 24px)); background: rgba(22,10,14,.96); border: 1px solid #c9a227; border-radius: 16px; padding: 12px 14px; display: flex; flex-direction: column; gap: 8px; color: #f6efe2; box-shadow: 0 12px 32px rgba(0,0,0,.45); }
    #voteBar[hidden] { display: none !important; }
    #voteBar b { font-size: 16px; }
    #voteBar p { margin: 0; color: #e6d7c4; }
    #voteBar .names { display: flex; flex-wrap: wrap; gap: 6px; }
    #voteBar button { border: 1px solid #4a3040; background: #2a2030; color: #f6efe2; border-radius: 999px; padding: 8px 12px; font-weight: 700; }
    #voteBar button.primary { background: #6e1020; border-color: #c9a227; }
  `;
  document.head.append(style);

  const btn = document.createElement('button');
  btn.id = 'btnParty';
  btn.type = 'button';
  btn.title = 'Christmas party';
  btn.textContent = 'Party';
  document.body.append(btn);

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
  panel.innerHTML = '<header><h2>Christmas party</h2><button type="button" id="partyClose" aria-label="Close">×</button></header><div id="partyBody"></div>';
  document.body.append(role, clock, banner, tally, voteBar, panel);
  panel.querySelector('#partyClose').onclick = () => panel.classList.remove('open');
  btn.onclick = () => panel.classList.toggle('open');

  let view = null;
  const me = () => getMe();
  const players = () => [...getPlayers().values()];
  const nameOf = (id) => players().find((p) => p.id === id)?.name || 'Someone';

  function renderChrome() {
    const mine = me();
    btn.hidden = !mine;
    btn.classList.toggle('on', !!(view?.vote?.open || view?.parcel?.running || view?.guess));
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

  function renderVoteBar(mine) {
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

  function renderPanel() {
    const body = panel.querySelector('#partyBody');
    const mine = me();
    if (!view || !mine) { body.innerHTML = ''; return; }
    const bits = [];
    bits.push(`<p>Presents found: ${view.presents.found.length} of ${view.presents.total}.</p>`);
    if (view.presents.found.length) {
      const counts = new Map();
      for (const f of view.presents.found) counts.set(f.byName, (counts.get(f.byName) || 0) + 1);
      bits.push(`<ul>${[...counts.entries()].map(([n, c]) => `<li>${esc(n)}: ${c}</li>`).join('')}</ul>`);
    }
    if (view.yourClues?.length) {
      bits.push('<h3>Your clues</h3>');
      for (const c of view.yourClues) bits.push(`<p><b>Group ${c.group}.</b> ${esc(c.text)}</p>`);
    } else if (view.awards?.length) {
      bits.push(`<p>${view.cluesFound} of ${view.clueLimit} clues have been given out.</p>`);
    }
    if (view.guess?.youAreGuesser) bits.push(`<p>You are the guesser for group ${view.guess.youAreGuesser}. Your pillar will not show you the name.</p>`);
    else if (view.guess) bits.push('<p>To be the guesser, walk up to your room\'s pillar and press E. Everyone else who stands there can read the name.</p>');
    if (view.vote?.open && !view.host) bits.push('<p>The ballot is beside the cameras. Click a name. Only the host sees how anyone voted.</p>');
    if (!view.host) {
      if (view.codeEnabled) bits.push('<p><button type="button" id="partyCodeShow">I have the host code</button></p><div id="partyCodeBox" hidden><input id="partyCode" type="password" maxlength="80" placeholder="Host code" autocomplete="off"><button type="button" class="primary" id="partyHost">Become the host</button></div>');
    } else {
      bits.push('<h3>You are the host</h3>');
      bits.push('<button type="button" class="summon" id="partySummon">Summon to the Round Table</button>');
      bits.push('<p>Seats everyone who is still in. Anyone you have marked out stands beside the table.</p>');
      bits.push('<h3>Roles</h3><p>Each person only sees their own. Traitors see each other.</p>');
      for (const p of players()) {
        const cur = view.roles?.[p.id] || '';
        bits.push(`<div class="person"><span>${esc(p.name)}</span><select data-role="${esc(p.id)}"><option value="">Unassigned</option><option value="faithful"${cur === 'faithful' ? ' selected' : ''}>Faithful</option><option value="traitor"${cur === 'traitor' ? ' selected' : ''}>Traitor</option></select></div>`);
      }
      bits.push('<button type="button" class="primary" id="partyRoles">Save roles</button>');
      bits.push('<h3>Round Table</h3>');
      bits.push('<div class="row"><button type="button" class="primary" id="partyVote">Open vote</button><button type="button" id="partyReveal">Reveal vote</button></div>');
      bits.push('<p>Reveal shows you the tally. Players only see that their vote is locked in.</p>');
      if (view.vote && !view.vote.open && view.vote.tally?.length) {
        bits.push('<h3>Last tally</h3>');
        for (const row of view.vote.tally) bits.push(`<p>${esc(row.name)}: ${row.votes}</p>`);
        for (const b of view.vote.ballots || []) bits.push(`<p>${esc(b.voterName)} voted for ${esc(b.targetName)}</p>`);
      }
      bits.push('<h3>Out of the round</h3><p>Out players leave the ballot and stay out until you restore them.</p>');
      for (const p of players()) {
        const marked = view.out?.find((o) => o.id === p.id);
        if (marked) {
          bits.push(`<div class="person"><span>${esc(p.name)} · ${esc(marked.reason || 'out')}</span></div>`);
          bits.push(`<div class="row"><button type="button" data-restore="${esc(p.id)}">Restore</button>${marked.shown ? '' : `<button type="button" data-reveal="${esc(p.id)}">Reveal Faithful or Traitor</button>`}</div>`);
        } else {
          bits.push(`<div class="row"><span>${esc(p.name)}</span><button type="button" data-out="${esc(p.id)}" data-reason="banished">Banish</button><button type="button" data-out="${esc(p.id)}" data-reason="murdered">Murder</button></div>`);
        }
      }
      bits.push('<h3>Pass the parcel</h3><p>Whoever is holding it when it stops gets a double vote in the next banishment.</p><button type="button" class="primary" id="partyParcel">Start pass the parcel</button>');
      bits.push('<h3>Who Am I</h3><p>Seven rooms. The clock starts at the length below (5 minutes unless you change it). Each room picks a guesser at its pillar. The name is on the pillar for everyone except that guesser. Each correct room earns the next clue, up to 7.</p>');
      bits.push(`<div class="row"><label for="partyMinutes">Minutes</label><input id="partyMinutes" class="minutes" type="number" min="1" max="30" value="${view.guessMinutes || 5}"><button type="button" id="partyGuessTime">Set time</button></div>`);
      if (view.foreheadNames) {
        bits.push('<p>Edit the seven names, or reshuffle them. A blank box goes back to the default. If you are the guesser, your own room stays hidden and is left as it is.</p>');
        view.foreheadNames.forEach((name, i) => {
          if (!name) bits.push(`<input data-name="${i}" maxlength="48" value="" placeholder="Room ${i + 1} hidden while you are the guesser" disabled>`);
          else bits.push(`<input data-name="${i}" maxlength="48" value="${esc(name)}" placeholder="Room ${i + 1}">`);
        });
        bits.push('<div class="row"><button type="button" id="partyNames">Save names</button><button type="button" id="partyShuffle">Reshuffle names</button></div>');
      }
      const clueCount = view.clueDrafts?.length || view.clueLimit || 7;
      for (let i = 0; i < clueCount; i++) {
        const text = view.clueDrafts?.[i] || '';
        bits.push(`<textarea data-clue="${i}" maxlength="240" placeholder="Clue ${i + 1}">${esc(text)}</textarea>`);
      }
      bits.push('<div class="row"><button type="button" id="partyClues">Save clues</button><button type="button" class="primary" id="partyGuess">Start Who Am I</button></div>');
      for (let g = 1; g <= (view.clueLimit || 7); g++) {
        const done = view.awards?.some((a) => a.group === g);
        bits.push(`<button type="button" data-mark="${g}" ${done ? 'disabled' : ''}>${done ? `Room ${g} has a clue` : `Room ${g} guessed right`}</button>`);
      }
      bits.push('<button type="button" id="partyGuessClear">End the round</button>');
      bits.push('<h3>Presents</h3><button type="button" id="partyPresents">Hide the presents again</button>');
      bits.push('<button type="button" id="partyClueReset">Reset clues</button>');
    }
    body.innerHTML = bits.join('');
    const showCode = body.querySelector('#partyCodeShow');
    if (showCode) showCode.onclick = () => { body.querySelector('#partyCodeBox').hidden = false; showCode.hidden = true; };
    const hostBtn = body.querySelector('#partyHost');
    if (hostBtn) hostBtn.onclick = () => send({ t: 'traitors', op: 'host', code: body.querySelector('#partyCode')?.value || '' });
    const saveRoles = body.querySelector('#partyRoles');
    if (saveRoles) saveRoles.onclick = () => {
      const roles = {};
      body.querySelectorAll('[data-role]').forEach((sel) => { if (sel.value) roles[sel.dataset.role] = sel.value; });
      send({ t: 'traitors', op: 'roles', roles });
    };
    body.querySelector('#partyVote')?.addEventListener('click', () => send({ t: 'traitors', op: 'vote-open' }));
    body.querySelector('#partyReveal')?.addEventListener('click', () => send({ t: 'traitors', op: 'vote-reveal' }));
    body.querySelectorAll('[data-out]').forEach((b) => { b.onclick = () => send({ t: 'traitors', op: 'out', id: b.dataset.out, reason: b.dataset.reason }); });
    body.querySelectorAll('[data-restore]').forEach((b) => { b.onclick = () => send({ t: 'traitors', op: 'restore', id: b.dataset.restore }); });
    body.querySelectorAll('[data-reveal]').forEach((b) => { b.onclick = () => send({ t: 'traitors', op: 'role-reveal', id: b.dataset.reveal }); });
    body.querySelector('#partyParcel')?.addEventListener('click', () => send({ t: 'traitors', op: 'parcel' }));
    body.querySelector('#partyNames')?.addEventListener('click', () => {
      const names = [...body.querySelectorAll('[data-name]')].map((el) => el.value);
      send({ t: 'traitors', op: 'names', names });
    });
    body.querySelector('#partyShuffle')?.addEventListener('click', () => send({ t: 'traitors', op: 'reshuffle' }));
    body.querySelector('#partyClues')?.addEventListener('click', () => {
      const clues = [...body.querySelectorAll('[data-clue]')].map((el) => el.value);
      send({ t: 'traitors', op: 'clues', clues });
    });
    body.querySelector('#partySummon')?.addEventListener('click', () => send({ t: 'traitors', op: 'summon' }));
    body.querySelector('#partyGuessTime')?.addEventListener('click', () => {
      send({ t: 'traitors', op: 'guess-time', minutes: Number(body.querySelector('#partyMinutes')?.value) });
    });
    body.querySelector('#partyGuess')?.addEventListener('click', () => {
      send({ t: 'traitors', op: 'guess-start', minutes: Number(body.querySelector('#partyMinutes')?.value) });
    });
    body.querySelectorAll('[data-mark]').forEach((b) => { b.onclick = () => send({ t: 'traitors', op: 'guess-mark', group: Number(b.dataset.mark) }); });
    body.querySelector('#partyGuessClear')?.addEventListener('click', () => send({ t: 'traitors', op: 'guess-clear' }));
    body.querySelector('#partyPresents')?.addEventListener('click', () => send({ t: 'traitors', op: 'presents-reset' }));
    body.querySelector('#partyClueReset')?.addEventListener('click', () => send({ t: 'traitors', op: 'clues-reset' }));
  }

  function focusedInPanel() {
    const el = document.activeElement;
    return !!(el && panel.contains(el) && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT'));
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
      panel.classList.add('open');
      if (!view?.host) return;
      // A second press while the clock is running would wipe the names.
      if (view.guess?.endsAt > Date.now()) return;
      send({ t: 'traitors', op: 'guess-start' });
    },
    foundName(id) { return view?.presents?.found?.find((f) => f.id === id)?.byName || ''; },
  };
}
