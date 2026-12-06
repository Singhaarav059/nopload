import { Check, Scissors, Sheet, Splash } from "@/components/comic/ink";

type Props = { p1: string; p2: string; p3: string; bubble: string };

// The home comic: three paper panels told by scrolling. Pure CSS (bench.css .story): where the browser has
// scroll-driven animations the stage pins and the panels arrive in turn; elsewhere, on phones and with reduced
// motion, they are a plain strip read in order. No script.
export function ComicStory({ p1, p2, p3, bubble }: Props) {
  return (
    <section className="story" aria-label={`${p1} ${p2} ${p3}`} data-web-only>
      <div className="story-stage">
        <ol className="story-panels">
          <li className="story-panel">
            <svg viewBox="0 0 480 360" aria-hidden><Sheet messy r={-5} /></svg>
            <p className="story-cap"><b>1</b><span className="serif">{p1}</span></p>
          </li>
          <li className="story-panel">
            <svg viewBox="0 0 480 360" aria-hidden><Splash /><g transform="translate(60 10) scale(0.82)"><Sheet messy s={0.92} /></g><Scissors /></svg>
            <p className="story-cap"><b>2</b><span className="serif">{p2}</span></p>
          </li>
          <li className="story-panel">
            <svg viewBox="0 0 480 360" aria-hidden><Sheet s={0.92} /><Check cx={352} cy={92} /></svg>
            <p className="story-cap"><b>3</b><span className="serif">{p3}</span></p>
            <p className="story-pill" role="note">{bubble}</p>
          </li>
        </ol>
      </div>
    </section>
  );
}
