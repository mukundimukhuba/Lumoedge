/** Normalize MT5 OpenedOrders / OrderHistory payloads for Trades running + history. */

export type Mt5TradeDirection = "buy" | "sell";

export type Mt5LivePosition = {
  ticket: string;
  symbol: string;
  direction: Mt5TradeDirection;
  lots: number;
  openPrice: number;
  openTime: string | null;
  stopLoss: number | null;
  takeProfit: number | null;
  profit: number;
  swap: number;
  comment: string | null;
  state: string | null;
};

export type Mt5HistoryTrade = {
  ticket: string;
  symbol: string;
  direction: Mt5TradeDirection;
  lots: number;
  openPrice: number;
  closePrice: number | null;
  openTime: string | null;
  closeTime: string | null;
  profit: number;
  comment: string | null;
  detail: string;
};

export type Mt5TradesSnapshot = {
  openCount: number;
  openProfit: number;
  positions: Mt5LivePosition[];
  history: Mt5HistoryTrade[];
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function asString(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

function isUnsetTime(value: string | null): boolean {
  if (!value) return true;
  return (
    value.startsWith("0001-01-01") ||
    value.startsWith("1970-01-01T00:00:00") ||
    value === "0"
  );
}

function normalizeTime(value: unknown): string | null {
  const raw = asString(value);
  if (!raw || isUnsetTime(raw)) return null;
  return raw;
}

/** Buy=0 / Sell=1 (and string enums from live bridge). */
export function directionFromOrderType(orderType: unknown): Mt5TradeDirection | null {
  if (typeof orderType === "number") {
    if (orderType === 0) return "buy";
    if (orderType === 1) return "sell";
    return null;
  }
  if (typeof orderType === "string") {
    const lower = orderType.trim().toLowerCase();
    if (lower === "buy" || lower === "buylimit" || lower === "buystop" || lower === "0") {
      return "buy";
    }
    if (lower === "sell" || lower === "selllimit" || lower === "sellstop" || lower === "1") {
      return "sell";
    }
  }
  return null;
}

function directionFromDealType(dealType: unknown): Mt5TradeDirection | null {
  if (typeof dealType === "number") {
    if (dealType === 0) return "buy";
    if (dealType === 1) return "sell";
    return null;
  }
  if (typeof dealType === "string") {
    const lower = dealType.trim().toLowerCase();
    if (lower.includes("buy")) return "buy";
    if (lower.includes("sell")) return "sell";
  }
  return null;
}

function resolveDirection(row: Record<string, unknown>): Mt5TradeDirection | null {
  return (
    directionFromOrderType(row.orderType ?? row.OrderType ?? row.type) ||
    directionFromDealType(row.dealType ?? row.DealType)
  );
}

function resolveLots(row: Record<string, unknown>): number {
  const lots =
    asNumber(row.lots) ??
    asNumber(row.Lots) ??
    asNumber(row.closeLots) ??
    asNumber(row.volume);
  return lots != null && lots > 0 ? lots : 0;
}

/** Market positions only — skip pending/limit when orderType is clearly pending. */
function isOpenMarketPosition(row: Record<string, unknown>): boolean {
  const orderType = row.orderType ?? row.OrderType ?? row.type;
  if (typeof orderType === "number") {
    return orderType === 0 || orderType === 1;
  }
  if (typeof orderType === "string") {
    const lower = orderType.trim().toLowerCase();
    if (!lower) return true;
    if (lower.includes("limit") || lower.includes("stop")) return false;
    return lower === "buy" || lower === "sell" || lower === "0" || lower === "1";
  }
  return true;
}

export function normalizeOpenedOrder(raw: unknown): Mt5LivePosition | null {
  const row = asRecord(raw);
  if (!row) return null;
  const ticket = asString(row.ticket ?? row.Ticket ?? row.ticketNumber);
  const symbol = asString(row.symbol ?? row.Symbol);
  const direction = resolveDirection(row);
  if (!ticket || !symbol || !direction) return null;
  if (!isOpenMarketPosition(row)) return null;

  const lots = resolveLots(row);
  if (lots <= 0) return null;

  return {
    ticket,
    symbol,
    direction,
    lots,
    openPrice: asNumber(row.openPrice ?? row.OpenPrice) ?? 0,
    openTime: normalizeTime(row.openTime ?? row.OpenTime),
    stopLoss: (() => {
      const value = asNumber(row.stopLoss ?? row.StopLoss);
      return value && value > 0 ? value : null;
    })(),
    takeProfit: (() => {
      const value = asNumber(row.takeProfit ?? row.TakeProfit);
      return value && value > 0 ? value : null;
    })(),
    profit: asNumber(row.profit ?? row.Profit) ?? 0,
    swap: asNumber(row.swap ?? row.Swap) ?? 0,
    comment: asString(row.comment ?? row.Comment),
    state: asString(row.state ?? row.State),
  };
}

export function normalizeHistoryOrder(raw: unknown): Mt5HistoryTrade | null {
  const row = asRecord(raw);
  if (!row) return null;
  const ticket = asString(row.ticket ?? row.Ticket ?? row.ticketNumber);
  const symbol = asString(row.symbol ?? row.Symbol);
  const direction = resolveDirection(row);
  if (!ticket || !symbol || !direction) return null;

  const lots = resolveLots(row);
  // Prefer closeLots for fully closed fills when lots is zeroed.
  const closeLots = asNumber(row.closeLots ?? row.CloseLots);
  const displayLots = lots > 0 ? lots : closeLots && closeLots > 0 ? closeLots : 0;
  const profit = asNumber(row.profit ?? row.Profit) ?? 0;
  const closePrice = asNumber(row.closePrice ?? row.ClosePrice);
  const openPrice = asNumber(row.openPrice ?? row.OpenPrice) ?? 0;
  const closeTime = normalizeTime(row.closeTime ?? row.CloseTime);
  const openTime = normalizeTime(row.openTime ?? row.OpenTime);
  const comment = asString(row.comment ?? row.Comment);

  // Skip balance/credit adjustments with no market symbol side effects already filtered
  // by direction — still require a close or open price for a trade-like row.
  if (!closeTime && displayLots <= 0) return null;

  const detailParts = [
    `${direction.toUpperCase()} ${symbol}`,
    displayLots > 0 ? `${displayLots} lot` : null,
    closePrice != null && closePrice > 0 ? `close ${closePrice}` : null,
    `P/L ${profit.toFixed(2)}`,
    comment,
  ].filter(Boolean);

  return {
    ticket,
    symbol,
    direction,
    lots: displayLots,
    openPrice,
    closePrice,
    openTime,
    closeTime,
    profit,
    comment,
    detail: detailParts.join(" · "),
  };
}

export function extractOrdersArray(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  const row = asRecord(raw);
  if (!row) return [];
  if (Array.isArray(row.orders)) return row.orders;
  if (Array.isArray(row.Orders)) return row.Orders;
  if (Array.isArray(row.positions)) return row.positions;
  if (Array.isArray(row.Positions)) return row.Positions;
  return [];
}

export function buildTradesSnapshot(
  openedRaw: unknown,
  historyRaw: unknown,
): Mt5TradesSnapshot {
  const positions = extractOrdersArray(openedRaw)
    .map(normalizeOpenedOrder)
    .filter((row): row is Mt5LivePosition => row !== null);

  const history = extractOrdersArray(historyRaw)
    .map(normalizeHistoryOrder)
    .filter((row): row is Mt5HistoryTrade => row !== null)
    // Prefer most recent first (close time, else open time).
    .sort((a, b) => {
      const aKey = a.closeTime || a.openTime || "";
      const bKey = b.closeTime || b.openTime || "";
      return bKey.localeCompare(aKey);
    });

  const openProfit = positions.reduce((sum, row) => sum + row.profit, 0);

  return {
    openCount: positions.length,
    openProfit,
    positions,
    history,
  };
}

/** Africa/Johannesburg calendar day bounds for OrderHistory from/to. */
export function johannesburgDayBounds(date = new Date()): { from: string; to: string } {
  const dayKey = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Johannesburg",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);

  // OrderHistory expects local-ish ISO without offset; use SAST day window.
  return {
    from: `${dayKey}T00:00:00`,
    to: `${dayKey}T23:59:59`,
  };
}

export function formatPositionLine(position: Mt5LivePosition): string {
  const pnl = position.profit >= 0 ? `+${position.profit.toFixed(2)}` : position.profit.toFixed(2);
  return `${position.direction.toUpperCase()} ${position.symbol} ${position.lots} · ${pnl}`;
}
