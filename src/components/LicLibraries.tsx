"use client";

import { useState } from "react";
import { Search, X } from "lucide-react";

// The licences page's library list (src/app/[lang]/[slug]/page.tsx): every
// bundled library, grouped by licence, with a filter by name and a chip per
// licence. It uses the family pages' desk bar, so it looks and works the same.
export type LicLib = { name: string; version: string; license: string; source: string; group: string };
export type LicGroup = { id: string; label: string };

export function LicLibraries({ libs, groups, labels }: {
  libs: LicLib[];
  groups: LicGroup[];
  labels: { filter: string; all: string; shown: string; none: string; clear: string };
}) {
  const [q, setQ] = useState("");
  const [group, setGroup] = useState<string | null>(null);
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (l: LicLib) => (!group || l.group === group) && words.every((w) => `${l.name} ${l.license}`.toLowerCase().includes(w));
  const shown = libs.filter(hit).length;
  const count = (id: string) => libs.filter((l) => l.group === id).length;

  return (
    <div className="lic-libs-wrap">
      <div className="tk-desk-bar lic-bar" role="search">
        <label className="tk-desk-q">
          <Search size={16} strokeWidth={1.9} aria-hidden />
          <span className="sr-only">{labels.filter}</span>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={labels.filter} autoComplete="off" />
          {q && <button type="button" onClick={() => setQ("")} aria-label={labels.clear}><X size={14} aria-hidden /></button>}
        </label>
        <div className="tk-desk-chips">
          <button type="button" aria-pressed={!group} onClick={() => setGroup(null)}>{labels.all}<small>{libs.length}</small></button>
          {groups.map((g) => (
            <button key={g.id} type="button" aria-pressed={group === g.id} onClick={() => setGroup(group === g.id ? null : g.id)}>
              {g.label}<small>{count(g.id)}</small>
            </button>
          ))}
        </div>
        <p className="tk-desk-n" aria-live="polite">{labels.shown.replace("{n}", String(shown)).replace("{total}", String(libs.length))}</p>
      </div>
      {shown === 0 && <p className="tk-desk-none">{labels.none}</p>}
      {groups.map((g) => {
        const list = libs.filter((l) => l.group === g.id && hit(l));
        if (!list.length) return null;
        return (
          <section key={g.id} className="lic-group" aria-labelledby={`lic-${g.id}`}>
            <h3 id={`lic-${g.id}`} className="lic-group-h">{g.label}<small>{list.length}</small></h3>
            <ul className="lic-list">
              {list.map((l) => (
                <li key={`${l.name}@${l.version}`}>
                  {/* Names and versions read left to right on right-to-left pages. */}
                  <bdi>
                    <a href={l.source} className="lic-lib">{l.name}</a>
                    <span className="lic-ver"> {l.version}</span>
                    {l.license !== g.label && <span className="lic-ver"> · {l.license}</span>}
                  </bdi>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
