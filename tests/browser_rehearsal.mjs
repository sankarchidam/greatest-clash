// Full-show rehearsal in headless Chrome: node tests/browser_rehearsal.mjs [screenshot-folder]   (Node 22+)
// Runs eight independent parts at once: sign-up on phones, the reveal at real speed, Jessica's voice and portrait, the bonus wheel, round 1, round 2, rounds 3-4, and rounds 5-7 plus the finale.
import {spawn} from 'node:child_process';import {mkdtempSync,writeFileSync,mkdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';import {join,dirname} from 'node:path';import {fileURLToPath} from 'node:url';
const root=join(dirname(fileURLToPath(import.meta.url)),'..'),out=process.argv[2]||join(tmpdir(),'greatest-clash-shots');mkdirSync(out,{recursive:true});
const part=process.argv[3],PARTS=['draw','early','middle','late','signup','voice','wheel','crowd'];
if(!part){
 const codes=await Promise.all(PARTS.map(p=>new Promise(ok=>spawn(process.execPath,[fileURLToPath(import.meta.url),out,p],{stdio:'inherit'}).on('exit',ok))));
 process.exit(codes.some(c=>c!==0)?1:0);
}
const profile=mkdtempSync(join(tmpdir(),'clash-chrome-')),port=18770+PARTS.indexOf(part),base='http://127.0.0.1:'+port;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const lineFrom=(stream,re)=>new Promise((ok,no)=>{let b='';stream.on('data',d=>{b+=d;const m=b.match(re);if(m)ok(m[1])});setTimeout(()=>no(Error('timeout '+re+b)),20000)});
const data=mkdtempSync(join(tmpdir(),'clash-data-')),ai=['middle','late','voice'].includes(part);  // three parts run with Jessica, the others without her
const server=spawn('python3',['-u','-c','import sys;sys.path.insert(0,sys.argv.pop(1));import game;game.DRAW_GAP=float(sys.argv.pop(1));import roster;kinds=iter(sys.argv.pop(1).split(","));real=roster.load_wheel;roster.load_wheel=lambda:(lambda k,w:w if k=="real" else [x for x in w if x["type"]==k]*4)(next(kinds,"real") if sys._getframe(1).f_code.co_name=="wheel_offer" else "real",real());import server;server.main()',root,part==='draw'?'2.2':'0',part==='early'?'card':'real,gift','--theme','starter','--host-name','Robin',...(ai?[]:['--no-ai']),'--no-browser',...(part==='signup'?['--data',data]:['--demo']),'--port',port,'--lan-ip','127.0.0.1'],{stdio:['ignore','pipe','inherit'],env:{...process.env,OPENAI_API_KEY:ai?'dummy-never-sent':''}});
const chrome=spawn(process.env.CHROME||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--remote-debugging-port=0','--user-data-dir='+profile,'--no-first-run','--mute-audio','about:blank']);
let failed=false;
try{
 const [hostUrl,wsUrl]=await Promise.all([lineFrom(server.stdout,/Host screen: (\S+)\s/),lineFrom(chrome.stderr,/listening on (ws:\S+)/)]);
 const ws=new WebSocket(wsUrl);await new Promise(r=>ws.onopen=r);let id=0;const wait=new Map(),errors=[];
 ws.onmessage=m=>{const d=JSON.parse(m.data);if(d.id){wait.get(d.id)(d);wait.delete(d.id)}else if(d.method==='Runtime.exceptionThrown')errors.push(d.params.exceptionDetails.exception?.description||d.params.exceptionDetails.text)};
 const cmd=(method,params={},sessionId)=>new Promise((ok,no)=>{const n=++id;wait.set(n,d=>d.error?no(Error(method+d.error.message)):ok(d.result));ws.send(JSON.stringify({id:n,method,params,sessionId}))});
 async function page(url,w,h,shared){
  const browserContextId=shared||(await cmd('Target.createBrowserContext')).browserContextId;const {targetId}=await cmd('Target.createTarget',{url:'about:blank',browserContextId});
  const {sessionId:s}=await cmd('Target.attachToTarget',{targetId,flatten:true});
  await cmd('Runtime.enable',{},s);await cmd('Page.enable',{},s);await cmd('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:1,mobile:w<500},s);await cmd('Page.navigate',{url},s);
  const ev=async x=>{const r=await cmd('Runtime.evaluate',{expression:x,awaitPromise:true,returnByValue:true},s);if(r.exceptionDetails)throw Error(x+' '+r.exceptionDetails.exception?.description);return r.result.value};
  return {browserContextId,ev,cmd:(m,p)=>cmd(m,p,s),until:async(x,label=x)=>{for(let i=0;i<120;i++){if(await ev('!!('+x+')').catch(()=>false))return;await sleep(100)}throw Error('Timed out: '+label+' | '+await ev('document.body.innerText.slice(0,300)'))},
   shot:async(n,clip)=>{const r=await cmd('Page.captureScreenshot',{format:'png',captureBeyondViewport:false,...(clip&&{clip})},s);writeFileSync(join(out,n+'.png'),Buffer.from(r.data,'base64'))},
   overflow:()=>ev('(()=>{const n=document.querySelector(".show");return n?[n.scrollHeight-n.clientHeight,n.scrollWidth-n.clientWidth]:[0,document.documentElement.scrollWidth-innerWidth]})()')};
 }
 const host=await page(hostUrl,1366,1000);await host.until('window.state!==undefined||document.querySelector(".picker")');
 const tv=await page(base+'/tv',1440,810);await tv.until('document.querySelector(".hero")');await sleep(700);
 const click=async(p,t)=>{const sel='[...document.querySelectorAll("button")].find(b=>!b.disabled&&b.textContent.includes('+JSON.stringify(t)+'))';await p.until(sel,'button '+t);await p.ev(sel+'.click()')};
 const phase=p=>host.until('state.phase==='+JSON.stringify(p),'phase '+p);
 const fit=async n=>{await sleep(750);await tv.shot(n);const [y,x]=await tv.overflow();const spill=await tv.ev('(()=>{const a=document.querySelector(".fit").getBoundingClientRect(),b=document.querySelector(".stage").getBoundingClientRect();return Math.max(b.top-a.top,a.bottom-b.bottom,a.right-b.right)})()');const tight=await tv.ev('[...document.querySelectorAll(".teamcard")].some(c=>c.querySelector(".score").getBoundingClientRect().right>c.getBoundingClientRect().right-6)');if(tight)throw Error('Score touches card edge on '+n);if(y>2||x>2||spill>3)throw Error('TV overflow on '+n+' '+[y,x,spill])};
 const connect=async()=>{const phones=[];for(const c of await host.ev('state.codes')){const p=await page(base+'/team?code='+c,390,844);await p.until('state&&state.team!==undefined');phones.push(p)}await host.until('state.teams.every(t=>t.joined)');return phones};
 // Three people sign up on one phone; the photo is made in the page, so no real picture is needed.
 async function signup(){
  await fit('tv-lobby-empty');const phone=await page(base+'/signup',390,844);await phone.until('document.querySelector("#p-name")');await phone.shot('phone-signup');
  const add=async(name,family,age,photo)=>{
   await phone.until('document.querySelector("#p-name")');await phone.ev('(()=>{for(const [k,v] of Object.entries('+JSON.stringify({'p-name':name,'p-family':family,'p-age':age})+'))document.getElementById(k).value=v})()');
   if(photo){await phone.ev('(async()=>{const c=document.createElement("canvas");c.width=900;c.height=1400;const g=c.getContext("2d");g.fillStyle="#d33";g.fillRect(0,0,900,700);g.fillStyle="#36c";g.fillRect(0,700,900,700);const b=await new Promise(r=>c.toBlob(r,"image/png")),d=new DataTransfer();d.items.add(new File([b],"me.png",{type:"image/png"}));const f=document.querySelector("#p-photo");f.files=d.files;f.dispatchEvent(new Event("change"))})()');
    await phone.until('document.querySelector(".crop canvas")','photo preview');const top=()=>phone.ev('[...document.querySelector(".crop canvas").getContext("2d").getImageData(320,320,1,1).data].slice(0,3)');
    await phone.ev('(()=>{const z=document.querySelector("#zoom");z.value=2;z.oninput({target:z})})()');const before=await top();
    const box=await phone.ev('(()=>{const b=document.querySelector(".crop").getBoundingClientRect();return[b.x+b.width/2,b.y+b.height/2]})()');
    await phone.ev('(()=>{const c=document.querySelector(".crop");c.setPointerCapture=()=>{};const f=(t,y)=>c.dispatchEvent(new PointerEvent(t,{pointerId:1,clientX:'+box[0]+',clientY:y,bubbles:true}));f("pointerdown",'+box[1]+');f("pointermove",'+(box[1]+90)+');f("pointerup",'+(box[1]+90)+')})()');
    const after=await top();if(after[0]<after[2])throw Error('Dragging the photo did not move it: '+before+' / '+after);await phone.shot('phone-photo')}
   await click(phone,'I’m in!')};
  await add('Ana','Diaz','34',true);await phone.until('document.body.innerText.includes("Ana is in!")');await tv.until('document.querySelector(".wall img")?.naturalWidth===640','photo on the TV');
  await click(phone,'Add another person');await phone.until('document.querySelector("#p-family")?.value==="Diaz"','family name kept');await add('ana','Diaz','9');await phone.until('document.querySelector("#signup-status.error")','duplicate name refused');
  await add('Leo','Diaz','9');await phone.until('document.body.innerText.includes("Leo is in!")');
  await phone.ev('[...document.querySelectorAll(".person")].find(x=>x.innerText.includes("Leo")).querySelector("button").click()');await phone.until('document.querySelector("#p-name")?.value==="Leo"','edit form');await phone.ev('document.querySelector("#p-age").value="10"');await click(phone,'Save changes');await host.until('state.players[1]?.age===10','edited age');
  // The host adds the rest from the console link while guest sign-up is closed.
  await click(host,'Close sign-up');await tv.until('!document.querySelector(".signupcard")','code hidden');const late=await page(base+'/signup',390,844);await late.until('document.body.innerText.includes("Sign-up is closed")');
  const own=await page(await host.ev('document.querySelector("#people a[href^=\\"/signup\\"]").href'),900,900);await own.until('document.querySelector("#p-name")','host form');
  await own.ev('(async()=>{for(const [n,f,a] of [["Mei","Chen",41],["Jun","Chen",12],["Ada","Okafor",38],["Obi","Okafor",8],["Eli","<b>Bell</b>",70],["Kit","Bell",15]])await fetch("/api/signup",{method:"POST",headers:{"Content-Type":"application/json","X-Clash-Token":"'+hostUrl.split('#')[1]+'"},body:JSON.stringify({name:n,family:f,age:a})})})()');
  await host.until('state.players.length===8');await host.until('state.teams.length===2');await host.until('!document.querySelector(".error")');await host.shot('host-signup');await fit('tv-lobby-people');
  await host.ev('(()=>{const n=document.querySelector("#team-count");n.value="4";n.dispatchEvent(new Event("change",{bubbles:true}))})()');await host.until('state.plan.length===4&&state.plan.every(t=>t.length===2)','four teams');
  await host.ev('window.confirm=()=>true;document.querySelector("[data-name=Kit]").click()');await host.until('state.players.length===7','person removed');await click(host,'Begin show');await host.until('document.querySelector("#status").textContent.includes("at least two")','too few players explained');
  await click(host,'Delete all players');await host.until('state.players.length===0');await tv.until('!document.querySelector(".wall img")');
 }
 if(part==='draw'){
 await click(tv,'Enable sound');await host.shot('host-lobby');await fit('tv-lobby');
 if(await host.ev('document.body.innerText.includes("Jessica")')||await tv.ev('document.body.innerText.includes("Jessica")||!!document.querySelector(".jav")'))throw Error('Jessica shows although she is off');
 const tap=i=>host.ev('document.querySelector("[data-pick=\\"'+i+'\\"]").click()'),at=i=>host.ev('state.plan.findIndex(t=>t.includes('+i+'))');
 const [x,y]=await host.ev('[state.plan[0][0],state.plan[1][0]]');await tap(x);await tap(y);await host.until('state.plan[0].includes('+y+')&&state.plan[1].includes('+x+')','swap');
 await tap(x);await host.shot('host-editing');await host.ev('document.querySelector("[data-moveto=\\"-1\\"]").click()');await host.until('!state.plan.flat().includes('+x+')','sitting out');
 await tap(x);await host.ev('document.querySelector("[data-moveto=\\"1\\"]").click()');await host.until('state.plan[1].includes('+x+')','move back');
 const kin=await host.ev('(()=>{const f=state.players['+x+'].family;return state.players.findIndex((p,i)=>i!=='+x+'&&p.family===f)})()');await tap(kin);if(await at(kin)!==1){await host.ev('document.querySelector("[data-moveto=\\"1\\"]").click()');await host.until('state.plan[1].includes('+kin+')')}else await tap(kin);
 await host.until('document.body.innerText.includes("Same family: ")','family warning');await click(host,'Random teams');await host.until('!document.body.innerText.includes("Same family: ")','families split again');
 await click(host,'Begin show');await phase('draw');await fit('tv-draw-start');
 for(let i=1;i<=6;i++){
  await click(host,'Reveal next player');await host.until('state.draw.shown==='+i);
  if(i===6){await sleep(900);await tv.shot('tv-draw-spin');const leak=await tv.ev('document.querySelectorAll(".roster .face").length');if(leak!==5)throw Error('TV spoiled the draw: '+leak)}
  await sleep(2300);
 }
 await tv.shot('tv-draw-landed');if(await tv.ev('document.querySelectorAll(".roster .face").length')!==6)throw Error('Reveal did not land');
 }else if(part==='signup'){await signup()}else{
 const must=async(a,d='{}')=>{if(!await host.ev('act('+JSON.stringify(a)+','+d+')'))throw Error('Refused: '+a+' '+await host.ev('failure'))};
 if(part==='late'||part==='wheel'){await host.until('document.querySelector("[data-act=begin]")');const was=await host.ev('JSON.stringify(state.plan)');await click(host,'Random teams');await host.until('JSON.stringify(state.plan)!=='+JSON.stringify(was));await host.shot('shuffled');await click(host,'Skip the reveal');await phase('drawn')}else{await must('begin');while(await host.ev('state.draw.shown<state.draw.total'))await must('draw_next')}
 if(part==='early'){
  await sleep(2100);await fit('tv-draw-done');await host.shot('host-draw');await click(host,'Show teams');await phase('drawn');await fit('tv-join');
  writeFileSync(join(out,'join-urls.json'),JSON.stringify(await host.ev('state.codes.map(c=>state.joinBase+"/team?code="+c)')));
 }else if(!['late','wheel'].includes(part))await must('draw_finish');
 const phones=await connect();if(part==='early'){await sleep(400);await phones[0].shot('phone-team')}
 await click(host,'Start round one');await phase('intro');if(part==='early'){await fit('tv-intro');await host.ev('document.querySelector("#edit-teams summary").click()');await sleep(200);const [a,b]=await host.ev('[state.teams[0].players[0],state.teams[1].players[0]]');await host.ev('document.querySelector("[data-pick=\\"'+a+'\\"]").click()');await host.ev('document.querySelector("[data-pick=\\"'+b+'\\"]").click()');await host.until('state.teams[0].players.includes('+b+')&&document.querySelector("#edit-teams").open','mid-show swap');await host.shot('host-midshow')}
 if(part==='late'||part==='wheel')for(let i=0;i<4;i++)await must('adjust','{team:'+i+',delta:10000,reason:"wide score check"}');
 if(part!=='early')while(await host.ev('state.r<'+(['late','wheel'].includes(part)?4:part==='crowd'?1:2)))await must(await host.ev('({intro:"ready",ready:"skip",revealed:"next"})[state.phase]'));
 async function wheel(){
  await host.ev('document.querySelector("#wheel-team").value="1"');await click(host,'Give them a spin');await tv.until('document.querySelector("#wheel-slot .wheel")');await fit('tv-wheel-ready');
  const before=await host.ev('state.teams.map(t=>t.score)');if(await phones[0].ev('!!document.querySelector(".buzz")'))throw Error('Wrong team can spin');
  await phones[1].until('document.querySelector(".buzz")','spin button');await phones[1].shot('phone-wheel');await click(phones[1],'SPIN');await tv.until('state.wheel.state==="spinning"');await sleep(1500);await tv.shot('tv-wheel-spin');
  if(JSON.stringify(await host.ev('state.teams.map(t=>t.score)'))!==JSON.stringify(before))throw Error('Score changed before the wheel stopped');
  await tv.until('state.wheel.state==="landed"');await sleep(300);await fit('tv-wheel-landed');await host.shot('host-wheel');
  const hit=await tv.ev('(()=>{const b=document.querySelector(".wheel").getBoundingClientRect();document.querySelectorAll(".wheel text,.wheel > *:not(g)").forEach(x=>x.style.pointerEvents="none");return[Number(document.elementFromPoint(b.x+b.width/2,b.y+b.height*.14)?.dataset.slice),state.wheel.index,state.wheel.slices[state.wheel.index].label]})()');
  console.log('  wheel landed on '+hit[2]);if(hit[0]!==hit[1])throw Error('Pointer shows slice '+hit[0]+' but result is '+hit[1]);
  if(await host.ev('state.wheel.open'))await click(host,await host.ev('state.wheel.slices[state.wheel.index].type')==='dare'?'They did it':await host.ev('state.wheel.choices.length')>2?'Avalanche':'Double Points');await click(host,'Close the wheel');await tv.until('!document.querySelector("#wheel-slot")');
 }
 async function choice(team,label,shot){
  await host.ev('act("wheel",{team:'+team+'})');await click(phones[team],'SPIN');await phones[team].until('document.querySelector(".wheelpick button")','choice on phone');await sleep(300);await fit('tv-wheel-'+shot);await phones[team].shot('phone-wheel-'+shot);
  await click(phones[team],label);await host.until('!state.wheel.open','choice made');await fit('tv-wheel-'+shot+'-done');await click(host,'Close the wheel');await tv.until('!state.wheel');
 }
 // Circles, large portrait and entrance, driven from the host page and checked on the TV.
 async function takeOver(){await host.ev('window.beatOff=window.fetch;window.fetch=(u,o)=>String(u)==="/api/jessica"&&!o?.mine?Promise.resolve(new Response("{}")):beatOff(u,o);window.jessicaIs=(state,open=0)=>beatOff("/api/jessica",{method:"POST",mine:1,headers:{"Content-Type":"application/json","X-Clash-Token":Clash.token},body:JSON.stringify({state,open,id:"test",claim:true})}).then(r=>r.ok)')}
 // Keep her talking so every following TV screen is checked with the large portrait showing.
 async function keepTalking(){await host.ev('setInterval(()=>jessicaIs("speaking",.2+.5*Math.random()),100)');await tv.until('document.querySelector("#jess-side.on img")','large portrait');await sleep(700);
  const big=await tv.ev('(()=>{const c=document.querySelector("#jess-side .live").getBoundingClientRect(),s=document.querySelector(".stage").getBoundingClientRect();return{share:Math.round(100*c.width/innerWidth),overlap:s.right>c.left+2}})()');
  console.log('  '+part+': large portrait '+big.share+'% of TV width');if(big.overlap||big.share<27)throw Error('Large portrait layout '+JSON.stringify(big))}
 async function liveFace(){await takeOver();
  await tv.until('document.querySelector("#jess-slot img")','circle');
  for(const [s,l] of [['listening','Listening'],['thinking','Thinking'],['on','Say “Jessica”'],['paused','Paused'],['micoff','Silenced'],['speaking','Speaking']]){
   await host.ev('jessicaIs("'+s+'",.6)');await tv.until('document.querySelector("#jess-slot em").textContent==='+JSON.stringify(l),'circle '+l);await sleep(350);
   const r=await tv.ev('(()=>{const b=document.querySelector("#jess-slot").getBoundingClientRect();return{x:b.x-20,y:0,width:b.width+40,height:b.height+40,scale:2}})()');await tv.shot('circle-'+s,r)}
  await host.ev('act("stage",{on:true})');await tv.until('document.querySelector(".onstage.in img")?.naturalWidth','full-length entrance');await sleep(1700);await tv.shot('entrance-full');
  if(await tv.ev('getComputedStyle(document.querySelector(".onstage")).opacity')!=='1')throw Error('Entrance is not visible');
  const place=()=>tv.ev('(()=>{const b=document.querySelector(".jstage-photo img").getBoundingClientRect();return{off:Math.abs(b.x+b.width/2-innerWidth/2),top:b.y,h:b.height/innerHeight}})()');
  let at=await place();if(at.off>3||Math.abs(at.h-1)>.02)throw Error('Entrance layout '+JSON.stringify(at));
  if(await tv.ev('document.querySelectorAll("#app canvas,.onstage canvas").length'))throw Error('Her photo must stay unaltered');
  await host.ev('act("stage",{on:false})');await tv.until('!document.querySelector(".onstage")','entrance ends');await keepTalking();
 }
 // Jessica with a fake microphone and connection: nothing leaves this machine.
 const fakeVoice=p=>p.ev(`(()=>{window.sent=[];navigator.mediaDevices.getUserMedia=async()=>{const t={enabled:true,stop(){}};return{getAudioTracks:()=>[t],getTracks:()=>[t]}};
   window.RTCPeerConnection=class{addTrack(){}createDataChannel(){return this.d={readyState:'open',send:x=>sent.push(JSON.parse(x))}}async createOffer(){return{type:'offer',sdp:'v=0'}}async setLocalDescription(){}async setRemoteDescription(){this.d.onopen()}close(){}};
   const real=window.fetch;window.fetch=(u,o)=>String(u).startsWith('/api/realtime')?Promise.resolve(new Response('v=0')):real(u,o)})()`);
 async function voiceRules(){
  await fakeVoice(host);
  await click(host,'Roast the teams');await host.until('sent.some(x=>x.type==="response.create")','roast');
  const act=await host.ev('sent.find(x=>x.type==="response.create").response');for(const x of ['warming up your buzzer thumb','Nobody believes you'])if(!act.instructions.includes(x))throw Error('Roast is missing: '+x);
  if(act.tool_choice!=='none')throw Error('Roast could press buttons');await sleep(200);await host.shot('host-roast');await host.ev('sent.length=0');
  await click(host,'Explain the rules');await host.until('sent.some(x=>x.type==="response.create")','Jessica reply');
  const said=await host.ev('sent.find(x=>x.type==="response.create").response.instructions+JSON.stringify(sent)');
  for(const x of ['Going over is fine','how to play the current round, The Impossible Estimate','wins the points you bet'])if(!said.includes(x))throw Error('Jessica was not given: '+x);
  if(said.includes(String(await host.ev('state.question.number'))))throw Error('Jessica was given a hidden answer');
  // Two or three host tabs must never talk at once: same browser, then a different browser.
  const live=p=>p.ev('document.querySelector("#j-status").textContent'),quiet='document.querySelector("#j-status").textContent.includes("moved to another tab")';
  for(const shared of [host.browserContextId,undefined]){
   await sleep(300);const other=await page(hostUrl,1200,900,shared);await other.until('document.querySelector("#j-rules")');await fakeVoice(other);
   await click(other,'Explain the rules');await other.until('window.sent.length','second tab talks');await host.until(quiet,'first tab goes quiet');
   await sleep(1300);if((await live(other)).includes('another tab'))throw Error('Both tabs went quiet');
   await click(host,'Explain the rules');await other.until(quiet,'voice moves back');if((await live(host)).includes('another tab'))throw Error('Voice did not move back');
  }
  await click(host,'Mic off');await host.ev('document.querySelector("#rules-panel summary").click()');await host.until('document.querySelector("#rules-panel").open&&document.querySelector(".rules").innerText.includes("Going over is fine")','rules panel');await sleep(300);await host.shot('host-rules');
 }
 async function cards(){
  await phones[0].until('state.phase==="ready"');await phones[0].until('document.querySelector(".cardpanel")','card panel');await phones[0].shot('phone-cards');
  await click(phones[0],'Double Points');await click(phones[0],'Yes, double it');await tv.until('document.querySelector(".played")','double on TV');
  await click(phones[1],'Sabotage');await phones[1].shot('phone-sabotage');await click(phones[1],'Golden Eagles');await tv.until('document.querySelector(".played.ice")','sabotage on TV');
  await phones[2].until('state.cards[1].sabotage');if(!await phones[2].ev('document.querySelector("[data-card=sabotage]").disabled'))throw Error('Second Sabotage offered');
  await host.ev('document.querySelector("#host-cards summary").click()');await sleep(700);await click(phones[2],'Triple Points');await phones[2].shot('phone-triple');await click(phones[2],'Yes, triple it');await tv.until('document.querySelectorAll(".played").length===3','triple on TV');
  await phones[2].until('state.cards[2].triple');if(!await phones[2].ev('document.querySelector("[data-card=double]").disabled'))throw Error('Double offered on top of Triple');
  await sleep(700);await host.shot('host-cards');await fit('tv-cards-ready');
  for(const [n,p] of [['tv',tv],['host',host]]){const hit=await p.ev('[...document.querySelectorAll(".teamcard")].filter(c=>{const r=document.createRange();r.selectNodeContents(c.querySelector(".name"));return r.getBoundingClientRect().right>c.querySelector(".chips").getBoundingClientRect().left}).map(c=>c.innerText)');if(hit.length)throw Error('Cards overlap a team name on '+n+': '+hit)}
 }
 let seen=new Set();
 if(part==='voice'){await voiceRules();await liveFace()}
 if(part==='middle'){await takeOver();await keepTalking()}
 if(part==='late'){await takeOver();await keepTalking()}
 if(part==='wheel'){await wheel();const was=await host.ev('state.teams[0].score');await choice(2,'Avalanche','gift');if(await host.ev('state.teams[0].score')!==was+100)throw Error('Gift did not arrive')}
 const rounds=['early','crowd','middle','late'].includes(part);
 for(let guard=0;rounds&&guard<400;guard++){
  const s=await host.ev('({p:state.phase,m:state.mode,turn:state.turns?state.turns.order[state.turns.at]:null,last:!state.turns||state.turns.at===3,r:state.r,i:state.i,buzz:state.buzz})');if(s.p==='finished'||(part==='early'&&s.r>0)||(part==='crowd'&&s.r>1)||(part==='middle'&&s.r>3))break;
  const first=!seen.has(s.m+s.p)&&seen.add(s.m+s.p);if(first&&['ready','open','secret','revealed'].includes(s.p)&&s.m!=='audio'){await fit('tv-'+s.m+'-'+s.p);if(s.p!=='revealed')await phones[1].shot('phone-'+s.m+'-'+s.p)}
  const key=JSON.stringify([s.r,s.i,s.p]),synced=p=>p.until('JSON.stringify([state.r,state.i,state.phase])==='+JSON.stringify(key),'phone sync'),moved=()=>host.until('JSON.stringify([state.r,state.i,state.phase])!=='+JSON.stringify(key),'advance from '+key);
  if(part==='early'&&first&&s.p==='ready'&&s.m==='buzz')await cards();
  if(part==='early'&&s.r===0&&s.i===0&&s.p==='open'){await phones[3].until('document.querySelector(".buzz")?.textContent==="FROZEN"','frozen phone');await phones[3].shot('phone-frozen');await phones[0].shot('phone-emoji');await fit('tv-cards-open')}
  if(part==='early'&&s.r===0&&s.i===1&&s.p==='open'){await host.ev('act("timer",{seconds:9})');await tv.until('document.querySelectorAll(".emojis .on").length===3','all clues');await sleep(300);await fit('tv-emoji-3');await host.shot('host-emoji')}
  if(part==='early'&&s.r===0&&s.i===0&&s.p==='revealed'){const got=await host.ev('state.results.deltas["0"]');if(got!==600)throw Error('Double Points gave '+got);await fit('tv-cards-result')}
  if(s.m==='vote'&&s.p==='open'&&s.i===0){const r=await tv.ev('[...document.querySelectorAll(".wall .face")].map(f=>{const b=f.getBoundingClientRect();return b.width/b.height})');if(r.length!==16||r.some(x=>Math.abs(x-1)>.03))throw Error('Squashed faces '+r)}
  if(s.m==='vote'&&s.p==='revealed'&&s.i<2){await tv.until('document.querySelectorAll(".voted .face").length==='+(1+s.i),'vote winners');if(s.i===1)await fit('tv-vote-tie')}
  if(part==='early'&&s.r===0&&s.i===2&&s.p==='ready')await must('card','{team:1,card:"double"}');
  if(part==='early'&&s.r===0&&s.i===2&&s.p==='revealed'){await choice(1,'Sabotage','card');if(await host.ev('!!state.cards[1].sabotage||!state.cards[1].double'))throw Error('Wrong card came back')}
  if(s.p==='intro')await click(host,'Prepare first');
  else if(['ready','secret_locked','wager_locked'].includes(s.p))await host.ev('act("open")');
  else if(['open','secret','wager'].includes(s.p)){
   if(['buzz','audio'].includes(s.m)){const p=phones[s.i%4];await synced(p);await click(p,'BUZZ');await phase('buzzed');if(first)await fit('tv-buzzed');await click(host,'Correct')}
   else if(s.m==='physical'){await tv.until('document.querySelector(".turnclock")','turn clock');if(await host.ev('!!state.question.lists')){await tv.until('/^(3:00|2:5\\d)$/.test(document.querySelector(".turnclock").textContent)','minutes clock');if(await host.ev('document.querySelectorAll(".turnlist li").length')!==14)throw Error('Charades list missing');if(!seen.has('list')){seen.add('list');for(let k=0;k<7;k++)await host.ev('document.querySelector("[data-count=\\"1\\"]").click()');await host.ev('document.querySelector("[data-count=\\"-1\\"]").click()');await tv.until('document.querySelector(".livecount")?.textContent.startsWith("6 ")','live count of 6');await fit('tv-charades');await host.shot('host-charades');await click(host,'Stop the clock');await phase('locked');if(await host.ev('document.querySelector("#judge-"+state.turns.order[0]).value')!=='6'||await host.ev('[...document.querySelectorAll("button")].find(b=>b.textContent.startsWith("Next team")).disabled'))throw Error('Count was not saved');await moved();continue}}await click(host,'Stop the clock')}
   else if(s.m==='vote'){
    const want=s.i%2?[0,3,0,3]:[4,4,1,4];
    for(let i=0;i<4;i++){const p=phones[i];await synced(p);await p.until('document.querySelector("[data-vote]")');await p.ev('document.querySelector("[data-vote=\\"'+want[i]+'\\"]").click()');if(first&&!i)await p.shot('phone-vote-picked');await click(p,'Vote for')}
   }
   else for(let i=0;i<4;i++){await synced(phones[i]);await phones[i].until('document.querySelector("#team-answer")');await phones[i].ev('document.querySelector("#team-answer").value='+JSON.stringify(s.p==='wager'?'50':s.m==='estimate'?String(100*(i+1)):'Nitrogen'));await click(phones[i],'Lock')}
  }
  else if(s.p==='locked'){
   for(let i=0;i<4;i++)if(s.m==='crowd'||(s.m==='physical'&&i===s.turn)){await host.ev('act("judge",{team:'+i+',value:'+(s.m==='physical'?i+1:i)+'})')}
   if(first)await host.shot('host-judge-'+s.m);if(s.m==='physical'&&first)await fit('tv-physical-locked');await click(host,s.last?'Score & reveal':'Next team')}
  else if(s.p==='revealed')await host.ev('act("next")');
  await moved();
  for(const [n,p] of [['host',host],['tv',tv],['phone',phones[0]]])if(await p.ev('/\\[object|undefined|NaN/.test(document.body.innerText)'))throw Error('Broken text on '+n+' at '+key);
 }
 if(part==='late'){await phase('finished');await fit('tv-finished');await phones[0].shot('phone-finished')}
 }
 if(errors.length)throw Error('Browser errors: '+errors.join('\n'));
 console.log('PASS '+part+' in '+Math.round(performance.now()/1000)+'s. Screenshots: '+out);
}catch(err){failed=true;console.error('FAIL '+part,err)}
finally{chrome.kill();server.kill();await sleep(600);for(const x of [profile,data])rmSync(x,{recursive:true,force:true,maxRetries:5});process.exit(failed?1:0)}
