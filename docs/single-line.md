# Единая линия и роли (пункт 1 раздела 13 ТЗ)

## Единая горизонтальная линия

Раздел «Продажи» показывает один горизонтальный канбан. Группы слева направо, порядок постоянный, даже если в группе нет карточек:

| Группа | Колонки |
| --- | --- |
| Продажи | Новая → Обработка → Заказ |
| Дизайн и согласование | Задача для дизайнера → Взял в работу → Макет готов → Согласование → Согласован |
| Типография | В работе → Готово |
| Широкоформатная печать | В работе → Готово |
| Вывески | В работе → Готово |
| Монтаж | К планированию → Запланирован → Готово |
| Завершение | Заказ завершён · Отказ |

Колонки цехов и монтажа пока пустые: карточки заданий появятся с пунктами 3 и 4 плана (три цеха, монтаж). У каждой группы свой
заголовок, у каждой колонки свой счётчик.

- **Ползунок сверху** закреплён над доской и двигается вместе с ней в обе стороны.
- **Колесо мыши** над доской двигает её вправо и влево; на краю доски колесо снова прокручивает страницу, поэтому страница
  не «залипает». Боковые жесты тачпада и колесо с Ctrl обрабатывает браузер.
- **Перетаскивание мышью** за пустое место (заголовок группы, промежутки) двигает доску. Карточка, кнопка и поле сохраняют своё поведение.
- **Телефон:** над доской переключатель групп, нажатие переходит к нужной группе; доску можно листать свайпом. В нижней панели
  появилась кнопка «Продажи».

## Роли

| Роль | Что видит и делает |
| --- | --- |
| Владелец | Всё: он держит каждую роль. Управляет правами |
| Руководитель офиса | Все сделки, заказы, аналитика, источники и партнёры; возвращает закрытые сделки в работу |
| Администратор | Признак учётной записи: настройка пользователей и их ролей |
| Менеджер | Все этапы и сделки коллег, передача в цех, оплаты |
| Дизайнер | Колонки «Дизайн и согласование» и сделки этих этапов, только на чтение (действия дизайнера добавляются пунктом 2) |
| Сотрудник цеха | Своя группа линии; одна роль на цех: Типография, Широкоформатная печать, Вывески |
| Монтажник | Группа «Монтаж» |

Роли хранятся в `staff_roles`, их выдаёт администратор или владелец в карточке пользователя (раздел «Пользователи»). Первая
зарегистрированная учётная запись становится владельцем. Права проверяет сервер (RLS и команды), интерфейс только скрывает лишнее:
дизайнер получает из базы только сделки этапов дизайна, цеха и монтажник сделок не получают.

При обновлении старые роли перенесены: руководитель продаж → руководитель офиса, сотрудник цеха и руководитель производства →
сотрудник трёх цехов, выдача и монтаж → монтажник, учётная запись администратора → владелец.

## Что осталось по пункту 1

- Вход в линию для сотрудников цеха и монтажника: их карточки появятся вместе с заданиями цехов и монтажа (пункты 3 и 4); пока
  цех работает на странице «Производство».

## Workshops, design and test accounts (update)

- Sending a deal to a workshop needs only the product name and the 1C number. A file is optional; the manager ticks
  which of the deal's files go to that workshop and may add new files or links. Payment is never part of this dialog:
  the manager sets a payment reminder in the payment block of the deal (`set_payment_reminder`).
- A manager (and the owner and office head) may move a workshop task to "Готово" themselves; no notification is sent
  to the person who made the move.
- Design stages: the designer takes tasks, uploads layouts and parts; a designer with the `designer_sender` role may
  also send deals to workshops while the deal is at a design stage. Migration: `20261203090000_design_and_approval.sql`,
  `20261203120000_workshop_relax.sql`.
- Test accounts, one per role: `sudo deploy/create-test-users.sh` on the server (asks for a password base, not stored);
  `sudo deploy/create-test-users.sh --disable` switches them off and bans their sign-in.

## Role feedback round (designers, responsible, workshop notes, installation)

- Every designer may send a deal to a workshop (the separate "designer with sending right" role is gone).
  A designer can also move a deal between the `order` stage and the design stages, on the board and with the
  "Move to stage" select inside the deal.
- Responsible for a deal: a drop-down of all managers, designers and office heads (`set_deal_responsible`).
- A task sent to a workshop gets that workshop's employee as the assignee (when exactly one holds the role);
  otherwise the first employee who moves the task becomes the assignee. The assignee can be changed in the task.
- Workshop cards: red while in work, green when ready. Each task has notes (text, files, a message for the
  installer) in all three workshops (`production_order_notes`, `add_order_note`).
- Users and Settings exist only for the owner and the office head; on a phone the other roles keep a profile
  button for the password and the sign-out.
- Installer cabinet at `/installation` (the phone landing for the role): jobs with workshop readiness, one button
  to take a job, "Installed", back to planning; drag and drop on a computer. No money is shown to the installer
  (`list_installation_jobs`, `set_install_status`). Migration: `20261204090000_role_feedback.sql`.
- Test accounts: `deploy/create-test-users.sh` (re-run it after the update: the office head becomes an
  administrator and the obsolete `test-designer-send` account is switched off). Disable them with `--disable`.

## Installation, pickup and the finish of a deal

- Every workshop task is either mounted or picked up: wide format and signs are mounted, the typography is picked
  up by default; the manager changes it in the workshop block of the deal (`set_order_delivery`). Pickup tasks never
  reach the installer; the manager marks the real handover ("Выдано клиенту", `mark_order_handed_over`).
- One installation job per deal: the items to mount with their readiness, the contact, the messages of the workshops.
  Taking a job asks for the date (and the time when it is known); cancelling the form changes nothing. The installer
  or the manager changes the date later (`set_install_date`); the history keeps the old and the new value.
- The full installation ("Смонтировано") is allowed only when every item of the kit is ready. The exception
  "Частичный выезд" is confirmed by the manager or the sales head with the ready items and a reason
  (`confirm_partial_departure`); the remainder stays in the job and the job is not finished.
- Urgency (`set_install_urgent`) is set by the manager or the installer: the card is red with "Срочно", the author
  and the time are on the card and in the history. A new item to mount reopens a finished job.
- The order is finished ("won") only by the sales people, and the server checks it on every change of the stage:
  every workshop task ready, the deal paid in full (the amount has to be set), the installation done when something
  is mounted, every pickup task handed over. The deal page shows what is left ("Завершение заказа").
- Migration: `20261205090000_installation_pickup_finish.sql`.

## Round "R": installation data, completed orders, polygraphy, summary, phone app

- **Installation data edits in place.** The "Edit" button is gone: a click on the address, the date and time, the
  contact person or the phone opens a small editor right there (`design/InstallInfoBlock.tsx`). The address is typed by hand. The contact person and the phone are found among the contacts of the CRM or typed new (a
  designer has no access to contacts and types by hand). The date and the time use the native small calendar and
  clock. The same editors are in the reminder dialog at the approval.
- **Date of the installation.** `deals.install_date` and `deals.install_time` (set by `set_install_info`; the free text
  `install_when` of old deals is still shown when there is no date). The wide format and the signs workshops need an
  approximate date to send a task (`send_to_workshop(..., p_install_date)`, error `install_date_required`, not asked
  again when the deal already has a date); the typography needs none.
- **Print-only deals need no installation.** A deal whose products are only "Полиграфия" shows no installation block
  and does not ask for the installation data (`dealNeedsInstall`). The typography task is picked up; the workshop
  drags it to "Готово" and the manager finishes the deal after the handover.
- **Product "Полиграфия"** is added to the product list; a configuration saved before it existed gets it too
  (`normalizeDealCategories`).
- **Completed orders** (`/completed`, menu "Завершённые"): the deals whose installation is done or that are won, with
  the chronicle: stages, every workshop step (sent, ready, taken back), the installation, the handover, and every
  comment of every employee, with the exact moments and authors.
- **Summary of the deals by stage** at the top of the board for the sales roles (`deals_stage_summary`, open deals only,
  refreshed every 30 s).
- **Phone.** The production has its own mobile page (big "Готово" button per task, tabs "В работе / Готово"). The app is
  installable ("add to home screen") with the name "CRM Наружная реклама", full-screen standalone, safe areas of the
  notch and the home bar respected; every role lands on its own screen.
- Migration: `20261206090000_install_date_and_stage_summary.sql`.

## Round "S": finish from the board, installation message, tasks

- The address of the installation is typed by hand again (the map suggestions were removed).
- When the installer presses "Done", the responsible manager gets a message on the screen (`install_done`, with
  "Open" and "Confirm" like the other notifications).
- The manager finishes a deal from the installation row: drag the job from "Готово" into the finished column
  ("Заказ завершён"); the same rules as the button in the card apply (paid in full, everything ready and handed over).
- Tasks: the automatic first call is set when a deal is taken to work and comes due 24 hours later (the first-response
  mark of the deal is separate). A manager adds a task from the "Tasks" screen (choosing the client) or from the card of
  the deal ("Задачи по сделке"; the client is the contact of the deal).
- Migration: `20261207090000_install_done_notice_and_call_task.sql`.

## Round "B": first production rollout (Brend Media)

- **Branding**: the logo (light and dark variants, drawn from the company wordmark as vector paths) and the name
  "Бренд-медиа CRM" in `defaultConfiguration.ts`, `index.html` and `public/manifest.json`. The side menu and the
  sign-in page show the logo alone, since it carries the name. The favicon and the app icons are unchanged; to
  replace the logo with the original artwork, overwrite the two files in `src/components/atomic-crm/root/logos/`.
  A browser that once saved branding in Settings keeps it (`CRM.app.configuration` in local storage).
- **Contractor form** (Avito and any other partner): the public form `/lead/<code>` asks for name, phone number
  and a comment only. Create the partner in "Источники и партнёры" with the source "Авито" and send them the link.
  A submission creates a deal in "Новая" with that source.
- **New lead alert** (`leads/NewLeadAlert.tsx`, `leads/newLead.ts`, `leads/newLeadSound.ts`): every sales screen
  checks for the newest unassigned lead every 15 seconds. A newer one refreshes the board and plays one short
  sound; the first answer after sign-in is silent, so opening the app never rings for old leads. Browsers allow
  sound only after the first click or key press on the page. Unassigned leads in "Новая" pulse slowly (the
  `lead-pulse` class; a still ring when the system asks for reduced motion) until a manager takes them.
- **Accounts**: `sudo deploy/add-staff.sh` creates one real account per run (role from a menu, name, e-mail,
  password typed on the server). Roles can be combined or changed later in "Команда". Switch the test accounts
  off with `sudo deploy/create-test-users.sh --disable` before the first real work.

## Round "V": three offices on one system

Brend Media, Mix Media and Project Media run the same funnel, each in its own personal cabinet. The three
workshops and the installer are shared.

- **Model**: table `offices` (codes `brend`, `mix`, `project`). `sales.office_id` puts a person into an office;
  no office means "works for every office" (owner, administrator, workshops, installer). `deals`,
  `lead_partners`, `production_orders`, `contacts` and `companies` carry `office_id`.
- **Isolation**: `private.office_scope()` returns the office of the signed-in person (0 for none). A restrictive
  RLS policy "Office scope" is ANDed with the existing policies on every office table, child tables inherit it
  through their deal, and `private.can_access_office()` guards the security-definer commands. A person with an
  office has `office_id` forced on insert and cannot move a deal to another office. A lead from a partner lands
  in that partner's office. A production order copies the office of its deal when it is sent to a workshop.
- **Shared roles**: workshops and the installer see every office, and each card carries an office badge
  (`offices/OfficeBadge.tsx`). People with an office never see the badge (it would be the same everywhere).
- **Branding**: a person with an office sees that office's logo in the side menu and on the mobile home
  (`offices/officeLogos.ts`, `root/logos/offices/`); everybody else sees the neutral "CRM. Наружная реклама".
- **Owner and administrator**: the board gets an office filter and the manual deal form an office field. The
  analytics page has the tab "Общая" (all offices plus a per-office comparison table) and one tab per office;
  the summary and the list use the same `office_id` filter. "Команда" has an office field for every person
  (only an administrator or the owner can change it). An office head sees and manages only their own office.
- **Accounts**: `sudo deploy/seed-staff.sh <file.csv>` creates or updates many accounts at once. One line per
  account, no header: `role,office,first name,last name,e-mail,password`, where the office is `brend`, `mix`,
  `project` or `-`. An "office_head" with office `-` becomes the global administrator. Delete the CSV after use.
  Tests: `supabase/tests/offices-api.test.mjs`.

## Round "G": office heads manage people, site forms, partner links

- **People of an office**: the head of an office (role `office_head` with an office) opens "Пользователи", sees only the
  people of their office and may add a person (placed in the office by the server), rename them, switch them off and
  give them the roles `office_head`, `manager`, `designer`. The workshops, the installers, the owner and other offices
  stay with the administrator and the owner. The rules live in `private.can_manage_staff()` (roles, RLS "Office scope"
  on `sales`) and `supabase/functions/users/staffAccess.ts` (create, edit, disable).
- **Site forms**: `lead_intake` also takes a form post (Tilda, WordPress) on `?code=<partner>&key=<secret>`. The field
  names are mapped in `leadFromSiteForm` (`intake.ts`); Tilda's `test=test` check is answered, a retry is one deal.
  Caddy exposes `https://<API_DOMAIN>/hook/lead`, which adds the project key (`PUBLIC_API_KEY`) and forwards to the
  function. See `docs/lead-intake.md`.
- **Partner links**: `sudo deploy/seed-partners.sh` creates "Авито — подрядчик (<office>)" and "Сайт (<office>)" for each
  office and prints the form links and the hook links.

