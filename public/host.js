import { arrow, beeBoard, boardRows, brand, h, howToPlay, modes, progress, roster, winners } from './views.js';

const labels = {
  write: 'Write (sec)', vote: 'Vote (sec)', first: 'First (pts)', second: 'Second (pts)',
  correct: 'Correct (pts)', fooled: 'Fooled (pts)'
};

export function hostView() {
  return `<header>${brand}<span class="badge">Host controls</span>
    <a href="/tv" target="_blank">TV view ↗</a><a href="/" target="_blank">Play ↗</a></header>
    <div class="dashboard"><section id="live" class="stack"></section>
    <section class="card stack" id="editor"></section></div>`;
}

export function renderLive(s) {
  const next = s.host.next;
  const ready = s.progress.ready;
  const spelling = s.mode === 'bee' && s.phase === 'write';
  const intro = s.phase === 'intro';
  const nextMode = s.host.pack.rounds[next]?.mode;
  const action = {
    lobby: 'Start game', intro: `Start ${modes[s.mode]}`,
    write: spelling ? 'Reveal spelling' : s.mode === 'who' ? 'Start guessing' : 'Start voting',
    vote: s.mode === 'who' ? 'Reveal author' : 'Show results',
    reveal: s.story?.index === s.story?.count ? 'Show results' : 'Next story',
    results: next === -1 ? 'Show champions' : nextMode !== s.mode ? 'Next game' : 'Next round'
  }[s.phase];
  const label = {
    lobby: 'Lobby', intro: 'How to play', write: 'Writing', vote: 'Voting', reveal: 'Author reveal', results: 'Results', final: 'Game over'
  }[s.phase];
  const disabled = s.paused || !ready || (intro && !s.online.length) ||
    (s.phase === 'lobby' && (next === -1 || !s.online.length));
  document.querySelector('#live').innerHTML = `
    <div class="eyebrow">${s.number ? `Round ${s.number} / ${modes[s.mode]} · ` : ''}${s.paused ? 'Paused' : label}</div>
    ${s.phase === 'lobby' ? `<h1>Ready to play?</h1><p>Players join at <strong>${h(s.url)}</strong></p>` : ''}
    ${intro ? '<p>Instructions are on the TV and phones. Start the timer when everyone is ready.</p>' : ''}
    ${s.phase === 'results' || s.phase === 'final' ? winners(s) : s.prompt ? `<h2>${h(s.prompt)}</h2>` : ''}
    ${s.story ? `<p>Story ${s.story.index}/${s.story.count}: “${h(s.story.text)}” ${h(s.story.author ?? '')}</p>` : ''}
    ${s.progress.done != null ? progress : ''}
    ${spelling ? `<p>American spelling only. Reveals automatically at zero.</p>
      <details><summary>Read aloud if TV sound fails</summary>${h(s.host.pack.rounds[s.host.cursor - 1].word)}</details>` : ''}
    ${action ? `<button class="primary" data-control="next" ${disabled ? 'disabled' : ''}>${action} ${arrow}</button>` : ''}
    <div class="actions">
      ${s.progress.done != null ? `<button data-control="extend">+15 sec</button>
        ${spelling ? `<button data-control="replay" ${s.paused ? 'disabled' : ''}>Replay on TV</button>` : ''}
        ${!ready && !s.paused ? '<button data-control="early">End early</button>' : ''}` : ''}
      ${s.number && !intro && s.phase !== 'final' ? `<button data-control="${s.paused ? 'resume' : 'pause'}">${s.paused ? 'Resume' : 'Pause'}</button>` : ''}
    </div>
    ${intro ? howToPlay(s) : next !== -1 ? `<p><small>Up next · ${modes[nextMode]}</small>${h(s.host.pack.rounds[next].prompt)}</p>` : ''}
    <details><summary>${s.online.length} online</summary>${roster(s.online)}</details>
    ${s.phase === 'results' && s.mode === 'bee' ? beeBoard(s) : ''}
    ${s.phase === 'results' ? `<details><summary>Leaderboard</summary>${boardRows(s.result.board, false).join('')}</details>` : ''}`;
}

export function createEditor(send, notify) {
  const editor = document.querySelector('#editor');
  let draft, host, revision, final, lobby, dirty = false;

  function changed() {
    dirty = true;
    editor.querySelector('#apply').disabled = false;
    editor.querySelector('#discard').hidden = false;
  }

  function renderQueue() {
    const rounds = draft.rounds.slice(host.cursor);
    editor.querySelector('#queue').innerHTML = rounds.map((r, i) => {
      const muted = r.skip || !draft.modes[r.mode].enabled;
      return `<div class="round ${muted ? 'muted' : ''}" data-index="${i + host.cursor}">
        <button data-edit="question" class="question"><small>${modes[r.mode]}${muted ? ' · Skipped' : ''}</small>${h(r.prompt)}</button>
        <div class="tools">
          <button data-edit="up" aria-label="Move up" ${i ? '' : 'disabled'}>↑</button>
          <button data-edit="down" aria-label="Move down" ${i < rounds.length - 1 ? '' : 'disabled'}>↓</button>
          <button data-edit="skip">${r.skip ? 'Restore' : 'Skip'}</button>
          <button data-edit="remove" aria-label="Remove round">×</button>
        </div></div>`;
    }).join('') || '<p>No upcoming rounds.</p>';
  }

  function render() {
    editor.innerHTML = `<h2>Question pack</h2>
      ${lobby ? `<div class="actions"><select aria-label="Saved packs" id="library">
        ${host.library.map(p => `<option value="${h(p.id)}">${h(p.name)}</option>`).join('')}</select>
        <button id="load">Load</button><button id="new">New pack</button>
        <label class="button">Import JSON<input type="file" id="import" accept=".json" hidden></label></div>` : ''}
      <input aria-label="Pack name" id="pack-name" maxlength="60" value="${h(draft.name)}" ${final ? 'readonly' : ''}>
      <div class="actions"><button id="save">Save a copy</button><button id="export">Export JSON</button></div>`;
    if (final) {
      editor.insertAdjacentHTML('beforeend', `<h2>Final scores</h2>${boardRows(final, true).join('')}`);
      return;
    }
    editor.insertAdjacentHTML('beforeend', `<details class="settings"><summary>Game modes, timers &amp; scoring</summary>
        ${Object.entries(draft.modes).map(([mode, config]) => `<fieldset data-mode="${mode}">
          <legend><label><input type="checkbox" name="enabled" ${config.enabled ? 'checked' : ''}> ${modes[mode]}</label></legend>
          <div class="fields">${Object.entries(config).filter(([field]) => field !== 'enabled').map(([field, value]) =>
            `<label>${labels[field]}<input type="number" name="${field}" value="${value}" min="${['write', 'vote'].includes(field) ? 1 : 0}"></label>`).join('')}</div>
        </fieldset>`).join('')}
      </details>
      <div class="actions"><h2>Upcoming</h2><button id="add">+ Add prompt</button></div>
      <p>Click a prompt to edit it. Changes apply to future rounds only.</p>
      <div id="queue"></div>
      <div class="apply actions"><button class="primary" id="apply" disabled>Apply changes</button><button id="discard" hidden>Discard</button></div>
      <dialog><form class="stack" id="question">
        <h2>Round editor</h2><label>Mode<select name="mode">${Object.entries(modes).map(([id, name]) =>
          `<option value="${id}">${name}</option>`).join('')}</select></label>
        <label><span id="prompt-label">Prompt</span><textarea name="prompt" maxlength="200" required></textarea></label>
        <div id="bee-fields" class="stack">
          <label>American spelling<input name="word" maxlength="60" autocorrect="off" spellcheck="false"></label>
          <label>Pronunciation hint for the voice (optional)<input name="pronunciation" maxlength="100"></label>
        </div>
        <div id="bluff-fields" class="stack">
          <label>Correct answer<input name="truth" maxlength="120"></label>
          <label>Accepted aliases (one per line)<textarea name="aliases"></textarea></label>
        </div>
        <div class="actions"><button class="primary">Done</button><button type="button" id="cancel">Cancel</button></div>
      </form></dialog>`);
    renderQueue();
    if (dirty) changed();
  }

  function editRound(index) {
    const form = editor.querySelector('#question');
    const dialog = form.closest('dialog');
    const r = draft.rounds[index] ?? { mode: 'ali', prompt: '' };
    const { mode, prompt, truth, aliases, word, pronunciation } = form.elements;
    mode.value = r.mode;
    prompt.value = r.prompt;
    truth.value = r.truth ?? '';
    aliases.value = (r.aliases ?? []).join('\n');
    word.value = r.word ?? '';
    pronunciation.value = r.pronunciation ?? '';
    mode.onchange = () => {
      const spelling = mode.value === 'bee';
      form.querySelector('#prompt-label').textContent = spelling ? 'Definition' : 'Prompt';
      form.querySelector('#bee-fields').hidden = !spelling;
      word.required = spelling;
      form.querySelector('#bluff-fields').hidden = mode.value !== 'bluff';
      truth.required = mode.value === 'bluff';
    };
    mode.onchange();
    form.onsubmit = event => {
      event.preventDefault();
      const round = { mode: mode.value, prompt: prompt.value, skip: r.skip };
      if (round.mode === 'bee') {
        round.word = word.value;
        round.pronunciation = pronunciation.value.trim();
      }
      if (round.mode === 'bluff') {
        round.truth = truth.value;
        round.aliases = aliases.value.split('\n').map(a => a.trim()).filter(Boolean);
      }
      draft.rounds[index] = round;
      dialog.close();
      changed();
      renderQueue();
    };
    dialog.showModal();
  }

  editor.oninput = event => {
    const input = event.target;
    const fieldset = input.closest('fieldset');
    if (input.id === 'pack-name') draft.name = input.value;
    else if (fieldset) {
      draft.modes[fieldset.dataset.mode][input.name] = input.type === 'checkbox' ? input.checked : input.valueAsNumber;
      if (input.type === 'checkbox') renderQueue();
    } else return;
    changed();
  };
  editor.onchange = async event => {
    if (event.target.id !== 'import') return;
    const file = event.target.files[0];
    if (!file) return;
    event.target.value = '';
    if (file.size > 800000) return notify('Choose a pack under 800 KB.');
    let pack;
    try {
      pack = JSON.parse(await file.text());
    } catch (error) {
      return notify(`Could not read JSON: ${error.message}`);
    }
    if (confirm('Replace the lobby queue with this pack?')) send('edit', { pack, revision });
  };
  editor.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    const { edit } = button.dataset;
    if (edit) {
      const i = Number(button.closest('.round').dataset.index);
      const rounds = draft.rounds;
      if (edit === 'question') return editRound(i);
      if (edit === 'skip') rounds[i].skip = !rounds[i].skip;
      if (edit === 'remove') rounds.splice(i, 1);
      if (edit === 'up' || edit === 'down') rounds.splice(i + (edit === 'up' ? -1 : 1), 0, rounds.splice(i, 1)[0]);
      changed();
      renderQueue();
    }
    switch (button.id) {
      case 'add': return editRound(draft.rounds.length);
      case 'cancel': return editor.querySelector('dialog').close();
      case 'new':
        if (dirty && !confirm('Discard unapplied changes?')) return;
        draft.name = 'New party';
        draft.rounds = [];
        dirty = true;
        return render();
      case 'load':
        if (confirm('Replace the lobby queue with the selected pack?')) {
          send('load', { id: editor.querySelector('#library').value, revision });
        }
        break;
      case 'apply': return send('edit', { pack: draft, revision }, () => notify('Changes applied.'));
      case 'discard':
        draft = structuredClone(host.pack);
        dirty = false;
        return render();
      case 'save':
        if (dirty) return notify('Apply changes before saving.');
        return send('save', { pack: draft }, ({ id }) => {
          const library = editor.querySelector('#library');
          if (library) library.add(new Option(draft.name, id, true, true));
          notify('Saved a copy in packs/.');
        });
      case 'export': {
        if (dirty) return notify('Apply changes before exporting.');
        const link = document.createElement('a');
        link.download = `${draft.name}.json`;
        link.href = URL.createObjectURL(new Blob([JSON.stringify(draft, null, 2)], { type: 'application/json' }));
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      }
    }
  });
  return {
    get dirty() { return dirty; },
    update(s) {
      host = s.host;
      lobby = s.phase === 'lobby';
      if (revision === host.revision && (s.phase !== 'final' || final)) return;
      if (s.phase === 'final') final = s.result.board;
      revision = host.revision;
      draft = structuredClone(host.pack);
      dirty = false;
      render();
    }
  };
}
