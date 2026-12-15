const money = new Intl.NumberFormat('en-PK', { style: 'currency', currency: 'PKR' });
const dateTime = new Intl.DateTimeFormat('en-PK', {
  timeZone: 'Asia/Karachi', dateStyle: 'medium', timeStyle: 'short',
});
const currency = paisa => money.format(paisa / 100);
const moduleName = slug => slug.split('-').map(part => part[0].toUpperCase() + part.slice(1)).join(' ');

export function adminReporting() {
  const find = selector => document.querySelector(selector);
  const form = find('#report-filters');
  const status = find('#report-status');
  const content = find('#report-content');
  const summary = find('#report-summary');
  const table = find('#report-rows');
  const previous = find('#report-prev');
  const next = find('#report-next');
  const pageLabel = find('#report-page');
  const csv = find('#report-csv');
  const lists = Object.fromEntries(['modules', 'institutions', 'days', 'discounts']
    .map(name => [name, find('#report-' + name)]));
  let selected = new URLSearchParams();
  let page = 1;
  let pending;
  let view;

  for (let n = 1; n <= 8; n += 1) form.elements.semester.add(new Option(String(n), String(n)));

  function drawList(list, entries, label, magnitude) {
    list.replaceChildren();
    if (!entries.length) {
      const empty = document.createElement('li');
      empty.textContent = 'No matching data.';
      list.append(empty);
      return;
    }
    const high = magnitude ? Math.max(1, ...entries.map(magnitude)) : 0;
    for (const entry of entries) {
      const row = document.createElement('li');
      const text = document.createElement('span');
      text.textContent = label(entry);
      row.append(text);
      if (magnitude) {
        const bar = document.createElement('meter');
        bar.min = 0;
        bar.max = high;
        bar.value = magnitude(entry);
        bar.setAttribute('aria-hidden', 'true');
        row.append(bar);
      }
      list.append(row);
    }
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
    for (const row of report.rows) {
      const item = document.createElement('tr');
      const name = document.createElement('td');
      const link = document.createElement('a');
      link.href = '/registrations/' + row.id;
      link.dataset.adminLink = '';
      link.textContent = row.team_name || moduleName(row.module_slug);
      name.append(link);
      const subtitle = document.createElement('small');
      subtitle.textContent = moduleName(row.module_slug);
      name.append(subtitle);
      item.append(name);
      const values = [row.captain_name, row.status, currency(row.payable_paisa), dateTime.format(new Date(row.created_at))];
      for (const [index, value] of values.entries()) {
        const cell = document.createElement('td');
        cell.textContent = value;
        if (index === 1) {
          const badge = document.createElement('span');
          badge.className = 'status-chip';
          badge.dataset.status = row.status;
          badge.textContent = row.status;
          cell.replaceChildren(badge);
        }
        item.append(cell);
      }
      table.append(item);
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
    drawList(lists.modules, report.modules.filter(item => !chosenModule || item.slug === chosenModule),
      item => `${moduleName(item.slug)} · ${item.entries} matching · ${item.active_entries}${item.entry_cap === null ? '' : ` / ${item.entry_cap}`} active`);
    drawList(lists.institutions, report.institutions,
      row => `${row.institution} · ${row.participants}`, row => row.participants);
    drawList(lists.days, report.days, row => `${row.day} · ${row.entries}`, row => row.entries);
    drawList(lists.discounts, report.discounts,
      row => `${{fcit: 'FCIT', code: 'Code', none: 'None'}[row.source]} · ${row.entries} · ${currency(row.saving_paisa)}`);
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
      reload();
    },
  };
}
