(() => {
'use strict';
const SEARCH = ['OAI-SearchBot','ChatGPT-User','PerplexityBot','Perplexity-User','Claude-SearchBot','Claude-User'];
const TRAINING = ['GPTBot','ClaudeBot','Google-Extended','Applebot-Extended','CCBot','meta-externalagent'];
const NL = String.fromCharCode(10);
const lines = s => s.split(NL).map(l => l.endsWith(String.fromCharCode(13)) ? l.slice(0,-1) : l);
const norm = s => (s || '').split(/\s+/).filter(Boolean).join(' ');
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function webUrl(value, base) {
 try {
  if (!value || !String(value).trim()) return null;
  const u = base ? new URL(value,base) : new URL(value);
  return (u.protocol==='http:'||u.protocol==='https:')&&!u.username&&!u.password ? u : null;
 } catch { return null; }
}
function parseRobots(text) {
 const groups=[],sitemaps=[]; let current=null;
 for(const raw of lines(text)) {
  const line=raw.split('#')[0].trim(), i=line.indexOf(':');
  if(i<0)continue;
  const key=line.slice(0,i).trim().toLowerCase(),value=line.slice(i+1).trim();
  if(key==='user-agent') {
   if(!current||current.started){current={agents:[],rules:[],started:false};groups.push(current);}
   current.agents.push(value.toLowerCase());
  } else if(key==='sitemap') sitemaps.push(value);
  else if(current) {
   current.started=true;
   if(key==='allow'||key==='disallow')current.rules.push({allow:key==='allow',path:value});
  }
 }
 return {groups,sitemaps};
}
// Linear wildcard matching avoids regular-expression backtracking on hostile input.
function matches(pattern,path) {
 const end=pattern.endsWith('$');
 if(end)pattern=pattern.slice(0,-1);
 let p=0,s=0,star=-1,mark=0;
 while(s<path.length) {
  if(p===pattern.length&&!end)return true;
  if(p<pattern.length&&pattern[p]==='*'){star=p++;mark=s;}
  else if(p<pattern.length&&pattern[p]===path[s]){p++;s++;}
  else if(star>=0){p=star+1;s=++mark;}
  else return false;
 }
 while(p<pattern.length&&pattern[p]==='*')p++;
 return p===pattern.length;
}
function robotAccess(parsed,bot,path) {
 const name=bot.toLowerCase();
 let groups=parsed.groups.filter(g=>g.agents.includes(name));
 const specific=groups.length>0;
 if(!specific)groups=parsed.groups.filter(g=>g.agents.includes('*'));
 let best=null;
 for(const g of groups)for(const r of g.rules) {
  if(!r.path)continue;
  if(matches(r.path,path)) {
   const len=r.path.replace(/[$]$/,'').length;
   if(!best||len>best.len||(len===best.len&&r.allow))best={...r,len};
  }
 }
 return {allowed:!best||best.allow,specific,rule:best?(best.allow?'Allow: ':'Disallow: ')+best.path:'No matching restriction'};
}
function checkSitemap(xml,pageUrl) {
 const doc=new DOMParser().parseFromString(xml,'application/xml');
 if(doc.querySelector('parsererror'))return {pass:false,detail:'The sitemap is not well-formed XML.',urls:[]};
 const root=doc.documentElement,kind=root&&root.localName,problems=[],urls=[];
 if(kind!=='urlset'&&kind!=='sitemapindex')return {pass:false,detail:'Root element must be urlset or sitemapindex.',urls:[]};
 const children=Array.from(root.children).filter(e=>e.localName===(kind==='urlset'?'url':'sitemap'));
 for(const c of children) {
  const loc=Array.from(c.children).find(e=>e.localName==='loc');
  if(!loc||!norm(loc.textContent))problems.push('An entry has no loc URL.');
  else urls.push(norm(loc.textContent));
 }
 if(!urls.length)problems.push('No URLs found.');
 if(children.length>50000)problems.push('More than 50,000 entries.');
 let invalid=0,foreign=0;
 for(const s of urls) {
  const u=webUrl(s);
  if(!u)invalid++;
  else if(pageUrl&&(u.host!==pageUrl.host||u.protocol!==pageUrl.protocol))foreign++;
 }
 if(invalid)problems.push(invalid+' invalid or non-absolute URLs.');
 if(foreign)problems.push(foreign+' URLs use a different host or protocol.');
 const dup=urls.length-new Set(urls).size;
 if(dup)problems.push(dup+' duplicate URLs.');
 return {pass:!problems.length,detail:problems.length?Array.from(new Set(problems)).join(' '):urls.length+(kind==='sitemapindex'?' child sitemaps found.':' URLs found.'),urls,kind};
}
function audit({html,name='Pasted HTML',url='',robots='',sitemap='',headers=''}) {
 const doc=new DOMParser().parseFromString(html,'text/html');
 const checks=[],notes=[];
 const add=(label,pass,detail,fix)=>checks.push({label,pass:!!pass,detail:String(detail),fix});
 const attr=(selector,key,value)=>Array.from(doc.querySelectorAll(selector)).filter(e=>(e.getAttribute(key)||'').toLowerCase()===value);
 const content=(key,value)=>{const m=attr('meta',key,value)[0];return m?norm(m.getAttribute('content')):'';};
 const titleEl=doc.querySelector('head > title');
 const title=norm(titleEl&&titleEl.textContent);
 const description=content('name','description');
 const canonicalEls=Array.from(doc.querySelectorAll('link[rel]')).filter(e=>norm(e.getAttribute('rel')).toLowerCase().split(' ').includes('canonical'));
 const canonical=canonicalEls.length?(canonicalEls[0].getAttribute('href')||'').trim():'';
 const explicit=webUrl(url),canonicalUrl=webUrl(canonical),pageUrl=explicit||canonicalUrl||null;
 add('Page title',title,title||'Missing title.','Add a unique <title> that describes this page.');
 add('Meta description',description,description||'Missing description.','Add a meta description that summarizes this page.');
 add('Canonical URL',canonicalUrl&&canonicalEls.length===1,canonicalEls.length?canonicalEls.length+' canonical tag(s): '+(canonical||'(empty)'):'Missing canonical URL.','Add one absolute http(s) URL in <link rel="canonical" href="...">.');
 if(explicit&&canonicalUrl&&explicit.href.split('#')[0]!==canonicalUrl.href.split('#')[0])notes.push('The canonical URL differs from the page URL entered. Confirm that this is intentional.');
 if(description&&(description.length<50||description.length>170))notes.push('Meta description is '+description.length+' characters. Search engines may rewrite or truncate it.');

 const body=doc.body.cloneNode(true);
 body.querySelectorAll('script,style,template,noscript,[hidden]').forEach(e=>e.remove());
 body.querySelectorAll('[style]').forEach(e=>{
  const st=(e.getAttribute('style')||'').toLowerCase().replace(/\s/g,'');
  if(st.includes('display:none')||st.includes('visibility:hidden'))e.remove();
 });
 const walker=doc.createTreeWalker(body,NodeFilter.SHOW_TEXT),parts=[];
 while(walker.nextNode())parts.push(walker.currentNode.nodeValue);
 const text=norm(parts.join(' '));
 add('Content without JavaScript',text.length>=1000,text.length.toLocaleString()+' characters of body text.'+(text.length<200?' Very little content is present in the raw HTML.':''),'Pre-render or server-render the main content. A target of 1,000 characters is only a guideline for naturally short pages.');
 const h1=doc.querySelectorAll('h1').length;
 add('One main heading',h1===1,h1+' h1 element(s).','Use one clear h1 in the raw HTML.');

 const directives=[];
 for(const m of doc.querySelectorAll('meta[name]')) {
  const n=(m.getAttribute('name')||'').toLowerCase();
  if(['robots','googlebot','bingbot',...SEARCH.map(x=>x.toLowerCase()),...TRAINING.map(x=>x.toLowerCase())].includes(n))directives.push({n,v:m.getAttribute('content')||''});
 }
 for(const line of lines(headers)) {
  const i=line.indexOf(':');
  if(i>=0&&line.slice(0,i).trim().toLowerCase()==='x-robots-tag')directives.push({n:'X-Robots-Tag',v:line.slice(i+1).trim()});
 }
 const tokens=directives.flatMap(d=>d.v.toLowerCase().split(/[,\s:]+/));
 const blocked=tokens.includes('noindex')||tokens.includes('none');
 add('Indexing directives',!blocked,directives.length?directives.map(d=>d.n+': '+d.v).join('; '):'No noindex directive supplied.','Remove noindex or none if this page should appear in search. Keep it for previews or pages intentionally excluded.');
 if(tokens.includes('nosnippet')||directives.some(d=>d.v.toLowerCase().replace(/\s/g,'').split(',').includes('max-snippet:0')))notes.push('Snippet restrictions are present and can limit previews and excerpts.');

 const ld=Array.from(doc.querySelectorAll('script[type]')).filter(s=>(s.getAttribute('type')||'').trim().toLowerCase()==='application/ld+json');
 let bad=0;const types=new Set();
 function walk(v,depth=0) {
  if(!v||typeof v!=='object'||depth>30)return;
  if(v['@type'])[].concat(v['@type']).forEach(t=>{if(typeof t==='string')types.add(t);});
  Object.values(v).forEach(x=>walk(x,depth+1));
 }
 for(const s of ld){try{const v=JSON.parse(s.textContent);if(!v||typeof v!=='object'||(Array.isArray(v)&&!v.length))bad++;else walk(v);}catch{bad++;}}
 add('Structured data',ld.length>0&&!bad,ld.length?ld.length+' JSON-LD block(s), '+bad+' invalid.'+(types.size?' Types: '+Array.from(types).join(', '):''):'No JSON-LD found.','Add valid JSON-LD describing content that is visible on the page.');
 const og=['og:title','og:description','og:url','og:type','og:image','og:site_name'].filter(n=>content('property',n));
 add('Social preview metadata',og.length>=4,og.length+' Open Graph fields found.'+(og.length?' '+og.join(', '):''),'Add og:title, og:description, og:url and og:type.');
 const lang=norm(doc.documentElement.getAttribute('lang'));
 add('Document language',lang,lang||'Missing lang attribute.','Set the language on the html element, for example lang="en".');
 let internal=0,external=0;
 for(const a of doc.querySelectorAll('a[href]')) {
  const href=(a.getAttribute('href')||'').trim();
  if(!href||href.startsWith('#'))continue;
  const base=pageUrl||new URL('https://local.invalid/'),u=webUrl(href,base);
  if(u){if(u.host===base.host)internal++;else external++;}
 }
 add('Crawlable links',internal+external>0,internal+' internal and '+external+' external links.','Add ordinary links with href attributes to related pages.');
 const imgs=Array.from(doc.querySelectorAll('img')),missing=imgs.filter(i=>!i.hasAttribute('alt'));
 add('Image alternatives',!missing.length,imgs.length?missing.length+' of '+imgs.length+' images lack alt attributes.':'No images on this page.','Add descriptive alt text, or an empty alt attribute for decorative images.');

 let crawlerRows=[];
 if(robots.trim()) {
  const parsed=parseRobots(robots),path=pageUrl?pageUrl.pathname+pageUrl.search:'/';
  crawlerRows=['Googlebot',...SEARCH,...TRAINING].map(bot=>({bot,kind:SEARCH.includes(bot)?'AI search / retrieval':TRAINING.includes(bot)?'AI training':'Web search',...robotAccess(parsed,bot,path)}));
  const denied=crawlerRows.filter(r=>['Googlebot','OAI-SearchBot','PerplexityBot','Claude-SearchBot'].includes(r.bot)&&!r.allowed);
  add('Search crawler access',!denied.length,denied.length?'Blocked: '+denied.map(r=>r.bot).join(', '):'Search crawlers can access '+path+'.','Review robots.txt if you want this page in search results. Blocking AI training crawlers is a personal choice and does not lower this score.');
  if(!parsed.sitemaps.length)notes.push('robots.txt does not declare a Sitemap.');
 } else notes.push('robots.txt not supplied; crawler access was not scored.');
 if(sitemap.trim()) {
  const sm=checkSitemap(sitemap,pageUrl);
  add('XML sitemap',sm.pass,sm.detail,'Fix the sitemap so it contains unique absolute URLs for the same site.');
  if(sm.pass&&sm.kind==='urlset'&&pageUrl&&!sm.urls.includes((canonicalUrl||pageUrl).href))notes.push('This page was not found in the supplied sitemap.');
 } else notes.push('sitemap.xml not supplied; the sitemap was not scored.');
 const score=checks.filter(c=>c.pass).length,p=score/checks.length;
 const grade=p>=.9?'A':p>=.7?'B':p>=.5?'C':p>=.3?'D':'F';
 return {name,url:pageUrl?pageUrl.href:'',title,description,canonical,score,total:checks.length,grade,checks,notes,crawlerRows,excerpt:text.slice(0,1200)};
}
function buildRobots(site,policy,blocked) {
 const base=webUrl(site);
 if(!base)throw new Error('Enter an absolute http(s) site URL.');
 const paths=lines(blocked).map(s=>s.trim()).filter(Boolean);
 for(const p of paths)if(!p.startsWith('/')||/\s|#/.test(p))throw new Error('Each excluded path must start with / and contain no spaces or #.');
 const group=(agents,allow)=>[...agents.map(a=>'User-agent: '+a),...(allow?['Allow: /',...paths.map(p=>'Disallow: '+p)]:['Disallow: /'])].join(NL);
 return [group(['*'],true),group(SEARCH,policy!=='block-all'),group(TRAINING,policy==='allow-all'),'Sitemap: '+new URL('/sitemap.xml',base.origin).href].join(NL+NL)+NL;
}
function buildSitemap(input) {
 const inputLines=lines(input).map(s=>s.trim()).filter(Boolean),urls=[];
 if(!inputLines.length)throw new Error('Enter at least one URL.');
 let origin=null;
 for(const line of inputLines) {
  const u=webUrl(line);
  if(!u)throw new Error('Invalid absolute URL: '+line);
  if(origin&&u.origin!==origin)throw new Error('Use one protocol and host per sitemap.');
  origin=u.origin;u.hash='';
  if(!urls.includes(u.href))urls.push(u.href);
 }
 if(urls.length>50000)throw new Error('A sitemap can contain at most 50,000 URLs.');
 return '<?xml version="1.0" encoding="UTF-8"?>'+NL+'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+NL+urls.map(u=>'  <url><loc>'+esc(u)+'</loc></url>').join(NL)+NL+'</urlset>'+NL;
}
function generateMeta(title,description,url) {
 const u=webUrl(url);
 if(!title.trim()||!description.trim()||!u)throw new Error('Metadata needs a title, description and absolute page URL.');
 const data={'@context':'https://schema.org','@type':'WebPage',name:title.trim(),description:description.trim(),url:u.href};
 const json=JSON.stringify(data,null,2).split('<').join(String.fromCharCode(92)+'u003c');
 return ['<title>'+esc(title.trim())+'</title>','<meta name="description" content="'+esc(description.trim())+'">','<link rel="canonical" href="'+esc(u.href)+'">',
 ...[['og:title',title.trim()],['og:description',description.trim()],['og:url',u.href],['og:type','website']].map(([k,v])=>'<meta property="'+k+'" content="'+esc(v)+'">'),
 '<script type="application/ld+json">',json,'<'+'/script>',''].join(NL);
}
window.Readiness={audit,parseRobots,robotAccess,checkSitemap,buildRobots,buildSitemap,generateMeta};
})();
