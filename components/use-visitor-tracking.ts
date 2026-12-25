"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import type { StoredVisitor } from "@/types/visitor";

function deviceType(agent: string) {
  if (/(tablet|ipad|playbook|silk)|(android(?!.*mobi))/i.test(agent)) return "Tablet";
  if (/Mobile|iP(hone|od)|Android|BlackBerry|IEMobile|Kindle|Silk-Accelerated|(hpw|web)OS|Opera M(obi|ini)/.test(agent)) return "Mobile";
  return "Desktop";
}

function browserType(agent: string) {
  if (agent.includes("Edg")) return "Edge";
  if (agent.includes("Chrome") && agent.includes("Safari")) return "Chrome";
  if (agent.includes("Safari") && !agent.includes("Chrome")) return "Safari";
  if (agent.includes("Firefox")) return "Firefox";
  return "Other";
}

export function useVisitorTracking() {
  const pathname = usePathname();
  const [sessionId, setSessionId] = useState("");
  const [total, setTotal] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      let id = `sess_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
      try {
        id = sessionStorage.getItem("kp_session_id") || id;
        sessionStorage.setItem("kp_session_id", id);
      } catch { /* Storage may be unavailable. */ }
      setSessionId(id);
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!sessionId) return;
    let cancelled = false;
    async function heartbeat() {
      let visitorId: string | null = null;
      try {
        const stored = localStorage.getItem("kp_visitor");
        if (stored) visitorId = (JSON.parse(stored) as StoredVisitor).visitorId || null;
      } catch { /* Storage may be unavailable. */ }
      try {
        const agent = navigator.userAgent;
        const response = await fetch("/api/live-sessions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sessionId, page: pathname, visitorId,
            device: deviceType(agent), browser: browserType(agent),
          }),
        });
        if (!response.ok) return;
        const data = await response.json();
        if (!cancelled && typeof data.totalVisitors === "number") setTotal(data.totalVisitors);
      } catch { /* The next heartbeat retries. */ }
    }
    const initial = setTimeout(heartbeat, 0);
    const interval = setInterval(heartbeat, 25000);
    const onVisible = () => { if (document.visibilityState === "visible") void heartbeat(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      clearTimeout(initial);
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [sessionId, pathname]);

  return total;
}
