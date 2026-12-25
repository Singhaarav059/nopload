import assert from "node:assert/strict";
import {transformCss as transform} from "../src/lib/kit/lib/css-format-worker.ts";
const css=(text,opts={})=>transform({text,mode:"minify",indent:"  ",sort:false,keep:true,short:true,...opts});
const checks=[
 [".outer :hover { color:red; }",{}, ".outer :hover{color:red}"],
 ["#ffffff { width:calc(100% - 0px); color:#ffffff; }",{},"#ffffff{width:calc(100% - 0px);color:#fff}"],
 ["#ffffff { color:#ffffff; margin:0px; }",{},"#ffffff{color:#fff;margin:0}"],
 ["#ffffff { color:#ffffff; margin:0px; }",{short:false},"#ffffff{color:#ffffff;margin:0px}"],
 [".probe { --value: a  b ; content:\"a; b { c }\"; }",{},".probe{--value: a  b ;content:\"a; b { c }\"}"],
 [".probe { --value: a  b }",{},".probe{--value: a  b }"],
 [".probe { --value: a  b }",{mode:"format"},".probe {\n  --value: a  b }\n"],
 ["/*! KEEP_FIXED */\n.probe { color: red; /* REMOVE_FIXED */ }",{},"/*! KEEP_FIXED */.probe{color:red}"],
 ["/*! KEEP_FIXED */\n.probe { color: red; /* REMOVE_FIXED */ }",{keep:false},".probe{color:red}"],
 ["@layer first, second;\n@layer first { .probe { color:red; } }",{},"@layer first, second;@layer first{.probe{color:red}}"],
 ["/* ! not exact */ .x {color:red;}",{},".x{color:red}"],
 [".x{--foo: a /*in*/ }",{keep:false},".x{--foo: a /*in*/ }"],
 [".x{--foo: a /*in*/; /*after*/}",{keep:false},".x{--foo: a /*in*/;}"],
 [".probe{margin:0;margin-left:10px;}",{mode:"format",sort:true},".probe {\n  margin: 0;\n  margin-left: 10px;\n}\n"],
 [".probe{opacity:.9;color:red;display:block;}",{mode:"format",sort:true,indent:"\t"},".probe {\n\tcolor: red;\n\tdisplay: block;\n\topacity: .9;\n}\n"],
 [".probe{color:red;display:block;color:blue;opacity:.9}",{mode:"format",sort:true},".probe {\n  color: red;\n  display: block;\n  color: blue;\n  opacity: .9;\n}\n"],
 [".a/**/.b{color:/*in*/red;content:\"/*literal*/;}\";}",{keep:false},".a/**/.b{color:/*in*/red;content:\"/*literal*/;}\"}"],
 ["@media (min-width: calc(1px + 2px)){.probe{color:red}}",{mode:"format"},"@media (min-width: calc(1px + 2px)) {\n  .probe {\n    color: red;\n  }\n}\n"],
 ['@charset "utf-8";\n.probe{color:red;}',{},'@charset "utf-8";.probe{color:red}']
];
for(const [input,opts,want] of checks){const actual=css(input,opts);assert.equal(actual,want,input);assert.equal(css(actual,opts),actual,"idempotence: "+input);}
for(const mode of ["format","minify"])assert.throws(()=>css(".probe{ color:red",{mode}),/Unclosed block/);
console.log(checks.length+" exact PostCSS transforms, "+checks.length+" idempotence assertions and 2 malformed rejections");
