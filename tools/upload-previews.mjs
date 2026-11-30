#!/usr/bin/env node
/**
 * Загружает превью (скриншоты) в карточку расширения на addons.mozilla.org
 * и выставляет их порядок.
 *
 *   node tools/upload-previews.mjs
 *
 * Ключи берутся из .amo-keys.json (в .gitignore) или из AMO_JWT_ISSUER / AMO_JWT_SECRET.
 * Повторный запуск безопасен: уже загруженные кадры (по совпадению подписи) пропускаются.
 */

import { createHmac, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const API = 'https://addons.mozilla.org/api/v5';
const KEYS_FILE = path.join(ROOT, '.amo-keys.json');
const GUID = 'censor-18pg@skeltx.github.io';

/** Порядок в массиве = порядок превью в карточке. */
const PREVIEWS = [
  {
    file: 'screenshots/01-feed.jpg',
    caption: 'Лента: посты с тегом «Для взрослых 18+» скрыты, счётчик — в левом нижнем углу.',
  },
  {
    file: 'screenshots/02-placeholder.jpg',
    caption: 'Режим «Заглушка»: вместо поста компактная плашка с кнопкой «Показать».',
  },
  {
    file: 'screenshots/03-post.jpg',
    caption: 'Страница 18+ поста: вместо содержимого баннер с кнопкой «Показать».',
  },
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const b64 = (value) => Buffer.from(value).toString('base64url');

function makeJwt(issuer, secret) {
  const now = Math.floor(Date.now() / 1000);
  const header = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = b64(JSON.stringify({ iss: issuer, jti: randomUUID(), iat: now, exp: now + 60 }));
  const signature = createHmac('sha256', secret).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${signature}`;
}

async function loadKeys() {
  if (process.env.AMO_JWT_ISSUER && process.env.AMO_JWT_SECRET) {
    return { issuer: process.env.AMO_JWT_ISSUER, secret: process.env.AMO_JWT_SECRET };
  }
  if (!existsSync(KEYS_FILE)) {
    throw new Error(`Не найден ${KEYS_FILE}`);
  }
  const raw = JSON.parse((await readFile(KEYS_FILE, 'utf8')).replace(/^\uFEFF/, ''));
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
    if (response.status === 429) {
      const retryAfter = Number(response.headers.get('retry-after')) || 0;
      throw new Error(
        `AMO ограничил частоту запросов. Повторите через ~${Math.ceil(retryAfter / 60)} мин.`
      );
    }
    const detail = data && typeof data === 'object' ? JSON.stringify(data, null, 2) : text;
    throw new Error(`${method} ${pathname} → ${response.status}\n${detail}`);
  }
  return data;
}

async function main() {
  const { issuer, secret } = await loadKeys();
  const token = makeJwt(issuer, secret);

  const addon = await api(`/addons/addon/${encodeURIComponent(GUID)}/?lang=ru`, { token });
  console.log(`Аддон: ${addon.slug} (id ${addon.id}), превью сейчас: ${addon.previews?.length ?? 0}`);

  const uploaded = new Map();

  for (const [position, preview] of PREVIEWS.entries()) {
    const already = (addon.previews ?? []).find((p) => p.caption?.ru === preview.caption);
    if (already) {
      uploaded.set(preview.caption, already);
      console.log(`Уже загружено: ${preview.file} (id ${already.id})`);
      continue;
    }

    const filePath = path.join(ROOT, preview.file);
    if (!existsSync(filePath)) {
      console.log(`Пропуск ${preview.file}: файла нет`);
      continue;
    }

    const bytes = await readFile(filePath);
    const form = new FormData();
    form.append('image', new Blob([bytes], { type: 'image/jpeg' }), path.basename(filePath));
    form.append('position', String(position));

    const created = await api(`/addons/addon/${addon.id}/previews/`, {
      token,
      method: 'POST',
      form,
    });

    // AMO обрабатывает картинку асинхронно: без паузы PATCH подписи может не примениться.
    await sleep(2500);

    const patched = await api(`/addons/addon/${addon.id}/previews/${created.id}/`, {
      token,
      method: 'PATCH',
      body: { caption: { ru: preview.caption }, position },
    });

    uploaded.set(preview.caption, patched);
    console.log(`Загружено: ${preview.file} → id ${patched.id}`);
  }

  // Выравниваем порядок на случай, если кадры добавлялись по одному.
  for (const [position, preview] of PREVIEWS.entries()) {
    const item = uploaded.get(preview.caption);
    if (!item || item.position === position) continue;
    await api(`/addons/addon/${addon.id}/previews/${item.id}/`, {
      token,
      method: 'PATCH',
      body: { position },
    });
    console.log(`Позиция ${position}: id ${item.id}`);
  }

  const updated = await api(`/addons/addon/${encodeURIComponent(GUID)}/?lang=ru`, { token });
  const list = (updated.previews ?? []).sort((a, b) => a.position - b.position);
  console.log(`Итого превью: ${list.length}`);
  for (const p of list) console.log(`  ${p.position}: ${p.caption?.ru ?? '(без подписи)'}`);
}

main().catch((error) => {
  console.error('\nОШИБКА:', error.message);
  process.exit(1);
});
