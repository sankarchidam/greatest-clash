'use strict';
// Minimal QR encoder: version 4, error level L, byte mode, mask 0 (up to 78 bytes).
window.qrSvg=text=>{
 const N=33,data=[...new TextEncoder().encode(text)];if(data.length>78)return '';
 let bits='0100'+data.length.toString(2).padStart(8,'0')+data.map(b=>b.toString(2).padStart(8,'0')).join('');
 bits+='0'.repeat(Math.min(4,640-bits.length));bits+='0'.repeat((8-bits.length%8)%8);
 const cw=bits.match(/.{8}/g).map(b=>parseInt(b,2));for(let i=0;cw.length<80;i++)cw.push(i%2?0x11:0xEC);
 const mul=(a,b)=>{let r=0;for(;b;b>>=1){if(b&1)r^=a;a<<=1;if(a&256)a^=0x11d}return r};
 let gen=[1],root=1;
 for(let i=0;i<20;i++){const next=Array(gen.length+1).fill(0);gen.forEach((g,j)=>{next[j]^=g;next[j+1]^=mul(g,root)});gen=next;root=mul(root,2)}
 const rem=[...cw,...Array(20).fill(0)];
 for(let i=0;i<80;i++){const f=rem[i];if(f)gen.forEach((g,j)=>{rem[i+j]^=mul(g,f)})}
 const stream=[...cw,...rem.slice(80)].map(b=>b.toString(2).padStart(8,'0')).join('');
 const m=Array.from({length:N},()=>Array(N).fill(null)),set=(x,y,v)=>{if(x>=0&&y>=0&&x<N&&y<N)m[y][x]=v?1:0};
 for(const [cx,cy] of [[3,3],[N-4,3],[3,N-4]])for(let dy=-4;dy<=4;dy++)for(let dx=-4;dx<=4;dx++){const d=Math.max(Math.abs(dx),Math.abs(dy));set(cx+dx,cy+dy,d!==2&&d!==4)}
 for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++)set(26+dx,26+dy,Math.max(Math.abs(dx),Math.abs(dy))!==1);
 for(let i=8;i<N-8;i++){set(i,6,i%2===0);set(6,i,i%2===0)}
 const f=0x77C4,bit=i=>f>>i&1;
 for(let i=0;i<6;i++)set(8,i,bit(i));set(8,7,bit(6));set(8,8,bit(7));set(7,8,bit(8));for(let i=9;i<15;i++)set(14-i,8,bit(i));
 for(let i=0;i<8;i++)set(N-1-i,8,bit(i));for(let i=8;i<15;i++)set(8,N-15+i,bit(i));set(8,N-8,1);
 let k=0,up=true;
 for(let right=N-1;right>0;right-=2){if(right===6)right=5;
  for(let v=0;v<N;v++){const y=up?N-1-v:v;for(const x of [right,right-1])if(m[y][x]===null){m[y][x]=Number(stream[k++]||0)^((x+y)%2===0?1:0)}}
  up=!up}
 let path='';m.forEach((row,y)=>row.forEach((v,x)=>{if(v)path+='M'+x+' '+y+'h1v1h-1z'}));
 return '<svg class="qr" viewBox="-3 -3 39 39" shape-rendering="crispEdges" role="img" aria-label="Join QR code"><path fill="#fff" d="M-3-3h39v39h-39z"/><path fill="#000" d="'+path+'"/></svg>';
};
