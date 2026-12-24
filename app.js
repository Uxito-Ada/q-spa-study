const $=id=>document.getElementById(id);
const a=$('videoA'), b=$('videoB');
const definitions=[['aesthetics','画面美感','综合构图、色彩、光影、细节和视觉舒适度，你更喜欢哪一段？']];
let task, seen=new Set(), last=0, playing=false, busy=false;
for(const [key,title,desc] of definitions){const row=document.createElement('div');row.className='criterion';row.innerHTML=`<div><strong>${title}</strong><p>${desc}</p></div><div class="choices" role="radiogroup" aria-label="${title}">${[['A','A 更好'],['tie','相当'],['B','B 更好']].map(([value,label])=>`<label><input type="radio" name="${key}" value="${value}"><span>${label}</span></label>`).join('')}</div>`;$('criteria').append(row);}
async function api(path,body){if(window.studyApi)return window.studyApi(path,body);const r=await fetch(path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});const d=await r.json();if(!r.ok)throw Error(d.error||'请求失败');return d;}
function error(e){$('error').textContent=e.message;}
function watched(){return seen.size/10;}
function ready(){return task&&a.readyState>=3&&b.readyState>=3;}
function canSubmit(){return task&&definitions.every(([key])=>document.querySelector(`input[name="${key}"]:checked`));}
function refresh(){$('submit').disabled=busy||!canSubmit();$('play').disabled=!ready();$('replay').disabled=!ready();if(ready())$('watch-status').textContent='请选择各项偏好，然后提交。';}
function pause(){a.pause();b.pause();playing=false;$('play').textContent='播放两段视频';}
async function play(){if(!ready())return;try{if(Math.max(a.currentTime,b.currentTime)>=task.duration-.08){a.currentTime=0;b.currentTime=0;}await Promise.all([a,b].filter(v=>v.currentTime<v.duration-.04).map(v=>v.play()));playing=true;$('play').textContent='暂停播放';}catch(e){pause();error(new Error('播放失败，请重新播放或跳过此组。'));}}
$('start').onclick=async()=>{try{$('start').disabled=true;await api('/api/session',{start:true});$('consent').hidden=true;$('complete').hidden=true;await next();}catch(e){error(e);$('start').disabled=false;}};
async function next(){pause();$('error').textContent='';$('trial').hidden=true;task=await api('/api/next');$('progress').textContent=`${task.done} / ${task.total} 已完成`;if(task.complete){$('complete').hidden=false;window.studyCompleted?.();return;}$('trial').hidden=false;$('ballot').reset();seen=new Set();last=0;a.src=task.a;b.src=task.b;a.load();b.load();$('prompt').textContent=task.prompt;$('seek').value=0;$('watch-status').textContent='正在加载视频…';$('clock').textContent='0:00 / '+format(task.duration);refresh();}
function format(t){return `${Math.floor(t/60)}:${String(Math.floor(t%60)).padStart(2,'0')}`;}
$('play').onclick=()=>playing?pause():play();$('replay').onclick=()=>{pause();a.currentTime=0;b.currentTime=0;last=0;play();};
$('seek').oninput=()=>{pause();const t=Number($('seek').value)/1000*task.duration;a.currentTime=Math.min(t,a.duration);b.currentTime=Math.min(t,b.duration);last=t;};
for(const v of [a,b]){v.oncanplay=refresh;v.onwaiting=()=>{if(playing)pause();};v.onerror=()=>{$('watch-status').textContent='视频加载失败，可重试或跳过。';};}
for(const v of [a,b])v.onended=()=>{if([a,b].every(v=>v.currentTime>=v.duration-.04))pause();};
function tick(){if(task&&!task.complete){const t=Math.max(a.currentTime,b.currentTime);if(playing&&!document.hidden){if(t>=last&&t-last<.5){for(let i=Math.floor(last*10);i<Math.floor(t*10);i++)seen.add(i);}if(!a.paused&&!b.paused&&!a.ended&&!b.ended&&Math.abs(a.currentTime-b.currentTime)>.12)b.currentTime=Math.min(a.currentTime,b.duration);}last=t;$('seek').value=t/task.duration*1000;$('clock').textContent=format(t)+' / '+format(task.duration);refresh();}requestAnimationFrame(tick);}tick();
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause();});
$('ballot').onchange=refresh;
async function submit(votes){if(busy)return;busy=true;refresh();try{await api('/api/vote',{assignment:task.assignment,votes,watched:watched()});await next();}catch(e){error(e);}finally{busy=false;refresh();}}
$('ballot').onsubmit=e=>{e.preventDefault();if(!canSubmit())return;submit(Object.fromEntries(definitions.map(([key])=>[key,document.querySelector(`input[name="${key}"]:checked`).value])));};
$('skip').onclick=()=>submit(Object.fromEntries(definitions.map(([key])=>[key,'skip'])));
$('again').onclick=async()=>{try{await api('/api/session',{start:true});$('complete').hidden=true;await next();}catch(e){error(e);}};
