import { Bot, InlineKeyboard, webhookCallback } from "grammy";
import { appHtml } from "./app-html.js";
import {
  enabledCodes,
  formatCoins,
  formatEnteredCoins,
  sanitizeCoins,
  splitCoins,
  toCopper,
} from "./coins.js";

const RECENT_LIMIT = 8;
const MAX_TX = 200;
const MAX_COMMENT = 120;
const WALLET_KEY = "wallet:v1";
const BOT_INFO_KEY = "bot:info:v1";

let cachedBotInfo;

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname.startsWith("/api/")) {
      return handleApi(request, env, ctx, url);
    }
    if (request.method === "GET") {
      return new Response(appHtml, {
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
    if (request.method !== "POST") {
      return new Response("OK");
    }
    return handleWebhook(request, env, url.origin);
  },
};

// --- Telegram-бот -----------------------------------------------------------

async function handleWebhook(request, env, origin) {
  if (
    request.headers.get("X-Telegram-Bot-Api-Secret-Token") !==
    env.WEBHOOK_SECRET
  ) {
    return new Response("Unauthorized", { status: 401 });
  }
  cachedBotInfo ||= await loadBotInfo(env);
  const bot = new Bot(
    env.BOT_TOKEN,
    cachedBotInfo ? { botInfo: cachedBotInfo } : {},
  );
  if (!cachedBotInfo) {
    await bot.init();
    cachedBotInfo = bot.botInfo;
    await saveBotInfo(env, cachedBotInfo);
  }
  setupBot(bot, env, origin);
  return webhookCallback(bot, "cloudflare-mod")(request);
}

function setupBot(bot, env, origin) {
  // Доступна всем: без неё не узнать chat_id и user_id для настройки.
  bot.command("whoami", (ctx) =>
    ctx.reply(
      [
        `chat_id: ${ctx.chat?.id ?? ""}`,
        `user_id: ${ctx.from?.id ?? ""}`,
        `username: ${ctx.from?.username ? `@${ctx.from.username}` : ""}`,
        `display_name: ${[ctx.from?.first_name, ctx.from?.last_name].filter(Boolean).join(" ")}`,
      ].join("\n"),
    ),
  );

  bot.use(async (ctx, next) => {
    if (canAccess(ctx, env)) {
      return next();
    }
    if (ctx.callbackQuery) {
      return ctx.answerCallbackQuery({
        text: "Ты не в этой партии.",
        show_alert: true,
      });
    }
    return ctx.reply("Ты не в этой партии.");
  });

  bot.command("start", (ctx) => sendOpenApp(ctx, env, origin));

  bot.command("wallet", async (ctx) => {
    const wallet = await loadWallet(env);
    return ctx.reply(
      `👛 В кошельке: ${formatCoins(wallet.copper, getEnabled(env))}`,
    );
  });
}

function canAccess(ctx, env) {
  const userId = String(ctx.from?.id || "");
  if (!loadUsers(env)[userId]) {
    return false;
  }
  const chatId = String(ctx.chat?.id || "");
  return chatId === String(env.ALLOWED_CHAT_ID) || ctx.chat?.type === "private";
}

function sendOpenApp(ctx, env, origin) {
  const text = "Открой кошелёк партии, чтобы добавить или потратить монеты.";
  if (ctx.chat?.type === "private") {
    return ctx.reply(text, {
      reply_markup: new InlineKeyboard().webApp(
        "Открыть кошелёк",
        env.APP_URL || origin,
      ),
    });
  }

  const botUrl = getBotStartUrl(ctx);
  return ctx.reply(text, {
    reply_markup: botUrl
      ? new InlineKeyboard().url("Открыть кошелёк", botUrl)
      : undefined,
  });
}

function getBotStartUrl(ctx) {
  const username = ctx.me?.username || cachedBotInfo?.username || "";
  return username ? `https://t.me/${username}?startapp=app` : "";
}

// --- API --------------------------------------------------------------------

async function handleApi(request, env, ctx, url) {
  if (request.method !== "POST") {
    return jsonResponse({ ok: false, error: "Метод не поддерживается" }, 405);
  }

  const body = await readJson(request);
  const auth = await verifyInitData(env, body.initData);
  if (!auth.ok) {
    return jsonResponse({ ok: false, error: auth.error }, 401);
  }

  const me = loadUsers(env)[auth.userId];
  if (!me) {
    return jsonResponse({ ok: false, error: "Ты не в этой партии" }, 403);
  }

  if (url.pathname === "/api/state") {
    const wallet = await loadWallet(env);
    return jsonResponse(buildState(env, me, wallet));
  }

  if (url.pathname === "/api/history") {
    const wallet = await loadWallet(env);
    return jsonResponse({
      ok: true,
      history: [...wallet.txs].reverse().map(toPublicTx),
    });
  }

  if (url.pathname === "/api/transaction") {
    return saveTransaction(env, ctx, body, me);
  }

  return jsonResponse({ ok: false, error: "Не найдено" }, 404);
}

async function saveTransaction(env, ctx, body, me) {
  const enabled = getEnabled(env);
  const parsed = parseTransaction(body, me, enabled);
  if (parsed.error) {
    return jsonResponse({ ok: false, error: parsed.error }, 400);
  }

  // Чтение — изменение — запись. У Workers KV нет compare-and-swap, поэтому
  // две операции, поданные в одну и ту же долю секунды, могут наложиться друг
  // на друга. Повтор одного и того же запроса безопасен: он отсеивается по
  // requestId ниже. Подробности — в README, раздел «Как хранятся монеты».
  const wallet = await loadWallet(env);

  const already = wallet.txs.find((tx) => tx.requestId === parsed.requestId);
  if (already) {
    return jsonResponse(buildState(env, me, wallet));
  }

  if (parsed.type === "spend" && parsed.copper > wallet.copper) {
    return jsonResponse(
      {
        ok: false,
        error: `В кошельке столько нет — только ${formatCoins(wallet.copper, enabled)}`,
      },
      400,
    );
  }

  const copper =
    wallet.copper + (parsed.type === "add" ? parsed.copper : -parsed.copper);
  const tx = {
    id: crypto.randomUUID(),
    requestId: parsed.requestId,
    userId: me.id,
    displayName: me.name,
    type: parsed.type,
    coins: parsed.coins,
    copper: parsed.copper,
    comment: parsed.comment,
    createdAt: new Date().toISOString(),
    balanceAfter: copper,
  };

  // Баланс хранится отдельным числом и не пересчитывается из истории,
  // поэтому обрезка старых записей его не искажает.
  const next = { copper, txs: [...wallet.txs, tx].slice(-MAX_TX) };
  await env.WALLET.put(WALLET_KEY, JSON.stringify(next));

  ctx.waitUntil(sendNotification(env, tx).catch(() => {}));
  return jsonResponse(buildState(env, me, next));
}

function parseTransaction(body, me, enabled) {
  const type = body.type === "spend" ? "spend" : "add";
  const comment = String(body.comment || "")
    .trim()
    .slice(0, MAX_COMMENT);
  const requestId = String(body.requestId || crypto.randomUUID()).slice(0, 64);
  const coins = sanitizeCoins(body.coins, enabled);

  if (!coins) {
    return { error: "Монеты введены неверно" };
  }
  const copper = toCopper(coins);
  if (copper <= 0) {
    return { error: "Укажи хотя бы одну монету" };
  }
  if (!comment) {
    return { error: "Напиши, за что монеты" };
  }

  return { type, coins, copper, comment, requestId, userId: me.id };
}

function buildState(env, me, wallet) {
  const enabled = getEnabled(env);
  return {
    ok: true,
    me: { id: me.id, name: me.name },
    enabled,
    balance: {
      copper: wallet.copper,
      parts: splitCoins(wallet.copper, enabled),
    },
    recent: [...wallet.txs].slice(-RECENT_LIMIT).reverse().map(toPublicTx),
    total: wallet.txs.length,
  };
}

function toPublicTx(tx) {
  return {
    id: tx.id,
    userId: tx.userId,
    displayName: tx.displayName,
    type: tx.type,
    coins: tx.coins,
    copper: tx.copper,
    comment: tx.comment,
    createdAt: tx.createdAt,
    balanceAfter: tx.balanceAfter,
  };
}

// --- Хранилище --------------------------------------------------------------

async function loadWallet(env) {
  const stored = await env.WALLET.get(WALLET_KEY, "json");
  return {
    copper: Math.max(0, Math.trunc(Number(stored?.copper)) || 0),
    txs: Array.isArray(stored?.txs) ? stored.txs : [],
  };
}

function loadUsers(env) {
  let parsed;
  try {
    parsed = JSON.parse(env.USERS_JSON || "{}");
  } catch {
    return {};
  }
  return Object.fromEntries(
    Object.entries(parsed).map(([id, user]) => [
      String(id),
      { id: String(id), name: String(user?.name || id) },
    ]),
  );
}

function getEnabled(env) {
  return enabledCodes(env.EXTRA_COINS);
}

// --- Сообщение в группу -----------------------------------------------------

async function sendNotification(env, tx) {
  const enabled = getEnabled(env);
  // Глагола нет намеренно: в русском он изменяется по роду («добавил» /
  // «добавила»), а Telegram пол не сообщает. Имя, знак и сумма понятны и так.
  const emoji = tx.type === "add" ? "🪙" : "💰";
  const sign = tx.type === "add" ? "+" : "−";
  // Сумма показывается ровно теми монетами, какими её ввели, а остаток
  // кошелька — уже разменянным по активным номиналам.
  const amount = `${sign}${formatEnteredCoins(tx.coins)}`;
  const text = [
    `${emoji} *${escapeMarkdown(tx.displayName)}* · ${escapeMarkdown(amount)}`,
    escapeMarkdown(tx.comment),
    "",
    `👛 В кошельке: *${escapeMarkdown(formatCoins(tx.balanceAfter, enabled))}*`,
  ].join("\n");

  await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      chat_id: String(env.ALLOWED_CHAT_ID || ""),
      text,
      parse_mode: "MarkdownV2",
      reply_markup: await buildNotificationReplyMarkup(env),
    }),
  });
}

async function buildNotificationReplyMarkup(env) {
  const username = await getBotUsername(env);
  if (!username) {
    return;
  }
  return {
    inline_keyboard: [
      [
        {
          text: "Открыть кошелёк",
          url: `https://t.me/${username}?startapp=app`,
        },
      ],
    ],
  };
}

async function getBotUsername(env) {
  if (cachedBotInfo?.username) {
    return cachedBotInfo.username;
  }
  const storedBotInfo = await loadBotInfo(env);
  if (storedBotInfo?.username) {
    cachedBotInfo = storedBotInfo;
    return storedBotInfo.username;
  }
  const freshBotInfo = await fetchBotInfo(env);
  if (freshBotInfo?.username) {
    cachedBotInfo = freshBotInfo;
    await saveBotInfo(env, freshBotInfo);
    return freshBotInfo.username;
  }
  return "";
}

async function loadBotInfo(env) {
  return (await env.WALLET.get(BOT_INFO_KEY, "json")) || null;
}

async function saveBotInfo(env, botInfo) {
  await env.WALLET.put(BOT_INFO_KEY, JSON.stringify(botInfo));
}

async function fetchBotInfo(env) {
  try {
    const response = await fetch(
      `https://api.telegram.org/bot${env.BOT_TOKEN}/getMe`,
    );
    const body = await response.json();
    return body.ok ? body.result : null;
  } catch {
    return null;
  }
}

function escapeMarkdown(text) {
  return String(text).replace(/[_*[\]()~`>#+\-=|{}.!\\]/g, "\\$&");
}

// --- Telegram initData ------------------------------------------------------

async function verifyInitData(env, initData) {
  if (!env.BOT_TOKEN) {
    return { ok: false, error: "BOT_TOKEN не задан" };
  }
  if (!initData) {
    return { ok: false, error: "Открой приложение из Telegram" };
  }

  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash) {
    return { ok: false, error: "Нет подписи Telegram" };
  }
  params.delete("hash");

  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");

  const secretKey = await hmacSha256("WebAppData", env.BOT_TOKEN);
  const signature = await hmacSha256(secretKey, dataCheckString);
  if (!safeEqual(toHex(signature), hash)) {
    return { ok: false, error: "Подпись Telegram неверна" };
  }

  let user;
  try {
    user = JSON.parse(params.get("user") || "{}");
  } catch {
    return { ok: false, error: "Не удалось прочитать пользователя Telegram" };
  }
  return user.id
    ? { ok: true, userId: String(user.id) }
    : { ok: false, error: "Telegram не передал пользователя" };
}

async function hmacSha256(key, message) {
  const keyData = typeof key === "string" ? new TextEncoder().encode(key) : key;
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    keyData,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    cryptoKey,
    new TextEncoder().encode(message),
  );
  return new Uint8Array(signature);
}

function safeEqual(a, b) {
  if (a.length !== b.length) {
    return false;
  }
  let result = 0;
  for (let i = 0; i < a.length; i += 1) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return result === 0;
}

function toHex(bytes) {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

// --- Мелочи -----------------------------------------------------------------

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return {};
  }
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}
