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

export function eligible(module, semester) {
  if (semester === null) return module.allow_non_students;
  return Number.isInteger(semester) && semester >= (module.min_semester ?? 1) && semester <= (module.max_semester ?? 8);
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
  if (!details.full_name || !/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(details.email ?? '')
      || !/^(?:03|\+923)[0-9]{9}$/.test(details.phone ?? '')) {
    throw new Error('Enter a name, a valid email address and a Pakistani mobile number.');
  }
  details.semester = details.semester === 'nonstudent' ? null : Number(details.semester);
  if (details.semester !== null && (!details.institution || !details.degree)) {
    throw new Error('Enter the institution and degree for each student.');
  }
  return details;
}

export function registrationSteps(module, count) {
  if (!module) return ['module'];
  return ['module', ...(module.max_team_size > 1 ? ['team'] : []),
    ...Array.from({length: count}, (_, index) => 'participant-' + (index + 1)), 'discount', 'payment'];
}

export function firstIncomplete(draft, module) {
  if (!module) return 'module';
  if (module.max_team_size > 1 && !draft.team) return 'team';
  for (let index = 0; index < draft.count; index += 1) {
    if (!draft.members[index]?.complete) return 'participant-' + (index + 1);
  }
  return draft.discountReady ? 'payment' : 'discount';
}
