import { joinView, playerView, roster, tvPages, tvView } from './views.js';
import { createEditor, hostView, renderLive } from './host.js';

const role = location.pathname.split('/')[1] || 'player';
document.body.className = role;
const app = document.querySelector('#app');
const network = document.querySelector('#network');
const notice = document.querySelector('#notice');
const auth = { role };
if (role === 'host') {
  if (location.hash) {
    sessionStorage.setItem('host', location.hash.slice(1));
    history.replaceState(null, '', '/host');
  }
  auth.secret = sessionStorage.getItem('host');
} else if (role === 'player') auth.token = localStorage.getItem('aliplash');

const socket = io({ auth });
let state, editor, viewKey, endsAt, notificationTimer, slideTimer, slideIndex = 0;

function notify(message) {
  clearTimeout(notificationTimer);
  notice.textContent = message;
  notice.hidden = false;
  notificationTimer = setTimeout(() => notice.hidden = true, 4500);
}

function send(action, data = {}, done) {
  if (!socket.connected) return notify('Disconnected. Wait for the game to reconnect.');
  socket.timeout(6000).emit('action', { action, step: state.step, ...data }, (err, response) => {
    if (err) return notify('No confirmation from the host. Check your connection.');
    if (response.error) return notify(response.error);
    notice.hidden = true;
    done?.(response);
  });
}

function player(s) {
  const key = s.me ? `${s.step}-${s.me.status}` : 'join';
  if (viewKey !== key) {
    viewKey = key;
    app.innerHTML = s.me ? playerView(s) : joinView();
    window.scrollTo(0, 0);
    const join = document.querySelector('#join');
    if (join) join.onsubmit = event => {
      event.preventDefault();
      send('join', { name: join.elements.name.value }, ({ token }) => {
        socket.auth.token = token;
        localStorage.setItem('aliplash', token);
      });
    };
    const answer = document.querySelector('#answer');
    if (answer) answer.onsubmit = event => {
      event.preventDefault();
      send('submit', { answer: answer.elements.answer.value });
    };
    document.querySelector('#skip')?.addEventListener('click', () => send('submit', { skip: true }));
    const vote = document.querySelector('#vote');
    if (vote) {
      const votes = [];
      const required = s.me.required;
      const options = vote.querySelectorAll('.option');
      for (const option of options) option.onclick = () => {
        const id = option.dataset.choice;
        if (votes.includes(id)) votes.splice(votes.indexOf(id), 1);
        else {
          if (votes.length === required) votes.pop();
          votes.push(id);
        }
        for (const item of options) {
          const rank = votes.indexOf(item.dataset.choice) + 1;
          item.setAttribute('aria-pressed', Boolean(rank));
          item.firstElementChild.textContent = rank || '';
        }
        vote.querySelector('.primary').disabled = votes.length !== required;
      };
      vote.onsubmit = event => {
        event.preventDefault();
        send('submit', { votes });
      };
    }
  }
  const entry = document.querySelector('#answer, #vote');
  if (entry) {
    entry.hidden = !s.remaining;
    document.querySelector('#expired').hidden = Boolean(s.remaining);
  }
  const count = s.online.length;
  const attendance = document.querySelector('#attendance');
  if (attendance) attendance.textContent = count ? `${count} player${count === 1 ? '' : 's'} online` : 'Be the first to join';
  const friends = document.querySelector('#friends');
  if (friends) friends.innerHTML = `<small>${count} in the lobby</small>${roster(s.online)}`;
}

function paginate() {
  clearInterval(slideTimer);
  const pages = tvPages(state);
  if (!pages.length) return;
  function show() {
    slideIndex %= pages.length;
    document.querySelector('#slides').replaceChildren(pages[slideIndex]);
    document.querySelector('#page').textContent = pages.length > 1 ? `${slideIndex + 1} / ${pages.length}` : '';
  }
  show();
  if (pages.length > 1) slideTimer = setInterval(() => {
    if (!state.paused) {
      slideIndex++;
      show();
    }
  }, 5000);
}

const voice = role === 'tv' ? new Audio() : null;
let lastCue, soundChecked = false;

function tvSound(s) {
  const button = document.querySelector('#sound');
  if (!button || s.paused) {
    voice.pause();
    lastCue = undefined;
    return;
  }
  const lobby = s.phase === 'lobby';
  const cue = lobby ? 'check' : `${s.step}:${s.replays}`;
  if (lobby && soundChecked) button.textContent = 'Sound on · Test again';
  async function play() {
    lastCue = cue;
    voice.src = `/speech/${lobby ? 'check' : s.step}`;
    try {
      await voice.play();
      if (lobby) soundChecked = true;
      button.textContent = lobby ? 'Sound on · Test again' : 'Replay word';
    } catch (error) {
      if (error.name === 'AbortError') return;
      if (error.name === 'NotAllowedError') {
        button.textContent = 'Click to play the word';
      } else {
        console.error('TV audio failed:', error);
        button.textContent = 'Sound failed · Retry';
        notify('Check the Mac voice or have the host read aloud.');
      }
    }
  }
  button.onclick = play;
  if (!lobby && cue !== lastCue) play();
}

function tv(s) {
  if (s.step !== viewKey || s.phase === 'lobby') {
    viewKey = s.step;
    app.innerHTML = tvView(s);
    slideIndex = 0;
    paginate();
    document.fonts.ready.then(paginate);
  }
  const online = document.querySelector('#online');
  if (online) online.textContent = `${s.online.length} online`;
  tvSound(s);
}

function host(s) {
  if (!editor) {
    app.innerHTML = hostView();
    editor = createEditor(send, notify);
    document.querySelector('#live').onclick = event => {
      const action = event.target.closest('button')?.dataset.control;
      if (!action) return;
      if (action === 'next' && ['lobby', 'results'].includes(state.phase) && editor.dirty) {
        return notify('Apply or discard your edits first.');
      }
      if (action === 'early' && !confirm('End this phase now with the responses received?')) return;
      send(action);
    };
  }
  renderLive(s);
  editor.update(s);
}

function tick() {
  const clock = document.querySelector('.clock');
  if (!clock) return;
  const ms = state.paused ? state.remaining : endsAt - performance.now();
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  clock.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  clock.classList.toggle('urgent', seconds <= 10);
}

function status(message) {
  network.textContent = message;
  network.hidden = !message;
  app.inert = Boolean(message);
}

socket.on('disconnect', () => status('Disconnected · Reconnecting…'));
socket.on('connect_error', error => status(socket.active ? 'Connecting to the game…' : error.message));
socket.on('state', s => {
  if (state?.step !== s.step) notice.hidden = true;
  state = s;
  endsAt = performance.now() + s.remaining;
  status(s.paused && role !== 'host' ? 'Game paused' : '');
  ({ player, tv, host })[role](s);
  const bar = document.querySelector('progress');
  if (bar) {
    const { done, total } = s.progress;
    bar.max = total || 1;
    bar.value = done;
    document.querySelector('.count').textContent = `${done} / ${total} ${s.phase === 'write' ? 'submitted' : 'voted'}`;
    tick();
  }
});
setInterval(tick, 200);
if (role === 'tv') window.addEventListener('resize', () => state && paginate());
