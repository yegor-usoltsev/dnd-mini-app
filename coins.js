// Монеты D&D 5e (2014). Всё считается в медных монетах — самой мелкой единице,
// поэтому баланс кошелька всегда одно целое число и дробей не возникает.
//
//   1 зм = 10 см   1 см = 10 мм   1 зм = 100 мм
//   1 эм = 5 см    1 зм = 2 эм    1 пм = 10 зм
export const DENOMS = [
  { code: "pp", label: "пм", name: "Платина", copper: 1000 },
  { code: "gp", label: "зм", name: "Золото", copper: 100 },
  { code: "ep", label: "эм", name: "Электрум", copper: 50 },
  { code: "sp", label: "см", name: "Серебро", copper: 10 },
  { code: "cp", label: "мм", name: "Медь", copper: 1 },
];

// Зм, см и мм включены всегда; эм и пм — по желанию партии.
export const BASE_CODES = ["gp", "sp", "cp"];
export const EXTRA_CODES = ["ep", "pp"];

// Разбирает значение переменной EXTRA_COINS: "" | "ep" | "pp" | "ep,pp".
// Возвращает коды активных номиналов в порядке DENOMS.
export function enabledCodes(extraCoins) {
  const extra = String(extraCoins || "")
    .toLowerCase()
    .split(/[\s,]+/)
    .filter((code) => EXTRA_CODES.includes(code));
  const active = new Set([...BASE_CODES, ...extra]);
  return DENOMS.filter((denom) => active.has(denom.code)).map((d) => d.code);
}

// { gp: 25, sp: 4 } -> 2540
export function toCopper(coins) {
  let total = 0;
  for (const denom of DENOMS) {
    total += (Number(coins?.[denom.code]) || 0) * denom.copper;
  }
  return total;
}

// Раскладывает сумму по включённым номиналам, начиная с самого крупного.
// Каждый номинал делится на следующий нацело (1000/100, 100/50, 50/10, 10/1),
// поэтому жадный размен всегда даёт минимальное число монет.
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

// 14382 -> "143 зм 8 см 2 мм"
export function formatCoins(copper, enabled = BASE_CODES, emptyText = "пусто") {
  const parts = splitCoins(copper, enabled);
  if (!parts.length) {
    return emptyText;
  }
  return parts.map((part) => `${part.count} ${part.label}`).join(" ");
}

// Показывает монеты ровно так, как их ввели: { sp: 5 } -> "5 см".
// Нужно для истории — запись не должна пересчитываться под текущий набор
// номиналов, иначе «5 см» однажды превратится в «1 эм».
export function formatEnteredCoins(coins, emptyText = "пусто") {
  const parts = DENOMS.filter((denom) => Number(coins?.[denom.code]) > 0).map(
    (denom) => `${Number(coins[denom.code])} ${denom.label}`,
  );
  return parts.length ? parts.join(" ") : emptyText;
}

// Неотрицательное целое из поля ввода. Пустая строка — это ноль,
// любой мусор — null, чтобы форма могла показать ошибку.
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

// Приводит присланный клиентом объект монет к целым неотрицательным числам,
// оставляя только включённые номиналы. Возвращает null, если что-то не число.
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
