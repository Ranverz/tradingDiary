from __future__ import annotations

import os
import asyncio
from collections import defaultdict
from dataclasses import dataclass
from datetime import datetime, timezone, timedelta
from decimal import Decimal
from typing import Any, Dict, Iterable, List, Optional

import aiohttp
import certifi
import ssl
from zoneinfo import ZoneInfo
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

APP_DIR = os.path.dirname(os.path.abspath(__file__))
WEB_DIR = os.path.abspath(os.path.join(APP_DIR, "..", "web"))

app = FastAPI(title="Trading Diary")
app.mount("/static", StaticFiles(directory=WEB_DIR), name="static")

API_BASE = "https://invest-public-api.tbank.ru/rest"
SANDBOX_API_BASE = "https://sandbox-invest-public-api.tbank.ru/rest"
SSL_VERIFY_ENV = "TINVEST_SSL_VERIFY"
LIVE_TRADING_ENV = "ENABLE_LIVE_TRADING"


class TokenRequest(BaseModel):
    token: str = Field(min_length=10)
    account_id: Optional[str] = None
    date_from: Optional[str] = None
    date_to: Optional[str] = None


class TokenOnlyRequest(BaseModel):
    token: str = Field(min_length=10)


class SandboxRequest(BaseModel):
    token: str = Field(min_length=10)
    account_id: Optional[str] = None
    pay_in: Optional[float] = None


class MarketInstrumentRequest(BaseModel):
    token: str = Field(min_length=10)
    ticker: str = Field(min_length=1)


class MarketCandlesRequest(BaseModel):
    token: str = Field(min_length=10)
    instrument_id: str = Field(min_length=1)
    interval: str = Field(min_length=1)
    date_from: str
    date_to: str


class TradeStartRequest(BaseModel):
    token: str = Field(min_length=10)
    account_id: str = Field(min_length=1)
    tickers: List[str]
    order_type: str = Field(min_length=1)
    time_from: str = Field(min_length=1)
    time_to: str = Field(min_length=1)
    model: str = Field(min_length=1)
    position_size: float
    daily_loss: Optional[float] = None
    max_trades: Optional[int] = None


@dataclass
class TradeEvent:
    instrument_uid: str
    figi: str
    time: datetime
    qty: int
    price: Decimal
    operation_id: str
    fee: Decimal


TRANSFER_TYPES = {
    "OPERATION_TYPE_INPUT",
    "OPERATION_TYPE_OUTPUT",
    "OPERATION_TYPE_INPUT_SECURITIES",
    "OPERATION_TYPE_OUTPUT_SECURITIES",
    "OPERATION_TYPE_INPUT_SWIFT",
    "OPERATION_TYPE_OUTPUT_SWIFT",
    "OPERATION_TYPE_INPUT_ACQUIRING",
    "OPERATION_TYPE_OUTPUT_ACQUIRING",
    "OPERATION_TYPE_INPUT_MONEYBOX",
    "OPERATION_TYPE_OUTPUT_MONEYBOX",
}

MONEY_TRANSFER_TYPES = {
    "OPERATION_TYPE_INPUT",
    "OPERATION_TYPE_OUTPUT",
    "OPERATION_TYPE_INPUT_SWIFT",
    "OPERATION_TYPE_OUTPUT_SWIFT",
    "OPERATION_TYPE_INPUT_ACQUIRING",
    "OPERATION_TYPE_OUTPUT_ACQUIRING",
    "OPERATION_TYPE_INPUT_MONEYBOX",
    "OPERATION_TYPE_OUTPUT_MONEYBOX",
}

COMMISSION_TYPES = {
    "OPERATION_TYPE_BROKER_FEE",
}

TARIFF_TYPES = {
    "OPERATION_TYPE_SERVICE_FEE",
    "OPERATION_TYPE_TRACK_MFEE",
    "OPERATION_TYPE_TRACK_PFEE",
    "OPERATION_TYPE_ADVICE_FEE",
    "OPERATION_TYPE_SUCCESS_FEE",
    "OPERATION_TYPE_CASH_FEE",
    "OPERATION_TYPE_OUT_FEE",
}

CARRY_TYPES = {
    "OPERATION_TYPE_MARGIN_FEE",
    "OPERATION_TYPE_OVERNIGHT",
    "OPERATION_TYPE_OVER_COM",
    "OPERATION_TYPE_OVER_INCOME",
    "OPERATION_TYPE_ACCRUING_VARMARGIN",
    "OPERATION_TYPE_WRITING_OFF_VARMARGIN",
}


async def api_post(
    token: str,
    method: str,
    payload: Dict[str, Any],
    session: Optional[aiohttp.ClientSession] = None,
    base_url: str = API_BASE,
) -> Dict[str, Any]:
    url = f"{base_url}/{method}"
    headers = {
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json",
    }
    verify_ssl = os.getenv(SSL_VERIFY_ENV, "true").lower() not in {"0", "false", "no"}
    ssl_context = ssl.create_default_context(cafile=certifi.where()) if verify_ssl else False
    timeout = aiohttp.ClientTimeout(total=60)
    if session is None:
        async with aiohttp.ClientSession(timeout=timeout) as session:
            async with session.post(url, json=payload, headers=headers, ssl=ssl_context) as resp:
                data = await resp.json()
                if resp.status >= 400:
                    detail = data.get("message") or data.get("error") or data
                    raise HTTPException(status_code=resp.status, detail=detail)
                return data
    async with session.post(url, json=payload, headers=headers, ssl=ssl_context) as resp:
        data = await resp.json()
        if resp.status >= 400:
            detail = data.get("message") or data.get("error") or data
            raise HTTPException(status_code=resp.status, detail=detail)
        return data


async def fetch_accounts(token: str) -> List[Dict[str, Any]]:
    data = await api_post(
        token,
        "tinkoff.public.invest.api.contract.v1.UsersService/GetAccounts",
        {"status": "ACCOUNT_STATUS_ALL"},
    )
    return data.get("accounts", [])


async def fetch_operations(token: str, account_id: str) -> List[Dict[str, Any]]:
    items: List[Dict[str, Any]] = []
    cursor = ""
    now = datetime.now(timezone.utc).isoformat()
    start = datetime(2000, 1, 1, tzinfo=timezone.utc).isoformat()

    while True:
        payload = {
            "accountId": account_id,
            "from": start,
            "to": now,
            "state": "OPERATION_STATE_EXECUTED",
            "limit": 1000,
            "cursor": cursor,
        }
        resp = await api_post(
            token,
            "tinkoff.public.invest.api.contract.v1.OperationsService/GetOperationsByCursor",
            payload,
        )
        items.extend(resp.get("items", []))
        if not resp.get("hasNext"):
            break
        cursor = resp.get("nextCursor", "")
    return items


async def fetch_sandbox_accounts(token: str) -> List[Dict[str, Any]]:
    data = await api_post(
        token,
        "tinkoff.public.invest.api.contract.v1.SandboxService/GetSandboxAccounts",
        {},
        base_url=SANDBOX_API_BASE,
    )
    return data.get("accounts", [])


async def open_sandbox_account(token: str) -> str:
    data = await api_post(
        token,
        "tinkoff.public.invest.api.contract.v1.SandboxService/OpenSandboxAccount",
        {},
        base_url=SANDBOX_API_BASE,
    )
    return data.get("accountId") or data.get("account_id") or ""


async def sandbox_pay_in(token: str, account_id: str, amount: Decimal, currency: str = "rub") -> None:
    payload = {
        "accountId": account_id,
        "amount": {"units": int(amount), "nano": int((amount % 1) * Decimal("1_000_000_000")), "currency": currency},
    }
    await api_post(
        token,
        "tinkoff.public.invest.api.contract.v1.SandboxService/SandboxPayIn",
        payload,
        base_url=SANDBOX_API_BASE,
    )


async def fetch_sandbox_operations(token: str, account_id: str) -> List[Dict[str, Any]]:
    items: List[Dict[str, Any]] = []
    cursor = ""
    now = datetime.now(timezone.utc).isoformat()
    start = datetime(2000, 1, 1, tzinfo=timezone.utc).isoformat()

    while True:
        payload = {
            "accountId": account_id,
            "from": start,
            "to": now,
            "state": "OPERATION_STATE_EXECUTED",
            "limit": 1000,
            "cursor": cursor,
        }
        resp = await api_post(
            token,
            "tinkoff.public.invest.api.contract.v1.SandboxService/GetSandboxOperationsByCursor",
            payload,
            base_url=SANDBOX_API_BASE,
        )
        items.extend(resp.get("items", []))
        if not resp.get("hasNext"):
            break
        cursor = resp.get("nextCursor", "")
    return items


async def fetch_instruments_info(token: str, instrument_uids: List[str]) -> Dict[str, Dict[str, Any]]:
    if not instrument_uids:
        return {}
    timeout = aiohttp.ClientTimeout(total=60)
    verify_ssl = os.getenv(SSL_VERIFY_ENV, "true").lower() not in {"0", "false", "no"}
    ssl_context = ssl.create_default_context(cafile=certifi.where()) if verify_ssl else False
    headers = {
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json",
    }

    async def one(uid: str, session: aiohttp.ClientSession) -> Optional[tuple[str, Dict[str, Any]]]:
        payload = {"idType": "INSTRUMENT_ID_TYPE_UID", "id": uid}
        url = f"{API_BASE}/tinkoff.public.invest.api.contract.v1.InstrumentsService/GetInstrumentBy"
        async with session.post(url, json=payload, headers=headers, ssl=ssl_context) as resp:
            data = await resp.json()
            if resp.status >= 400:
                return None
            instrument = data.get("instrument") or {}
            return (uid, instrument)

    results: Dict[str, Dict[str, Any]] = {}
    connector = aiohttp.TCPConnector(limit=8, ssl=ssl_context)
    async with aiohttp.ClientSession(timeout=timeout, connector=connector) as session:
        tasks = [one(uid, session) for uid in instrument_uids]
        for item in await asyncio.gather(*tasks, return_exceptions=True):
            if isinstance(item, tuple):
                results[item[0]] = item[1]
    return results


async def fetch_futures_margins(token: str, instrument_uids: List[str]) -> Dict[str, Dict[str, Decimal]]:
    if not instrument_uids:
        return {}
    timeout = aiohttp.ClientTimeout(total=60)
    verify_ssl = os.getenv(SSL_VERIFY_ENV, "true").lower() not in {"0", "false", "no"}
    ssl_context = ssl.create_default_context(cafile=certifi.where()) if verify_ssl else False
    headers = {
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json",
    }

    async def one(uid: str, session: aiohttp.ClientSession) -> Optional[tuple[str, Dict[str, Decimal]]]:
        payload = {"instrumentId": uid}
        url = f"{API_BASE}/tinkoff.public.invest.api.contract.v1.InstrumentsService/GetFuturesMargin"
        async with session.post(url, json=payload, headers=headers, ssl=ssl_context) as resp:
            data = await resp.json()
            if resp.status >= 400:
                return None
            buy = quotation_to_decimal(
                data.get("initialMarginOnBuy") or data.get("initial_margin_on_buy")
            )
            sell = quotation_to_decimal(
                data.get("initialMarginOnSell") or data.get("initial_margin_on_sell")
            )
            return (uid, {"buy": buy, "sell": sell})

    results: Dict[str, Dict[str, Decimal]] = {}
    connector = aiohttp.TCPConnector(limit=8, ssl=ssl_context)
    async with aiohttp.ClientSession(timeout=timeout, connector=connector) as session:
        tasks = [one(uid, session) for uid in instrument_uids]
        for item in await asyncio.gather(*tasks, return_exceptions=True):
            if isinstance(item, tuple):
                results[item[0]] = item[1]
    return results


async def fetch_last_prices(token: str, instrument_ids: List[str]) -> Dict[str, Decimal]:
    if not instrument_ids:
        return {}
    data = await api_post(
        token,
        "tinkoff.public.invest.api.contract.v1.MarketDataService/GetLastPrices",
        {"instrumentId": instrument_ids},
    )
    result: Dict[str, Decimal] = {}
    for item in data.get("lastPrices", []) or data.get("last_prices", []):
        iid = item.get("instrumentId") or item.get("instrument_id")
        price = quotation_to_decimal(item.get("price"))
        if iid and price:
            result[iid] = price
    return result


async def place_order(
    token: str,
    account_id: str,
    instrument_id: str,
    quantity: int,
    direction: str,
    order_type: str,
    price: Decimal,
) -> Dict[str, Any]:
    payload = {
        "accountId": account_id,
        "instrumentId": instrument_id,
        "quantity": quantity,
        "direction": direction,
        "orderType": order_type,
        "price": {
            "units": int(price),
            "nano": int((price % 1) * Decimal("1_000_000_000")),
            "currency": "rub",
        },
    }
    return await api_post(
        token,
        "tinkoff.public.invest.api.contract.v1.OrdersService/PostOrder",
        payload,
    )


def parse_dt(value: Optional[str]) -> datetime:
    if not value:
        return datetime.now(timezone.utc)
    if value.endswith("Z"):
        value = value.replace("Z", "+00:00")
    if len(value) == 10:
        value = f"{value}T00:00:00+00:00"
    dt = datetime.fromisoformat(value)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt


def money_to_decimal(value: Optional[Dict[str, Any]]) -> Decimal:
    if not value:
        return Decimal("0")
    units = Decimal(str(value.get("units", 0)))
    nano = Decimal(str(value.get("nano", 0))) / Decimal("1_000_000_000")
    return units + nano


def quotation_to_decimal(value: Optional[Dict[str, Any]]) -> Decimal:
    if not value:
        return Decimal("0")
    units = Decimal(str(value.get("units", 0)))
    nano = Decimal(str(value.get("nano", 0))) / Decimal("1_000_000_000")
    return units + nano


def now_moscow() -> datetime:
    return datetime.now(ZoneInfo("Europe/Moscow"))


def day_key(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).date().isoformat()


def is_trade_op(op_type: str) -> bool:
    return op_type in {
        "OPERATION_TYPE_BUY",
        "OPERATION_TYPE_SELL",
        "OPERATION_TYPE_BUY_MARGIN",
        "OPERATION_TYPE_SELL_MARGIN",
        "OPERATION_TYPE_DELIVERY_BUY",
        "OPERATION_TYPE_DELIVERY_SELL",
    }


def get_field(op: Dict[str, Any], *names: str) -> Any:
    for name in names:
        if name in op:
            return op[name]
    return None


def is_input(op_type: str) -> bool:
    return op_type in {
        "OPERATION_TYPE_INPUT",
        "OPERATION_TYPE_INPUT_SWIFT",
        "OPERATION_TYPE_INPUT_ACQUIRING",
        "OPERATION_TYPE_INPUT_MONEYBOX",
    }


def is_output(op_type: str) -> bool:
    return op_type in {
        "OPERATION_TYPE_OUTPUT",
        "OPERATION_TYPE_OUTPUT_SWIFT",
        "OPERATION_TYPE_OUTPUT_ACQUIRING",
        "OPERATION_TYPE_OUTPUT_MONEYBOX",
    }


BUY_TYPES = {
    "OPERATION_TYPE_BUY",
    "OPERATION_TYPE_BUY_MARGIN",
    "OPERATION_TYPE_DELIVERY_BUY",
    "OPERATION_TYPE_BUY_CARD",
}

SELL_TYPES = {
    "OPERATION_TYPE_SELL",
    "OPERATION_TYPE_SELL_MARGIN",
    "OPERATION_TYPE_DELIVERY_SELL",
    "OPERATION_TYPE_SELL_CARD",
}


def build_timeseries_from_deals(
    deals: Iterable[Dict[str, Any]],
    start: Optional[datetime] = None,
    end: Optional[datetime] = None,
) -> Dict[str, Any]:
    daily = defaultdict(lambda: {
        "pnl": Decimal("0"),
        "turnover": Decimal("0"),
        "commission": Decimal("0"),
    })

    for deal in deals:
        exit_time = parse_dt(deal["exit_time"])
        if start and exit_time < start:
            continue
        if end and exit_time > end:
            continue
        date_key = day_key(exit_time)
        daily[date_key]["pnl"] += Decimal(str(deal.get("pnl", 0)))
        daily[date_key]["turnover"] += Decimal(str(deal.get("turnover", 0)))
        daily[date_key]["commission"] += Decimal(str(deal.get("fee", 0)))

    series = []
    profit_total = Decimal("0")
    turnover_total = Decimal("0")
    commission_total = Decimal("0")

    for day in sorted(daily.keys()):
        profit_total += daily[day]["pnl"]
        turnover_total += daily[day]["turnover"]
        commission_total += daily[day]["commission"]
        series.append({
            "date": day,
            "net_profit": float(profit_total),
            "turnover": float(turnover_total),
            "commission": float(commission_total),
        })
    return {"series": series}


def get_instrument_type(info: Dict[str, Any]) -> str:
    return (
        info.get("instrumentType")
        or info.get("instrument_type")
        or info.get("type")
        or ""
    )


def get_risk_coeff(info: Dict[str, Any], direction: str) -> Decimal:
    if direction == "long":
        value = (
            info.get("dlongClient")
            or info.get("dlong_client")
            or info.get("klong")
            or info.get("riskRateLong")
            or info.get("risk_rate_long")
        )
    else:
        value = (
            info.get("dshortClient")
            or info.get("dshort_client")
            or info.get("kshort")
            or info.get("riskRateShort")
            or info.get("risk_rate_short")
        )
    return quotation_to_decimal(value)


def apply_instrument_info(
    deals: List[Dict[str, Any]],
    info_map: Dict[str, Dict[str, Any]],
    futures_margins: Dict[str, Dict[str, Decimal]],
) -> None:
    for deal in deals:
        uid = deal.get("instrument_uid") or ""
        info = info_map.get(uid, {})
        ticker = info.get("ticker")
        if ticker:
            deal["instrument"] = ticker

        instrument_type = get_instrument_type(info).lower()
        deal["instrument_type"] = instrument_type

        entry_qty = Decimal(str(deal.get("entry_qty", 0)))
        entry_price = Decimal(str(deal.get("entry_price", 0)))
        entry_notional = entry_qty * entry_price

        own_funds = Decimal("0")
        if "futures" in instrument_type:
            margin = futures_margins.get(uid, {})
            margin_value = margin.get("buy" if deal.get("direction") == "long" else "sell", Decimal("0"))
            own_funds = margin_value * abs(entry_qty)
        else:
            coeff = get_risk_coeff(info, deal.get("direction", "long"))
            if coeff > 0:
                own_funds = entry_notional * coeff
            else:
                own_funds = entry_notional

        deal["own_funds"] = float(own_funds) if own_funds > 0 else None
        pnl = Decimal(str(deal.get("pnl", 0)))
        deal["pnl_percent"] = float((pnl / own_funds) * Decimal("100")) if own_funds > 0 else None


def compute_rsi(values: List[Decimal], period: int = 14) -> List[Optional[Decimal]]:
    rsi: List[Optional[Decimal]] = [None] * len(values)
    if len(values) <= period:
        return rsi
    gains = Decimal("0")
    losses = Decimal("0")
    for i in range(1, period + 1):
        diff = values[i] - values[i - 1]
        if diff >= 0:
            gains += diff
        else:
            losses -= diff
    avg_gain = gains / Decimal(period)
    avg_loss = losses / Decimal(period)
    rsi[period] = Decimal("100") if avg_loss == 0 else Decimal("100") - Decimal("100") / (Decimal("1") + avg_gain / avg_loss)
    for i in range(period + 1, len(values)):
        diff = values[i] - values[i - 1]
        gain = diff if diff > 0 else Decimal("0")
        loss = -diff if diff < 0 else Decimal("0")
        avg_gain = (avg_gain * Decimal(period - 1) + gain) / Decimal(period)
        avg_loss = (avg_loss * Decimal(period - 1) + loss) / Decimal(period)
        rsi[i] = Decimal("100") if avg_loss == 0 else Decimal("100") - Decimal("100") / (Decimal("1") + avg_gain / avg_loss)
    return rsi


def compute_stoch_k(highs: List[Decimal], lows: List[Decimal], closes: List[Decimal], period: int = 14) -> List[Optional[Decimal]]:
    k: List[Optional[Decimal]] = [None] * len(closes)
    for i in range(period - 1, len(closes)):
        window_high = max(highs[i - period + 1:i + 1])
        window_low = min(lows[i - period + 1:i + 1])
        denom = window_high - window_low
        k[i] = Decimal("50") if denom == 0 else (closes[i] - window_low) / denom * Decimal("100")
    return k


TRADE_STATE: Dict[str, Any] = {
    "running": False,
    "task": None,
    "settings": {},
    "positions": {},
    "daily_pnl": Decimal("0"),
    "daily_trades": 0,
    "day": None,
    "logs": [],
}


def log_trade(message: str, level: str = "info") -> None:
    TRADE_STATE["logs"].append({
        "time": datetime.now(timezone.utc).isoformat(),
        "level": level,
        "message": message,
    })
    if len(TRADE_STATE["logs"]) > 500:
        TRADE_STATE["logs"] = TRADE_STATE["logs"][-500:]


def reset_daily_if_needed() -> None:
    today = now_moscow().date().isoformat()
    if TRADE_STATE["day"] != today:
        TRADE_STATE["day"] = today
        TRADE_STATE["daily_pnl"] = Decimal("0")
        TRADE_STATE["daily_trades"] = 0


def in_trade_window(time_from: str, time_to: str) -> bool:
    now = now_moscow().time()
    start = datetime.strptime(time_from, "%H:%M").time()
    end = datetime.strptime(time_to, "%H:%M").time()
    if start <= end:
        return start <= now <= end
    return now >= start or now <= end


def collect_trade_events(operations: Iterable[Dict[str, Any]]) -> List[TradeEvent]:
    events: List[TradeEvent] = []
    for op in operations:
        op_type = get_field(op, "operationType", "operation_type", "type") or ""
        if not is_trade_op(op_type):
            continue

        instrument_uid = get_field(op, "instrumentUid", "instrument_uid") or ""
        figi = get_field(op, "figi") or ""
        op_id = get_field(op, "id") or ""
        direction = 1
        if op_type in SELL_TYPES:
            direction = -1

        commission = abs(money_to_decimal(get_field(op, "commission")))
        trades_info = get_field(op, "tradesInfo", "trades_info") or {}
        trades = trades_info.get("trades") or []
        if trades:
            total_qty = sum(abs(int(t.get("quantity", 0))) for t in trades) or 1
            for trade in trades:
                qty = int(trade.get("quantity", 0)) * direction
                share = Decimal(abs(qty)) / Decimal(total_qty)
                price = money_to_decimal(trade.get("price"))
                events.append(TradeEvent(
                    instrument_uid=instrument_uid,
                    figi=figi,
                    time=parse_dt(trade.get("date") or trade.get("dateTime") or trade.get("date_time")),
                    qty=qty,
                    price=price,
                    operation_id=op_id,
                    fee=commission * share,
                ))
        else:
            qty = int(get_field(op, "quantity", "quantityLots", "quantity_lots") or 0) * direction
            price = money_to_decimal(get_field(op, "price"))
            events.append(TradeEvent(
                instrument_uid=instrument_uid,
                figi=figi,
                time=parse_dt(get_field(op, "date")),
                qty=qty,
                price=price,
                operation_id=op_id,
                fee=commission,
            ))

    events.sort(key=lambda e: e.time)
    return events


def build_deals(operations: Iterable[Dict[str, Any]]) -> List[Dict[str, Any]]:
    events = collect_trade_events(operations)
    by_instrument: Dict[str, List[TradeEvent]] = defaultdict(list)
    for ev in events:
        key = ev.instrument_uid or ev.figi or "unknown"
        by_instrument[key].append(ev)

    deals: List[Dict[str, Any]] = []
    for instrument_key, trades in by_instrument.items():
        position = 0
        current: List[TradeEvent] = []

        for trade in trades:
            if position == 0:
                current = []
            position += trade.qty
            current.append(trade)

            if position == 0 and current:
                entry_time = current[0].time
                exit_time = current[-1].time
                direction = "long" if current[0].qty > 0 else "short"
                cashflow = Decimal("0")
                fee_total = Decimal("0")
                turnover = Decimal("0")
                entry_notional = Decimal("0")
                entry_qty = Decimal("0")
                exit_notional = Decimal("0")
                exit_qty = Decimal("0")
                for t in current:
                    cashflow += Decimal(t.qty) * t.price * Decimal("-1")
                    fee_total += t.fee
                    turnover += abs(Decimal(t.qty) * t.price)
                    if direction == "long":
                        if t.qty > 0:
                            entry_notional += Decimal(t.qty) * t.price
                            entry_qty += Decimal(t.qty)
                        else:
                            exit_notional += abs(Decimal(t.qty)) * t.price
                            exit_qty += abs(Decimal(t.qty))
                    else:
                        if t.qty < 0:
                            entry_notional += abs(Decimal(t.qty)) * t.price
                            entry_qty += abs(Decimal(t.qty))
                        else:
                            exit_notional += Decimal(t.qty) * t.price
                            exit_qty += Decimal(t.qty)

                entry_price = (entry_notional / entry_qty) if entry_qty else Decimal("0")
                exit_price = (exit_notional / exit_qty) if exit_qty else Decimal("0")
                pnl = cashflow - fee_total
                duration_sec = int((exit_time - entry_time).total_seconds())

                deal_id = f"{instrument_key}-{len(deals)}"
                deals.append({
                    "id": deal_id,
                    "instrument": instrument_key,
                    "instrument_uid": trades[0].instrument_uid,
                    "figi": trades[0].figi,
                    "direction": direction,
                    "entry_time": entry_time.isoformat(),
                    "exit_time": exit_time.isoformat(),
                    "entry_price": float(entry_price),
                    "exit_price": float(exit_price),
                    "entry_qty": float(entry_qty),
                    "pnl": float(pnl),
                    "fee": float(fee_total),
                    "turnover": float(turnover),
                    "duration_sec": duration_sec,
                    "trades": [
                        {
                            "time": t.time.isoformat(),
                            "qty": t.qty,
                            "price": float(t.price),
                            "operation_id": t.operation_id,
                            "fee": float(t.fee),
                        }
                        for t in current
                    ],
                    "cashflow": float(cashflow),
                })

    return deals


@app.get("/")
async def index() -> FileResponse:
    return FileResponse(os.path.join(WEB_DIR, "index.html"))


@app.get("/transfers")
async def transfers_page() -> FileResponse:
    return FileResponse(os.path.join(WEB_DIR, "transfers.html"))


@app.post("/api/accounts")
async def accounts(payload: TokenOnlyRequest) -> Dict[str, Any]:
    token = payload.token.strip()
    if not token:
        raise HTTPException(status_code=400, detail="Token is required")

    accounts_list = await fetch_accounts(token)
    return {"accounts": accounts_list}


@app.post("/api/summary")
async def summary(payload: TokenRequest) -> Dict[str, Any]:
    token = payload.token.strip()
    if not token:
        raise HTTPException(status_code=400, detail="Token is required")

    if payload.account_id:
        resolved_account = payload.account_id
    else:
        accounts_list = await fetch_accounts(token)
        if not accounts_list:
            raise HTTPException(status_code=400, detail="No accounts found")
        resolved_account = accounts_list[0].get("id")
        if not resolved_account:
            raise HTTPException(status_code=400, detail="Account id not found")

    operations = await fetch_operations(token, resolved_account)
    deals_list = build_deals(operations)
    start = parse_dt(payload.date_from) if payload.date_from else None
    if payload.date_to:
        if len(payload.date_to) == 10:
            end = parse_dt(f"{payload.date_to}T23:59:59+00:00")
        else:
            end = parse_dt(payload.date_to)
    else:
        end = None
    return build_timeseries_from_deals(deals_list, start, end)


@app.post("/api/deals")
async def deals(payload: TokenRequest) -> Dict[str, Any]:
    token = payload.token.strip()
    if not token:
        raise HTTPException(status_code=400, detail="Token is required")

    if payload.account_id:
        resolved_account = payload.account_id
    else:
        accounts_list = await fetch_accounts(token)
        if not accounts_list:
            raise HTTPException(status_code=400, detail="No accounts found")
        resolved_account = accounts_list[0].get("id")
        if not resolved_account:
            raise HTTPException(status_code=400, detail="Account id not found")

    operations = await fetch_operations(token, resolved_account)
    deals_list = build_deals(operations)
    uids = sorted({d.get("instrument_uid") for d in deals_list if d.get("instrument_uid")})
    info_map = await fetch_instruments_info(token, uids)
    futures_uids = [uid for uid, info in info_map.items() if "futures" in get_instrument_type(info).lower()]
    futures_margins = await fetch_futures_margins(token, futures_uids)
    apply_instrument_info(deals_list, info_map, futures_margins)
    return {"deals": deals_list}


@app.post("/api/transfers")
async def transfers(payload: TokenRequest) -> Dict[str, Any]:
    token = payload.token.strip()
    if not token:
        raise HTTPException(status_code=400, detail="Token is required")

    if payload.account_id:
        resolved_account = payload.account_id
    else:
        accounts_list = await fetch_accounts(token)
        if not accounts_list:
            raise HTTPException(status_code=400, detail="No accounts found")
        resolved_account = accounts_list[0].get("id")
        if not resolved_account:
            raise HTTPException(status_code=400, detail="Account id not found")

    operations = await fetch_operations(token, resolved_account)
    items = []
    total_in = Decimal("0")
    total_out = Decimal("0")

    for op in operations:
        op_type = get_field(op, "operationType", "operation_type", "type") or ""
        if op_type not in MONEY_TRANSFER_TYPES:
            continue
        date_value = get_field(op, "date")
        payment = money_to_decimal(get_field(op, "payment"))
        currency = (get_field(op, "payment") or {}).get("currency")
        amount = abs(payment)
        if is_input(op_type):
            total_in += amount
            signed = amount
        else:
            total_out += amount
            signed = amount * Decimal("-1")
        items.append({
            "date": parse_dt(date_value).isoformat(),
            "type": op_type,
            "amount": float(signed),
            "currency": currency,
        })

    items.sort(key=lambda x: x["date"], reverse=True)
    diff = total_in - total_out
    return {
        "items": items,
        "total_in": float(total_in),
        "total_out": float(total_out),
        "diff": float(diff),
    }


@app.post("/api/sandbox/accounts")
async def sandbox_accounts(payload: TokenOnlyRequest) -> Dict[str, Any]:
    token = payload.token.strip()
    if not token:
        raise HTTPException(status_code=400, detail="Token is required")
    accounts_list = await fetch_sandbox_accounts(token)
    return {"accounts": accounts_list}


@app.post("/api/sandbox/open")
async def sandbox_open(payload: TokenOnlyRequest) -> Dict[str, Any]:
    token = payload.token.strip()
    if not token:
        raise HTTPException(status_code=400, detail="Token is required")
    account_id = await open_sandbox_account(token)
    return {"account_id": account_id}


@app.post("/api/sandbox/payin")
async def sandbox_payin(payload: SandboxRequest) -> Dict[str, Any]:
    token = payload.token.strip()
    if not token:
        raise HTTPException(status_code=400, detail="Token is required")
    if not payload.account_id:
        raise HTTPException(status_code=400, detail="Account id is required")
    amount = Decimal(str(payload.pay_in or 0))
    if amount <= 0:
        raise HTTPException(status_code=400, detail="Pay-in amount must be > 0")
    await sandbox_pay_in(token, payload.account_id, amount)
    return {"status": "ok"}


@app.post("/api/sandbox/summary")
async def sandbox_summary(payload: SandboxRequest) -> Dict[str, Any]:
    token = payload.token.strip()
    if not token:
        raise HTTPException(status_code=400, detail="Token is required")
    account_id = payload.account_id
    if not account_id:
        accounts_list = await fetch_sandbox_accounts(token)
        if accounts_list:
            account_id = accounts_list[0].get("id")
    if not account_id:
        raise HTTPException(status_code=400, detail="Sandbox account not found")

    operations = await fetch_sandbox_operations(token, account_id)
    deals_list = build_deals(operations)
    return {
        "account_id": account_id,
        "summary": build_timeseries_from_deals(deals_list),
        "deals": deals_list,
    }


@app.post("/api/market/instrument")
async def market_instrument(payload: MarketInstrumentRequest) -> Dict[str, Any]:
    token = payload.token.strip()
    if not token:
        raise HTTPException(status_code=400, detail="Token is required")
    query = payload.ticker.strip()
    data = await api_post(
        token,
        "tinkoff.public.invest.api.contract.v1.InstrumentsService/FindInstrument",
        {"query": query},
    )
    instruments = data.get("instruments", [])
    if not instruments:
        raise HTTPException(status_code=404, detail="Instrument not found")
    query_upper = query.upper()
    candidates = [i for i in instruments if (i.get("ticker") or "").upper() == query_upper]
    if not candidates:
        candidates = instruments
    def is_share(item: Dict[str, Any]) -> bool:
        t = (item.get("instrumentType") or item.get("type") or "").lower()
        return "share" in t
    def class_code(item: Dict[str, Any]) -> str:
        return (item.get("classCode") or item.get("class_code") or "").upper()
    match = None
    for item in candidates:
        if is_share(item) and class_code(item) == "TQBR":
            match = item
            break
    if not match:
        for item in candidates:
            if is_share(item):
                match = item
                break
    if not match:
        match = candidates[0]
    return {
        "uid": match.get("uid") or match.get("instrumentUid") or match.get("instrument_uid"),
        "ticker": match.get("ticker"),
        "type": match.get("type") or match.get("instrumentType"),
        "figi": match.get("figi"),
    }


@app.post("/api/market/candles")
async def market_candles(payload: MarketCandlesRequest) -> Dict[str, Any]:
    token = payload.token.strip()
    if not token:
        raise HTTPException(status_code=400, detail="Token is required")
    date_from = parse_dt(payload.date_from).isoformat()
    date_to = parse_dt(payload.date_to).isoformat()
    data = await api_post(
        token,
        "tinkoff.public.invest.api.contract.v1.MarketDataService/GetCandles",
        {
            "instrumentId": payload.instrument_id,
            "from": date_from,
            "to": date_to,
            "interval": payload.interval,
        },
    )
    candles = data.get("candles", [])
    return {"candles": candles}


@app.post("/api/trade/start")
async def trade_start(payload: TradeStartRequest) -> Dict[str, Any]:
    if os.getenv(LIVE_TRADING_ENV, "false").lower() not in {"1", "true", "yes"}:
        raise HTTPException(status_code=403, detail="Live trading disabled. Set ENABLE_LIVE_TRADING=true")

    if TRADE_STATE["running"]:
        return {"status": "already_running"}

    settings = payload.dict()
    settings["tickers"] = [t.strip().upper() for t in payload.tickers if t.strip()]
    if not settings["tickers"]:
        raise HTTPException(status_code=400, detail="Tickers are required")

    TRADE_STATE["running"] = True
    TRADE_STATE["settings"] = settings
    TRADE_STATE["positions"] = {}
    TRADE_STATE["logs"] = []
    TRADE_STATE["daily_pnl"] = Decimal("0")
    TRADE_STATE["daily_trades"] = 0
    TRADE_STATE["day"] = None
    TRADE_STATE["task"] = asyncio.create_task(trade_loop(settings))
    log_trade("Live trading started")
    return {"status": "started"}


@app.post("/api/trade/stop")
async def trade_stop() -> Dict[str, Any]:
    TRADE_STATE["running"] = False
    task = TRADE_STATE.get("task")
    if task:
        task.cancel()
    log_trade("Live trading stopped")
    return {"status": "stopped"}


@app.get("/api/trade/status")
async def trade_status() -> Dict[str, Any]:
    return {
        "running": TRADE_STATE["running"],
        "daily_pnl": float(TRADE_STATE["daily_pnl"]),
        "daily_trades": TRADE_STATE["daily_trades"],
        "positions": TRADE_STATE["positions"],
    }


@app.get("/api/trade/logs")
async def trade_logs() -> Dict[str, Any]:
    return {"logs": TRADE_STATE["logs"]}


async def trade_loop(settings: Dict[str, Any]) -> None:
    token = settings["token"]
    account_id = settings["account_id"]
    tickers = settings["tickers"]
    order_type = settings["order_type"]
    time_from = settings["time_from"]
    time_to = settings["time_to"]
    model = settings["model"]
    position_size = Decimal(str(settings["position_size"]))
    daily_loss = Decimal(str(settings.get("daily_loss") or 0))
    max_trades = int(settings.get("max_trades") or 0)

    interval = "CANDLE_INTERVAL_15_MIN"
    lookback_minutes = 15 * 200

    instrument_map: Dict[str, Dict[str, Any]] = {}
    for ticker in tickers:
        data = await api_post(
            token,
            "tinkoff.public.invest.api.contract.v1.InstrumentsService/FindInstrument",
            {"query": ticker},
        )
        instruments = data.get("instruments", [])
        if not instruments:
            log_trade(f"Инструмент не найден: {ticker}", "error")
            continue
        item = instruments[0]
        instrument_map[ticker] = {
            "uid": item.get("uid") or item.get("instrumentUid") or item.get("instrument_uid"),
            "ticker": item.get("ticker") or ticker,
            "lot": int(item.get("lot") or 1),
        }

    while TRADE_STATE["running"]:
        reset_daily_if_needed()
        if not in_trade_window(time_from, time_to):
            await asyncio.sleep(10)
            continue

        if max_trades and TRADE_STATE["daily_trades"] >= max_trades:
            log_trade("Достигнут лимит сделок на день", "warn")
            await asyncio.sleep(30)
            continue
        if daily_loss and TRADE_STATE["daily_pnl"] <= -daily_loss:
            log_trade("Достигнут лимит дневного убытка, торговля остановлена", "error")
            TRADE_STATE["running"] = False
            break

        for ticker, info in instrument_map.items():
            instrument_id = info.get("uid")
            if not instrument_id:
                continue
            now = datetime.now(timezone.utc)
            start = now - timedelta(minutes=lookback_minutes)
            candles_data = await api_post(
                token,
                "tinkoff.public.invest.api.contract.v1.MarketDataService/GetCandles",
                {
                    "instrumentId": instrument_id,
                    "from": start.isoformat(),
                    "to": now.isoformat(),
                    "interval": interval,
                },
            )
            candles = candles_data.get("candles", [])
            if len(candles) < 20:
                continue

            closes = [quotation_to_decimal(c["close"]) for c in candles]
            highs = [quotation_to_decimal(c["high"]) for c in candles]
            lows = [quotation_to_decimal(c["low"]) for c in candles]
            rsi = compute_rsi(closes)
            stoch = compute_stoch_k(highs, lows, closes)
            last_idx = len(closes) - 1
            if rsi[last_idx] is None or stoch[last_idx] is None:
                continue

            overbought = rsi[last_idx] > 70 and stoch[last_idx] > 80
            oversold = rsi[last_idx] < 30 and stoch[last_idx] < 20

            position = TRADE_STATE["positions"].get(ticker)
            last_price = closes[last_idx]
            lot = info.get("lot", 1)
            quantity = int((position_size / (last_price * Decimal(lot))).to_integral_value())
            if quantity <= 0:
                log_trade(f"Размер позиции слишком мал для {ticker}", "warn")
                continue

            if position is None:
                if model != "rsi_stoch":
                    continue
                if oversold or overbought:
                    direction = "ORDER_DIRECTION_BUY" if oversold else "ORDER_DIRECTION_SELL"
                    try:
                        await place_order(
                            token,
                            account_id,
                            instrument_id,
                            quantity,
                            direction,
                            "ORDER_TYPE_MARKET" if order_type == "market" else "ORDER_TYPE_LIMIT",
                            last_price if order_type == "limit" else Decimal("0"),
                        )
                        TRADE_STATE["positions"][ticker] = {
                            "side": "long" if direction.endswith("BUY") else "short",
                            "entry": last_price,
                            "qty": quantity,
                        }
                        TRADE_STATE["daily_trades"] += 1
                        log_trade(f"{ticker}: вход {direction} qty={quantity} price={last_price}")
                    except Exception as exc:
                        log_trade(f"{ticker}: ошибка входа {exc}", "error")
            else:
                side = position["side"]
                exit_signal = (side == "long" and overbought) or (side == "short" and oversold)
                if exit_signal:
                    direction = "ORDER_DIRECTION_SELL" if side == "long" else "ORDER_DIRECTION_BUY"
                    try:
                        await place_order(
                            token,
                            account_id,
                            instrument_id,
                            position["qty"],
                            direction,
                            "ORDER_TYPE_MARKET" if order_type == "market" else "ORDER_TYPE_LIMIT",
                            last_price if order_type == "limit" else Decimal("0"),
                        )
                        pnl = (
                            (last_price - position["entry"]) * position["qty"]
                            if side == "long"
                            else (position["entry"] - last_price) * position["qty"]
                        )
                        TRADE_STATE["daily_pnl"] += pnl
                        TRADE_STATE["daily_trades"] += 1
                        log_trade(f"{ticker}: выход {direction} pnl={pnl}")
                        TRADE_STATE["positions"].pop(ticker, None)
                    except Exception as exc:
                        log_trade(f"{ticker}: ошибка выхода {exc}", "error")

        await asyncio.sleep(60)
