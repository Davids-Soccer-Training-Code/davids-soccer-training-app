"use client";

import { useState } from "react";
import { Sparkles } from "lucide-react";

import "./ai-assist.css";
import type { AiAssist } from "./useAiAssist";

function Composer({ ai, placeholder, compact }: { ai: AiAssist; placeholder: string; compact?: boolean }) {
  const [text, setText] = useState("");
  const submit = () => {
    if (!text.trim() || ai.busy) return;
    if (ai.send(text)) setText("");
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
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit();
          }
        }}
        placeholder={compact ? "Ask for changes…" : placeholder}
        aria-label="Message to the AI assistant"
        disabled={ai.busy}
      />
      <div className="ai-composer-foot">
        <span className="ai-thinking" aria-live="polite">
          {ai.busy ? `Thinking… ${ai.elapsed}s` : ""}
          {ai.busy && (
            <button type="button" className="ai-stop" onClick={ai.stop}>Stop</button>
          )}
        </span>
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
  const lastFailed = ai.messages[ai.messages.length - 1]?.failed;
  // Only the most recent applied, not-yet-undone reply can be undone: earlier snapshots would restore a stale form.
  let undoIndex = -1;
  for (let i = ai.messages.length - 1; i >= 0; i--) {
    const m = ai.messages[i];
    if (m.role === "ai" && m.snapshot && !m.undone) {
      undoIndex = i;
      break;
    }
  }

  // One structure for both states, children keyed, so the form never remounts
  // (and keeps focus/scroll) when the first message is sent or on reset.
  const form = (
    <div key="form" className="ai-form">
      {children}
    </div>
  );
  return (
    <div className={`ai-layout${ai.started ? " started" : ""}`}>
      {ai.started ? (
        <>
          {form}
          <aside key="chat" className="ai-chat" aria-label="AI assistant conversation">
            <div className="ai-chat-head">
              <Sparkles size={14} /> AI assistant
            </div>
            <div className="ai-thread">
              {ai.messages.map((m, i) => {
                const canUndo = i === undoIndex;
                const canRetry = m.failed && !m.notice && lastFailed && i === ai.messages.length - 1;
                return (
                  <div key={i} className={`ai-msg ${m.role}${m.failed ? " failed" : ""}`}>
                    {m.role === "ai" ? "✨ " : ""}
                    {m.text}
                    {m.role === "ai" && (canUndo || m.undone || canRetry) && (
                      <div className="ai-msg-actions">
                        {canUndo && (
                          <button type="button" onClick={() => ai.undo(i)} disabled={ai.busy}>Undo</button>
                        )}
                        {m.undone && <span className="undone">Undone</span>}
                        {canRetry && (
                          <button type="button" onClick={ai.retry} disabled={ai.busy}>Retry</button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <Composer ai={ai} placeholder="" compact />
          </aside>
        </>
      ) : (
        <>
          <div key="composer" className="ai-composer-wrap">
            <Composer ai={ai} placeholder={placeholder} />
          </div>
          {form}
        </>
      )}
    </div>
  );
}
