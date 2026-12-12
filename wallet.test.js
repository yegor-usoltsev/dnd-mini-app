import { expect, test } from "bun:test";
import { applyTransaction } from "./wallet.js";
import { BASE_CODES } from "./coins.js";

const wallet = { copper: 50, items: [], txs: [] };
const find = { type: "find", comment: "Ruby", coins: { gp: 75 } };
function apply(state, body) {
  return applyTransaction(state, body, { id: "1", name: "Alice" }, BASE_CODES);
}

test("an estimate is not spendable; a sale credits only the agreed price once", () => {
  const found = apply(wallet, find);
  expect(found.tx.copper).toBe(0);
  expect(found.wallet.copper).toBe(50);
  expect(found.wallet.items[0].estimate).toEqual({ gp: 75 });
  expect(
    apply(found.wallet, { type: "spend", comment: "Inn", coins: { gp: 1 } })
      .error,
  ).toBeTruthy();
  const sale = {
    type: "sell",
    itemId: found.tx.id,
    coins: { gp: 54, cp: 3 },
    requestId: "sale",
    comment: "Fake",
  };
  const sold = apply(found.wallet, sale);
  expect(sold.wallet.copper).toBe(5453);
  expect(sold.wallet.items).toEqual([]);
  expect(sold.tx.comment).toBe("Ruby");
  expect(apply(sold.wallet, sale)).toEqual({ wallet: sold.wallet });
  expect(
    apply(sold.wallet, { ...sale, requestId: "other" }).error,
  ).toBeTruthy();
});

test("unpriced finds survive history truncation and can be removed by ID without income", () => {
  const found = apply(wallet, { ...find, coins: {} });
  let state = found.wallet;
  for (let i = 0; i < 200; i++) {
    state = apply(state, {
      type: "add",
      coins: { cp: 1 },
      comment: "Reward",
    }).wallet;
  }
  expect(state.txs).toHaveLength(200);
  expect(state.txs).not.toContain(found.tx);
  const duplicate = apply(state, find);
  const removed = apply(duplicate.wallet, {
    type: "remove",
    itemId: found.tx.id,
  });
  expect(removed.wallet.copper).toBe(250);
  expect(removed.wallet.items.map((item) => item.id)).toEqual([
    duplicate.tx.id,
  ]);
});

test("invalid treasure operations do not create transactions", () => {
  const found = apply(wallet, find);
  for (const body of [
    { ...find, comment: " " },
    { ...find, coins: { sp: -1 } },
    { ...find, coins: { pp: 1 } },
    { type: "sell", itemId: found.tx.id, coins: {} },
    { type: "sell", coins: { gp: 1 } },
    { type: "remove", itemId: found.tx.id, coins: { gp: 1 } },
    { type: "other", comment: "Ruby", coins: { gp: 1 } },
  ])
    expect(apply(found.wallet, body).error).toBeTruthy();
  expect(found.wallet.items).toHaveLength(1);
});
