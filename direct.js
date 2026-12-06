'use strict';
(()=>{
const base='https://api.free.ai',keyName='music-on-freeai-device-key-v1';
let secret='',running=false,sourceBlob=null,sourceInfo=null,outputURL='',sourceURL='';
const status=t=>$('directStatus').textContent=t;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const stored=()=>{try{return localStorage.getItem(keyName)||''}catch{return ''}};
const clear=()=>{secret='';try{localStorage.removeItem(keyName)}catch{}$('apiKey').value='';$('rememberKey').checked=false;paintKey()};
function paintKey(){$('keyStatus').textContent=secret?'이 기기에서 연결 준비 완료 (실제 인증은 요청 시 검사)':'API 키 설정 필요';$('keySetup').open=!secret}
secret=stored();if(secret)$('rememberKey').checked=true;paintKey();
$('saveKey').onclick=()=>{if(running)return;const k=$('apiKey').value.trim();if(!k.startsWith('sk-free-')||k.length<15){status('Free.ai에서 발급받은 API 키를 입력하세요.');return}secret=k;$('apiKey').value='';try{if($('rememberKey').checked)localStorage.setItem(keyName,k);else localStorage.removeItem(keyName)}catch{status('기기 저장에 실패했습니다. 이번 실행에서만 사용합니다.')}paintKey();status('키 설정 완료. 이제 음악 만들기를 누르세요.')};
$('forgetKey').onclick=()=>{if(!running){clear();status('이 기기의 키를 삭제했습니다. GitHub 비밀키는 변경하지 않았습니다.')}};
async function req(path,body,signal){
 const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+secret,...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body),credentials:'omit',cache:'no-store',signal,redirect:'error'});
 if(!r.ok){if(r.status===401||r.status===403)throw Error('인증이 거부되었습니다. API 키 또는 계정 상태를 확인하세요.');if(r.status===402||r.status===429)throw Error('무료 토큰 또는 요청 한도 부족입니다. 결제하거나 자동 재시도하지 않습니다.');throw Error('Free.ai 서버 응답 오류 ('+r.status+'). 자동 재시도하지 않습니다.')}
 const type=(r.headers.get('content-type')||'').toLowerCase();if(type.startsWith('audio/')||type.includes('octet-stream'))return {audioBlob:await r.blob()};return await r.json();
}
function audioRef(obj){if(!obj||typeof obj!=='object')return null;if(obj.audioBlob instanceof Blob)return obj.audioBlob;for(const k of ['audio_url','download_url'])if(typeof obj[k]==='string'&&obj[k])return obj[k];for(const k of ['result','data','output']){const found=audioRef(obj[k]);if(found)return found}return null}
async function getSource(result,signal){let ref=audioRef(result),job=result?.job_id;if(!ref&&job){for(let i=0;i<36;i++){status('음악 생성 중 · 서버 응답 확인 '+(i+1)+'회');await sleep(8000);result=await req('/v1/status/'+encodeURIComponent(String(job))+'/',undefined,signal);ref=audioRef(result);if(ref)break;if(['failed','error','cancelled'].includes(String(result.status).toLowerCase()))throw Error('음악 생성 서버가 실패 상태를 반환했습니다.')}}if(!ref)throw Error('음원 주소를 받지 못했습니다. 자동 재요청하지 않습니다.');if(ref instanceof Blob)return ref;const url=new URL(ref,base);if(url.protocol!=='https:')throw Error('안전하지 않은 음원 주소입니다.');const r=await fetch(url,{credentials:'omit',cache:'no-store',signal,referrerPolicy:'no-referrer'});if(!r.ok)throw Error('생성된 음원 가져오기 실패 ('+r.status+'). Free.ai 내역을 확인하세요.');return r.blob()}
async function autoLyrics(info,signal){status('가사를 작성하고 있습니다…');const prompt='Write completely original singable song lyrics, about 3 minutes, in '+info.lang+'. Title: '+info.title+'. Theme: '+info.topic+'. Style: '+info.style+'. Include [Verse 1], [Chorus], [Verse 2], [Chorus], [Bridge], [Final Chorus]. Return only lyrics in the requested language, no explanation, no markdown fences, under 2000 characters. No copied lyrics.';const out=await req('/v1/chat/',{model:'qwen7b',messages:[{role:'user',content:prompt}],max_tokens:1200,stream:false},signal);const text=out?.choices?.[0]?.message?.content;if(typeof text!=='string'||!text.trim())throw Error('자동 작사 응답이 비어 있습니다. 직접 가사를 입력한 뒤 다시 시도하세요.');const lyrics=text.trim().slice(0,3000);$('lyrics').value=lyrics;refresh();return lyrics}
async function encode(blob){
 if(blob.size<1000||blob.size>60*1024*1024)throw Error('음원 크기가 비정상입니다.');
 const AudioCtx=window.AudioContext||window.webkitAudioContext;if(!AudioCtx)throw Error('이 브라우저는 음원 변환을 지원하지 않습니다.');
 const ctx=new AudioCtx({sampleRate:44100});let buffer;try{buffer=await ctx.decodeAudioData(await blob.arrayBuffer())}finally{await ctx.close().catch(()=>{})}
 const length=buffer.duration;if(!Number.isFinite(length)||length<150||length>210)throw Error('원본 재생시간 '+Math.round(length)+'초: 3분 목표 범위를 벗어났습니다. 원본을 저장할 수 있습니다.');
 const left=buffer.getChannelData(0).slice(),right=buffer.numberOfChannels>1?buffer.getChannelData(1).slice():null;
 return new Promise((resolve,reject)=>{let w;let timer;const done=(error,mp3)=>{clearTimeout(timer);if(w)w.terminate();error?reject(Error(error)):resolve(mp3)};try{w=new Worker('./mp3-worker.js');timer=setTimeout(()=>done('MP3 변환 시간 초과. 원본 음원은 보관되어 있습니다.'),240000);w.onerror=()=>done('MP3 변환 모듈을 실행하지 못했습니다.');w.onmessage=e=>{const d=e.data;if(d.error)done(d.error);else if(d.blob instanceof Blob)done(null,d.blob);else if(typeof d.progress==='number')status('MP3 변환 중 '+Math.floor(d.progress*100)+'%')};w.postMessage({left,right,rate:buffer.sampleRate},right?[left.buffer,right.buffer]:[left.buffer])}catch(e){done(e.message)}})
}
function safeName(n){return n.replace(/[\\/:*?"<>|]/g,'_').trim().slice(0,100)||'music-on'}
function rawLink(blob,info){if(sourceURL)URL.revokeObjectURL(sourceURL);sourceURL=URL.createObjectURL(blob);$('sourceDownload').href=sourceURL;$('sourceDownload').download=safeName(info.title)+(blob.type.includes('mpeg')?'.mp3':blob.type.includes('flac')?'.flac':'.wav');$('sourceDownload').hidden=false;$('retryEncode').hidden=false}
async function finish(blob,info){status('원본 수신 완료 · MP3 변환 중');const mp3=await encode(blob);const duration=await durationOf(mp3);if(duration<150||duration>210)throw Error('MP3 재생시간 검증 실패: '+Math.round(duration)+'초');
 if(outputURL)URL.revokeObjectURL(outputURL);outputURL=URL.createObjectURL(mp3);$('directAudio').src=outputURL;$('directAudio').hidden=false;$('directDownload').href=outputURL;$('directDownload').download=safeName(info.title)+'.mp3';$('directDownload').hidden=false;$('retryEncode').hidden=true;
 try{if(!db)throw Error('보관함 열기 실패');const digest=crypto.subtle?Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await mp3.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join(''):null;const existing=await tx('readonly',x=>x.getAll());if(!existing.some(x=>digest&&x.digest===digest)){await tx('readwrite',s=>s.add({id:crypto.randomUUID(),name:info.title,filename:safeName(info.title)+'.mp3',blob:mp3,digest,sourceType:'original',engine:'Free.ai',date:Date.now(),lang:info.lang,duration}));await render()}status('완료 · '+durationText(duration)+' · MP3 보관함 자동 저장. 재생하거나 다운로드하세요.')}catch(e){status('MP3 생성 완료 · '+durationText(duration)+' · 보관함 저장 실패. 위 MP3 다운로드 버튼을 이용하세요.')}
}
function busy(v){running=v;for(const id of ['directGenerate','retryEncode','saveKey','forgetKey'])$(id).disabled=v}
$('directGenerate').onclick=async()=>{if(running)return;if(!secret){$('keySetup').open=true;$('apiKey').focus();status('먼저 API 키를 한 번 설정하세요.');return}if(Number($('duration').value)!==180){status('자동 생성은 검증된 3분 모드만 지원합니다. 목표 길이를 3분으로 바꾸세요.');return}const info={title:$('title').value.trim()||'나의 노래',topic:$('topic').value.trim(),lang:getLang(),style:$('style').value,lyrics:$('lyrics').value.trim()};if(!info.topic&&!info.lyrics){status('노래 주제 또는 원본 가사를 입력하세요.');return}
 if(sourceBlob&&!confirm('새 곡을 생성할까요? 이전 원본은 다운로드 후 진행하세요.'))return;
 busy(true);sourceBlob=null;sourceInfo=null;$('directAudio').hidden=true;$('directDownload').hidden=true;$('sourceDownload').hidden=true;$('retryEncode').hidden=true;
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),480000);
 try{if(!info.lyrics)info.lyrics=await autoLyrics(info,controller.signal);status('3분 음악을 생성하고 있습니다. 화면을 유지하세요.');const result=await req('/v1/music/generate/ace-step/',{prompt:info.style,lyrics:info.lyrics,duration:180},controller.signal);sourceBlob=await getSource(result,controller.signal);sourceInfo=info;rawLink(sourceBlob,info);await finish(sourceBlob,info)}catch(e){status('완료하지 못했습니다: '+(e.name==='AbortError'?'서버 응답 시간 초과. Free.ai 생성 내역을 먼저 확인하세요.':e.message||'연결 오류')+(sourceBlob?' · 원본 다운로드 또는 변환 재시도가 가능합니다.':' · 자동 재생성하지 않습니다.'))}finally{clearTimeout(timer);busy(false)}
};
$('retryEncode').onclick=async()=>{if(!sourceBlob||running)return;busy(true);try{await finish(sourceBlob,sourceInfo)}catch(e){status('MP3 변환 실패: '+e.message+' · 원본 다운로드 가능')}finally{busy(false)}};
})();
