"use client";

import { useState } from "react";

type Lang = { code: string; name: string };

// The languages as a departures board (Mechanisms, 12-08): a split-flap unit shows the language in use;
// pointing at or focusing another one flips the board to its name, a top flap falling over the hinge,
// then the bottom one landing (src/app/mech.css, .mc-flap). Leaving the list flips it back. The list
// under it is the real links; the board is a picture of them (aria-hidden).
export function LangBoard({ langs, current }: { langs: Lang[]; current: string }) {
  const home = langs.find((l) => l.code === current) ?? langs[0];
  const [flap, setFlap] = useState({ cur: home, prev: home, turn: 0 });
  const show = (l: Lang) => setFlap((f) => (f.cur.code === l.code ? f : { cur: l, prev: f.cur, turn: f.turn + 1 }));
  return (
    <>
      <div className="mc-flap" aria-hidden>
        <span className="mc-flap-code">{flap.cur.code}</span>
        <span className="mc-flap-unit" key={flap.turn} data-turn={flap.turn > 0 || undefined}>
          <span className="mc-flap-half mc-flap-top" lang={flap.cur.code}>{flap.cur.name}</span>
          <span className="mc-flap-half mc-flap-bot" lang={flap.prev.code}>{flap.prev.name}</span>
          <span className="mc-flap-half mc-flap-top mc-flap-fall" lang={flap.prev.code}>{flap.prev.name}</span>
          <span className="mc-flap-half mc-flap-bot mc-flap-land" lang={flap.cur.code}>{flap.cur.name}</span>
        </span>
      </div>
      <ul className="b-langs-list" onMouseLeave={() => show(home)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) show(home); }}>
        {langs.map((l) => (
          <li key={l.code}>
            <a href={`/${l.code}`} hrefLang={l.code} lang={l.code} aria-current={l.code === current ? "true" : undefined} onMouseEnter={() => show(l)} onFocus={() => show(l)}>{l.name}</a>
          </li>
        ))}
      </ul>
    </>
  );
}
