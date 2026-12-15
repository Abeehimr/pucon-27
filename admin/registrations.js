const currency = new Intl.NumberFormat('en-PK', { style: 'currency', currency: 'PKR' });
const amount = paisa => currency.format(paisa / 100);

async function request(path, method = 'GET', body) {
  const response = await fetch('/api/registrations' + path, {
    method,
    ...(body ? { headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body) } : {}),
  });
  if (response.status === 204) return;
  const payload = await response.json();
  if (response.ok) return payload;
  const errors = payload.detail;
  throw new Error(Array.isArray(errors) ? errors.map(error => error.msg).join(' ') : errors || 'Registration request failed.');
}

export function adminRegistrations() {
  const find = selector => document.querySelector(selector);
  const status = find('#registration-admin-status');
  const detailPanel = find('#registration-detail');
  const actions = find('#registration-actions');
  const payment = find('#payment-correction');
  const transition = find('#payment-status-form');
  const confirm = find('#confirm-payment');
  const roster = find('#roster-correction');
  const cardSearch = find('#card-search');
  const results = find('#card-results');
  const correction = find('#card-correction');
  const receipt = find('#admin-receipt');
  const receiptStatus = find('#receipt-feedback');
  const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  let opened;
  let editingCard;
  let selection = 0;
  let busy = false;

  for (let n = 1; n <= 8; n += 1) correction.elements.semester.add(new Option(String(n), String(n)));

  function clear() {
    selection += 1;
    opened = undefined;
    editingCard = undefined;
    detailPanel.hidden = true;
    receipt.hidden = true;
    receipt.onload = null;
    receipt.onerror = null;
    receipt.removeAttribute('src');
    find('#registration-members').replaceChildren();
    results.replaceChildren();
    results.closest('.report-table-wrap').hidden = true;
    correction.reset();
    correction.hidden = true;
    for (const panel of actions.querySelectorAll('details')) panel.open = false;
  }

  function render(data) {
    const title = find('#registration-title');
    title.textContent = data.team_name || data.module_slug.split('-').join(' ');
    const statusChip = find('#entry-status');
    statusChip.textContent = data.status;
    statusChip.dataset.status = data.status;
    const bill = find('#registration-bill');
    bill.replaceChildren();
    for (const [label, value] of [
      ['Original fee', amount(data.fee_paisa)], ['Amount due', amount(data.payable_paisa)],
      ['Amount received', amount(data.amount_paisa)], ['Registration ID', data.id],
    ]) {
      const item = document.createElement('div');
      const title = document.createElement('dt');
      const metric = document.createElement('dd');
      title.textContent = label;
      metric.textContent = value;
      item.append(title, metric);
      bill.append(item);
    }
    const list = find('#registration-flags');
    list.replaceChildren();
    for (const flag of [
      data.amount_mismatch && 'The paid amount differs from the submitted bill.',
      data.reference_reused && 'This transfer reference is used by another active entry.',
      data.roster_ineligible && 'An existing roster member is outside the module’s semester range.',
      data.review_bill && 'Captain or email-domain changes may affect discount eligibility. The submitted bill is preserved.',
    ].filter(Boolean)) {
      const item = document.createElement('li');
      item.textContent = flag;
      list.append(item);
    }
    list.hidden = !list.children.length;

    payment.elements.reference.value = data.transfer_reference;
    payment.elements.sender.value = data.sender_name;
    payment.elements.amount.value = (data.amount_paisa / 100).toFixed(2);
    roster.elements.team.value = data.team_name ?? '';
    roster.elements.members.value = data.members.map(member => member.id).join(', ');
    transition.elements.reason.value = '';
    confirm.hidden = data.status !== 'pending';
    confirm.disabled = data.amount_mismatch || data.reference_reused;
    transition.querySelector('[value="reverse"]').disabled = data.status !== 'confirmed';
    actions.hidden = data.status === 'cancelled';

    const members = find('#registration-members');
    members.replaceChildren();
    for (const member of data.members) {
      const row = members.insertRow();
      row.insertCell().textContent = member.full_name + (member.position === 0 ? ' · Captain' : '');
      row.insertCell().textContent = member.email;
      row.insertCell().textContent = member.phone;
      row.insertCell().textContent = member.semester ?? 'Nonstudent';
      const participantId = row.insertCell();
      participantId.className = 'participant-uuid';
      participantId.textContent = member.id;
      const actions = row.insertCell();
      if (data.status !== 'cancelled') {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'table-action';
        button.textContent = 'Correct card';
        button.addEventListener('click', () => {
          editingCard = member.id;
          for (const name of ['full_name', 'email', 'phone', 'semester', 'institution', 'degree']) {
            correction.elements[name].value = member[name] ?? '';
          }
          find('#card-correction-label').textContent = 'Correct card for ' + member.full_name;
          correction.hidden = false;
          correction.elements.full_name.focus();
        });
        actions.append(button);
      }
    }
    detailPanel.hidden = false;
    title.focus();
  }

  async function open(id, showReceipt = false) {
    if (!uuid.test(id)) { status.textContent = 'Enter a valid registration ID.'; return; }
    clear();
    const current = selection;
    status.textContent = 'Loading registration…';
    try {
      const data = await request('/' + id);
      if (current !== selection) return;
      opened = data;
      receiptStatus.textContent = '';
      render(data);
      status.textContent = '';
      if (showReceipt) viewReceipt();
    } catch (error) {
      if (current === selection) status.textContent = error.message;
    }
  }

  async function mutate(operation, message) {
    if (!opened || busy) return;
    const {id} = opened;
    busy = true;
    detailPanel.inert = true;
    status.textContent = 'Saving changes…';
    try {
      await operation('/' + id);
      if (opened?.id === id) {
        await open(id);
        if (opened?.id === id) status.textContent = message;
      }
    } catch (error) {
      status.textContent = error.message;
    } finally {
      detailPanel.inert = false;
      busy = false;
    }
  }

  confirm.addEventListener('click', () => {
    mutate(path => confirmPayment(path.slice(1)), 'Payment confirmed.');
  });
  function viewReceipt() {
    if (!opened) return;
    receiptStatus.textContent = 'Loading receipt…';
    receipt.onload = () => { receipt.hidden = false; receiptStatus.textContent = ''; };
    receipt.onerror = () => { receipt.hidden = true; receiptStatus.textContent = 'Receipt unavailable in this session.'; };
    receipt.src = '/api/registrations/' + opened.id + '/receipt';
  }
  find('#view-receipt').addEventListener('click', viewReceipt);

  payment.addEventListener('submit', event => {
    event.preventDefault();
    const input = payment.elements;
    const match = /^([0-9]+)(?:\.([0-9]{1,2}))?$/.exec(input.amount.value.trim());
    const paid = match ? Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0')) : 0;
    if (paid < 1 || paid > 2147483647) { status.textContent = 'Enter a valid amount in PKR.'; return; }
    mutate(path => request(path + '/payment', 'PUT', {
      transfer_reference: input.reference.value, sender_name: input.sender.value, amount_paisa: paid,
    }), 'Payment details saved.');
  });

  transition.addEventListener('submit', event => {
    event.preventDefault();
    const operation = event.submitter?.value;
    if (!operation) return;
    const reason = transition.elements.reason.value.trim() || null;
    if (operation !== 'confirm' && !reason) {
      status.textContent = 'Enter a reason for this action.';
      transition.elements.reason.focus();
      return;
    }
    const question = operation === 'cancel' ? 'Cancel this registration?' : 'Reverse this payment confirmation?';
    if (window.confirm(question)) {
      mutate(path => request(path + '/status', 'POST', {operation, reason}), 'Entry status updated.');
    }
  });

  roster.addEventListener('submit', event => {
    event.preventDefault();
    const input = roster.elements;
    const members = input.members.value.split(',').map(value => value.trim());
    if (members.some(value => !uuid.test(value))) {
      status.textContent = 'Enter participant UUIDs separated by commas, with the captain first.';
      return;
    }
    mutate(path => request(path + '/roster', 'PUT', {
      team_name: input.team.value.trim() || null, members,
    }), 'Roster saved.');
  });

  cardSearch.addEventListener('submit', async event => {
    event.preventDefault();
    const current = selection;
    try {
      const matches = await request('/cards?q=' + encodeURIComponent(cardSearch.elements.query.value.trim()));
      if (current !== selection) return;
      results.replaceChildren();
      results.closest('.report-table-wrap').hidden = !matches.length;
      for (const card of matches) {
        const row = results.insertRow();
        row.insertCell().textContent = card.full_name;
        row.insertCell().textContent = card.email;
        const participantId = row.insertCell();
        participantId.className = 'participant-uuid';
        participantId.textContent = card.id;
      }
      status.textContent = matches.length ? '' : 'No matching cards.';
    } catch (error) {
      if (current === selection) status.textContent = error.message;
    }
  });

  correction.addEventListener('submit', event => {
    event.preventDefault();
    if (!editingCard) return;
    const input = correction.elements;
    const fields = Object.fromEntries(['full_name', 'email', 'phone', 'institution', 'degree']
      .map(name => [name, input[name].value.trim() || null]));
    fields.semester = input.semester.value ? Number(input.semester.value) : null;
    mutate(() => request('/cards/' + editingCard, 'PUT', fields), 'Participant card corrected.');
  });

  function confirmPayment(id) {
    return request('/' + id + '/status', 'POST', {operation: 'confirm', reason: null});
  }

  return {open, clear, confirm: confirmPayment};
}
