import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const requests=[], positions=[], nodes=[];
let sample, interval, finished=false, send;
class Worker {
  postMessage(request){requests.push(request);send=data=>this.onmessage({data});sample=()=>this.onmessage({data:{samples:new Float32Array(24000),rate:24000}})}
  terminate(){}
}
let ctx,source;
class AudioContext {
  constructor(){ctx=this;this.currentTime=0}
  async resume(){this.paused=false}
  async suspend(){this.paused=true}
  createBuffer(){return {copyToChannel(){},duration:1}}
  createBufferSource(){source={start(at){this.at=at;nodes.push(this)},stop(){this.stopped=true},disconnect(){},connect(){}};return source}
}
const env={Worker,AudioContext,URL,Blob,console,document:{querySelector:()=>null},voiceOptions:()=>'<option selected>device</option>',
  confirm:()=>true,voiceIndex:0,voiceQueue:['Hello ','friend'],voiceStarts:[0,6],state:{voice:'kokoro:am_michael',speed:1.25},
  playbackGeneration:1,playbackActive:true,playbackPaused:false,pausePlayback(){env.playbackActive=false;env.playbackPaused=true;k.pause()},notify(){},setTimeout:()=>1,clearTimeout(){},
  setInterval(fn){interval=fn;return 1},clearInterval(){},refreshReaderTransport(){},beginNarrationChunk(){},
  publishNarrationPosition:n=>positions.push(n),finishPlayback(){finished=true},voiceStalled(){throw Error('unexpected stall')}
};
env.window=env;
vm.runInNewContext(fs.readFileSync(new URL('../web-app/reader-kokoro.js',import.meta.url),'utf8'),env);
const k=env.echoKokoro;
assert.match(env.voiceOptions(),/am_michael" selected/);
assert.equal(k.allow(),true);
const flush=()=>new Promise(resolve=>setImmediate(resolve));
k.begin();
assert.ok(k.waiting());
assert.equal(requests[0].voice,'am_michael');
assert.equal(requests[0].speed,1.25);
sample();await flush();
assert.equal(requests[1].text,'friend');
assert.ok(k.waiting());
for(let i=0;i<25;i++) interval();
assert.ok(env.playbackPaused);
assert.equal(k.resume(),true);
env.playbackActive=true;env.playbackPaused=false;
ctx.currentTime=.5;interval();assert.equal(positions.at(-1),3);
assert.equal(k.waiting(),false);
k.pause();assert.equal(ctx.paused,true);
assert.equal(k.resume(),true);assert.equal(ctx.paused,false);
sample();await flush();
assert.equal(nodes[1].at,nodes[0].at+1);
nodes[0].onended();await flush();nodes[1].onended();
assert.equal(finished,true);
assert.equal(positions.at(-1),12);
const before=requests.length;
k.begin();
assert.equal(requests.length,before);
assert.equal(nodes.length,4);
env.playbackGeneration++;k.stop();
assert.ok(nodes[2].stopped && nodes[3].stopped);
env.state.player='another-book';
const last=source;k.begin();env.playbackGeneration++;k.stop();sample();await flush();assert.equal(source,last);
console.log('Kokoro playback tests passed: voice, speed, progress, prefetch, pause, resume, end and cancellation.');

const timers=new Map();
let now=0, serial=0, failure='';
env.setTimeout=(fn,ms)=>{timers.set(++serial,{fn,at:now+ms});return serial};
env.clearTimeout=id=>timers.delete(id);
env.voiceStalled=()=>{env.playbackGeneration++;env.playbackActive=false;env.playbackPaused=true};
env.notify=text=>{failure=text};
function advance(ms) {
  now+=ms;
  for(const [key,timer] of timers) if(now>=timer.at){timers.delete(key);timer.fn()}
}
k.begin();
advance(50000);send({progress:50,loaded:100});
advance(50000);send({progress:100,loaded:200});
advance(50000);send({generating:true});
advance(15000);await flush();
assert.match(k.label(),/still creating audio/);
advance(35000);await flush();
assert.equal(failure,'');
advance(40001);await flush();
assert.match(failure,/Speech generation timed out/);
console.log('Slow model download and synthesis timeout tests passed.');

env.playbackActive=true;
env.playbackPaused=false;
env.state.player='long';
env.voiceQueue=['A','B','C','D','E','F','G'];
env.voiceStarts=[0,1,2,3,4,5,6];
const base=nodes.length, sent=requests.length;
k.begin();
for(let i=0;i<5;i++){sample();await flush()}
assert.equal(requests.length,sent+5);
for(let i=1;i<5;i++)assert.equal(nodes[base+i].at,nodes[base].at+i);
nodes[base].onended();
assert.equal(requests.at(-1).text,'F');
send({generating:true});
env.playbackGeneration++;k.stop();
assert.ok(nodes.slice(base+1).every(n=>n.stopped && !n.onended));
env.voiceQueue=['New position'];
k.begin();
sample();await flush();
assert.equal(requests.at(-1).text,'New position');
assert.equal(nodes.length,base+5);
sample();await flush();
assert.equal(nodes.length,base+6);
env.playbackGeneration++;k.stop();
console.log('Bounded queue, scheduled starts, replay cache and mid-generation seek passed.');
