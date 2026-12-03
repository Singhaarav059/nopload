// The long-form text of a tool page (how to use it, what it does, why the
// files stay private, common questions), read from the dictionary.
// src/components/tools/ToolPageView.tsx lays it out.
import { format, type Dict, type DictKey } from "@/lib/i18n/dictionary";
import { BRAND } from "@/lib/brand";
import { LIMITS, type Tool } from "@/lib/tools";
import type { ToolContent as Content } from "@/lib/seo";

const VARS = { brand: BRAND.name, files: LIMITS.files, mb: LIMITS.mb };

// One of a tool's own texts (tool.{id}.{part}), with its placeholders filled.
export function toolText(t: Dict, tool: Tool, part: string) {
  return format(t[`tool.${tool.id}.${part}` as DictKey] ?? "", VARS);
}

// Texts that exist for this tool, in order: step1…, q1…
function numbered(t: Dict, tool: Tool, part: string) {
  const out: string[] = [];
  for (let n = 1; t[`tool.${tool.id}.${part}${n}` as DictKey] !== undefined; n++) out.push(toolText(t, tool, `${part}${n}`));
  return out;
}

// The written content describes the tool as the free static site runs it:
// in the browser. A tool that the server build runs on its server gets the
// general steps and the server's privacy note, and no questions, since those
// answers are about the in-browser version.
export function contentOf(t: Dict, tool: Tool) {
  const name = toolText(t, tool, "name");
  const onServer = tool.runtime === "server";
  const questions = numbered(t, tool, "q");
  const answers = numbered(t, tool, "a");
  const content: Content = {
    name,
    description: toolText(t, tool, "meta"),
    howTo: format(t["tp.howTo"], { name }),
    steps: onServer ? [t["guide.step1"], t["guide.step2"], t["guide.step3"]] : numbered(t, tool, "step"),
    faq: onServer ? [] : questions.map((q, i) => ({ q, a: answers[i] ?? "" })),
  };
  return { ...content, intro: toolText(t, tool, "intro"), privacy: onServer ? t["tp.privateServer"] : toolText(t, tool, "private"), onServer };
}
