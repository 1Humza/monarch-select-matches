
// ==UserScript==
// @name         Monarch Select Matches
// @namespace    monarch-select-matches
// @version      1.0.10
// @description  User-piloted transaction matcher. Professional Release.
// @match        https://app.monarch.com/transactions*
// @grant        GM_registerMenuCommand
// @run-at       document-end
// ==/UserScript==

(() => {
  'use strict';

  // --- Constants ---
  const PANEL_ID = 'msm-panel';
  const TOOLTIP_ID = 'msm-tooltip';
  const STORAGE_KEY_DEBUG = 'msm_debug';
  const STORAGE_KEY_DATE_FUZZ = 'msm_date_fuzz_days';
  const STORAGE_KEY_AMOUNT_FUZZ = 'msm_amount_fuzz_pct';
  const RESULTS_WAIT_MS = 4000;
  const SCROLL_WAIT_MS = 1500;
  const MAX_SCROLL_ATTEMPTS = 20;
  const SCROLL_BOTTOM_EPS = 6;
  const SCROLL_PAGE_RATIO = 0.85;
  const SEARCH_KEY_DELAY_MS = 80;
  const SEARCH_POST_DELAY_MS = 120;
  const MERCHANT_WAIT_MS = 1500;

  const ICONS = {
    upload: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`,
    plus: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
    settings: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>`,
    minimize: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
    arrowRight: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>`,
    arrowLeft: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>`,
    undo: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/></svg>`,
    retry: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M23 4v6h-6"/><path d="M1 20v-6h6"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg>`
  };

  const Logger = {
    info: (msg) => console.log(`%c[MSM] ${msg}`, 'color: #4f80ff'),
    error: (msg, ...args) => console.log(`%c[MSM] ❌ ${msg}`, 'color: #ff5f5f', ...args),
    debug: (msg, ...args) => console.log(`%c[MSM DEBUG] ${msg}`, 'color: #a0a0a0', ...args),
  };

  const state = {
    activeIndex: -1,
    // Lifecycle: initial -> idle -> searching -> matched -> reviewing -> reviewing_modified -> waiting_next -> idle
    // Fallback:  ... -> no_match -> (adding) -> waiting_next
    interactionState: 'initial', 
    abortController: null,
    receipts: [],
    minimized: false,
    settingsOpen: false,
    currentMatchRow: null,
    initialValues: null,
    lastSearchTerm: '',
    lastSearchSignature: '',
    manualPrevMinimized: false,
    manualActive: false,
    manualPending: false,
    manualCandidateRow: null,
    manualObserver: null,
    settings: {
      dateFuzzDays: Number(localStorage.getItem(STORAGE_KEY_DATE_FUZZ)) || 2,
      amountFuzzPct: Number(localStorage.getItem(STORAGE_KEY_AMOUNT_FUZZ)) || 2,
      debug: localStorage.getItem(STORAGE_KEY_DEBUG) === 'true',
    },
    panelEl: null,
  };

  // --- Core Utils ---

  function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

  function saveSettings() {
      localStorage.setItem(STORAGE_KEY_DATE_FUZZ, state.settings.dateFuzzDays);
      localStorage.setItem(STORAGE_KEY_AMOUNT_FUZZ, state.settings.amountFuzzPct);
  }

  function setNativeValue(element, value) {
    const { set: valueSetter } = Object.getOwnPropertyDescriptor(element, 'value') || {};
    const prototype = Object.getPrototypeOf(element);
    const { set: prototypeSetter } = Object.getOwnPropertyDescriptor(prototype, 'value') || {};
    if (prototypeSetter && valueSetter !== prototypeSetter) {
        prototypeSetter.call(element, value);
    } else {
        element.value = value;
    }
  }

  function formatStatus(status) {
      if (!status) return 'Pending';
      if (status === 'added') return 'ADDED';
      if (status === 'missing') return 'MISSING';
      return status.charAt(0).toUpperCase() + status.slice(1);
  }

  function cleanString(str) {
      if (!str) return '';
      return str.replace(/[\uE000-\uF8FF]/g, '')
                .replace(/[\n\r\t]/g, ' ')
                .replace(/\s+/g, ' ')
                .trim()
                .toLowerCase();
  }

  function waitForElement(selector, timeout = 3000) {
    return new Promise(resolve => {
        const el = document.querySelector(selector);
        if (el) return resolve(el);
        const observer = new MutationObserver(() => {
            const el = document.querySelector(selector);
            if (el) {
                observer.disconnect();
                resolve(el);
            }
        });
        observer.observe(document.body, { childList: true, subtree: true });
        setTimeout(() => { observer.disconnect(); resolve(null); }, timeout);
    });
  }

  // --- CSV Parsing ---

  function parseAmount(raw) {
    if (!raw) return null;
    const cleaned = String(raw).replace(/[^0-9().-]/g, '');
    let value = cleaned;
    let negative = false;
    if (value.startsWith('(') && value.endsWith(')')) { negative = true; value = value.slice(1, -1); }
    const number = Number(value.replace(/,/g, ''));
    return Number.isFinite(number) ? (negative ? -number : number) : null;
  }

  function parseDate(raw) {
    if (!raw) return null;
    if (typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) {
        const parts = raw.trim().split('-');
        return new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
    }
    const value = new Date(raw);
    return Number.isNaN(value.getTime()) ? null : value;
  }

  function parseCsv(text) {
    const lines = text.trim().split(/\r?\n/);
    if (lines.length < 2) return [];
    const headers = lines.shift().split(',').map(h => h.trim().replace(/^"|"$/g, ''));
    return lines.map((line, idx) => {
        const values = [];
        let current = '';
        let inQuote = false;
        for (let i = 0; i < line.length; i++) {
            if (line[i] === '"') { inQuote = !inQuote; continue; }
            if (line[i] === ',' && !inQuote) { values.push(current.trim()); current = ''; }
            else { current += line[i]; }
        }
        values.push(current.trim());
        const row = {};
        headers.forEach((h, i) => row[h] = values[i] || '');
        return {
            id: `r-${idx}`,
            vendor: row['Vendor'] || row['Merchant'] || row['Description'] || 'Unknown',
            date: parseDate(row['Date']),
            amount: parseAmount(row['Amount']),
            notes: row['Item Name / Detailed Description'] || row['Notes'] || row['Memo'] || row['Description'] || '',
            statement: row['Original Statement'] || row['Statement'] || '',
            status: 'pending',
            message: ''
        };
    }).filter(r => r.amount !== null);
  }

  // --- DOM Interaction ---

  function clickLike(element) {
    if (!element) return;
    element.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
    element.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    element.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true }));
    element.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
    element.click();
  }

  function getManualMatchRow() {
    if (state.manualCandidateRow && document.contains(state.manualCandidateRow)) {
      return state.manualCandidateRow;
    }
    const rows = getTransactionRows();
    for (const row of rows) {
      if (row.querySelector('[aria-expanded="true"]')) return row;
    }
    for (const row of rows) {
      if (row.getAttribute('aria-selected') === 'true') return row;
    }
    return rows[0] || null;
  }

  async function completeManualMatch(matchRow) {
    if (!matchRow) return;
    state.currentMatchRow = matchRow;
    await captureInitialState();
    state.interactionState = 'reviewing';
    updateUIState(state.activeIndex, 'reviewing', 'Reviewing');
  }

  function observeManualMatch() {
    if (state.manualObserver) return;
    state.manualObserver = new MutationObserver(() => {
      if (!state.manualActive || state.manualPending) return;
      const els = getDrawerElements();
      if (!els || !els.drawer) return;
      const row = getManualMatchRow();
      if (!row) return;
      state.manualPending = true;
      completeManualMatch(row);
    });
    state.manualObserver.observe(document.body, { childList: true, subtree: true });
  }

  function enterManualMatch() {
    if (state.activeIndex < 0) return;
    state.manualPrevMinimized = state.minimized;
    state.minimized = false;
    state.manualActive = true;
    state.manualPending = false;
    state.manualCandidateRow = null;
    state.interactionState = 'manual_match';
    if (state.panelEl) {
      state.panelEl.classList.remove('msm-minimized');
      state.panelEl.classList.add('msm-manual');
    }
    observeManualMatch();
    updateManualUI();
  }

  function exitManualMatch({ toIdle = true } = {}) {
    state.manualActive = false;
    state.manualPending = false;
    state.manualCandidateRow = null;
    if (state.panelEl) {
      state.panelEl.classList.remove('msm-manual');
      state.panelEl.classList.toggle('msm-minimized', state.manualPrevMinimized);
    }
    state.minimized = state.manualPrevMinimized;
    if (toIdle) {
      state.interactionState = 'idle';
      updateUIState(state.activeIndex, 'idle', 'Ready');
    } else {
      updateUIState(state.activeIndex, state.interactionState, 'Ready');
    }
  }

  function updateManualUI() {
    if (!state.manualActive) return;
    const status = document.getElementById('msm-manual-status');
    const merchantEl = document.getElementById('msm-manual-merchant');
    const amountEl = document.getElementById('msm-manual-amount');
    const dateEl = document.getElementById('msm-manual-date');
    const detailEl = document.getElementById('msm-manual-detail');
    const btnApply = document.getElementById('msm-manual-apply');
    const btnSave = document.getElementById('msm-manual-save');
    const btnCancel = document.getElementById('msm-manual-cancel');
    if (!status || !merchantEl || !amountEl || !dateEl || !detailEl || !btnApply || !btnSave || !btnCancel) return;

    if (state.activeIndex < 0 || state.activeIndex >= state.receipts.length) {
      merchantEl.textContent = 'No entry selected';
      amountEl.textContent = '--';
      dateEl.textContent = '—';
      detailEl.textContent = 'Pick an entry from the list.';
    } else {
      const entry = state.receipts[state.activeIndex];
      const amt = entry.amount === null ? '--' : `$${Math.abs(entry.amount).toFixed(2)}`;
      const dateStr = entry.date
        ? entry.date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
        : 'No date';
      const detail = entry.statement && entry.statement !== entry.vendor
        ? entry.statement
        : (entry.notes ? entry.notes : 'No notes');
      merchantEl.textContent = entry.vendor;
      amountEl.textContent = amt;
      dateEl.textContent = dateStr;
      detailEl.textContent = detail;
    }

    if (state.interactionState === 'reviewing') {
      status.textContent = 'Drawer open. Apply to link.';
      btnApply.style.display = 'flex';
      btnSave.style.display = 'none';
      btnCancel.textContent = 'Cancel';
      btnCancel.style.gridColumn = 'auto';
    } else if (state.interactionState === 'reviewing_modified') {
      status.textContent = 'Applied. Save to finish.';
      btnApply.style.display = 'none';
      btnSave.style.display = 'flex';
      btnCancel.textContent = 'Undo';
      btnCancel.style.gridColumn = 'auto';
    } else {
      status.textContent = 'Open a transaction drawer to link.';
      btnApply.style.display = 'none';
      btnSave.style.display = 'none';
      btnCancel.textContent = 'Cancel';
      btnCancel.style.gridColumn = '1 / -1';
    }

  }

  async function manualApply() {
    if (!state.manualActive) return;
    if (state.interactionState !== 'reviewing') return;
    await applyChangesInDrawer();
    updateManualUI();
  }

  async function manualSave() {
    if (!state.manualActive) return;
    if (state.interactionState !== 'reviewing_modified') return;
    await saveAndClose();
    exitManualMatch({ toIdle: false });
  }

  async function manualCancel() {
    if (!state.manualActive) return;
    if (state.interactionState === 'reviewing_modified') {
      const ok = await revertChangesInDrawer({ keepOpen: true });
      if (!ok) return;
      return;
    }
    exitManualMatch({ toIdle: true });
  }

  async function openSearchPopover(signal) {
    let input = document.querySelector('input[name="search"]');
    if (input) return input;

    const container = document.querySelector('div[class*="Page__ScrollHeaderContainer"]') || document.body;
    let searchBtn = Array.from(container.querySelectorAll('button')).find(b => b.textContent.toLowerCase().includes('search'));
    if (!searchBtn) {
        const icon = container.querySelector('span[class*="TransactionSearchButton__SearchIcon"]');
        if (icon) searchBtn = icon.closest('button');
    }
    if (searchBtn) { clickLike(searchBtn); await sleep(50); }

    for (let i = 0; i < 20; i++) {
      if (signal?.aborted) return null;
      input = document.querySelector('input[name="search"]');
      if (input) return input;
      await sleep(50);
    }
    return document.querySelector('input[placeholder*="search" i]');
  }

  async function applySearch(term, signal) {
    const input = await openSearchPopover(signal);
    if (!input) return false;
    const normalizedTerm = String(term || '').trim();
    const prevSignature = getListSignature();
    const currentValue = String(input.value || '').trim();
    const sameTerm = currentValue.toLowerCase() === normalizedTerm.toLowerCase();

    if (sameTerm && prevSignature !== '0|' && !hasNoResultsMessage(normalizedTerm)) {
        await sleep(SEARCH_POST_DELAY_MS);
        state.lastSearchTerm = normalizedTerm;
        state.lastSearchSignature = prevSignature;
        return true;
    }
    
    // Clear existing
    input.focus();
    input.click();
    setNativeValue(input, '');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await sleep(SEARCH_KEY_DELAY_MS);
    if (signal?.aborted) return false;

    // Set new value
    setNativeValue(input, normalizedTerm);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await sleep(SEARCH_KEY_DELAY_MS);
    
    const form = input.closest('form');
    if (form) form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await sleep(SEARCH_POST_DELAY_MS);
    const waitResult = await waitForListChange(prevSignature, normalizedTerm, signal);
    if (waitResult === 'aborted') return false;
    state.lastSearchTerm = normalizedTerm;
    state.lastSearchSignature = getListSignature();
    return true;
  }

  function getTransactionRows() {
    return Array.from(document.querySelectorAll('[data-test-id="virtuoso-item-list"] > [data-index]'));
  }

  function getListSignature() {
    const rows = getTransactionRows();
    if (rows.length === 0) return '0|';
    const first = getRowSignature(rows[0]);
    const last = getRowSignature(rows[rows.length - 1]);
    return `${rows.length}|${first}|${last}`;
  }

  function getScrollContainer() {
    const scroller = document.querySelector('[data-test-id="virtuoso-scroller"]');
    if (scroller) return scroller;
    const list = document.querySelector('[data-test-id="virtuoso-item-list"]');
    if (!list) return null;
    let el = list.parentElement;
    while (el && el !== document.body) {
      const style = getComputedStyle(el);
      if (/(auto|scroll)/.test(style.overflowY)) return el;
      el = el.parentElement;
    }
    return document.scrollingElement || document.documentElement;
  }

  function getRowSignature(row) {
    if (!row) return '';
    return `${row.getAttribute('data-index') || ''}|${row.innerText || ''}`;
  }

  function hasNoResultsMessage(term) {
    const normalizedTerm = term ? String(term).toLowerCase() : '';
    const empty = document.querySelector('[class*="TransactionsList__EmptyWrapper"]');
    if (empty) {
      const titleEl = empty.querySelector('[class*="Empty__EmptyTitle"]') || empty;
      const subtitleEl = empty.querySelector('[class*="Empty__EmptySubtitle"]');
      const titleText = (titleEl.textContent || '').toLowerCase();
      const subtitleText = (subtitleEl?.textContent || '').toLowerCase();
      const matchesTerm = normalizedTerm ? subtitleText.includes(normalizedTerm) : true;
      if (titleText.includes('no transactions found') && matchesTerm) return true;
    }
    const title = document.querySelector('[class*="Empty__EmptyTitle"]');
    if (title) {
      const titleText = (title.textContent || '').toLowerCase();
      if (titleText.includes('no transactions found')) {
        if (!normalizedTerm) return true;
        const subtitle = document.querySelector('[class*="Empty__EmptySubtitle"]');
        const subtitleText = (subtitle?.textContent || '').toLowerCase();
        if (subtitleText.includes(normalizedTerm)) return true;
      }
    }
    if (!normalizedTerm) {
      const text = document.body.textContent || '';
      return /no transactions found/i.test(text);
    }
    return false;
  }

  function waitForRowsOrNoResults(vendor, signal, timeoutMs = RESULTS_WAIT_MS) {
    return new Promise((resolve) => {
      if (signal?.aborted) return resolve('aborted');

      let observer;
      let timeout;
      const cleanup = () => {
        if (observer) observer.disconnect();
        if (timeout) clearTimeout(timeout);
      };

      const check = () => {
        if (signal?.aborted) { cleanup(); return resolve('aborted'); }
        if (getTransactionRows().length > 0) { cleanup(); return resolve('rows'); }
        if (hasNoResultsMessage(vendor)) { cleanup(); return resolve('no_results'); }
        return false;
      };

      if (check()) return;
      observer = new MutationObserver(() => check());
      observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true });
      timeout = setTimeout(() => { cleanup(); resolve('timeout'); }, timeoutMs);

      if (signal) {
        signal.addEventListener('abort', () => {
          cleanup();
          resolve('aborted');
        }, { once: true });
      }
    });
  }

  function waitForTransactionListReady(vendor, signal, timeoutMs = 5000) {
    return new Promise((resolve) => {
      if (signal?.aborted) return resolve(false);

      let observer;
      let timeout;
      const cleanup = () => {
        if (observer) observer.disconnect();
        if (timeout) clearTimeout(timeout);
      };

      const check = () => {
        if (signal?.aborted) { cleanup(); return resolve(false); }
        if (hasNoResultsMessage(vendor)) { cleanup(); return resolve('no_results'); }
        const rows = getTransactionRows();
        if (rows.length > 0) {
          cleanup();
          return resolve(true);
        }
        return false;
      };

      if (check()) return;
      observer = new MutationObserver(() => check());
      observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true });
      timeout = setTimeout(() => { cleanup(); resolve(false); }, timeoutMs);

      if (signal) {
        signal.addEventListener('abort', () => {
          cleanup();
          resolve(false);
        }, { once: true });
      }
    });
  }

  function waitForRowChange(prevSignature, signal, timeoutMs = SCROLL_WAIT_MS) {
    return new Promise((resolve) => {
      if (signal?.aborted) return resolve(false);
      const list = document.querySelector('[data-test-id="virtuoso-item-list"]');
      let observer;
      let timeout;
      const cleanup = () => {
        if (observer) observer.disconnect();
        if (timeout) clearTimeout(timeout);
      };
      const check = () => {
        const rows = getTransactionRows();
        const sig = getRowSignature(rows[rows.length - 1]);
        if (sig && sig !== prevSignature) { cleanup(); return resolve(true); }
        return false;
      };

      if (check()) return;
      if (!list) {
        setTimeout(() => resolve(false), 100);
        return;
      }
      observer = new MutationObserver(() => check());
      observer.observe(list, { childList: true, subtree: true, characterData: true, attributes: true });
      timeout = setTimeout(() => { cleanup(); resolve(false); }, timeoutMs);

      if (signal) {
        signal.addEventListener('abort', () => {
          cleanup();
          resolve(false);
        }, { once: true });
      }
    });
  }

  function waitForListChange(prevSignature, vendor, signal, timeoutMs = RESULTS_WAIT_MS) {
    return new Promise((resolve) => {
      if (signal?.aborted) return resolve('aborted');

      const list = document.querySelector('[data-test-id="virtuoso-item-list"]');
      let observer;
      let timeout;
      const cleanup = () => {
        if (observer) observer.disconnect();
        if (timeout) clearTimeout(timeout);
      };

      const check = () => {
        if (signal?.aborted) { cleanup(); return resolve('aborted'); }
        if (hasNoResultsMessage(vendor)) { cleanup(); return resolve('no_results'); }
        const sig = getListSignature();
        if (sig !== prevSignature && sig !== '0|') { cleanup(); return resolve('changed'); }
        return false;
      };

      if (check()) return;
      observer = new MutationObserver(() => check());
      observer.observe(list || document.body, { childList: true, subtree: true, characterData: true, attributes: true });
      timeout = setTimeout(() => { cleanup(); resolve('timeout'); }, timeoutMs);

      if (signal) {
        signal.addEventListener('abort', () => {
          cleanup();
          resolve('aborted');
        }, { once: true });
      }
    });
  }

  function extractDateFromText(text) {
      if (!text) return null;
      const lower = text.toLowerCase();
      const now = new Date();
      if (lower.includes('today')) return new Date(now.getFullYear(), now.getMonth(), now.getDate());
      if (lower.includes('yesterday')) {
          now.setDate(now.getDate() - 1);
          return new Date(now.getFullYear(), now.getMonth(), now.getDate());
      }
      const isoMatch = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
      if (isoMatch) return new Date(parseInt(isoMatch[1], 10), parseInt(isoMatch[2], 10) - 1, parseInt(isoMatch[3], 10));
      const match = text.match(/(January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},\s+\d{4}/i);
      return match ? new Date(match[0]) : null;
  }

  function getRowDetails(row) {
    const text = (row.innerText || '').toLowerCase();
    const amountText = text.match(/-?[$€£]?\s?[\d,]+\.\d{2}/);
    let amount = null;
    if (amountText) amount = parseAmount(amountText[0]);
    
    let date = null;
    let current = row.previousElementSibling;
    while(current && !date) {
        if (current.innerText && extractDateFromText(current.innerText)) date = extractDateFromText(current.innerText);
        current = current.previousElementSibling;
    }
    if (!date) {
        const sticky = document.querySelector('[data-test-id="virtuoso-top-item-list"]');
        if (sticky) date = extractDateFromText(sticky.innerText);
    }
    return { element: row, text, amount, date };
  }

  function getDrawerMerchantName() {
    const { merchantBtn, drawer } = getDrawerElements() || {};
    if (!merchantBtn) return '';
    const valContainer = merchantBtn.querySelector('[class*="SelectValue"], [class*="Value"]');
    const textFromValue = valContainer ? valContainer.textContent : '';
    const textFromBtn = merchantBtn.textContent || merchantBtn.innerText || '';
    const textFromTitle = merchantBtn.getAttribute('title') || '';
    const textFromAria = merchantBtn.getAttribute('aria-label') || '';
    const textFromData = merchantBtn.getAttribute('data-value') || '';
    const inputValue = drawer ? (drawer.querySelector('input[name*="merchant" i], input[aria-label*="merchant" i]')?.value || '') : '';
    const merchant = (textFromValue || textFromBtn || textFromTitle || textFromAria || textFromData || inputValue || '').trim();
    const clean = merchant.replace(/[\uE000-\uF8FF]/g, '').trim();
    if (state.settings.debug) {
      Logger.debug(`Merchant read: "${clean}"`, {
        textFromValue, textFromBtn, textFromTitle, textFromAria, textFromData, inputValue
      });
    }
    return clean;
  }

  function getOpenPopover() {
    const poppers = Array.from(document.querySelectorAll('div[data-radix-popper-content-wrapper]'));
    for (const popper of poppers) {
      const rect = popper.getBoundingClientRect();
      if (rect.width < 6 || rect.height < 6) continue;
      const style = window.getComputedStyle(popper);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue;
      if (popper.querySelector('input[placeholder*="search" i], [role="option"], [data-radix-collection-item]')) {
        return popper;
      }
    }
    return null;
  }

  async function waitForMerchantValue(target, timeoutMs = MERCHANT_WAIT_MS) {
    const targetNorm = cleanString(target);
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      const currentNorm = cleanString(getDrawerMerchantName());
      if (currentNorm && currentNorm === targetNorm) return true;
      await sleep(50);
    }
    return false;
  }

  async function findBestMatch(entry, signal) {
    const waitResult = await waitForRowsOrNoResults(entry.vendor, signal);
    if (waitResult === 'no_results' || waitResult === 'timeout') return null;

    const scrollContainer = getScrollContainer();
    if (scrollContainer) {
        scrollContainer.scrollTop = 0;
        await sleep(200);
    }

    const vendorLower = entry.vendor ? entry.vendor.toLowerCase() : '';
    const allowedDiff = Math.abs(entry.amount) * (state.settings.amountFuzzPct / 100);
    const targetDate = entry.date;

    let attempts = 0;
    let lastSignature = '';
    let consecutiveNoProgress = 0;
    const MAX_NO_PROGRESS = 3;
    const SCORE_THRESHOLD = 40;

    if (state.settings.debug) {
        Logger.debug(`Finding match for: ${entry.vendor} $${entry.amount} ${targetDate ? targetDate.toLocaleDateString() : 'no date'}`);
    }

    while (attempts <= MAX_SCROLL_ATTEMPTS) {
        if (signal?.aborted) throw new Error('Aborted');

        const rows = getTransactionRows();
        if (rows.length === 0) return null;

        let bestRow = null;
        let bestScore = -Infinity;
        let oldestVisibleDate = null;
        let newestVisibleDate = null;

        for (const row of rows) {
            const { text, amount, date } = getRowDetails(row);
            if (amount === null) continue;

            if (date) {
                if (!newestVisibleDate || date > newestVisibleDate) newestVisibleDate = date;
                if (!oldestVisibleDate || date < oldestVisibleDate) oldestVisibleDate = date;
            }

            const amountDiff = Math.abs(Math.abs(amount) - Math.abs(entry.amount));

            if (amountDiff <= allowedDiff + 0.01) {
                let score = 100 - (amountDiff * 100);
                if (text.includes(vendorLower)) score += 50;
                else score -= 30;
                if (entry.date && date) {
                    const diffTime = Math.abs(entry.date - date);
                    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
                    if (diffDays <= state.settings.dateFuzzDays) score += 40;
                    else score -= 150;
                } else if (!date) score -= 5;
                if (score > bestScore) { bestScore = score; bestRow = row; }
            }
        }

        if (bestRow && bestScore > SCORE_THRESHOLD) {
            if (state.settings.debug) {
                Logger.debug(`Match found! Score: ${bestScore}, Attempts: ${attempts}`);
            }
            return bestRow;
        }

        if (!scrollContainer) {
            if (state.settings.debug) Logger.debug('No scroll container, stopping search');
            break;
        }

        const atBottom = scrollContainer.scrollTop + scrollContainer.clientHeight >= scrollContainer.scrollHeight - SCROLL_BOTTOM_EPS;
        if (atBottom) {
            if (state.settings.debug) Logger.debug('Reached bottom of transaction list');
            break;
        }

        let shouldContinueScrolling = true;
        if (targetDate && oldestVisibleDate) {
            if (targetDate < oldestVisibleDate) {
                shouldContinueScrolling = true;
                if (state.settings.debug && newestVisibleDate) {
                    Logger.debug(`Target date ${targetDate.toLocaleDateString()} is older than visible range ${oldestVisibleDate.toLocaleDateString()} - ${newestVisibleDate.toLocaleDateString()}`);
                }
            } else if (newestVisibleDate && targetDate > newestVisibleDate) {
                if (state.settings.debug) {
                    Logger.debug(`Target date ${targetDate.toLocaleDateString()} is newer than visible range, stopping`);
                }
                shouldContinueScrolling = false;
            } else {
                if (state.settings.debug) {
                    Logger.debug(`Target date in range but poor match (score: ${bestScore}), continuing`);
                }
            }
        }

        if (!shouldContinueScrolling) break;

        const lastRow = rows[rows.length - 1];
        const prevSignature = getRowSignature(lastRow);
        if (prevSignature && prevSignature === lastSignature) {
            consecutiveNoProgress++;
            if (consecutiveNoProgress >= MAX_NO_PROGRESS) {
                if (state.settings.debug) Logger.debug('Stuck scrolling detected, stopping');
                break;
            }
        } else {
            consecutiveNoProgress = 0;
        }
        lastSignature = prevSignature;

        updateUIState(state.activeIndex, 'searching', `Searching (${attempts + 1}/${MAX_SCROLL_ATTEMPTS})...`);

        scrollContainer.scrollBy({ top: scrollContainer.clientHeight * SCROLL_PAGE_RATIO, left: 0, behavior: 'auto' });
        const changed = await waitForRowChange(prevSignature, signal);

        if (!changed) {
            consecutiveNoProgress++;
            if (state.settings.debug) Logger.debug('No row change detected after scroll');
        }

        attempts++;
    }

    if (state.settings.debug) {
        Logger.debug(`No match found after ${attempts} scroll attempts`);
    }
    return null;
  }

  // --- Drawer Interaction ---

  function getDrawerElements() {
      const drawer = document.querySelector('.SideDrawer__Root-sc-1dp40he-0, [class*="TransactionDrawer"]');
      if (!drawer) return null;
      const notesInput = drawer.querySelector('textarea[name="notes"], textarea[id*="notes-"]');
      const merchantContainer = drawer.querySelector('div[class*="TransactionDrawerBody__MerchantSelectContainer"]');
      const merchantBtn = merchantContainer ? merchantContainer.querySelector('button[role="combobox"]') : null;
      return { drawer, notesInput, merchantBtn };
  }

  async function openDrawerOnly(row, signal) {
    if (!row) return;
    state.currentMatchRow = row;
    const drawerBtn = row.querySelector('.fs-drawer-toggle') || row.querySelector('button[class*="drawer"]');
    if (drawerBtn) clickLike(drawerBtn);
    else row.click();
    for (let i = 0; i < 20; i++) {
        if (signal?.aborted) return;
        const els = getDrawerElements();
        if (els && els.drawer) break;
        await sleep(100);
    }
  }

  async function captureInitialState() {
      await sleep(200);
      const els = getDrawerElements();
      if (!els) return;
      let merchant = '';
      for (let i = 0; i < 15; i++) {
          merchant = getDrawerMerchantName();
          if (merchant) break;
          await sleep(100);
      }
      state.initialValues = { notes: els.notesInput ? els.notesInput.value : '', merchant };
      if (state.settings.debug) Logger.debug('Captured initial state', state.initialValues);
  }

  async function setDrawerNotes(text) {
      const { notesInput } = getDrawerElements() || {};
      if (notesInput) {
          notesInput.focus();
          setNativeValue(notesInput, text);
          notesInput.dispatchEvent(new Event('input', { bubbles: true }));
          notesInput.dispatchEvent(new Event('change', { bubbles: true }));
          notesInput.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: ' ' }));
          await sleep(50);
          notesInput.blur();
      }
  }

  async function setDrawerMerchant(name, { force = false } = {}) {
      if (!name) return true;
      const { merchantBtn } = getDrawerElements() || {};
      if (!merchantBtn) return false;
      
      const currentName = getDrawerMerchantName();
      if (!force && cleanString(currentName) === cleanString(name)) return true;
      if (state.settings.debug) Logger.debug(`Set merchant -> "${name}" (current="${currentName}", force=${force})`);
      
      clickLike(merchantBtn);
      let widget = null;
      for (let i = 0; i < 20; i++) {
          widget = getOpenPopover();
          if (widget) break;
          await sleep(50);
      }
      if (!widget) {
          if (state.settings.debug) Logger.debug('Merchant popover not found');
          return false;
      }
      const searchInput = widget.querySelector('input[placeholder*="search" i], input[type="text"]');
      if (searchInput) {
          searchInput.focus();
          setNativeValue(searchInput, '');
          searchInput.dispatchEvent(new Event('input', { bubbles: true }));
          await sleep(60);
          setNativeValue(searchInput, name);
          searchInput.dispatchEvent(new Event('input', { bubbles: true }));
          await sleep(300); // Wait for results/create footer

          const createFooter = widget.querySelector('div[class*="CreateMerchantFooter"]');
          if (createFooter) {
              if (state.settings.debug) Logger.debug('Clicking "Create" footer');
              clickLike(createFooter);
          } else {
              // Fallback: click first option if Create footer not found (e.g. strict match)
              if (state.settings.debug) Logger.debug('Create footer missing, clicking first option');
              const firstOpt = widget.querySelector('[role="option"]');
              if (firstOpt) clickLike(firstOpt);
          }
      } else {
           // Fallback if no search input found
           const firstOpt = widget.querySelector('[role="option"]');
           if (firstOpt) clickLike(firstOpt);
      }
      
      let updated = await waitForMerchantValue(name, 4000);
      if (updated) {
          document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          await sleep(100);
      }
      return updated;
  }

  async function applyChangesInDrawer() {
      const entry = state.receipts[state.activeIndex];
      if (!state.initialValues || !state.initialValues.merchant) {
          const { notesInput } = getDrawerElements() || {};
          state.initialValues = {
              notes: notesInput ? notesInput.value : (state.initialValues ? state.initialValues.notes : ''),
              merchant: getDrawerMerchantName()
          };
          if (state.settings.debug) Logger.debug('Backfilled initial state before apply', state.initialValues);
      }
      await setDrawerNotes(entry.notes);
      const newMerchant = entry.statement || entry.vendor;
      if (newMerchant) await setDrawerMerchant(newMerchant, { allowCreate: true });
      state.interactionState = 'reviewing_modified';
      updateUIState(state.activeIndex, 'reviewing_modified', 'Press Next to Save');
  }

  async function revertChangesInDrawer({ keepOpen = false } = {}) {
      if (!state.initialValues) return false;
      if (state.settings.debug) {
        Logger.debug('Revert start', {
          initialMerchant: state.initialValues.merchant,
          initialNotes: state.initialValues.notes
        });
      }
      await setDrawerNotes(state.initialValues.notes);
      // Force "create" strategy for reverting too, per instructions
      const merchantOk = await setDrawerMerchant(state.initialValues.merchant, { force: true });
      const confirmed = merchantOk || await waitForMerchantValue(state.initialValues.merchant, 4000);
      if (state.settings.debug) {
        Logger.debug('Revert result', { merchantOk, confirmed, current: getDrawerMerchantName() });
      }
      if (!confirmed) {
          updateUIState(state.activeIndex, 'reviewing_modified', 'Merchant not reverted');
          if (state.manualActive) {
              const status = document.getElementById('msm-manual-status');
              if (status) status.textContent = 'Merchant not reverted. Try again.';
          }
          return false;
      }
      if (!keepOpen) {
          await closePanels();
          state.interactionState = 'idle';
          updateUIState(state.activeIndex, 'idle', 'Cancelled');
      } else {
          state.interactionState = 'reviewing';
          updateUIState(state.activeIndex, 'reviewing', 'Reverted');
      }
      return true;
  }

  async function saveAndClose() {
      await closePanels();
      updateRowStatus(state.activeIndex, 'done', 'Saved');
      state.interactionState = 'waiting_next';
      updateUIState(state.activeIndex, 'waiting_next', 'Saved. Ready for Next.');
  }

  async function closePanels() {
       document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
       await sleep(100);
       const closeBtn = document.querySelector('button[aria-label="Close"]');
       if (closeBtn) closeBtn.click();
       const shield = document.querySelector('[class*="Shield-"]');
       if (shield) shield.click();
  }
  
  // --- Add Transaction Logic ---
  
  async function performAddTransaction() {
      state.interactionState = 'adding';
      updateUIState(state.activeIndex, 'adding', 'Opening Modal...');
      
      const addBtn = document.querySelector('a[href*="/transactions/add-transaction"]');
      if (!addBtn) {
          Logger.error('Add transaction button not found');
          state.interactionState = 'no_match';
          updateUIState(state.activeIndex, 'no_match', 'Button not found');
          return;
      }
      
      Logger.debug('Clicking Add Transaction button...');
      clickLike(addBtn);
      
      // Wait for modal and specifically the amount input to ensure content is ready
      // Using a specific selector inside the dialog role confirms the internal form is rendered.
      const amountInputSelector = 'div[role="dialog"] input[name="amount"]';
      const inputReady = await waitForElement(amountInputSelector, 5000);
      
      if (!inputReady) {
          Logger.error('Modal inputs not detected');
          state.interactionState = 'no_match';
          updateUIState(state.activeIndex, 'no_match', 'Modal inputs not found');
          return;
      }

      // We found the input, so the modal and form are definitely there.
      // Now we find the modal container relative to the input we found to ensure scoping.
      const modal = inputReady.closest('div[role="dialog"]');
      
      // Extra sleep to ensure React hydration is settled
      await sleep(500);

      updateUIState(state.activeIndex, 'adding', 'Populating...');
      const entry = state.receipts[state.activeIndex];
      Logger.debug('Populating modal with entry:', entry);
      
      // --- Date ---
      try {
          const dateInput = modal.querySelector('input[name^="date"], input[placeholder="Date"]');
          if (dateInput && entry.date) {
              const dateStr = entry.date.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
              Logger.debug(`Setting date to: ${dateStr}`);
              
              dateInput.focus();
              dateInput.setSelectionRange(0, dateInput.value.length);
              setNativeValue(dateInput, dateStr);
              dateInput.dispatchEvent(new Event('input', { bubbles: true }));
              dateInput.dispatchEvent(new Event('change', { bubbles: true }));
              dateInput.blur();
          } else {
             Logger.debug('Date input not found or no date in entry');
          }
      } catch (e) { Logger.error('Error setting date', e); }
      
      // --- Amount ---
      try {
          // We already found this earlier, but selecting again in scope
          const amountInput = modal.querySelector('input[name="amount"]');
          if (amountInput && entry.amount !== null) {
              const absAmount = Math.abs(entry.amount).toFixed(2);
              Logger.debug(`Setting amount to: ${absAmount}`);
              setNativeValue(amountInput, absAmount);
              amountInput.dispatchEvent(new Event('input', { bubbles: true }));
              amountInput.dispatchEvent(new Event('change', { bubbles: true }));
          } else {
              Logger.debug('Amount input not found (unexpected)');
          }
      } catch (e) { Logger.error('Error setting amount', e); }
      
      // --- Merchant ---
      try {
          const merchantInput = modal.querySelector('input[id*="merchantName"]');
          const merchantValue = entry.statement || entry.vendor;
          
          if (merchantInput && merchantValue) {
              Logger.debug(`Setting merchant to: ${merchantValue}`);
              merchantInput.focus();
              setNativeValue(merchantInput, merchantValue);
              merchantInput.dispatchEvent(new Event('input', { bubbles: true }));
              
              // Wait for dropdown results to appear
              await sleep(1500); // Give it time to search
              
              // 1. Try finding the specific "Create new..." label class from the user's snippet
              let createOption = modal.querySelector('[class*="MerchantSearchSelect__CreateOptionLabel"]');
              
              // 2. If not found in modal, check document (in case of portal)
              if (!createOption) {
                  createOption = document.querySelector('[class*="MerchantSearchSelect__CreateOptionLabel"]');
              }

              // 3. Fallback: Search for any menu item text "Create new"
              if (!createOption) {
                   const menuItems = Array.from(document.querySelectorAll('div[class*="react-select__menu"] div[role="menuitem"]'));
                   createOption = menuItems.find(item => item.textContent.toLowerCase().includes('create new'));
              }

              if (createOption) {
                  Logger.debug('Found Create Merchant option, clicking...');
                  // Click the option container (the menu item), not just the span label if possible
                  const clickable = createOption.closest('[role="menuitem"]') || createOption;
                  clickLike(clickable);
              } else {
                  Logger.debug('Create option not found, hitting Enter to select first option...');
                  // If we don't see create, maybe it exists? Or maybe we just hit enter.
                  merchantInput.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter', code: 'Enter', keyCode: 13 }));
              }
          } else {
              Logger.debug('Merchant input not found or no merchant value');
          }
      } catch (e) { Logger.error('Error setting merchant', e); }
      
      // --- Notes ---
      try {
          const notesInput = modal.querySelector('input[name="notes"], textarea[name="notes"]');
          const noteVal = entry.notes || entry.statement;
          if (notesInput && noteVal) {
              Logger.debug(`Setting notes to: ${noteVal}`);
              setNativeValue(notesInput, noteVal);
              notesInput.dispatchEvent(new Event('input', { bubbles: true }));
              notesInput.dispatchEvent(new Event('change', { bubbles: true }));
          } else {
             Logger.debug('Notes input not found');
          }
      } catch (e) { Logger.error('Error setting notes', e); }
      
      updateUIState(state.activeIndex, 'adding', 'Complete in Modal');
      
      // Watch for modal close
      const observer = new MutationObserver(() => {
          if (!document.contains(modal)) {
              Logger.info('Modal closed, marking as added');
              observer.disconnect();
              updateRowStatus(state.activeIndex, 'added', 'Added');
              state.interactionState = 'waiting_next';
              updateUIState(state.activeIndex, 'waiting_next', 'Transaction Added');
          }
      });
      observer.observe(document.body, { childList: true, subtree: true });
  }

  // --- Logic Controllers ---

  /**
   * Determines if a transaction row matches the CSV entry sufficiently to skip manual review.
   */
  function shouldSkipTransaction(matchRow, entry) {
      const merchantBtn = matchRow.querySelector('button[role="combobox"][title]');
      let currentMerchant = '';
      if (merchantBtn) {
          currentMerchant = merchantBtn.getAttribute('title');
      } else {
          // Fallback for when title isn't on button
          const valDiv = matchRow.querySelector('div[class*="TransactionMerchantSelect"]');
          if (valDiv) currentMerchant = valDiv.innerText;
      }

      const normalizedCurrent = cleanString(currentMerchant);
      const normalizedTarget = cleanString(entry.statement || entry.vendor);
      
      Logger.debug(`Skip Check: Cur='${normalizedCurrent}' Target='${normalizedTarget}'`);

      if (normalizedCurrent && normalizedCurrent === normalizedTarget) {
          // Merchant matches. Now check if we have pending notes to add.
          if (!entry.notes) {
              return true; // No notes to add, skip.
          } else {
              // Check if notes already exist in the tooltip content
              // Use textContent to read hidden tooltip text
              const noteContent = matchRow.querySelector('[class*="TransactionNotesIcon__Content"]');
              const rowNotes = noteContent ? noteContent.textContent : '';
              
              if (cleanString(rowNotes).includes(cleanString(entry.notes))) {
                  return true; // Notes already present, skip.
              } else {
                  Logger.debug(`Skip Check Fail: Note mismatch. Row='${rowNotes}' Entry='${entry.notes}'`);
              }
          }
      }
      return false;
  }

  async function executeMatch(index) {
    if (index < 0 || index >= state.receipts.length) return;
    if (state.abortController) state.abortController.abort();
    state.abortController = new AbortController();
    const signal = state.abortController.signal;
    const entry = state.receipts[index];

    state.interactionState = 'searching';
    updateUIState(index, 'searching', 'Searching...');

    try {
        const searchOk = await applySearch(entry.vendor, signal);
        if (!searchOk) throw new Error('Search failed');

        const ready = await waitForTransactionListReady(entry.vendor, signal);
        if (ready === 'no_results') {
            state.interactionState = 'no_match';
            updateRowStatus(index, 'pending', 'No Match');
            updateUIState(index, 'no_match', 'No match found');
            return;
        }
        if (!ready) throw new Error('Transaction list failed to load');

        const matchRow = await findBestMatch(entry, signal);
        if (!matchRow) {
            state.interactionState = 'no_match';
            // Do not mark as missing immediately.
            updateRowStatus(index, 'pending', 'No Match'); 
            updateUIState(index, 'no_match', 'No match found');
            return;
        }

        if (shouldSkipTransaction(matchRow, entry)) {
            Logger.info('Skipping - already matched');
            updateRowStatus(index, 'done', 'Skipped');
            state.interactionState = 'waiting_next';
            updateUIState(index, 'waiting_next', 'Already Matched');
            return;
        }

        updateUIState(index, 'matched', 'Opening...');
        await openDrawerOnly(matchRow, signal);

        if (!signal.aborted) {
            await captureInitialState();
            state.interactionState = 'reviewing';
            updateUIState(index, 'reviewing', 'Reviewing');
        }

    } catch (err) {
        if (err.message === 'Aborted') {
            updateUIState(index, 'pending', 'Cancelled');
        } else {
            Logger.error(err.message);
            updateUIState(index, 'error', 'Error');
        }
        state.interactionState = 'idle';
    }
  }

  async function triggerPrimaryAction() {
      if (state.manualActive) return;
      if (state.receipts.length === 0) {
          document.getElementById('msm-file-input').click();
          return;
      }
      
      // Combined Start + Match (First Entry)
      if (state.activeIndex === -1) {
          selectEntry(0);
          await sleep(800); // Allow UI to settle
          executeMatch(0);
          return;
      }

      if (state.interactionState === 'idle' || state.interactionState === 'initial') executeMatch(state.activeIndex);
      else if (state.interactionState === 'no_match') performAddTransaction();
      else if (state.interactionState === 'reviewing') applyChangesInDrawer();
      else if (state.interactionState === 'reviewing_modified') saveAndClose();
      else if (state.interactionState === 'waiting_next') {
          state.interactionState = 'idle';
          const nextIndex = state.activeIndex + 1;
          selectEntry(nextIndex);
          executeMatch(nextIndex);
      }
  }

  async function triggerSecondaryAction() {
      if (state.manualActive) return;
      if (state.abortController) { state.abortController.abort(); state.abortController = null; }
      
      if (state.interactionState === 'no_match') {
          updateRowStatus(state.activeIndex, 'pending', 'Retrying');
          state.interactionState = 'idle';
          executeMatch(state.activeIndex);
          return;
      }

      if (state.interactionState === 'reviewing_modified') {
          const ok = await revertChangesInDrawer();
          if (!ok) return;
      }
      else {
          closePanels();
          state.interactionState = 'idle';
          if (state.activeIndex >= 0) updateRowStatus(state.activeIndex, 'pending', 'Cancelled');
      }
      updateUIState(state.activeIndex, 'idle', 'Ready');
  }

  function selectEntry(index) {
    if (index < 0 || index >= state.receipts.length) return;
    state.activeIndex = index;
    state.interactionState = 'idle'; 

    Array.from(document.querySelectorAll('.msm-receipt')).forEach(r => r.classList.remove('msm-active'));
    const row = state.panelEl.querySelector(`.msm-receipt[data-index="${index}"]`);
    if (row) {
        row.classList.add('msm-active');
        row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
    updateUIState(index, state.interactionState, 'Ready');
  }

  function updateRowStatus(index, status, msg) {
      if (index >= 0 && index < state.receipts.length) {
          state.receipts[index].status = status;
          if (msg) state.receipts[index].message = msg;
      }
      const row = state.panelEl.querySelector(`.msm-receipt[data-index="${index}"]`);
      if (row) {
          row.className = `msm-receipt ${index === state.activeIndex ? 'msm-active' : ''} msm-${status}`;
          const statEl = row.querySelector('.msm-r-status');
          if (statEl) statEl.textContent = formatStatus(status);
      }
      if (index === state.activeIndex) updateUIState(index, 'idle', msg || 'Ready');
  }

  function updateUIState(index, mode, msg) {
      const btnMain = document.getElementById('msm-action-main');
      const btnSec = document.getElementById('msm-action-sec');
      
      if (!btnMain || !btnSec) return;

      let mainText = 'Find Match';
      let secIcon = '';
      
      // State Mapping
      if (state.receipts.length === 0) mainText = 'Import CSV';
      else if (state.activeIndex === -1) mainText = 'Start Review';
      else if (mode === 'searching') mainText = 'Searching...';
      else if (mode === 'matched') mainText = 'Opening...';
      else if (mode === 'reviewing') { mainText = 'Apply Changes'; secIcon = ICONS.arrowLeft; }
      else if (mode === 'reviewing_modified') { mainText = 'Save'; secIcon = ICONS.undo; }
      else if (mode === 'no_match') { mainText = 'Add Transaction'; secIcon = ICONS.retry; }
      else if (mode === 'adding') { mainText = 'Complete in Modal...'; secIcon = ''; }
      else if (mode === 'waiting_next') { mainText = 'Next Entry'; secIcon = ICONS.undo; }
      else if (mode === 'idle' || mode === 'initial') { mainText = 'Find Match'; secIcon = ''; }
      
      // If mode is no_match, use Plus icon for main button
      const mainIcon = mode === 'no_match' ? ICONS.plus : ICONS.arrowRight;
      btnMain.innerHTML = `<span>${mainText}</span>${mainIcon}`;

      if (secIcon) {
          btnSec.innerHTML = secIcon;
          btnSec.style.display = 'flex';
      } else {
          btnSec.style.display = 'none';
      }

      const btnManual = document.getElementById('msm-action-manual');
      const manualLinks = document.getElementById('msm-action-links');
      if (btnManual) btnManual.style.display = 'inline-flex';
      if (manualLinks) manualLinks.style.display = mode === 'no_match' ? 'flex' : 'none';

      if (state.manualActive) updateManualUI();
  }

  function updateContextSummary(index) {
     // Placeholder if needed, logic integrated in UI state currently
  }

  // --- Tooltip Logic ---

  function showTextTooltip(text, target) {
      if (!text) return;
      let tooltip = document.getElementById(TOOLTIP_ID);
      if (!tooltip) {
          tooltip = document.createElement('div');
          tooltip.id = TOOLTIP_ID;
          document.body.appendChild(tooltip);
      }
      tooltip.innerHTML = text;
      tooltip.className = 'msm-tt-header';
      tooltip.style.display = 'block';

      const rowRect = target.getBoundingClientRect();
      const ttRect = tooltip.getBoundingClientRect();
      
      let left = rowRect.left + (rowRect.width / 2) - (ttRect.width / 2);
      if (left < 10) left = 10;
      if (left + ttRect.width > window.innerWidth - 10) left = window.innerWidth - ttRect.width - 10;

      tooltip.style.left = `${left}px`;
      tooltip.style.top = `${rowRect.top - ttRect.height - 8}px`;
  }

  function showRowTooltip(entry, target) {
      let tooltip = document.getElementById(TOOLTIP_ID);
      if (!tooltip) {
          tooltip = document.createElement('div');
          tooltip.id = TOOLTIP_ID;
          document.body.appendChild(tooltip);
      }
      
      const lines = [];
      if (entry.statement && entry.statement !== entry.vendor) lines.push(entry.statement);
      if (entry.notes) lines.push(entry.notes);
      
      if (lines.length === 0) {
          tooltip.style.display = 'none';
          return;
      }

      tooltip.innerHTML = lines.join('<br>');
      tooltip.className = 'msm-tt-row';
      tooltip.style.display = 'block';

      const rect = state.panelEl.getBoundingClientRect();
      const rowRect = target.getBoundingClientRect();
      tooltip.style.left = 'auto';
      tooltip.style.right = `${window.innerWidth - rect.left + 10}px`; 
      tooltip.style.top = `${rowRect.top}px`;
  }

  function hideTooltip() {
      const tooltip = document.getElementById(TOOLTIP_ID);
      if (tooltip) tooltip.style.display = 'none';
  }

  // --- UI Construction ---

  function renderPanel() {
    const existing = document.getElementById(PANEL_ID);
    if (existing) existing.remove();

    const panel = document.createElement('div');
    panel.id = PANEL_ID;
    panel.innerHTML = `
      <div class="msm-header">
        <div class="msm-h-left">
           <label class="msm-icon-btn" id="msm-upload-btn">
             ${ICONS.upload}
             <input type="file" id="msm-file-input" hidden accept=".csv">
           </label>
        </div>
        <div class="msm-h-right">
           <button class="msm-icon-btn" id="msm-settings-toggle">${ICONS.settings}</button>
           <button class="msm-icon-btn" id="msm-min-btn">${ICONS.minimize}</button>
        </div>
      </div>
      
      <div class="msm-settings-panel" id="msm-settings-area" style="display:none;">
          <div class="msm-set-row"><label>Date Fuzz (Days)</label><input type="number" id="msm-date-fuzz" value="${state.settings.dateFuzzDays}"></div>
          <div class="msm-set-row"><label>Amount Fuzz (%)</label><input type="number" id="msm-amt-fuzz" value="${state.settings.amountFuzzPct}"></div>
      </div>

      <div class="msm-list" id="msm-list">
        <div class="msm-empty-state">Load a CSV to start</div>
      </div>

      <div class="msm-manual" id="msm-manual">
         <div class="msm-manual-card">
           <div class="msm-manual-row">
             <div class="msm-manual-merchant" id="msm-manual-merchant">No entry selected</div>
             <div class="msm-manual-amount" id="msm-manual-amount">--</div>
           </div>
           <div class="msm-manual-meta">
             <span class="msm-manual-date" id="msm-manual-date">—</span>
           </div>
           <div class="msm-manual-detail" id="msm-manual-detail">Pick an entry from the list.</div>
         </div>
         <div class="msm-manual-status" id="msm-manual-status">Open a transaction drawer to link.</div>
         <div class="msm-manual-actions">
          <button id="msm-manual-apply" class="msm-act-btn msm-pri" style="display:none"><span>Apply</span></button>
          <button id="msm-manual-save" class="msm-act-btn msm-pri" style="display:none"><span>Save</span></button>
          <button id="msm-manual-cancel" class="msm-act-btn msm-sec"><span>Cancel</span></button>
        </div>
      </div>

      <div class="msm-footer">
        <div class="msm-action-links" id="msm-action-links" style="display:none">
           <button id="msm-action-manual" class="msm-link-btn"><span>Manual match instead</span>${ICONS.arrowRight}</button>
        </div>
        <div class="msm-action-bar">
           <button id="msm-action-sec" class="msm-act-btn msm-sec" style="display:none"></button>
           <button id="msm-action-main" class="msm-act-btn msm-pri"><span>Import CSV</span>${ICONS.arrowRight}</button>
        </div>
      </div>
    `;

    document.body.appendChild(panel);
    state.panelEl = panel;

    // Tooltip Events
    const btnUpload = document.getElementById('msm-upload-btn');
    btnUpload.addEventListener('mouseenter', () => showTextTooltip('Import CSV', btnUpload));
    btnUpload.addEventListener('mouseleave', hideTooltip);

    const btnSettings = document.getElementById('msm-settings-toggle');
    btnSettings.addEventListener('click', () => {
        state.settingsOpen = !state.settingsOpen;
        document.getElementById('msm-settings-area').style.display = state.settingsOpen ? 'block' : 'none';
    });
    btnSettings.addEventListener('mouseenter', () => showTextTooltip('Settings', btnSettings));
    btnSettings.addEventListener('mouseleave', hideTooltip);

    const btnMin = document.getElementById('msm-min-btn');
    btnMin.addEventListener('click', () => {
        state.minimized = !state.minimized;
        panel.classList.toggle('msm-minimized', state.minimized);
    });
    btnMin.addEventListener('mouseenter', () => showTextTooltip('Minimize', btnMin));
    btnMin.addEventListener('mouseleave', hideTooltip);

    document.getElementById('msm-file-input').addEventListener('change', (e) => {
        if (e.target.files[0]) e.target.files[0].text().then(text => {
            // Reset everything for clean state
            state.activeIndex = -1;
            state.interactionState = 'initial';
            state.currentMatchRow = null;
            state.initialValues = null;
            
            state.receipts = parseCsv(text).sort((a, b) => a.vendor.localeCompare(b.vendor));
            renderList();
            
            if (state.receipts.length > 0) {
                // Auto-select the first entry so "Find Match" is ready immediately
                selectEntry(0);
            } else {
                updateUIState(-1, 'initial', 'Ready');
            }
        });
    });

    document.getElementById('msm-date-fuzz').addEventListener('change', (e) => { state.settings.dateFuzzDays = Number(e.target.value); saveSettings(); });
    document.getElementById('msm-amt-fuzz').addEventListener('change', (e) => { state.settings.amountFuzzPct = Number(e.target.value); saveSettings(); });
    
    document.getElementById('msm-action-main').addEventListener('click', triggerPrimaryAction);
    document.getElementById('msm-action-sec').addEventListener('click', triggerSecondaryAction);
    document.getElementById('msm-action-manual').addEventListener('click', enterManualMatch);
    document.getElementById('msm-manual-apply').addEventListener('click', manualApply);
    document.getElementById('msm-manual-save').addEventListener('click', manualSave);
    document.getElementById('msm-manual-cancel').addEventListener('click', manualCancel);

    document.addEventListener('click', (e) => {
        if (!state.manualActive) return;
        const row = e.target.closest('[data-test-id="virtuoso-item-list"] > [data-index]');
        if (row) state.manualCandidateRow = row;
    }, true);

    updateContextSummary(state.activeIndex);
  }

  function renderList() {
    const container = document.getElementById('msm-list');
    container.innerHTML = '';
    state.receipts.forEach((r, idx) => {
        const el = document.createElement('div');
        el.className = 'msm-receipt';
        el.dataset.index = idx;
        el.innerHTML = `
            <div class="msm-r-left">
                <div class="msm-r-vendor">${r.vendor}</div>
                <div class="msm-r-date">${r.date ? r.date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'No Date'}</div>
            </div>
            <div class="msm-r-right">
                <div class="msm-r-amt">$${Math.abs(r.amount).toFixed(2)}</div>
                <div class="msm-r-status">${formatStatus(r.status)}</div>
            </div>
        `;
        el.addEventListener('mouseenter', () => showRowTooltip(r, el));
        el.addEventListener('mouseleave', hideTooltip);
        el.addEventListener('click', () => {
            if (state.activeIndex === idx) triggerPrimaryAction();
            else selectEntry(idx);
        });
        container.appendChild(el);
    });
  }

  // --- Styles ---
  const style = document.createElement('style');
  style.textContent = `
    @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&display=swap');
    
    #${PANEL_ID} {
        position: fixed; top: 80px; right: 20px; width: 240px;
        background: rgba(22, 27, 34, 0.95);
        backdrop-filter: blur(12px);
        -webkit-backdrop-filter: blur(12px);
        border: 1px solid rgba(255,255,255,0.1);
        border-radius: 12px;
        z-index: 99999;
        font-family: 'Sohne', 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
        color: #e0e0e0;
        box-shadow: 0 10px 40px rgba(0,0,0,0.5);
        display: flex; flex-direction: column;
        max-height: 80vh;
        transition: opacity 0.2s, transform 0.2s;
        opacity: 0.8;
    }
    #${PANEL_ID}:hover { opacity: 1; }
    #${PANEL_ID}.msm-minimized { height: 48px; overflow: hidden; }
    #${PANEL_ID}.msm-minimized .msm-list,
    #${PANEL_ID}.msm-minimized .msm-footer { display: none; }
    #${PANEL_ID}.msm-manual { height: auto; width: 220px; max-height: none; }
    #${PANEL_ID}.msm-manual .msm-header,
    #${PANEL_ID}.msm-manual .msm-list,
    #${PANEL_ID}.msm-manual .msm-footer,
    #${PANEL_ID}.msm-manual .msm-settings-panel { display: none; }
    #${PANEL_ID}.msm-manual .msm-manual { display: flex; }

    /* Header */
    .msm-header {
        display: flex; justify-content: space-between; align-items: center;
        padding: 10px 12px;
        border-bottom: 1px solid rgba(255,255,255,0.08);
    }
    .msm-h-left, .msm-h-right { display: flex; gap: 8px; align-items: center; }
    
    .msm-icon-btn {
        background: transparent; border: none; color: #8b949e;
        cursor: pointer; padding: 6px; border-radius: 6px;
        display: flex; align-items: center; justify-content: center;
        transition: all 0.2s; position: relative;
    }
    .msm-icon-btn:hover { background: rgba(255,255,255,0.1); color: #fff; }
    .msm-badge {
        position: absolute; top: -2px; right: -2px;
        background: #3fb950; color: #0d1117;
        font-size: 9px; font-weight: bold;
        height: 14px; min-width: 14px; border-radius: 7px;
        display: flex; align-items: center; justify-content: center; padding: 0 3px;
    }

    /* Settings */
    .msm-settings-panel { padding: 10px 12px; background: rgba(0,0,0,0.2); border-bottom: 1px solid rgba(255,255,255,0.08); font-size: 11px; }
    .msm-set-row { display: flex; justify-content: space-between; margin-bottom: 6px; align-items: center; }
    .msm-set-row:last-child { margin-bottom: 0; }
    .msm-set-row input { width: 40px; background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.1); color: #fff; border-radius: 4px; padding: 2px 4px; text-align: right; }

    /* List */
    .msm-list { flex: 1; overflow-y: auto; padding: 4px 0 8px; }
    /* Scrollbar */
    .msm-list::-webkit-scrollbar { width: 4px; }
    .msm-list::-webkit-scrollbar-track { background: transparent; }
    .msm-list::-webkit-scrollbar-thumb { background: #484f58; border-radius: 2px; }
    .msm-list::-webkit-scrollbar-thumb:hover { background: #6e7681; }

    .msm-empty-state { padding: 30px 20px; text-align: center; color: #6e7681; font-size: 12px; }


    .msm-receipt {
        padding: 5px 10px; cursor: pointer;
        border-left: 3px solid transparent;
        transition: background 0.15s;
        display: flex; justify-content: space-between; align-items: flex-start;
    }
    .msm-receipt:hover { background: rgba(255,255,255,0.03); }
    .msm-receipt.msm-active { background: rgba(56, 139, 253, 0.15); border-left-color: #388bfd; }
    
    /* Row States */
    .msm-done { opacity: 0.5; border-left-color: #3fb950 !important; }
    .msm-added { border-left-color: #51cf66 !important; } /* Green */
    .msm-missing { border-left-color: #ff6b6b !important; } /* Red */
    .msm-error { border-left-color: #f85149 !important; }
    
    .msm-r-left { display: flex; flex-direction: column; gap: 0px; flex: 1; min-width: 0; }
    .msm-r-right { display: flex; flex-direction: column; gap: 0px; align-items: flex-end; }

    .msm-r-vendor { font-weight: 600; font-size: 18px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: #e0e0e0; margin-bottom: 2px; }
    .msm-r-date { font-size: 13px; color: #8b949e; font-weight: 500; }
    
    .msm-r-amt { font-family: monospace; color: #e0e0e0; font-weight: 600; font-size: 16px; margin-bottom: 2px; }
    .msm-r-status { font-size: 11px; color: #8b949e; text-transform: uppercase; font-weight: 700; letter-spacing: 0.5px; }
    
    /* Specific colors for status text */
    .msm-added .msm-r-status { color: #51cf66; }
    .msm-missing .msm-r-status { color: #ff6b6b; }

    /* Footer Area */
    .msm-footer {
        background: rgba(0,0,0,0.2);
        border-radius: 0 0 12px 12px;
        border-top: 1px solid rgba(255,255,255,0.08);
        padding: 10px 12px;
        display: flex; flex-direction: column; gap: 8px;
    }
    
    /* Action Bar (Buttons) */
    .msm-action-bar {
        display: flex; flex-direction: row; gap: 8px; align-items: center;
    }
    
    /* Footer Links (Manual Match) */
    .msm-action-links {
        display: flex; justify-content: center; padding-bottom: 4px;
    }

    #${PANEL_ID} button.msm-act-btn {
        border: none; border-radius: 6px; font-size: 13px; font-weight: 600;
        cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 6px;
        min-height: 44px !important; height: 44px !important;
        transition: all 0.2s; line-height: 1.1; padding: 0 14px !important;
        box-sizing: border-box;
        appearance: none;
    }
    .msm-pri {
        flex: 1; background: #238636; color: white;
        box-shadow: 0 1px 3px rgba(0,0,0,0.2);
    }
    .msm-pri:hover { background: #2ea043; }
    
    .msm-sec {
        flex: 0 0 44px; /* Fixed width square */
        width: 44px;
        padding: 0 !important;
        justify-content: center;
        background: rgba(255,255,255,0.32);
        color: #ffffff;
        border: 1px solid rgba(255,255,255,0.28);
        box-shadow: inset 0 0 0 1px rgba(255,255,255,0.05);
    }
    .msm-sec:hover { background: rgba(255,255,255,0.4); }

    .msm-link-btn {
        background: transparent;
        border: none;
        color: #9aa4b2;
        font-size: 12px;
        font-weight: 600;
        padding: 0;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        cursor: pointer;
    }
    .msm-link-btn:hover {
        color: #e6edf3;
        text-decoration: underline;
        text-underline-offset: 3px;
    }

    .msm-manual {
        display: none;
        flex-direction: column;
        gap: 10px;
        margin: 0;
        padding: 10px;
    }
    .msm-manual-card {
        padding: 10px;
        background: linear-gradient(180deg, rgba(255,255,255,0.06), rgba(255,255,255,0.02));
        border: 1px solid rgba(255,255,255,0.08);
        border-radius: 10px;
        box-shadow: inset 0 1px 0 rgba(255,255,255,0.06);
        display: flex;
        flex-direction: column;
        gap: 6px;
    }
    .msm-manual-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
    }
    .msm-manual-merchant {
        font-size: 13px;
        font-weight: 600;
        color: #eef2f7;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .msm-manual-amount {
        font-size: 13px;
        font-weight: 600;
        color: #cfe3ff;
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    }
    .msm-manual-meta {
        font-size: 10px;
        color: #9aa4b2;
        text-transform: uppercase;
        letter-spacing: 0.6px;
        display: flex;
        align-items: center;
    }
    .msm-manual-detail {
        font-size: 11px;
        color: #c6d0db;
        line-height: 1.35;
        overflow: hidden;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
    }
    .msm-manual-status {
        font-size: 11px;
        color: #a6b2bf;
        line-height: 1.35;
        padding: 0;
    }
    .msm-manual-actions {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px;
        padding: 0;
    }
    .msm-manual-actions .msm-act-btn {
        width: 100%;
        min-height: 32px !important;
        height: 32px !important;
        font-size: 11px;
        padding: 0 8px !important;
    }

    /* Tooltip */
    #${TOOLTIP_ID} {
        position: fixed; z-index: 100000;
        background: #0d1117; border: 1px solid rgba(255,255,255,0.15);
        color: #c9d1d9; padding: 6px 10px; border-radius: 6px;
        font-size: 12px; line-height: 1.4;
        box-shadow: 0 4px 12px rgba(0,0,0,0.3);
        pointer-events: none;
        max-width: 250px;
        white-space: normal;
    }
    /* Updated: Min-width ensures small tooltips don't look like thin strips */
    .msm-tt-header { min-width: 220px; white-space: normal; } 
    .msm-tt-row { white-space: pre-wrap; word-break: break-word; }
  `;
  document.head.appendChild(style);

  // --- Init ---
  renderPanel();
  Logger.info('MSM UI v1.0.10 Initialized');

})();
