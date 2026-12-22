export const modes = { ali: 'Aliplash', bluff: 'Bluff', who: 'Who Said It?', bee: 'Spelling Bee' };
export const h = value => String(value).replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const names = list => list.map(h).join(', ');
export const points = n => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
export const logo = `<div class="logo"><img src="/pals.svg" alt=""><div class="wordmark" data-label="ALIPLASH">ALIPLASH</div></div>`;
export const brand = `<div class="brand"><img src="/pals.svg" alt="">Aliplash</div>`;
export const arrow = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12h17m-7-7 7 7-7 7"/></svg>`;
const person = `<svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" aria-hidden="true"><circle cx="12" cy="7" r="4"/><path d="M4 21v-2a8 6 0 0 1 16 0v2z"/></svg>`;

export function joinView() {
  return `<div class="welcome">${logo}
    <form class="card stack" id="join">
      <h1>Join the party!</h1>
      <label>Your name
        <span class="name-input">${person}<input name="name" maxlength="20" autocomplete="nickname" placeholder="Enter your nickname" required></span>
      </label>
      <button class="primary">Join game ${arrow}</button>
    </form>
    <div class="attendance"><i></i><span id="attendance"></span></div>
  </div>`;
}

export function roster(online) {
  return `<div class="roster">${online.map(name => `<span>${h(name)}</span>`).join('')}</div>`;
}

export function heading(s) {
  return `<div class="eyebrow">Round ${s.number} &nbsp; / &nbsp; ${modes[s.mode]}</div>
    ${s.mode === 'bee' ? `<h1>Listen and spell!</h1><div class="story"><small>Meaning</small>${h(s.prompt)}</div>`
      : `<h1>${h(s.prompt)}</h1>`}${s.story ? `<div class="story">
      <small>Story ${s.story.index} of ${s.story.count}</small><h2>“${h(s.story.text)}”</h2></div>` : ''}`;
}

export function instructions(s) {
  if (s.phase === 'write') return {
    ali: 'Write your funniest answer.', bluff: 'Invent a convincing fake answer.',
    who: 'Share a story privately, or skip.', bee: 'Use American spelling.'
  }[s.mode];
  if (s.mode === 'who') return 'Who said it?';
  if (s.mode === 'bluff') return 'Which answer is true?';
  return s.me?.required === 1 ? 'Pick your favorite.' : 'Pick two favorites, best first.';
}

export function howToPlay({ mode, rules: r }) {
  let steps;
  switch (mode) {
    case 'ali':
      steps = [
        ['Write a joke', `You have ${r.write} seconds to answer the prompt. Everyone gets the same one.`],
        ['Pick two favorites', `You have ${r.vote} seconds. Tap your favorite first, then your runner-up. No voting for yourself!`],
        ['Win the room', `Your answer earns ${r.first} points per first-place vote and ${r.second} per second-place vote.`]
      ];
      break;
    case 'bluff':
      steps = [
        ['Make it believable', `Invent a fake answer in ${r.write} seconds. If you hit the truth, try another bluff.`],
        ['Spot the truth', `The real answer is mixed in with the fakes. You have ${r.vote} seconds to pick it for ${r.correct} points.`],
        ['Fool your friends', `Earn ${r.fooled} points for each player who picks your bluff. Identical bluffs split the points.`]
      ];
      break;
    case 'who':
      steps = [
        ['Share a story', `Answer privately in ${r.write} seconds. Skip any prompt you’d rather sit out.`],
        ['Guess the author', `Up to five stories appear one at a time. You have ${r.vote} seconds per story to pick who wrote it.`],
        ['See who knew', `Each correct guess earns ${r.correct} points. Sit out your own story. Everyone’s guesses are revealed.`]
      ];
      break;
    case 'bee':
      steps = [
        ['Listen closely', 'The TV will say the word, give its meaning, then say the word again.'],
        ['Spell it', `You have ${r.write} seconds to lock in one guess. Use American spelling. Capitalization doesn’t matter.`],
        ['Check your spelling', `The word appears when time runs out. Each exact spelling earns ${r.correct} points.`]
      ];
      break;
  }
  return `<ol class="rules">${steps.map(([title, detail], i) => `<li class="card">
    <span aria-hidden="true">${i + 1}</span><div><h2>${title}</h2><p>${detail}</p></div></li>`).join('')}</ol>`;
}

function intro(s) {
  return `<section class="intro">
    <div class="eyebrow">New game</div><h1>${modes[s.mode]}</h1>
    <small>How to play</small>${howToPlay(s)}
    <p class="badge">Waiting for the host to start</p>
  </section>`;
}

export const progress = `<div class="progress"><div class="clock"></div><div class="track">
  <div class="count"></div><progress></progress></div></div>`;

export function boardRows(board, final, field = 'total') {
  const sorted = [...board].sort((a, b) => b[field] - a[field]);
  return sorted.map(p => `<div class="score-row"><b>${sorted.findIndex(a => a[field] === p[field]) + 1}</b>
    <strong>${h(p.name)}</strong>${!final && p.gain ? `<em>+${points(p.gain)}</em>` : ''}
    <span>${points(p[field])}</span></div>`);
}

export function beeBoard(s) {
  return `<div class="card stack"><h2>Spelling Bee scores</h2>
    <div>${boardRows(s.result.board, false, 'bee').join('')}</div></div>`;
}

export function answerRows(s) {
  const answers = [...s.result.answers];
  if (s.mode === 'bluff') answers.sort((a, b) => a.authors.length - b.authors.length);
  return answers.map(a => `<div class="item ${!a.authors.length ? 'truth' : ''}">
    <small>${a.authors.length ? names(a.authors) : '✓ The truth'}</small>
    <strong>${h(a.text)}</strong>
    ${s.mode === 'ali' ? `<span>${a.first} first · ${a.second} second</span>` : ''}
    ${s.mode === 'bluff' ? `<span>${a.authors.length ? 'Fooled' : 'Correct'}: ${names(a.voters) || 'Nobody'}</span>` : ''}
  </div>`);
}

export function guessRows(story) {
  return story.guesses.map(g => `<div class="item ${g.guess === story.author ? 'truth' : ''}">
    ${h(g.voter)} → ${h(g.guess)}${g.guess === story.author ? ' ✓' : ''}</div>`);
}

function celebrate(title, winners) {
  return `<div class="victory"><small>${title}</small><h2>${names(winners) || 'No points this time'}</h2></div>`;
}

export function winners(s) {
  const final = s.phase === 'final';
  if (!final && s.mode === 'bee') {
    return `<div class="victory spelling"><small>Correct spelling</small><h2>${h(s.result.word)}</h2></div>
      <p>${h(s.prompt)}</p>`;
  }
  return final ? `${celebrate('Overall champion', s.overall)}
    <div class="champions">${Object.entries(s.leaders).map(([mode, list]) =>
      `<div><small>${modes[mode]}</small><strong>${names(list) || 'No points'}</strong></div>`).join('')}</div>`
    : celebrate(`Round ${s.number} winner`, s.result.winners);
}

function playerStage(s) {
  if (s.phase === 'intro') return intro(s);
  if (s.phase === 'lobby') return `${logo}<div class="card stack">
    <h1>You're in!</h1><p>Waiting for the host to start.</p>
    <div id="friends"></div></div>`;
  if (['results', 'final'].includes(s.phase)) {
    const final = s.phase === 'final';
    const spelling = !final && s.mode === 'bee';
    return `${winners(s)}${spelling ? `<p class="badge">${s.me.guess
      ? `${s.me.correct ? 'Correct!' : 'Not quite.'} You wrote “${h(s.me.guess)}”` : 'No spelling submitted.'}</p>
      ${beeBoard(s)}` : ''}<div class="card stack"><h2>${final ? 'Final scores' : 'Leaderboard'}</h2>
      <div>${boardRows(s.result.board, final).join('')}</div></div>
      ${final || spelling ? '' : `<section class="stack"><h2>${h(s.prompt)}</h2>${answerRows(s).join('') || 'No answers'}</section>`}`;
  }
  if (s.phase === 'reveal') return `${heading(s)}${celebrate('It was…', [s.story.author])}
    ${guessRows(s.story).join('') || 'No guesses'}`;
  let controls;
  if (s.me.status) {
    controls = `<div class="card stack"><h2>${h(s.me.status)}</h2>
      <p>${s.mode === 'bee' ? 'The spelling will appear when time is up.' : 'Waiting for the host to continue.'}</p></div>`;
  } else if (s.mode === 'bee') {
    controls = `<form id="answer" class="card stack"><label>${instructions(s)}
      <input name="answer" maxlength="60" placeholder="Type the word…" spellcheck="false"
        autocomplete="off" autocorrect="off" autocapitalize="none" required></label>
      <button class="primary">Lock in spelling ${arrow}</button></form>`;
  } else if (s.phase === 'write') {
    controls = `<form id="answer" class="card stack">
      <label>${instructions(s)}<textarea name="answer" maxlength="120" rows="3" placeholder="Type your answer…" required></textarea></label>
      <button class="primary">Submit answer ${arrow}</button>
      ${s.mode === 'who' ? '<button type="button" id="skip">Skip this prompt</button>' : ''}</form>`;
  } else {
    controls = `<form id="vote" class="stack ${s.mode === 'who' ? 'guess' : ''}"><h2>${instructions(s)}</h2>
      ${s.options.map(o => `<button type="button" class="option" aria-pressed="false" data-choice="${o.id}">
        <span class="rank"></span>${h(o.text)}</button>`).join('')}
      <div class="lock"><button class="primary" disabled>Lock in vote ${arrow}</button></div></form>`;
  }
  return `${progress}${heading(s)}${controls}<div id="expired" class="card stack" hidden>
    <h2>Time's up!</h2><p>Waiting for the host to continue.</p></div>`;
}

export function playerView(s) {
  return `<div class="player-wrap"><header>${s.phase === 'lobby' ? '' : brand}
    <div class="badge">${h(s.me.name)} · ${points(s.me.total)} pts</div></header>
    <section class="stack">${playerStage(s)}</section></div>`;
}

export function tvView(s) {
  if (s.phase === 'lobby') return `<div class="tv-lobby">
    <div>${logo}<div class="join-code card"><img src="/qr.svg" alt="Scan to join">
      <div><h2>Scan to join!</h2><strong>${h(s.url)}</strong></div></div></div>
    <div class="guests"><div class="eyebrow">In the lobby · ${s.online.length}</div>
      ${s.online.length ? roster(s.online) : '<h2>Waiting for players…</h2>'}
      ${s.soundCheck ? '<button id="sound">Test &amp; enable TV sound</button>' : ''}</div>
    </div>`;
  const top = `<header>${brand}${s.progress.done != null ? progress : '<div class="badge" id="online"></div>'}</header>`;
  if (s.phase === 'intro') return `${top}${intro(s)}`;
  const body = `<div id="slides"></div><footer id="page"></footer>`;
  if (s.phase === 'final' || s.phase === 'results') return `${top}${winners(s)}${body}`;
  if (s.mode === 'bee') return `${top}${heading(s)}<h2 class="task">${instructions(s)}</h2>
    <button id="sound">Play word</button><img class="writing" src="/pals.svg" alt="">`;
  if (s.phase === 'reveal') return `${top}${heading(s)}${celebrate('It was…', [s.story.author])}${body}`;
  return `${top}${heading(s)}<h2 class="task">${instructions(s)}</h2>
    ${s.phase === 'write' ? '<img class="writing" src="/pals.svg" alt="">' : body}`;
}

// Measure the actual card heights: long names and answers get fewer rows per TV page.
export function tvPages(s) {
  const slides = document.querySelector('#slides');
  const guests = document.querySelector('.guests');
  if (guests) {
    const roster = guests.querySelector('.roster');
    if (roster) {
      roster.style.fontSize = '';
      if (guests.offsetHeight > innerHeight * .94) {
        roster.style.fontSize = `${parseFloat(getComputedStyle(roster).fontSize) * innerHeight * .88 / guests.offsetHeight}px`;
      }
    }
  }
  if (!slides) return [];
  // Leave space for the cards even with long prompts or many tied winners.
  for (const block of document.querySelectorAll('#app > :is(h1,.victory,.champions,.story)')) {
    block.style.zoom = '';
    if (block.offsetHeight > innerHeight * .16) block.style.zoom = innerHeight * .16 / block.offsetHeight;
  }
  const pages = [];
  function add(title, rows, type) {
    let page;
    const start = () => {
      slides.innerHTML = `<section><small>${title}</small><div class="grid ${type}"></div></section>`;
      page = slides.firstChild;
      pages.push(page);
    };
    start();
    for (const row of rows.length ? rows : ['<p>Nothing submitted</p>']) {
      const grid = page.lastChild;
      grid.insertAdjacentHTML('beforeend', row);
      if (grid.children.length > 1 && page.offsetHeight > slides.clientHeight) {
        const last = grid.lastChild;
        start();
        page.lastChild.append(last);
      }
    }
  }
  if (s.phase === 'vote') {
    add(s.mode === 'who' ? 'Players' : 'Answers',
      s.options.map(o => `<div class="item"><strong>${h(o.text)}</strong></div>`), s.mode === 'who' ? 'people' : '');
  } else if (s.phase === 'reveal') add('The guesses', guessRows(s.story), 'people');
  else {
    if (s.phase === 'results') {
      if (s.mode === 'bee') add('Spelling Bee scores', boardRows(s.result.board, false, 'bee'), 'scores');
      else add('The answers', answerRows(s), '');
    }
    add('Leaderboard', boardRows(s.result.board, s.phase === 'final'), 'scores');
  }
  return pages;
}
