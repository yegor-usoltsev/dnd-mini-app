import { formatCoins, sanitizeCoins, toCopper } from "./coins.js";

export function applyTransaction(wallet, body, me, enabled) {
  const { type, itemId } = body;
  const requestId = String(body.requestId || crypto.randomUUID()).slice(0, 64);
  if (wallet.txs.some((tx) => tx.requestId === requestId)) return { wallet };

  if (!["spend", "add", "find", "sell", "remove"].includes(type)) {
    return { error: "Неизвестная операция" };
  }
  const coins = sanitizeCoins(body.coins, enabled);
  if (!coins) return { error: "Монеты введены неверно" };
  const value = toCopper(coins);
  if (!value && !["find", "remove"].includes(type)) {
    return { error: "Укажи хотя бы одну монету" };
  }
  if (type === "spend" && value > wallet.copper) {
    return {
      error: `В кошельке столько нет — только ${formatCoins(wallet.copper, enabled)}`,
    };
  }

  const id = crypto.randomUUID();
  let items = wallet.items;
  let comment = String(body.comment || "")
    .trim()
    .slice(0, 120);
  if (type === "find") {
    if (!comment) return { error: "Укажи название сокровища" };
    items = [{ id, name: comment, estimate: coins }, ...items];
  } else if (type === "sell" || type === "remove") {
    const item = items.find((entry) => entry.id === itemId);
    if (!item) return { error: "Сокровища уже нет в списке. Обнови кошелёк." };
    if (type === "remove" && value)
      return { error: "Для продажи укажи цену в разделе «Продать»" };
    comment = item.name;
    items = items.filter((entry) => entry.id !== itemId);
  } else if (!comment) {
    return { error: "Напиши, за что монеты" };
  }

  const copper = type === "find" ? 0 : value;
  const balanceAfter = wallet.copper + (type === "spend" ? -copper : copper);
  const tx = {
    id,
    requestId,
    userId: me.id,
    displayName: me.name,
    type,
    comment,
    coins: type === "find" ? {} : coins,
    ...(type === "find" ? { estimate: coins } : {}),
    ...(type === "sell" || type === "remove" ? { itemId } : {}),
    copper,
    balanceAfter,
    createdAt: new Date().toISOString(),
  };
  return {
    wallet: {
      copper: balanceAfter,
      items,
      txs: [...wallet.txs, tx].slice(-200),
    },
    tx,
  };
}

export function transactionTitle(tx) {
  switch (tx.type) {
    case "find":
      return `Находка: ${tx.comment}`;
    case "sell":
      return `Продажа: ${tx.comment}`;
    case "remove":
      return `Убрали из сокровищ: ${tx.comment}`;
    default:
      return tx.comment;
  }
}
