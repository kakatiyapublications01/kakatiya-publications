"use client";

import { useState } from "react";
import { Share2, Copy, MessageCircle } from "lucide-react";

export function StoryShareButtons({ title, url }: { title: string; url: string }) {
  const [copied, setCopied] = useState(false);
  const [canShare] = useState(() => typeof navigator !== "undefined" && typeof navigator.share === "function");
  const copy = async () => {
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(url);
      else {
        const input = document.createElement("textarea");
        input.value = url; input.style.position = "fixed"; input.style.opacity = "0";
        document.body.appendChild(input); input.select();
        const ok = document.execCommand("copy"); input.remove();
        if (!ok) throw new Error("Copy unavailable");
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch { setCopied(false); }
  };
  return <div className="flex flex-wrap gap-3 text-sm">
    <button type="button" onClick={copy} className="inline-flex items-center gap-2"><Copy className="h-4 w-4" />{copied ? "Copied" : "Copy Link"}</button>
    <a className="inline-flex items-center gap-2" target="_blank" rel="noreferrer" href={`https://wa.me/?text=${encodeURIComponent(`${title} ${url}`)}`}><MessageCircle className="h-4 w-4" />WhatsApp</a>
    {canShare ? <button type="button" onClick={() => navigator.share({ title, url }).catch(() => {})} className="inline-flex items-center gap-2"><Share2 className="h-4 w-4" />Share</button> : <button type="button" onClick={copy} className="inline-flex items-center gap-2"><Share2 className="h-4 w-4" />Share</button>}
  </div>;
}
