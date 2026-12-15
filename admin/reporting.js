const money = new Intl.NumberFormat('en-PK', { style: 'currency', currency: 'PKR' });
const dateTime = new Intl.DateTimeFormat('en-PK', {
  timeZone: 'Asia/Karachi', dateStyle: 'medium', timeStyle: 'short',
});
const currency = paisa => money.format(paisa / 100);
const moduleName = slug => slug.split('-').map(part => part[0].toUpperCase() + part.slice(1)).join(' ');

export function adminReporting(confirmPayment, navigate) {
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
  let selected = new URLSearchParams();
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

  function actionLink(path, label) {
    const link = document.createElement('a');
    link.href = path;
    link.dataset.adminLink = '';
    link.className = 'table-action';
    link.textContent = label;
    return link;
  }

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
    if (!report.rows.length) drawTable(table, [], 6);
    for (const row of report.rows) {
      const item = table.insertRow();
      item.className = 'registration-row';
      const path = '/registrations/' + row.id;
      item.addEventListener('click', event => {
        if (!event.target.closest('a, button') && !window.getSelection()?.toString()) navigate(path);
      });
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
      actions.append(actionLink(path, 'Details'), actionLink(path + '?receipt=1', 'Receipt'));
      if (row.status === 'pending' && !row.amount_mismatch && !row.reference_reused) {
        const confirm = document.createElement('button');
        confirm.type = 'button';
        confirm.className = 'table-action';
        confirm.textContent = 'Confirm payment';
        confirm.addEventListener('click', async () => {
          if (!window.confirm('Confirm payment for ' + label.textContent + '?')) return;
          confirm.disabled = true;
          feedback.textContent = 'Confirming payment…';
          try {
            await confirmPayment(row.id);
            await reload();
            feedback.textContent = 'Payment confirmed.';
          } catch (error) {
            feedback.textContent = error.message;
            await reload();
          } finally {
            confirm.disabled = false;
          }
        });
        actions.append(confirm);
      }
      item.insertCell().append(actions);
    }
    const pages = Math.max(1, Math.ceil(stats.entries / report.page_size));
    pageLabel.textContent = `Page ${report.page} of ${pages}`;
    previous.disabled = report.page <= 1;
    next.disabled = report.page >= pages;
    csv.href = '/api/reporting/registrations.csv?' + selected.toString();

    const modules = form.elements.module;
    const chosenModule = selected.get('module') ?? '';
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
    const count = [...selected].length;
    find('#filter-count').textContent = count ? count + ' selected' : '';
    status.textContent = stats.entries ? `${stats.entries} matching registration(s).` : 'No registrations match these filters.';
  }

  async function reload() {
    pending?.abort();
    const request = new AbortController();
    pending = request;
    const params = new URLSearchParams(selected);
    params.set('page', page);
    csv.removeAttribute('href');
    previous.disabled = true;
    next.disabled = true;
    content.hidden = true;
    summary.hidden = true;
    status.textContent = view === 'analytics' ? 'Loading analytics…' : 'Loading registrations…';
    try {
      const response = await fetch('/api/reporting?' + params, {signal: request.signal});
      const data = await response.json();
      if (pending !== request) return;
      if (!response.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'Could not load report.');
      const last = Math.max(1, Math.ceil(data.summary.entries / data.page_size));
      if (page > last) { page = last; reload(); return; }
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

  form.addEventListener('submit', event => {
    event.preventDefault();
    selected = new URLSearchParams([...new FormData(form)]
      .map(([key, value]) => [key, value.trim()])
      .filter(([, value]) => value));
    page = 1;
    reload();
  });
  find('#report-clear-filters').addEventListener('click', () => {
    form.reset();
    selected = new URLSearchParams();
    page = 1;
    reload();
  });
  previous.addEventListener('click', () => { if (page > 1) { page -= 1; reload(); } });
  next.addEventListener('click', () => { page += 1; reload(); });

  return {
    show(pageName) {
      view = pageName;
      find('#report-analytics').hidden = view !== 'analytics';
      find('#report-list').hidden = view !== 'registrations';
      find('#registration-search').hidden = view !== 'registrations';
      feedback.hidden = view !== 'registrations';
      feedback.textContent = '';
      reload();
    },
  };
}
