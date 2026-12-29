# Дизайн-система GOPlay

Единый визуальный язык дашборда. Тёмная violet-glass айдентика сохраняется; меняются только структура и правила.

## Токены

Все значения — в `src/styles/tokens.css`.

- Поверхности: `--ink` (фон), `--panel-solid`, `--panel-inset`, `--field`, `--grad-panel`, `--glass-bg`.
- Стеклянные поверхности: `--glass-panel`, `--glass-blur`, `--glass-shadow`; при `prefers-reduced-transparency` панель становится плотной, а blur отключается.
- Текст: `--text` (основной), `--muted`, `--label`, `--soft`, `--code`.
- Акцент: `--violet`, `--accent-2`, `--grad`; градиент — только primary-действие и акценты.
- Статусы: `--tone-ok-*`, `--tone-err-*`, `--tone-info-*`, `--tone-accent-*`, `--tone-neutral-bg`, `--tone-warn`, `--tone-danger`.
- Отступы: `--space-1..5`, `--space-7` (4–40 px), базовый ритм 4 px.
- Семантика отступов: `--pad-card`, `--gap-stack`, `--gap-grid`, `--gap-field`, `--gap-label`.
- Контролы: `--control-md`.
- Радиусы: `--r-1..4`, `--r-full`.
- Движение: `--t`, `--t-fast`; `prefers-reduced-motion` отключает анимации.

Правило для нового кода: сырые цвета/пиксели — только в `tokens.css`; используйте современный синтаксис `rgb(r g b / a%)` и `color-mix()`. В старых фичах ещё остаются hex/px; при изменении компонента переводите их на токены. Не добавляйте вендорные префиксы и fallback-дубли: только стандартные свойства (исключение — `::-webkit-slider-*` / `::-moz-range-*` для range, у которых нет стандартных псевдоэлементов) и стандартные `scrollbar-width` / `scrollbar-color`.

## CSS

```text
src/styles/
  tokens.css     токены, шрифты, база
  shared.css     общие элементы сайта (header, user menu, btn, card, поля)
  app.css        манифест дашборда (@import)
  shell.css      каркас, сайдбар, список серверов
  forms.css      формы, media, color, roles, embeds
  welcome.css    приветствие и редактор картинки
  content.css    музыка, статистика, workbench
  features.css   automod, levels, audit, appeals, events
  overlays.css   select, emoji picker, modal, toast
  pages.css      адаптивность, login/auth
  landing.css    лендинг
```

Новые стили добавляются в тематический файл, а не в конец `app.css`. Порядок импорта в `app.css` менять нельзя без визуальной проверки. Форматирование — как во всём проекте: блок с новой строки, одна декларация на строку, пустая строка между правилами; не сжимайте несколько деклараций в одну строку ради экономии строк.

Каркас дашборда: плавающий левый glass-остров (`.sidebar`, 232px, sticky с отступом 12px), компактный контент и токены отступов, переопределённые в скоупе `.settings-shell`. На ≤768px сайдбар превращается в плавающую верхнюю панель с select. Стеклянные поверхности (сайдбар, шапка сайта, карточки, меню, модалка, select, emoji, toast, панель сохранения) используют один набор `--glass-*`-токенов. `PageHeader` компактный для всех экранов; `.pill`-статусы в разметке — только через `StatusPill`.

## Компоненты

Компоненты — Svelte 5 (`.svelte`, runes) и реактивные модули `.svelte.ts`. Пути ниже указаны относительно `src/components/dashboard/` (общие компоненты лежат в `src/components/`):

- `ui/*.svelte` — карточки, поля, workbench, select, skeleton, модалки и общие примитивы;
- `ui/EmojiPicker.svelte`, `EmojiPickerBody.svelte` — emoji picker; `Select`, `EmojiPicker` и `UserMenu` используют нативные `popover` и CSS Anchor Positioning (`anchor-name`, `position-anchor`, `position-try-fallbacks`) без JS-позиционирования;
- `ui/EmbedComposer.svelte`, `ui/MediaField.svelte` — редактор embeds (поля и счётчик текста встроены в `EmbedComposer`);
- `ui/confirm.svelte.ts`, `ui/ModalShell.svelte`, `ui/ConfirmHost.svelte` — подтверждения и модалки;
- `ui/SettingsGate.svelte` — единый гейт загрузки/ошибки/пустого состояния (вместо отдельных обёрток);
- `actions.svelte.ts` — async/object-url/media field и tracking сохранений;
- `hooks.svelte.ts` — загрузка API-ресурсов, config draft и panel actions; загрузка файлов в `api.ts` идёт через `fetch` + `AbortSignal.timeout` (без XHR и без процентного прогресса);
- `drafts.svelte.ts` — session draft и парсинг полей.

Базовые: `CardHeader`, `SaveButton`, `NumberField`, `RangeField`, `ToggleRow`, `ToggleList`, `Select`, `CheckList`, `StatusPill`, `SettingsSkeleton`, `SectionError`, `SettingsGate`, `Workbench`, `StatCard`, `ModalShell`, `ConfirmHost`, `EmojiPicker`, `EmbedComposer`. Поверхности и кнопки задаются CSS-классами `.card`, `.btn`, `.field-*`, `.settings-columns`, `.settings-field-grid`.

Правила контролов:

- Все булевы настройки — только `ToggleRow` внутри `ToggleList`, как одиночная строка или с `hideLabel` для переключателя в шапке карточки (подпись уходит в `aria-label`).
- Галочки — только внутри прокручиваемого `CheckList` для выбора каналов и ролей.
- Все ползунки — только `RangeField`; не использовать сырой `input[type="range"]` в компонентах.
- Сетки настроек: `.settings-columns` для двух независимых колонок карточек, `.settings-field-grid` для полей; сетки используют `repeat(auto-fit, minmax(min(100%, …), 1fr))` и контейнерные запросы `@container settings` вместо ручных viewport-брейкпоинтов.
- Новые отступы не задаются вручную: использовать `--pad-card`, `--gap-stack`, `--gap-grid`, `--gap-field`, `--gap-label`.

Правила:

- Один primary-action на экран. Сохранение простых настроек — глобальная панель несохранённых изменений.
- Опасное действие — `tone: "danger"` и подтверждение.
- Загрузка — `SettingsSkeleton`, не текст «Загрузка…».
- Ошибка загрузки — `SectionError` с «Повторить»; ошибка операции — toast.
- Пустое состояние — заголовок + пояснение + действие.
- Поля формы: видимый label, hint, при ошибке — `aria-invalid`/`aria-describedby`.

## Экраны

- **Settings:** PageHeader → секции → sticky save bar.
- **Workbench:** список слева, редактор справа; на мобильном — список → редактор.
- **List:** фильтры → список/таблица → «Показать ещё».
- **Auth/Landing:** общий header, один CTA.

## Адаптивность

Брейкпоинты (фактические в CSS): `1200 / 1100 / 1024 / 900 / 820 / 768 / 640 / 480`.
- Stat cards: 4 → 2 → 1.
- Workbench: 2 колонки → 1 через `@container settings` (контейнер — `.settings-content`).
- Sidebar: плавающий левый остров → плавающая верхняя панель с мобильным select.
- Минимальная интерактивная цель — 30–44 px (компактные `.small`/`.icon-only` — 30 px, основные контролы — 38–44 px).

## Доступность

- `:focus-visible` обязателен.
- Модалка: нативный `<dialog>` (`showModal()`), `aria-labelledby`, начальный фокус, возврат фокуса, Escape.
- Select: `aria-haspopup="listbox"`, `aria-controls`, клавиатура, typeahead, закрытие по Tab.
- Toast: `role="status"`/`alert`, автоскрытие, ошибки живут дольше.
- Цветовые пресеты: `aria-pressed`.
- Проверка клавиатурой и на 360/390 px — часть PR.
