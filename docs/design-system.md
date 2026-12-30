# Дизайн-система GOPlay

Единый визуальный язык дашборда. Тёмная violet-glass айдентика сохраняется; меняются только структура и правила.

## Токены

Структурные значения — в `src/styles/base.css` (раздел токенов), палитры и эффекты тем — там же.

- Поверхности: `--ink` (фон), `--panel-solid`, `--panel-inset`, `--field`, `--grad-panel`, `--glass-bg`.
- Палитры и эффекты трёх тем — в `base.css` (`base`, `newyear` по умолчанию, `halloween`); там же структурная база и производные токены через `color-mix()`. Тема задаётся атрибутом `data-theme` на `<html>` (SSR через `hooks.server.ts`).
- Сезонные эффекты (`ThemeEffects.svelte`) рисуются на Canvas 2D в `src/lib/theme-effects.ts`: снег, морозные трещины, паутина и взлетающие частицы не используют статические SVG-ассеты и работают только при включённом JavaScript. Туман, морозная дымка и виньетка остаются CSS-слоями. Новые эффекты не должны добавлять fallback ради старых браузеров или устройств без JS.
- Стеклянные поверхности: `--glass-panel`, `--glass-blur`, `--glass-blur-soft`, `--glass-blur-overlay`, `--glass-shadow`; при `prefers-reduced-transparency` поверхности становятся плотными, а все blur-токены отключаются.
- Текст: `--text` (основной), `--muted`, `--label`, `--soft`, `--code`.
- Акцент: `--violet`, `--accent-2`, `--grad`; градиент — только primary-действие и акценты.
- Статусы: `--tone-ok-*`, `--tone-err-*`, `--tone-info-*`, `--tone-accent-*`, `--tone-neutral-bg`, `--tone-warn`, `--tone-danger`.
- Отступы: `--space-1..5`, `--space-7` (4–40 px), базовый ритм 4 px.
- Семантика отступов: `--pad-card`, `--gap-stack`, `--gap-grid`, `--gap-field`, `--gap-label`.
- Контролы: `--control-md`.
- Радиусы: `--r-1..4`, `--r-full`.
- Движение: `--t`, `--t-fast`; `prefers-reduced-motion` отключает анимации.

Правило для нового кода: сырые цвета/пиксели — только в токенах и палитрах `base.css`; используйте современный синтаксис `rgb(r g b / a%)` и `color-mix()`. В старых фичах ещё остаются hex/px; при изменении компонента переводите их на токены. Не добавляйте вендорные префиксы и fallback-дубли: только стандартные свойства (исключение — `::-webkit-slider-*` / `::-moz-range-*` для range, у которых нет стандартных псевдоэлементов) и стандартные `scrollbar-width` / `scrollbar-color`.

Браузерный baseline: только актуальные Chrome/Edge, Firefox и Safari с JavaScript; старые браузеры, устройства без JS и полифилы не поддерживаются. Не добавляйте `@supports`-фолбэки, префиксы и legacy-транспиляцию. При этом accessibility-медиа `prefers-reduced-motion` и `prefers-reduced-transparency` сохраняются.

## CSS

```text
src/styles/
  base.css       токены, темы и эффекты тем, общие элементы сайта и форм
  dashboard.css  оболочка дашборда, панели, формы, embed/media, welcome, workbench, overlays
  pages.css      адаптивность и login/auth
  landing.css    лендинг
```

Новые стили добавляются в `dashboard.css` (или `base.css`, если элемент общий для сайта и дашборда). `base.css` подключается в `src/routes/+layout.svelte`; `dashboard.css`, затем `pages.css` — в `src/routes/dashboard/+layout.svelte`; порядок импорта менять нельзя без визуальной проверки. Форматирование — как во всём проекте: блок с новой строки, одна декларация на строку, пустая строка между правилами; не сжимайте несколько деклараций в одну строку ради экономии строк.

CSS намеренно не оборачивается в `@layer`: сторонний `goemoji/styles.css` подключается без слоёв и получил бы приоритет над стилями приложения. Порядок импорта файлов и есть порядок каскада; точных дублей правил и свойств в четырёх файлах нет.

Каркас дашборда: плавающий левый glass-остров (`.sidebar`, 232px, sticky с отступом 12px), компактный контент и токены отступов, переопределённые в скоупе `.settings-shell`. На ≤768px сайдбар превращается в плавающую верхнюю панель с select. Стеклянные поверхности (сайдбар, шапка сайта, карточки, меню, модалка, select, emoji, toast, панель сохранения) используют один набор `--glass-*`-токенов. `PageHeader` компактный для всех экранов; `.pill`-статусы в разметке — только через `StatusPill`.

## Компоненты

Компоненты — Svelte 5 (`.svelte`, runes) и реактивные модули `.svelte.ts`. Пути ниже указаны относительно `src/components/dashboard/` (общие компоненты лежат в `src/components/`):

- `ui/*.svelte` — карточки, поля, workbench, select, skeleton, модалки и общие примитивы;
- `ui/EmojiPicker.svelte`, `EmojiPickerBody.svelte` — emoji picker; `Select` и `EmojiPicker` используют нативные `popover` и CSS Anchor Positioning (`anchor-name`, `position-anchor`, `position-try-fallbacks`) без JS-позиционирования; `AccountLink` — прямой переход в профиль без popover-меню;
- `ui/EmbedComposer.svelte`, `ui/MediaField.svelte` — редактор embeds (поля и счётчик текста встроены в `EmbedComposer`);
- `ui/ModalShell.svelte`, `ui/ConfirmHost.svelte` — модалки и подтверждения; состояние очереди — в `state.svelte.ts`;
- `ui/SettingsGate.svelte` — единый гейт загрузки/ошибки/пустого состояния (включая скелетон и ошибку);
- `DashboardSidebar.svelte` — общий сайдбар и мобильный select для дашборда сервера и центра управления;
- `ui/TextField.svelte`, `ui/SchemaField.svelte` — общее текстовое поле с видимым label и рендер полей AutoMod по `FieldSpec`;
- `state.svelte.ts` — API-ресурсы/пагинация (`createPagedResource`), config/session draft (`createDraftEditor`), panel actions, media fields, тосты, подтверждения (`createLeaveGuard` для несохранённых изменений) и реестр клиентских настроек (`SETTINGS_CLIENT`);
- `api.ts` — fetch-обёртки с `AbortSignal.timeout` (без XHR и процентного прогресса).

Базовые: `CardHeader`, `SaveButton`, `NumberField`, `RangeField`, `ToggleRow`, `ToggleList`, `Select`, `CheckList`, `StatusPill`, `SettingsGate`, `Workbench`, `StatCard`, `ModalShell`, `ConfirmHost`, `EmojiPicker`, `EmbedComposer`. Поверхности и кнопки задаются CSS-классами `.card`, `.btn`, `.field-*`, `.settings-columns`, `.settings-field-grid`.

Правила контролов:

- Группы булевых настроек — через `ToggleList` и `ToggleRow`; одиночный `ToggleRow` допустим как отдельная строка или с `hideLabel` для переключателя в шапке карточки (подпись уходит в `aria-label`).
- Галочки — только внутри прокручиваемого `CheckList` для выбора каналов и ролей.
- Все ползунки — только `RangeField`; не использовать сырой `input[type="range"]` в компонентах.
- Сетки настроек: `.settings-columns` для двух независимых колонок карточек, `.settings-field-grid` для полей; сетки используют `repeat(auto-fit, minmax(min(100%, …), 1fr))` и контейнерные запросы `@container settings` вместо ручных viewport-брейкпоинтов.
- Новые отступы не задаются вручную: использовать `--pad-card`, `--gap-stack`, `--gap-grid`, `--gap-field`, `--gap-label`.

Правила:

- Один primary-action на экран. Сохранение простых настроек — глобальная панель несохранённых изменений.
- Опасное действие — `tone: "danger"` и подтверждение.
- Загрузка — `SettingsGate` (скелетон внутри), не текст «Загрузка…».
- Ошибка загрузки — `SettingsGate` с «Повторить»; ошибка операции — toast.
- Пустое состояние — заголовок + пояснение + действие.
- Поля формы: видимый label; контролы с валидацией показывают `aria-invalid`/`aria-describedby` и текст ошибки.

## Экраны

- **Settings:** PageHeader → секции → sticky save bar.
- **Workbench:** список слева, редактор справа; на мобильном — список → редактор.
- **List:** фильтры → список/таблица → «Показать ещё».
- **Auth/Landing:** общий header, один CTA.

## Адаптивность

Брейкпоинты (фактические в CSS): `900 / 820 / 768 / 640 / 480` плюс контейнерные пороги `@container settings`.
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
