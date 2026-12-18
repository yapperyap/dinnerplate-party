// Safe Markdown renderer for Local AI replies, plus cleanup of control-token remnants.
const NT='/no_think';
export function stripControlTokens(value,streaming=false){
 let t=String(value??'').replace(/\s*\/no_think\b/gi,'').replace(/<think>\s*<\/think>\s*/gi,'');
 if(streaming){
  // Hide a half-streamed "/no_th" or "<thi" at the very end until it resolves.
  const m=t.match(/\s*(\/n[a-z_]{0,7}|<\/?t[a-z]{0,4}>?)$/i);
  if(m&&(NT.startsWith(m[1].toLowerCase())&&m[1].length>=3||'<think>'.startsWith(m[1].toLowerCase())||'</think>'.startsWith(m[1].toLowerCase())))t=t.slice(0,m.index);
 }
 return t;
}
const esc=s=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function safeUrl(u){try{const x=new URL(u.trim(),'https://invalid.example/');return /^(https?:|mailto:)$/.test(x.protocol)&&!/^[/.#]/.test(u.trim())?esc(u.trim()):null}catch{return null}}
function inline(src){
 const stash=[];const keep=h=>'\u0000'+(stash.push(h)-1)+'\u0000';
 let s=src.replace(/(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/g,(_,__,c)=>keep('<code>'+esc(c.trim())+'</code>'));
 s=s.replace(/!?\[([^\]\n]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g,(m,text,url)=>{const u=safeUrl(url);if(!u||m[0]==='!')return m;return keep('<a href="'+u+'" target="_blank" rel="noopener noreferrer">'+inlineText(text)+'</a>')});
 s=s.replace(/(^|[\s(])(https?:\/\/[^\s<)]+[^\s<).,;:!?])/g,(m,pre,url)=>{const u=safeUrl(url);return u?pre+keep('<a href="'+u+'" target="_blank" rel="noopener noreferrer">'+esc(url)+'</a>'):m});
 s=inlineText(s);
 return s.replace(/\u0000(\d+)\u0000/g,(_,i)=>stash[+i]);
}
function inlineText(s){
 s=esc(s);
 s=s.replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g,'<strong>$1</strong>').replace(/__(?=\S)([\s\S]*?\S)__/g,'<strong>$1</strong>');
 s=s.replace(/(^|[^*\w])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?![*\w])/g,'$1<em>$2</em>').replace(/(^|[^_\w])_(?=[^\s_])([^_\n]*?[^\s_])_(?![_\w])/g,'$1<em>$2</em>');
 s=s.replace(/~~(?=\S)([\s\S]*?\S)~~/g,'<del>$1</del>');
 return s;
}
const isRow=l=>/^\s*\|?.+\|.+/.test(l);
const isSep=l=>/^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(l)&&l.includes('-');
const cells=l=>l.trim().replace(/^\|/,'').replace(/\|$/,'').split('|').map(c=>c.trim());
export function renderMarkdown(value){
 const lines=stripControlTokens(value,true).replace(/\r\n?/g,'\n').split('\n');const out=[];let i=0;
 const blockStart=l=>/^\s*(```|~~~)/.test(l)||/^#{1,6}\s/.test(l)||/^\s*>/.test(l)||/^\s*([-*+]|\d+[.)])\s+/.test(l)||/^\s*([-*_])(\s*\1){2,}\s*$/.test(l);
 while(i<lines.length){
  const line=lines[i];
  if(!line.trim()){i++;continue}
  let m=line.match(/^\s*(```|~~~)\s*([\w+-]*)/);
  if(m){const fence=m[1],lang=m[2];const body=[];i++;while(i<lines.length&&!lines[i].trim().startsWith(fence)){body.push(lines[i]);i++}i++;out.push('<pre><code'+(lang?' class="lang-'+esc(lang)+'"':'')+'>'+esc(body.join('\n'))+'</code></pre>');continue}
  m=line.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/);
  if(m){const n=Math.min(6,m[1].length+2);out.push('<h'+n+'>'+inline(m[2])+'</h'+n+'>');i++;continue}
  if(/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)){out.push('<hr>');i++;continue}
  if(/^\s*>/.test(line)){const body=[];while(i<lines.length&&/^\s*>/.test(lines[i])){body.push(lines[i].replace(/^\s*>\s?/,''));i++}out.push('<blockquote>'+renderMarkdown(body.join('\n'))+'</blockquote>');continue}
  if(isRow(line)&&i+1<lines.length&&isSep(lines[i+1])){
   const head=cells(line),align=cells(lines[i+1]).map(c=>/^:-*:$/.test(c)?'center':/-:$/.test(c)?'right':/^:/.test(c)?'left':'');i+=2;const rows=[];
   while(i<lines.length&&lines[i].trim()&&isRow(lines[i])){rows.push(cells(lines[i]));i++}
   const cell=(t,c,k)=>'<'+t+(align[k]?' style="text-align:'+align[k]+'"':'')+'>'+inline(c??'')+'</'+t+'>';
   out.push('<div class="md-table"><table><thead><tr>'+head.map((c,k)=>cell('th',c,k)).join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+head.map((_,k)=>cell('td',r[k],k)).join('')+'</tr>').join('')+'</tbody></table></div>');continue}
  m=line.match(/^(\s*)([-*+]|\d+[.)])\s+/);
  if(m){
   const ordered=/\d/.test(m[2]),base=m[1].length,items=[];const start=ordered?parseInt(m[2],10):1;
   while(i<lines.length){
    const lm=lines[i].match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
    if(lm&&lm[1].length<=base+1&&/\d/.test(lm[2])===ordered){items.push([lm[3]]);i++;continue}
    if(lm&&lm[1].length>base+1&&items.length){items.at(-1).push(lines[i].slice(base+2));i++;continue}
    if(lines[i].trim()&&/^\s{2,}\S/.test(lines[i])&&items.length){items.at(-1).push(lines[i].trim());i++;continue}
    if(!lines[i].trim()&&i+1<lines.length&&/^\s*([-*+]|\d+[.)])\s+/.test(lines[i+1])&&/\d/.test(lines[i+1].match(/([-*+]|\d+)/)[0])===ordered&&lines[i+1].match(/^\s*/)[0].length<=base+1){i++;continue}
    break;
   }
   const tag=ordered?'ol':'ul';
   out.push('<'+tag+(ordered&&start!==1?' start="'+start+'"':'')+'>'+items.map(it=>{const head=it[0],rest=it.slice(1).join('\n');return '<li>'+inline(head)+(rest?renderMarkdown(rest):'')+'</li>'}).join('')+'</'+tag+'>');continue}
  const para=[line];i++;
  while(i<lines.length&&lines[i].trim()&&!blockStart(lines[i])&&!(isRow(lines[i])&&i+1<lines.length&&isSep(lines[i+1]))){para.push(lines[i]);i++}
  out.push('<p>'+para.map(inline).join('<br>')+'</p>');
 }
 return out.join('');
}
