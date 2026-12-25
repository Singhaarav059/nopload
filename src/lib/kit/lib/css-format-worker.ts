import postcss, { type ChildNode, type Container, type Declaration } from "postcss";
const WS = /^[\t\n\r\f ]*$/;
const simpleRaw = (s: unknown) => typeof s === "string" && WS.test(s);
// No shorthands, logical aliases, vendor spellings, custom props or duplicate fallback sorting.
const sortable = new Set("background-color color opacity width height min-width max-width min-height max-height display position z-index visibility font-size font-weight text-align line-height cursor overflow-x overflow-y".split(" "));
const colorProps = new Set("color background-color border-top-color border-right-color border-bottom-color border-left-color outline-color text-decoration-color caret-color".split(" "));
const zeroProps = new Set("width height min-width max-width min-height max-height margin margin-top margin-right margin-bottom margin-left padding padding-top padding-right padding-bottom padding-left top right bottom left border-top-width border-right-width border-bottom-width border-left-width outline-width".split(" "));
function safeDecl(d: Declaration) {
  return d.raws.value === undefined &&
    simpleRaw(d.raws.before ?? "") &&
    typeof d.raws.between === "string" && /^[\t\n\r\f ]*:[\t\n\r\f ]*$/.test(d.raws.between) &&
    !d.prop.startsWith("--");
}
function shortValue(d: Declaration) {
  if (!safeDecl(d)) return;
  const prop=d.prop.toLowerCase();
  if (colorProps.has(prop)) {
    const m=/^#([0-9a-f])\1([0-9a-f])\2([0-9a-f])\3$/i.exec(d.value);
    if(m) d.value="#"+m[1]+m[2]+m[3];
  }
  // Only a complete literal length at a known length property; never inside
  // calc(), var(), custom streams, string/url, shorthands with multiple tokens.
  if (zeroProps.has(prop) && /^0(?:\.0+)?(?:px|em|rem|pt|cm|mm|in|pc|ex|ch|vw|vh|vmin|vmax)$/i.test(d.value)) d.value="0";
}
function reorderRule(rule: Container) {
  const ns=rule.nodes;
  if (!ns) return;
  let start=0;
  while(start<ns.length) {
    const ok=(n: ChildNode) => n.type==="decl" && safeDecl(n) && sortable.has(n.prop.toLowerCase());
    if(!ok(ns[start])) {start++;continue;}
    let end=start+1; while(end<ns.length&&ok(ns[end]))end++;
    const batch=ns.slice(start,end) as Declaration[];
    const keys=batch.map(n=>n.prop.toLowerCase());
    // Preserve duplicate declarations exactly. No crossing comments, shorthand
    // declarations, unknown syntax or nested rules. Never alter fallback order.
    if(new Set(keys).size===keys.length&&batch.length>1){
      const sorted=[...batch].sort((a,b)=>a.prop.toLowerCase()<b.prop.toLowerCase()?-1:a.prop.toLowerCase()>b.prop.toLowerCase()?1:0);
      ns.splice(start,batch.length,...sorted);
    }
    start=end;
  }
}
import type { CssSettings as Settings } from "./css-format";
export function transformCss({text,mode,indent,sort,keep,short}: Settings) {
  const root=postcss.parse(text,{from:undefined});
  if(mode==="format"&&sort) root.walkRules(r=>reorderRule(r));
  // Only AST standalone comments between nodes. Preserve internal comments:
  // removing comments in selectors, values or params can fuse tokens/change semantics.
  if(mode==="minify") root.walkComments(c=>{
    if(!keep||!c.text.startsWith("!")||(c.raws.left??"")!=="") c.remove();
  });
  if(mode==="minify"&&short) root.walkDecls(shortValue);
  const format=mode==="format";
  function visit(parent:Container, depth:number) {
    const ns=parent.nodes ?? [];
    ns.forEach((n,i)=>{
      const before=n.raws.before;
      // Never remove syntax markers, semicolons, BOM or hacks hidden in raws.
      if(simpleRaw(before??"")) n.raws.before=format?(depth===0&&i===0?"":"\n"+indent.repeat(depth)):"";
      if(n.type==="decl"){
        if(!n.prop.startsWith("--")&&typeof n.raws.between==="string"&& /^[\t\n\r\f ]*:[\t\n\r\f ]*$/.test(n.raws.between)) n.raws.between=format?": ":":";
        return;
      }
      if(n.type==="rule"||n.type==="atrule"){
        // Block punctuation trivia only; params/selector/afterName and raw values left alone.
        if(n.nodes&&simpleRaw(n.raws.between??"")) n.raws.between=format?" ":"";
        if(n.nodes)visit(n,depth+1);
      }
    });
    const last=ns.at(-1);
    // Without a terminating semicolon, closing trivia may belong to a custom
    // property token stream; preserve it exactly rather than guess.
    const tailCustom=last?.type==="decl"&&last.prop.startsWith("--")&&!parent.raws.semicolon;
    if(!tailCustom&&simpleRaw(parent.raws.after??""))parent.raws.after=format&&ns.length?(parent.type==="root"?"\n":"\n"+indent.repeat(Math.max(0,depth-1))):"";
    // PostCSS semicolon flag also covers blockless at-rules. Change only
    // the final ordinary declaration, never strip @import/@layer statement endings.
    if(last?.type==="decl"&&!last.prop.startsWith("--"))parent.raws.semicolon=format;
  }
  visit(root,0);
  return root.toString();
}
export function handle(opts:Settings) {
  try { self.postMessage({code:transformCss(opts)}); }
  catch(e) { self.postMessage({error:e instanceof Error?e.message:String(e)}); }
}
