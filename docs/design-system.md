# Дизайн-система GOPlay

Единый визуальный язык дашборда. Тёмная violet-glass айдентика сохраняется; меняются только структура и правила.

## Токены

Все значения — в `src/styles/tokens.css`.

- Поверхности: `--ink` (фон), `--panel-solid`, `--panel-inset`, `--field`, `--grad-panel`, `--glass-bg`.
- Текст: `--text` (основной), `--muted`, `--label`, `--soft`, `--code`.
- Акцент: `--violet`, `--accent-2`, `--grad`; градиент — только primary-действие и акценты.
- Статусы: `--tone-ok-*`, `--tone-err-*`, `--tone-info-*`, `--tone-accent-*`, `--tone-neutral-bg`.
- Отступы: `--space-1..5`, `--space-7` (4–40 px), базовый ритм 4 px.
- Семантика отступов: `--pad-card`, `--gap-stack`, `--gap-grid`, `--gap-field`, `--gap-label`.
- Контролы: `--control-md`.
- Радиусы: `--r-1..4`, `--r-full`.
- Движение: `--t`, `--t-fast`; `prefers-reduced-motion` отключает анимации.

Правило для нового кода: сырые цвета/пиксели — только в `tokens.css`. В старых фичах ещё остаются hex/px; при изменении компонента переводите их на токены.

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

Новые стили добавляются в тематический файл, а не в конец `app.css`. Порядок импорта в `app.css` менять нельзя без визуальной проверки.

## Компоненты

Компоненты — Svelte 5 (`.svelte`, runes) и реактивные модули `.svelte.ts`. Пути ниже указаны относительно `src/components/dashboard/` (общие компоненты лежат в `src/components/`):

- `ui/*.svelte` — карточки, поля, workbench, select, skeleton, модалки и общие примитивы;
- `ui/EmojiPicker.svelte`, `EmojiPickerBody.svelte` — emoji picker, `popover.ts` — позиционирование и закрытие поповеров;
- `ui/EmbedComposer.svelte`, `ui/EmbedFieldsEditor.svelte`, `ui/FieldsEditor.svelte`, `ui/MediaField.svelte`, `ui/EmojiField.svelte` — редактор embeds;
- `ui/confirm.svelte.ts`, `ui/ModalShell.svelte`, `ui/ConfirmHost.svelte` — подтверждения и модалки;
- `actions.svelte.ts` — async/object-url/media field и tracking сохранений;
- `hooks.svelte.ts` — загрузка API-ресурсов, config draft и panel actions;
- `drafts.svelte.ts` — session draft и парсинг полей.

Базовые: `CardHeader`, `SaveButton`, `NumberField`, `RangeField`, `ToggleRow`, `ToggleList`, `SettingsColumns`, `Select`, `CheckList`, `StatusPill`, `Skeleton`, `SettingsSkeleton`, `SectionError`, `Workbench`, `StatCard`, `ModalShell`, `ConfirmHost`, `EmojiPicker`, `EmojiField`, `EmbedComposer`. Поверхности и кнопки задаются CSS-классами `.card`, `.btn`, `.field-*`, `.settings-columns`, `.settings-field-grid`.

Правила контролов:

- Все булевы настройки — только `ToggleRow` внутри `ToggleList` или как одиночная строка.
- Галочки — только внутри прокручиваемого `CheckList` для выбора каналов и ролей.
- Все ползунки — только `RangeField`; не использовать сырой `input[type="range"]` в компонентах.
- Сетки настроек: `SettingsColumns`/`.settings-columns` для двух независимых колонок карточек, `.settings-field-grid` для полей.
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
- Workbench: 2 колонки → 1.
- Sidebar: сайдбар → мобильный select.
- Минимальная интерактивная цель — 30–44 px (компактные `.small`/`.icon-only` — 30 px, основные контролы — 38–44 px).

## Доступность

- `:focus-visible` обязателен.
- Модалка: нативный `<dialog>` (`showModal()`), `aria-labelledby`, начальный фокус, возврат фокуса, Escape.
- Select: `aria-haspopup="listbox"`, `aria-controls`, клавиатура, typeahead, закрытие по Tab.
- Toast: `role="status"`/`alert`, автоскрытие, ошибки живут дольше.
- Цветовые пресеты: `aria-pressed`.
- Проверка клавиатурой и на 360/390 px — часть PR.
