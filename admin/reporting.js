const money = new Intl.NumberFormat('en-PK', { style: 'currency', currency: 'PKR' });
const dateTime = new Intl.DateTimeFormat('en-PK', {
  timeZone: 'Asia/Karachi', dateStyle: 'medium', timeStyle: 'short',
});
const currency = paisa => money.format(paisa / 100);
export const moduleName = slug => slug.split('-').map(part => part === 'and' ? part : part[0].toUpperCase() + part.slice(1)).join(' ');

export function adminReporting(navigate) {
  const find = selector => document.querySelector(selector);
  const form = find('#report-filters');
  const status = find('#report-status');
  const content = find('#report-content');
  const summary = find('#report-summary');
  const table = find('#report-rows');
  const previous = find('#report-prev');
  const next = find('#report-next');
  const pageLabel = find('#report-page');
  const feedback = find('#report-action-status');
  const csv = find('#report-csv');
  const lists = Object.fromEntries(['modules', 'institutions', 'days', 'discounts']
    .map(name => [name, find('#report-' + name)]));
  const selectPage = find('#report-select-page');
  const selectAll = find('#report-select-all');
  const selectedIds = new Set();
  const clearSelection = find('#report-clear-selection');
  const confirmSelected = find('#report-confirm-selected');
  const cancelSelected = find('#report-cancel-selected');
  const dialog = find('#registration-action-dialog');
  const actionForm = find('#registration-action-form');
  const actionSubmit = find('#registration-action-submit');
  const actionDismiss = find('#registration-action-dismiss');
  const actionError = find('#registration-action-error');
  let selected = {};
  let pageRows = [];
  let total = 0;
  let action;
  let acting = false;
  let selectingAll = false;
  let pageSize = 25;
  let page = 1;
  let pending;
  let view;

  for (let n = 1; n <= 8; n += 1) form.elements.semester.add(new Option(String(n), String(n)));

  function drawTable(body, entries, columns, values) {
    body.replaceChildren();
    if (!entries.length) {
      const cell = body.insertRow().insertCell();
      cell.colSpan = columns;
      cell.textContent = 'No matching data.';
      return;
    }
    for (const entry of entries) {
      const row = body.insertRow();
      for (const value of values(entry)) row.insertCell().textContent = value;
    }
  }

  async function post(path, payload, signal) {
    const response = await fetch(path, {
      method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(payload), signal,
    });
    if (!response.ok) {
      const error = await response.json();
      throw new Error(typeof error.detail === 'string' ? error.detail : 'This action could not be completed.');
    }
    return response;
  }

  function iconControl(tag, icon, label) {
    const control = document.createElement(tag);
    control.className = 'table-action icon-action';
    control.setAttribute('aria-label', label);
    control.title = label;
    control.append(find('#registration-icon-' + icon).content.cloneNode(true));
    return control;
  }

  function actionLink(path, icon, label) {
    const link = iconControl('a', icon, label);
    link.href = path;
    link.dataset.adminLink = '';
    return link;
  }

  function actionButton(type, row, label) {
    const button = iconControl('button', type, label);
    button.type = 'button';
    button.addEventListener('click', () => confirmAction(type, [row.id], row.team_name || moduleName(row.module_slug)));
    return button;
  }

  function syncSelection() {
    const pageCount = pageRows.filter(row => selectedIds.has(row.id)).length;
    for (const checkbox of table.querySelectorAll('[data-select-id]')) checkbox.checked = selectedIds.has(checkbox.value);
    selectPage.checked = pageRows.length > 0 && pageRows.length === pageCount;
    selectPage.indeterminate = pageCount > 0 && pageCount < pageRows.length;
    selectPage.disabled = !pageRows.length || selectingAll;
    selectAll.disabled = !total || selectingAll;
    clearSelection.disabled = !selectedIds.size || selectingAll;
    confirmSelected.disabled = cancelSelected.disabled = !selectedIds.size || selectingAll;
    find('#report-selection-count').textContent = selectedIds.size + ' selected';
  }

  function confirmAction(type, ids, label) {
    if (!ids.length || acting) return;
    action = {type, ids};
    actionForm.reset();
    actionError.textContent = '';
    const title = {confirm: 'Confirm payment', cancel: 'Cancel registration', delete: 'Delete permanently'}[type];
    find('#registration-action-heading').textContent = title;
    find('#registration-action-description').textContent = (label ? label + '. ' : ids.length + ' selected registrations. ')
      + ({confirm: 'Eligible payments will be confirmed. Flagged entries will be reported separately.',
        cancel: 'Cancelled registrations retain their payment and audit history.',
        delete: 'This removes the cancelled registration and its payment records. The receipt is queued for deletion.'}[type]);
    find('#registration-action-reason').hidden = type === 'confirm';
    find('#registration-action-delete').hidden = type !== 'delete';
    actionForm.elements.reason.required = type !== 'confirm';
    actionForm.elements.confirmation.required = type === 'delete';
    actionSubmit.textContent = title;
    dialog.showModal();
    actionDismiss.focus();
  }

  actionDismiss.addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', event => { if (acting) event.preventDefault(); });
  actionForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (!action || acting) return;
    const {type, ids} = action;
    const reason = actionForm.elements.reason.value.trim();
    if (type !== 'confirm' && !reason) {
      actionError.textContent = 'Enter a reason.';
      actionForm.elements.reason.focus();
      return;
    }
    acting = true;
    actionSubmit.disabled = actionDismiss.disabled = true;
    actionError.textContent = '';
    const outcomes = [];
    try {
      if (type === 'delete') {
        await post('/api/registrations/' + ids[0] + '/delete', {reason, confirmation: actionForm.elements.confirmation.value});
        outcomes.push({id: ids[0], updated: true});
      } else {
        for (let offset = 0; offset < ids.length; offset += 100) {
          const batch = ids.slice(offset, offset + 100);
          actionError.textContent = 'Processed ' + offset + ' of ' + ids.length + '…';
          const response = await post('/api/registrations/bulk-status', {ids: batch, operation: type, reason: reason || null});
          outcomes.push(...(await response.json()).results);
        }
      }
    } catch (error) {
      if (type === 'delete') {
        actionError.textContent = error.message;
        return;
      }
      for (const id of ids.slice(outcomes.length)) outcomes.push({id, updated: false, reason: error.message});
    } finally {
      acting = false;
      actionSubmit.disabled = actionDismiss.disabled = false;
    }
    dialog.close();
    const successes = outcomes.filter(item => item.updated);
    for (const item of successes) selectedIds.delete(item.id);
    const failures = outcomes.filter(item => !item.updated);
    const results = find('#report-action-results');
    results.replaceChildren();
    for (const item of failures) {
      const row = document.createElement('li');
      const link = document.createElement('a');
      link.href = '/registrations/' + item.id;
      link.dataset.adminLink = '';
      link.textContent = item.id;
      row.append(link, ' · ' + item.reason);
      results.append(row);
    }
    feedback.textContent = successes.length + ({confirm: ' confirmed', cancel: ' cancelled', delete: ' deleted'}[type])
      + (failures.length ? ' · ' + failures.length + ' skipped or failed' : '');
    await reload();
    feedback.focus();
  });

  selectPage.addEventListener('change', () => {
    for (const row of pageRows) {
      if (selectPage.checked) selectedIds.add(row.id);
      else selectedIds.delete(row.id);
    }
    syncSelection();
  });
  selectAll.addEventListener('click', async () => {
    const search = selected;
    selectingAll = true;
    syncSelection();
    try {
      const response = await post('/api/reporting/registration-ids', search);
      const result = await response.json();
      if (selected !== search) return;
      selectedIds.clear();
      for (const id of result.ids) selectedIds.add(id);
      feedback.textContent = '';
    } catch (error) {
      if (selected === search) feedback.textContent = error.message;
    } finally {
      selectingAll = false;
      syncSelection();
    }
  });
  clearSelection.addEventListener('click', () => { selectedIds.clear(); syncSelection(); });
  confirmSelected.addEventListener('click', () => confirmAction('confirm', [...selectedIds]));
  cancelSelected.addEventListener('click', () => confirmAction('cancel', [...selectedIds]));
  csv.addEventListener('click', async () => {
    csv.disabled = true;
    try {
      const response = await post('/api/reporting/registrations.csv', selected);
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = 'pucon-registrations.csv';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      feedback.textContent = error.message;
    } finally {
      csv.disabled = false;
    }
  });
  find('#report-page-size').addEventListener('change', event => {
    pageSize = Number(event.target.value);
    page = 1;
    reload();
  });

  function render(report) {
    const stats = report.summary;
    summary.replaceChildren();
    for (const [label, value] of [
      ['Total registrations', stats.entries], ['Unique participants', stats.participants],
      ['Pending payments', stats.pending], ['Confirmed payments', currency(stats.confirmed_paid_paisa)],
      ['Confirmed entries', stats.confirmed], ['Cancelled', stats.cancelled],
      ['Active billed', currency(stats.billed_paisa)], ['Active discounts', currency(stats.discount_paisa)],
    ]) {
      const item = document.createElement('div');
      const title = document.createElement('dt');
      const metric = document.createElement('dd');
      title.textContent = label;
      metric.textContent = value;
      item.append(title, metric);
      summary.append(item);
    }

    table.replaceChildren();
    total = stats.entries;
    pageRows = report.rows;
    if (!pageRows.length) drawTable(table, [], 7);
    for (const row of report.rows) {
      const item = table.insertRow();
      item.className = 'registration-row';
      const path = '/registrations/' + row.id;
      item.addEventListener('click', event => {
        if (!event.target.closest('a, button, input') && !window.getSelection()?.toString()) navigate(path);
      });
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.value = row.id;
      checkbox.dataset.selectId = '';
      checkbox.setAttribute('aria-label', 'Select ' + (row.team_name || moduleName(row.module_slug)) + ' · ' + row.id);
      checkbox.addEventListener('change', () => {
        if (checkbox.checked) selectedIds.add(row.id);
        else selectedIds.delete(row.id);
        syncSelection();
      });
      item.insertCell().append(checkbox);
      const name = item.insertCell();
      const label = document.createElement('strong');
      label.textContent = row.team_name || moduleName(row.module_slug);
      name.append(label);
      if (row.team_name) {
        const subtitle = document.createElement('small');
        subtitle.textContent = moduleName(row.module_slug);
        name.append(subtitle);
      }

      item.insertCell().textContent = row.captain_name;
      const badge = document.createElement('span');
      badge.className = 'status-chip';
      badge.dataset.status = row.status;
      badge.textContent = row.status;
      item.insertCell().append(badge);
      item.insertCell().textContent = currency(row.payable_paisa);
      item.insertCell().textContent = dateTime.format(new Date(row.created_at));

      const actions = document.createElement('div');
      actions.className = 'table-actions';
      actions.append(actionLink(path, 'details', 'Registration details'),
        actionLink(path + '?receipt=1', 'receipt', 'View receipt'));
      if (row.status === 'pending' && !row.amount_mismatch && !row.reference_reused) {
        actions.append(actionButton('confirm', row, 'Confirm payment'));
      }
      if (row.status === 'cancelled') actions.append(actionButton('delete', row, 'Delete permanently'));
      else actions.append(actionButton('cancel', row, 'Cancel registration'));
      item.insertCell().append(actions);
    }
    const pages = Math.max(1, Math.ceil(stats.entries / report.page_size));
    pageLabel.textContent = `Page ${report.page} of ${pages}`;
    previous.disabled = report.page <= 1;
    next.disabled = report.page >= pages;
    csv.disabled = false;
    syncSelection();

    const modules = form.elements.module;
    const chosenModule = selected.module ?? '';
    modules.replaceChildren(new Option('All modules', ''), ...report.modules.map(item =>
      new Option(moduleName(item.slug), item.slug)));
    modules.value = chosenModule;
    drawTable(lists.modules, report.modules.filter(item => !chosenModule || item.slug === chosenModule), 4,
      item => [moduleName(item.slug), item.entries, item.active_entries, item.entry_cap ?? 'Unlimited']);
    drawTable(lists.institutions, report.institutions, 2, row => [row.institution, row.participants]);
    drawTable(lists.days, report.days, 2, row => [row.day, row.entries]);
    drawTable(lists.discounts, report.discounts, 3,
      row => [{fcit: 'FCIT', code: 'Code', none: 'None'}[row.source], row.entries, currency(row.saving_paisa)]);
    content.hidden = false;
    summary.hidden = view !== 'analytics';
    const count = Object.keys(selected).filter(key => key !== 'q').length;
    find('#filter-count').textContent = count ? count + ' selected' : '';
    status.textContent = stats.entries ? `${stats.entries} matching registration(s).` : 'No registrations match these filters.';
  }

  async function reload() {
    pending?.abort();
    const request = new AbortController();
    pending = request;
    csv.disabled = true;
    previous.disabled = true;
    next.disabled = true;
    content.hidden = true;
    summary.hidden = true;
    status.textContent = view === 'analytics' ? 'Loading analytics…' : 'Loading registrations…';
    try {
      const response = await post('/api/reporting/search', {...selected, page, page_size: pageSize}, request.signal);
      const data = await response.json();
      if (pending !== request) return;
      const last = Math.max(1, Math.ceil(data.summary.entries / data.page_size));
      if (page > last) { page = last; return reload(); }
      render(data);
    } catch (error) {
      if (pending === request) {
        content.hidden = true;
        status.textContent = error.message;
      }
    } finally {
      if (pending === request) pending = undefined;
    }
  }

  function updateFilters() {
    selected = Object.fromEntries([...new FormData(form)]
      .map(([key, value]) => [key, value.trim()])
      .filter(([, value]) => value));
    if (selected.semester) selected.semester = Number(selected.semester);
    page = 1;
    selectedIds.clear();
    feedback.textContent = '';
    find('#report-action-results').replaceChildren();
    reload();
  }
  form.addEventListener('submit', event => { event.preventDefault(); updateFilters(); });
  find('#report-clear-filters').addEventListener('click', () => { form.reset(); updateFilters(); });
  previous.addEventListener('click', () => { if (page > 1) { page -= 1; reload(); } });
  next.addEventListener('click', () => { page += 1; reload(); });

  return {
    show(pageName) {
      view = pageName;
      find('#report-analytics').hidden = view !== 'analytics';
      find('#report-list').hidden = view !== 'registrations';
      find('#report-search-box').hidden = view !== 'registrations';
      find('#report-action-feedback').hidden = view !== 'registrations';
      reload();
    },
  };
}
