const statusEl = document.getElementById("status");
const statusText = document.getElementById("status-text");
const spinner = document.getElementById("spinner");
const profitEl = document.getElementById("metric-profit");
const turnoverEl = document.getElementById("metric-turnover");
const commissionEl = document.getElementById("metric-commission");
const dealListEl = document.getElementById("deal-list");
const dealSearch = document.getElementById("deal-search");
const tokenInput = document.getElementById("token-input");
const tokenSave = document.getElementById("token-save");
const accountSelect = document.getElementById("account-select");
const accountRefresh = document.getElementById("account-refresh");
const rangeButtons = document.querySelectorAll(".range-btn");
const metricButtons = document.querySelectorAll(".metric-btn");
const dateFromInput = document.getElementById("date-from");
const dateToInput = document.getElementById("date-to");
const dateApply = document.getElementById("date-apply");
const tabButtons = document.querySelectorAll(".tab-btn");
const tabPanels = document.querySelectorAll(".tab-panel");
const transferInEl = document.getElementById("transfer-in");
const transferOutEl = document.getElementById("transfer-out");
const transferDiffEl = document.getElementById("transfer-diff");
const transferListEl = document.getElementById("transfer-list");
const riskDailyLoss = document.getElementById("risk-daily-loss");
const riskMaxTrades = document.getElementById("risk-max-trades");
const riskSave = document.getElementById("risk-save");
const signalLog = document.getElementById("signal-log");
const signalTest = document.getElementById("signal-test");
const tradeToken = document.getElementById("trade-token");
const tradeTickers = document.getElementById("trade-tickers");
const tradeOrderType = document.getElementById("trade-order-type");
const tradeTimeFrom = document.getElementById("trade-time-from");
const tradeTimeTo = document.getElementById("trade-time-to");
const tradeModel = document.getElementById("trade-model");
const tradeAck = document.getElementById("trade-ack");
const tradeSave = document.getElementById("trade-save");
const tradeStart = document.getElementById("trade-start");
const tradeStop = document.getElementById("trade-stop");
const tradeStatus = document.getElementById("trade-status");
const sandboxToken = document.getElementById("sandbox-token");
const sandboxAccount = document.getElementById("sandbox-account");
const sandboxAccountsBtn = document.getElementById("sandbox-accounts");
const sandboxOpenBtn = document.getElementById("sandbox-open");
const sandboxPayinBtn = document.getElementById("sandbox-payin");
const sandboxRunBtn = document.getElementById("sandbox-run");
const sandboxChartEl = document.getElementById("sandbox-chart");
const sandboxStatus = document.getElementById("sandbox-status");
const sandboxTicker = document.getElementById("sandbox-ticker");
const sandboxInterval = document.getElementById("sandbox-interval");
const sandboxFrom = document.getElementById("sandbox-from");
const sandboxTo = document.getElementById("sandbox-to");
const sandboxModel = document.getElementById("sandbox-model");
const sandboxAlert = document.getElementById("sandbox-alert");
const sandboxPositionSize = document.getElementById("sandbox-position-size");
const sandboxUseLiveData = document.getElementById("sandbox-use-live-data");
const modal = document.getElementById("deal-modal");
const modalTitle = document.getElementById("modal-title");
const modalSubtitle = document.getElementById("modal-subtitle");
const tradeList = document.getElementById("trade-list");
const modalClose = document.getElementById("modal-close");

let deals = [];
let activeToken = "";
let activeAccount = "";
let chartInstance = null;
let loadSeq = 0;
let currentControllers = [];
let chartMetric = "profit";
let lastSummary = null;
let allDeals = [];
let transfersLoaded = false;
let signalLogs = [];
let sandboxChart = null;

const STORAGE_KEYS = {
  liveToken: "invest_token",
  liveAccount: "invest_account_id",
  sandboxToken: "sandbox_token",
  sandboxAccount: "sandbox_account_id",
  risk: "risk_limits",
  signals: "signal_logs",
  trade: "trade_settings",
};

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

function formatDuration(seconds) {
  if (!seconds && seconds !== 0) return "—";
  const mins = Math.floor(seconds / 60);
  const hours = Math.floor(mins / 60);
  const days = Math.floor(hours / 24);
  if (days > 0) return `${days}d ${hours % 24}h`;
  if (hours > 0) return `${hours}h ${mins % 60}m`;
  return `${mins}m`;
}

function formatPercent(value) {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return `${value.toFixed(2)}%`;
}

function renderDeals(list) {
  dealListEl.innerHTML = "";
  if (!list.length) {
    const empty = document.createElement("div");
    empty.className = "deal-empty";
    empty.textContent = "Сделок нет или позиции ещё не закрыты.";
    dealListEl.appendChild(empty);
    return;
  }
  const grouped = list.reduce((acc, deal) => {
    const dayKey = deal.exit_time ? deal.exit_time.slice(0, 10) : deal.entry_time.slice(0, 10);
    acc[dayKey] = acc[dayKey] || [];
    acc[dayKey].push(deal);
    return acc;
  }, {});

  const dayEntries = Object.entries(grouped).sort((a, b) => b[0].localeCompare(a[0]));
  dayEntries.forEach(([dayKey, deals]) => {
    deals.sort((a, b) => b.entry_time.localeCompare(a.entry_time));
    const day = new Date(dayKey).toLocaleDateString("ru-RU", { dateStyle: "medium" });
    const dayRow = document.createElement("div");
    dayRow.className = "deals-row deal-day";
    const dayPnl = deals.reduce((sum, d) => sum + (d.pnl || 0), 0);
    const dayFee = deals.reduce((sum, d) => sum + (d.fee || 0), 0);
    dayRow.innerHTML = `
      <div>${day}</div>
      <div></div>
      <div></div>
      <div class="deal-pnl ${dayPnl >= 0 ? "positive" : "negative"}">${formatMoney(dayPnl)}</div>
      <div></div>
      <div>-${formatMoney(dayFee)}</div>
      <div></div>
      <div></div>
    `;
    dealListEl.appendChild(dayRow);

    deals.forEach((deal) => {
      const row = document.createElement("div");
      row.className = "deals-row deal-item";
      row.innerHTML = `
        <div>${formatDate(deal.entry_time)}</div>
        <div>${deal.instrument}</div>
        <div>${formatDuration(deal.duration_sec)}</div>
        <div class="deal-pnl ${deal.pnl >= 0 ? "positive" : "negative"}">${formatMoney(deal.pnl)}</div>
        <div>${formatPercent(deal.pnl_percent)}</div>
        <div>-${formatMoney(deal.fee)}</div>
        <div>${formatMoney(deal.turnover)}</div>
        <div class="deal-side">${deal.direction === "long" ? "Long" : "Short"}</div>
      `;
      row.addEventListener("click", () => openDeal(deal));
      dealListEl.appendChild(row);
    });
  });
}

function openDeal(deal) {
  modalTitle.textContent = `${deal.instrument} · ${deal.direction === "long" ? "лонг" : "шорт"}`;
  modalSubtitle.textContent = `${formatDate(deal.entry_time)} → ${formatDate(deal.exit_time)}`;
  tradeList.innerHTML = "";

  deal.trades.forEach((trade) => {
    const row = document.createElement("div");
    row.className = "trade-row";
    const side = trade.qty > 0 ? "Покупка" : "Продажа";
    row.innerHTML = `
      <div>${side} · ${Math.abs(trade.qty)} лотов</div>
      <div>${formatDate(trade.time)} · ${formatMoney(trade.price)} · Комиссия -${formatMoney(trade.fee)}</div>
    `;
    tradeList.appendChild(row);
  });

  modal.showModal();
}

modalClose.addEventListener("click", () => modal.close());

function updateMetrics(series) {
  if (!series.length) {
    profitEl.textContent = formatMoney(0);
    turnoverEl.textContent = formatMoney(0);
    commissionEl.textContent = formatMoney(0);
    return;
  }
  const last = series[series.length - 1];
  profitEl.textContent = formatMoney(last.net_profit ?? 0);
  turnoverEl.textContent = formatMoney(last.turnover ?? 0);
  commissionEl.textContent = formatMoney(last.commission ?? 0);
}

function buildChart(series, metric) {
  if (!series.length) {
    if (chartInstance) {
      chartInstance.destroy();
      chartInstance = null;
    }
    return;
  }
  const labels = series.map((row) => row.date);
  const dataMap = {
    profit: series.map((row) => row.net_profit),
    turnover: series.map((row) => row.turnover),
    commission: series.map((row) => row.commission),
  };
  const colors = {
    profit: { line: "#1f5c4c", fill: "rgba(31,92,76,0.12)" },
    turnover: { line: "#b56f3b", fill: "rgba(181,111,59,0.12)" },
    commission: { line: "#4c6a88", fill: "rgba(76,106,136,0.12)" },
  };
  const labelsMap = {
    profit: "Чистая прибыль",
    turnover: "Оборот",
    commission: "Комиссия",
  };
  const current = metric || "profit";

  const oldCanvas = document.getElementById("chart");
  const existing = Chart.getChart(oldCanvas);
  if (existing) {
    existing.destroy();
  }
  if (chartInstance) {
    chartInstance.destroy();
    chartInstance = null;
  }
  const newCanvas = oldCanvas.cloneNode(true);
  oldCanvas.replaceWith(newCanvas);
  chartInstance = new Chart(newCanvas, {
    type: "line",
    data: {
      labels,
      datasets: [
        {
          label: labelsMap[current],
          data: dataMap[current],
          borderColor: colors[current].line,
          backgroundColor: colors[current].fill,
          tension: 0.3,
          fill: true,
        },
      ],
    },
    options: {
      responsive: true,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (ctx) => {
              const value = ctx.parsed.y;
              const idx = ctx.dataIndex;
              const data = ctx.dataset.data;
              const prev = idx > 0 ? data[idx - 1] : 0;
              const delta = value - prev;
              return [
                `${ctx.dataset.label}: ${formatMoney(value)}`,
                `PnL за период: ${formatMoney(delta)}`,
              ];
            },
          },
        },
      },
      scales: {
        y: {
          ticks: {
            callback: (val) => formatMoney(val),
          },
        },
      },
    },
  });
}

function setStatus(text, loading = false) {
  statusText.textContent = text;
  if (loading) {
    spinner.classList.add("active");
  } else {
    spinner.classList.remove("active");
  }
}

function setSandboxAlert(text) {
  if (!sandboxAlert) return;
  if (!text) {
    sandboxAlert.classList.remove("active");
    sandboxAlert.textContent = "";
    return;
  }
  sandboxAlert.textContent = text;
  sandboxAlert.classList.add("active");
}

function computeSeries(dealsList, startDate, endDate) {
  const daily = new Map();
  dealsList.forEach((deal) => {
    const exitTime = new Date(deal.exit_time);
    if (startDate && exitTime < startDate) return;
    if (endDate && exitTime > endDate) return;
    const key = exitTime.toISOString().slice(0, 10);
    if (!daily.has(key)) {
      daily.set(key, { pnl: 0, turnover: 0, commission: 0 });
    }
    const row = daily.get(key);
    row.pnl += deal.pnl || 0;
    row.turnover += deal.turnover || 0;
    row.commission += deal.fee || 0;
  });
  const series = [];
  let profitTotal = 0;
  let turnoverTotal = 0;
  let commissionTotal = 0;
  Array.from(daily.keys())
    .sort()
    .forEach((day) => {
      const row = daily.get(day);
      profitTotal += row.pnl;
      turnoverTotal += row.turnover;
      commissionTotal += row.commission;
      series.push({
        date: day,
        net_profit: profitTotal,
        turnover: turnoverTotal,
        commission: commissionTotal,
      });
    });
  return { series };
}

function applyFilters() {
  const start = dateFromInput.value ? new Date(`${dateFromInput.value}T00:00:00`) : null;
  const end = dateToInput.value ? new Date(`${dateToInput.value}T23:59:59`) : null;
  lastSummary = computeSeries(allDeals, start, end);
  updateMetrics(lastSummary.series);
  buildChart(lastSummary.series, chartMetric);
  deals = allDeals.filter((deal) => {
    const exitTime = new Date(deal.exit_time);
    if (start && exitTime < start) return false;
    if (end && exitTime > end) return false;
    return true;
  });
  renderDeals(deals);
}

function renderSignalLog() {
  if (!signalLog) return;
  signalLog.innerHTML = "";
  if (!signalLogs.length) {
    const empty = document.createElement("div");
    empty.className = "deal-empty";
    empty.textContent = "Сигналы пока не записывались.";
    signalLog.appendChild(empty);
    return;
  }
  signalLogs.forEach((item) => {
    const row = document.createElement("div");
    row.className = "deals-row deal-item";
    row.innerHTML = `
      <div>${formatDate(item.time)}</div>
      <div>${item.model}</div>
      <div>${item.instrument}</div>
      <div>${item.action}</div>
      <div>${item.status}</div>
    `;
    signalLog.appendChild(row);
  });
}

function pushSignalLog(item) {
  signalLogs.unshift(item);
  localStorage.setItem(STORAGE_KEYS.signals, JSON.stringify(signalLogs.slice(0, 200)));
  renderSignalLog();
}

async function loadTransfers() {
  if (!activeToken) {
    setStatus("Введите токен, чтобы загрузить данные");
    return;
  }
  setStatus("Загружаем переводы...", true);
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
  transferInEl.textContent = formatMoney(data.total_in || 0);
  transferOutEl.textContent = formatMoney(data.total_out || 0);
  transferDiffEl.textContent = formatMoney(data.diff || 0);

  transferListEl.innerHTML = "";
  if (!data.items || !data.items.length) {
    const empty = document.createElement("div");
    empty.className = "deal-empty";
    empty.textContent = "Переводов нет.";
    transferListEl.appendChild(empty);
    setStatus("Данные актуальны", false);
    transfersLoaded = true;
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
    transferListEl.appendChild(row);
  });
  setStatus("Данные актуальны", false);
  transfersLoaded = true;
}

async function loadData() {
  try {
    const seq = ++loadSeq;
    currentControllers.forEach((c) => c.abort());
    currentControllers = [];

    if (!activeToken) {
      setStatus("Введите токен, чтобы загрузить данные");
      return;
    }
    setStatus("Загружаем сделки...", true);
    const dealsCtrl = new AbortController();
    currentControllers.push(dealsCtrl);
    const dealsRes = await fetch("/trading/api/deals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: activeToken, account_id: activeAccount || undefined }),
      signal: dealsCtrl.signal,
    });
    if (!dealsRes.ok) {
      const err = await dealsRes.json();
      throw new Error(err.detail || "Ошибка API");
    }
    const dealPayload = await dealsRes.json();
    if (seq !== loadSeq) return;
    allDeals = Array.isArray(dealPayload.deals) ? dealPayload.deals : [];
    applyFilters();
    setStatus("Данные актуальны", false);
  } catch (err) {
    if (err.name === "AbortError") return;
    setStatus(`Ошибка: ${err.message}`, false);
  }
}

async function loadAccounts() {
  if (!activeToken) {
    setStatus("Сначала введите токен");
    return;
  }
  setStatus("Запрашиваем счета...", true);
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
  const savedAccount = localStorage.getItem(STORAGE_KEYS.liveAccount);
  if (savedAccount && accounts.some((acc) => acc.id === savedAccount)) {
    accountSelect.value = savedAccount;
    activeAccount = savedAccount;
  }
  setStatus(accounts.length ? "Счета загружены" : "Счета не найдены", false);
}

dealSearch.addEventListener("input", (event) => {
  const value = event.target.value.toLowerCase();
  const filtered = deals.filter((deal) => deal.instrument.toLowerCase().includes(value));
  renderDeals(filtered);
});

tokenSave.addEventListener("click", () => {
  const value = tokenInput.value.trim();
  if (!value) {
    setStatus("Токен пустой", false);
    return;
  }
  localStorage.setItem(STORAGE_KEYS.liveToken, value);
  activeToken = value;
  loadData();
  loadAccounts().catch((err) => {
    setStatus(`Ошибка: ${err.message}`, false);
  });
});

const savedToken = localStorage.getItem(STORAGE_KEYS.liveToken);
if (savedToken) {
  tokenInput.value = savedToken;
  activeToken = savedToken;
  loadData();
  loadAccounts().catch((err) => {
    setStatus(`Ошибка: ${err.message}`, false);
  });
}

if (riskDailyLoss && riskMaxTrades) {
  const savedRisk = JSON.parse(localStorage.getItem(STORAGE_KEYS.risk) || "{}");
  if (savedRisk.daily_loss) riskDailyLoss.value = savedRisk.daily_loss;
  if (savedRisk.max_trades) riskMaxTrades.value = savedRisk.max_trades;
}

if (riskSave) {
  riskSave.addEventListener("click", () => {
    const payload = {
      daily_loss: riskDailyLoss.value.trim(),
      max_trades: riskMaxTrades.value.trim(),
    };
    localStorage.setItem(STORAGE_KEYS.risk, JSON.stringify(payload));
    setStatus("Лимиты сохранены", false);
  });
}

if (signalLog) {
  const savedLogs = JSON.parse(localStorage.getItem(STORAGE_KEYS.signals) || "[]");
  signalLogs = savedLogs;
  renderSignalLog();
}

if (tradeStatus) {
  loadTradeSettings();
  fetch("/trading/api/trade/status")
    .then((res) => res.json())
    .then((data) => {
      if (data.running) {
        tradeStart.disabled = true;
        tradeStop.disabled = false;
        setTradeStatus(
          `Боевой режим включен · PnL ${formatMoney(data.daily_pnl)} · Сделок ${data.daily_trades}`,
        );
      } else {
        tradeStart.disabled = false;
        tradeStop.disabled = true;
        setTradeStatus("Боевой режим выключен.");
      }
    })
    .catch(() => {
      setTradeStatus("Боевой режим выключен.");
    });
}

function readTradeSettings() {
  return {
    token: tradeToken?.value.trim() || "",
    tickers: (tradeTickers?.value || "")
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean),
    order_type: tradeOrderType?.value || "market",
    time_from: tradeTimeFrom?.value.trim() || "",
    time_to: tradeTimeTo?.value.trim() || "",
    model: tradeModel?.value || "rsi_stoch",
  };
}

function saveTradeSettings() {
  const payload = readTradeSettings();
  localStorage.setItem(STORAGE_KEYS.trade, JSON.stringify(payload));
}

function loadTradeSettings() {
  const saved = JSON.parse(localStorage.getItem(STORAGE_KEYS.trade) || "{}");
  if (tradeToken) tradeToken.value = saved.token || "";
  if (tradeTickers) tradeTickers.value = (saved.tickers || []).join(", ");
  if (tradeOrderType) tradeOrderType.value = saved.order_type || "market";
  if (tradeTimeFrom) tradeTimeFrom.value = saved.time_from || "";
  if (tradeTimeTo) tradeTimeTo.value = saved.time_to || "";
  if (tradeModel) tradeModel.value = saved.model || "rsi_stoch";
}

function setTradeStatus(text) {
  if (tradeStatus) tradeStatus.textContent = text;
}

function validateTradeSettings() {
  const payload = readTradeSettings();
  if (!payload.token) return "Укажите боевой токен.";
  if (!payload.tickers.length) return "Укажите хотя бы один тикер.";
  if (!payload.time_from || !payload.time_to) return "Укажите окно торговли (время).";
  if (!tradeAck?.checked) return "Подтвердите запуск (чекбокс).";
  return null;
}

if (tradeSave) {
  tradeSave.addEventListener("click", () => {
    saveTradeSettings();
    setTradeStatus("Настройки сохранены.");
  });
}

if (tradeStart) {
  tradeStart.addEventListener("click", () => {
    const err = validateTradeSettings();
    if (err) {
      setTradeStatus(err);
      return;
    }
    saveTradeSettings();
    const payload = readTradeSettings();
    payload.account_id = activeAccount || "";
    payload.position_size = toNumber(document.getElementById("position-size")?.value);
    payload.daily_loss = toNumber(riskDailyLoss?.value);
    payload.max_trades = Number(riskMaxTrades?.value || 0);
    fetch("/trading/api/trade/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    })
      .then(async (res) => {
        if (!res.ok) {
          const err = await res.json();
          throw new Error(err.detail || "Ошибка запуска");
        }
        tradeStart.disabled = true;
        tradeStop.disabled = false;
        setTradeStatus("Боевой режим включен.");
      })
      .catch((e) => {
        setTradeStatus(`Ошибка: ${e.message}`);
      });
  });
}

if (tradeStop) {
  tradeStop.addEventListener("click", () => {
    fetch("/trading/api/trade/stop", { method: "POST" })
      .then(() => {
        tradeStart.disabled = false;
        tradeStop.disabled = true;
        setTradeStatus("Боевой режим выключен.");
      })
      .catch((e) => setTradeStatus(`Ошибка: ${e.message}`));
  });
}

if (signalTest) {
  signalTest.addEventListener("click", () => {
    const now = new Date().toISOString();
    const models = ["RSI + Стохастик", "Робот в стакане", "ML‑модель"];
    const actions = ["BUY", "SELL"];
    pushSignalLog({
      time: now,
      model: models[Math.floor(Math.random() * models.length)],
      instrument: "TEST",
      action: actions[Math.floor(Math.random() * actions.length)],
      status: "simulated",
    });
    setStatus("Тестовый сигнал записан", false);
  });
}

function buildSandboxChart(series) {
  if (!sandboxChartEl) return;
  if (!series || !series.length) {
    if (sandboxChart) {
      sandboxChart.destroy();
      sandboxChart = null;
    }
    return;
  }
  const labels = series.map((row) => row.date);
  const profit = series.map((row) => row.net_profit);
  const existing = Chart.getChart(sandboxChartEl);
  if (existing) existing.destroy();
  if (sandboxChart) {
    sandboxChart.destroy();
    sandboxChart = null;
  }
  sandboxChart = new Chart(sandboxChartEl, {
    type: "line",
    data: {
      labels,
      datasets: [
        {
          label: "Equity (PnL, ₽)",
          data: profit,
          borderColor: "#1f5c4c",
          backgroundColor: "rgba(31,92,76,0.12)",
          tension: 0.3,
          fill: true,
        },
      ],
    },
    options: {
      responsive: true,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (ctx) => `Equity: ${formatMoney(ctx.parsed.y)}`,
          },
        },
      },
      scales: {
        y: {
          ticks: { callback: (val) => formatMoney(val) },
        },
      },
    },
  });
}

function toNumber(value) {
  return Number(String(value || "0").replace(/\s/g, "").replace(",", "."));
}

function toUtcIso(dateStr, endOfDay = false) {
  if (!dateStr) return null;
  return `${dateStr}T${endOfDay ? "23:59:59" : "00:00:00"}+00:00`;
}

function calcRSI(closes, period = 14) {
  const rsi = Array(closes.length).fill(null);
  let gains = 0;
  let losses = 0;
  for (let i = 1; i <= period; i += 1) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }
  let avgGain = gains / period;
  let avgLoss = losses / period;
  rsi[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  for (let i = period + 1; i < closes.length; i += 1) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    rsi[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return rsi;
}

function calcStochK(highs, lows, closes, period = 14) {
  const k = Array(closes.length).fill(null);
  for (let i = period - 1; i < closes.length; i += 1) {
    let lowest = Infinity;
    let highest = -Infinity;
    for (let j = i - period + 1; j <= i; j += 1) {
      lowest = Math.min(lowest, lows[j]);
      highest = Math.max(highest, highs[j]);
    }
    const denom = highest - lowest;
    k[i] = denom === 0 ? 50 : ((closes[i] - lowest) / denom) * 100;
  }
  return k;
}

function runRsiStochModel(candles, positionSize) {
  const closes = candles.map((c) => c.close);
  const highs = candles.map((c) => c.high);
  const lows = candles.map((c) => c.low);
  const rsi = calcRSI(closes);
  const stoch = calcStochK(highs, lows, closes);

  let position = 0;
  let entryPrice = 0;
  let equity = 0;
  const equitySeries = [];
  const signals = [];

  candles.forEach((c, i) => {
    if (rsi[i] == null || stoch[i] == null) return;
    const overbought = rsi[i] > 70 && stoch[i] > 80;
    const oversold = rsi[i] < 30 && stoch[i] < 20;

    if (position === 0) {
      if (oversold) {
        position = positionSize / c.close;
        entryPrice = c.close;
        signals.push({ time: c.time, action: "BUY", model: "RSI + Стохастик" });
      } else if (overbought) {
        position = -(positionSize / c.close);
        entryPrice = c.close;
        signals.push({ time: c.time, action: "SELL", model: "RSI + Стохастик" });
      }
    } else if (position > 0 && overbought) {
      const pnl = (c.close - entryPrice) * position;
      equity += pnl;
      position = 0;
      entryPrice = 0;
      signals.push({ time: c.time, action: "EXIT", model: "RSI + Стохастик" });
    } else if (position < 0 && oversold) {
      const pnl = (entryPrice - c.close) * Math.abs(position);
      equity += pnl;
      position = 0;
      entryPrice = 0;
      signals.push({ time: c.time, action: "EXIT", model: "RSI + Стохастик" });
    }

    const currentPnl =
      position === 0
        ? 0
        : position > 0
        ? (c.close - entryPrice) * position
        : (entryPrice - c.close) * Math.abs(position);

    equitySeries.push({ date: c.time.slice(0, 10), net_profit: equity + currentPnl });
  });

  return { equitySeries, signals };
}

async function runSandboxBacktest() {
  const token = sandboxToken.value.trim();
  const liveToken = tokenInput.value.trim();
  const ticker = sandboxTicker.value.trim();
  const interval = sandboxInterval.value;
  const dateFrom = sandboxFrom.value;
  const dateTo = sandboxTo.value;
  const model = sandboxModel.value;
  const positionSize = toNumber(sandboxPositionSize?.value);

  if (!token || !ticker || !dateFrom || !dateTo || !interval) {
    setSandboxAlert("Заполните токен, тикер и диапазон дат.");
    return;
  }
  if (!positionSize || Number.isNaN(positionSize)) {
    setSandboxAlert("Укажите размер позиции в песочнице — он нужен для расчета PnL в прогоне.");
    return;
  }
  if (model !== "rsi_stoch") {
    setSandboxAlert("Для выбранной модели прогон пока недоступен.");
    return;
  }

  const todayStr = new Date().toISOString().slice(0, 10);
  const safeTo = dateTo > todayStr ? todayStr : dateTo;
  if (dateFrom > safeTo) {
    setSandboxAlert("Дата «От» не может быть позже даты «До».");
    return;
  }

  setSandboxAlert("");
  setStatus("Загружаем свечи...", true);
  const dataToken = sandboxUseLiveData?.checked ? liveToken : token;
  if (!dataToken) {
    setSandboxAlert("Нужен токен для рыночных данных (боевой или sandbox).");
    return;
  }
  const instrumentRes = await fetch("/trading/api/market/instrument", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token: dataToken, ticker }),
  });
  if (!instrumentRes.ok) {
    const err = await instrumentRes.json();
    throw new Error(err.detail || "Ошибка API");
  }
  const instrument = await instrumentRes.json();
  if (sandboxStatus) {
    sandboxStatus.textContent = `Инструмент: ${instrument.ticker || ticker.toUpperCase()} · UID: ${instrument.uid}`;
  }
  const candlesRes = await fetch("/trading/api/market/candles", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      token: dataToken,
      instrument_id: instrument.uid,
      interval,
      date_from: toUtcIso(dateFrom, false),
      date_to: toUtcIso(safeTo, true),
    }),
  });
  if (!candlesRes.ok) {
    const err = await candlesRes.json();
    throw new Error(err.detail || "Ошибка API");
  }
  const candlePayload = await candlesRes.json();
  let candles = (candlePayload.candles || []).map((c) => ({
    time: c.time || c.timestamp,
    open: toNumber((c.open || {}).units) + toNumber((c.open || {}).nano) / 1e9,
    high: toNumber((c.high || {}).units) + toNumber((c.high || {}).nano) / 1e9,
    low: toNumber((c.low || {}).units) + toNumber((c.low || {}).nano) / 1e9,
    close: toNumber((c.close || {}).units) + toNumber((c.close || {}).nano) / 1e9,
    volume: c.volume || 0,
  }));

  if (!candles.length && interval !== "CANDLE_INTERVAL_DAY") {
    const fallbackRes = await fetch("/trading/api/market/candles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        token: dataToken,
        instrument_id: instrument.uid,
        interval: "CANDLE_INTERVAL_DAY",
        date_from: toUtcIso(dateFrom, false),
        date_to: toUtcIso(safeTo, true),
      }),
    });
    if (fallbackRes.ok) {
      const fbPayload = await fallbackRes.json();
      candles = (fbPayload.candles || []).map((c) => ({
        time: c.time || c.timestamp,
        open: toNumber((c.open || {}).units) + toNumber((c.open || {}).nano) / 1e9,
        high: toNumber((c.high || {}).units) + toNumber((c.high || {}).nano) / 1e9,
        low: toNumber((c.low || {}).units) + toNumber((c.low || {}).nano) / 1e9,
        close: toNumber((c.close || {}).units) + toNumber((c.close || {}).nano) / 1e9,
        volume: c.volume || 0,
      }));
      if (candles.length) {
        setSandboxAlert(
          "Свечи для выбранного интервала не найдены. Показаны дневные свечи.",
        );
      }
    }
  }

  if (!candles.length) {
    setSandboxAlert(
      `Свечи не найдены. Проверьте токен рыночных данных и диапазон. ` +
        `Инструмент: ${instrument.ticker || ticker.toUpperCase()} · ` +
        `Запрос: ${dateFrom} → ${safeTo}, интервал ${interval}.`,
    );
    setStatus("Данные отсутствуют", false);
    return;
  }

  const result = runRsiStochModel(candles, positionSize);
  buildSandboxChart(result.equitySeries);
  result.signals.forEach((sig) =>
    pushSignalLog({
      time: sig.time,
      model: sig.model,
      instrument: ticker.toUpperCase(),
      action: sig.action,
      status: "backtest",
    }),
  );
  if (sandboxStatus) {
    sandboxStatus.textContent = `Прогон завершен · сигналов: ${result.signals.length}`;
  }
  setStatus("Прогон завершен", false);
}

async function loadSandboxAccounts() {
  const token = sandboxToken.value.trim();
  if (!token) {
    setStatus("Введите sandbox токен", false);
    return;
  }
  setStatus("Загружаем sandbox счета...", true);
  const res = await fetch("/trading/api/sandbox/accounts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.detail || "Ошибка API");
  }
  const data = await res.json();
  sandboxAccount.innerHTML = "<option value=\"\">Sandbox счет</option>";
  (data.accounts || []).forEach((acc) => {
    const opt = document.createElement("option");
    opt.value = acc.id;
    opt.textContent = acc.name || acc.id;
    sandboxAccount.appendChild(opt);
  });
  const savedSandboxAccount = localStorage.getItem(STORAGE_KEYS.sandboxAccount);
  if (savedSandboxAccount && (data.accounts || []).some((acc) => acc.id === savedSandboxAccount)) {
    sandboxAccount.value = savedSandboxAccount;
  }
  setStatus("Sandbox счета загружены", false);
}

async function openSandboxAccount() {
  const token = sandboxToken.value.trim();
  if (!token) {
    setStatus("Введите sandbox токен", false);
    return;
  }
  setStatus("Открываем sandbox счет...", true);
  const res = await fetch("/trading/api/sandbox/open", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.detail || "Ошибка API");
  }
  const data = await res.json();
  await loadSandboxAccounts();
  if (data.account_id) {
    sandboxAccount.value = data.account_id;
  }
  setStatus("Sandbox счет открыт", false);
}

async function payInSandbox() {
  const token = sandboxToken.value.trim();
  const accountId = sandboxAccount.value;
  if (!token || !accountId) {
    setStatus("Укажите sandbox токен и счет", false);
    return;
  }
  const amount = Number((document.getElementById("position-size") || {}).value || 0);
  if (!amount || Number.isNaN(amount)) {
    setStatus("Укажите размер позиции для пополнения", false);
    return;
  }
  setStatus("Пополняем sandbox счет...", true);
  const res = await fetch("/trading/api/sandbox/payin", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token, account_id: accountId, pay_in: amount }),
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.detail || "Ошибка API");
  }
  setStatus("Sandbox счет пополнен", false);
}

async function runSandbox() {
  const token = sandboxToken.value.trim();
  const accountId = sandboxAccount.value;
  if (!token) {
    setStatus("Введите sandbox токен", false);
    return;
  }
  setStatus("Запускаем sandbox тест...", true);
  const res = await fetch("/trading/api/sandbox/summary", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token, account_id: accountId || undefined }),
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.detail || "Ошибка API");
  }
  const data = await res.json();
  buildSandboxChart((data.summary || {}).series || []);
  if (sandboxStatus) {
    sandboxStatus.textContent = `Sandbox счет: ${data.account_id}`;
  }
  setStatus("Sandbox данные обновлены", false);
}

if (sandboxAccountsBtn) {
  sandboxAccountsBtn.addEventListener("click", () => {
    loadSandboxAccounts().catch((err) => setStatus(`Ошибка: ${err.message}`, false));
  });
}
if (sandboxOpenBtn) {
  sandboxOpenBtn.addEventListener("click", () => {
    openSandboxAccount().catch((err) => setStatus(`Ошибка: ${err.message}`, false));
  });
}
if (sandboxPayinBtn) {
  sandboxPayinBtn.addEventListener("click", () => {
    payInSandbox().catch((err) => setStatus(`Ошибка: ${err.message}`, false));
  });
}
if (sandboxRunBtn) {
  sandboxRunBtn.addEventListener("click", () => {
    runSandboxBacktest().catch((err) => setStatus(`Ошибка: ${err.message}`, false));
  });
}

if (sandboxToken) {
  const savedSandboxToken = localStorage.getItem(STORAGE_KEYS.sandboxToken);
  if (savedSandboxToken) {
    sandboxToken.value = savedSandboxToken;
  }
  sandboxToken.addEventListener("change", () => {
    localStorage.setItem(STORAGE_KEYS.sandboxToken, sandboxToken.value.trim());
  });
}

if (sandboxAccount) {
  const savedSandboxAccount = localStorage.getItem(STORAGE_KEYS.sandboxAccount);
  if (savedSandboxAccount) {
    sandboxAccount.value = savedSandboxAccount;
  }
  sandboxAccount.addEventListener("change", () => {
    if (sandboxAccount.value) {
      localStorage.setItem(STORAGE_KEYS.sandboxAccount, sandboxAccount.value);
    }
  });
}

accountSelect.addEventListener("change", () => {
  activeAccount = accountSelect.value;
  if (activeAccount) {
    localStorage.setItem(STORAGE_KEYS.liveAccount, activeAccount);
  }
  loadData();
});

accountRefresh.addEventListener("click", () => {
  loadAccounts().catch((err) => {
    setStatus(`Ошибка: ${err.message}`, false);
  });
});

tabButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    const target = btn.dataset.tab;
    tabButtons.forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    tabPanels.forEach((panel) => {
      panel.classList.toggle("active", panel.id === `tab-${target}`);
    });
    if (target === "transfers" && !transfersLoaded) {
      loadTransfers().catch((err) => {
        setStatus(`Ошибка: ${err.message}`, false);
      });
    }
    if (target === "sandbox" && sandboxToken?.value) {
      loadSandboxAccounts().catch((err) => {
        setStatus(`Ошибка: ${err.message}`, false);
      });
    }
    if (target === "trading") {
      renderSignalLog();
    }
  });
});

function setActiveRange(target) {
  rangeButtons.forEach((btn) => btn.classList.remove("active"));
  if (target) target.classList.add("active");
}

function setActiveMetric(target) {
  metricButtons.forEach((btn) => btn.classList.remove("active"));
  if (target) target.classList.add("active");
}

function setRange(range) {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let from = null;
  let to = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);

  switch (range) {
    case "all":
      from = null;
      break;
    case "today":
      from = today;
      break;
    case "week":
      from = new Date(today);
      from.setDate(from.getDate() - 6);
      break;
    case "month":
      from = new Date(today);
      from.setMonth(from.getMonth() - 1);
      break;
    case "3m":
      from = new Date(today);
      from.setMonth(from.getMonth() - 3);
      break;
    case "6m":
      from = new Date(today);
      from.setMonth(from.getMonth() - 6);
      break;
    case "year":
      from = new Date(today);
      from.setFullYear(from.getFullYear() - 1);
      break;
    case "ytd":
      from = new Date(now.getFullYear(), 0, 1);
      break;
    default:
      from = null;
  }

  if (range === "all") {
    dateFromInput.value = "";
    dateToInput.value = "";
  } else {
    dateFromInput.value = from ? from.toISOString().slice(0, 10) : "";
    dateToInput.value = to.toISOString().slice(0, 10);
  }
  applyFilters();
}

rangeButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    setActiveRange(btn);
    setRange(btn.dataset.range);
  });
});

metricButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    chartMetric = btn.dataset.metric;
    setActiveMetric(btn);
    if (lastSummary) {
      buildChart(lastSummary.series, chartMetric);
    }
  });
});

dateApply.addEventListener("click", () => {
  setActiveRange(null);
  applyFilters();
});
