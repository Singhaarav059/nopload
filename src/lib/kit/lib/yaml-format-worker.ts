import { parseAllDocuments, isMap, isSeq, isScalar, isAlias, isPair, type Document } from "yaml";

export type YamlSettings={text:string;sort:boolean;optionalStart:boolean};
type Result={code:string;kept:boolean;sortSkipped:boolean};

// Strict syntax with bounded AST traversal, never call toJS or expand aliases.
function read(text:string):Document[]{
 if(text.length>2_000_000)throw new Error("YAML input too large.");
 const docs=parseAllDocuments(text,{intAsBigInt:true,keepSourceTokens:true,strict:true,uniqueKeys:true,prettyErrors:true});
 if(!docs.length&&"errors" in docs&&docs.errors.length)throw docs.errors[0];
 if(!docs.length&&/^%/m.test(text))throw new Error("YAML directive has no document.");
 for(const d of docs)if(d.errors.length)throw d.errors[0];
 let count=0;
 for(const d of docs){
  const anchors=new Set<string>();
  function walk(n:unknown,depth:number){
   if(++count>150_000||depth>256)throw new Error("YAML structure too large.");
   if(isAlias(n)){if(!anchors.has(n.source))throw new Error("Alias refers to an undefined or later anchor: "+n.source);return;}
   if(isMap(n)||isSeq(n)||isScalar(n)){
    if(n.anchor)anchors.add(n.anchor);
    if(isMap(n)||isSeq(n))for(const x of n.items)walk(x,depth+1);
   }else if(isPair(n)){walk(n.key,depth+1);walk(n.value,depth+1);}
  }
  walk(d.contents,0);
 }
 return docs;
}
const val=(v:unknown)=>{
 if(typeof v==="bigint")return ["bigint",String(v)];
 if(typeof v==="number")return ["number",Object.is(v,-0)?"-0":String(v)];
 if(v instanceof Date)return ["date",String(v.getTime())];
 return [typeof v,v];
};
function fingerprint(docs:readonly Document[]){
 const node=(n:unknown):unknown=>{
  if(n===null||n===undefined)return ["empty"];
  if(isPair(n))return ["pair",node(n.key),node(n.value)];
  if(isAlias(n))return ["alias",n.source,n.comment??"",n.commentBefore??""];
  if(isScalar(n)||isMap(n)||isSeq(n)){
   const meta=[n.tag??"",n.anchor??"",n.comment??"",n.commentBefore??""];
   if(isScalar(n)){
    // Even exact numeric value equality is insufficient for decimal precision:
    // the runtime parser uses binary floats. Preserve original scalar spelling.
    const precision=typeof n.value==="number"||typeof n.value==="bigint"||n.value instanceof Date?n.source??"":null;
    return ["scalar",meta,val(n.value),precision];
   }
   return [isMap(n)?"map":"seq",meta,n.items.map(node)];
  }
  throw new Error("Unsupported YAML node.");
 };
 return JSON.stringify(docs.map(d=>[d.commentBefore??"",d.comment??"",!!d.directives?.docStart,!!d.directives?.docEnd,d.directives?.yaml??null,Object.entries(d.directives?.tags??{}).sort(([a],[b])=>a<b?-1:a>b?1:0),node(d.contents)]));
}
function canSort(d:Document){
 // A leading comment may be a document heading rather than a key comment.
 // Keep ambiguous headers in place instead of moving them with the first key.
 if(isMap(d.contents)&&d.contents.items.length&&isScalar(d.contents.items[0].key)&&d.contents.items[0].key.commentBefore)return false;
 let safe=true;
 const walk=(n:unknown)=>{
  if(isAlias(n)){safe=false;return;}
  if(isMap(n)||isSeq(n)||isScalar(n)){
   if(n.anchor||n.tag)safe=false;
   if(isMap(n)&&n.items.some(p=>!isScalar(p.key)||typeof p.key.value!=="string"||p.key.value==="<<"))safe=false;
   if(isMap(n)||isSeq(n))for(const x of n.items)walk(x);
  }else if(isPair(n)){walk(n.key);walk(n.value);}
 };
 walk(d.contents);return safe;
}
function sortMap(d:Document){
 const walk=(n:unknown)=>{
  if(isMap(n)){
   n.items.sort((a,b)=>{const k=(x:unknown)=>isScalar(x)?String(x.value):"";const x=k(a.key),y=k(b.key);return x<y?-1:x>y?1:0;});
   for(const p of n.items)walk(p.value);
  }else if(isSeq(n))for(const x of n.items)walk(x);
  else if(isPair(n)){walk(n.key);walk(n.value);}
 };
 walk(d.contents);
}
function removableStart(text:string,docs:readonly Document[]){
 const d=docs[0];if(!d||!d.directives?.docStart||d.directives.yaml.explicit||Object.keys(d.directives.tags).some(k=>k!=="!!"))return null;
 if(isScalar(d.contents)&&d.contents.source==="")return null; // empty first document is a document
 const at=d.range?.[0];if(at===undefined)return null;
 const marker=text.slice(at).match(/^---[ \t]*(?:\r\n|\n|\r)/);
 return marker?{at,end:at+marker[0].length}:null;
}
async function pretty(text:string){
 const [{format},yaml]=await Promise.all([import("prettier/standalone"),import("prettier/plugins/yaml")]);
 return format(text,{parser:"yaml",plugins:[yaml.default],tabWidth:2,printWidth:100});
}
function checked(code:string,expected:string){
 try{const after=read(code);return !after.some(d=>d.warnings.length)&&fingerprint(after)===expected;}catch{return false;}
}
export async function transformYaml({text,sort,optionalStart}:YamlSettings):Promise<Result>{
 const original=read(text);
 if(original.some(d=>d.warnings.length))return {code:text,kept:true,sortSkipped:sort};
 if(!original.length)return {code:text,kept:false,sortSkipped:false};
 // Prettier keeps scalar source lexemes better than native AST stringification.
 // Its output must still pass exact structured and metadata comparison.
 let ordinary=text,kept=false,sortSkipped=false;
 const originalSig=fingerprint(original);
 try{const candidate=await pretty(text);if(checked(candidate,originalSig))ordinary=candidate;else kept=true;}catch{kept=true;}
 let output=ordinary;
 if(sort){
  const docs=read(ordinary);let changed=false;
  for(const d of docs){
   if(!canSort(d)){sortSkipped=true;continue;}
   const before=fingerprint([d]);sortMap(d);if(fingerprint([d])!==before)changed=true;
  }
  if(changed){
   // Serialize only after authorized safe sort. Never force an output if exact
   // numeric spelling, metadata or another unchanged document was altered.
   const expected=fingerprint(docs);
   try{
    const sorted=docs.map(d=>d.toString({indent:2,lineWidth:0})).join("");
    if(checked(sorted,expected))output=sorted;
    else {sortSkipped=true;kept=true;}
   }catch{sortSkipped=true;kept=true;}
  }
 }
 if(!optionalStart){
  const docs=read(output),marker=removableStart(output,docs);
  if(marker){
   const d=docs[0];if(d.directives)d.directives.docStart=null;
   const next=output.slice(0,marker.at)+output.slice(marker.end);
   if(checked(next,fingerprint(docs)))output=next;
   else kept=true;
  }else if(docs[0]?.directives?.docStart)kept=true;
 }
 return {code:output,kept,sortSkipped};
}
export async function handle(opts:YamlSettings){
 try{self.postMessage({result:await transformYaml(opts)});}catch(e){self.postMessage({error:e instanceof Error?e.message:String(e)});}
}
