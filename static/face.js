'use strict';
// Jessica on screen: her photo, the state circles, the large portrait while she talks, and her entrance.
// The photo is never altered. Only the glow around it follows her voice.
window.JessicaFace=(()=>{
 const labels={speaking:'Speaking',listening:'Listening',thinking:'Thinking',on:'Say “Jessica”',paused:'Paused',micoff:'Silenced',idle:''};
 const badges=new Set();let state='idle',level=0,hasFull=false,watcher=null,asked=false,listening=false;
 const photo=src=>'<span class="jface"><img alt="Jessica" src="'+src+'"></span>';
 function show(){for(const b of badges){for(const x of Object.keys(labels))b.classList.toggle(x,x===state);b.style.setProperty('--lvl',state==='speaking'?level.toFixed(3):0);b.querySelector('em').textContent=labels[state]}}
 function set(s,open=0){
  const was=state;state=labels[s]===undefined?'idle':s;level+=((state==='speaking'?open:0)-level)*.45;show();if(state!==was)watcher?.(state);
 }
 function make(cls,html){const b=document.createElement('div');b.className='jav '+cls;b.innerHTML=html;badges.add(b);show();return b}
 const circle=()=>make('circle','<div class="jav-ring">'+photo('/jessica.jpg')+'<span class="jav-mic">🎙</span></div><em></em>');
 const bust=()=>make('live','<div class="live-photo">'+photo('/jessica.jpg')+'</div><em></em>');
 function stage(){ // full-length picture when there is one
  const src=hasFull?'/jessica-full.jpg':'/jessica.jpg';
  const b=make('onstage'+(hasFull?' full':''),'<div class="jstage-back"></div><div class="jstage-photo">'+photo(src)+'</div><div class="jstage-name"><h1>Jessica</h1><p>Your co-host</p><em></em></div>');
  b.firstChild.style.backgroundImage='url('+src+')';return b;
 }
 function photos(){if(!asked){asked=true;fetch('/api/jessica/photos').then(r=>r.json()).then(r=>{hasFull=r.full;if(hasFull)new Image().src='/jessica-full.jpg'}).catch(()=>{})}}
 function listen(){photos();if(listening)return;listening=true;const s=new EventSource('/api/jessica/stream');s.onmessage=ev=>set(...JSON.parse(ev.data));s.onerror=()=>set('idle')}

 return {circle,stage,bust,set,listen,watch(f){watcher=f},drop(b){badges.delete(b)}};
})();
