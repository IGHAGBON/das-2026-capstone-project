const BOOLEAN_PROPERTIES = new Set(['checked', 'disabled', 'multiple', 'readOnly', 'required']);

function appendChild(parent, child) {
  if (Array.isArray(child)) {
    for (const nestedChild of child) appendChild(parent, nestedChild);
    return;
  }
  if (child === null || child === undefined || child === false) return;
  if (typeof child === 'string' || typeof child === 'number') {
    parent.append(document.createTextNode(String(child)));
    return;
  }
  if (typeof child === 'object' && typeof child.nodeType === 'number') {
    parent.append(child);
    return;
  }
  throw new TypeError('Children must be text, DOM nodes, or arrays of children');
}

export function el(tag, props = {}, children = []) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (value === null || value === undefined) continue;
    if (name === 'className' || name === 'textContent') {
      element[name] = value;
    } else if (name === 'dataset' && typeof value === 'object') {
      Object.assign(element.dataset, value);
    } else if (BOOLEAN_PROPERTIES.has(name)) {
      element[name] = Boolean(value);
    } else if (name.startsWith('on') && typeof value === 'function') {
      element.addEventListener(name.slice(2).toLowerCase(), value);
    } else if (name in element && !name.startsWith('aria-') && !name.startsWith('data-')) {
      element[name] = value;
    } else {
      element.setAttribute(name, String(value));
    }
  }
  appendChild(element, children);
  return element;
}

const formatCurrency = new Intl.NumberFormat('en-NG', {
  style: 'currency',
  currency: 'NGN',
  currencyDisplay: 'narrowSymbol',
  maximumFractionDigits: 0,
});

export function formatMoney(priceCents) {
  return formatCurrency.format(priceCents / 100);
}

export function formatEventDate(value) {
  return new Date(value).toLocaleDateString('en-NG', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}
