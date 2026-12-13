const labels = {
  full_name: 'Full name', email: 'Email', phone: 'Phone', semester: 'Semester',
  institution: 'Institution', degree: 'Degree',
};

export function showSavedDetails(target, details) {
  target.replaceChildren();
  for (const [key, title] of Object.entries(labels)) {
    const label = document.createElement('dt');
    const value = document.createElement('dd');
    label.textContent = title;
    value.textContent = details[key] ?? (key === 'semester' ? 'Nonstudent' : '—');
    target.append(label, value);
  }
  target.hidden = false;
}

export function fillSemesters(container) {
  const semester = container.querySelector('[data-card-field="semester"]');
  for (let n = 1; n <= 8; n += 1) semester.add(new Option(String(n), String(n)));
  semester.add(new Option('Nonstudent', 'nonstudent'));
}

export function readParticipantFields(container) {
  const fields = [...container.querySelectorAll('[data-card-field]')];
  for (const input of fields) {
    if (!input.reportValidity()) throw new Error('Check the participant details.');
  }
  const details = Object.fromEntries(fields.map(input => [input.dataset.cardField, input.value.trim() || null]));
  details.semester = details.semester === 'nonstudent' ? null : Number(details.semester);
  if (details.semester !== null && (!details.institution || !details.degree)) {
    throw new Error('Enter the institution and degree for each student.');
  }
  return details;
}

export function registrationRoster(origin, captainDraft) {
  const section = document.querySelector('#registration-roster');
  const rules = document.querySelector('#roster-rules');
  const rows = document.querySelector('#registration-teammates');
  const team = document.querySelector('#registration-team-name');
  const add = document.querySelector('#registration-add-teammate');
  const template = document.querySelector('#teammate-template');
  const teammateReaders = new Map();
  let module;

  function updateAdd() {
    add.disabled = !module || teammateReaders.size >= module.max_team_size - 1;
  }

  function addTeammate() {
    if (!module || add.disabled) return;
    const node = template.content.firstElementChild.cloneNode(true);
    const form = node.querySelector('form');
    const input = node.querySelector('[data-teammate-id]');
    const status = node.querySelector('[data-teammate-status]');
    const saved = node.querySelector('[data-teammate-saved]');
    const draft = captainDraft.cloneNode(true);
    draft.removeAttribute('id');
    for (const field of draft.querySelectorAll('[data-card-field]')) field.value = '';
    draft.hidden = true;
    node.querySelector('[data-teammate-fields]').append(draft);
    let lookup;
    let pending;

    function clear() {
      pending?.abort();
      pending = undefined;
      lookup = undefined;
      for (const field of draft.querySelectorAll('[data-card-field]')) field.value = '';
      saved.replaceChildren();
      saved.hidden = true;
      draft.hidden = true;
      status.textContent = '';
    }

    input.addEventListener('input', clear);
    node.querySelector('[data-remove-teammate]').addEventListener('click', () => {
      clear();
      teammateReaders.delete(node);
      node.remove();
      updateAdd();
      add.focus();
    });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      clear();
      const id = input.value.trim();
      const request = new AbortController();
      pending = request;
      status.textContent = 'Checking for a saved card…';
      try {
        const response = await fetch(origin + '/api/participants/lookup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          cache: 'no-store',
          signal: request.signal,
          body: JSON.stringify({ module_slug: module.slug, id_number: id }),
        });
        const data = await response.json();
        if (pending !== request) return;
        if (!response.ok) {
          status.textContent = data.detail || 'Could not look up participant.';
          return;
        }
        lookup = { id, saved: Boolean(data.card) };
        if (data.card) showSavedDetails(saved, data.card);
        else draft.hidden = false;
        status.textContent = data.card ? 'Saved card found. Contact organizers for corrections.'
          : 'Enter the new participant’s details.';
      } catch {
        if (pending === request) status.textContent = 'Could not look up participant. Try again.';
      } finally {
        if (pending === request) pending = undefined;
      }
    });

    teammateReaders.set(node, {
      clear,
      read() {
        if (!lookup) {
          input.focus();
          throw new Error('Look up each teammate before submitting.');
        }
        return { id_number: lookup.id, details: lookup.saved ? null : readParticipantFields(draft) };
      },
    });
    rows.append(node);
    updateAdd();
    input.focus();
  }

  add.addEventListener('click', addTeammate);

  return {
    setModule(selected) {
      for (const entry of teammateReaders.values()) entry.clear();
      teammateReaders.clear();
      rows.replaceChildren();
      team.value = '';
      module = selected;
      section.hidden = !selected || selected.max_team_size <= 1;
      if (selected) {
        const sizes = selected.min_team_size === selected.max_team_size ? String(selected.min_team_size)
          : `${selected.min_team_size}–${selected.max_team_size}`;
        const semesters = selected.min_semester === null ? ''
          : ` Semesters ${selected.min_semester}–${selected.max_semester} only.`;
        rules.textContent = `Team size: ${sizes}, including the captain.${semesters}`;
      }
      updateAdd();
    },
    read() {
      const count = 1 + teammateReaders.size;
      if (!module || count < module.min_team_size || count > module.max_team_size) {
        throw new Error('Add the number of teammates required by this module.');
      }
      if (count > 1 && !team.value.trim()) {
        team.focus();
        throw new Error('Enter a team name.');
      }
      return { team_name: team.value.trim() || null, teammates: [...teammateReaders.values()].map(entry => entry.read()) };
    },
  };
}
