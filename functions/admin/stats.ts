// /admin/stats: the owner's dashboard for /api/stats. Never linked, never in
// the sitemap, served with noindex and no-store; the page itself holds no
// numbers: it asks for the token, keeps it in this tab only (sessionStorage),
// and fetches the numbers from /api/stats with it.

const PAGE = (nonce: string) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer"><link rel="icon" href="data:,">
<title>AllKit stats</title>
<style nonce="${nonce}">
:root{color-scheme:dark;--bg:#111113;--card:#1b1b1f;--line:#2c2c33;--ink:#f2f1ee;--muted:#9a99a3;--accent:#f26b3a}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.45 system-ui,-apple-system,Segoe UI,sans-serif}
main{max-width:1100px;margin:0 auto;padding:24px 16px 48px}h1{font-size:22px;margin:0 0 4px}h2{font-size:15px;margin:0 0 10px;color:var(--muted);font-weight:600}
.row{display:flex;flex-wrap:wrap;gap:12px;align-items:center}.grid{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));margin-top:12px}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:16px;min-width:0}
.kpis{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));margin-top:16px}.kpi b{display:block;font-size:28px;font-variant-numeric:tabular-nums}.kpi span{color:var(--muted);font-size:13px}
.live b{color:#4ade80}table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}td{padding:5px 0;border-bottom:1px solid var(--line);overflow-wrap:anywhere}td:last-child{text-align:end;padding-inline-start:12px;white-space:nowrap}
.bar{height:4px;background:var(--accent);border-radius:2px;margin-top:3px;opacity:.7}
input,select,button{font:inherit;color:inherit;background:var(--card);border:1px solid var(--line);border-radius:10px;min-height:44px;padding:0 12px}button{cursor:pointer;background:var(--accent);border-color:var(--accent);color:#111;font-weight:600}
#login{max-width:420px;margin:12vh auto 0}#login input{width:100%;margin:10px 0}.muted{color:var(--muted);font-size:13px}svg{display:block;width:100%;height:160px}
.err{color:#f87171}
</style></head><body><main>
<section id="login" hidden><h1>AllKit stats</h1><p class="muted">Paste your dashboard token. It stays in this tab only.</p>
<form id="f"><input id="tok" type="password" autocomplete="current-password" aria-label="Dashboard token" required><button>Open</button></form><p id="lerr" class="err" role="alert"></p></section>
<section id="dash" hidden>
<div class="row"><h1 style="margin-inline-end:auto">AllKit stats</h1>
<select id="days" aria-label="Period"><option value="1">Today</option><option value="7">7 days</option><option value="30" selected>30 days</option><option value="90">90 days</option><option value="365">1 year</option></select>
<button id="out" type="button" style="background:var(--card);color:var(--ink);border-color:var(--line)">Log out</button></div>
<p class="muted">No cookies, no IP addresses stored; visitors are counted with a hash whose salt is thrown away every day. Times are UTC.</p>
<div class="kpis"><div class="card kpi live"><b id="k-active">–</b><span>active now (5 min)</span></div><div class="card kpi"><b id="k-visitors">–</b><span>unique visitors (daily, summed)</span></div><div class="card kpi"><b id="k-visits">–</b><span>visits</span></div><div class="card kpi"><b id="k-views">–</b><span>page views</span></div><div class="card kpi"><b id="k-runs">–</b><span>tool runs</span></div></div>
<div class="card" style="margin-top:12px"><h2>Visitors and tool runs per day</h2><svg id="chart" role="img" aria-label="Visitors per day"></svg></div>
<div class="grid" id="tops"></div></section>
<p id="derr" class="err" role="alert"></p>
</main>
<script nonce="${nonce}">
(function(){
var K="allkit-stats-token",$=function(i){return document.getElementById(i)};
var nf=new Intl.NumberFormat("en");
function token(){try{return sessionStorage.getItem(K)}catch(e){return null}}
function show(dash){$("login").hidden=dash;$("dash").hidden=!dash}
function esc(s){return String(s).replace(/[&<>"]/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]})}
function flag(cc){return /^[A-Z]{2}$/.test(cc)?String.fromCodePoint.apply(null,cc.split("").map(function(c){return 127397+c.charCodeAt(0)}))+" ":""}
var region;try{region=new Intl.DisplayNames(["en"],{type:"region"})}catch(e){}
function table(title,rows,label){var max=rows.length?rows[0][1]:1;return '<div class="card"><h2>'+esc(title)+'</h2>'+(rows.length?'<table>'+rows.map(function(r){return '<tr><td>'+esc(label?label(r[0]):r[0])+'<div class="bar" style="width:'+Math.max(2,Math.round(r[1]/max*100))+'%"></div></td><td>'+nf.format(r[1])+'</td></tr>'}).join("")+'</table>':'<p class="muted">Nothing yet.</p>')+'</div>'}
function chart(daily){var w=1000,h=160,p=4,n=daily.length,max=Math.max(1,Math.max.apply(null,daily.map(function(d){return Math.max(d.visitors,d.runs)})));
var x=function(i){return n<2?w/2:p+i*(w-2*p)/(n-1)},y=function(v){return h-p-v/max*(h-2*p)};
var line=function(k,c){return '<polyline fill="none" stroke="'+c+'" stroke-width="2.5" vector-effect="non-scaling-stroke" points="'+daily.map(function(d,i){return x(i)+","+y(d[k])}).join(" ")+'"/>'};
$("chart").setAttribute("viewBox","0 0 "+w+" "+h);$("chart").setAttribute("preserveAspectRatio","none");$("chart").innerHTML=line("visitors","#f26b3a")+line("runs","#60a5fa")}
function load(){var t=token();if(!t){show(false);return}
fetch("/api/stats?days="+$("days").value,{headers:{Authorization:"Bearer "+t},cache:"no-store"}).then(function(r){
if(r.status===401){try{sessionStorage.removeItem(K)}catch(e){}$("lerr").textContent="That token isn't right.";show(false);return null}
return r.json().then(function(d){if(!r.ok)throw new Error(d.error||r.status);return d})}).then(function(d){if(!d)return;show(true);$("derr").textContent="";
["active","visitors","visits","views","runs"].forEach(function(k){$("k-"+k).textContent=nf.format(k==="active"?d.active:d.totals[k])});
chart(d.daily);
$("tops").innerHTML=table("Top pages",d.pages)+table("Tool runs",d.runs)+table("Countries",d.countries,function(c){return flag(c)+(region&&/^[A-Z]{2}$/.test(c)?region.of(c):c)})+table("Devices",d.devices)+table("Referrers",d.referrers)+table("Languages",d.languages)
}).catch(function(e){$("derr").textContent="Couldn't load: "+e.message})}
$("f").addEventListener("submit",function(e){e.preventDefault();try{sessionStorage.setItem(K,$("tok").value.trim())}catch(x){}$("tok").value="";$("lerr").textContent="";load()});
$("out").addEventListener("click",function(){try{sessionStorage.removeItem(K)}catch(e){}show(false)});
$("days").addEventListener("change",load);
setInterval(function(){if(!$("dash").hidden&&!document.hidden)load()},30000);
load();
})();
</script></body></html>`;

export function onRequestGet() {
  const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
  return new Response(PAGE(nonce), {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
      "Referrer-Policy": "no-referrer",
      "X-Frame-Options": "DENY",
      "Content-Security-Policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src-elem 'nonce-${nonce}'; style-src-attr 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; form-action 'none'; frame-ancestors 'none'; base-uri 'none'`,
    },
  });
}
