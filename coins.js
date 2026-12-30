// Курсы D&D 5e (2014). Баланс хранится в меди, поэтому дробей не бывает.
export const DENOMS = [
  { code: "pp", label: "пм", name: "Платина", copper: 1000 },
  { code: "gp", label: "зм", name: "Золото", copper: 100 },
  { code: "ep", label: "эм", name: "Электрум", copper: 50 },
  { code: "sp", label: "см", name: "Серебро", copper: 10 },
  { code: "cp", label: "мм", name: "Медь", copper: 1 },
];

export const BASE_CODES = ["gp", "sp", "cp"];
export const EXTRA_CODES = ["ep", "pp"];

export function enabledCodes(extraCoins) {
  const extra = String(extraCoins || "")
    .toLowerCase()
    .split(/[\s,]+/)
    .filter((code) => EXTRA_CODES.includes(code));
  const active = new Set([...BASE_CODES, ...extra]);
  return DENOMS.filter((denom) => active.has(denom.code)).map((d) => d.code);
}

export function toCopper(coins) {
  let total = 0;
  for (const denom of DENOMS) {
    total += (Number(coins?.[denom.code]) || 0) * denom.copper;
  }
  return total;
}

// Каждый номинал делится на следующий нацело, поэтому жадный размен
// всегда даёт минимальное число монет.
export function splitCoins(copper, enabled = BASE_CODES) {
  const active = new Set(enabled);
  let rest = Math.max(0, Math.trunc(copper) || 0);
  const parts = [];
  for (const denom of DENOMS) {
    if (!active.has(denom.code)) {
      continue;
    }
    const count = Math.floor(rest / denom.copper);
    rest -= count * denom.copper;
    if (count > 0) {
      parts.push({ code: denom.code, label: denom.label, count });
    }
  }
  return parts;
}

export function formatCoins(copper, enabled = BASE_CODES, emptyText = "пусто") {
  const parts = splitCoins(copper, enabled);
  if (!parts.length) {
    return emptyText;
  }
  return parts.map((part) => `${part.count} ${part.label}`).join(" ");
}

// Без пересчёта под текущий набор номиналов: иначе «5 см» станет «1 эм».
export function formatEnteredCoins(coins, emptyText = "пусто") {
  const parts = DENOMS.filter((denom) => Number(coins?.[denom.code]) > 0).map(
    (denom) => `${Number(coins[denom.code])} ${denom.label}`,
  );
  return parts.length ? parts.join(" ") : emptyText;
}

export function parseCount(value) {
  const normalized = String(value ?? "").trim();
  if (!normalized) {
    return 0;
  }
  if (!/^\d{1,9}$/.test(normalized)) {
    return null;
  }
  return Number(normalized);
}

export function sanitizeCoins(coins, enabled = BASE_CODES) {
  const active = new Set(enabled);
  const result = {};
  for (const denom of DENOMS) {
    const raw = coins?.[denom.code];
    if (raw === undefined || raw === null || raw === "") {
      continue;
    }
    const count = parseCount(raw);
    if (count === null) {
      return null;
    }
    if (count > 0) {
      if (!active.has(denom.code)) {
        return null;
      }
      result[denom.code] = count;
    }
  }
  return result;
}
