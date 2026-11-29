(() => {
  'use strict';

  const api = typeof browser !== 'undefined' ? browser : chrome;

  const $ = (selector) => document.querySelector(selector);

  const enabledEl = $('#enabled');
  const modeGroup = $('#modeGroup');
  const modeNote = $('#modeNote');
  const modeHint = $('#modeHint');
  const statusCard = $('#statusCard');
  const statusDot = $('#statusDot');
  const countEl = $('#count');
  const countCaption = $('#countCaption');
  const pageInfo = $('#pageInfo');
  const revealBtn = $('#revealBtn');
  const rescanBtn = $('#rescanBtn');

  const modeButtons = Array.from(modeGroup.querySelectorAll('.seg-btn'));

  const ui = {
    enabled: true,
    mode: 'hide',
    supported: false,
    needsReload: false,
    tabId: null,
    total: 0,
    hiddenCount: 0,
    revealedAll: false
  };

  function plural(n, one, few, many) {
    const abs = Math.abs(n) % 100;
    const last = abs % 10;
    if (abs > 10 && abs < 20) return many;
    if (last > 1 && last < 5) return few;
    if (last === 1) return one;
    return many;
  }

  function isPlaygroundUrl(url) {
    try {
      return /(^|\.)playground\.ru$/i.test(new URL(url).hostname);
    } catch {
      return false;
    }
  }

  async function getActiveTab() {
    try {
      const tabs = await api.tabs.query({ active: true, currentWindow: true });
      return tabs && tabs[0] ? tabs[0] : null;
    } catch {
      return null;
    }
  }

  function applyState(state) {
    if (!state || typeof state !== 'object') return;
    ui.total = Number.isFinite(state.total) ? state.total : 0;
    ui.hiddenCount = Number.isFinite(state.hiddenCount) ? state.hiddenCount : 0;
    ui.revealedAll = Boolean(state.revealedAll);
  }

  function render() {
    enabledEl.checked = ui.enabled;
    document.body.classList.toggle('is-off', !ui.enabled);

    for (const button of modeButtons) {
      const active = button.dataset.mode === ui.mode;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-checked', active ? 'true' : 'false');
      button.disabled = !ui.enabled;
    }

    modeNote.textContent = ui.mode === 'hide' ? 'полное скрытие' : 'компактные заглушки';
    modeHint.textContent =
      ui.mode === 'hide'
        ? 'Посты с тегом «Для взрослых 18+» полностью убираются из ленты.'
        : 'Вместо поста остаётся компактная заглушка с кнопкой «Показать».';

    if (!ui.enabled) {
      statusCard.classList.add('is-muted');
      countEl.textContent = '0';
      countCaption.textContent = 'расширение выключено';
      pageInfo.textContent = ui.supported ? 'Настройки сохранены' : 'Откройте playground.ru';
      statusDot.className = 'status-dot';
      revealBtn.disabled = true;
      revealBtn.textContent = 'Показать скрытые';
      rescanBtn.disabled = !ui.supported;
      return;
    }

    statusCard.classList.remove('is-muted');

    if (!ui.supported) {
      countEl.textContent = '—';
      countCaption.textContent = 'откройте playground.ru';
      pageInfo.textContent = 'Расширение работает только на этом сайте';
      statusDot.className = 'status-dot';
      revealBtn.disabled = true;
      revealBtn.textContent = 'Показать скрытые';
      rescanBtn.disabled = true;
      return;
    }

    countEl.textContent = String(ui.total);
    countCaption.textContent =
      ui.total === 0 ? 'ничего не найдено' : plural(ui.total, 'пост скрыт', 'поста скрыто', 'постов скрыто');

    pageInfo.textContent = ui.needsReload
      ? 'Обновите страницу (F5), чтобы применить расширение'
      : 'playground.ru';

    statusDot.className = 'status-dot';
    if (ui.total > 0) {
      statusDot.classList.add(ui.hiddenCount > 0 ? 'is-alert' : 'is-active');
    }

    revealBtn.disabled = ui.total === 0 || ui.needsReload;
    revealBtn.textContent = ui.revealedAll ? 'Скрыть снова' : 'Показать скрытые';
    rescanBtn.disabled = ui.needsReload;
  }

  async function refresh() {
    let raw;
    try {
      raw = await api.storage.local.get({ pg18Enabled: true, pg18Mode: 'hide' });
    } catch {
      raw = { pg18Enabled: true, pg18Mode: 'hide' };
    }

    ui.enabled = raw.pg18Enabled !== false;
    ui.mode = raw.pg18Mode === 'placeholder' ? 'placeholder' : 'hide';

    const tab = await getActiveTab();
    ui.tabId = tab && typeof tab.id === 'number' ? tab.id : null;

    const maybePlayground = Boolean(tab) && (!tab.url || isPlaygroundUrl(tab.url));
    ui.supported = false;
    ui.needsReload = false;

    if (maybePlayground && ui.tabId !== null) {
      try {
        const state = await api.tabs.sendMessage(ui.tabId, { type: 'pg18:getState' });
        if (state && typeof state === 'object') {
          ui.supported = true;
          applyState(state);
        }
      } catch {
        if (tab.url && isPlaygroundUrl(tab.url)) {
          ui.supported = true;
          ui.needsReload = true;
        }
      }
    }

    render();
  }

  enabledEl.addEventListener('change', async () => {
    ui.enabled = enabledEl.checked;
    render();

    try {
      await api.storage.local.set({ pg18Enabled: ui.enabled });
    } catch {
      /* ignore */
    }

    // Даём content script время применить настройку.
    setTimeout(refresh, 260);
  });

  for (const button of modeButtons) {
    button.addEventListener('click', async () => {
      if (!ui.enabled) return;

      ui.mode = button.dataset.mode === 'placeholder' ? 'placeholder' : 'hide';
      render();

      try {
        await api.storage.local.set({ pg18Mode: ui.mode });
      } catch {
        /* ignore */
      }

      setTimeout(refresh, 260);
    });
  }

  revealBtn.addEventListener('click', async () => {
    if (!ui.supported || ui.tabId === null) return;

    revealBtn.disabled = true;

    try {
      const state = await api.tabs.sendMessage(ui.tabId, { type: 'pg18:toggleReveal' });
      applyState(state);
      ui.needsReload = false;
    } catch {
      ui.needsReload = true;
    }

    render();
  });

  rescanBtn.addEventListener('click', async () => {
    if (!ui.supported || ui.tabId === null) return;

    rescanBtn.disabled = true;

    try {
      const state = await api.tabs.sendMessage(ui.tabId, { type: 'pg18:rescan' });
      applyState(state);
      ui.needsReload = false;
    } catch {
      ui.needsReload = true;
    }

    render();
  });

  if (api && api.storage && api.storage.onChanged) {
    api.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;

      let changed = false;

      if (changes.pg18Enabled) {
        ui.enabled = changes.pg18Enabled.newValue !== false;
        changed = true;
      }

      if (changes.pg18Mode) {
        ui.mode = changes.pg18Mode.newValue === 'placeholder' ? 'placeholder' : 'hide';
        changed = true;
      }

      if (changed) render();
    });
  }

  refresh();
})();
