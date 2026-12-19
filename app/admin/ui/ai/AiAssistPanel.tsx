"use client";

import { useState } from "react";
import { Sparkles } from "lucide-react";

import "./ai-assist.css";
import type { AiAssist } from "./useAiAssist";

function Composer({ ai, placeholder, compact }: { ai: AiAssist; placeholder: string; compact?: boolean }) {
  const [text, setText] = useState("");
  const submit = () => {
    if (!text.trim() || ai.busy) return;
    ai.send(text);
    setText("");
  };
  return (
    <div className="ai-composer">
      {!compact && (
        <div className="ai-composer-label">
          <Sparkles size={14} /> AI assistant
        </div>
      )}
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            submit();
          }
        }}
        placeholder={compact ? "Ask for changes…" : placeholder}
        aria-label="Message to the AI assistant"
        disabled={ai.busy}
      />
      <div className="ai-composer-foot">
        <span className="ai-thinking" aria-live="polite">{ai.busy ? `Thinking… ${ai.elapsed}s` : ""}</span>
        <button type="button" className="btn ai small" onClick={submit} disabled={ai.busy || !text.trim()}>
          <Sparkles size={13} /> {compact ? "Send" : "Ask AI"}
        </button>
      </div>
    </div>
  );
}

export function AiAssistPanel({
  ai,
  placeholder = "Describe it in a couple of sentences…",
  children,
}: {
  ai: AiAssist;
  placeholder?: string;
  children: React.ReactNode;
}) {
  if (!ai.started) {
    return (
      <div className="ai-layout">
        <div style={{ marginTop: 14 }}>
          <Composer ai={ai} placeholder={placeholder} />
        </div>
        <div className="ai-form">{children}</div>
      </div>
    );
  }

  const lastFailed = ai.messages[ai.messages.length - 1]?.failed;
  return (
    <div className="ai-layout started">
      <div className="ai-form">{children}</div>
      <aside className="ai-chat" aria-label="AI assistant conversation">
        <div className="ai-chat-head">
          <Sparkles size={14} /> AI assistant
        </div>
        <div className="ai-thread">
          {ai.messages.map((m, i) => (
            <div key={i} className={`ai-msg ${m.role}${m.failed ? " failed" : ""}`}>
              {m.role === "ai" ? "✨ " : ""}
              {m.text}
              {m.role === "ai" && (m.snapshot || (m.failed && i === ai.messages.length - 1)) && (
                <div className="ai-msg-actions">
                  {m.snapshot && !m.undone && (
                    <button type="button" onClick={() => ai.undo(i)} disabled={ai.busy}>Undo</button>
                  )}
                  {m.undone && <span className="undone">Undone</span>}
                  {m.failed && lastFailed && i === ai.messages.length - 1 && (
                    <button type="button" onClick={ai.retry} disabled={ai.busy}>Retry</button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
        <Composer ai={ai} placeholder="" compact />
      </aside>
    </div>
  );
}
