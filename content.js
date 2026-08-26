// Jetfin Autofill — admin edit form (rubie / Releaf).
// Mirrors the Playwright script. Lookup order per field: id → name → aria-label
// substring → <label> text. Skips any field that already has a value.
//
// Wrapped in an IIFE because chrome.scripting.executeScript injects this file
// into the same isolated world on every click — top-level `const` would
// collide on the second invocation otherwise.
(() => {

// ---------- helpers ----------

function randDigits(n) {
  let s = "";
  for (let i = 0; i < n; i++) s += Math.floor(Math.random() * 10);
  return s;
}

function randAlphaLower(n) {
  const a = "abcdefghijklmnopqrstuvwxyz0123456789";
  let s = "";
  for (let i = 0; i < n; i++) s += a[Math.floor(Math.random() * a.length)];
  return s;
}

function randPick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

function formatDate(d) {
  return `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${d.getFullYear()}`;
}

const TODAY = new Date();
const YESTERDAY = new Date(TODAY); YESTERDAY.setDate(TODAY.getDate() - 1);
const PASSPORT_EXPIRE = new Date(YESTERDAY); PASSPORT_EXPIRE.setFullYear(YESTERDAY.getFullYear() + 10);

const NOTES = ["Арман - друг", "Алина - жена", "Коллега", "Сосед", "Брат"];
const CITIES = ["Алматы", "Астана", "Шымкент", "Караганда", "Актобе"];

// Vehicle make→model combos: pick one pair per autofill run, so the model
// dropdown actually has the chosen model after the make is set.
const VEHICLE_PAIRS = [
  ["HYUNDAI", "SONATA"],
  ["TOYOTA", "CAMRY"],
  ["KIA", "RIO"],
  ["NISSAN", "X-TRAIL"],
];
const SELECTED_VEHICLE = randPick(VEHICLE_PAIRS);

// 17-char VIN per ISO 3779. Allowed chars exclude I, O, Q to avoid confusion
// with 1 / 0. KZ-assembled cars use WMI starting with "X" (e.g. "XW" Hyundai
// Almaty, "XUF" Allur Kostanay), so we lead with "X" + random suffix.
function randomKzVin() {
  const chars = "ABCDEFGHJKLMNPRSTUVWXYZ0123456789";
  let s = "X";
  for (let i = 0; i < 16; i++) {
    s += chars[Math.floor(Math.random() * chars.length)];
  }
  return s;
}

function randUpperLatin(n) {
  // Restricted to letters that visually overlap Cyrillic — same set the
  // KZ traffic police uses on physical plates.
  const letters = "ABEKMHOPCTYX";
  let s = "";
  for (let i = 0; i < n; i++) s += letters[Math.floor(Math.random() * letters.length)];
  return s;
}

// Госномер mask [60]/[60c]: 3 digits, 3 uppercase Latin letters, 2 digits.
function randomVehiclePlate() {
  return randDigits(3) + randUpperLatin(3) + randDigits(2);
}

// Техпаспорт mask [61]/[61c]: 2 uppercase Latin letters, 8 digits.
function randomTechCertNo() {
  return randUpperLatin(2) + randDigits(8);
}

// ---------- field lookup ----------

function findField({ id, name, aria, label }) {
  // If `label` is omitted, fall back to `aria`. In Releaf the visible
  // <label> usually contains exactly the same string Playwright matches by
  // ARIA name, e.g. "Электронная почта клиента [4]".
  const labelText = label ?? aria;

  if (id) {
    const el = document.getElementById(id);
    if (el) return el;
  }
  if (name) {
    const el = document.querySelector(`[name="${name}"]`);
    if (el) return el;
  }
  if (aria) {
    for (const el of document.querySelectorAll("input, textarea, select")) {
      const a =
        (el.getAttribute("aria-label") || "") +
        " " +
        (el.getAttribute("placeholder") || "") +
        " " +
        (el.getAttribute("title") || "");
      if (a.includes(aria)) return el;
    }
  }
  if (labelText) {
    for (const lbl of document.querySelectorAll("label")) {
      if (!lbl.textContent.includes(labelText)) continue;
      if (lbl.htmlFor) {
        const el = document.getElementById(lbl.htmlFor);
        if (el) return el;
      }
      const nested = lbl.querySelector("input, textarea, select");
      if (nested) return nested;
    }
  }
  return null;
}

// Diagnostic: when a field is missing, show what we tried + nearby labels.
function diagnoseMissing(def) {
  const loc = def.locator;
  const parts = [];
  if (loc.id) {
    parts.push(`id="${loc.id}" → ${document.getElementById(loc.id) ? "EXISTS but skipped?" : "absent"}`);
  }
  if (loc.name) {
    parts.push(`name="${loc.name}" → ${document.querySelector(`[name="${loc.name}"]`) ? "exists" : "absent"}`);
  }
  if (loc.aria) {
    const matches = [...document.querySelectorAll("label")]
      .filter((l) => l.textContent.toLowerCase().includes(loc.aria.toLowerCase().slice(0, 12)))
      .slice(0, 3)
      .map((l) => {
        const id = l.htmlFor || l.querySelector("[id]")?.id || "?";
        const text = l.textContent.trim().replace(/\s+/g, " ").slice(0, 80);
        return `for="${id}" «${text}»`;
      });
    parts.push(`labels matching "${loc.aria.slice(0, 24)}": ${matches.length ? matches.join(" / ") : "none"}`);
  }
  return parts.join("  ·  ");
}

function findCheckboxByLabel(text) {
  for (const lbl of document.querySelectorAll("label")) {
    if (!lbl.textContent.includes(text)) continue;
    if (lbl.htmlFor) {
      const el = document.getElementById(lbl.htmlFor);
      if (el && el.type === "checkbox") return el;
    }
    const nested = lbl.querySelector('input[type="checkbox"]');
    if (nested) return nested;
  }
  return null;
}

// ---------- value setters ----------

function fireEvents(el) {
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  el.dispatchEvent(new Event("blur", { bubbles: true }));
}

function isEmpty(el) {
  if (el.tagName === "SELECT") return !el.value;
  const type = (el.getAttribute("type") || "text").toLowerCase();
  if (type === "checkbox" || type === "radio") return !el.checked;
  return !el.value || String(el.value).trim() === "";
}

function nativeSetValue(el, value) {
  // Use the native value setter only for elements whose prototype actually
  // defines it — otherwise we get "Illegal invocation".
  let proto = null;
  if (el instanceof HTMLInputElement) proto = HTMLInputElement.prototype;
  else if (el instanceof HTMLTextAreaElement) proto = HTMLTextAreaElement.prototype;
  else if (el instanceof HTMLSelectElement) proto = HTMLSelectElement.prototype;

  const setter = proto
    ? Object.getOwnPropertyDescriptor(proto, "value")?.set
    : null;
  if (setter) setter.call(el, value);
  else el.value = value;
}

function setText(el, value) {
  if (el.tagName === "SELECT") {
    setSelect(el, { value: String(value), label: String(value) });
    return;
  }
  nativeSetValue(el, String(value));
  fireEvents(el);
}

// jQuery datepicker fields (Releaf) need focus+typing-like events,
// not just a value-set, otherwise the picker overwrites the value on blur.
function setDate(el, value) {
  el.focus();
  nativeSetValue(el, "");
  el.dispatchEvent(new Event("input", { bubbles: true }));

  const str = String(value);
  for (const ch of str) {
    el.dispatchEvent(new KeyboardEvent("keydown", { key: ch, bubbles: true }));
    nativeSetValue(el, (el.value || "") + ch);
    el.dispatchEvent(
      new InputEvent("input", { bubbles: true, data: ch, inputType: "insertText" }),
    );
    el.dispatchEvent(new KeyboardEvent("keyup", { key: ch, bubbles: true }));
  }
  el.dispatchEvent(new Event("change", { bubbles: true }));
  el.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  el.blur();
}

// Currency masked fields (default "0.00"): direct DOM value-set bypasses
// the mask library's overridden setter. In MAIN world we can use the page's
// own jQuery so the lib's setter actually runs and reformats on blur.
function setTypedValue(el, value) {
  const $ = window.jQuery || window.$;
  if ($) {
    const $el = $(el);
    $el.val("").trigger("input");
    $el.val(String(value)).trigger("input").trigger("change").trigger("blur");
    return;
  }
  try { el.focus(); } catch {}
  el.value = "";
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.value = String(value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  el.dispatchEvent(new Event("blur", { bubbles: true }));
}

function setSelect(el, { value, label, pickAny }) {
  const options = [...el.options];
  let opt = null;
  if (value != null) opt = options.find((o) => o.value === String(value));
  if (!opt && label != null) {
    opt =
      options.find((o) => o.textContent.trim() === label) ||
      options.find((o) => o.textContent.includes(label));
  }
  if (!opt && pickAny) {
    opt = options.find((o) => o.value && !o.disabled);
  }
  if (!opt) return false;
  el.value = opt.value;
  fireEvents(el);
  return true;
}

function setCheckbox(el, checked = true) {
  if (el.checked === checked) return;
  el.checked = checked;
  fireEvents(el);
  // Some forms only react to the click event on the label.
  if (!el.checked === checked) {
    el.click();
  }
}

// ---------- field definitions ----------

const FIELDS = [
  // --- Client ---
  {
    key: "client_email",
    locator: { id: "resource_client_email", name: "resource[client_email]", aria: "Электронная почта клиента" },
    value: () => `test${randAlphaLower(6)}@gmail.com`,
  },
  {
    key: "client_phone2",
    locator: { id: "resource_client_phone2", name: "resource[client_phone2]" },
    value: () => "707" + randDigits(7),
  },
  {
    key: "client_phone_note",
    locator: { id: "resource_client_phone_note", name: "resource[client_phone_note]", aria: "Телефон клиента -  примечание" },
    value: () => randPick(NOTES),
  },
  {
    key: "client_phone2_note",
    locator: { id: "resource_client_phone2_note", name: "resource[client_phone2_note]", aria: "Телефон клиента 2 - примечание" },
    value: () => randPick(NOTES),
  },
  {
    key: "client_spouse_status",
    locator: { id: "resource_client_spouse_status", name: "resource[client_spouse_status]" },
    select: { value: "civil_marriage" },
  },
  {
    key: "client_passport_issue_date",
    locator: {
      id: "resource_client_passport_issue_date",
      name: "resource[client_passport_issue_date]",
      aria: "Дата выдачи паспорта",
    },
    value: () => formatDate(YESTERDAY),
    isDate: true,
  },
  {
    key: "client_passport_expiration_date",
    locator: {
      id: "resource_client_passport_expiration_date",
      name: "resource[client_passport_expiration_date]",
      aria: "Дата окончания паспорта",
    },
    value: () => formatDate(PASSPORT_EXPIRE),
    isDate: true,
  },
  {
    key: "client_passport_number",
    locator: {
      id: "resource_client_passport_number",
      name: "resource[client_passport_number]",
      aria: "client-passport-num",
    },
    value: () => "04" + randDigits(7),
  },
  {
    key: "client_place_of_birth",
    locator: {
      id: "resource_client_place_of_birth",
      name: "resource[client_place_of_birth]",
      aria: "Место рождения",
    },
    value: () => randPick(CITIES),
  },
  {
    key: "client_income",
    locator: {
      id: "resource_client_income",
      name: "resource[client_income]",
      aria: "Подтвержденный доход клиента [139]",
    },
    value: "800000",
    force: true,
  },
  {
    key: "agreement_start_date",
    locator: { id: "resource_agreement_start_date", aria: "Начало срока" },
    value: () => formatDate(TODAY),
    isDate: true,
  },
  {
    key: "client_region_declared",
    locator: { id: "resource_client_region_declared", name: "resource[client_region_declared]" },
    value: "г. Алматы",
  },
  {
    key: "client_city_declared",
    locator: {
      id: "resource_client_city_declared",
      name: "resource[client_city_declared]",
      aria: "Город прописки",
    },
    value: "Алматы",
  },
  {
    key: "client_address_declared",
    locator: {
      id: "resource_client_address_declared",
      name: "resource[client_address_declared]",
      aria: "Адрес прописки клиента",
    },
    value: "ул. Толе би",
  },
  {
    key: "client_address_declared_house_no",
    locator: {
      id: "resource_client_address_declared_house_no",
      name: "resource[client_address_declared_house_no]",
      aria: "Номер дома (прописка)",
    },
    value: "10",
  },
  {
    key: "client_address_declared_apartment_no",
    locator: {
      id: "resource_client_address_declared_apartment_no",
      name: "resource[client_address_declared_apartment_no]",
      aria: "Номер квартиры (прописка)",
    },
    value: "25",
  },

  // --- Seller ---
  {
    key: "seller_name",
    locator: { aria: "Имя [39]", name: "resource[seller_name]", id: "resource_seller_name" },
    value: "тест т",
  },
  {
    key: "seller_address",
    locator: { aria: "Адрес продавца [42]", name: "resource[seller_address]", id: "resource_seller_address" },
    value: "Желтоксан 22",
  },
  {
    key: "seller_authorized_person",
    locator: {
      aria: "Лицо уполномочившее продавца [45]",
      name: "resource[seller_authorized_person]",
      id: "resource_seller_authorized_person",
    },
    value: "тест т",
  },
  {
    key: "seller_position",
    locator: { aria: "Должность продавца [46]", name: "resource[seller_position]", id: "resource_seller_position" },
    value: "Специалист",
  },
  {
    key: "seller_iin",
    locator: { aria: "ИИН Продавца [40]", name: "resource[seller_iin]", id: "resource_seller_iin" },
    value: "850004319792",
  },
  {
    key: "seller_phone",
    locator: { aria: "Телефон [43]", name: "resource[seller_phone]", id: "resource_seller_phone" },
    value: "+77071328393",
  },
  {
    key: "seller_account_number",
    locator: {
      aria: "Номер счета продавца [48]",
      name: "resource[seller_account_number]",
      id: "resource_seller_account_number",
    },
    value: "KZ21998CTB0001464743",
  },
  {
    key: "seller_bank",
    locator: {
      aria: "Банк продавца [47]",
      name: "resource[seller_bank]",
      id: "resource_seller_bank",
    },
    select: { value: "TSESKZKA", label: "TSESKZKA" },
  },

  // --- Employment ---
  {
    key: "client_workplace",
    locator: {
      id: "resource_client_workplace",
      name: "resource[client_workplace]",
      aria: "Место работы",
    },
    value: "Мого",
  },
  {
    key: "client_employment_type",
    locator: { id: "resource_client_employment_type", name: "resource[client_employment_type]" },
    select: { value: "employee" },
  },
  {
    key: "client_education_type",
    locator: { id: "resource_client_education_type", name: "resource[client_education_type]" },
    select: { value: "higher" },
  },
  {
    key: "client_work_position",
    locator: { id: "resource_client_work_position", name: "resource[client_work_position]" },
    select: { label: "Office worker", pickAny: true },
  },
  {
    key: "company_id",
    locator: { id: "resource_company_id", name: "resource[company_id]" },
    select: { label: "Алматы - на Толе би" },
  },
  {
    key: "agreement_bank_id",
    locator: { id: "resource_agreement_bank_id", name: "resource[agreement_bank_id]" },
    select: { label: "АО Народный Банк Казахстана" },
  },

  // --- Vehicle ---
  {
    key: "vehicle_make",
    locator: { id: "resource_vehicle_make", name: "resource[vehicle_make]", aria: "Марка авто [24]" },
    combo: { value: () => SELECTED_VEHICLE[0] },
  },
  {
    key: "vehicle_model",
    locator: { id: "resource_vehicle_model", name: "resource[vehicle_model]", aria: "Модель [25]" },
    combo: { value: () => SELECTED_VEHICLE[1] },
    waitBeforeMs: 800,
  },
  {
    key: "vehicle_manufacturing_year",
    locator: {
      id: "resource_vehicle_manufacturing_year",
      name: "resource[vehicle_manufacturing_year]",
      aria: "Год выпуска",
    },
    value: () => String(2014 + Math.floor(Math.random() * 9)),
  },
  {
    key: "vehicle_vin",
    locator: { id: "resource_vehicle_vin", name: "resource[vehicle_vin]", aria: "VIN" },
    value: () => randomKzVin(),
  },
  {
    key: "vehicle_no",
    locator: {
      id: "resource_vehicle_no",
      name: "resource[vehicle_no]",
      aria: "Гос. номер",
      label: "номер автомобиля",
    },
    value: () => randomVehiclePlate(),
  },
  {
    key: "vehicle_sales_price",
    locator: {
      id: "resource_vehicle_sales_price",
      name: "resource[vehicle_sales_price]",
      aria: "Цена продажи",
    },
    value: "5000000",
  },
  {
    key: "vehicle_mileage",
    locator: { id: "resource_vehicle_mileage", name: "resource[vehicle_mileage]", aria: "Пробег" },
    value: "50000",
  },
  {
    key: "vehicle_engine_capacity",
    locator: {
      id: "resource_vehicle_engine_capacity",
      name: "resource[vehicle_engine_capacity]",
      aria: "Объем двигателя",
    },
    value: "2.0",
  },
  {
    key: "vehicle_self_mass",
    locator: {
      id: "resource_vehicle_self_mass",
      name: "resource[vehicle_self_mass]",
      aria: "Масса",
    },
    value: "1500",
  },
  {
    key: "vehicle_technical_certificate_no",
    locator: {
      id: "resource_vehicle_technical_certificate_no",
      name: "resource[vehicle_technical_certificate_no]",
      aria: "Тех. паспорт",
    },
    value: () => randomTechCertNo(),
  },
  {
    key: "vehicle_technical_certificate_no_new",
    locator: {
      id: "resource_vehicle_technical_certificate_no_new",
      name: "resource[vehicle_technical_certificate_no_new]",
      aria: "Техпаспорт после перерегистрации",
    },
    value: () => randomTechCertNo(),
  },
  {
    key: "vehicle_no_new",
    locator: {
      id: "resource_vehicle_no_new",
      name: "resource[vehicle_no_new]",
      aria: "Госномер после перерегистрации [60c]",
    },
    value: () => randomVehiclePlate(),
  },
  {
    key: "vehicle_technical_certificate_issued_at",
    locator: {
      id: "resource_vehicle_technical_certificate_issued_at",
      name: "resource[vehicle_technical_certificate_issued_at]",
      aria: "Дата получения техпаспорта",
    },
    value: () => formatDate(TODAY),
    isDate: true,
  },
  {
    key: "vehicle_engine_no",
    locator: {
      id: "resource_vehicle_engine_no",
      name: "resource[vehicle_engine_no]",
      aria: "Номер двигателя",
    },
    value: () => {
      const a = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
      let s = "";
      for (let i = 0; i < 10; i++) s += a[Math.floor(Math.random() * a.length)];
      return s;
    },
  },
  {
    key: "vehicle_fuel_type",
    locator: {
      id: "resource_vehicle_fuel_type",
      name: "resource[vehicle_fuel_type]",
    },
    select: { label: "Бензин" },
  },
  {
    key: "vehicle_body_type",
    locator: {
      id: "resource_vehicle_body_type",
      name: "resource[vehicle_body_type]",
    },
    select: { label: "Седан" },
  },
  {
    key: "vehicle_gear_box_type",
    locator: {
      id: "resource_vehicle_gear_box_type",
      name: "resource[vehicle_gear_box_type]",
    },
    select: { label: "автоматическая" },
  },
  {
    key: "vehicle_color",
    locator: {
      id: "resource_vehicle_color",
      name: "resource[vehicle_color]",
      aria: "Цвет автомобиля [28]",
    },
    value: () =>
      randPick(["Чёрный", "Белый", "Серебристый", "Серый", "Синий", "Красный"]),
  },
  {
    key: "client_car_value",
    locator: {
      id: "resource_client_car_value",
      name: "resource[client_car_value]",
      aria: "Стоимость авто",
    },
    value: "5000000",
  },

  // --- Insurance / disbursement ---
  {
    key: "money_transfer_date",
    locator: {
      id: "resource_money_transfer_date",
      name: "resource[money_transfer_date]",
      aria: "Дата Денежного перевода",
    },
    value: () => formatDate(TODAY),
    isDate: true,
  },
];

const CHECKBOXES = [
  "Адрес совпадает с пропиской",
  "Водитель это клиент",
  "Add premium to principal",
  "Apply insurance",
  "Первоначальный взнос будет переведен напрямую продавцу",
];

// ---------- runner ----------

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitForSelectOption(el, target, timeoutMs) {
  const matches = (opt) =>
    opt.value === target ||
    opt.textContent.trim() === target ||
    opt.textContent.includes(target);

  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if ([...el.options].some(matches)) return true;
    await sleep(150);
  }
  return false;
}

// Searchable combobox (Chosen / Select2 / Selectize / Tom Select / custom):
// hidden <select> + a visible widget.
//
// In MAIN world with page jQuery we try the simple path first: if the
// hidden <select> already has a matching <option> (Chosen and Select2
// preload all options), set its value and trigger jQuery events so the
// widget refreshes its UI and any cascading model-load fires.
//
// Fallback: open the visible widget, type into the search input, click the
// matching option (for AJAX-only autocompletes).
async function fillSearchableCombo(def, value) {
  const hidden = def.locator.id ? document.getElementById(def.locator.id) : null;
  const $ = window.jQuery || window.$;

  // --- Strategy 1: hidden <select> already has the option preloaded ---
  if (hidden && hidden.tagName === "SELECT") {
    const target = String(value).toLowerCase();
    const opt = [...hidden.options].find((o) =>
      o.textContent.trim().toLowerCase().includes(target),
    );
    if (opt) {
      if ($) {
        $(hidden).val(opt.value).trigger("change").trigger("chosen:updated");
      } else {
        hidden.value = opt.value;
        hidden.dispatchEvent(new Event("change", { bubbles: true }));
        hidden.dispatchEvent(new CustomEvent("chosen:updated", { bubbles: true }));
      }
      return "filled";
    }
  }

  // --- Strategy 2: open widget, type, click matching option ---

  // Find the visible widget. Most libs put a sibling div with a recognizable
  // class right after the hidden <select>.
  const widgetSelectors = [
    ".chzn-container", ".chosen-container",
    ".select2-container",
    ".selectize-control", ".ts-control",
  ];
  let widget = null;
  if (hidden) {
    let sib = hidden.nextElementSibling;
    while (sib && !widget) {
      if (widgetSelectors.some((s) => sib.matches?.(s))) widget = sib;
      sib = sib?.nextElementSibling;
    }
    if (!widget && hidden.parentElement) {
      widget = hidden.parentElement.querySelector(widgetSelectors.join(","));
    }
  }
  // Fallback: any [role="combobox"] with matching aria-label.
  if (!widget && def.locator.aria) {
    for (const el of document.querySelectorAll('[role="combobox"]')) {
      if ((el.getAttribute("aria-label") || "").includes(def.locator.aria)) {
        widget = el;
        break;
      }
    }
  }
  if (!widget) return "missing";

  widget.scrollIntoView({ block: "center" });
  const trigger =
    widget.querySelector(".chzn-single, .select2-selection, .selectize-input, .ts-control") ||
    widget;
  trigger.click();
  await sleep(300);

  // Find the visible search input that just appeared.
  const searchSelectors = [
    ".chzn-search input", ".chzn-drop input",
    ".select2-search__field", ".select2-search input",
    ".selectize-input input", ".ts-control input",
    'input[role="searchbox"]',
  ];
  let search = null;
  for (const sel of searchSelectors) {
    for (const c of document.querySelectorAll(sel)) {
      if (c.offsetParent !== null && !c.disabled) { search = c; break; }
    }
    if (search) break;
  }

  if (search) {
    search.focus();
    search.value = value;
    search.dispatchEvent(new Event("input", { bubbles: true }));
    search.dispatchEvent(new KeyboardEvent("keyup", { key: "a", bubbles: true }));
  }

  // Wait for matching option (AJAX may take a moment) and click it.
  const optionSelectors = [
    ".chzn-results .active-result",
    ".select2-results__option",
    ".selectize-dropdown .option",
    '[role="option"]',
  ];
  const target = String(value).toLowerCase();
  const start = Date.now();
  while (Date.now() - start < 4000) {
    for (const sel of optionSelectors) {
      const opts = [...document.querySelectorAll(sel)].filter(
        (o) => o.offsetParent !== null,
      );
      const match = opts.find((o) =>
        o.textContent.trim().toLowerCase().includes(target),
      );
      if (match) {
        match.click();
        return "filled";
      }
    }
    await sleep(150);
  }
  return "select_no_option";
}

async function processField(def) {
  if (def.waitBeforeMs) await sleep(def.waitBeforeMs);

  if (def.combo) {
    const value = typeof def.combo.value === "function" ? def.combo.value() : def.combo.value;
    // Combo skip-if-filled check: hidden <select> with a non-empty value.
    const hidden = def.locator.id ? document.getElementById(def.locator.id) : null;
    if (hidden && hidden.value && !def.force) return "skipped";
    return await fillSearchableCombo(def, value);
  }

  const el = findField(def.locator);
  if (!el) return "missing";
  if (!isEmpty(el) && !def.force) return "skipped";

  if (def.select) {
    if (def.waitForOptionMs) {
      const target = def.select.label ?? def.select.value;
      await waitForSelectOption(el, String(target), def.waitForOptionMs);
    }
    const ok = setSelect(el, def.select);
    return ok ? "filled" : "select_no_option";
  }

  const value = typeof def.value === "function" ? def.value() : def.value;
  if (def.isDate) {
    setDate(el, value);
  } else if (def.force) {
    setTypedValue(el, value);
  } else {
    setText(el, value);
  }
  return "filled";
}

function findSaveButton() {
  return (
    document.querySelector('button[type="submit"][data-type="ok"]') ||
    [...document.querySelectorAll("button")].find(
      (b) => b.getAttribute("title") === "Save" || b.textContent.trim() === "Save",
    ) ||
    null
  );
}

function clickSaveButton() {
  const btn = findSaveButton();
  if (!btn) {
    console.log("[jetfin-autofill] Save button: not found, not clicked");
    return;
  }
  btn.click();
  console.log("[jetfin-autofill] Save button: clicked");
}

function processCheckbox(text) {
  const el = findCheckboxByLabel(text);
  if (!el) return "missing";
  if (el.checked) return "skipped";
  setCheckbox(el, true);
  return "filled";
}

// "Водитель это клиент" fills client_driver_name/client_driver_identification_no
// via the page's own JS when clicked. If they're already filled — by an
// operator or synced from another system — clicking would overwrite them,
// so the click is skipped instead. Missing element = treated as not filled.
function isDriverDataFilled() {
  const nameEl = findField({
    id: "resource_client_driver_name",
    name: "resource[client_driver_name]",
  });
  const iinEl = findField({
    id: "resource_client_driver_identification_no",
    name: "resource[client_driver_identification_no]",
  });

  if (!nameEl || !iinEl) {
    console.log(
      `[jetfin-autofill] driver fields 147/148: element not found ` +
        `(name=${nameEl ? "found" : "MISSING"}, iin=${iinEl ? "found" : "MISSING"}) → treated as not filled`,
    );
    return false;
  }

  // Inputmask on the ИИН field can leave placeholder artifacts in .value on
  // an empty field, so isEmpty() alone isn't reliable there — require
  // exactly 12 digits after stripping non-digits.
  const nameFilled = !isEmpty(nameEl);
  const iinFilled = /^\d{12}$/.test(iinEl.value.replace(/\D/g, ""));

  console.log(
    `[jetfin-autofill] driver fields 147/148: name=${nameFilled ? "filled" : "empty"}, ` +
      `iin=${iinFilled ? "filled" : "empty"}`,
  );

  return nameFilled && iinFilled;
}

async function waitForDriverDataFilled(timeoutMs) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (isDriverDataFilled()) return true;
    await sleep(150);
  }
  return false;
}

async function autofill() {
  const stats = { filled: 0, skipped: 0, missing: 0, select_no_option: 0 };
  const missing = [];
  const diagnostics = [];

  for (const def of FIELDS) {
    const r = await processField(def);
    stats[r]++;
    if (r === "missing" || r === "select_no_option") {
      missing.push(`${def.key}:${r}`);
      if (r === "missing") diagnostics.push({ key: def.key, hint: diagnoseMissing(def) });
    }
  }

  for (const text of CHECKBOXES) {
    if (text === "Водитель это клиент") {
      if (isDriverDataFilled()) {
        console.log(
          '[jetfin-autofill] checkbox "Водитель это клиент": SKIP click — driver fields 147/148 already filled',
        );
        stats.skipped++;
        continue;
      }
      console.log(
        '[jetfin-autofill] checkbox "Водитель это клиент": CLICK — driver fields 147/148 not fully filled',
      );
      const r = processCheckbox(text);
      stats[r]++;
      if (r === "missing") missing.push(`checkbox "${text}":missing`);
      if (r === "filled") {
        const ok = await waitForDriverDataFilled(5000);
        console.log(
          `[jetfin-autofill] driver fields 147/148: ${ok ? "confirmed filled" : "TIMEOUT waiting for fill"} after checkbox click`,
        );
      }
      continue;
    }
    const r = processCheckbox(text);
    stats[r]++;
    if (r === "missing") missing.push(`checkbox "${text}":missing`);
  }

  // Best-effort fill for any remaining empty [required] fields.
  document
    .querySelectorAll("input[required], select[required], textarea[required]")
    .forEach((el) => {
      if (!isEmpty(el)) return;
      if (el.tagName === "SELECT") {
        const opt = [...el.options].find((o) => o.value && !o.disabled);
        if (opt) {
          el.value = opt.value;
          fireEvents(el);
        }
        return;
      }
      const type = (el.getAttribute("type") || "text").toLowerCase();
      if (type === "checkbox" || type === "radio") return;
      const fallback = {
        email: `test${randAlphaLower(6)}@gmail.com`,
        tel: "707" + randDigits(7),
        number: "1",
        date: formatDate(YESTERDAY),
      }[type];
      setText(el, fallback ?? "test");
    });

  console.log(
    `[jetfin-autofill] filled=${stats.filled} skipped=${stats.skipped} ` +
      `missing=${stats.missing} select_no_option=${stats.select_no_option}`,
  );
  if (missing.length) console.log("[jetfin-autofill] not handled:", missing);
  if (diagnostics.length) {
    console.groupCollapsed("[jetfin-autofill] diagnostics for missing fields");
    for (const d of diagnostics) console.log(d.key, "→", d.hint);
    console.groupEnd();
  }

  clickSaveButton();
}

autofill();

})();
