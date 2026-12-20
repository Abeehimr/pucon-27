export const money = new Intl.NumberFormat('en-PK', {style: 'currency', currency: 'PKR'});

export async function registrationQuote(origin, draft, code) {
  const captain = draft.members[0];
  const response = await fetch(origin + '/api/registration/quote', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    cache: 'no-store',
    body: JSON.stringify({
      module_slug: draft.module,
      team_name: draft.team ?? null,
      participant_ids: draft.members.map(member => member.id),
      id_number: captain.id,
      email: captain.saved ? null : captain.details.email,
      discount_code: code || null,
    }),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.detail || 'Could not load the fee. Try again.');
  return data;
}

export function showBill(target, quote) {
  target.replaceChildren();
  for (const [label, value] of [
    ['Entry fee', quote.fee_paisa],
    [quote.discount_source === 'fcit' ? 'FCIT discount' : 'Discount', quote.saving_paisa],
    ['Total payable', quote.payable_paisa],
  ]) {
    const title = document.createElement('dt');
    const amount = document.createElement('dd');
    title.textContent = label;
    amount.textContent = money.format(value / 100);
    target.append(title, amount);
  }
  target.hidden = false;
}
