/*
 * Censor 18+ — PlayGround
 * Скрывает карточки постов, у которых в тегах есть ссылка на /file/adult
 * (категория «Для взрослых 18+»), а также отдельные страницы таких постов.
 */
(() => {
  'use strict';

  const api = typeof browser !== 'undefined' ? browser : chrome;

  const ADULT_PATH_RE = /(?:^|\/)file\/adult\/?$/i;
  const PG_HOST_RE = /(^|\.)playground\.ru$/i;

  const DEFAULT_SETTINGS = { enabled: true, mode: 'hide' };

  /** @type {{enabled: boolean, mode: 'hide'|'placeholder'}} */
  let settings = { ...DEFAULT_SETTINGS };

  /** @type {Array<{el: Element, placeholder: HTMLElement|null, banner: HTMLElement|null, revealed: boolean}>} */
  let records = [];

  /** Элементы, которые уже скрыты (WeakSet не мешает сборке мусора). */
  let hiddenEls = new WeakSet();

  let scanScheduled = false;
  let observer = null;

  let widgetHost = null;
  let widgetCount = null;
  let widgetLabel = null;
  let widgetButton = null;

  /* ------------------------------------------------------------------ */
  /* Утилиты                                                             */
  /* ------------------------------------------------------------------ */

  function isPlayground() {
    return PG_HOST_RE.test(location.hostname);
  }

  function normalizeSettings(raw) {
    return {
      enabled: raw.pg18Enabled !== false,
      mode: raw.pg18Mode === 'placeholder' ? 'placeholder' : 'hide'
    };
  }

  function plural(n, one, few, many) {
    const abs = Math.abs(n) % 100;
    const last = abs % 10;
    if (abs > 10 && abs < 20) return many;
    if (last > 1 && last < 5) return few;
    if (last === 1) return one;
    return many;
  }

  /**
   * Проверяет, является ли ссылка тегом «Для взрослых 18+».
   * Работает и для относительных ссылок вида /file/adult,
   * и для /resident_evil_2/file/adult.
   */
  function isAdultTagLink(link) {
    const href = link.getAttribute('href');
    if (!href || href.startsWith('#')) return false;

    let url;
    try {
      url = new URL(href, location.href);
    } catch {
      return false;
    }

    if (!PG_HOST_RE.test(url.hostname)) return false;
    return ADULT_PATH_RE.test(url.pathname);
  }

  function findAdultTag(links) {
    for (const link of links) {
      if (isAdultTagLink(link)) return link;
    }
    return null;
  }

  /* ------------------------------------------------------------------ */
  /* Разметка заглушек                                                   */
  /* ------------------------------------------------------------------ */

  function createBadge(text = '18+') {
    const badge = document.createElement('span');
    badge.className = 'pg18-badge';
    badge.textContent = text;
    badge.setAttribute('aria-hidden', 'true');
    return badge;
  }

  function createShowButton(onShow) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'pg18-show-btn';
    button.textContent = 'Показать';
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      onShow();
    });
    return button;
  }

  function createPlaceholder(onShow) {
    const box = document.createElement('div');
    box.className = 'pg18-placeholder';
    box.setAttribute('role', 'note');

    const text = document.createElement('span');
    text.className = 'pg18-placeholder-text';
    text.textContent = 'Пост скрыт: «Для взрослых 18+»';

    box.append(createBadge(), text, createShowButton(onShow));
    return box;
  }

  function createBanner(onShow) {
    const box = document.createElement('div');
    box.className = 'pg18-banner';
    box.setAttribute('role', 'note');

    const text = document.createElement('div');
    text.className = 'pg18-banner-text';

    const title = document.createElement('strong');
    title.textContent = 'Пост скрыт';

    const subtitle = document.createElement('span');
    subtitle.textContent = 'Тег «Для взрослых 18+». Нажмите «Показать», чтобы прочитать.';

    text.append(title, subtitle);
    box.append(createBadge('18+'), text, createShowButton(onShow));
    return box;
  }

  /* ------------------------------------------------------------------ */
  /* Скрытие / показ                                                     */
  /* ------------------------------------------------------------------ */

  function hideCard(el) {
    const record = { el, placeholder: null, banner: null, revealed: false };
    records.push(record);

    el.classList.add('pg18-hidden');
    el.setAttribute('aria-hidden', 'true');

    if (settings.mode === 'placeholder' && el.parentNode) {
      record.placeholder = createPlaceholder(() => revealRecord(record));
      el.parentNode.insertBefore(record.placeholder, el);
    }
  }

  function hideFullPost(el) {
    const record = { el, placeholder: null, banner: null, revealed: false };
    records.push(record);

    el.classList.add('pg18-hidden');
    el.setAttribute('aria-hidden', 'true');

    if (el.parentNode) {
      record.banner = createBanner(() => revealRecord(record));
      el.parentNode.insertBefore(record.banner, el);
    }
  }

  function revealRecord(record) {
    record.revealed = true;
    record.el.classList.remove('pg18-hidden');
    record.el.classList.add('pg18-revealed');
    record.el.removeAttribute('aria-hidden');

    if (record.placeholder) record.placeholder.style.display = 'none';
    if (record.banner) record.banner.style.display = 'none';

    updateWidget();
  }

  function concealRecord(record) {
    record.revealed = false;
    record.el.classList.add('pg18-hidden');
    record.el.classList.remove('pg18-revealed');
    record.el.setAttribute('aria-hidden', 'true');

    if (record.placeholder) record.placeholder.style.display = '';
    if (record.banner) record.banner.style.display = '';

    updateWidget();
  }

  function setAllRevealed(revealed) {
    for (const record of records) {
      if (revealed) {
        record.revealed = true;
        record.el.classList.remove('pg18-hidden');
        record.el.classList.add('pg18-revealed');
        record.el.removeAttribute('aria-hidden');
        if (record.placeholder) record.placeholder.style.display = 'none';
        if (record.banner) record.banner.style.display = 'none';
      } else {
        record.revealed = false;
        record.el.classList.add('pg18-hidden');
        record.el.classList.remove('pg18-revealed');
        record.el.setAttribute('aria-hidden', 'true');
        if (record.placeholder) record.placeholder.style.display = '';
        if (record.banner) record.banner.style.display = '';
      }
    }
    updateWidget();
  }

  function restoreAll() {
    for (const record of records) {
      record.el.classList.remove('pg18-hidden', 'pg18-revealed');
      record.el.removeAttribute('aria-hidden');
      if (record.placeholder) record.placeholder.remove();
      if (record.banner) record.banner.remove();
    }

    records = [];
    hiddenEls = new WeakSet();
    updateWidget();
  }

  /* ------------------------------------------------------------------ */
  /* Поиск постов                                                        */
  /* ------------------------------------------------------------------ */

  function cleanupRecords() {
    records = records.filter((record) => {
      if (record.el.isConnected) return true;
      if (record.placeholder) record.placeholder.remove();
      if (record.banner) record.banner.remove();
      return false;
    });
  }

  function scan() {
    scanScheduled = false;

    if (!isPlayground() || !settings.enabled) return;

    cleanupRecords();

    // Отдельная страница поста: .post.post-full > article.
    // В подвале есть два облака: .active-categories-list — собственные категории
    // поста, и .full-categories-list — полный справочник категорий игры, где
    // всегда есть ссылка /game/file/adult. Второе учитывать нельзя, иначе
    // скрывается любой пост на странице.
    document.querySelectorAll('.post-full').forEach((post) => {
      if (hiddenEls.has(post)) return;

      const tagLinks = Array.from(
        post.querySelectorAll('.article-content-prefooter .tags-cloud a[href]')
      ).filter((link) => !link.closest('.full-categories-list'));

      const tag = findAdultTag(tagLinks);
      if (tag) {
        hideFullPost(post);
        hiddenEls.add(post);
      }
    });

    // Карточки в лентах: .post (кроме .post-full).
    document.querySelectorAll('.post:not(.post-full)').forEach((post) => {
      if (hiddenEls.has(post)) return;

      const tag = findAdultTag(post.querySelectorAll('.post-metadata a[href]'));
      if (tag) {
        hideCard(post);
        hiddenEls.add(post);
      }
    });

    updateWidget();
  }

  function scheduleScan() {
    if (scanScheduled) return;
    scanScheduled = true;
    setTimeout(scan, 120);
  }

  function observe() {
    if (observer || !document.documentElement) return;
    observer = new MutationObserver(scheduleScan);
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }

  /* ------------------------------------------------------------------ */
  /* Плавающий счётчик                                                   */
  /* ------------------------------------------------------------------ */

  function ensureWidget() {
    if (widgetHost) return;

    widgetHost = document.createElement('div');
    widgetHost.id = 'pg18-widget-host';
    widgetHost.style.display = 'none';

    const root = widgetHost.attachShadow({ mode: 'open' });
    root.innerHTML = `
      <style>
        :host { all: initial; }
        .pg18-widget {
          position: fixed;
          left: 18px;
          bottom: 18px;
          z-index: 2147483647;
          display: flex;
          align-items: center;
          gap: 9px;
          padding: 8px 9px 8px 11px;
          background: #17171b;
          color: #f2f2f4;
          border: 1px solid rgba(226, 59, 59, .55);
          border-radius: 999px;
          box-shadow: 0 8px 30px rgba(0, 0, 0, .45);
          font: 500 13px/1.2 "Roboto Condensed", "Segoe UI", Arial, sans-serif;
          letter-spacing: .1px;
          user-select: none;
          -webkit-user-select: none;
        }
        .pg18-widget-badge {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 28px;
          height: 28px;
          border-radius: 50%;
          background: #e23b3b;
          color: #fff;
          font-weight: 800;
          font-size: 12px;
        }
        .pg18-widget-count {
          font-weight: 800;
          font-size: 14px;
          color: #fff;
        }
        .pg18-widget-label {
          color: #b9b9c2;
          font-size: 12px;
        }
        .pg18-widget button {
          all: unset;
          cursor: pointer;
          padding: 7px 11px;
          border-radius: 999px;
          background: rgba(255, 255, 255, .09);
          color: #fff;
          font: 600 12px/1 "Roboto Condensed", "Segoe UI", Arial, sans-serif;
          transition: background .15s ease;
        }
        .pg18-widget button:hover { background: rgba(255, 255, 255, .18); }
        .pg18-widget button:focus-visible {
          outline: 2px solid #e23b3b;
          outline-offset: 2px;
        }
      </style>
      <div class="pg18-widget" role="status" aria-live="polite">
        <span class="pg18-widget-badge" aria-hidden="true">18+</span>
        <span class="pg18-widget-count">0</span>
        <span class="pg18-widget-label">скрыто</span>
        <button type="button">Показать</button>
      </div>
    `;

    widgetCount = root.querySelector('.pg18-widget-count');
    widgetLabel = root.querySelector('.pg18-widget-label');
    widgetButton = root.querySelector('button');

    widgetButton.addEventListener('click', () => {
      const hidden = records.filter((record) => !record.revealed).length;
      setAllRevealed(hidden > 0);
    });

    (document.body || document.documentElement).appendChild(widgetHost);
  }

  function updateWidget() {
    if (!settings.enabled || records.length === 0 || !isPlayground()) {
      if (widgetHost) widgetHost.style.display = 'none';
      return;
    }

    ensureWidget();

    const hidden = records.filter((record) => !record.revealed).length;
    const total = records.length;

    widgetHost.style.display = 'block';
    widgetCount.textContent = String(hidden);
    widgetLabel.textContent =
      hidden === 0
        ? 'все посты показаны'
        : `${plural(hidden, 'пост скрыт', 'поста скрыто', 'постов скрыто')} из ${total}`;
    widgetButton.textContent = hidden === 0 ? 'Скрыть снова' : 'Показать';
  }

  /* ------------------------------------------------------------------ */
  /* Настройки и сообщения                                               */
  /* ------------------------------------------------------------------ */

  function applySettings(next) {
    const modeChanged = settings.mode !== next.mode;
    const wasEnabled = settings.enabled;
    settings = next;

    if (!settings.enabled) {
      restoreAll();
      return;
    }

    if (!wasEnabled || modeChanged) {
      // Пересобираем разметку под новый режим.
      restoreAll();
    }

    scan();
  }

  function getState() {
    const total = records.length;
    const hiddenCount = records.filter((record) => !record.revealed).length;

    return {
      enabled: settings.enabled,
      mode: settings.mode,
      total,
      hiddenCount,
      revealedAll: total > 0 && hiddenCount === 0,
      url: location.href
    };
  }

  if (api && api.runtime && api.runtime.onMessage) {
    api.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!message || typeof message !== 'object') return false;

      switch (message.type) {
        case 'pg18:getState':
          sendResponse(getState());
          break;

        case 'pg18:rescan':
          restoreAll();
          scan();
          sendResponse(getState());
          break;

        case 'pg18:toggleReveal': {
          const hidden = records.filter((record) => !record.revealed).length;
          setAllRevealed(hidden > 0);
          sendResponse(getState());
          break;
        }
      }

      return false;
    });
  }

  if (api && api.storage && api.storage.onChanged) {
    api.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (!changes.pg18Enabled && !changes.pg18Mode) return;

      api.storage.local
        .get({ pg18Enabled: true, pg18Mode: 'hide' })
        .then((raw) => applySettings(normalizeSettings(raw)))
        .catch(() => {});
    });
  }

  function start() {
    if (!isPlayground()) return;

    observe();

    api.storage.local
      .get({ pg18Enabled: true, pg18Mode: 'hide' })
      .then((raw) => {
        settings = normalizeSettings(raw);
        scan();
      })
      .catch(() => {
        settings = { ...DEFAULT_SETTINGS };
        scan();
      });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();
