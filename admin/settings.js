function friendlySlug(slug) {
  return slug.split('-').map(part => part[0].toUpperCase() + part.slice(1)).join(' ');
}

function decimal(raw, title) {
  if (!raw.trim()) return null;
  const parts = /^([0-9]+)(?:\.([0-9]{1,2}))?$/.exec(raw.trim());
  const amount = parts ? Number(parts[1]) * 100 + Number((parts[2] ?? '').padEnd(2, '0')) : 0;
  if (amount < 1 || amount > 2147483647) throw new Error(`Enter a positive ${title} with up to two decimal places.`);
  return amount;
}

const displayDecimal = value => value === null ? '' : (value / 100).toFixed(2);

async function apiRequest(path, method = 'GET', data) {
  const response = await fetch('/api/settings' + path, {
    method,
    ...(data ? {headers: {'Content-Type': 'application/json'}, body: JSON.stringify(data)} : {}),
  });
  if (response.ok) return response.status === 200 ? response.json() : undefined;
  const problem = await response.json();
  const detail = Array.isArray(problem.detail) ? problem.detail.map(error => error.msg).join(' ') : problem.detail;
  throw new Error(detail || 'Settings request failed.');
}

export function adminSettings(onSaved) {
  const selector = document.querySelector('#module-selector');
  const form = document.querySelector('#module-settings');
  const fields = document.querySelector('#module-fields');
  const state = document.querySelector('#module-state');
  const moduleFeedback = document.querySelector('#module-feedback');
  const rosterLock = document.querySelector('#roster-lock');
  const fcitLabel = document.querySelector('#fcit-label');
  const discountForm = document.querySelector('#discount-settings');
  const discountFields = document.querySelector('#discount-fields');
  const discountFeedback = document.querySelector('#discount-feedback');
  const discountList = document.querySelector('#discount-list');
  const codeLabel = document.querySelector('#code-label');
  const integers = ['min_team_size', 'max_team_size', 'min_semester', 'max_semester', 'entry_cap'];
  let modules = new Map();

  function toggleFCIT() {
    const kind = form.elements.fcit_discount_kind.value;
    fcitLabel.textContent = kind === 'percentage' ? 'FCIT percentage' : 'FCIT amount (PKR)';
    form.elements.fcit_value.disabled = !kind;
  }

  function displayModule() {
    const item = modules.get(selector.value);
    if (!item) return;
    moduleFeedback.textContent = '';
    const active = item.active_entries;
    const availability = !item.is_open ? 'Closed'
      : item.deadline_pkt && new Date(item.deadline_pkt + '+05:00').getTime() <= Date.now() ? 'Expired'
      : item.entry_cap !== null && active >= item.entry_cap ? 'Full' : 'Open';
    state.textContent = `${availability} · ${active} active ${active === 1 ? 'entry' : 'entries'}`;
    for (const name of integers) {
      form.elements[name].value = item[name] ?? '';
      form.elements[name].disabled = false;
    }
    const fixedTeam = item.slug === 'quiz-competition';
    const fixedSemesters = item.slug === 'junior-competitive-programming';
    for (const name of ['min_team_size', 'max_team_size']) form.elements[name].disabled = active > 0 || fixedTeam;
    for (const name of ['min_semester', 'max_semester']) form.elements[name].disabled = active > 0 || fixedSemesters;
    rosterLock.textContent = active > 0 ? 'Team size and semester rules are locked while this module has active entries.'
      : fixedTeam ? 'Quiz requires exactly three participants.'
      : fixedSemesters ? 'Junior Competitive Programming is limited to semesters 1–4.' : '';
    form.elements.deadline_pkt.value = item.deadline_pkt ?? '';
    form.elements.is_open.checked = item.is_open;
    form.elements.fee.value = displayDecimal(item.fee_paisa);
    form.elements.fcit_discount_kind.value = item.fcit_discount_kind ?? '';
    form.elements.fcit_value.value = displayDecimal(item.fcit_discount_value);
    toggleFCIT();
  }

  async function loadModules() {
    const selected = selector.value;
    modules = new Map((await apiRequest('/modules')).map(item => [item.slug, item]));
    selector.replaceChildren(...[...modules.keys()].map(slug => new Option(friendlySlug(slug), slug)));
    if (modules.has(selected)) selector.value = selected;
    selector.disabled = !modules.size;
    fields.disabled = !modules.size;
    displayModule();
  }

  async function loadDiscounts() {
    const discounts = await apiRequest('/discounts');
    discountList.replaceChildren();
    for (const item of discounts) {
      const row = discountList.insertRow();
      const value = displayDecimal(item.value);
      const saving = item.kind === 'percentage' ? `${value}%` : `PKR ${value}`;
      row.insertCell().textContent = item.code;
      row.insertCell().textContent = saving;
      row.insertCell().textContent = item.enabled ? 'Active' : 'Disabled';
      const actions = row.insertCell();
      if (item.enabled) {
        const disable = document.createElement('button');
        disable.type = 'button';
        disable.className = 'secondary';
        disable.textContent = 'Disable';
        disable.setAttribute('aria-label', `Disable ${item.code}`);
        disable.addEventListener('click', async () => {
          disable.disabled = true;
          try {
            await apiRequest(`/discounts/${encodeURIComponent(item.code)}/disable`, 'POST');
            await loadDiscounts();
            discountFeedback.textContent = `${item.code} disabled.`;
            onSaved();
          } catch (error) {
            discountFeedback.textContent = error.message;
            disable.disabled = false;
          }
        });
        actions.append(disable);
      }
    }
    if (!discounts.length) {
      const cell = discountList.insertRow().insertCell();
      cell.colSpan = 4;
      cell.textContent = 'No discount codes yet.';
    }
    discountFields.disabled = false;
  }

  selector.addEventListener('change', displayModule);
  form.elements.fcit_discount_kind.addEventListener('change', toggleFCIT);
  discountForm.elements.kind.addEventListener('change', () => {
    codeLabel.textContent = discountForm.elements.kind.value === 'fixed' ? 'Amount (PKR)' : 'Percentage';
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const input = form.elements;
    const slug = selector.value;
    if (!slug) return;
    fields.disabled = true;
    selector.disabled = true;
    try {
      const settings = Object.fromEntries(integers.map(name => [name, input[name].value ? Number(input[name].value) : null]));
      const kind = input.fcit_discount_kind.value || null;
      await apiRequest(`/modules/${encodeURIComponent(slug)}`, 'PUT', {
        ...settings,
        is_open: input.is_open.checked,
        deadline_pkt: input.deadline_pkt.value || null,
        fee_paisa: decimal(input.fee.value, 'entry fee'),
        fcit_discount_kind: kind,
        fcit_discount_value: kind ? decimal(input.fcit_value.value, 'FCIT discount') : null,
      });
      await loadModules();
      moduleFeedback.textContent = 'Module settings saved.';
      onSaved();
    } catch (error) {
      moduleFeedback.textContent = error.message;
    } finally {
      fields.disabled = false;
      selector.disabled = false;
    }
  });

  discountForm.addEventListener('submit', async event => {
    event.preventDefault();
    const input = discountForm.elements;
    discountFields.disabled = true;
    try {
      await apiRequest('/discounts', 'POST', {
        code: input.code.value,
        kind: input.kind.value,
        value: decimal(input.value.value, 'discount'),
      });
      discountForm.reset();
      codeLabel.textContent = 'Amount (PKR)';
      await loadDiscounts();
      discountFeedback.textContent = 'Discount code created.';
      onSaved();
    } catch (error) {
      discountFeedback.textContent = error.message;
    } finally {
      discountFields.disabled = false;
    }
  });

  return {
    load(page) {
      if (page === 'modules') {
        loadModules().catch(error => { moduleFeedback.textContent = error.message; });
      } else {
        loadDiscounts().catch(error => { discountFeedback.textContent = error.message; });
      }
    },
  };
}
