"use client";

import { useEffect, useMemo, useRef, useState } from "react";

type Turn = { role: "user" | "assistant"; content: string };

type ChatStatus = {
  greeting: string;
  starters: string[];
  remaining: number;
  used: number;
  limit: number;
  resetAt: string;
  configured: boolean;
  notice: string;
};

const STORAGE_KEY = "ck-ai-chat";

function readHistory(): Turn[] {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Turn[];
    return Array.isArray(parsed) ? parsed.filter((item) => item && (item.role === "user" || item.role === "assistant") && typeof item.content === "string") : [];
  } catch {
    return [];
  }
}

export function AiChat({ userName }: { userName: string }) {
  const first = userName.trim().split(/\s+/)[0] || userName;
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<ChatStatus | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const latestRef = useRef<HTMLParagraphElement | null>(null);

  useEffect(() => {
    setTurns(readHistory());
    fetch("/api/ai-chat")
      .then(async (response) => {
        const body = await response.json() as ChatStatus & { error?: string };
        if (!response.ok) throw new Error(body.error || "Could not open the assistant");
        setStatus(body);
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Could not open the assistant"));
  }, []);

  useEffect(() => {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(turns));
    latestRef.current?.scrollIntoView({ block: "start" });
  }, [turns]);

  const remainingLabel = useMemo(() => {
    if (!status) return "…";
    return `${status.remaining} / ${status.limit} left today`;
  }, [status]);

  async function send(text: string) {
    const message = text.trim();
    if (!message || busy) return;
    setBusy(true);
    setError("");
    setDraft("");
    const nextTurns = [...turns, { role: "user" as const, content: message }];
    setTurns(nextTurns);
    try {
      const response = await fetch("/api/ai-chat", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ message, history: turns.slice(-8) }),
      });
      const body = await response.json() as { reply?: string; error?: string; remaining?: number; limit?: number; used?: number; resetAt?: string };
      if (!response.ok) throw new Error(body.error || "The assistant could not answer");
      setTurns([...nextTurns, { role: "assistant", content: body.reply || "No reply." }]);
      setStatus((current) => current ? {
        ...current,
        remaining: body.remaining ?? current.remaining,
        limit: body.limit ?? current.limit,
        used: body.used ?? current.used,
        resetAt: body.resetAt ?? current.resetAt,
      } : current);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The assistant could not answer");
    } finally {
      setBusy(false);
    }
  }

  function clearChat() {
    setTurns([]);
    sessionStorage.removeItem(STORAGE_KEY);
  }

  return (
    <div className={`ai-chat ${open ? "open" : ""}`}>
      {open ? (
        <section className="ai-chat-panel" aria-label="AI Assistant">
          <header className="ai-chat-head">
            <div>
              <p className="label">AI Assistant</p>
              <b>Hello {first}</b>
              <small>{remainingLabel}</small>
            </div>
            <div className="row">
              <button className="btn secondary tiny" type="button" onClick={clearChat}>Clear Chat</button>
              <button className="btn secondary tiny" type="button" onClick={() => setOpen(false)}>Close</button>
            </div>
          </header>
          <div className="ai-chat-log">
            {turns.length === 0 ? <p className="ai-chat-greet">{status?.greeting || `Hello ${first}. Ask about a BL, container, consignee, vessel or truck.`}</p> : null}
            {turns.length === 0 && status?.notice ? <p className="muted">{status.notice}</p> : null}
            {turns.length === 0 && status?.starters?.length ? (
              <div className="ai-chat-starters">
                {status.starters.map((question) => (
                  <button key={question} className="btn secondary tiny" type="button" onClick={() => send(question)} disabled={busy || (status.remaining ?? 1) <= 0}>
                    {question}
                  </button>
                ))}
              </div>
            ) : null}
            {turns.map((turn, index) => (
              <p
                key={`${turn.role}-${index}`}
                ref={turn.role === "user" && index >= turns.length - 2 ? latestRef : undefined}
                className={`ai-chat-bubble ${turn.role}`}
              >
                {turn.content}
              </p>
            ))}
            {error ? <p className="flash bad">{error}</p> : null}
          </div>
          <form
            className="ai-chat-form"
            onSubmit={(event) => {
              event.preventDefault();
              void send(draft);
            }}
          >
            <input
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="Ask about a BL, container or truck"
              aria-label="Ask the AI Assistant"
              disabled={busy || (status?.remaining ?? 1) <= 0}
            />
            <button className="btn" type="submit" disabled={busy || !draft.trim() || (status?.remaining ?? 1) <= 0}>Send</button>
          </form>
        </section>
      ) : (
        <button className="ai-chat-toggle btn" type="button" onClick={() => setOpen(true)}>
          AI Assistant
          <span>{remainingLabel}</span>
        </button>
      )}
    </div>
  );
}
