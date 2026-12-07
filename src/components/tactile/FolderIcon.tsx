// The small line icon printed on each family's folder (docs/design/tactile/b.html).
const PATHS: Record<string, React.ReactNode> = {
  pdf: <path d="M3 1.5h6l3 3V14H3z" />,
  images: <><rect x="2" y="3" width="12" height="10" rx="1.5" /><path d="M3 12l3.5-4 3 3 2-2 2.5 3" /></>,
  media: <><rect x="2" y="3.5" width="9" height="9" rx="1.5" /><path d="M11 7l3-2v6l-3-2" /></>,
  text: <path d="M3 4h10M8 4v9" />,
  data: <path d="M2 13V3M2 13h12M5 10V7M8 10V5M11 10V8" />,
  developer: <path d="M6 4L2 8l4 4M10 4l4 4-4 4" />,
  design: <><circle cx="8" cy="8" r="5.5" /><circle cx="6" cy="6.5" r=".6" /><circle cx="10" cy="6.5" r=".6" /></>,
  files: <path d="M2 4.5h4l1.5 1.5H14v7H2z" />,
  utilities: <><rect x="3" y="2" width="10" height="12" rx="1.5" /><path d="M5.5 5h5M5.5 8.5h1M9.5 8.5h1M5.5 11h1M9.5 11h1" /></>,
  business: <><rect x="2" y="5" width="12" height="8" rx="1.5" /><path d="M6 5V3.5h4V5" /></>,
  social: <path d="M3 3h10v7H7l-3 3v-3H3z" />,
  security: <><rect x="3" y="7" width="10" height="7" rx="1.5" /><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" /></>,
};

export function FolderIcon({ id, size = 15 }: { id: string; size?: number }) {
  return (
    <svg aria-hidden viewBox="0 0 16 16" width={size} height={size} className="tk-fd-ico" fill="none" stroke="currentColor" strokeWidth={1.35} strokeLinecap="round" strokeLinejoin="round">
      {PATHS[id] ?? PATHS.files}
    </svg>
  );
}
