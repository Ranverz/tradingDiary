const statusEl = document.getElementById("status");
const tokenInput = document.getElementById("token-input");
const tokenSave = document.getElementById("token-save");
const accountSelect = document.getElementById("account-select");
const accountRefresh = document.getElementById("account-refresh");
const listEl = document.getElementById("transfer-list");
const inEl = document.getElementById("metric-in");
const outEl = document.getElementById("metric-out");
const diffEl = document.getElementById("metric-diff");

let activeToken = "";
let activeAccount = "";

function formatMoney(value) {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return new Intl.NumberFormat("ru-RU", {
    style: "currency",
    currency: "RUB",
    maximumFractionDigits: 2,
  }).format(value);
}

function formatDate(iso) {
  const date = new Date(iso);
  return date.toLocaleString("ru-RU", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

async function loadAccounts() {
  if (!activeToken) {
    statusEl.textContent = "Сначала введите токен";
    return;
  }
  statusEl.textContent = "Запрашиваем счета...";
  const res = await fetch("/trading/api/accounts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token: activeToken }),
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.detail || "Ошибка API");
  }
  const data = await res.json();
  const accounts = data.accounts || [];
  accountSelect.innerHTML = "<option value=\"\">Счет (авто)</option>";
  accounts.forEach((acc) => {
    const opt = document.createElement("option");
    opt.value = acc.id;
    const label = acc.name || acc.title || acc.id;
    opt.textContent = label;
    accountSelect.appendChild(opt);
  });
  statusEl.textContent = accounts.length ? "Счета загружены" : "Счета не найдены";
}

async function loadTransfers() {
  if (!activeToken) {
    statusEl.textContent = "Введите токен, чтобы загрузить данные";
    return;
  }
  statusEl.textContent = "Загружаем переводы...";
  const res = await fetch("/trading/api/transfers", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token: activeToken, account_id: activeAccount || undefined }),
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.detail || "Ошибка API");
  }
  const data = await res.json();
  inEl.textContent = formatMoney(data.total_in || 0);
  outEl.textContent = formatMoney(data.total_out || 0);
  diffEl.textContent = formatMoney(data.diff || 0);

  listEl.innerHTML = "";
  if (!data.items || !data.items.length) {
    const empty = document.createElement("div");
    empty.className = "deal-empty";
    empty.textContent = "Переводов нет.";
    listEl.appendChild(empty);
    statusEl.textContent = "Данные актуальны";
    return;
  }

  data.items.forEach((item) => {
    const row = document.createElement("div");
    row.className = "deals-row deal-item";
    const amountClass = item.amount >= 0 ? "positive" : "negative";
    row.innerHTML = `
      <div>${formatDate(item.date)}</div>
      <div>${item.type}</div>
      <div class="deal-pnl ${amountClass}">${formatMoney(item.amount)}</div>
    `;
    listEl.appendChild(row);
  });
  statusEl.textContent = "Данные актуальны";
}

accountSelect.addEventListener("change", () => {
  activeAccount = accountSelect.value;
  loadTransfers().catch((err) => {
    statusEl.textContent = `Ошибка: ${err.message}`;
  });
});

accountRefresh.addEventListener("click", () => {
  loadAccounts().catch((err) => {
    statusEl.textContent = `Ошибка: ${err.message}`;
  });
});

tokenSave.addEventListener("click", () => {
  const value = tokenInput.value.trim();
  if (!value) {
    statusEl.textContent = "Токен пустой";
    return;
  }
  localStorage.setItem("invest_token", value);
  activeToken = value;
  loadTransfers().catch((err) => {
    statusEl.textContent = `Ошибка: ${err.message}`;
  });
  loadAccounts().catch((err) => {
    statusEl.textContent = `Ошибка: ${err.message}`;
  });
});

const savedToken = localStorage.getItem("invest_token");
if (savedToken) {
  tokenInput.value = savedToken;
  activeToken = savedToken;
  loadTransfers().catch((err) => {
    statusEl.textContent = `Ошибка: ${err.message}`;
  });
  loadAccounts().catch((err) => {
    statusEl.textContent = `Ошибка: ${err.message}`;
  });
}
