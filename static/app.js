'use strict';
const $=s=>document.querySelector(s), root=$('#app');
const role=location.pathname==='/tv'?'tv':location.pathname==='/team'?'team':location.pathname==='/host'?'host':location.pathname==='/signup'?'signup':'home';
const e=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const qparam=new URLSearchParams(location.search);
let token='', state=null, busy=false, failure='', audioEnabled=false, cueId=null, audio=null, ac=null, serverOffset=0;
let spin=null, landed=false, prevScores=null;
const getSession=k=>{try{return sessionStorage.getItem(k)||''}catch{return ''}};
const setSession=(k,v)=>{try{sessionStorage.setItem(k,v)}catch{}};
if(role==='host'){
 token=location.hash.slice(1)||getSession('clash.host');if(location.hash){setSession('clash.host',token);history.replaceState(null,'',location.pathname);}
}
if(role==='team')token=getSession('clash.team');
async function request(path,body,auth=token){
 const headers={};if(auth)headers['X-Clash-Token']=auth;
 const opt={headers,cache:'no-store'};
 if(body!==undefined){headers['Content-Type']='application/json';opt.method='POST';opt.body=JSON.stringify(body);}
 const r=await fetch(path,opt);const d=await r.json();if(!r.ok)throw Error(d.error||'Request failed');return d;
}
async function act(action,data={}){
 if(busy)return false;busy=true;failure='';
 try{const r=await request('/api/action',{action,key:state?.key,...data});accept(r.state);return true;}
 catch(err){failure=err.message;status();return false}
 finally{busy=false;}
}
// Counter taps are never dropped: quick ones are added up while a request is on its way.
let tally=0,tallying=false;
async function count(delta){
 tally+=delta;if(tallying)return;tallying=true;failure='';
 while(tally){const n=Math.max(-20,Math.min(20,tally));tally-=n;try{accept((await request('/api/action',{action:'count',key:state.key,turn:state.turns?.at,delta:n})).state)}catch(err){tally=0;failure=err.message;status()}}
 tallying=false;
}
async function poll(){
 try{const v=await request('/api/state');accept(v);if(failure==='Connection interrupted. Reconnecting…'){failure='';status()}}
 catch(err){if(role==='team'&&/expired/.test(err.message)){token='';setSession('clash.team','');state=null;root.innerHTML='<div class="teamphone"><h1>Invitation expired</h1><p>Scan your team’s code on the TV again.</p></div>';failure=err.message}else if(!failure)failure='Connection interrupted. Reconnecting…';status();}
 finally{setTimeout(poll,250)}
}
function accept(s){
 if(!s)return;if(state&&s.epoch===state.epoch&&s.rev<state.rev)return;serverOffset=s.serverTime*1000-Date.now();
 if(document.title!==s.title){document.title=s.title;for(const [k,v] of Object.entries(s.colors))document.documentElement.style.setProperty(k==='accent'?'--gold':'--bg',v)}
 const changed=!state||state.rev!==s.rev||state.epoch!==s.epoch;state=s;
 if(changed){
  if(role!=='host'&&s.cue?.type==='draw'&&cueId!==null&&cueId!==s.cue.id&&s.draw.last)startSpin(s);
  else if(spin&&s.phase!=='draw')stopSpin();
  if(s.phase==='draw'&&s.draw.shown===0)stopSpin();
  render();handleCue(s.cue);}clock();
}
function status(){const n=$('#status');if(n){n.textContent=failure;n.classList.toggle('error',!!failure);}}
// ---- Players, photos and the team reveal ----
const tname=t=>(t.emoji?t.emoji+' ':'')+t.name;
function face(i,cls=''){
 const p=state.players[i];if(!p)return '';
 const f=p.face,initial=e(p.name.slice(0,2));
 return '<span class="face '+cls+'">'+(p.photo?'<img alt="'+e(p.name)+'" src="/photo/'+i+'?v='+p.photo+'" style="width:'+f.zoom*100+'%;transform:translate(-'+f.x+'%,-'+f.y+'%)">':'<b>'+initial+'</b>')+'</span>';
}
const roster=(s,i)=>s.teams[i].players.filter(p=>!(spin&&spin.player===p));
const faces=(s,i,cls='')=>'<div class="faces">'+roster(s,i).map(p=>face(p,cls)).join('')+'</div>';
function stopSpin(){if(spin)clearTimeout(spin.timer);spin=null;landed=false}
function startSpin(s){
 stopSpin();const [player,team]=s.draw.last,started=performance.now(),length=matchMedia('(prefers-reduced-motion:reduce)').matches?300:1650;
 const shown=new Set(s.teams.flatMap(t=>t.players));shown.delete(player);
 const pool=s.players.map((p,i)=>i).filter(i=>s.players[i].playing&&!shown.has(i));
 let n=Math.floor(Math.random()*pool.length);const mine=spin={player,team,face:pool[n],timer:0};
 const step=()=>{
  if(spin!==mine)return;const at=(performance.now()-started)/length;
  if(at>=1){spin=null;landed=true;render();landed=false;if(role==='tv'){sfx('slam');burst(state.teams[team].color,70)}return}
  n=(n+1)%pool.length;mine.face=pool[n];const box=$('#spin-face');if(box)box.innerHTML=face(mine.face,'huge');
  const label=$('#spin-name');if(label)label.textContent=state.players[mine.face].name;
  if(role==='tv')sfx('tick');
  mine.timer=setTimeout(step,50+190*at*at*at);
 };
 if(role==='tv')sfx('roll');mine.timer=setTimeout(step,60);
}
function rosters(s,big=false){
 return '<div class="rosters">'+s.teams.map((t,i)=>'<div class="roster'+(landed&&s.draw.last?.[1]===i?' hit':'')+'" style="--tc:'+t.color+'"><h3>'+e(tname(t))+'</h3><div class="members">'+roster(s,i).map(p=>'<div class="member">'+face(p,big?'mid':'')+'<span>'+e(s.players[p].name)+'</span></div>').join('')+'</div></div>').join('')+'</div>';
}
function drawStage(s){
 const waiting=s.players.map((p,i)=>i).filter(i=>s.players[i].playing&&!s.teams.some(t=>t.players.includes(i))||spin?.player===i);
 let hero;
 if(spin)hero='<div class="drawhero"><div id="spin-face">'+face(spin.face,'huge')+'</div><div class="drawname" id="spin-name">'+e(s.players[spin.face].name)+'</div><p class="detail">Who’s next?</p></div>';
 else if(s.draw.last){const [p,t]=s.draw.last,team=s.teams[t];hero='<div class="drawhero '+(landed?'landed':'')+'" style="--tc:'+team.color+'">'+face(p,'huge')+'<div class="drawname">'+e(s.players[p].name)+'</div><div class="drawteam">'+e(tname(team))+'</div></div>'}
 else hero='<h1>'+'Meet the Teams'+'</h1><p class="detail">'+s.draw.total+' players. '+s.teams.length+' teams. Nobody is safe.</p>';
 return hero+(waiting.length?'<div class="waiting">'+waiting.map(p=>face(p)).join('')+'</div>':'<p class="active">The teams are set!</p>')+rosters(s);
}
let picked=null,editOpen=false;
const hosts=s=>e(s.host)+(s.cohost?' & Jessica':'');
const plural=(n,one,many)=>n+' '+(n===1?one:many);
function mix(s,ids){
 const people=ids.map(i=>s.players[i]),adults=people.filter(p=>p.group==='adult').length;
 return plural(adults,'adult','adults')+', '+plural(people.length-adults,'kid','kids')+' · average age '+Math.round(people.reduce((n,p)=>n+p.age,0)/people.length);
}
// ---- Sign-up ----
const signupUrl=s=>(s.joinBase||location.origin)+'/signup';
function signupPanel(s){
 return '<details class="panel" id="people"'+(peopleOpen?' open':'')+'><summary>Players · '+s.players.length+' signed up</summary><p class="small muted">'+(s.signupOpen?'Everyone scans the code on the TV with their own phone. You can also ':'Sign-up is closed for guests. You can still ')+'<a href="/signup#'+e(token)+'" target="_blank">add someone here ↗</a></p><div class="row">'+btn('signup_open',s.signupOpen?'Close sign-up':'Open sign-up','ghost small',{on:!s.signupOpen})+'<button class="ghost small" data-copy="'+e(signupUrl(s))+'">Copy sign-up link</button></div><div class="people">'+s.players.map((p,i)=>'<div class="person">'+face(i)+'<div><b>'+e(p.name)+'</b><span class="small muted">'+e(p.family)+' · '+p.age+'</span></div><a class="small" href="/signup?id='+encodeURIComponent(p.id)+'#'+e(token)+'" target="_blank">Edit</a><button class="ghost small" data-remove="'+e(p.id)+'" data-name="'+e(p.name)+'" aria-label="Remove '+e(p.name)+'">✕</button></div>').join('')+'</div></details>';
}
let peopleOpen=true;
function lobbyTv(s){
 const n=s.players.filter(p=>p.playing).length,r=s.rematch,champ=r&&s.teams[r.team];
 return '<div class="hero">'+(s.cohost?'<span id="jess-hero"></span>':'')+'<div class="hero-text"><h1>'+e(s.title)+'</h1>'+(r?'<p class="active">The rematch! 👑 '+e(champ.name)+' won last time'+(r.score?' with '+r.score.toLocaleString()+' points':'')+'.</p>':s.tagline?'<p class="detail">'+e(s.tagline)+'</p>':'')+'</div>'+(s.signupOpen?'<div class="joincard signupcard"><h3>Scan to play</h3>'+qrSvg(signupUrl(s))+'<p class="small">'+e(signupUrl(s).replace('http://',''))+'</p></div>':'')+'</div><p class="active">'+(n?plural(n,'player is in!','players are in!'):'Who’s playing?')+'</p><div class="waiting wall">'+s.players.map((p,i)=>p.playing?'<div class="member">'+face(i,'mid')+'<span>'+e(p.name)+'</span></div>':'').join('')+'</div>';
}
function teamEditor(s){
 const teams=s.plan||s.teams.map(t=>t.players),on=new Set(teams.flat()),bench=s.players.map((p,i)=>i).filter(i=>!on.has(i));
 if(picked!==null&&!s.players[picked])picked=null;
 const chip=i=>'<button class="pick'+(picked===i?' picked':'')+'" aria-pressed="'+(picked===i)+'" data-pick="'+i+'">'+face(i)+'<span>'+e(s.players[i].name)+'</span></button>';
 const box=(ids,team,title,color)=>{
  const fam={};for(const i of ids){const f=s.players[i].family?.trim().replace(/\s+/g,' ').toLowerCase();if(f)(fam[f]??=[]).push(s.players[i].name)}
  const clash=team<0?[]:Object.values(fam).filter(x=>x.length>1);
  return '<div class="editteam" style="--tc:'+color+'"><h3>'+title+' <span class="muted small">'+ids.length+'</span></h3><div class="picker">'+ids.map(chip).join('')+'</div>'+
   (s.players[0]?.age!==undefined&&team>=0&&ids.length?'<p class="small muted">'+mix(s,ids)+'</p>':'')+clash.map(x=>'<p class="small warn">Same family: '+e(x.join(' & '))+'</p>').join('')+
   (picked!==null&&!ids.includes(picked)?'<button class="ghost small" data-moveto="'+team+'">'+(team<0?'Sit out':'Move '+e(s.players[picked].name)+' here')+'</button>':'')+'</div>'};
 return '<div class="editor">'+s.teams.map((t,i)=>box(teams[i],i,e(tname(t)),t.color)).join('')+box(bench,-1,'Sitting out','#7a8499')+'</div>';
}
let rulesOpen=false,rulesData=null,rulesError='';
async function loadRules(){try{rulesData=await request('/api/rules',undefined,'');rulesError=''}catch(err){rulesError=err.message}if(state)render()}
function rulesPanel(s){
 const before=['lobby','draw','drawn','finished'].includes(s.phase),list=before?rulesData?.show:rulesData?.rounds[s.round];
 return '<details class="panel" id="rules-panel"'+(rulesOpen?' open':'')+'><summary>Rules · '+(before?'the whole show':e(s.round))+'</summary>'+(rulesError?'<p class="warn">'+e(rulesError)+'</p>':'<ul class="rules">'+(list||['No rules written for this round in rules.json.']).map(x=>'<li>'+e(x)+'</li>').join('')+'</ul>')+'<p class="small muted">Edit rules.json to change this list.</p></details>';
}
// ---- Most Likely To ----
let votePick=null;
const playerIds=s=>s.players.map((p,i)=>i).filter(i=>s.players[i].playing);
const subText=(s,v)=>s.mode==='vote'?s.players[v]?.name??'':v;
function votePhone(s){
 if(votePick?.key!==s.key)votePick=null;const mine=votePick?.player;
 return '<p class="muted">Agree as a team, then vote for one player.</p><div class="picker votes">'+playerIds(s).map(i=>'<button class="pick'+(mine===i?' picked':'')+'" aria-pressed="'+(mine===i)+'" data-vote="'+i+'">'+face(i)+'<span>'+e(s.players[i].name)+'</span></button>').join('')+'</div>'+btn('submit',mine===undefined?'Pick a player':'Vote for '+s.players[mine].name,'primary big votelock',{value:mine},mine===undefined);
}
const voteWall=s=>'<div class="waiting wall">'+playerIds(s).map(i=>face(i,'mid')).join('')+'</div>';
function voteResult(s){
 if(!s.winners?.length)return '<p class="active">No two teams agree. Nobody scores!</p>';
 return '<div class="voted">'+s.winners.map(i=>{const team=s.teams.find(t=>t.players.includes(i)),n=Object.values(s.sub).filter(v=>v===i).length;return '<div class="drawhero landed" style="--tc:'+(team?.color||'var(--gold)')+'">'+face(i,'huge')+'<div><div class="drawname">'+e(s.players[i].name)+'</div><div class="drawteam">'+n+' votes</div></div></div>'}).join('')+'</div>';
}
// ---- Emoji Movies ----
const emojiClues=s=>s.emojis?'<div class="emojis">'+Array.from({length:s.clueCount},(_,i)=>'<span class="'+(s.emojis[i]?'on':'')+'">'+e(s.emojis[i]||'?')+'</span>').join('')+'</div>':'';
// ---- Power cards ----
const cardNames={double:'Double Points',triple:'Triple Points',sabotage:'Sabotage'},cardIcons={double:'×2',triple:'×3',sabotage:'🧊'};
let cardPick=null;
const times=(s,i)=>s.cards[i]?.triple?.now?3:s.cards[i]?.double?.now?2:1;
const frozenBy=(s,i)=>s.cards.findIndex(c=>c.sabotage?.now&&c.sabotage.target===i);
const cardChips=(s,i)=>'<div class="chips">'+Object.keys(cardNames).map(k=>{const c=s.cards[i][k];return '<span class="chip'+(c?c.now?' now':' used':'')+'" title="'+cardNames[k]+(c?' (played)':'')+'">'+cardIcons[k]+'</span>'}).join('')+'</div>';
function cardBanner(s){
 const all=s.cards.flatMap((c,i)=>[...['double','triple'].map(k=>c[k]?.now?'<div class="played" style="--tc:'+s.teams[i].color+'"><b>'+cardIcons[k]+'</b> '+e(tname(s.teams[i]))+' · '+cardNames[k]+'</div>':''),c.sabotage?.now?'<div class="played ice"><b>🧊</b> '+e(tname(s.teams[c.sabotage.target]))+' frozen by '+e(s.teams[i].name)+'</div>':'']).join('');
 return all?'<div class="playedrow">'+all+'</div>':'';
}
const canSabotage=s=>['buzz','audio'].includes(s.mode)&&!s.cards.some(c=>c.sabotage?.now);
function phoneCards(s){
 if(s.phase!=='ready'||s.mode==='final'||s.wheel)return '';const mine=s.cards[s.team],now=Object.keys(mine).filter(k=>mine[k].now);
 let body=now.map(k=>'<p class="active">'+cardIcons[k]+' '+cardNames[k]+(k==='sabotage'?' on '+e(s.teams[mine[k].target].name):'')+' is in play!</p>').join('');
 if(['double','triple'].includes(cardPick)&&!mine[cardPick]&&times(s,s.team)===1)body+='<p>'+(cardPick==='triple'?'Triple':'Double')+' everything you win on the next question?</p><div class="row">'+btn('card','Yes, '+cardPick+' it!','primary big',{card:cardPick})+'<button class="ghost" data-card="">Keep it</button></div>';
 else if(cardPick==='sabotage'&&!mine.sabotage&&canSabotage(s))body+='<p>Whose buzzer do you want to freeze?</p><div class="row">'+s.teams.map((t,i)=>i===s.team?'':btn('card',tname(t),'',{card:'sabotage',target:i})).join('')+'<button class="ghost" data-card="">Keep it</button></div>';
 else{
  const left=Object.keys(cardNames).filter(k=>!mine[k]);if(!left.length&&!now.length)return '';
  body+='<div class="row">'+left.map(k=>'<button data-card="'+k+'" '+((k==='sabotage'?!canSabotage(s):times(s,s.team)>1)?'disabled':'')+'>'+cardIcons[k]+' '+cardNames[k]+'</button>').join('')+'</div>'+(left.includes('sabotage')&&!canSabotage(s)?'<p class="small muted">'+(['buzz','audio'].includes(s.mode)?'Sabotage has already been played on this question.':'Sabotage only works in the buzzer rounds.')+'</p>':'');
 }
 return '<div class="panel cardpanel"><h3>Power cards</h3>'+body+'</div>';
}
function hostCards(s){
 if(!['intro','ready','revealed'].includes(s.phase)||s.mode==='final')return '';const ready=s.phase==='ready';
 return '<details class="panel" id="host-cards"'+(cardsOpen?' open':'')+'><summary>Power cards</summary><p class="small muted">Teams play these on their phones once you prepare a question. Give them a moment before you open it. These buttons are a backup.</p>'+s.teams.map((t,i)=>'<div class="cardrow" style="--tc:'+t.color+'"><b>'+e(tname(t))+'</b><div class="row">'+Object.keys(cardNames).map(k=>{const c=s.cards[i][k];
  if(c)return c.now&&ready?btn('card_undo','Take back '+cardNames[k],'ghost small',{team:i,card:k}):'<span class="small muted">'+cardNames[k]+(c.now?' in play':' used')+'</span>';
  if(!ready)return '<span class="small">'+cardIcons[k]+' '+cardNames[k]+' ready</span>';
  return k!=='sabotage'?btn('card',cardIcons[k]+' '+cardNames[k].split(' ')[0],'ghost small',{team:i,card:k},times(s,i)>1):canSabotage(s)?s.teams.map((x,n)=>n===i?'':btn('card','🧊 '+x.name,'ghost small',{team:i,card:k,target:n})).join(''):''}).join('')+'</div></div>').join('')+'</details>';
}
let cardsOpen=false;
// ---- Bonus wheel ----
let wheelBox=null,wheelFrame=0,wheelTick=-1;
const wheelColors=['#F3C65F','#3B5BDB','#FF7A5C','#1F8A70','#B99AFF','#C2255C','#64A8FF','#D9660B'];
function wheelSvg(list){
 const n=list.length,pt=(a,r)=>[(100+r*Math.sin(a)).toFixed(2),(100-r*Math.cos(a)).toFixed(2)],step=2*Math.PI/n,size=n>10?8:9.5;
 return '<svg class="wheel" viewBox="0 0 200 200"><g class="wheel-turn">'+list.map((x,i)=>{const [x1,y1]=pt(i*step,96),[x2,y2]=pt((i+1)*step,96),c=wheelColors[(i===n-1&&n%wheelColors.length===1?i+3:i)%wheelColors.length],mid=(i+.5)*360/n,dark=['#F3C65F','#FF7A5C','#B99AFF','#64A8FF'].includes(c);
  return '<path data-slice="'+i+'" d="M100 100L'+x1+' '+y1+'A96 96 0 0 1 '+x2+' '+y2+'Z" fill="'+c+'" stroke="#fff" stroke-width="1"/><text transform="rotate('+mid+' 100 100) translate(100 10) rotate(90)" font-size="'+Math.min(size,70/(x.label.length*.62)).toFixed(1)+'" dominant-baseline="central" fill="'+(dark?'#141a28':'#fff')+'">'+e(x.label)+'</text>'}).join('')+'</g><circle cx="100" cy="100" r="13" fill="#141a28" stroke="#f1d185" stroke-width="3"/><circle cx="100" cy="100" r="97" fill="none" stroke="#f1d185" stroke-width="4"/><path d="M91 0h18l-9 17z" fill="#fff" stroke="#141a28" stroke-width="1.5"/></svg>';
}
function wheelTurn(){
 cancelAnimationFrame(wheelFrame);const w=state?.wheel,g=wheelBox?.querySelector('.wheel-turn');if(!w||!g||!wheelBox.isConnected)return;
 const n=w.slices.length;let deg=0;
 if(w.state==='offered')deg=(Date.now()/90)%360;
 else{const end=360*7-(w.index+w.jitter)*360/n,still=matchMedia('(prefers-reduced-motion:reduce)').matches;
  const x=w.state==='landed'||still?1:Math.max(0,Math.min(1,((Date.now()+serverOffset)/1000-w.at)/(w.seconds-.25)));deg=end*(1-(1-x)**3.2);
  const at=Math.floor(deg/(360/n));if(w.state==='spinning'&&at!==wheelTick){wheelTick=at;sfx('tick')}}
 g.setAttribute('transform','rotate('+deg.toFixed(2)+' 100 100)');if(w.state!=='landed')wheelFrame=requestAnimationFrame(wheelTurn);
}
const wheelChoices=s=>{const w=s.wheel,x=w.slices[w.index];return (w.choices||[]).map(c=>btn('wheel_pick',x.type==='gift'?tname(s.teams[c]):cardIcons[c]+' '+cardNames[c],'',{choice:c})).join('')};
function wheelStage(s){
 const w=s.wheel,t=s.teams[w.team],x=w.state==='landed'?w.slices[w.index]:null;
 return '<div class="wheelwrap" style="--tc:'+t.color+'"><div id="wheel-slot"></div><div class="wheelside">'+faces(s,w.team,'mid')+'<div class="active" style="color:'+t.color+'">'+e(tname(t))+'</div>'+(x?'<div class="wheelresult">'+e(x.label)+'</div><p class="detail">'+e(w.text)+'</p>'+(w.open?'<p class="active">'+(x.type==='dare'?'Worth '+x.points+' points':'Choose on your phone!')+'</p>':''):'<p class="detail">'+(w.state==='offered'?'Hit SPIN on your phone!':'Round and round it goes…')+'</p>')+'</div></div>';
}
function placeWheel(){
 const slot=$('#wheel-slot');if(!slot){wheelBox=null;return}
 const id=JSON.stringify(state.wheel.slices);if(!wheelBox||wheelBox.dataset.id!==id){wheelBox=document.createElement('div');wheelBox.dataset.id=id;wheelBox.innerHTML=wheelSvg(state.wheel.slices)}
 slot.append(wheelBox);wheelTurn();
}
let wheelTeam='-1';
function wheelPanel(s){
 if(!['intro','ready','revealed'].includes(s.phase))return '';const w=s.wheel;let body='';
 if(w&&w.state!=='landed')body='<p><b style="color:'+s.teams[w.team].color+'">'+e(tname(s.teams[w.team]))+'</b> '+(w.state==='offered'?'can press SPIN on their phone.':'is spinning…')+'</p>'+(w.state==='offered'?'<div class="row">'+btn('wheel_spin','Spin for them','primary')+btn('wheel_close','Cancel','ghost')+'</div>':'');
 else{
  if(w){const x=w.slices[w.index];body='<p><b style="color:'+s.teams[w.team].color+'">'+e(tname(s.teams[w.team]))+'</b> landed on <b>'+e(x.label)+'</b>. '+e(w.text)+'</p><div class="row">'+(w.open&&x.type!=='dare'?wheelChoices(s):w.open?btn('wheel_dare','They did it! +'+x.points,'good',{done:true})+btn('wheel_dare','No points','bad',{done:false}):(x.type==='again'?btn('wheel','Spin again','primary',{team:w.team}):'')+btn('wheel_close','Close the wheel','ghost'))+'</div>'}
  if(!w?.open)body+='<div class="field"><select id="wheel-team"><option value="-1">Random team</option>'+s.teams.map((t,i)=>'<option value="'+i+'"'+(wheelTeam===String(i)?' selected':'')+'>'+e(tname(t))+'</option>').join('')+'</select><button id="wheel-go">Give them a spin</button></div>';
 }
 return '<div class="panel"><h3>🎡 Bonus wheel</h3>'+body+'<p class="small muted">Change the slices in wheel.json.</p></div>';
}
// ---- One team at a time ----
const clockText=n=>n>90?Math.floor(n/60)+':'+String(n%60).padStart(2,'0'):n+'s';
function counter(s){  // tap counter for the team that is playing
 if(!s.turns?.count||turnTeam(s)===null||!['open','locked'].includes(s.phase))return '';const t=turnTeam(s),n=s.turns.results[t]??0;
 return '<div class="counter" style="--tc:'+s.teams[t].color+'"><button class="ghost" data-count="-1" aria-label="Take one away" '+(n<1?'disabled':'')+'>−1</button><div><b>'+e(n)+'</b><span>'+e(s.question.unit)+' · '+e(s.teams[t].name)+'</span></div><button class="good" data-count="1" aria-label="Add one">+1</button></div>';
}
function turnList(s){  // private prompts for the team that is playing, on the host screen only
 const lists=s.question.lists;if(!lists||!s.turns)return '';const at=s.turns.at??0,list=lists[at];if(!list)return '<p class="warn">There is no list left for this team. Make up some prompts!</p>';
 return '<div class="answer turnlist"><span class="meta">Only for '+e(tname(s.teams[s.turns.order[at]]))+'’s actors</span><ol>'+list.map(x=>'<li>'+e(x)+'</li>').join('')+'</ol></div>';
}
const turnTeam=s=>s.turns&&s.turns.at!==null?s.turns.order[s.turns.at]:null;
const lastTurn=s=>!s.turns||s.turns.at===s.turns.order.length-1;
function turnStrip(s){
 return '<div class="turns">'+s.turns.order.map((t,n)=>{const r=s.turns.results[t],now=n===s.turns.at,p=s.spot[t];
  return '<div class="turn'+(now?' now':'')+'" style="--tc:'+s.teams[t].color+'">'+(p!==undefined?face(p):'')+'<div><b>'+e(p!==undefined?s.players[p].name:s.teams[t].name)+'</b><span>'+(r!==undefined?e(r)+' '+e(s.unit||''):now?'Playing now':n===(s.turns.at??-1)+1?'Up next':'Waiting')+'</span></div></div>'}).join('')+'</div>';
}
function turnStage(s){
 const t=turnTeam(s),p=s.spot[t],team=s.teams[t],r=s.turns.results[t];
 return '<div class="turnhero" style="--tc:'+team.color+'">'+(p!==undefined?face(p,'big'):'')+'<div><div class="active" style="color:'+team.color+'">'+e(p!==undefined?s.players[p].name+' for ':'')+e(tname(team))+'</div>'+(s.phase==='open'?'<div class="timer turnclock" data-timer></div>'+(s.turns.count?'<div class="livecount">'+e(r??0)+' <small>'+e(s.unit||'')+'</small></div>':''):'<div class="turnresult">'+(r!==undefined?e(r)+' <small>'+e(s.unit||'')+'</small>':'Time! Checking the result…')+'</div>')+'</div></div>'+turnStrip(s);
}
const canEdit=s=>['intro','ready','revealed'].includes(s.phase);
function joinCards(s){
 const base=s.joinBase||location.origin;
 return '<h1>Meet your teams</h1><p class="detail">Scan your team’s code with one phone, or open <b>'+e(base.replace('http://',''))+'/team</b></p><div class="joincards">'+s.teams.map((t,i)=>'<div class="joincard" style="--tc:'+t.color+'"><h3>'+e(tname(t))+'</h3><div class="members">'+t.players.map(p=>'<div class="member">'+face(p,'mid')+'<span>'+e(s.players[p].name)+'</span></div>').join('')+'</div>'+(t.joined?'<div class="joined">✓ Phone connected</div>':qrSvg(base+'/team?code='+s.codes[i])+'<div class="code">'+e(s.codes[i])+'</div>')+'</div>').join('')+'</div>';
}
function spotlight(s,only){
 const ids=Object.entries(s.spot||{}).filter(([t])=>only===undefined||Number(t)===only);if(!ids.length)return '';
 return '<div class="spotlight">'+ids.map(([t,p])=>'<div class="member" style="--tc:'+s.teams[t].color+'">'+face(p,'big')+'<span>'+e(s.players[p].name)+'</span></div>').join('')+'</div>';
}
const crowned=(s,i)=>s.rematch?.team===i?'👑 '+s.teams[i].name:tname(s.teams[i]);
function scoreCards(s){return '<div class="teams" style="--n:'+s.teams.length+'">'+s.teams.map((t,i)=>'<div class="teamcard'+(s.buzz===i?' hot':'')+'" style="--tc:'+t.color+'"><div class="name">'+e(crowned(s,i))+'</div>'+(role==='tv'?cardChips(s,i):'')+(role!=='team'?faces(s,i):'')+'<div class="score" data-score="'+i+'">'+t.score.toLocaleString()+'</div>'+(role==='host'?cardChips(s,i)+'<div class="small muted"><span class="pip '+(t.joined?'on':'')+'"></span>'+(t.joined?'Joined':'Not joined')+'</div>':'')+'</div>').join('')+'</div>';}
const labels={lobby:'Lobby',draw:'Team reveal',drawn:'Teams set',intro:'Round introduction',ready:'Ready',open:'Open',buzzed:'Answer time',secret:'Private answer',secret_locked:'Private answers locked',wager:'Wagers open',wager_locked:'Wagers locked',locked:'Locked · judging',revealed:'Results',finished:'Final standings'};
const btn=(a,label,cls='',d={},disabled=false)=>'<button class="'+cls+'" data-act="'+a+'" data-args="'+e(JSON.stringify(d))+'" '+(disabled?'disabled':'')+'>'+e(label)+'</button>';
const control=(text,cls='',id='')=>'<button class="'+cls+'" id="'+id+'">'+e(text)+'</button>';
function controls(s){
 const p=s.phase,m=s.mode,b=[];
 if(p==='lobby')b.push(btn('begin','Begin show · reveal these teams','primary'),btn('begin','Skip the reveal','ghost',{quick:true}));
 if(p==='draw'){
  if(s.draw.shown<s.draw.total)b.push(btn('draw_next','Reveal next player','primary',{},s.draw.auto),btn('draw_auto',s.draw.auto?'Pause auto-reveal':'Auto-reveal everyone','ghost'));
  else b.push(btn('draw_finish','Show teams & phone codes','primary'));
 }
 if(p==='drawn')b.push(btn('start_rounds','Start round one','primary'));
 if(['draw','drawn'].includes(p))b.push(control('Back to lobby','ghost','back-lobby'));
 if(p==='ready'&&Object.keys(s.spot).length)b.push(btn('respin','Pick different players','ghost'));
 if(p==='intro')b.push(btn('ready','Prepare first question','primary'));
 if(p==='ready')b.push(btn('open',s.turns?'Start: '+s.teams[s.turns.order[0]].name:m==='final'?'Open secret wagers':m==='family'?'Collect private answers':'Open question','primary'));
 if(p==='secret_locked')b.push(btn('open','Hand phones to teammates · open predictions','primary'));
 if(p==='wager_locked')b.push(btn('open','Reveal final question · open answers','primary'));
 if(['open','secret','wager','buzzed'].includes(p)){
  b.push(btn('lock',s.turns?'Stop the clock':'Lock now',s.turns?'primary':'ghost'));
  if(s.paused)b.push(btn('resume','Resume timer','primary'));else if(s.deadline)b.push(btn('pause','Pause timer','ghost'));
 }
 if(s.buzz!==null&&['buzzed','locked'].includes(p)){
  b.push(btn('verdict','Correct +'+s.points*times(s,s.buzz),'good',{correct:true}),btn('verdict','Wrong −'+(s.question.penalty??50),'bad',{correct:false}));
 }
 if(m==='audio'&&['open','buzzed','locked'].includes(p))b.push(btn('replay','Play mystery sound','primary'));
 if(s.turns&&p==='locked'&&!lastTurn(s))b.push(btn('next_turn','Next team: '+s.teams[s.turns.order[s.turns.at+1]].name,'primary',{},s.turns.results[turnTeam(s)]===undefined));
 if(s.turns&&['open','locked'].includes(p))b.push(btn('redo_turn','Redo this turn','ghost'));
 if(p==='locked'&&s.buzz===null&&lastTurn(s))b.push(btn('reveal','Score & reveal','primary'));
 if(p==='revealed')b.push(btn('next',s.r===s.roundCount-1&&s.i===s.questionCount-1?'Crown the champion':'Continue','primary'));
 if(!['lobby','draw','drawn','intro','finished','revealed'].includes(p))b.push(control('Skip question','ghost','skip'));
 return b.join('');
}
function questionHost(s){
 const q=s.question,p=s.phase;
 if(p==='lobby'){
  return '<h2>Tonight’s teams</h2><p class="muted">Tap a player, then tap another player to swap them, or a team to move them there.</p><div class="row">'+btn('shuffle','🎲 Random teams','primary')+'<label class="small">Teams <select id="team-count">'+[0,...Array.from({length:s.teamsMost-1},(_,i)=>i+2)].map(n=>'<option value="'+n+'"'+(n===s.teamsWanted?' selected':'')+'>'+(n||'Automatic ('+s.teams.length+')')+'</option>').join('')+'</select></label></div><p class="small muted">Mixes families, and balances adults, kids and ages. Click again for a new mix.</p>'+teamEditor(s);
 }
 if(p==='draw')return '<h2>'+'Team reveal'+' · '+s.draw.shown+' / '+s.draw.total+'</h2>'+(s.draw.last?'<p>Last revealed: <b>'+e(s.players[s.draw.last[0]].name)+'</b> → <b style="color:'+s.teams[s.draw.last[1]].color+'">'+e(tname(s.teams[s.draw.last[1]]))+'</b>. The TV takes about 2 seconds to land.</p>':'<p class="muted">Go one at a time, or let it run.</p>')+rosters(s);
 if(p==='drawn')return '<h2>Teams are set</h2><p class="muted">The TV shows a QR code per team. One phone each, then start round one. You can still move players.</p>'+teamEditor(s);
 if(p==='intro')return '<h2>'+e(s.round)+'</h2><p>'+e(s.intro)+'</p>';
 if(p==='finished')return '<h2>Final standings</h2>'+winners(s);
 const answer=q.answer??q.number;
 return '<div class="row"><span class="meta">Question '+(s.i+1)+' / '+s.questionCount+' · '+e(q.mode)+'</span><span class="spacer"></span><span class="timer" data-timer>—</span></div><h2>'+e(q.prompt)+'</h2>'+(q.detail?'<p>'+e(q.detail)+'</p>':'')+(q.emojis?'<div class="emojis">'+q.emojis.map((x,i)=>'<span class="'+(s.emojis?.[i]?'on':'')+'">'+e(x)+'</span>').join('')+'</div><p class="small muted">'+(s.emojis?s.emojis.length+' of '+q.emojis.length+' clues on the TV · now worth '+s.points+' points':'Clues appear one at a time, every '+q.seconds/q.emojis.length+' seconds.')+'</p>':'')+spotlight(s)+(q.note?'<p class="muted">'+e(q.note)+'</p>':'')+counter(s)+turnList(s)+(q.category?'<p class="meta">Category: '+e(q.category)+'</p>':'')+
 (answer!==undefined?'<div class="answer"><span class="meta">Private answer</span><br>'+e(answer)+(q.unit?' '+e(q.unit):'')+'</div>':'')+
 (q.board?'<div class="board">'+q.board.map(([v,p])=>'<div><span>'+e(v)+'</span><b>'+p+'</b></div>').join('')+'</div>':'')+
 (s.buzz!==null?'<h3 style="margin-top:12px;color:'+s.teams[s.buzz].color+'">'+e(s.teams[s.buzz].name)+' has the floor</h3>':'');
}
function gradeHost(s){
 const p=s.phase,m=s.mode;if(['lobby','draw','drawn','intro','ready','finished','revealed'].includes(p))return '';
 if(['buzz','audio'].includes(m)&&p==='open'){
  return '<div class="panel"><h3>Manual buzzers</h3><p class="small muted">Backup if a phone fails.</p><div class="row">'+s.teams.map((t,i)=>btn('buzz',t.name,'ghost',{team:i},s.excluded.includes(i)||s.paused)).join('')+'</div></div>';
 }
 if(['buzz','audio'].includes(m))return '';
 const list=s.teams.map((t,i)=>{
  const k=String(i),v=s.sub[k],secret=s.secret[k],wager=s.wagers[k],j=s.judges[k],id='manual-'+i;
  let body='';
  if(m==='physical'){
   body='<div class="field"><input id="judge-'+i+'" type="number" min="0" max="'+(s.question.max??100000)+'" step="any" value="'+e(j??'')+'" placeholder="'+e(s.question.unit)+'"><button data-judge="'+i+'" '+(p!=='locked'||(s.turns&&s.turns.order.indexOf(i)>s.turns.at)?'disabled':'')+'>Save result</button></div>'+(s.turns&&turnTeam(s)===i?'<span class="small" style="color:var(--gold)">'+(p==='open'?'Playing now':j===undefined?'Enter this team’s result, then press Save':'Result saved')+'</span>':'');
  } else{
   let value=p==='wager'||p==='wager_locked'?wager:p==='secret'||p==='secret_locked'?secret:v;
   if(m==='family'&&['open','locked'].includes(p))body+='<p class="small">Private answer: '+e(secret??'Not submitted')+'</p>';
   if(m==='final'&&wager!==undefined)body+='<p class="small">Wager: '+wager+' pts</p>';
   body+='<p>'+ (value===undefined?'Awaiting submission':e(m==='vote'?subText(s,value):value))+'</p>';
   if(value===undefined&&['open','secret','wager'].includes(p)){
    const numeric=m==='estimate'||p==='wager';if(m==='vote')body+='<div class="field"><select id="'+id+'">'+playerIds(s).map(n=>'<option value="'+n+'">'+e(s.players[n].name)+'</option>').join('')+'</select><button data-manual="'+i+'">Submit</button></div>';else body+='<div class="field"><input id="'+id+'" type="'+(numeric?'number':'text')+'" '+(numeric?'min="0" step="any"':'maxlength="220"')+' placeholder="Manual entry"><button data-manual="'+i+'">Submit</button></div>';
   }
   if(p==='locked'&&v!==undefined){
    if(m==='crowd'){
     body+='<select data-crowd="'+i+'"><option value="">Grade answer…</option><option value="0" '+(j===0?'selected':'')+'>No match · 0</option>'+s.question.board.map(([a,p],n)=>'<option value="'+(n+1)+'" '+(j===n+1?'selected':'')+'>'+e(a)+' · '+p+'</option>').join('')+'</select>';
    }else if(['family','final'].includes(m)){
      body+='<div class="row">'+btn('judge','Match'+(j===true?' ✓':''),j===true?'good':'ghost',{team:i,value:true})+btn('judge','No match'+(j===false?' ✓':''),j===false?'bad':'ghost',{team:i,value:false})+'</div><span class="small muted">'+(j===undefined?'Automatic exact match unless overridden':'Judgment saved')+'</span>';
    }
   }
  }
  return '<div class="grade" style="--tc:'+t.color+'"><b>'+e(t.name)+'</b>'+body+'</div>';
 }).join('');
 return '<div class="panel"><h3>'+ (m==='physical'?'Measured results':'Private submissions')+'</h3><div class="grading">'+list+'</div></div>';
}
function invites(s){
 const base=s.joinBase||location.origin;
 return '<div class="panel"><h3>Contestant invitations</h3><p class="small muted">All devices must be on the same private Wi-Fi. The TV shows these as QR codes after the reveal.</p><div class="row"><button class="ghost small" data-copy="'+e(base+'/host#'+token)+'">Copy your private phone host link</button><a href="'+e(base+'/tv')+'" target="_blank">TV link ↗</a></div><div class="links">'+s.teams.map((t,i)=>{const u=base+'/team?code='+encodeURIComponent(s.codes[i]);return '<div class="invite"><b style="color:'+t.color+'">'+e(tname(t))+' · '+e(s.codes[i])+'</b><div class="row"><a href="'+e(u)+'" target="_blank" rel="noreferrer">'+e(u)+'</a><button class="ghost small" data-copy="'+e(u)+'">Copy</button></div>'+(['lobby','draw','drawn'].includes(s.phase)?'<div class="field"><input id="rename-'+i+'" maxlength="40" value="'+e(t.name)+'"><button data-rename="'+i+'">Rename</button></div>':'')+'</div>'}).join('')+'</div></div>';
}
function hostView(s){
 if(!token||!s.question)return '<div class="wrap"><h1>Host access</h1><div class="panel">Open the private host link printed in your Terminal. Contestants do not need this link.</div></div>';
 return '<div class="wrap"><header class="top"><div><div class="brand">'+e(s.title)+'</div><div class="meta">Host console</div></div><div class="row"><a href="/tv" target="_blank">Open TV display ↗</a><span class="pill">'+e(labels[s.phase])+'</span></div></header>'+scoreCards(s)+'<div id="status" class="status" aria-live="polite"></div><div class="hostgrid"><div class="stack"><section class="panel"><div class="meta">Round '+(s.r+1)+' of '+s.roundCount+' · '+e(s.round)+'</div>'+questionHost(s)+'<div class="row" style="margin-top:16px">'+controls(s)+'</div></section>'+(canEdit(s)?'<details class="panel" id="edit-teams"'+(editOpen?' open':'')+'><summary>Change players</summary><p class="small muted">Tap two players to swap them. Scores stay with the teams.</p>'+teamEditor(s)+'</details>':'')+(s.phase==='lobby'?signupPanel(s):'')+hostCards(s)+wheelPanel(s)+gradeHost(s)+'</div><aside class="stack"><div id="voice-mount"></div>'+rulesPanel(s)+invites(s)+'<div class="panel"><h3>Host tools</h3><div class="field"><select id="adjust-team">'+s.teams.map((t,i)=>'<option value="'+i+'">'+e(t.name)+'</option>').join('')+'</select><input type="number" id="adjust-value" placeholder="± points"><button id="adjust">Adjust</button></div><div class="field"><input id="announce-text" maxlength="220" placeholder="On-screen announcement"><button id="announce">Show</button></div><div class="row"><button class="bad" id="reset">Start a new show</button><button class="bad" id="wipe">Delete all players & photos</button></div></div></aside></div></div>';
}
function winners(s){let max=Math.max(...s.teams.map(t=>t.score));return '<div class="champions">'+s.teams.map((t,i)=>t.score===max?t.players.map(p=>'<div class="member" style="--tc:'+t.color+'">'+face(p,role==='tv'?'big':'mid')+'<span>'+e(s.players[p].name)+'</span></div>').join(''):'').join('')+'</div><div class="active">'+s.teams.filter(t=>t.score===max).map(t=>e(tname(t))).join(' & ')+'</div><p>'+max.toLocaleString()+' points · '+(s.teams.filter(t=>t.score===max).length>1?'Joint champions':'Champion')+'</p>'+(s.rematch?'<p class="active">'+(s.teams[s.rematch.team].score<max?'The crown has a new home!':s.teams.filter(t=>t.score===max).length>1?'The champions have to share the crown!':'The champions defend their crown!')+'</p>':'')}
function tvView(s){
 let mid='',p=s.phase;
 if(p==='lobby')mid=lobbyTv(s);
 else if(p==='draw')mid=drawStage(s);
 else if(p==='drawn')mid=joinCards(s);
 else if(p==='intro')mid='<div class="meta">Round '+(s.r+1)+' of '+s.roundCount+'</div><h1>'+e(s.round)+'</h1><p class="detail">'+e(s.intro)+'</p>';
 else if(p==='finished')mid='<div class="meta">The championship</div><h1>And the winner is…</h1>'+winners(s);
 else if(p==='ready')mid='<h1>'+e(s.round)+'</h1><p class="detail">'+(s.mode==='final'?'Category: '+e(s.category)+' · Prepare your wager':'Question '+(s.i+1)+' · Get ready')+'</p>'+(Object.keys(s.spot).length?'<p class="active">In the spotlight</p>'+(s.turns?turnStrip(s):spotlight(s)):'')+(s.mode==='final'?'':cardBanner(s)||'<p class="cardhint">Power cards: play one on your phone now!</p>');
 else if(['wager','wager_locked'].includes(p))mid='<h1>The Final Gamble</h1><p class="detail">Category: '+e(s.category)+'</p><div class="active">'+(p==='wager'?'Submit your secret wager':'Wagers locked')+'</div><p>'+s.wagerSubmitted.length+' / '+s.teams.length+' wagers submitted</p>';
 else if(p==='secret_locked')mid='<div class="meta">Private answers locked</div><h1>Pass the phone</h1><p class="detail">The rest of your team will now predict your secret answer. No spoilers!</p>';
 else {
  mid='<div class="meta">'+e(s.round)+' · Question '+(s.i+1)+' / '+s.questionCount+'</div><div class="question">'+e(s.prompt)+'</div>'+emojiClues(s)+(s.emojis&&p!=='revealed'?'<div class="prize">'+s.points+' <small>points</small></div>':'')+(s.detail?'<p class="detail">'+e(s.detail)+'</p>':'')+cardBanner(s);
  if(s.buzz!==null&&['buzzed','locked'].includes(p))mid+='<div class="active buzzed" style="--tc:'+s.teams[s.buzz].color+'">'+faces(s,s.buzz,'mid')+e(tname(s.teams[s.buzz]))+' — you’re up!</div>';
  else if(p==='secret')mid+='<p class="active">Spotlight players: answer privately</p>'+spotlight(s)+'<p>'+s.secretSubmitted.length+' / '+s.teams.length+' submitted</p>';
  else if(s.turns&&turnTeam(s)!==null&&['open','locked'].includes(p))mid+=turnStage(s);
  else if(p==='open')mid+=(s.mode==='vote'?voteWall(s):'')+'<p class="active">'+(['buzz','audio'].includes(s.mode)?'Buzz in now!':s.mode==='physical'?'Go, go, go!':s.submitted.length+' / '+s.teams.length+(s.mode==='vote'?' votes in':' answers in'))+'</p>'+spotlight(s);
  else if(p==='locked')mid+='<p class="active">'+(s.mode==='vote'?'The votes are in…':'Answers locked. Stand by…')+'</p>';
  else if(p==='revealed'){
    if(s.answer!==undefined&&s.answer!==null)mid+='<div class="answer">'+e(s.answer)+' '+e(s.unit||'')+'</div>';
    if(s.mode==='vote')mid+=voteResult(s);
    if(s.board)mid+='<div class="board">'+s.board.map(([a,p])=>'<div><span>'+e(a)+'</span><b>'+p+'</b></div>').join('')+'</div>';
    if(s.results)mid+='<div class="resultgrid" style="--n:'+s.teams.length+'">'+s.teams.map((t,i)=>{let d=s.results.deltas[String(i)]??0,sub=s.sub?.[String(i)],secret=s.secret?.[String(i)],w=s.wagers?.[String(i)];return '<div class="panel" style="--tc:'+t.color+'"><b>'+e(t.name)+'</b>'+(secret!==undefined?'<div>Secret: '+e(secret)+'</div>':'')+(sub!==undefined?'<div>'+(s.mode==='vote'?'Voted for ':'')+e(subText(s,sub))+'</div>':'')+(w!==undefined?'<div>Wager: '+w+'</div>':'')+'<strong style="color:'+(d<0?'var(--red)':'var(--green)')+'">'+(d>0?'+':'')+d+' pts'+(d>0&&times(s,i)>1?' (×'+times(s,i)+')':'')+'</strong></div>'}).join('')+'</div>';
  }
 }
 if(s.wheel)mid=wheelStage(s);
 const banner=s.cue?.type==='announce'?'<div class="badge">'+e(s.cue.text)+'</div>':'';
 const fresh=render.lastKey!==s.key||render.lastPhase!==s.phase;
 return '<div class="show"><div class="beams" aria-hidden="true"></div><header class="top"><div><div class="brand">'+e(s.title)+'</div><span class="meta">Hosted by '+hosts(s)+'</span></div><div class="row"><span class="timer" data-timer></span><button class="ghost small" id="audio-enable">'+(audioEnabled?'Sound on':'Enable sound')+'</button><button class="ghost small" id="fullscreen">Full screen</button><span id="jess-slot"></span></div></header>'+banner+'<div class="mid"><section class="stage'+(fresh?' enter':'')+'"><div class="fit">'+mid+'</div></section><div id="jess-side"'+(jessLive?' class="on"':'')+'></div></div>'+(['lobby','draw','drawn'].includes(p)?'':scoreCards(s))+'<div id="status" class="status"></div></div>';
}
function phoneWheel(s){
 const w=s.wheel,mine=w.team===s.team,x=w.state==='landed'?w.slices[w.index]:null;
 if(x)return '<h2>'+(mine?'You':e(tname(s.teams[w.team])))+' landed on '+e(x.label)+'</h2><p>'+e(w.text)+'</p>'+(mine&&w.open&&x.type!=='dare'?'<div class="row wheelpick">'+wheelChoices(s)+'</div>':'');
 if(!mine)return '<h2>🎡 '+e(tname(s.teams[w.team]))+' '+(w.state==='offered'?'is about to spin':'is spinning')+'</h2><p>Watch the TV!</p>';
 return w.state==='offered'?'<div class="phoneprompt">You won a spin of the bonus wheel!</div><button class="buzz" data-act="wheel_spin" data-args="{}">SPIN</button>':'<h2>Round and round it goes…</h2><p>Watch the TV!</p>';
}
function teamView(s){
 if(s.team===undefined)return '<div class="teamphone"><h1>Join your team</h1><div class="panel"><p>Enter the 5-letter code for your team from the TV.</p><input class="forminput" id="join-code" placeholder="Team code" autocapitalize="characters" autocomplete="off" value="'+e(qparam.get('code')||'')+'"><button class="primary big" id="join">Join team</button><p id="status" class="status"></p></div></div>';
 const t=s.teams[s.team],p=s.phase,m=s.mode;
 let body='';
 const crew='<div class="champions">'+t.players.map(p=>'<div class="member">'+face(p,'mid')+'<span>'+e(s.players[p].name)+'</span></div>').join('')+'</div>';
 if(p==='lobby')body='<h2>You’re in!</h2><p>Wait for the show to start.</p>';
 else if(p==='draw')body='<h2>The reveal is live</h2><p>Watch the TV to meet your team.</p>';
 else if(p==='drawn')body='<h2>You’re in! Meet your team.</h2>'+crew;
 else if(p==='finished')body='<h2>Final standings</h2>'+winners(s);
 else if(p==='intro'||p==='ready')body='<h2>'+e(s.round)+'</h2><p>'+e(s.intro)+'</p>'+spotlight(s,s.team);
 else if(p==='secret_locked')body='<h2>Pass the phone!</h2><p>Give the phone to your teammates without showing your answer.</p>';
 else if(p==='wager_locked')body='<h2>Wager locked</h2><p>Wait for the final question.</p>';
 else if(p==='revealed')body='<h2>Results are on the TV.</h2><p>Get ready for the next challenge.</p>';
 else if(s.paused)body='<h2>Paused by the host</h2>';
 else if(['buzz','audio'].includes(m)){
  let active=p==='open'&&!s.excluded.includes(s.team),own=s.buzz===s.team;
  body='<div class="phoneprompt">'+e(s.prompt||'')+(s.emojis?' <span class="prize">'+s.points+'</span>':'')+'</div>'+emojiClues(s)+'<button class="buzz" data-act="buzz" data-args="{}" '+(!active?'disabled':'')+'>'+(active?'BUZZ':own?'YOU!':frozenBy(s,s.team)>=0?'FROZEN':'LOCKED')+'</button><p class="muted" style="text-align:center">'+(own?'Say your answer out loud!':active?'Tap as soon as you know the answer.':frozenBy(s,s.team)>=0?'🧊 Sabotaged by '+e(s.teams[frozenBy(s,s.team)].name)+'! Sit this one out.':s.excluded.includes(s.team)?'No more attempts on this question.':'Wait for the host.')+'</p>';
 }else if(s.turns&&turnTeam(s)!==null&&['open','locked'].includes(p))body='<h2>'+(turnTeam(s)===s.team?(p==='open'?'You’re up! Go!':'Well done! Saving your result.'):e(tname(s.teams[turnTeam(s)]))+' is playing')+'</h2><p>'+e(s.prompt)+': '+e(s.detail)+'</p>'+spotlight(s,s.team);
 else if(p==='open'&&m==='physical')body='<h2>'+e(s.prompt)+'</h2><p>'+e(s.detail)+'</p>'+spotlight(s,s.team)+'<p>The host will enter your result.</p>';
 else if(p==='locked')body='<h2>Submissions locked</h2><p>Watch the TV for results.</p>';
 else if(['open','secret','wager'].includes(p)){
  const submitted=p==='wager'?s.myWager:p==='secret'?s.mySecret:s.mySubmitted;
  const numeric=p==='wager'||m==='estimate';
  if(m==='vote')body='<div class="phoneprompt">'+e(s.prompt)+'</div>'+(submitted?'<div class="answer">✓ Vote locked in. Watch the TV.</div>':votePhone(s));
  else body='<div class="phoneprompt">'+(p==='wager'?'Wager up to '+Math.max(0,t.score)+' points · '+e(s.category):e(s.prompt))+'</div>'+
  (p==='secret'?spotlight(s,s.team):'')+(submitted?'<div class="answer">✓ Locked in. '+(p==='secret'?'Keep your answer private.':'Watch the TV.')+'</div>':m==='family'&&p==='open'&&!s.mySecret?'<p>Your team missed the secret answer. Ask the host for help.</p>':'<p class="muted">'+(p==='secret'?'Spotlight player only. Keep your answer private.':m==='family'?'Teammates only: predict what your spotlight player said.':'Your answer is private until the reveal.')+'</p><input class="forminput" id="team-answer" '+(numeric?'type="number" min="0" step="'+(p==='wager'?'1':'any')+'" '+(p==='wager'?'max="'+Math.max(0,t.score)+'"':''):'maxlength="220"')+' placeholder="'+(p==='wager'?'Points to wager':'Enter answer')+'"><button class="primary big" id="submit-team">Lock '+(p==='wager'?'wager':'answer')+'</button>');
 }
 return '<div class="teamphone" style="--tc:'+t.color+'"><header class="top"><div><div class="brand">'+e(s.title)+'</div><div class="meta" style="color:'+t.color+'">'+e(tname(t))+'</div></div><span class="timer" data-timer></span></header><div class="panel">'+(s.wheel?phoneWheel(s):body)+'</div>'+phoneCards(s)+'<div id="status" class="status"></div>'+scoreCards(s)+'</div>';
}
let voiceRoot=null;
function render(){
 const saved=document.activeElement&&['INPUT','SELECT','TEXTAREA'].includes(document.activeElement.tagName)?{id:document.activeElement.id,value:document.activeElement.value,start:document.activeElement.selectionStart,end:document.activeElement.selectionEnd}:null;
 const cached={};for(const x of root.querySelectorAll('input[id]'))if(!x.id.startsWith('rename-'))cached[x.id]=x.value;
 if(voiceRoot&&voiceRoot.isConnected)voiceRoot.remove();
 root.innerHTML=role==='host'?hostView(state):role==='tv'?tvView(state):teamView(state);
 if(role==='host'&&state.cohost&&state.question&&$('#voice-mount')){
  if(voiceRoot)$('#voice-mount').append(voiceRoot);else if(window.Jessica)voiceRoot=Jessica.mount($('#voice-mount'),state.voiceAvailable);
 }
 // Preserve inputs while other teams submit; don't carry entries into a new question/phase.
 if(render.lastKey===state.key&&render.lastPhase===state.phase){
  for(const [id,val] of Object.entries(cached)){const n=document.getElementById(id);if(n&&val!==''&&!id.startsWith('judge-'))n.value=val}
  if(saved?.id){let n=document.getElementById(saved.id);if(n){n.value=saved.value;n.focus({preventScroll:true});try{n.setSelectionRange(saved.start,saved.end)}catch{}}}
 }
 if(role==='tv'){if(state.cohost){JessicaFace.listen();placeJessica()}placeWheel();fitStage();countUp()}
 render.lastKey=state.key;render.lastPhase=state.phase;status();
}
function clock(){
 if(!state)return;let v=state.paused?state.remaining:state.deadline?Math.max(0,state.deadline-(Date.now()+serverOffset)/1000):null;
 for(const n of document.querySelectorAll('[data-timer]')){n.textContent=v===null?'':(state.paused?'Ⅱ ':'')+clockText(Math.ceil(v));n.classList.toggle('urgent',v!==null&&v<=10)}
}
let jess=null,entrance=null,bust=null,jessLive=false,liveTimer=0;
const refit=new ResizeObserver(()=>{if(state)fitStage()});
function goLive(on){ // she grows beside the question while she talks
 if(jessLive===on)return;jessLive=on;$('#jess-side')?.classList.toggle('on',on);if(state)placeJessica();
}
JessicaFace.watch(st=>{
 if(role!=='tv')return;clearTimeout(liveTimer);
 if(st==='speaking')goLive(true);else liveTimer=setTimeout(()=>goLive(false),st==='thinking'?6000:2500);
});
function placeJessica(){
 jess??=JessicaFace.circle();$('#jess-slot').append(jess);
 if(state.onstage&&!entrance){entrance=JessicaFace.stage();document.body.append(entrance);requestAnimationFrame(()=>entrance?.classList.add('in'));burst('#F1D185',120)}
 else if(!state.onstage&&entrance){const old=entrance;entrance=null;old.classList.remove('in');JessicaFace.drop(old);setTimeout(()=>old.remove(),800)}
 bust??=JessicaFace.bust();const hero=$('#jess-hero'),home=hero||$('#jess-side');if(home&&bust.parentNode!==home)home.append(bust);
 $('#jess-side').classList.toggle('on',jessLive&&!hero);
 jess.style.visibility=entrance||hero||jessLive?'hidden':'';refit.disconnect();refit.observe($('.stage'));
}
function fitStage(){ // shrink busy screens so nothing overlaps the header or scores
 const box=$('.stage'),fit=$('.fit');if(!box||!fit)return;let z=1;fit.style.zoom=1;
 while(z>.4&&fit.getBoundingClientRect().height>box.clientHeight){z-=.04;fit.style.zoom=z}
}
addEventListener('resize',()=>{if(role==='tv'&&state)fitStage()});
function countUp(){
 const now=state.teams.map(t=>t.score),from=prevScores;prevScores=now;
 if(!from||from.length!==now.length||matchMedia('(prefers-reduced-motion:reduce)').matches)return;
 now.forEach((to,i)=>{const a=from[i];if(a===to)return;const start=performance.now(),rev=state.rev;
  const n=$('[data-score="'+i+'"]');if(!n)return;n.classList.add('bump');
  const f=()=>{if(!n.isConnected||state.rev!==rev)return;const x=Math.min(1,(performance.now()-start)/1100);n.textContent=Math.round(a+(to-a)*(1-(1-x)**3)).toLocaleString();if(x<1)requestAnimationFrame(f)};f()});
}
let confetti=[],canvas=null;
function burst(color,count=160){
 if(role!=='tv'||matchMedia('(prefers-reduced-motion:reduce)').matches)return;
 if(!canvas){canvas=document.createElement('canvas');canvas.className='confetti';document.body.append(canvas)}
 canvas.width=innerWidth;canvas.height=innerHeight;const idle=!confetti.length,colors=[color,'#F1D185','#fff'];
 for(let i=0;i<count;i++)confetti.push({x:innerWidth/2,y:innerHeight*.42,vx:(Math.random()-.5)*innerWidth/45,vy:-Math.random()*innerHeight/48-3,c:colors[i%3],r:Math.random()*6,s:5+Math.random()*9,life:170});
 if(idle)requestAnimationFrame(fall);
}
function fall(){
 const g=canvas.getContext('2d');g.clearRect(0,0,canvas.width,canvas.height);
 for(const c of confetti){c.x+=c.vx;c.y+=c.vy;c.vy+=.38;c.vx*=.985;c.r+=.12;c.life--;g.save();g.translate(c.x,c.y);g.rotate(c.r);g.fillStyle=c.c;g.fillRect(-c.s/2,-c.s/4,c.s,c.s/2);g.restore()}
 confetti=confetti.filter(c=>c.life>0&&c.y<canvas.height+30);if(confetti.length)requestAnimationFrame(fall);else g.clearRect(0,0,canvas.width,canvas.height);
}
let finale=0;
function celebrate(){clearInterval(finale);const top=[...state.teams].sort((a,b)=>b.score-a.score)[0];let n=0;const go=()=>{if(state.phase!=='finished'||n++>12)return clearInterval(finale);burst(top.color,130)};go();finale=setInterval(go,1300)}
function noise(length,level,rise,freq){
 const b=ac.createBuffer(1,ac.sampleRate*length,ac.sampleRate),d=b.getChannelData(0);
 for(let i=0;i<d.length;i++){const u=i/d.length,shape=rise?(.25+.75*u)*(.55+.45*Math.sin(i/ac.sampleRate*2*Math.PI*22)):(1-u)**4;d[i]=(Math.random()*2-1)*shape}
 const n=ac.createBufferSource(),g=ac.createGain(),f=ac.createBiquadFilter();f.type='lowpass';f.frequency.value=freq;g.gain.value=level;n.buffer=b;n.connect(f);f.connect(g);g.connect(ac.destination);n.start();
}
function sfx(kind){
 if(!audioEnabled||!ac)return;
 if(kind==='roll')noise(1.65,.3,true,420);
 if(kind==='tick')beep(1500,.03);
 if(kind==='slam'){noise(.7,.6,false,1400);[262,330,392,523].forEach(f=>beep(f,.7))}
 if(kind==='fanfare')[392,392,392,523,659,784].forEach((f,i)=>setTimeout(()=>{beep(f,.5);beep(f/2,.5);beep(f*1.5,.4)},i*170));
}
function beep(freq,duration=.12){if(!ac)return;const o=ac.createOscillator(),g=ac.createGain();o.type='sine';o.frequency.value=freq;g.gain.setValueAtTime(.07,ac.currentTime);g.gain.exponentialRampToValueAtTime(.001,ac.currentTime+duration);o.connect(g);g.connect(ac.destination);o.start();o.stop(ac.currentTime+duration)}
function handleCue(c){
 if(!c)return;if(cueId===null){cueId=c.id;if(role==='tv'&&state.phase==='finished')celebrate();return}if(cueId===c.id)return;cueId=c.id;
 if(role!=='tv')return;
 if(['card_double','card_triple'].includes(c.type)){burst('#f1d185',90);sfx('slam');return}
 if(c.type==='card_sabotage'){burst('#8fdcff',110);sfx('slam');if(audioEnabled)beep(110,.5);return}
 if(c.type==='wheel_good'){burst(state.teams[state.wheel?.team??0].color,120);sfx('slam');return}
 if(c.type==='wheel_bad'){if(audioEnabled)beep(125,.4);return}
 if(c.type==='winner'){celebrate();sfx('fanfare');return}
 if(c.type==='correct')burst('#55DBAC',80);
 if(!audioEnabled)return;
 if(['round','teams','draw_start','entrance'].includes(c.type)){sfx('fanfare');return}
 if(c.type==='spot'){sfx('slam');return}
 if(c.sound){if(audio)audio.pause();audio=new Audio('/'+c.sound);audio.play().catch(()=>{failure='Click Enable sound and replay.';status()});return}
 if(c.type==='clue')beep(880,.18);else if(c.type==='count')beep(990,.14);else if(c.type==='buzz')beep(760,.12);else if(c.type==='wrong')beep(125,.3);else if(['correct','reveal'].includes(c.type))beep(1000,.22);else if(c.type==='lock')beep(380,.18);
}
async function join(){
 const code=($('#join-code')?.value||qparam.get('code')||'').trim();if(!code)return;
 try{const r=await request('/api/join',{code},'');token=r.token;setSession('clash.team',token);history.replaceState(null,'','/team');failure='';accept(await request('/api/state'))}
 catch(err){failure=err.message;status()}
}
document.addEventListener('click',async ev=>{
 const b=ev.target.closest('button');if(!b||b.disabled)return;
 if(b.dataset.count!==undefined){count(Number(b.dataset.count));return}
 if(b.dataset.vote!==undefined){votePick={key:state.key,player:Number(b.dataset.vote)};render();return}
 if(b.dataset.card!==undefined){cardPick=b.dataset.card||null;render();return}
 if(b.dataset.act==='card')cardPick=null;
 if(b.dataset.act){await act(b.dataset.act,JSON.parse(b.dataset.args||'{}'));return}
 if(b.dataset.pick!==undefined){
  const i=Number(b.dataset.pick);
  if(picked===null||picked===i){picked=picked===i?null:i;render();return}
  const a=picked,teams=state.plan||state.teams.map(t=>t.players),home=x=>teams.findIndex(t=>t.includes(x));
  picked=null;if(home(a)===home(i)){picked=i;render();return}
  if(!await act('swap',{a,b:i}))render();return}
 if(b.dataset.moveto!==undefined){const player=picked;picked=null;if(!await act('move',{player,team:Number(b.dataset.moveto)}))render();return}
 if(b.dataset.copy!==undefined){try{await navigator.clipboard.writeText(b.dataset.copy);b.textContent='Copied'}catch{prompt('Copy this private team link',b.dataset.copy)}return}
 if(b.dataset.rename!==undefined){let i=Number(b.dataset.rename);await act('rename',{team:i,name:$('#rename-'+i).value});return}
 if(b.dataset.manual!==undefined){let i=Number(b.dataset.manual);await act('submit',{team:i,value:$('#manual-'+i).value});return}
 if(b.dataset.judge!==undefined){let i=Number(b.dataset.judge);await act('judge',{team:i,value:$('#judge-'+i).value});return}
 if(b.id==='wheel-go'){await act('wheel',{team:Number($('#wheel-team').value)});return}
 if(b.id==='join')await join();
 if(b.id==='submit-team')await act('submit',{value:$('#team-answer').value});
 if(b.id==='reset'&&confirm('Start a new show? Scores, teams and phone codes are cleared. The people who signed up stay.'))await act('reset',{confirm:'RESET'});
 if(b.id==='wipe'&&confirm('Delete every player and photo from this computer and start again?'))await act('wipe',{confirm:'DELETE'});
 if(b.dataset.remove!==undefined&&confirm('Remove '+b.dataset.name+' and their photo?')){picked=null;await act('remove',{id:b.dataset.remove})}
 if(b.id==='back-lobby'&&confirm('Go back to the lobby to change teams?'))await act('lobby');
 if(b.id==='skip'&&confirm('Skip this question without awarding additional points?'))await act('skip');
 if(b.id==='adjust'){
  let v=$('#adjust-value').value; if(v.trim()&&confirm('Apply '+v+' points to the selected team?'))await act('adjust',{team:Number($('#adjust-team').value),delta:Number(v),reason:'Host adjustment'});
 }
 if(b.id==='announce')await act('announce',{text:$('#announce-text').value});
 if(b.id==='fullscreen'){if(!document.fullscreenElement)document.documentElement.requestFullscreen?.().catch(()=>{});else document.exitFullscreen?.()}
 if(b.id==='audio-enable'){audioEnabled=true;ac??=new (window.AudioContext||window.webkitAudioContext)();await ac.resume();beep(600,.1);b.textContent='Sound on'}
});
document.addEventListener('toggle',ev=>{if(ev.target.id==='edit-teams'&&ev.target.isConnected)editOpen=ev.target.open;if(ev.target.id==='host-cards'&&ev.target.isConnected)cardsOpen=ev.target.open;if(ev.target.id==='people'&&ev.target.isConnected)peopleOpen=ev.target.open;if(ev.target.id==='rules-panel'&&ev.target.isConnected&&rulesOpen!==ev.target.open){rulesOpen=ev.target.open;if(rulesOpen)loadRules()}},true);
document.addEventListener('change',ev=>{let t=ev.target;if(t.id==='wheel-team')wheelTeam=t.value;if(t.id==='team-count')act('team_count',{count:Number(t.value)});if(t.dataset.crowd!==undefined&&t.value!=='')act('judge',{team:Number(t.dataset.crowd),value:Number(t.value)})});
window.Clash={act,roast:()=>request('/api/roast'),rules:()=>request('/api/rules',undefined,''),publicState:()=>request('/api/state',undefined,''),get token(){return token},get state(){return state},status(msg){failure=msg;status()}};
if(role==='home')root.innerHTML='<div class="wrap"><h1>Welcome!</h1><p><a href="/signup">Sign up to play ↗</a></p><p><a href="/team">Join your team ↗</a></p><p><a href="/tv">TV display ↗</a></p></div>';
else if(role==='host'&&!token)root.innerHTML='<div class="wrap"><h1>Host access</h1><p>Use the private host link in the Terminal.</p></div>';
else if(role==='signup')Signup.start(root);
else {if(role==='host')loadRules();if(role==='team'&&qparam.get('code'))join();poll();setInterval(clock,100)}
