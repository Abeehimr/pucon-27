const money = new Intl.NumberFormat('en-PK', { style: 'currency', currency: 'PKR' });

export function registrationPricing(origin, emailInput, setPaymentVisible) {
  const section = document.querySelector('#registration-quote');
  const form = document.querySelector('#quote-form');
  const codeInput = document.querySelector('#discount-code');
  const status = document.querySelector('#quote-status');
  const total = document.querySelector('#quote-total');
  const fee = document.querySelector('#quote-fee');
  const saving = document.querySelector('#quote-saving');
  const savingLabel = document.querySelector('#quote-saving-label');
  const payable = document.querySelector('#quote-payable');
  let captain;
  let pending;
  let timer;
  let currentQuote;

  function invalidate() {
    clearTimeout(timer);
    pending?.abort();
    pending = undefined;
    total.hidden = true;
    currentQuote = undefined;
    setPaymentVisible(false);
    status.textContent = '';
  }

  function emailReady() {
    return captain?.saved || (emailInput.value.trim() && emailInput.checkValidity());
  }

  function render(data, code) {
    if (data.code_status === 'unavailable') {
      codeInput.value = '';
      status.textContent = 'That discount code cannot be applied. The bill shows the best available price.';
    } else if (data.code_status === 'no_extra_saving') {
      status.textContent = 'This code does not reduce the total further.';
    } else {
      status.textContent = '';
    }
    fee.textContent = money.format(data.fee_paisa / 100);
    savingLabel.textContent = data.discount_source === 'fcit' ? 'FCIT discount'
      : data.discount_source === 'code' ? 'Code discount' : 'Discount';
    saving.textContent = money.format(data.saving_paisa / 100);
    payable.textContent = money.format(data.payable_paisa / 100);
    total.hidden = false;
    setPaymentVisible(true);
    currentQuote = {
      code: data.code_status === 'unavailable' ? null : code || null,
      bill: { fee_paisa: data.fee_paisa, saving_paisa: data.saving_paisa, payable_paisa: data.payable_paisa },
    };
  }

  async function refresh(code = '') {
    invalidate();
    if (!captain) return;
    if (!emailReady()) {
      status.textContent = 'Enter the captain’s email to see the fee.';
      return;
    }
    const request = new AbortController();
    pending = request;
    status.textContent = 'Checking the fee…';
    try {
      const response = await fetch(origin + '/api/registration/quote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        signal: request.signal,
        body: JSON.stringify({
          module_slug: captain.moduleSlug,
          id_number: captain.identifier,
          email: captain.saved ? null : emailInput.value.trim(),
          discount_code: code || null,
        }),
      });
      const data = await response.json();
      if (pending !== request) return;
      if (!response.ok) {
        status.textContent = response.status === 429 ? 'Too many requests. Try again in a minute.'
          : response.status === 409 || response.status === 422 ? data.detail
          : 'Could not load the fee. Try again shortly.';
        return;
      }
      render(data, code);
    } catch {
      if (pending === request) status.textContent = 'Could not load the fee. Try again shortly.';
    } finally {
      if (pending === request) pending = undefined;
    }
  }

  emailInput.addEventListener('input', () => {
    invalidate();
    if (!captain || captain.saved) return;
    if (!emailReady()) {
      status.textContent = 'Enter the captain’s email to see the fee.';
      return;
    }
    timer = setTimeout(() => refresh(codeInput.value.trim()), 400);
  });
  codeInput.addEventListener('input', () => {
    invalidate();
    if (!codeInput.value.trim()) refresh();
    else status.textContent = 'Apply the code to refresh your total.';
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    refresh(codeInput.value.trim());
  });

  return {
    read() {
      if (!currentQuote) throw new Error('Review the current fee before submitting.');
      return currentQuote;
    },
    update(quote, code) {
      invalidate();
      render(quote, code);
    },
    clear() {
      invalidate();
      captain = undefined;
      codeInput.value = '';
      section.hidden = true;
    },
    show(details) {
      captain = details;
      section.hidden = false;
      refresh();
    },
  };
}
