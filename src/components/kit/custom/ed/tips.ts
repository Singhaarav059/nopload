// Tooltips for the full editors: the native title, drawn as a small dark label under the
// control after a short rest (at once while moving along a toolbar), with its shortcut set
// apart, "Bold  ⌘B". The title moves to data-tip on first hover so the browser's own slow
// tooltip doesn't show as well. Mouse only; a tap never leaves one behind.
import { useEffect, type RefObject } from "react";

const SHORTCUT = /\s*\(((?:Ctrl|Shift|Alt|Option|F\d+|Del|Esc|Enter|Tab|⌘)[^()]*)\)\s*$/;

export function useEdTips(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const mac = /Mac|iP(hone|ad|od)/.test(navigator.platform || navigator.userAgent);
    let tip: HTMLDivElement | null = null, timer = 0, on: HTMLElement | null = null, last = 0;
    const el = () => {
      if (tip) return tip;
      tip = document.createElement("div");
      tip.className = "ed-tip";
      tip.setAttribute("role", "tooltip");
      tip.setAttribute("aria-hidden", "true");
      document.body.appendChild(tip);
      return tip;
    };
    const hide = () => {
      clearTimeout(timer);
      if (on && tip?.dataset.show) last = performance.now();
      on = null;
      if (tip) delete tip.dataset.show;
    };
    const show = (target: HTMLElement) => {
      const text = target.dataset.tip;
      if (!text || !target.isConnected) return;
      const t = el(), m = SHORTCUT.exec(text);
      t.textContent = m ? text.slice(0, m.index) : text;
      if (m) {
        const k = document.createElement("kbd");
        k.textContent = mac ? m[1].replace(/Ctrl\+/g, "⌘").replace(/Shift\+/g, "⇧").replace(/Alt\+/g, "⌥") : m[1];
        t.appendChild(k);
      }
      const r = target.getBoundingClientRect();
      t.style.left = "0px"; t.style.top = "0px";
      t.dataset.show = "1";
      const w = t.offsetWidth, h = t.offsetHeight;
      const x = Math.max(6, Math.min(innerWidth - w - 6, r.left + r.width / 2 - w / 2));
      const below = r.bottom + 6 + h < innerHeight;
      t.dataset.side = below ? "below" : "above";
      t.style.left = `${Math.round(x)}px`;
      t.style.top = `${Math.round(below ? r.bottom + 6 : r.top - h - 6)}px`;
    };
    const over = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const target = (e.target as HTMLElement).closest?.<HTMLElement>("[title],[data-tip]");
      if (!target || !root.contains(target) || target === on) return;
      if (target.hasAttribute("title")) { target.dataset.tip = target.getAttribute("title") ?? ""; target.removeAttribute("title"); }
      hide();
      on = target;
      // Moving along a row of buttons: the next label shows at once.
      const quick = performance.now() - last < 500;
      timer = window.setTimeout(() => { if (on === target) show(target); }, quick ? 0 : 450);
    };
    const out = (e: PointerEvent) => {
      if (!on) return;
      const to = e.relatedTarget as Node | null;
      if (to && on.contains(to)) return;
      hide();
    };
    root.addEventListener("pointerover", over);
    root.addEventListener("pointerout", out);
    root.addEventListener("pointerdown", hide, true);
    addEventListener("keydown", hide, true);
    addEventListener("scroll", hide, true);
    return () => {
      clearTimeout(timer);
      root.removeEventListener("pointerover", over);
      root.removeEventListener("pointerout", out);
      root.removeEventListener("pointerdown", hide, true);
      removeEventListener("keydown", hide, true);
      removeEventListener("scroll", hide, true);
      tip?.remove();
    };
  }, [ref]);
}
