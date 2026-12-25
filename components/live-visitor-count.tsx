"use client";

import { useEffect, useState } from "react";

export function LiveVisitorCount() {
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function refresh() {
      try {
        const response = await fetch("/api/live-sessions", { cache: "no-store" });
        if (!response.ok) return;
        const data = await response.json();
        if (!cancelled && typeof data.count === "number") setCount(data.count);
      } catch { /* The next refresh retries. */ }
    }
    void refresh();
    const interval = setInterval(refresh, 25000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, []);

  if (count === null || count < 1) return null;
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-[#555555] font-sans">
      <span className="inline-block w-1.5 h-1.5 rounded-full bg-[#166534]" />
      <span className="font-semibold text-[#14532D]">{count}</span>
      <span>{count === 1 ? "reader online" : "readers online"}</span>
    </span>
  );
}
