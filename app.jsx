import { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  DENOMS,
  formatCoins,
  formatEnteredCoins,
  parseCount,
  toCopper,
} from "./coins.js";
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
    tg?.ready();
    tg?.expand();
    refresh();
  }, [refresh]);

  const openForm = useCallback((type) => {
    setError("");
    setDraft(emptyDraft(type));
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
      error={error}
      onAdd={() => openForm("add")}
      onHistory={() => setScreen("history")}
      onSpend={() => openForm("spend")}
      state={state}
    />
  );
}

function LoadingScreen({ error }) {
  return (
    <main className="screen">
      <section className="card">
        <div className="hero">
          <div className="hero-emoji">👛</div>
          <div className="hero-label">Кошелёк партии</div>
          <div className="hero-amount muted">…</div>
        </div>
      </section>
      {error ? <div className="alert">{error}</div> : null}
    </main>
  );
}

function WalletScreen({ state, error, onAdd, onSpend, onHistory }) {
  useTelegramMainButton(null);
  useTelegramBackButton(null);

  const empty = state.balance.copper === 0;

  return (
    <main className="screen">
      <section className="card">
        <div className="hero">
          <div className="hero-emoji">👛</div>
          <div className="hero-label">Кошелёк партии</div>
          <div className={`hero-amount ${empty ? "muted" : ""}`}>
            {empty ? "Кошелёк пуст" : <CoinParts parts={state.balance.parts} />}
          </div>
        </div>

        <div className="actions two">
          <button className="button primary" onClick={onAdd} type="button">
            Добавить
          </button>
          <button
            className="button secondary"
            disabled={empty}
            onClick={onSpend}
            type="button"
          >
            Потратить
          </button>
        </div>
      </section>

      {error ? <div className="alert">{error}</div> : null}

      <section className="card">
        <div className="section-header">Последние операции</div>
        {state.recent.length ? (
          <div className="tx-list">
            {state.recent.map((tx) => (
              <TxRow key={tx.id} tx={tx} />
            ))}
          </div>
        ) : (
          <div className="empty">Пока ничего не происходило</div>
        )}
        {state.total > state.recent.length ? (
          <button className="link" onClick={onHistory} type="button">
            Все операции
          </button>
        ) : null}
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
  const coins = readDraftCoins(draft, state.enabled);
  const copper = coins && toCopper(coins);
  const enough =
    !spending || (coins !== null && copper <= state.balance.copper);
  const valid =
    coins !== null && copper > 0 && Boolean(draft.comment.trim()) && enough;
  const actionLabel = spending ? "Потратить" : "Добавить";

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
  useTelegramBackButton(onCancel);

  const rest = spending ? state.balance.copper - (copper || 0) : null;

  return (
    <main className="screen">
      <section className="card">
        <div className="section-header">
          {spending ? "Потратить монеты" : "Добавить монеты"}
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

        <label className="field">
          <span className="field-label">Зачем?</span>
          <input
            autoComplete="off"
            maxLength={120}
            onChange={(e) => update({ comment: e.target.value })}
            placeholder={spending ? "Зелья лечения" : "Награда за контракт"}
            type="text"
            value={draft.comment}
          />
        </label>

        <div className="preview">
          <span className="preview-icon">{spending ? "💰" : "🪙"}</span>
          <span>
            <span className={spending ? "negative" : "positive"}>
              {previewAmount(coins, spending)}
            </span>
            {draft.comment.trim() ? ` · ${draft.comment.trim()}` : ""}
          </span>
        </div>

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

        {error ? <div className="alert">{error}</div> : null}

        {tg ? null : (
          <div className="actions">
            <button
              className="button primary"
              disabled={!valid || saving}
              onClick={handleSave}
              type="button"
            >
              {saving ? "Сохраняем…" : actionLabel}
            </button>
            <button
              className="button secondary"
              onClick={onCancel}
              type="button"
            >
              Отмена
            </button>
          </div>
        )}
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
        <div className="section-header">Все операции</div>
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

      {tg ? null : (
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
  const amount = `${spending ? "−" : "+"}${formatEnteredCoins(tx.coins)}`;
  const meta = [
    tx.comment,
    withTime ? formatTime(tx.createdAt) : formatDay(tx.createdAt),
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="tx-row">
      <Avatar name={tx.displayName} />
      <div className="tx-text">
        <div className="tx-title">{tx.displayName}</div>
        <div className="tx-meta">{meta}</div>
      </div>
      <div className={`tx-amount ${spending ? "negative" : "positive"}`}>
        {amount}
      </div>
    </div>
  );
}

function CoinParts({ parts }) {
  return (
    <span className="coin-parts">
      {parts.map((part) => (
        <span className="coin-part" key={part.code}>
          {part.count}
          <span className="coin-part-label">{part.label}</span>
        </span>
      ))}
    </span>
  );
}

function Avatar({ name }) {
  const initial = (name || "?").trim().charAt(0).toUpperCase() || "?";
  const hue = hashHue(name || "");
  return (
    <div aria-hidden="true" className="avatar" style={{ "--avatar-hue": hue }}>
      {initial}
    </div>
  );
}

// --- Данные и формат --------------------------------------------------------

function emptyDraft(type) {
  return { type, coins: {}, comment: "", requestId: newId() };
}

// Монеты из полей формы; null — если в каком-то поле мусор.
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

function hashHue(text) {
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) {
    hash = (hash * 31 + text.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % 360;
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
