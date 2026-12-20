const maxBytes = 1_000_000;
const maxPixels = 20_000_000;
const allowed = new Set(['image/jpeg', 'image/png', 'image/webp']);
const extensionTypes = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

async function prepareReceipt(file) {
  const image = await createImageBitmap(file);
  try {
    if (file.size < maxBytes && image.width * image.height <= maxPixels) return file;
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('This browser could not resize the image.');
    let scale = Math.min(1, 2200 / Math.max(image.width, image.height));
    for (let attempt = 0; attempt < 5; attempt += 1) {
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const imageBlob = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', 0.9));
      if (imageBlob?.size && imageBlob.size < maxBytes && allowed.has(imageBlob.type)) return imageBlob;
      scale *= 0.8;
    }
    throw new Error('Could not resize the receipt below 1 MB. Choose a smaller image.');
  } finally {
    image.close();
  }
}

export function showNotice(element, message, tone = 'info') {
  element.dataset.notice = tone;
  if (element.hasAttribute('role')) element.setAttribute('role', tone === 'error' ? 'alert' : 'status');
  element.textContent = message;
}

export function registrationPayment(origin) {
  const section = document.querySelector('#registration-payment');
  const picker = document.querySelector('#transfer-receipt');
  const status = document.querySelector('#receipt-status');
  const preview = document.querySelector('#receipt-preview');
  const image = document.querySelector('#receipt-image');
  const remove = document.querySelector('#receipt-remove');
  let objectUrl;
  let pending;
  let receipt;

  function clearReceipt() {
    pending?.abort();
    pending = undefined;
    receipt = undefined;
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = undefined;
    image.removeAttribute('src');
    preview.hidden = true;
    status.textContent = '';
  }

  picker.addEventListener('change', async () => {
    clearReceipt();
    const file = picker.files[0];
    if (!file) return;
    const type = file.type || extensionTypes[file.name.split('.').pop().toLowerCase()];
    if (!allowed.has(type)) {
      picker.value = '';
      showNotice(status, 'Choose a JPG, PNG, or WebP image.', 'error');
      return;
    }
    const request = new AbortController();
    pending = request;
    showNotice(status, 'Checking the receipt image…');
    try {
      const prepared = await prepareReceipt(file);
      if (pending !== request) return;
      const contentType = prepared === file ? type : prepared.type;
      const response = await fetch(origin + '/api/receipts/validate', {
        method: 'POST',
        headers: { 'Content-Type': contentType },
        cache: 'no-store',
        body: prepared,
        signal: request.signal,
      });
      const result = await response.json();
      if (pending !== request) return;
      if (!response.ok) {
        throw new Error(result.detail || 'Could not validate the receipt. Try again shortly.');
      }
      receipt = prepared.type ? prepared : prepared.slice(0, prepared.size, contentType);
      objectUrl = URL.createObjectURL(receipt);
      image.src = objectUrl;
      preview.hidden = false;
      showNotice(status, prepared !== file
        ? 'Image resized and checked. Make sure the transfer details are readable.'
        : 'Receipt image checked. Make sure the transfer details are readable.', 'success');
    } catch (error) {
      if (pending === request) {
        picker.value = '';
        showNotice(status, error instanceof Error && error.name === 'Error'
          ? error.message : 'Could not read or check this receipt. Try another image.', 'error');
      }
    } finally {
      if (pending === request) pending = undefined;
    }
  });

  document.querySelector('#receipt-replace').addEventListener('click', () => {
    picker.focus();
    picker.click();
  });

  remove.addEventListener('click', () => {
    clearReceipt();
    picker.value = '';
    showNotice(status, 'Receipt removed.', 'warning');
    picker.focus();
  });

  return {
    setVisible(visible) { section.hidden = !visible; },
    read() {
      const reference = document.querySelector('#transfer-reference');
      const sender = document.querySelector('#transfer-sender');
      const amount = document.querySelector('#transfer-amount');
      if (![reference, sender, amount].every(input => input.reportValidity())) return null;
      const decimal = /^(\d+)(?:\.(\d{1,2}))?$/.exec(amount.value);
      const paisa = decimal ? Number(decimal[1]) * 100 + Number((decimal[2] ?? '').padEnd(2, '0')) : 0;
      if (paisa <= 0 || paisa > 2147483647) {
        amount.setCustomValidity('Enter a valid amount in PKR.');
        amount.reportValidity();
        amount.setCustomValidity('');
        return null;
      }
      if (!receipt) {
        picker.focus();
        if (!pending && status.dataset.notice !== 'error') showNotice(status, 'Add a receipt to submit.', 'error');
        return null;
      }
      return {
        receipt,
        fields: {transfer_reference: reference.value.trim(), sender_name: sender.value.trim(), amount_paisa: paisa},
      };
    },
    clear() {
      clearReceipt();
      for (const input of section.querySelectorAll('input')) input.value = '';
      section.hidden = true;
    },
  };
}
