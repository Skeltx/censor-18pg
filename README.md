# Censor 18+ — PlayGround

Расширение для Firefox, которое скрывает посты с тегом **«Для взрослых 18+»** на [playground.ru](https://www.playground.ru/).

[![License: MIT](https://img.shields.io/badge/license-MIT-e23b3b.svg)](LICENSE)
![Manifest V3](https://img.shields.io/badge/manifest-v3-e23b3b)
![Firefox 142+](https://img.shields.io/badge/firefox-142%2B-e23b3b)
[![Mozilla Add-ons](https://img.shields.io/badge/Mozilla%20Add--ons-censor--18pg-e23b3b)](https://addons.mozilla.org/firefox/addon/censor-18pg/)

## Что делает

- Находит карточки постов, в тегах которых есть ссылка на `/file/adult` (категория «Для взрослых 18+»), и убирает их из ленты.
- На странице отдельного 18+ поста показывает аккуратный баннер с кнопкой «Показать» вместо содержимого.
- Работает с бесконечной прокруткой и подгрузкой постов через `MutationObserver`.
- Показывает небольшой счётчик скрытых постов в левом нижнем углу страницы.
- Имеет два режима:
  - **Скрывать** — посты полностью исчезают из ленты (по умолчанию);
  - **Заглушка** — вместо поста остаётся компактная плашка с кнопкой «Показать».
- Настройки хранятся локально в `browser.storage.local`. Расширение не делает сетевых запросов и ничего никуда не отправляет.

## Установка

**Из каталога Mozilla Add-ons** — [addons.mozilla.org/firefox/addon/censor-18pg](https://addons.mozilla.org/firefox/addon/censor-18pg/) (первая версия на ревью у Mozilla).

**Временная (для разработки):**

1. Откройте `about:debugging#/runtime/this-firefox`.
2. Нажмите **«Загрузить временное дополнение…»**.
3. Выберите файл `manifest.json` из этой папки.
4. Откройте или обновите страницу `playground.ru`.

Временное дополнение живёт до перезапуска Firefox.

## Сборка

```powershell
powershell -ExecutionPolicy Bypass -File .\build.ps1
```

Готовый архив: `dist/censor-18pg.xpi` (обычный ZIP с `manifest.json` в корне).

Проверка кода:

```powershell
npx web-ext lint --source-dir .
```

## Публикация в AMO

Первый листинг создаётся скриптом `tools/publish-amo.mjs` через Add-on Submission API v5
(он сам загружает `.xpi`, прогоняет валидатор и заполняет карточку).

1. Сгенерируйте ключи: [Developer Hub → API Keys](https://addons.mozilla.org/developers/addon/api/key/).
2. Положите их в `.amo-keys.json` в корне проекта (файл в `.gitignore`):

```json
{ "issuer": "user:12345678:123", "secret": "ваш-secret" }
```

3. Запустите:

```powershell
node tools/publish-amo.mjs             # создать листинг и отправить на ревью
node tools/publish-amo.mjs --validate  # только проверка файла валидатором AMO
```

Для новой версии поднимите `version` в `manifest.json`, пересоберите `.xpi` и запустите скрипт снова —
он создаст новую версию у существующего аддона.

## Структура

```
manifest.json          манифест Manifest V3
content.js             поиск и скрытие постов
styles.css             стили заглушек, баннера и счётчика
popup/
  popup.html           интерфейс расширения
  popup.css            стили popup
  popup.js             логика popup
icons/                 иконки 48/96/128/512 px
build.ps1              сборка dist/censor-18pg.xpi
screenshots/           скриншоты для карточки в AMO
```

## Как определяется тег

В разметке PlayGround тег выглядит так:

```html
<div class="post">
  ...
  <div class="post-metadata">
    <a href="/file/clothing">Одежда</a>,
    <a href="/file/adult">Для взрослых 18+</a>
  </div>
  ...
</div>
```

Расширение ищет ссылки, у которых путь заканчивается на `/file/adult` (подходит и `/resident_evil_2/file/adult`), внутри `.post-metadata` карточки или в подвале страницы поста — но только в `.active-categories-list` (собственные категории поста). Полный справочник категорий игры (`.full-categories-list`) игнорируется: в нём ссылка `/file/adult` есть всегда, и без этого исключения скрывался бы любой открытый пост. Ссылка на `/file/adult` в шапке сайта и облаке тегов не затрагивается.

## Ограничения

- На главной странице в блоке «НОВОЕ НА САЙТЕ» карточки не содержат тегов, поэтому определить 18+ пост там невозможно без загрузки самой страницы поста. Такие карточки остаются.
- Если PlayGround изменит классы `.post` / `.post-metadata` / `.tags-cloud`, селекторы нужно будет обновить в `content.js`.
- Расширение не предназначено для обхода возрастных ограничений: оно лишь прячет контент, который вы не хотите видеть.

## Лицензия

[MIT](LICENSE) © 2026 Skeltx

PlayGround — товарный знак соответствующего правообладателя. Расширение не связано с администрацией сайта.
