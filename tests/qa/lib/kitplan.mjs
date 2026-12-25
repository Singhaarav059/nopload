// Which fixture a kit tool gets by default, from its accept list.
export function defaultFiles(t) {
  // Tools that take one file of each kind.
  if (t.slug === "add-audio-to-video") return ["clip.mp4", "tone.mp3"];
  if (t.slug === "burn-subtitles") return ["clip.mp4", "subs.srt"];
  // The Word pair needs a real DOCX; the generic text fallback is not a valid Word input.
  if (t.slug === "word-to-markdown") return ["brief.docx"];
  const a = (t.accept ?? "").toLowerCase();
  const many = t.input === "files";
  const pickImg = () => {
    if (/gif/.test(a) && !/image\/\*/.test(a)) return /webp|png/.test(a) && /frames/.test(t.slug) ? ["anim.gif"] : ["anim.gif"];
    for (const [re, f] of [[/^\.jpg|^\.jpeg|^image\/jpeg/, "photo.jpg"], [/^\.png|^image\/png/, "photo.png"], [/^\.webp/, "photo.webp"], [/^\.heic/, "photo.heic"], [/^\.avif/, "photo.avif"], [/^\.tif/, "photo.tiff"], [/^\.bmp/, "photo.bmp"], [/^\.svg/, "drawing.svg"]]) if (re.test(a)) return [f];
    return many ? ["photo.jpg", "photo.png"] : ["photo.jpg"];
  };
  if (/image|\.jpe?g|\.png|\.heic|\.svg|\.gif|\.bmp|\.tif|\.webp|\.avif/.test(a)) return pickImg();
  if (/pdf/.test(a)) return /image/.test(t.slug) ? (many ? ["images.pdf", "scanned.pdf"] : ["images.pdf"]) : many ? ["two.pdf", "report.pdf"] : ["two.pdf"];
  if (/^\.docx/.test(a)) return ["brief.docx"];
  if (/xlsx/.test(a) && !/zip/.test(a)) return ["people.xlsx"];
  if (/zip/.test(a)) return ["archive.zip"];
  if (/csv/.test(a)) return many ? ["data.csv", "data2.csv"] : ["data.csv"];
  if (/audio/.test(a)) return many ? ["tone.wav", "tone.mp3"] : ["tone.wav"];
  if (/video/.test(a)) return many ? ["clip.mp4", "clip.webm"] : ["clip.mp4"];
  if (/font|ttf/.test(a)) return ["font.ttf"];
  if (/allkit|nopload/.test(a)) return [];
  return many ? ["notes.txt", "photo.png"] : ["notes.txt"];
}

