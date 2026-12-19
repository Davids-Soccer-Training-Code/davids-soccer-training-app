"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { changedPaths } from "@/lib/aiAssist/fields";
import type { AiFields, AiTarget } from "@/lib/aiAssist/schemas";

// notice: a local note (never sent, no Retry), e.g. "this chat is getting long".
export type AiChatMessage = {
  role: "coach" | "ai"; text: string; snapshot?: AiFields; failed?: boolean; undone?: boolean; notice?: boolean;
};

export type AiAssist = {
  messages: AiChatMessage[];
  busy: boolean;
  elapsed: number;
  started: boolean;
  // false when the message wasn't sent (busy, empty, or the chat is too long).
  send: (text: string) => boolean;
  retry: () => void;
  stop: () => void;
  undo: (index: number) => void;
  reset: () => void;
  touch: (path: string) => void;
  isChanged: (path: string) => boolean;
  hl: (path: string) => string;
};

// The client stops waiting a little before the route's 300 s limit.
const CLIENT_TIMEOUT_MS = 270_000;
// The server takes at most 40 messages; stop one short so the coach's next
// message still fits.
const MAX_SENT_BEFORE_NEW = 39;
const sendable = (history: AiChatMessage[]) => history.filter((m) => !m.failed && !m.notice);

export function useAiAssist(opts: {
  playerId: string;
  target: AiTarget;
  testId?: string;
  reportId?: string;
  getCurrent: () => AiFields;
  apply: (fields: AiFields) => void;
}): AiAssist {
  const [messages, setMessages] = useState<AiChatMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [changed, setChanged] = useState<Set<string>>(new Set());
  const abortRef = useRef<AbortController | null>(null);
  const optsRef = useRef(opts);
  // Latest getCurrent/apply, without writing a ref during render.
  useLayoutEffect(() => {
    optsRef.current = opts;
  });
  // The conversation lives in a ref too, so send/retry/undo read the latest
  // messages without side effects inside state updaters.
  const messagesRef = useRef<AiChatMessage[]>([]);
  const commit = useCallback((next: AiChatMessage[]) => {
    messagesRef.current = next;
    setMessages(next);
  }, []);

  // Leaving the page or unmounting the form (Cancel, Save) cancels the request.
  useEffect(() => () => abortRef.current?.abort(), []);

  useEffect(() => {
    if (!busy) return;
    const start = Date.now();
    setElapsed(0);
    const id = setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(id);
  }, [busy]);

  const request = useCallback(async (history: AiChatMessage[]) => {
    const { playerId, target, testId, reportId, getCurrent } = optsRef.current;
    const controller = new AbortController();
    abortRef.current = controller;
    const timer = setTimeout(() => controller.abort("timeout"), CLIENT_TIMEOUT_MS);
    setBusy(true);
    let aiMessage: AiChatMessage;
    let authExpired = false;
    let badRequest = false;
    let superseded = false;
    try {
      const res = await fetch(`/api/admin/players/${playerId}/ai-assist`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          form: target.form,
          reportType: target.form === "report" ? target.reportType : undefined,
          testId,
          reportId,
          messages: sendable(history).map(({ role, text }) => ({ role, text })),
          current: getCurrent(),
        }),
      });
      if (res.status === 401 || res.status === 403) {
        authExpired = true;
        throw new Error(`Not authorized (${res.status})`);
      }
      if (res.status === 400) badRequest = true;
      if (!res.ok) throw new Error((await res.text()) || `Request failed (${res.status})`);
      const data = (await res.json()) as { ok: boolean; reply: string; fields?: AiFields };
      // Stopped or reset while the body was still arriving: don't touch the form.
      if (abortRef.current !== controller) return;
      if (data.ok && data.fields) {
        // Read the latest form state and setter: the coach may have edited during the await.
        const before = optsRef.current.getCurrent();
        optsRef.current.apply(data.fields);
        setChanged(new Set(changedPaths(before, data.fields)));
        aiMessage = { role: "ai", text: data.reply || "Done. Take a look.", snapshot: before };
      } else {
        aiMessage = { role: "ai", text: data.reply || "Something went wrong on my end. Try again.", failed: true };
      }
    } catch (e) {
      if (controller.signal.aborted && controller.signal.reason !== "timeout") return; // unmounted, reset or stopped
      aiMessage = {
        role: "ai",
        text: authExpired
          ? "Your sign-in expired. Refresh the page and sign in again."
          : badRequest
            ? "I couldn't read that request. Start over and try again."
            : controller.signal.reason === "timeout" ? "That took too long, try again." : "Something went wrong on my end. Try again.",
        failed: true,
      };
      console.error("[aiAssist]", e);
    } finally {
      clearTimeout(timer);
      superseded = abortRef.current !== controller;
      if (!superseded) {
        abortRef.current = null;
        setBusy(false);
      }
    }
    // A reset during the request cleared the controller: drop this reply.
    if (superseded) return;
    commit([...messagesRef.current, aiMessage]);
  }, [commit]);

  const send = useCallback((text: string) => {
    const trimmed = text.trim();
    if (!trimmed || abortRef.current) return false;
    const prev = messagesRef.current;
    if (sendable(prev).length >= MAX_SENT_BEFORE_NEW) {
      if (!prev[prev.length - 1]?.notice) {
        commit([...prev, { role: "ai", text: "This chat is getting long. Start over to keep going.", notice: true }]);
      }
      return false;
    }
    const next = [...prev, { role: "coach" as const, text: trimmed }];
    commit(next);
    void request(next);
    return true;
  }, [request, commit]);

  const retry = useCallback(() => {
    if (abortRef.current) return;
    const prev = messagesRef.current;
    if (prev[prev.length - 1]?.notice) return;
    const next = prev[prev.length - 1]?.failed ? prev.slice(0, -1) : prev;
    commit(next);
    void request(next);
  }, [request, commit]);

  const undo = useCallback((index: number) => {
    if (abortRef.current) return;
    const m = messagesRef.current[index];
    if (!m?.snapshot || m.undone) return;
    optsRef.current.apply(m.snapshot);
    setChanged(new Set());
    commit(messagesRef.current.map((x, i) => (i === index ? { ...x, undone: true } : x)));
  }, [commit]);

  const reset = useCallback(() => {
    abortRef.current?.abort("reset");
    abortRef.current = null;
    commit([]);
    setChanged(new Set());
    setBusy(false);
  }, [commit]);

  // Cancel the request in flight. Clearing abortRef first marks it superseded,
  // so a late response can't apply fields or add a reply.
  const stop = useCallback(() => {
    const controller = abortRef.current;
    if (!controller) return;
    abortRef.current = null;
    controller.abort("stop");
    setBusy(false);
    commit([...messagesRef.current, { role: "ai", text: "Stopped.", failed: true }]);
  }, [commit]);

  const touch = useCallback((path: string) => {
    setChanged((prev) => {
      if (![...prev].some((p) => p === path || p.startsWith(`${path}.`))) return prev;
      return new Set([...prev].filter((p) => p !== path && !p.startsWith(`${path}.`)));
    });
  }, []);

  const isChanged = useCallback(
    (path: string) => [...changed].some((p) => p === path || p.startsWith(`${path}.`)),
    [changed],
  );

  return {
    messages, busy, elapsed, started: messages.length > 0,
    send, retry, stop, undo, reset, touch, isChanged,
    hl: (path: string) => (isChanged(path) ? " ai-filled" : ""),
  };
}
