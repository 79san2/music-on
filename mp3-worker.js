'use strict';
importScripts('./vendor/lame.min.js');
self.onmessage=e=>{try{const {left,right,rate}=e.data;
if(!left||!left.length||!Number.isFinite(rate))throw Error('PCM missing');
const channels=right?2:1, enc=new lamejs.Mp3Encoder(channels,rate,192), parts=[];
const block=1152;const pcm=(a,start,end)=>{const r=new Int16Array(end-start);for(let i=0;i<r.length;i++){const v=Math.max(-1,Math.min(1,a[start+i]));r[i]=v<0?v*32768:v*32767}return r};
for(let i=0;i<left.length;i+=block){const end=Math.min(i+block,left.length);const l=pcm(left,i,end);const data=right?enc.encodeBuffer(l,pcm(right,i,end)):enc.encodeBuffer(l);if(data.length)parts.push(new Uint8Array(data));if(i%(block*200)===0)self.postMessage({progress:i/left.length})}
const tail=enc.flush();if(tail.length)parts.push(new Uint8Array(tail));self.postMessage({blob:new Blob(parts,{type:'audio/mpeg'})});
}catch(err){self.postMessage({error:String(err.message||err)})}};
