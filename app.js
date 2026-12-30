(() => {
'use strict';
const $ = id => document.getElementById(id);
const R = window.Readiness;
const NL=String.fromCharCode(10);
let files=[], reports=[], outputName='', generation=0;
const limit=5*1024*1024;
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
function clearResults(){reports=[];$('results').hidden=true;$('report').replaceChildren();}
function fail(e){$('error').textContent=e && e.message ? e.message : String(e);}
async function readFile(f){if(f.size>limit)throw new Error(f.name+' is larger than 5 MB.');return await f.text();}
function download(name,text,type){
 const u=URL.createObjectURL(new Blob([text],{type:type||'text/plain;charset=utf-8'}));
 const a=document.createElement('a');a.href=u;a.download=name;document.body.append(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(u),1000);
}
function showFiles(){
 $('file-state').hidden=!files.length;
 $('file-list').textContent=files.length?'Using uploaded files: '+files.map(f=>f.name).join(', ')+'.':'';
 $('paste-wrap').hidden=!!files.length;
}
$('html-files').addEventListener('change',async e=>{
 const id=++generation;$('error').textContent='';
 try{
  const selected=Array.from(e.target.files);
  if(selected.length>20)throw new Error('Upload no more than 20 HTML files at a time.');
  const loaded=await Promise.all(selected.map(async f=>({name:f.name,html:await readFile(f)})));
  if(id!==generation)return;
  files=loaded;clearResults();showFiles();
 }catch(err){if(id===generation){files=[];showFiles();clearResults();fail(err);}e.target.value='';}
});
$('clear-files').addEventListener('click',()=>{++generation;files=[];$('html-files').value='';showFiles();clearResults();});
for(const key of ['robots','sitemap']){
 $(key+'-file').addEventListener('change',async e=>{
  const f=e.target.files[0];if(!f)return;
  try{$(key).value=await readFile(f);$('error').textContent='';clearResults();}catch(err){fail(err);}
  e.target.value='';
 });
}
function render(){
 const count=reports.length;
 if(count===1){
  const r=reports[0];$('grade').hidden=false;$('grade').textContent=r.grade;
  $('result-title').textContent='Readiness grade: '+r.grade;
  $('result-summary').textContent=r.score+' of '+r.total+' checks passed.';
 }else{
  $('grade').hidden=true;$('result-title').textContent=count+' pages checked';
  $('result-summary').textContent=reports.reduce((n,r)=>n+r.total-r.score,0)+' issues found across these pages.';
 }
 const box=$('report');box.replaceChildren();
 reports.forEach((r,i)=>{
  const d=el(count>1?'details':'div',undefined,'panel');
  if(count>1){d.append(el('summary',r.name+' — '+r.grade+' ('+r.score+'/'+r.total+')'));if(i===0)d.open=true;}
  else d.append(el('h3',r.title||r.name));
  if(r.url)d.append(el('p',r.url,'hint break'));
  const list=el('ul',undefined,'checks');
  for(const c of [...r.checks].sort((a,b)=>Number(a.pass)-Number(b.pass))){
   const li=el('li',undefined,c.pass?'pass':'fail');
   li.append(el('span',c.pass?'Pass':'Fix','badge'));
   const body=el('div');body.append(el('strong',c.label),el('p',c.detail,'break'));
   if(!c.pass)body.append(el('p',c.fix,'fixtext'));
   li.append(body);list.append(li);
  }
  d.append(list);
  if(r.crawlerRows.length){
   const wrap=el('div',undefined,'tablewrap');
   const table=el('table');table.append(el('caption','robots.txt rules for this page'));
   const head=el('thead'),hr=el('tr');
   for(const h of ['Crawler','Purpose','Access','Matching rule']){const th=el('th',h);th.scope='col';hr.append(th);}head.append(hr);table.append(head);
   const tb=el('tbody');
   for(const c of r.crawlerRows){const tr=el('tr');for(const v of [c.bot,c.kind,c.allowed?'Allowed':'Blocked',c.rule])tr.append(el('td',v));tb.append(tr);}
   table.append(tb);wrap.append(table);d.append(wrap);
  }
  d.append(el('h3','Notes'));
  const ul=el('ul');for(const n of r.notes)ul.append(el('li',n));d.append(ul);
  const ex=el('details');ex.append(el('summary','Text available without JavaScript'),el('p',r.excerpt||'No body text found.','break'));d.append(ex);
  box.append(d);
 });
 $('results').hidden=false;
 const first=reports[0];
 if(first.url){
  $('gen-site').value=new URL(first.url).origin+'/';
  const urls=Array.from(new Set(reports.map(r=>r.url).filter(Boolean)));
  $('gen-urls').value=urls.join(NL);
  $('gen-canonical').value=first.canonical&&/^https?:/i.test(first.canonical)?first.canonical:first.url;
 }
 $('gen-title-input').value=first.title;
 $('gen-desc').value=first.description;
 $('status').textContent='Check complete. '+$('result-summary').textContent;
 $('result-title').focus();
}
$('run').addEventListener('click',()=>{
 $('error').textContent='';clearResults();
 try{
  const url=files.length?'':$('page-url').value.trim();
  if(url){let u;try{u=new URL(url);}catch{throw new Error('Enter a complete page URL, starting with https:// or http://.');}if(!['http:','https:'].includes(u.protocol)||u.username||u.password)throw new Error('Use an http(s) page URL without embedded credentials.');}
  const input=files.length?files:[{name:'Pasted HTML',html:$('html').value}];
  if(!input[0].html.trim()&&input.length===1)throw new Error('Paste HTML or upload an HTML file first.');
  const robots=$('robots').value,sitemap=$('sitemap').value,headers=$('headers').value;
  for(const v of [robots,sitemap,headers,...input.map(f=>f.html)])if(v.length>limit)throw new Error('Each input must be 5 MB or smaller.');
  for(const f of input)if(!f.html.trim())throw new Error(f.name+' is empty.');
  reports=input.map(f=>R.audit({...f,url,robots,sitemap,headers}));
  render();
 }catch(e){clearResults();fail(e);}
});
function sample(good){
 ++generation;files=[];$('html-files').value='';showFiles();clearResults();$('error').textContent='';
 const url='https://example.com/';
 $('page-url').value=url;
 if(good){
  const paragraph='Example Garden is a neighborhood community garden where volunteers grow vegetables, share tools, and learn about seasonal planting. Visitors can walk through the herb beds, join a weekend workshop, or ask a gardener which plants grow well in small spaces. ';
  const meta=R.generateMeta('Example Garden — community garden and workshops','Meet local gardeners, explore seasonal planting workshops, and volunteer at Example Garden.',url);
  $('html').value='<!doctype html><html lang="en"><head>'+meta+'</head><body><h1>Welcome to Example Garden</h1>'+Array(6).fill('<p>'+paragraph+'</p>').join('')+'<a href="/workshops">See workshops</a></body></html>';
  $('robots').value=R.buildRobots(url,'search','');
  $('sitemap').value=R.buildSitemap(url);
 }else{
  $('html').value='<!doctype html><html><head></head><body><div id="root"></div><script src="/app.js"></script></body></html>';
  $('robots').value='';$('sitemap').value='';
 }
 $('headers').value='';
}
$('sample-good').addEventListener('click',()=>{sample(true);$('run').click();});
$('sample-empty').addEventListener('click',()=>{sample(false);$('run').click();});
$('reset').addEventListener('click',()=>{
 ++generation;files=[];showFiles();clearResults();$('error').textContent='';
 for(const id of ['html','html-files','page-url','robots','sitemap','headers','robots-file','sitemap-file','gen-site','gen-exclude','gen-urls','gen-title-input','gen-desc','gen-canonical'])$(id).value='';
 $('generated').hidden=true;$('gen-error').textContent='';$('status').textContent='Checker reset.';
});
const md=s=>String(s).replace(/[<>]/g,c=>c==='<'?'&lt;':'&gt;').split(NL).join(' ');
$('download-json').addEventListener('click',()=>download('crawler-readiness-report.json',JSON.stringify({generated:new Date().toISOString(),reports},null,2),'application/json'));
$('download-md').addEventListener('click',()=>{
 const out=[];
 for(const r of reports){
  out.push('# '+md(r.name),'', 'Grade: '+r.grade+' ('+r.score+'/'+r.total+')','');
  if(r.url)out.push('URL: '+md(r.url),'');
  for(const c of r.checks)out.push('- '+(c.pass?'PASS':'FIX')+' — '+c.label+': '+md(c.detail)+(c.pass?'':' '+md(c.fix)));
  out.push('');
  if(r.crawlerRows.length){out.push('## Crawler access','');for(const c of r.crawlerRows)out.push('- '+c.bot+': '+(c.allowed?'Allowed':'Blocked')+' ('+md(c.rule)+')');out.push('');}
  out.push('## Notes','',...r.notes.map(n=>'- '+md(n)),'');
 }
 download('crawler-readiness-report.md',out.join(NL),'text/markdown;charset=utf-8');
});
function generate(fn,name){
 $('gen-error').textContent='';
 try{
  const text=fn();outputName=name;$('generated-title').textContent=name;$('generated-text').value=text;$('generated').hidden=false;$('copy-status').textContent='';$('generated-title').focus();
 }catch(e){$('generated').hidden=true;$('gen-error').textContent=e.message;}
}
$('make-robots').addEventListener('click',()=>generate(()=>R.buildRobots($('gen-site').value.trim(),$('gen-policy').value,$('gen-exclude').value),'robots.txt'));
$('make-sitemap').addEventListener('click',()=>generate(()=>R.buildSitemap($('gen-urls').value),'sitemap.xml'));
$('make-meta').addEventListener('click',()=>generate(()=>R.generateMeta($('gen-title-input').value,$('gen-desc').value,$('gen-canonical').value.trim()),'metadata.html'));
$('save').addEventListener('click',()=>download(outputName,$('generated-text').value,outputName.endsWith('.xml')?'application/xml':'text/plain;charset=utf-8'));
$('copy').addEventListener('click',async()=>{
 try{await navigator.clipboard.writeText($('generated-text').value);$('copy-status').textContent='Copied.';}
 catch{$('generated-text').select();$('copy-status').textContent='Select and copy the highlighted text.';}
});
})();
