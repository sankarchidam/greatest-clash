'use strict';
// Sign-up on each player's own phone: name, family name, age and a photo.
// The photo is cropped and re-encoded here, so its location and camera details never leave the phone.
window.Signup=(()=>{
 const SIZE=640,STORE='clash.people';let box,image=null,view=null,editing='',photoOff=false,cohostOn=false,token='';
 const $=s=>box.querySelector(s);
 const people=()=>{try{return JSON.parse(localStorage.getItem(STORE)||'[]')}catch{return []}};
 const remember=list=>{try{localStorage.setItem(STORE,JSON.stringify(list))}catch{}};
 const hostToken=()=>token;  // only when the host opened this page from the console
 const say=(text,bad=false)=>{const n=$('#signup-status');n.textContent=text;n.classList.toggle('error',bad)};
 async function call(path,body){
  const headers={};if(hostToken())headers['X-Clash-Token']=hostToken();
  const r=await fetch(path,body?{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(body)}:{headers,cache:'no-store'});
  const d=await r.json();if(!r.ok)throw Error(d.error||'Something went wrong. Try again.');return d;
 }
 // ---- Photo: drag to move, slide to zoom ----
 function draw(){
  const c=$('canvas');if(!c||!image)return;const g=c.getContext('2d'),fit=SIZE/Math.min(image.naturalWidth,image.naturalHeight)*view.zoom,w=image.naturalWidth*fit,h=image.naturalHeight*fit;
  view.x=Math.min(0,Math.max(SIZE-w,view.x));view.y=Math.min(0,Math.max(SIZE-h,view.y));g.fillStyle='#2b3654';g.fillRect(0,0,SIZE,SIZE);g.drawImage(image,view.x,view.y,w,h);
 }
 function zoomTo(z){const k=z/view.zoom,m=SIZE/2;view.x=m-(m-view.x)*k;view.y=m-(m-view.y)*k;view.zoom=z;draw()}
 async function choose(file){
  if(!file)return;const url=URL.createObjectURL(file),next=new Image();
  try{next.src=url;await next.decode()}catch{URL.revokeObjectURL(url);say('That photo could not be opened. Try another one.',true);return}
  URL.revokeObjectURL(url);image=next;const fit=SIZE/Math.min(next.naturalWidth,next.naturalHeight);
  view={zoom:1,x:(SIZE-next.naturalWidth*fit)/2,y:(SIZE-next.naturalHeight*fit)/2};
  $('.crop').innerHTML='<canvas width="'+SIZE+'" height="'+SIZE+'"></canvas>';$('#zoom-row').hidden=false;$('#zoom').value=1;say('');draw();
 }
 function dragging(){
  const c=$('.crop');let from=null;
  c.onpointerdown=ev=>{if(!image)return;c.setPointerCapture(ev.pointerId);from={x:ev.clientX,y:ev.clientY}};
  c.onpointermove=ev=>{if(!from)return;const k=SIZE/c.clientWidth;view.x+=(ev.clientX-from.x)*k;view.y+=(ev.clientY-from.y)*k;from={x:ev.clientX,y:ev.clientY};draw()};
  c.onpointerup=c.onpointercancel=()=>from=null;
 }
 // ---- Pages ----
 function form(person={},family=''){
  image=null;editing=person.id||'';
  box.innerHTML='<form class="signup"><h1></h1><p class="muted"></p><label>First name<input id="p-name" maxlength="24" autocomplete="off" required></label><label>Family name<input id="p-family" maxlength="40" autocomplete="off" required><span class="hint small muted">Used to mix the families. Everyone in your family should type it the same way.</span></label><label>Age<input id="p-age" type="number" inputmode="numeric" min="1" max="120" required><span class="hint small muted">Used to balance the teams. Only the host sees it.</span></label>'+(photoOff?'':'<div class="crop">Add a photo of your face</div><div id="zoom-row" hidden><label>Zoom<input id="zoom" type="range" min="1" max="4" step=".02" value="1"></label><p class="small muted">Drag the photo to center your face.</p></div><div><input type="file" id="p-photo" accept="image/*"><label class="filebutton" for="p-photo">Choose or take a photo (optional)</label></div>')+'<button class="primary big"></button><p class="status" id="signup-status" role="status"></p><p class="small muted">'+(cohostOn?'Your details are saved only on the host’s computer. Tonight’s AI co-host runs on OpenAI, and is told first names.':'Your details stay on the host’s computer, on this Wi-Fi.')+' The host can delete them at any time.</p></form>';
  $('h1').textContent=editing?'Change your details':'Sign up to play';$('h1+p').textContent=editing?'Update anything, then save.':'Fill this in once for each player.';$('button').textContent=editing?'Save changes':'I’m in!';
  $('#p-name').value=person.name||'';$('#p-family').value=person.family||family;$('#p-age').value=person.age||'';
  if(!photoOff){
   if(person.photo){const img=new Image();img.src=person.photo;img.alt='Current photo';img.style.width='100%';$('.crop').replaceChildren(img)}
   $('#p-photo').onchange=ev=>choose(ev.target.files[0]);$('#zoom').oninput=ev=>zoomTo(Number(ev.target.value));dragging();
  }
  $('form').onsubmit=send;
 }
 async function send(ev){
  ev.preventDefault();const b=$('button');if(b.disabled)return;b.disabled=true;say('Sending…');
  const family=$('#p-family').value.trim(),body={name:$('#p-name').value,family,age:Number($('#p-age').value)};
  if(editing)body.id=editing;if(image)body.photo=$('canvas').toDataURL('image/jpeg',.86);
  try{const r=await call('/api/signup',body);if(!token)remember([...people().filter(p=>p.id!==r.id),{id:r.id,name:r.name}]);done(r.name,family)}
  catch(err){say(err.message,true);b.disabled=false}
 }
 function done(name,family){
  box.innerHTML='<div class="signup"><h1></h1><p>Watch the TV: your face is up there. Teams are revealed when the show starts.</p><button class="primary big" id="another">Add another person</button><h3>Signed up on this phone</h3><div class="people"></div></div>';
  $('h1').textContent=name+' is in!';$('#another').onclick=()=>form({},family);list();
 }
 function list(){
  const home=$('.people');for(const p of people()){const row=document.createElement('div');row.className='person';row.innerHTML='<div><b></b></div><button class="ghost small">Edit</button>';row.querySelector('b').textContent=p.name;row.querySelector('button').onclick=()=>edit(p.id);home.append(row)}
 }
 async function edit(id){
  try{form(await call('/api/signup?id='+encodeURIComponent(id)))}
  catch{remember(people().filter(p=>p.id!==id));form();say('That person is no longer on the list. You can sign up again.',true)}
 }
 async function start(root){
  box=root;token=location.hash.slice(1);if(token)history.replaceState(null,'',location.pathname+location.search);let s;try{s=await call('/api/state')}catch{box.innerHTML='<div class="signup"><h1>Not connected</h1><p>Check that you are on the same Wi-Fi as the host, then reload.</p></div>';return}
  document.title=s.title;for(const [k,v] of Object.entries(s.colors))document.documentElement.style.setProperty(k==='accent'?'--gold':'--bg',v);photoOff=!s.photosOn;cohostOn=s.cohost;
  const id=new URLSearchParams(location.search).get('id');if(id)return edit(id);
  if(s.phase!=='lobby'||(!s.signupOpen&&!hostToken())){box.innerHTML='<div class="signup"><h1>Sign-up is closed</h1><p>Ask the host if you still want to join.</p></div>';return}
  form();if(people().length&&!hostToken()){const h=document.createElement('h3');h.textContent='Signed up on this phone';const d=document.createElement('div');d.className='people';$('form').append(h,d);list()}
 }
 return {start};
})();
