"use client";

import { useEffect, useRef, useState } from "react";
import { useI18n } from "./I18n";
import { postJson } from "@/lib/post";
import { REPO_URL, STATIC } from "@/lib/mode";
import { OPERATOR } from "@/lib/brand";

// The server build stores the message (api/contact). The static build has no
// server, so the message goes from the visitor's own email app to the
// operator's address, ready to send, and never passes through this site.
export function ContactForm() {
  const { t } = useI18n();
  const [state, setState] = useState<{ sent?: boolean; err?: string; busy?: boolean }>({});
  const [composed, setComposed] = useState(false);
  const [copy, setCopy] = useState<"idle" | "pending" | "copied" | "manual">("idle");
  const draft = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (copy !== "copied") return;
    const reset = window.setTimeout(() => setCopy("idle"), 1500);
    return () => window.clearTimeout(reset);
  }, [copy]);
  const to = OPERATOR.contactHref.startsWith("mailto:") ? OPERATOR.contactHref.slice(7) : "";

  if (STATIC && !to) {
    // No address configured: the contact is a page (or the repository's issues).
    const href = OPERATOR.contactHref || (REPO_URL ? `${REPO_URL}/issues` : "");
    return href ? <a className="btn btn-primary" href={href} target="_blank" rel="noopener noreferrer">{t("foot.contact")}</a> : null;
  }
  if (state.sent) return <p className="card p-6 text-[16px]">{t("contact.sent")}</p>;
  return (
    <div className="space-y-4">
      <form className="card space-y-4 p-6" onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const message = String(f.get("message") ?? "").trim();
        if (STATIC) {
          const subject = `${t("contact.title")}: ${message.split("\n")[0].slice(0, 60)}`;
          setComposed(true);
          location.href = `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message)}`;
          return;
        }
        setState({ busy: true });
        try {
          await postJson("/api/contact", { email: f.get("email"), message });
          setState({ sent: true });
        } catch (err) {
          setState({ err: (err as Error).message });
        }
      }}>
        {!STATIC && (
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-medium text-ink-2">{t("contact.email")}</span>
            <input name="email" type="email" required className="field" autoComplete="email" />
          </label>
        )}
        <label className="block">
          <span className="mb-1.5 block text-[13px] font-medium text-ink-2">{t("contact.message")}</span>
          <textarea ref={draft} name="message" required minLength={5} maxLength={STATIC ? 1800 : 5000} rows={6} className="field" />
        </label>
        {state.err && <p role="alert" className="text-[14px] text-danger">{state.err}</p>}
        <button className="btn btn-primary" disabled={state.busy}>{t("contact.send")}</button>
      </form>
      {STATIC && composed && (
        <div className="card flex flex-wrap items-center gap-3 p-4 text-[15px]">
          <p role="status" className="min-w-0 flex-1 break-words">{t("contact.noApp", { to })}{copy === "copied" && <span className="sr-only"> {t("res.copied")}</span>}</p>
          <button type="button" className="btn" disabled={copy === "pending"} onClick={async () => {
            const message = draft.current?.value.trim();
            if (!message) {
              draft.current?.focus();
              return;
            }
            setCopy("pending");
            try {
              if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
              await navigator.clipboard.writeText(message);
              setCopy("copied");
            } catch {
              setCopy("manual");
              draft.current?.focus();
              draft.current?.select();
            }
          }}>{t(copy === "copied" ? "res.copied" : "res.copy")}</button>
          {copy === "manual" && <p role="alert" className="basis-full text-[14px] text-danger">{t("res.error")}</p>}
        </div>
      )}
    </div>
  );
}
