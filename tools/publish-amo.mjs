#!/usr/bin/env node
/**
 * Публикация расширения на addons.mozilla.org через Add-on Submission API v5.
 *
 * Ключи берутся из .amo-keys.json (в .gitignore) или из переменных окружения
 * AMO_JWT_ISSUER / AMO_JWT_SECRET.
 *
 *   node tools/publish-amo.mjs              # загрузить и создать листинг
 *   node tools/publish-amo.mjs --validate   # только прогнать валидатор AMO
 *
 * Скрипт идемпотентен настолько, насколько позволяет API: если аддон с таким
 * guid уже существует, создаётся новая версия вместо нового листинга.
 */

import { createHmac, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const API = 'https://addons.mozilla.org/api/v5';
const XPI = path.join(ROOT, 'dist', 'censor-18pg.xpi');
const KEYS_FILE = path.join(ROOT, '.amo-keys.json');

const GUID = 'censor-18pg@skeltx.github.io';
const HOMEPAGE = 'https://github.com/Skeltx/censor-18pg';

const METADATA = {
  slug: 'censor-18pg',
  default_locale: 'ru',
  name: { ru: 'Censor 18+ — PlayGround' },
  summary: { ru: 'Скрывает посты с тегом «Для взрослых 18+» на playground.ru.' },
  description: {
    ru: [
      'Расширение убирает из лент и со страниц **playground.ru** посты с тегом «Для взрослых 18+».',
      '',
      '**Что умеет**',
      '',
      '- Находит карточки постов, в тегах которых есть ссылка на `/file/adult`, и скрывает их.',
      '- Работает с бесконечной прокруткой и подгрузкой постов.',
      '- На странице отдельного 18+ поста показывает баннер с кнопкой «Показать».',
      '- Два режима: полностью скрывать посты или оставлять компактную заглушку.',
      '- Счётчик скрытых постов в углу страницы и переключатель в панели расширения.',
      '',
      '**Приватность**',
      '',
      'Расширение не делает сетевых запросов, не собирает и не передаёт никакие данные. Настройки хранятся локально в браузере.',
      '',
      'Исходный код: ' + HOMEPAGE,
    ].join('\n'),
  },
  homepage: { ru: HOMEPAGE },
  support_url: { ru: HOMEPAGE + '/issues' },
  categories: { firefox: ['privacy-security'] },
  is_experimental: false,
  requires_payment: false,
  developer_comments: {
    ru: [
      'Content script runs only on *://*.playground.ru/* and hides post cards that contain a link to /file/adult.',
      'No network requests, no telemetry, no data collection. Settings use browser.storage.local.',
      'Source code: ' + HOMEPAGE,
    ].join(' '),
  },
  version: {
    license: 'MIT',
    release_notes: { ru: 'Первый публичный релиз.' },
  },
};

function base64url(input) {
  return Buffer.from(input).toString('base64url');
}

function makeJwt(issuer, secret) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64url(
    JSON.stringify({ iss: issuer, jti: randomUUID(), iat: now, exp: now + 60 })
  );
  const signature = createHmac('sha256', secret)
    .update(`${header}.${payload}`)
    .digest('base64url');
  return `${header}.${payload}.${signature}`;
}

async function loadKeys() {
  if (process.env.AMO_JWT_ISSUER && process.env.AMO_JWT_SECRET) {
    return { issuer: process.env.AMO_JWT_ISSUER, secret: process.env.AMO_JWT_SECRET };
  }
  if (!existsSync(KEYS_FILE)) {
    throw new Error(
      `Не найден ${KEYS_FILE}. Создайте файл с ключами из https://addons.mozilla.org/developers/addon/api/key/`
    );
  }
  const raw = JSON.parse(
    (await readFile(KEYS_FILE, 'utf8')).replace(/^\uFEFF/, '')
  );
  if (!raw.issuer || !raw.secret) {
    throw new Error('.amo-keys.json должен содержать поля "issuer" и "secret"');
  }
  return { issuer: String(raw.issuer).trim(), secret: String(raw.secret).trim() };
}

async function api(pathname, { token, method = 'GET', body, form } = {}) {
  const headers = { Authorization: `JWT ${token}`, Accept: 'application/json' };
  if (body) headers['Content-Type'] = 'application/json';

  const response = await fetch(API + pathname, {
    method,
    headers,
    body: form ?? (body ? JSON.stringify(body) : undefined),
  });

  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }

  if (!response.ok) {
    const detail = data && typeof data === 'object' ? JSON.stringify(data, null, 2) : text;
    throw new Error(`${method} ${pathname} → ${response.status}\n${detail}`);
  }
  return data;
}

async function waitForUpload(token, uuid) {
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    const info = await api(`/addons/upload/${uuid}/`, { token });
    if (info.processed) return info;
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  throw new Error('Валидатор AMO не ответил за 3 минуты');
}

async function uploadVersion(token) {
  if (!existsSync(XPI)) {
    throw new Error(`Не найден ${XPI}. Сначала выполните build.ps1`);
  }

  const bytes = await readFile(XPI);
  const form = new FormData();
  form.append('channel', 'listed');
  form.append('upload', new Blob([bytes], { type: 'application/x-xpinstall' }), 'censor-18pg.xpi');

  const upload = await api('/addons/upload/', { token, method: 'POST', form });
  const result = await waitForUpload(token, upload.uuid);

  const errors = result.validation?.errors ?? 0;
  const warnings = result.validation?.warnings ?? 0;
  const notices = result.validation?.notices ?? 0;
  console.log(`Валидатор AMO: errors=${errors}, warnings=${warnings}, notices=${notices}`);

  if (!result.valid) {
    throw new Error('AMO отклонил файл:\n' + JSON.stringify(result.validation, null, 2));
  }

  return upload.uuid;
}

async function main() {
  const validateOnly = process.argv.includes('--validate');
  const { issuer, secret } = await loadKeys();
  const token = makeJwt(issuer, secret);

  console.log(`Аккаунт: ${issuer}`);
  const uuid = await uploadVersion(token);
  console.log(`Загрузка принята: ${uuid}`);

  if (validateOnly) {
    console.log('Режим --validate: создание листинга пропущено.');
    return;
  }

  const existing = await api(`/addons/addon/${encodeURIComponent(GUID)}/`, { token }).catch(
    () => null
  );

  if (existing) {
    console.log(`Аддон уже существует (${existing.slug}), создаю версию 1.0.0…`);
    const version = await api(`/addons/addon/${existing.id}/versions/`, {
      token,
      method: 'POST',
      body: { upload: uuid, ...METADATA.version },
    });
    console.log(`Версия создана: ${version.version} (channel: ${version.channel})`);
    console.log(`Страница: ${existing.edit_url}`);
    return;
  }

  const addon = await api('/addons/addon/', {
    token,
    method: 'POST',
    body: { ...METADATA, version: { upload: uuid, ...METADATA.version } },
  });

  console.log(`Листинг создан: ${addon.slug}`);
  console.log(`Статус: ${addon.status}`);
  console.log(`Публичная страница: ${addon.url}`);
  console.log(`Управление: ${addon.edit_url}`);
}

main().catch((error) => {
  console.error('\nОШИБКА:', error.message);
  process.exit(1);
});
