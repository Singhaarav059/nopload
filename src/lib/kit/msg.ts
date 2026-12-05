// The kit's run-time wording (an error from a tool's run, a note under a setting)
// in the page language: km("This isn't valid JSON at line {line}.", { line }).
// The English is the key, written out in full at the call, so
// `node scripts/kit-i18n.mjs scan` can collect it into src/lib/kit/phrases.json;
// the translations sit in the "opts" strings with the tools' settings. A page
// shows one tool, so the words in use are set once, by the workspace, before the
// tool is shown (setKitWords); until then, and on the server, it's English.
import { format } from "../i18n/format";

type Words = Record<string, string>;
let words: Words | undefined;
let lang = "en";

export function setKitWords(s: Words | undefined, locale: string) {
  words = s;
  lang = locale;
}
export const km = (en: string, vars?: Record<string, string | number>) => format((words && words[en]) || en, vars, lang);
