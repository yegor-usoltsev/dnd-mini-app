import { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  DENOMS,
  formatCoins,
  formatEnteredCoins,
  parseCount,
  toCopper,
} from "./coins.js";
import { transactionTitle } from "./wallet.js";
import "./styles.css";

const tg = typeof window === "undefined" ? null : window.Telegram?.WebApp;

function App() {
  const [state, setState] = useState(null);
  const [error, setError] = useState("");
  const [screen, setScreen] = useState("wallet");
  const [draft, setDraft] = useState(null);

  const refresh = useCallback(async () => {
    const result = await callApi("/api/state", {});
    if (result.ok) {
      setState(result.data);
    } else {
      setError(result.error);
    }
  }, []);

  useEffect(() => {
    const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
    const syncTheme = () => {
      document.documentElement.dataset.theme =
        tg?.colorScheme || (systemTheme.matches ? "dark" : "light");
    };
    syncTheme();
    systemTheme.addEventListener("change", syncTheme);
    tg?.onEvent?.("themeChanged", syncTheme);
    tg?.ready();
    tg?.expand();
    refresh();
    return () => {
      systemTheme.removeEventListener("change", syncTheme);
      tg?.offEvent?.("themeChanged", syncTheme);
    };
  }, [refresh]);

  const openForm = useCallback((type, item) => {
    setError("");
    setDraft({ type, item, coins: {}, comment: "", requestId: newId() });
    setScreen("form");
  }, []);

  const goHome = useCallback(() => {
    setError("");
    setScreen("wallet");
  }, []);

  const submit = useCallback(async (formDraft) => {
    setError("");
    const result = await callApi("/api/transaction", {
      type: formDraft.type,
      itemId: formDraft.item?.id,
      coins: formDraft.coins,
      comment: formDraft.comment.trim(),
      requestId: formDraft.requestId,
    });
    if (!result.ok) {
      setError(result.error);
      tg?.HapticFeedback?.notificationOccurred?.("error");
      return false;
    }
    setState(result.data);
    tg?.HapticFeedback?.notificationOccurred?.("success");
    setScreen("wallet");
    return true;
  }, []);

  if (!state) {
    return <LoadingScreen error={error} />;
  }

  if (screen === "form") {
    return (
      <FormScreen
        draft={draft}
        error={error}
        onCancel={goHome}
        onChange={setDraft}
        onSubmit={submit}
        setError={setError}
        state={state}
      />
    );
  }

  if (screen === "history") {
    return <HistoryScreen onBack={goHome} />;
  }

  return (
    <WalletScreen
      openForm={openForm}
      onHistory={() => setScreen("history")}
      state={state}
    />
  );
}

function WalletCard({ children }) {
  return (
    <section className="card hero">
      <img src={WALLET_AVATAR} className="wallet-icon" alt="" />
      <h1>Кошелёк партии</h1>
      {children}
    </section>
  );
}

function LoadingScreen({ error }) {
  return (
    <main className="screen">
      <WalletCard>{error || "Загружаем…"}</WalletCard>
    </main>
  );
}

function WalletScreen({ state, openForm, onHistory }) {
  useTelegramMainButton(null);
  useTelegramBackButton(null);

  return (
    <main className="screen">
      <WalletCard>
        <div className="balance-label">Доступно</div>
        <div className="coin-parts">
          {state.balance.parts.length ? (
            state.balance.parts.map((part) => (
              <span className="coin-part" data-code={part.code} key={part.code}>
                {part.count}
                <span className="coin-part-label">{part.label}</span>
              </span>
            ))
          ) : (
            <span className="muted">Кошелёк пуст</span>
          )}
        </div>
        <div className="actions two">
          <button className="button primary" onClick={() => openForm("add")}>
            <span aria-hidden="true">+</span>Добавить
          </button>
          <button
            className="button secondary"
            disabled={!state.balance.copper}
            onClick={() => openForm("spend")}
          >
            <span aria-hidden="true">−</span>Потратить
          </button>
        </div>
      </WalletCard>
      <section className="card">
        <div className="section-header">
          <h2>
            <svg
              aria-hidden="true"
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.65"
              strokeLinejoin="round"
            >
              <path d="M2 9 7 3H17L22 9 12 21Z M2 9H22 M12 21 8 9 11 3 M12 21 16 9 13 3" />
            </svg>
            Сокровища <span>{state.items.length}</span>
          </h2>
          <button className="link" onClick={() => openForm("find")}>
            Добавить
          </button>
        </div>
        {state.items.length ? (
          <div className="tx-list">
            {state.items.map((item) => (
              <div className="item-row" key={item.id}>
                <svg
                  className="artifact"
                  aria-hidden="true"
                  viewBox="0 0 64 60"
                >
                  <path fill="#ffcf82" d="M3 21 16 6H47L61 21 32 55Z" />
                  <path fill="#ac6124" d="M3 21H61L32 55Z" />
                  <path fill="#f1a438" d="M17 21 26 6H39L47 21 32 55Z" />
                  <path fill="#ffe2a0" d="M17 21 26 6H39L47 21Z" />
                  <path fill="#e38b2c" d="M32 55 3 21H17Z" />
                  <path fill="#c1752e" d="M47 21 39 6H47L61 21Z" />
                  <path fill="#fff3d5" d="M3 21 16 6 26 6 17 21Z" />
                  <path fill="#ffd98a" d="M17 21H47L25 37Z" />
                </svg>
                <div className="tx-text">
                  <div className="tx-title">{item.name}</div>
                  <div className="tx-meta">
                    {toCopper(item.estimate)
                      ? "Оценка: " + formatEnteredCoins(item.estimate)
                      : "Без оценки"}
                  </div>
                </div>
                <button className="link" onClick={() => openForm("sell", item)}>
                  Продать
                </button>
              </div>
            ))}
          </div>
        ) : null}
        <div className="hint item-hint">
          {!state.items.length && "Здесь можно хранить находки. "}Оценка не
          входит в баланс до продажи.
        </div>
      </section>
      <section className="card">
        <div className="section-header">
          <h2>Операции</h2>
          {state.total > 0 && (
            <button className="link" onClick={onHistory}>
              Все операции
            </button>
          )}
        </div>
        {state.recent.length ? (
          <div className="tx-list">
            {state.recent.map((tx) => (
              <TxRow key={tx.id} tx={tx} />
            ))}
          </div>
        ) : (
          <div className="empty">Пока нет операций</div>
        )}
      </section>
    </main>
  );
}

function FormScreen({
  state,
  draft,
  onChange,
  onCancel,
  onSubmit,
  error,
  setError,
}) {
  const [saving, setSaving] = useState(false);

  const spending = draft.type === "spend";
  const finding = draft.type === "find";
  const selling = draft.type === "sell";
  const removing = draft.type === "remove";
  const coins = readDraftCoins(draft, state.enabled);
  const copper = coins && toCopper(coins);
  const enough = !spending || copper <= state.balance.copper;
  const valid =
    coins !== null &&
    (finding || removing || copper > 0) &&
    (draft.item || Boolean(draft.comment.trim())) &&
    enough;
  const actionLabel = {
    spend: "Потратить",
    add: "Добавить",
    find: "Добавить сокровище",
    sell: "Продать",
    remove: "Убрать без продажи",
  }[draft.type];

  const update = (patch) => {
    setError("");
    onChange((current) => ({ ...current, ...patch }));
  };

  const handleSave = useCallback(async () => {
    if (!valid || saving) {
      return;
    }
    setSaving(true);
    tg?.HapticFeedback?.impactOccurred?.("medium");
    const ok = await onSubmit(draft);
    if (!ok) {
      setSaving(false);
    }
  }, [valid, saving, draft, onSubmit]);

  useTelegramMainButton({
    text: saving ? "Сохраняем…" : actionLabel,
    onClick: handleSave,
    enabled: valid && !saving,
  });
  useTelegramBackButton(saving ? null : onCancel);

  const rest = spending ? state.balance.copper - (copper || 0) : null;

  return (
    <main className="screen">
      <section className="card">
        <h2>
          {draft.item
            ? draft.item.name
            : finding
              ? actionLabel
              : actionLabel + " монеты"}
        </h2>
        {removing ? (
          <p>Убрать предмет из сокровищ? Монеты в кошелёк не поступят.</p>
        ) : (
          <>
            {!draft.item && (
              <label className="field">
                {finding
                  ? "Название"
                  : spending
                    ? "На что потратили?"
                    : "Откуда монеты?"}
                <input
                  autoComplete="off"
                  maxLength={120}
                  disabled={saving}
                  onChange={(e) => update({ comment: e.target.value })}
                  placeholder={
                    finding
                      ? "Рубиновый перстень"
                      : spending
                        ? "Зелья лечения"
                        : "Награда за контракт"
                  }
                  value={draft.comment}
                />
              </label>
            )}
            {selling && (
              <p className="hint">
                Оценка: {formatEnteredCoins(draft.item.estimate, "неизвестна")}.
                В кошелёк поступит только цена продажи.
              </p>
            )}
            <div className="field">
              {finding
                ? "Оценка · необязательно"
                : selling
                  ? "Цена продажи"
                  : "Сумма"}
            </div>
            <div className="coin-inputs">
              {state.enabled.map((code) => {
                const denom = DENOMS.find((d) => d.code === code);
                return (
                  <label className="coin-field" key={code}>
                    <span className="coin-label">
                      <span className="coin-short">{denom.label}</span>
                      <span className="coin-name">{denom.name}</span>
                    </span>
                    <input
                      autoComplete="off"
                      inputMode="numeric"
                      disabled={saving}
                      onChange={(e) =>
                        update({
                          coins: { ...draft.coins, [code]: e.target.value },
                        })
                      }
                      placeholder="0"
                      type="text"
                      value={draft.coins[code] || ""}
                    />
                  </label>
                );
              })}
            </div>

            {coins === null ? (
              <div className="alert">Введи целые числа от 0 до 999 999 999</div>
            ) : finding ? (
              <p className="hint">
                Оценка не пополнит кошелёк. При продаже укажи, сколько заплатил
                торговец.
              </p>
            ) : (
              <div className={spending ? "negative" : "positive"}>
                {previewAmount(coins, spending)}
              </div>
            )}
            {spending && enough && copper > 0 ? (
              <div className="hint">
                Останется: {formatCoins(rest, state.enabled, "пусто")}
              </div>
            ) : null}
            {spending && !enough ? (
              <div className="alert">
                В кошельке столько нет — только{" "}
                {formatCoins(state.balance.copper, state.enabled)}
              </div>
            ) : null}
          </>
        )}
        {error && <div className="alert">{error}</div>}
        {!tg?.initData && (
          <button
            className="button primary"
            disabled={!valid || saving}
            onClick={handleSave}
          >
            {saving ? "Сохраняем…" : actionLabel}
          </button>
        )}
        {selling && (
          <button
            className="link danger"
            disabled={saving}
            onClick={() => update({ type: "remove", coins: {} })}
          >
            Убрать без продажи…
          </button>
        )}
        <button className="link" disabled={saving} onClick={onCancel}>
          Отмена
        </button>
      </section>
    </main>
  );
}

function HistoryScreen({ onBack }) {
  const [history, setHistory] = useState(null);
  const [error, setError] = useState("");

  useTelegramMainButton(null);
  useTelegramBackButton(onBack);

  useEffect(() => {
    let alive = true;
    callApi("/api/history", {}).then((result) => {
      if (!alive) {
        return;
      }
      if (result.ok) {
        setHistory(result.data.history);
      } else {
        setError(result.error);
      }
    });
    return () => {
      alive = false;
    };
  }, []);

  return (
    <main className="screen">
      <section className="card">
        <h2>Все операции</h2>
        {error ? <div className="alert">{error}</div> : null}
        {history === null && !error ? (
          <div className="empty">Загружаем…</div>
        ) : null}
        {history?.length === 0 ? (
          <div className="empty">Пока ничего не происходило</div>
        ) : null}
        {history?.length ? (
          <div className="tx-list">
            {groupByDay(history).map((group) => (
              <div className="tx-group" key={group.day}>
                <div className="tx-day">{group.day}</div>
                {group.items.map((tx) => (
                  <TxRow key={tx.id} tx={tx} withTime />
                ))}
              </div>
            ))}
          </div>
        ) : null}
      </section>

      {tg?.initData ? null : (
        <div className="actions">
          <button className="button secondary" onClick={onBack} type="button">
            Назад
          </button>
        </div>
      )}
    </main>
  );
}

function TxRow({ tx, withTime }) {
  const spending = tx.type === "spend";
  const amount =
    tx.type === "find"
      ? toCopper(tx.estimate)
        ? "≈ " + formatEnteredCoins(tx.estimate)
        : ""
      : tx.type === "remove"
        ? ""
        : (spending ? "−" : "+") + formatEnteredCoins(tx.coins);
  return (
    <div className="tx-row">
      <Avatar name={tx.displayName} />
      <div className="tx-text">
        <div className="tx-title">{transactionTitle(tx)}</div>
        <div className="tx-meta">
          {tx.displayName} ·{" "}
          {withTime ? formatTime(tx.createdAt) : formatDay(tx.createdAt)}
        </div>
      </div>
      {amount && (
        <strong
          className={`tx-amount ${tx.type === "find" ? "estimate" : spending ? "negative" : "positive"}`}
        >
          {amount}
        </strong>
      )}
    </div>
  );
}

function Avatar({ name }) {
  const initial = (name || "?").trim().charAt(0).toUpperCase() || "?";
  return (
    <div aria-hidden="true" className="avatar">
      {initial}
    </div>
  );
}

// --- Данные и формат --------------------------------------------------------

function readDraftCoins(draft, enabled) {
  const coins = {};
  for (const code of enabled) {
    const count = parseCount(draft.coins[code]);
    if (count === null) {
      return null;
    }
    coins[code] = count;
  }
  return coins;
}

// Превью показывает ровно введённые монеты, а не их размен.
function previewAmount(coins, spending) {
  if (coins === null) {
    return "не число";
  }
  if (toCopper(coins) <= 0) {
    return "—";
  }
  return `${spending ? "−" : "+"}${formatEnteredCoins(coins)}`;
}

function groupByDay(history) {
  const groups = [];
  for (const tx of history) {
    const day = formatDay(tx.createdAt, true);
    const last = groups[groups.length - 1];
    if (last && last.day === day) {
      last.items.push(tx);
    } else {
      groups.push({ day, items: [tx] });
    }
  }
  return groups;
}

function formatDay(iso, long = false) {
  const date = new Date(iso);
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString("ru-RU", {
    day: "numeric",
    month: long ? "long" : "short",
    ...(sameYear ? {} : { year: "numeric" }),
  });
}

function formatTime(iso) {
  return new Date(iso).toLocaleTimeString("ru-RU", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function newId() {
  return crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`;
}

async function callApi(path, body) {
  try {
    const response = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...body, initData: tg?.initData || "" }),
    });
    const payload = await response.json();
    if (!(response.ok && payload.ok)) {
      return { ok: false, error: payload.error || "Не получилось" };
    }
    return { ok: true, data: payload };
  } catch (e) {
    return { ok: false, error: e.message || "Нет связи" };
  }
}

// --- Кнопки Telegram --------------------------------------------------------

function useTelegramMainButton(config) {
  const onClickRef = useRef(config?.onClick);
  useEffect(() => {
    onClickRef.current = config?.onClick;
  }, [config?.onClick]);

  const text = config?.text || "";
  const enabled = config ? config.enabled !== false : false;

  useEffect(() => {
    const button = tg?.MainButton;
    if (!button) {
      return;
    }
    if (!text) {
      button.hide();
      return;
    }
    button.setText(text);
    if (enabled) {
      button.enable();
    } else {
      button.disable();
    }
    button.show();
    const handler = () => onClickRef.current?.();
    button.onClick(handler);
    return () => {
      button.offClick(handler);
    };
  }, [text, enabled]);
}

function useTelegramBackButton(onClick) {
  const onClickRef = useRef(onClick);
  useEffect(() => {
    onClickRef.current = onClick;
  }, [onClick]);

  useEffect(() => {
    const button = tg?.BackButton;
    if (!button) {
      return;
    }
    if (!onClick) {
      button.hide();
      return;
    }
    const handler = () => onClickRef.current?.();
    button.onClick(handler);
    button.show();
    return () => {
      button.offClick(handler);
      button.hide();
    };
  }, [onClick]);
}

createRoot(document.getElementById("root")).render(<App />);
