function fitViewport() {
  if (active && document.activeElement === active.input) {
    const view = window.visualViewport;
    const bottom = (view?.offsetTop || 0) + (view?.height || innerHeight);
    const box = active.input.getBoundingClientRect();
    if (box.bottom + 210 > bottom) {
      active.input.scrollIntoView({block: 'center', behavior: 'instant'});
      const rect = active.input.getBoundingClientRect();
      const overflow = rect.bottom + 210 - bottom;
      if (overflow > 0) window.scrollBy({ top: Math.min(overflow, Math.max(0, rect.top - (view?.offsetTop || 0) - 70)), behavior: 'instant' });
    }
  }
  position();
}

// Keep the original fields authoritative for validation, saving and form resets.
const fields = new WeakMap();
const normalise = text => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
let active;
let sequence = 0;

function close() {
  if (!active) return;
  const { input, list, sync } = active;
  active = null;
  list.remove();
  input.setAttribute('aria-expanded', 'false');
  input.removeAttribute('aria-activedescendant');
  input.removeAttribute('aria-controls');
  sync();
}

function position() {
  if (!active) return;
  const { input, list } = active;
  const box = input.getBoundingClientRect();
  const view = window.visualViewport;
  const top = view?.offsetTop || 0;
  const nav = document.getElementById('mobile-bottom-nav')?.getBoundingClientRect();
  const bottom = Math.min(top + (view?.height || innerHeight), nav?.height ? nav.top : Infinity);
  const below = bottom - box.bottom;
  const above = box.top - top;
  if (!input.isConnected || !box.width || below < -box.height || above < -box.height) return close();
  const up = below < 130 && above > below;
  const room = Math.min(270, (up ? above : below) - 12);
  list.hidden = room < 44;
  if (list.hidden) return;
  const width = Math.min(Math.max(box.width, 220), innerWidth - 20);
  list.style.width = width + 'px';
  list.style.left = Math.max(10, Math.min(box.left, innerWidth - width - 10)) + 'px';
  list.style.maxHeight = room + 'px';
  list.style.top = (up ? box.top - list.offsetHeight - 5 : box.bottom + 5) + 'px';
}

export function enableCustomChoices(input, values) {
  enhance(input, {options: values.map(value => new Option(value, value))});
}

function enhance(field, choices) {
  if (field?.matches?.('select')) {
    if (field.hasAttribute('data-no-search') || field.classList.contains('analysis-card__select')) return;
    if (typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches && field.options.length < 10) {
      return;
    }
  }
  if (fields.has(field)) return fields.get(field)();
  const select = field.tagName === 'SELECT';
  const source = select ? field : choices;
  if (!source || field.hidden || field.multiple || field.size > 1 && select ||
      (select && source.options.length < 8 && !field.matches('#q-type,#filter-state,#filter-qualification,#filter-specialisation,#prev-deg,#prev-spec,#nw-org'))) return;
  const input = select ? document.createElement('input') : field;
  const id = 'choices-' + ++sequence;
  const label = field.labels?.[0] || field.closest('.form-group')?.querySelector('label');
  const name = field.getAttribute('aria-label') || label?.textContent.trim() || field.placeholder || 'Options';
  if (select) {
    input.className = field.className;
    input.id = id + '-input';
    input.placeholder = 'Search…';
    field.after(input);
    field.hidden = true;
    if (label?.htmlFor === field.id && field.id) label.htmlFor = input.id;
    if (field.required) input.setAttribute('aria-required', 'true');
    field.addEventListener('invalid', event => {
      event.preventDefault();
      input.setAttribute('aria-invalid', 'true');
      input.focus();
      input.setCustomValidity(field.validationMessage);
      input.reportValidity();
      input.setCustomValidity('');
    });
  }
  input.classList.add('choice-search');
  input.autocomplete = 'off';
  input.setAttribute('autocorrect', 'off');
  input.setAttribute('autocapitalize', 'none');
  input.setAttribute('spellcheck', 'false');
  input.setAttribute('aria-label', name);
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-expanded', 'false');
  input.setAttribute('aria-autocomplete', 'list');
  const list = document.createElement('div');
  list.id = id;
  list.className = 'choice-list';
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', name);
  let matches = [], index = -1;

  function sync() {
    if (select) {
      input.disabled = field.disabled;
      if (active?.input !== input) input.value = field.selectedOptions[0]?.label || '';
    }
  }
  fields.set(field, sync);
  sync();
  if (select) field.addEventListener('change', sync);

  function highlight(next) {
    index = next;
    for (const [i, row] of Array.from(list.children).entries()) row.classList.toggle('is-current', i === index);
    const row = list.children[index];
    if (!row) return input.removeAttribute('aria-activedescendant');
    input.setAttribute('aria-activedescendant', row.id);
    if (row.offsetTop < list.scrollTop) list.scrollTop = row.offsetTop;
    if (row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight)
      list.scrollTop = row.offsetTop + row.offsetHeight - list.clientHeight;
  }
  function show(query = '') {
    if (active?.input !== input) {
      close();
      active = {input, list, sync};
      (input.closest('dialog') || document.body).append(list);
      input.setAttribute('aria-controls', id);
      input.setAttribute('aria-expanded', 'true');
    }
    const key = normalise(query);
    matches = Array.from(source.options).filter(option => {
      if (option.disabled || option.hidden || option.closest('optgroup[disabled]')) return false;
      const words = (option.label || option.value).split(/\s+/).filter(word => !/^(and|of|&|in)$/i.test(word));
      return normalise((option.label || option.value)).includes(key) || normalise(words.map(word => word[0]).join('')) === key;
    });
    const typed = query.trim();
    if (!select && typed && !matches.some(option => option.value.toLowerCase() === typed.toLowerCase())) {
      matches.push({ value: typed, label: '+ Add “' + typed + '”', custom: true });
    }
    list.replaceChildren();
    matches.forEach((option, i) => {
      const row = document.createElement('div');
      row.id = id + '-' + i;
      row.setAttribute('role', 'option');
      if (option.custom) row.className = 'choice-add';
      row.dataset.index = String(i);
      row.setAttribute('aria-selected', String(select ? option.selected : option.value === input.value));
      row.textContent = (option.label || option.value);
      list.append(row);
    });
    if (!matches.length) list.textContent = select ? 'No matches. Try another search.' : 'No matches. You can use your entry.';
    if (select) position();
    else fitViewport();
    list.scrollTop = 0;
    const exact = matches.findIndex(option => !option.custom && normalise(option.value) === key);
    highlight(!key ? matches.findIndex(option => select && option.selected) :
      select || exact < 0 ? 0 : exact);
  }
  function choose(i) {
    const option = matches[i];
    if (!option) return;
    if (select) field.selectedIndex = option.index;
    else field.value = option.value;
    input.removeAttribute('aria-invalid');
    close();
    field.dispatchEvent(new Event('input', {bubbles:true}));
    field.dispatchEvent(new Event('change', {bubbles:true}));
  }
  list.addEventListener('mousedown', event => event.preventDefault());
  list.addEventListener('click', event => choose(Number(event.target.dataset.index)));
  input.addEventListener('click', () => {
    if (active?.input === input) return;
    input.select();
    if (!select && input.getBoundingClientRect().bottom > (window.visualViewport?.height || innerHeight) - 220) {
      input.scrollIntoView({block: 'center', behavior: 'instant'});
    }
    show();
  });
  input.addEventListener('focus', () => { if (select) input.select(); });
  input.addEventListener('input', event => {
    if (select) event.stopPropagation();
    if (event.isTrusted || select) show(input.value);
  });
  input.addEventListener('blur', () => { if (active?.input === input) close(); });
  input.addEventListener('keydown', event => {
    if (event.isComposing) return;
    const open = active?.input === input;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) return show();
      if (matches.length) highlight((index + (event.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length);
    } else if (open && ['Escape','Enter'].includes(event.key)) {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Escape' || (!select && index < 0)) close();
      else choose(index);
    }
  });
}

const selector = 'select';
export function syncChoices(root) {
  root?.querySelectorAll(selector).forEach(enhance);
}
if (typeof document !== 'undefined') {
  syncChoices(document);
  new MutationObserver(records => {
    if (active && !active.input.isConnected) close();
    for (const record of records) {
      if (record.target.matches?.('select')) enhance(record.target);
      for (const node of record.addedNodes) {
        if (node.nodeType !== 1) continue;
        if (node.matches(selector)) enhance(node);
        else if (node.childElementCount) syncChoices(node);
      }
    }
  }).observe(document.body, {childList:true, subtree:true, attributes:true, attributeFilter:['disabled']});
  document.addEventListener('reset', event => setTimeout(() => syncChoices(event.target)));
  document.addEventListener('scroll', event => { if (active && event.target !== active.list) position(); }, true);
  window.addEventListener('resize', fitViewport);
  window.visualViewport?.addEventListener('resize', fitViewport);
  window.visualViewport?.addEventListener('scroll', position);
  document.addEventListener('input', event => {
    const group = event.target.dataset.choiceFilter;
    if (!group) return;
    const query = normalise(event.target.value);
    document.querySelectorAll('input[name="' + CSS.escape(group) + '"]').forEach(box => {
      box.closest('label').hidden = !normalise(box.value).includes(query);
    });
  });
}
