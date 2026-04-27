const button = document.getElementById("fill");
const statusEl = document.getElementById("status");

function setStatus(text, isError = false) {
  statusEl.textContent = text;
  statusEl.style.color = isError ? "#b91c1c" : "#15803d";
}

button.addEventListener("click", async () => {
  setStatus("");
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

  if (!tab?.id) {
    setStatus("Нет активной вкладки", true);
    return;
  }
  if (/^(chrome|edge|about|chrome-extension):/.test(tab.url || "")) {
    setStatus("Не работает на системных страницах браузера", true);
    return;
  }

  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["content.js"],
      // Run in the page's MAIN world so we share globals with the page
      // (jQuery, Chosen, Select2 APIs) and our value-sets go through any
      // setters the page has overridden on input/select prototypes —
      // required for masked-input fields and searchable comboboxes.
      world: "MAIN",
    });
    setStatus("Готово. Смотри Console на странице.");
    setTimeout(() => window.close(), 600);
  } catch (e) {
    setStatus(`Ошибка: ${e.message}`, true);
    console.error(e);
  }
});
