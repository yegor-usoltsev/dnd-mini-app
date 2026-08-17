import { describe, expect, test } from "bun:test";
import {
  BASE_CODES,
  enabledCodes,
  formatCoins,
  formatEnteredCoins,
  parseCount,
  sanitizeCoins,
  splitCoins,
  toCopper,
} from "./coins.js";

const ALL = ["pp", "gp", "ep", "sp", "cp"];

describe("соотношения монет из правил", () => {
  test("1 зм = 10 см", () => {
    expect(toCopper({ gp: 1 })).toBe(toCopper({ sp: 10 }));
  });

  test("1 см = 10 мм", () => {
    expect(toCopper({ sp: 1 })).toBe(toCopper({ cp: 10 }));
  });

  test("1 зм = 100 мм", () => {
    expect(toCopper({ gp: 1 })).toBe(toCopper({ cp: 100 }));
  });

  test("1 эм = 5 см", () => {
    expect(toCopper({ ep: 1 })).toBe(toCopper({ sp: 5 }));
  });

  test("1 зм = 2 эм", () => {
    expect(toCopper({ gp: 1 })).toBe(toCopper({ ep: 2 }));
  });

  test("1 пм = 10 зм", () => {
    expect(toCopper({ pp: 1 })).toBe(toCopper({ gp: 10 }));
  });
});

describe("toCopper", () => {
  test("складывает номиналы", () => {
    expect(toCopper({ gp: 25, sp: 4 })).toBe(2540);
  });

  test("пустое и мусорное считает нулём", () => {
    expect(toCopper({})).toBe(0);
    expect(toCopper(null)).toBe(0);
    expect(toCopper({ gp: "оно" })).toBe(0);
  });

  test("принимает строки из полей ввода", () => {
    expect(toCopper({ gp: "25", sp: "4" })).toBe(2540);
  });
});

describe("splitCoins", () => {
  test("раскладывает по зм/см/мм", () => {
    expect(splitCoins(14382, BASE_CODES)).toEqual([
      { code: "gp", label: "зм", count: 143 },
      { code: "sp", label: "см", count: 8 },
      { code: "cp", label: "мм", count: 2 },
    ]);
  });

  test("пропускает нулевые номиналы", () => {
    expect(splitCoins(500, BASE_CODES)).toEqual([
      { code: "gp", label: "зм", count: 5 },
    ]);
  });

  test("пустой кошелёк — пустая раскладка", () => {
    expect(splitCoins(0, BASE_CODES)).toEqual([]);
  });

  test("с эм и пм использует крупные номиналы", () => {
    expect(splitCoins(14382, ALL)).toEqual([
      { code: "pp", label: "пм", count: 14 },
      { code: "gp", label: "зм", count: 3 },
      { code: "ep", label: "эм", count: 1 },
      { code: "sp", label: "см", count: 3 },
      { code: "cp", label: "мм", count: 2 },
    ]);
  });

  test("выключенный номинал не появляется в раскладке", () => {
    expect(splitCoins(50, BASE_CODES)).toEqual([
      { code: "sp", label: "см", count: 5 },
    ]);
    expect(splitCoins(50, ALL)).toEqual([
      { code: "ep", label: "эм", count: 1 },
    ]);
  });

  test("раскладка не теряет и не создаёт монеты", () => {
    for (const enabled of [BASE_CODES, ALL]) {
      for (const copper of [1, 9, 49, 99, 100, 999, 1000, 123456]) {
        const sum = splitCoins(copper, enabled).reduce(
          (acc, part) =>
            acc +
            part.count *
              (part.code === "cp" ? 1 : toCopper({ [part.code]: 1 })),
          0,
        );
        expect(sum).toBe(copper);
      }
    }
  });

  test("отрицательные и дробные значения не ломают раскладку", () => {
    expect(splitCoins(-100, BASE_CODES)).toEqual([]);
    expect(splitCoins(10.9, BASE_CODES)).toEqual([
      { code: "sp", label: "см", count: 1 },
    ]);
  });
});

describe("formatCoins", () => {
  test("собирает человеческую строку", () => {
    expect(formatCoins(14382, BASE_CODES)).toBe("143 зм 8 см 2 мм");
  });

  test("ноль показывает словом", () => {
    expect(formatCoins(0, BASE_CODES)).toBe("пусто");
    expect(formatCoins(0, BASE_CODES, "0 зм")).toBe("0 зм");
  });
});

describe("formatEnteredCoins", () => {
  test("показывает монеты как их ввели, без пересчёта", () => {
    expect(formatEnteredCoins({ sp: 5 })).toBe("5 см");
    expect(formatEnteredCoins({ gp: 25, sp: 4 })).toBe("25 зм 4 см");
    expect(formatEnteredCoins({ sp: 15 })).toBe("15 см");
  });

  test("порядок номиналов от крупного к мелкому", () => {
    expect(formatEnteredCoins({ cp: 2, pp: 1, gp: 3 })).toBe("1 пм 3 зм 2 мм");
  });

  test("пустое значение", () => {
    expect(formatEnteredCoins({})).toBe("пусто");
  });
});

describe("автоматический размен", () => {
  // В кошельке только золото, а тратят серебро — операция всё равно проходит,
  // потому что хранится общий эквивалент, а не физические стопки монет.
  test("золото размениваетcя под серебряную трату", () => {
    const balance = toCopper({ gp: 5 });
    const spend = toCopper({ sp: 4 });
    expect(spend <= balance).toBe(true);
    expect(formatCoins(balance - spend, BASE_CODES)).toBe("4 зм 6 см");
  });

  test("нельзя потратить больше общего эквивалента", () => {
    const balance = toCopper({ gp: 5 });
    expect(toCopper({ gp: 5, cp: 1 }) <= balance).toBe(false);
  });
});

describe("enabledCodes", () => {
  test("по умолчанию только зм/см/мм", () => {
    expect(enabledCodes("")).toEqual(["gp", "sp", "cp"]);
    expect(enabledCodes(undefined)).toEqual(["gp", "sp", "cp"]);
  });

  test("включает электрум и платину", () => {
    expect(enabledCodes("ep")).toEqual(["gp", "ep", "sp", "cp"]);
    expect(enabledCodes("ep,pp")).toEqual(["pp", "gp", "ep", "sp", "cp"]);
    expect(enabledCodes("PP, EP")).toEqual(["pp", "gp", "ep", "sp", "cp"]);
  });

  test("игнорирует неизвестные коды", () => {
    expect(enabledCodes("gold,ep,мусор")).toEqual(["gp", "ep", "sp", "cp"]);
  });
});

describe("parseCount", () => {
  test("читает целые числа", () => {
    expect(parseCount("25")).toBe(25);
    expect(parseCount(" 7 ")).toBe(7);
    expect(parseCount("")).toBe(0);
  });

  test("отвергает мусор", () => {
    expect(parseCount("-1")).toBe(null);
    expect(parseCount("2.5")).toBe(null);
    expect(parseCount("много")).toBe(null);
  });
});

describe("sanitizeCoins", () => {
  test("оставляет только положительные числа", () => {
    expect(sanitizeCoins({ gp: "25", sp: "0", cp: "" }, BASE_CODES)).toEqual({
      gp: 25,
    });
  });

  test("отвергает выключенные номиналы", () => {
    expect(sanitizeCoins({ pp: 1 }, BASE_CODES)).toBe(null);
    expect(sanitizeCoins({ pp: 1 }, ALL)).toEqual({ pp: 1 });
  });

  test("нулевой выключенный номинал не мешает", () => {
    expect(sanitizeCoins({ gp: 1, pp: 0 }, BASE_CODES)).toEqual({ gp: 1 });
  });

  test("отвергает мусор", () => {
    expect(sanitizeCoins({ gp: "-5" }, BASE_CODES)).toBe(null);
  });
});
