// Accept plain đồng values and pasted, correctly grouped thousands.
export function parseExtraAmount(text) {
  const digits = text.trim();
  if (!/^(?:[0-9]+|[0-9]{1,3}([., \u202f\u00a0])[0-9]{3}(?:\1[0-9]{3})*)$/.test(digits)) return null;
  const amount = Number(digits.replace(/\D/g, ''));
  return Number.isSafeInteger(amount) ? amount : null;
}

export function readExtraCosts(raw) {
  let items;
  try { items = JSON.parse(raw); } catch { return []; }
  if (!Array.isArray(items)) return [];
  return items.filter(item => typeof item?.name === 'string' && item.name.trim() &&
    Number.isSafeInteger(item.amount) && item.amount >= 0);
}

export function mountExtraCosts(costKey, render) {
  const key = costKey + ':extras';
  const list = document.getElementById('extraCosts');
  const template = document.getElementById('extraCostTemplate');
  const add = document.getElementById('addCost');
  const storageError = document.getElementById('extraStorageError');
  const format = new Intl.NumberFormat('vi-VN');
  // An unfinished edit must not erase the last valid value on reload.
  const entries = new Map();

  function save() {
    try {
      localStorage.setItem(key, JSON.stringify([...entries.values()].filter(Boolean)));
      storageError.hidden = true;
    } catch {
      storageError.hidden = false;
    }
  }

  function append(item) {
    const row = template.content.firstElementChild.cloneNode(true);
    const [name, amount] = row.querySelectorAll('input');
    const remove = row.querySelector('button');
    const error = row.querySelector('small');
    if (item) {
      name.value = item.name;
      amount.value = format.format(item.amount);
    }
    const updateRemoveLabel = () => remove.setAttribute('aria-label', ('Xóa khoản chi ' + name.value).trim());
    updateRemoveLabel();
    entries.set(row, item);
    list.append(row);

    function validate() {
      const label = name.value.trim();
      const price = parseExtraAmount(amount.value);
      updateRemoveLabel();
      // While entering a new name, give the user time to fill in the amount.
      const draft = !entries.get(row) && !amount.value && (!label || document.activeElement === name);
      const missingName = !draft && !label;
      const invalidAmount = !draft && price === null;
      name.setAttribute('aria-invalid', String(missingName));
      amount.setAttribute('aria-invalid', String(invalidAmount));
      error.hidden = !missingName && !invalidAmount;
      error.textContent = missingName ? 'Nhập tên chi phí.' :
        invalidAmount ? 'Nhập số tiền bằng đồng, dùng số nguyên từ 0 trở lên.' : '';
      if (label && price !== null) {
        entries.set(row, {name:label, amount:price});
        save();
      }
      render();
    }

    row.addEventListener('input', validate);
    row.addEventListener('focusout', event => {
      if (!row.contains(event.relatedTarget) && !amount.value && !entries.get(row)) validate();
    });
    amount.addEventListener('blur', () => {
      const price = parseExtraAmount(amount.value);
      if (price !== null) amount.value = format.format(price);
    });
    amount.addEventListener('focus', () => {
      const price = parseExtraAmount(amount.value);
      if (price !== null) amount.value = String(price);
    });
    row.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || event.isComposing) return;
      if (event.target === name) amount.focus();
      else if (event.target === amount) amount.blur();
    });
    remove.addEventListener('click', () => {
      const focus = row.nextElementSibling?.querySelector('input') || add;
      entries.delete(row);
      row.remove();
      save();
      render();
      focus.focus();
    });
    return name;
  }

  try {
    readExtraCosts(localStorage.getItem(key)).forEach(append);
  } catch {
    storageError.hidden = false;
  }
  add.addEventListener('click', () => {
    const incomplete = list.querySelector('input[aria-invalid=true], input:invalid');
    (incomplete || append(null)).focus();
  });

  return {
    get total() {
      let total = 0;
      for (const item of entries.values()) total += item?.amount || 0;
      return total;
    },
    get invalid() { return !!list.querySelector('input[aria-invalid=true]'); }
  };
}
