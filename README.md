# Jetfin Autofill Extension

Минимальное Chrome-расширение для автозаполнения admin-edit формы заявки в rubie/Releaf (`/applications/:id/edit`).

**Что делает:**
- Заполняет поля клиента, продавца, занятости и страховые чекбоксы тестовыми значениями.
- **Не трогает поля, которые уже заполнены пользователем.**

## Установка

1. Открой `chrome://extensions`.
2. Включи **Developer mode** (правый верхний угол).
3. Нажми **Load unpacked**.
4. Выбери папку `jetfin-autofill-extension`.
5. Закрепи иконку через меню расширений.

## Использование

1. Открой страницу заявки `/applications/:id/edit`.
2. Кликни по иконке расширения.
3. Нажми **«Заполнить заявку»**.
4. Открой DevTools → Console (на странице заявки) — увидишь:
   ```
   [jetfin-autofill] filled=23 skipped=2 missing=1 select_no_option=0
   [jetfin-autofill] not handled: ["seller_iin:missing"]
   ```
   - `filled` — заполнено;
   - `skipped` — поле уже было заполнено, не перезаписано;
   - `missing` — селектор не нашёл поле (см. список `not handled`);
   - `select_no_option` — `<select>` найден, но нужное значение/label не входит в список опций.

## Заполняемые поля

Источник: Playwright-скрипт `fill_client_section / fill_seller_section / fill_employment_section / fill_insurance_section` + `JETFIN_CREATE_PARAM_KEYS` из rubie.

**Клиент:**

| Поле                                         | Значение                                  |
| -------------------------------------------- | ----------------------------------------- |
| `client_email`                               | `test<6-rand>@gmail.com`                  |
| `client_phone2`                              | `707` + 7 случайных цифр                  |
| `client_phone_note`                          | случайно из списка примечаний             |
| `client_phone2_note`                         | случайно из списка примечаний             |
| `client_spouse_status`                       | `civil_marriage`                          |
| `client_passport_issue_date`                 | вчера (DD.MM.YYYY)                        |
| `client_passport_expiration_date`            | вчера + 10 лет                            |
| `client_passport_number`                     | `04` + 7 случайных цифр                   |
| `client_place_of_birth`                      | случайный город KZ                        |
| `client_income`                              | `500000`                                  |
| `agreement_start_date`                       | сегодня                                   |
| `client_region_declared`                     | `г. Алматы`                               |
| `client_city_declared`                       | `Алматы`                                  |
| `client_address_declared`                    | `ул. Толе би`                             |
| `client_address_declared_house_no`           | `10`                                      |
| `client_address_declared_apartment_no`       | `25`                                      |

**Продавец:**

| Поле                       | Значение           |
| -------------------------- | ------------------ |
| `seller_name`              | `тест т`           |
| `seller_address`           | `Желтоксан 22`     |
| `seller_authorized_person` | `тест т`           |
| `seller_position`          | `Специалист`       |
| `seller_iin`               | `850004319792`     |
| `seller_phone`             | `+77071328393`     |

**Занятость:**

| Поле                       | Значение                           |
| -------------------------- | ---------------------------------- |
| `client_workplace`         | `Мого`                             |
| `client_employment_type`   | `employee`                         |
| `client_education_type`    | `higher`                           |
| `client_work_position`     | `Специалист`                       |
| `company_id`               | `Алматы - на Толе би` (по label)   |
| `agreement_bank_id`        | `АО Народный Банк Казахстана` (по label) |

**Чекбоксы (отмечаются):**

- `Адрес совпадает с пропиской`
- `Add premium to principal`
- `Apply insurance`
- `Первоначальный взнос будет переведен напрямую продавцу`

## Стратегия поиска полей

Для каждого поля расширение пробует 4 способа подряд (берёт первый попавшийся):

1. **`id`** — `#resource_<attr>` (самый надёжный).
2. **`name`** — `[name="resource[<attr>]"]`.
3. **`aria-label`** или `placeholder` содержит подстроку (например, `[39]`, `Дата выдачи паспорта`).
4. **`<label>` text** — связанный по `for` или вложенный input.

Если ничего не нашлось, поле попадает в `not handled` лог — это сигнал, что либо id поменялся, либо страница ещё не догрузилась.

