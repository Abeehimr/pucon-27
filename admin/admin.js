import { adminReporting } from './reporting.js';
import { adminRegistrations } from './registrations.js';
import { adminSettings } from './settings.js';

const status = document.querySelector('#status');
const dashboard = document.querySelector('#dashboard');
const connection = document.querySelector('#connection');
const events = document.querySelector('#events');
const lock = document.querySelector('#lock');

async function loadAudit() {
  const response = await fetch('/api/dashboard');
  const data = await response.json();
  if (!response.ok) throw new Error(data.detail);
  connection.textContent = `${data.actor} connected to ${data.database}`;
  const labels = {
    session_opened: 'opened an admin session',
    module_settings_updated: 'updated a module',
    discount_code_created: 'created a discount code',
    discount_code_disabled: 'disabled a discount code',
    participant_corrected: 'corrected a participant card',
    roster_corrected: 'corrected a roster',
    payment_corrected: 'corrected payment details',
    payment_confirmed: 'confirmed payment',
    payment_reversed: 'reversed confirmation',
    registration_cancelled: 'cancelled a registration',
  };
  events.replaceChildren();
  for (const event of data.events) {
    const row = document.createElement('li');
    const timestamp = new Date(event.occurred_at).toLocaleString();
    const target = event.resource_key ? ` · ${event.resource_key}` : '';
    row.textContent = `${timestamp} — ${event.actor} ${labels[event.action] ?? event.action}${target}`;
    events.append(row);
  }
}

function refreshAfterChange() {
  loadAudit().catch(() => { status.textContent = 'Changes saved. Audit events could not be refreshed.'; });
  reporting.reload();
}

const settings = adminSettings(refreshAfterChange);
const registrations = adminRegistrations(refreshAfterChange);
const reporting = adminReporting(registrations.open);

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
    await loadAudit();
    settings.load();
    reporting.reload();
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
    registrations.clear();
    reporting.clear();
    connection.textContent = '';
    events.replaceChildren();
    status.textContent = 'Session locked. Request a fresh launch link to reopen it.';
  } catch {
    status.textContent = 'Could not lock the session. Stop the local app from the terminal.';
  }
});

load();
