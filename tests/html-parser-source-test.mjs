import assert from "node:assert/strict";
import vm from "node:vm";
import {registerHooks} from "node:module";
// App bundler resolves extensionless TypeScript import; Node source test resolves only this exact app module import.
registerHooks({resolve(specifier,context,nextResolve){if(specifier==="./css-format-worker"&&context.parentURL?.endsWith("/src/lib/kit/lib/html-format-worker.ts"))return nextResolve(specifier+".ts",context);return nextResolve(specifier,context)}});
const {transformHtml:f}=await import("../src/lib/kit/lib/html-format-worker.ts");
const fixtures=[
 {slug:"html-minifier",name:"words, pre and title untouched even options off",input:'<span>hello</span> <span>world</span><pre>a  b\n    c</pre><p title="a  b">z</p>',marker:"<span",comments:false,css:false,js:false,bool:false,old:"spaces"},
 {slug:"html-minifier",name:"same preservation with defaults",input:'<span>hello</span> <span>world</span><pre>a  b\n    c</pre><p title="a  b">z</p>',marker:"<span",old:"spaces"},
 {slug:"html-minifier",name:"raw textarea unchanged",input:"<textarea>line  one\n line two</textarea>",marker:"<textarea",old:"textarea"},
 {slug:"html-minifier",name:"non-JS JSON and text/plain untouched",input:'<script type="application/json">{"x":"a  b"}</script><script type="text/plain">A // B  C</script>',marker:"<script",old:"data"},
 {slug:"html-minifier",name:"inline JS parser and JS literal comment preserved",input:'<script>globalThis.out=(function(){return/* note */1})()+":<!--literal-->"</script>',marker:"<script",old:"js",runJS:true},
 {slug:"html-minifier",name:"inline JS off keeps exact raw bytes",input:'<script>globalThis.out = "a  b";</script>',marker:"<script",js:false,old:"rawws"},
 {slug:"html-minifier",name:"inline CSS parser preserves descendant",input:"<style>.outer :hover { color:red; }</style>",marker:"<style",old:"css"},
 {slug:"html-minifier",name:"inline CSS disabled raw unchanged",input:"<style>.probe {  color: red; }</style>",marker:"<style",css:false,old:"rawws"},
 {slug:"html-minifier",name:"deliberate boolean shortening only real attr",input:'<input disabled="disabled" required="required" title=\' disabled="disabled" \'><p>ok</p>',marker:"<input",bool:true,old:"bool"},
 {slug:"html-minifier",name:"boolean default off preserves attribute value",input:'<input disabled="disabled"><p>ok</p>',marker:"<input",bool:false},
 {slug:"html-minifier",name:"ordinary comment removed but entity joining unsafe",input:'<div><!-- ordinary --><p>&am<!-- x -->p;</p></div>',marker:"<div",old:"entity"},
 {slug:"html-minifier",name:"comments off preserves comment and text",input:'<div><!-- ordinary --><p>one  two</p></div>',marker:"<div",comments:false,old:"textws"},
 {slug:"html-minifier",name:"pre initial newline unaffected by retained comment",input:"<pre><!-- first -->\nline  two</pre>",marker:"<pre",old:"textws"},
 {slug:"html-minifier",name:"unsupported template/importmap/external script preserved",input:'<template><script>globalThis.out = "a  b";</script></template><script type="importmap">{"imports":{"a":"b  c"}}</script><script src="">A // B  C</script>',marker:"<template",old:"rawall"},
 {slug:"html-minifier",name:"attribute markup whitespace only",input:'<div   title="a>b"    data-x="a  b" >ok</div>',marker:"<div",old:"attrs"},
 {slug:"html-minifier",name:"unquoted attr slash separator retained",input:'<input value=abc /><p>ok</p>',marker:"<input"},
 {slug:"html-formatter",name:"no invented inline word space",input:"<span>Hello</span><span>world</span>",marker:"<span",ind:"2",old:"formatinline"},
 {slug:"html-formatter",name:"quoted greater-than attribute intact",input:'<div title="a>b" data-x="a  b">x</div>',marker:"<div",ind:"4",old:"attrs"},
 {slug:"html-formatter",name:"pre, textarea and JSON raw exact",input:'<pre>a  b\n    c</pre><textarea>line  one\n line two</textarea><script type="application/json">{"x":"a  b"}</script>',marker:"<pre",ind:"tab",old:"rawall"},
 {slug:"html-formatter",name:"comment-looking script string not removed",input:'<script>globalThis.out="<!--literal-->"</script><div><!-- ordinary --><p>ok</p></div>',marker:"<script",comments:false,old:"jsliteral",runJS:true},
 {slug:"html-formatter",name:"attribute wrapping and indent option",input:'<div title="a>b" data-x="a  b" class="long-attribute-fixed-value"><p>ok</p></div>',marker:"<div",ind:"4",old:"attrs"},
 {slug:"html-formatter",name:"explicit indentation mode permits layout whitespace",input:"<div><p>one</p><p>two</p></div>",marker:"<div",ind:"4",layout:true},
 {slug:"html-minifier",name:"invalid inline JS rejects instead of misleading output",input:"<script>globalThis.out=;</script>",marker:"<script",invalid:true},
];

const vmResult=(h)=>{const s=h.match(/<script>([\s\S]*?)<\/script>/)[1];const ctx=vm.createContext({});new vm.Script(s).runInContext(ctx,{timeout:500});return ctx.out;};
const wants={
"words, pre and title untouched even options off":0,"same preservation with defaults":0,"raw textarea unchanged":0,"non-JS JSON and text/plain untouched":0,
"inline JS off keeps exact raw bytes":0,"inline CSS disabled raw unchanged":0,"boolean default off preserves attribute value":0,
"comments off preserves comment and text":0,"pre initial newline unaffected by retained comment":0,"unsupported template/importmap/external script preserved":0,
"unquoted attr slash separator retained":0,"no invented inline word space":0,"pre, textarea and JSON raw exact":0,
"inline CSS parser preserves descendant":"<style>.outer :hover{color:red}</style>",
"deliberate boolean shortening only real attr":"<input disabled required title=' disabled=\"disabled\" '><p>ok</p>",
"ordinary comment removed but entity joining unsafe":"<div><p>&am<!-- x -->p;</p></div>",
"attribute markup whitespace only":'<div title="a>b" data-x="a  b">ok</div>',
"quoted greater-than attribute intact":'<div\n    title="a>b"\n    data-x="a  b">x</div>',
"comment-looking script string not removed":'<script>globalThis.out="<!--literal-->"</script><div><p>ok</p></div>',
"attribute wrapping and indent option":'<div\n    title="a>b"\n    data-x="a  b"\n    class="long-attribute-fixed-value"><p>ok</p></div>',
"explicit indentation mode permits layout whitespace":"<div>\n    <p>one</p>\n    <p>two</p>\n</div>\n"};
for(const x of fixtures){const o={text:x.input,mode:x.slug==="html-minifier"?"minify":"format",comments:x.comments??true,css:x.css??true,js:x.js??true,boolShort:x.bool??false,indent:x.ind==="tab"?"\t":x.ind==="4"?"    ":"  ",layout:x.layout??false};if(x.invalid){await assert.rejects(()=>f(o),/Unexpected token/);continue}const out=await f(o);if(x.name==="inline JS parser and JS literal comment preserved"){assert.equal(vmResult(out.code),vmResult(x.input));assert.equal(vmResult(out.code),"1:<!--literal-->");}else assert.equal(out.code,wants[x.name]===0?x.input:wants[x.name],x.name);assert.equal((await f({...o,text:out.code})).code,out.code,"idempotence: "+x.name);if(x.name.includes("entity joining"))assert(out.retainedComments);if(x.name==="no invented inline word space")assert(out.conservativeFormat);console.log(JSON.stringify({name:x.name,opts:o,output:out.code}));}
const extras=["<script language=\"vbscript\">A // B  C</script>","<script type=\" \u00a0\">A // B  C</script>","<script type=\" \t\">A // B  C</script>","<script type=\"\u00a0text/javascript\">A // B  C</script>","<script type=\" module \">A // B  C</script>","<style type=\"text/plain\">a  b</style>","<pre><!-- first -->\nline  two</pre>","<template><div   title=\"a  b\">x</div></template>","<svg><text>one  two</text></svg>","<noscript><div   title=\"a  b\">a  b</div></noscript>","<input value=abc />","<p>&am&#32;<!--comment-->p;</p>","<!--[if IE]>special<![endif]--><!--#include file=\"foo\"--><!-- ko x -->x<!-- /ko -->","<script type=\"application/ld+json\">{\"name\":\"A  B\"}</script>"];
const opts={mode:"minify",comments:true,css:true,js:true,boolShort:false,indent:"  ",layout:false};
for(const text of extras){const out=await f({...opts,text});assert.equal(out.code,text,text);console.log(JSON.stringify({name:"extra exact",opts:{...opts,text},output:out.code}));}
const lang='<script language="javascript">globalThis.out=(function(){return/* note */1})()</script>';const l=await f({...opts,text:lang});assert.equal(l.code,'<script language="javascript">globalThis.out=function(){return 1}();</script>');const mod=await f({...opts,text:'<script type="module">export const x = 1;</script>'});assert.equal(mod.code,'<script type="module">export const x=1;</script>');
for(const text of ['<div a="1" a="2">x</div>',"<!-- unterminated","<div title=\"unterminated",'a'.repeat(2_000_001)])await assert.rejects(()=>f({...opts,text}));
console.error("22 exact candidate output checks, 22 idempotence, 1 malformed inline rejection, 14 extra exact raw cases, 2 MIME transformations, 4 malformed/cap rejects");