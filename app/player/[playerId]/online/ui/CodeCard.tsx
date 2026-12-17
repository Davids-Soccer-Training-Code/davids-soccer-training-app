"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { Icon } from "@/app/ui/program/Icon";
import { refreshDstConnection } from "../actions";

export function CheckConnectionButton({ playerId, className = "btn" }: { playerId: string; className?: string }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  function check() {
    startTransition(async () => {
      try {
        await refreshDstConnection(playerId);
      } finally {
        router.refresh();
      }
    });
  }

  return (
    <button type="button" className={className} onClick={check} disabled={isPending}>
      {isPending ? "Checking…" : "Check connection"}
    </button>
  );
}

export function CodeCard({ code, baseUrl, playerId }: { code: string; baseUrl: string; playerId: string }) {
  const [copied, setCopied] = useState(false);
  const callback = encodeURIComponent("/app/courses/complete-player-program");

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section className="card">
      <div className="subtle">Your connection code</div>
      <div className="dst-code-row">
        <code className="dst-code" aria-label="Your connection code">{code}</code>
        <button type="button" className="btn" onClick={copy}>
          <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
        </button>
      </div>

      <ol className="dst-steps">
        <li>
          <strong>Sign in or create an account</strong>
          <div className="dst-links">
            <a className="btn" href={`${baseUrl}/login?callbackUrl=${callback}`} target="_blank" rel="noopener noreferrer">
              Sign in to DST Online <Icon name="ArrowUpRight" size={14} />
            </a>
            <a className="btn" href={`${baseUrl}/signup?callbackUrl=${callback}`} target="_blank" rel="noopener noreferrer">
              Create a DST Online account <Icon name="ArrowUpRight" size={14} />
            </a>
          </div>
          <div className="subtle">Each player needs their own DST Online account.</div>
        </li>
        <li>
          <strong>Enter the code on the course page, then come back and press Check connection.</strong>
        </li>
      </ol>

      <CheckConnectionButton playerId={playerId} className="btn primary" />
    </section>
  );
}
