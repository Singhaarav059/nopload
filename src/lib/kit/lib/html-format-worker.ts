import { parse, parseFragment } from "parse5";
const NS="http://www.w3.org/1999/xhtml";
type Span={startOffset:number;endOffset:number};
type Loc=Span&{startTag?:Span&{attrs?:Record<string,Span>};endTag?:Span;attrs?:Record<string,Span>};
type Attr={name:string;value:string;namespace?:string;prefix?:string};
type Node={nodeName:string;tagName?:string;namespaceURI?:string;attrs?:Attr[];value?:string;data?:string;name?:string;publicId?:string;systemId?:string;mode?:string;sourceCodeLocation?:Loc|null;childNodes?:Node[];content?:Node};
type Edit=Span&{text:string};
type Options={text:string;mode:"minify"|"format";comments:boolean;css:boolean;js:boolean;boolShort:boolean;indent:string;layout:boolean};
type Parsed={root:Node;all:{n:Node;depth:number;protectedContext:boolean}[]};
const protectedTags=new Set("pre textarea script style xmp iframe noembed noframes noscript plaintext template title listing".split(" "));
const directives=/^<!--\s*(?:!|#|\[if\b|\[endif\b|<!\[endif|\$|\/\$|\[\s*-->|\]\s*-->|ko\b|\/ko\b|ng(?:If|For|Template)|vue\b)/i;
const space=/^[\t\n\r\f ]*$/;
const jsMime=new Set(["application/ecmascript","application/javascript","application/x-ecmascript","application/x-javascript","text/ecmascript","text/javascript","text/javascript1.0","text/javascript1.1","text/javascript1.2","text/javascript1.3","text/javascript1.4","text/javascript1.5","text/jscript","text/livescript","text/x-ecmascript","text/x-javascript"]);
const boolElements:Record<string,Set<string>|null>={
  checked:new Set(["input"]),disabled:new Set(["button","fieldset","input","optgroup","option","select","textarea"]),
  selected:new Set(["option"]),readonly:new Set(["input","textarea"]),required:new Set(["input","select","textarea"]),multiple:new Set(["input","select"]),
  hidden:null,autofocus:null,defer:new Set(["script"]),async:new Set(["script"])
};
function tree(text:string):Parsed{
  const errors:string[]=[];
  const o={sourceCodeLocationInfo:true,scriptingEnabled:true,onParseError:(e:{code:string})=>errors.push(e.code)};
  // Full document parser is used when actual document tags/doctype occur. Otherwise
  // parseFragment uses a template context so fragments like tr/td are not dropped.
  let root=parse(text,o) as unknown as Node;
  const initial=root.childNodes??[];
  const html=initial.find(n=>n.tagName==="html");
  const explicit=initial.some(n=>n.nodeName==="#documentType")||!!html?.sourceCodeLocation||!!html?.childNodes?.some(n=>!!n.sourceCodeLocation&&(n.tagName==="head"||n.tagName==="body"));
  if(!explicit){errors.length=0;root=parseFragment(text,o) as unknown as Node;}
  // Common document without doctype is parseable; preserve exact bytes. Other tokenizer/parser errors
  // might invalidate or omit locations, fail closed instead of silently correcting markup.
  const fatal=errors.find(e=>e!=="missing-doctype");
  if(fatal)throw Error("HTML parse error: "+fatal);
  const all:Parsed["all"]=[];
  const stack=[{n:root,depth:0,protectedContext:false}];
  while(stack.length){
    const item=stack.pop()!;
    if(item.depth>512)throw Error("HTML nesting exceeds 512 levels.");
    all.push(item);
    const children=item.n.content?[item.n.content]:item.n.childNodes??[];
    const protect=item.protectedContext||(item.n.namespaceURI!==undefined&&item.n.namespaceURI!==NS)||protectedTags.has(item.n.tagName??"");
    for(let i=children.length-1;i>=0;i--)stack.push({n:children[i],depth:item.depth+(item.n.tagName?1:0),protectedContext:protect});
  }
  return {root,all};
}
function rawBounds(n:Node):Span|undefined {
 const l=n.sourceCodeLocation;return l?.startTag&&l.endTag?{startOffset:l.startTag.endOffset,endOffset:l.endTag.startOffset}:undefined;
}
function getRaw(text:string,n:Node):string|null { const x=rawBounds(n);return x?text.slice(x.startOffset,x.endOffset):null; }
function isBool(n:Node,a:Attr){
 const name=a.name, allow=boolElements[name];
 return n.namespaceURI===NS&&!!n.tagName&&!n.tagName.includes("-")&&!a.namespace&&Object.hasOwn(boolElements,name)&&(allow===null||allow.has(n.tagName))&&(a.value===""||a.value.toLowerCase()===name);
}
function signature(root:Node,{ignoreComments=false,normalizeBool=false,maskInline=false,looseSpace=false}={}):string {
  // Flat semantic fingerprint; coalesce adjacent text nodes if comments are removed.
  const out:unknown[][]=[];
  const stack:{n:Node;closing:boolean;parent?:Node}[]=[{n:root,closing:false}];
  while(stack.length){
    const {n,closing,parent}=stack.pop()!;
    if(closing){out.push(["end"]);continue;}
    if(n.nodeName==="#comment"){if(!ignoreComments)out.push(["comment",n.data]);continue;}
    if(n.nodeName==="#text"){
      // Inline only opt-in, later independently compare exact expected raw script/style bytes.
      const masked=maskInline&&parent?.namespaceURI===NS&&(parent?.tagName==="script"||parent?.tagName==="style");
      let value=masked?"":n.value??"";
      if(looseSpace)value=value.replace(/[\t\n\r\f ]+/g,"");
      if((looseSpace||masked)&&!value)continue;
      const last=out.at(-1);if(last?.[0]==="text")last[1]=String(last[1])+value;else out.push(["text",value]);
      continue;
    }
    if(n.nodeName==="#documentType"){out.push(["doctype",n.name,n.publicId,n.systemId]);continue;}
    const attrs=(n.attrs??[]).map(a=>[a.namespace??"",a.prefix??"",a.name,normalizeBool&&isBool(n,a)?"":a.value]);
    out.push(["node",n.nodeName,n.namespaceURI??"",n.mode??"",attrs]);
    stack.push({n,closing:true});
    const children=n.content?[n.content]:n.childNodes??[];
    for(let i=children.length-1;i>=0;i--)stack.push({n:children[i],parent:n,closing:false});
  }
  return JSON.stringify(out);
}
function textSource(text:string,t:Parsed,loose=false){
 const parts=t.all.filter(({n})=>n.nodeName==="#text"&&n.sourceCodeLocation).map(({n})=>{const l=n.sourceCodeLocation!;return text.slice(l.startOffset,l.endOffset);});
 return loose?parts.map(s=>s.replace(/[\t\n\r\f ]+/g,"")).filter(Boolean).join(""):JSON.stringify(parts);
}
function rawList(text:string,t:Parsed,includePre=true){
  return t.all.filter(({n})=>n.tagName&&(includePre?protectedTags.has(n.tagName):n.tagName==="script"||n.tagName==="style")).map(({n})=>[n.tagName,n.namespaceURI??"",getRaw(text,n)]);
}
function apply(text:string,edits:Edit[]){
  const ordered=edits.slice().sort((a,b)=>b.startOffset-a.startOffset||b.endOffset-a.endOffset);
  let high=text.length;const chunks:string[]=[];
  for(const e of ordered){
    if(e.startOffset<0||e.endOffset<e.startOffset||e.endOffset>high)throw Error("Overlapping HTML source edits.");
    chunks.push(text.slice(e.endOffset,high),e.text);high=e.startOffset;
  }
  chunks.push(text.slice(0,high));return chunks.reverse().join("");
}
function comments(text:string,t:Parsed,remove:boolean){
 if(!remove)return {text,retained:false};
 const edits:Edit[]=[];
 let retained=false;
 for(const {n,protectedContext} of t.all){
  if(n.nodeName!=="#comment")continue;
  const l=n.sourceCodeLocation;if(!l)continue;
  const raw=text.slice(l.startOffset,l.endOffset);
  if(!raw.startsWith("<!--")||!raw.endsWith("-->"))continue;
  if(protectedContext||directives.test(raw)){retained=true;continue;}
  // Never join two adjacent text fragments: it may finish an entity or create
  // a new token. More aggressive eligible candidates get a full semantic check.
  const left=l.startOffset?text[l.startOffset-1]:"";
  const right=l.endOffset<text.length?text[l.endOffset]:"";
  if(left&&right&&!/[\s>]/.test(left)&&!/[\s<]/.test(right)){retained=true;continue;}
  edits.push({...l,text:""});
 }
 const candidate=apply(text,edits);
 // Ignoring comments, preserve real text (including initial pre newline stripping) and DOM.
 try {
   if(signature(t.root,{ignoreComments:true})!==signature(tree(candidate).root,{ignoreComments:true}))return {text,retained:true};
 }catch{return {text,retained:true};}
 return {text:candidate,retained};
}
function markup(text:string,t:Parsed,format:boolean,indent:string){
 const edits:Edit[]=[];
 for(const {n,depth,protectedContext} of t.all){
  if(!n.tagName||n.namespaceURI!==NS||protectedContext||protectedTags.has(n.tagName)||n.tagName.includes("-"))continue;
  const l=n.sourceCodeLocation,s=l?.startTag;if(!s)continue;
  const raw=text.slice(s.startOffset,s.endOffset),m=/^<([^\t\n\r\f />]+)/.exec(raw);
  if(!m||m[1].toLowerCase()!==n.tagName.toLowerCase())continue;
  let pos=s.startOffset+m[0].length;
  const attrs=Object.values(s.attrs??l?.attrs??{}).sort((a,b)=>a.startOffset-b.startOffset);
  if(attrs.length!==(n.attrs?.length??0))continue;
  const local:Edit[]=[];let ok=true;
  for(const a of attrs){
    if(a.startOffset<pos||a.endOffset<a.startOffset||a.endOffset>s.endOffset||!space.test(text.slice(pos,a.startOffset))){ok=false;break;}
    const gap=text.slice(pos,a.startOffset);
    // A separator is required between tag name/previous attribute and next attribute.
    if(!gap.length){ok=false;break;}
    const replacement=format&&attrs.length>1?"\n"+indent.repeat(depth+1):" ";
    local.push({startOffset:pos,endOffset:a.startOffset,text:replacement});pos=a.endOffset;
  }
  if(!ok)continue;
  const tail=text.slice(pos,s.endOffset);
  // Keep separator before slash (unquoted values can otherwise consume slash).
  if(!format&&/^[\t\n\r\f ]+>$/.test(tail))local.push({startOffset:pos,endOffset:s.endOffset-1,text:""});
  if(!format&&/^[\t\n\r\f ]+\/>$/.test(tail))local.push({startOffset:pos,endOffset:s.endOffset-2,text:" "});
  edits.push(...local);
 }
 const out=apply(text,edits);
 try{
  const after=tree(out);
  return signature(after.root)===signature(t.root)&&JSON.stringify(rawList(out,after))===JSON.stringify(rawList(text,t))?out:text;
 }catch{return text;}
}
async function embedded(text:string,t:Parsed,o:Options){
 const edits:Edit[]=[];
 const expectedRaw=new Map<Node,string>();
 for(const {n,protectedContext} of t.all) {
   if(n.namespaceURI!==NS||protectedContext)continue;
   if(o.boolShort&&n.tagName){
    for(const a of n.attrs??[]){
      if(!isBool(n,a)||a.value==="")continue;
      const loc=n.sourceCodeLocation?.startTag?.attrs?.[a.name]??n.sourceCodeLocation?.attrs?.[a.name];if(!loc)continue;
      const raw=text.slice(loc.startOffset,loc.endOffset);
      // Exact literal name=value only, preserve original attribute name casing.
      const m=/^([a-zA-Z]+)[\t\n\r\f ]*=[\t\n\r\f ]*(["'])([a-zA-Z]+)\2$/.exec(raw);
      if(m&&m[1].toLowerCase()===a.name&&m[3].toLowerCase()===a.name)edits.push({...loc,text:m[1]});
    }
   }
   const bounds=rawBounds(n);if(!bounds||!n.tagName)continue;
   const source=text.slice(bounds.startOffset,bounds.endOffset);
   const attr=(key:string)=>n.attrs?.find(a=>a.name===key&&!a.namespace);
   const rawType=attr("type")?.value;
   const lang=attr("language")?.value;
   const scriptType=rawType===undefined?(lang?"text/"+lang:"text/javascript"):rawType===""?"text/javascript":rawType;
   const asciiTrim=(v:string)=>v.replace(/^[\t\n\r\f ]+|[\t\n\r\f ]+$/g,"");
   const classic=jsMime.has(scriptType.toLowerCase())||(rawType!==undefined&&jsMime.has(asciiTrim(rawType).toLowerCase()));
   const isModule=scriptType.toLowerCase()==="module";
   let code:string|undefined;
   if(n.tagName==="style"&&o.css&&(rawType===undefined||rawType===""||rawType.toLowerCase()==="text/css")){
     const {transformCss}=await import("./css-format-worker");
     code=transformCss({text:source,mode:"minify",indent:"",sort:false,keep:true,short:false});
   }
   if(n.tagName==="script"&&o.js&&!attr("src")&&(classic||isModule)){
     const {minify}=await import("terser");
     const v=await minify(source,{compress:false,mangle:false,module:isModule,format:{comments:/^!/,inline_script:true}});
     if(v.code===undefined)throw Error("JavaScript parser produced no output.");code=v.code;
   }
   if(code!==undefined){
    const closing=new RegExp("</"+n.tagName+"(?=[\\t\\n\\r\\f />])","i");
    if(closing.test(code))throw Error("Inline code would introduce an HTML closing tag.");
    edits.push({...bounds,text:code});expectedRaw.set(n,code);
   }
 }
 const out=apply(text,edits),after=tree(out);
 // Exact structure/attributes/text except explicit inline data and boolean equal-name value changes.
 if(signature(t.root,{normalizeBool:o.boolShort,maskInline:true})!==signature(after.root,{normalizeBool:o.boolShort,maskInline:true}))throw Error("HTML transformation changed document structure.");
 const rawExpect=t.all.filter(({n})=>n.tagName&&protectedTags.has(n.tagName)).map(({n})=>[n.tagName,n.namespaceURI??"",expectedRaw.get(n)??getRaw(text,n)]);
 if(JSON.stringify(rawExpect)!==JSON.stringify(rawList(out,after)))throw Error("HTML transformation changed protected raw content.");
 return out;
}
export async function transformHtml(o:Options){
 if(o.text.length>2_000_000)throw Error("HTML input exceeds 2,000,000 characters.");
 let t=tree(o.text);
 const removed=comments(o.text,t,o.mode==="minify"?o.comments:!o.comments);
 let text=removed.text;t=tree(text);
 if(o.mode==="minify"){
  text=markup(text,t,false,"");t=tree(text);
  text=await embedded(text,t,o);
  return {code:text,retainedComments:removed.retained,conservativeFormat:false};
 }
 // Only standalone HTML plugin loaded, no embedded language formatting.
 const [{format},{default:html}]=await Promise.all([import("prettier/standalone"),import("prettier/plugins/html")]);
 try {
  const pretty=await format(text,{parser:"html",plugins:[html],htmlWhitespaceSensitivity:o.layout?"css":"strict",embeddedLanguageFormatting:"off",tabWidth:o.indent==="    "?4:2,useTabs:o.indent==="\t"});
  const after=tree(pretty);
  if(signature(t.root,{looseSpace:o.layout})===signature(after.root,{looseSpace:o.layout})&&textSource(text,t,o.layout)===textSource(pretty,after,o.layout)&&JSON.stringify(rawList(text,t))===JSON.stringify(rawList(pretty,after)))
    return {code:pretty,retainedComments:removed.retained,conservativeFormat:false};
 }catch{/* unsupported formatting falls back to original text + safe tag trivia */}
 return {code:markup(text,t,true,o.indent),retainedComments:removed.retained,conservativeFormat:true};
}
export async function handle(options:Options){
  try {self.postMessage({result:await transformHtml(options)});}
  catch(e){self.postMessage({error:e instanceof Error?e.message:String(e)});}
}
