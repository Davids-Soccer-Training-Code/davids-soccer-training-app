"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { Icon } from "@/app/ui/program/Icon";
import { connectDstOnline, refreshDstConnection } from "../actions";

export function ConnectButton({ playerId }: { playerId: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div>
      <button
        type="button"
        className="btn primary"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const r = await connectDstOnline(playerId);
            if (r?.error) setError(r.error);
          })
        }
      >
        {pending ? "Opening DST Online…" : "Connect DST Online"} <Icon name="Link" size={14} />
      </button>
      {error && <p className="subtle" role="alert" style={{ marginTop: 8 }}>{error}</p>}
    </div>
  );
}

export function RetryButton({ playerId }: { playerId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      className="btn"
      disabled={pending}
      onClick={() =>
        start(async () => {
          try {
            await refreshDstConnection(playerId);
          } finally {
            router.refresh();
          }
        })
      }
    >
      {pending ? "Checking…" : "Try again"}
    </button>
  );
}
