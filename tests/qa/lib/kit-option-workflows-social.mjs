// Independent business, social and design answers used by the browser suite.
const F = (key, value) => ["fill", key, value];
const S = (key, value) => ["select", key, value];
const C = (label, value) => ["check", label, value];
const T = (value) => ["text", "", value];
const test = (slug, name, actions, expected) => ({ slug, name, actions, expected });
const read = (value, stats = {}) => ({ read: value, stats });
const stats = (values) => ({ stats: values });
const table = (rows) => ({ rows });
const error = (message) => ({ error: message });

export const extraToggleKeys = {
  "Tidy the spaces left behind": "tidy",
  "Count #PDF and #pdf as one": "ci",
  "Output in rem": "rem",
  "Show CGST + SGST halves": "split",
};

export const extraCases = [
  test("emoji-remover", "count adjacent emoji separately and retain composed clusters", [
    T("🙂🙂👩🏽‍🔧🇮🇳1️⃣ © ©️"), S("mode", "count"),
  ], table([["Emoji", "Times"], ["🙂", "2"], ["👩🏽‍🔧", "1"], ["🇮🇳", "1"], ["1️⃣", "1"], ["©️", "1"]])),
  test("emoji-remover", "keep whole emoji in source order", [
    T("🙂🙂 👩🏽‍🔧🇮🇳1️⃣ © ©️"), S("mode", "keep"),
  ], read("🙂 🙂 👩🏽‍🔧 🇮🇳 1️⃣ ©️")),
  test("emoji-remover", "with tidying off preserve spaces and plain copyright", [
    T("Hi 🙂  ©! 1️⃣"), C("Tidy the spaces left behind", false),
  ], read("Hi   ©! ")),
  test("emoji-remover", "tidy spaces but leave the text-default copyright sign", [
    T("Hi 🙂  © ! 1️⃣"), C("Tidy the spaces left behind", true),
  ], read("Hi ©!")),
  test("hashtag-counter", "group case variants, ignore URL fragments and email addresses", [
    T("Mail name@example.com #Tag #tag @alice @alice https://example.com/page#not-a-tag 🙂🙂🇮🇳"), S("list", "top"),
  ], {
    rows: [["Kind", "Text", "Times"], ["Hashtag", "#Tag", "2"], ["Mention", "@alice", "2"]],
    stats: { Hashtags: "2", Mentions: "2", Links: "1", Emoji: "3" },
  }),
  test("hashtag-counter", "case-sensitive top list retains both tags", [
    T("#Tag #tag @alice"), S("list", "top"), C("Count #PDF and #pdf as one", false),
  ], table([["Kind", "Text", "Times"], ["Hashtag", "#Tag", "1"], ["Hashtag", "#tag", "1"], ["Mention", "@alice", "1"]])),
  test("hashtag-formatter", "CamelCase deduplication, line break and limit", [
    T("Web design, web-design, Café owner, Extra"), S("case", "camel"), S("sep", "line"), F("max", "2"),
  ], read("#WebDesign\n#CafeOwner", { Hashtags: "2" })),
  test("hashtag-formatter", "lowercase normalization and a space separator", [
    T("Open Source, Café owner #PDF"), S("case", "lower"), S("sep", "space"),
  ], read("#opensource #cafeowner #pdf", { Hashtags: "3" })),
  test("youtube-timestamp-link", "short URL and time words produce consistent links and chapter", [
    F("url", "https://youtu.be/dQw4w9WgXcQ"), F("t", "1h 2m 3s"), F("label", "Introduction"),
  ], {
    rows: [["Kind", "Link"], ["Short", "https://youtu.be/dQw4w9WgXcQ?t=3723"], ["Full", "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3723s"], ["Embed (starts there)", "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=3723"]],
    stats: { Seconds: "3723", "Chapter line": "1:02:03 Introduction" },
  }),
  test("youtube-timestamp-link", "Shorts address and minute colon time", [
    F("url", "https://www.youtube.com/shorts/dQw4w9WgXcQ"), F("t", "2:05"), F("label", "Chapter"),
  ], stats({ Seconds: "125", "Chapter line": "2:05 Chapter" })),
  test("youtube-timestamp-link", "malformed clock cannot quietly become a link", [
    F("t", "1:99"),
  ], error(/Write the time like/)),
  test("youtube-timestamp-link", "extra words cannot quietly become a timestamp", [
    F("t", "1m nonsense"),
  ], error(/Write the time like/)),
  test("engagement-rate-calculator", "sum all interactions, average over posts, then apply both denominators", [
    F("likes", "70"), F("comments", "10"), F("shares", "10"), F("saves", "10"), F("posts", "2"), F("followers", "1000"), F("reach", "400"),
  ], stats({ "Engagement per post": "50", "Rate by followers": "5%", "Rate by reach": "12.5%", "Rough verdict": "Good" })),
  test("engagement-rate-calculator", "optional missing reach is unused", [
    F("likes", "6"), F("comments", "0"), F("shares", "0"), F("saves", "0"), F("posts", "1"), F("followers", "100"), F("reach", "0"),
  ], stats({ "Engagement per post": "6", "Rate by followers": "6%", "Rate by reach": "—", "Rough verdict": "Excellent" })),
  test("aspect-ratio-calculator", "portrait ratio and computed height at a reduced width", [
    F("w", "1080"), F("h", "1920"), F("nw", "360"),
  ], { stats: { Ratio: "9:16", "Height at that width": "640" }, css: ["aspect-ratio: 9 / 16;"], previewCss: "aspect-ratio:" }),
  test("aspect-ratio-calculator", "new height overrides the optional new-width field", [
    F("w", "4032"), F("h", "3024"), F("nw", "1200"), F("nh", "450"),
  ], { stats: { Ratio: "4:3", "Width at that height": "600" }, css: ["aspect-ratio: 4 / 3;"], previewCss: "aspect-ratio:" }),
  test("clamp-generator", "calculate CSS coefficients and check exact samples in pixel mode", [
    F("min", "10"), F("max", "30"), F("vmin", "200"), F("vmax", "1200"), C("Output in rem", false),
  ], {
    css: ["font-size: clamp(10px, 6px + 2vw, 30px);"], previewCss: "clamp(",
    rows: [["Screen width", "Size"], ["320px", "12.4px"], ["375px", "13.5px"], ["768px", "21.36px"], ["1024px", "26.48px"], ["1280px", "30px"], ["1440px", "30px"], ["1920px", "30px"]],
  }),
  test("clamp-generator", "use the selected root size when generating rem units", [
    F("min", "20"), F("max", "40"), F("vmin", "300"), F("vmax", "1300"), F("root", "20"),
  ], { css: ["font-size: clamp(1rem, 0.7rem + 2vw, 2rem);"], previewCss: "clamp(" }),
  test("clamp-generator", "reject reversed screen limits", [
    F("vmin", "900"), F("vmax", "600"),
  ], error(/To screen width.*must be larger/)),
  test("vat-calculator", "reverse an 18% gross price and verify each local tax half", [
    F("p", "1180"), F("r", "18"), S("mode", "incl"), C("Show CGST + SGST halves", true),
  ], stats({ Net: "₹1,000", Tax: "₹180", Gross: "₹1,180", CGST: "₹90", SGST: "₹90" })),
  test("vat-calculator", "apply taxes to a net price in a different currency", [
    F("p", "250"), F("r", "12"), S("mode", "excl"), S("cur", "€"), C("Show CGST + SGST halves", false),
  ], stats({ Net: "€250", Tax: "€30", Gross: "€280" })),
  test("gst-calculator", "GST-specific route agrees with VAT route and shows intra-state breakdown", [
    F("amt", "1180"), S("rate", "18"), S("mode", "incl"), S("where", "intra"),
  ], stats({ "Net amount": "₹1,000", GST: "₹180", Total: "₹1,180", CGST: "₹90", SGST: "₹90" })),
  test("gst-calculator", "inter-state mode shows IGST, not local halves", [
    F("amt", "2000"), S("rate", "12"), S("mode", "excl"), S("where", "inter"),
  ], { stats: { "Net amount": "₹2,000", GST: "₹240", IGST: "₹240", Total: "₹2,240" }, absentStats: ["CGST", "SGST"] }),
  test("week-number", "January 1 belongs to previous ISO week-year", [
    F("d", "2021-01-01"), S("sys", "iso"),
  ], stats({ "ISO week": "W53", "ISO year": "2020", "Weeks in 2020": "53", "Day of year": "1" })),
  test("week-number", "the same date is US week one", [
    F("d", "2021-01-01"), S("sys", "us"),
  ], { stats: { "US week": "W01", "Day of year": "1", Quarter: "Q1" }, absentStats: ["ISO year"] }),
  test("break-even-calculator", "round units up before calculating required revenue", [
    F("fixed", "100"), F("price", "15"), F("var", "6"), S("c", "$"),
  ], stats({ "Break-even units": "12", "Break-even revenue": "$180", "Contribution margin": "$9 (60%)" })),
  test("break-even-calculator", "selling below the per-unit cost cannot reach break-even", [
    F("fixed", "100"), F("price", "8"), F("var", "10"), S("c", "$"),
  ], stats({ "Break-even units": "Never", "Break-even revenue": "Never", "Contribution margin": "$-2 (-25%)" })),
  test("break-even-calculator", "zero fixed costs and nonnegative contribution need no sales", [
    F("fixed", "0"), F("price", "10"), F("var", "10"), S("c", "$"),
  ], stats({ "Break-even units": "0", "Break-even revenue": "$0", "Contribution margin": "$0 (0%)" })),
  test("salary-calculator", "hourly pay and alternative workweek produce each period", [
    F("amt", "20"), S("per", "h"), F("hours", "30"), F("days", "4"), S("c", "£"),
  ], stats({ Yearly: "£31,200", Monthly: "£2,600", Weekly: "£600", Daily: "£150", Hourly: "£20" })),
  test("salary-calculator", "convert monthly pay back to hourly and daily at a five-day workweek", [
    F("amt", "2600"), S("per", "m"), F("hours", "40"), F("days", "5"), S("c", "$"),
  ], stats({ Yearly: "$31,200", Monthly: "$2,600", Weekly: "$600", Daily: "$120", Hourly: "$15" })),
];
