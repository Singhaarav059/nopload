"use client";

import type { ComponentPropsWithRef, ReactNode } from "react";
import "./studio-shell.css";

type Props = ComponentPropsWithRef<"div"> & {
  mode: "image" | "pdf";
  header: ReactNode;
  tools?: ReactNode;
  viewport: ReactNode;
  inspector: ReactNode;
  pages?: ReactNode;
  status?: ReactNode;
  overlays?: ReactNode;
};

export function StudioShell({
  mode, header, tools, viewport, inspector, pages, status, overlays,
  className, ...root
}: Props) {
  return (
    <div {...root} className={`studio-shell ${className ?? ""}`} data-studio={mode}>
      {header}
      <div className={mode === "pdf" ? "studio-workspace pe2-body" : "studio-workspace"}>
        {tools}
        {pages}
        {viewport}
        {inspector}
        {status}
      </div>
      {overlays}
    </div>
  );
}
