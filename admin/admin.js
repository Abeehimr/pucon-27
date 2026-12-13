const status = document.querySelector('#status');
const dashboard = document.querySelector('#dashboard');
const connection = document.querySelector('#connection');
const events = document.querySelector('#events');
const lock = document.querySelector('#lock');

async function load() {
  try {
    const token = new URLSearchParams(location.hash.slice(1)).get('token');
    if (token) {
      history.replaceState(null, '', '/');
      const opened = await fetch('/api/session', {
        method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({token}),
      });
      if (!opened.ok) throw new Error((await opened.json()).detail);
    }
    const response = await fetch('/api/dashboard');
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail);
    connection.textContent = `${data.actor} connected to ${data.database}`;
    for (const event of data.events) {
      const row = document.createElement('li');
      const timestamp = new Date(event.occurred_at).toLocaleString();
      row.textContent = `${timestamp} — ${event.actor} opened an admin session`;
      events.append(row);
    }
    status.textContent = 'Local admin session active.';
    dashboard.hidden = false;
  } catch (error) {
    status.textContent = error.message || 'Could not open local admin.';
  }
}

lock.addEventListener('click', async () => {
  try {
    const response = await fetch('/api/logout', {method: 'POST'});
    if (!response.ok) throw new Error();
    dashboard.hidden = true;
    connection.textContent = '';
    events.replaceChildren();
    status.textContent = 'Session locked. Restart the local app for a fresh launch link.';
  } catch {
    status.textContent = 'Could not lock the session. Stop the local app from the terminal.';
  }
});

load();
