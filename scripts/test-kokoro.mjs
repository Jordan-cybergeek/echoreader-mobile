import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const appSource=fs.readFileSync('web-app/app.js','utf8');
const playbackStart=appSource.indexOf('function playFromCharacter');
const playbackEnd=appSource.indexOf('function playFromPosition',playbackStart);
const playbackEnv={state:{books:[{id:'end-book',text:'Last passage.'}]},playbackText:book=>book.text,playFromPosition:(...args)=>args};
vm.runInNewContext(appSource.slice(playbackStart,playbackEnd),playbackEnv);
assert.deepEqual(Array.from(playbackEnv.playFromCharacter('end-book',13)),['end-book',0,0]);
assert.deepEqual(Array.from(playbackEnv.playFromCharacter('end-book',5)),['end-book',0,5]);
const requests=[], positions=[], nodes=[], fallbacks=[];
const kokoroSource=fs.readFileSync('web-app/reader-kokoro.js','utf8');
assert.doesNotMatch(kokoroSource,/navigator\.gpu|device='webgpu'|device:"webgpu"/);
assert.match(kokoroSource,/device:'wasm'/);
assert.match(kokoroSource,/echoreader-kokoro-audio-v4-/);
assert.doesNotMatch(kokoroSource,/echoreader-kokoro-audio-v[123]/);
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
const env={Worker,AudioContext,URL,Blob,console,document:{querySelector:()=>null,querySelectorAll:()=>[]},voiceOptions:()=>'<option selected>device</option>',
  confirm:()=>true,voiceIndex:0,voiceQueue:['Hello ','friend'],voiceStarts:[0,6],
  nativeVoice:()=>false,speechSynthesis:{},SpeechSynthesisUtterance:function(){},
  voiceFor:()=>({voiceURI:'en-US-device',lang:'en-US',name:'English test voice'}),
  playFromCharacter:(id,at)=>{fallbacks.push({id,at});env.playbackActive=true;env.playbackPaused=false},save(){},
  state:{voice:'kokoro:am_michael',speed:1.25,player:'test-book',playerCharacter:17},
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
env.state.player='test-book';
env.state.playerCharacter=17;
env.voiceQueue=['Slow passage'];
env.voiceStarts=[17];
function advance(ms) {
  now+=ms;
  for(const [key,timer] of timers) if(now>=timer.at){timers.delete(key);timer.fn()}
}
k.begin();
advance(50000);send({progress:50,loaded:100});
advance(50000);send({progress:100,loaded:200});
advance(50000);send({generating:true});
advance(15000);await flush();
assert.deepEqual(fallbacks,[]);
assert.equal(env.state.voice,'kokoro:am_michael');
assert.match(k.label(),/Kokoro is still generating audio/);
advance(35000);await flush();
advance(40001);await flush();
assert.equal(fallbacks.length,0);
assert.equal(env.state.voice,'kokoro:am_michael');
assert.match(failure,/Kokoro speech generation timed out after 90 seconds/);
console.log('Slow Kokoro generation keeps Kokoro selected and reports a retryable timeout.');

env.playbackActive=true;
env.playbackPaused=false;
env.state.voice='kokoro:am_michael';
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

assert.match(env.voiceOptions(),/Emma \(UK English\)/);
assert.match(env.voiceOptions(),/George \(UK English\)/);
env.state.voice='kokoro:bf_emma';
env.state.speed=1;
env.voiceQueue=['Dr. Bell’s ofﬁce was qui\u00adet.\n\n','“Welcome,” she said.'];
env.voiceStarts=[0,env.voiceQueue[0].length];
const atNode=nodes.length;
k.begin();
assert.equal(requests.at(-1).text,"Doctor Bell's office was quiet.");
assert.equal(requests.at(-1).voice,'bf_emma');
send({samples:new Float32Array(24000).fill(.1),rate:24000});
await flush();
assert.equal(requests.at(-1).text,'"Welcome," she said.');
send({samples:new Float32Array(24000).fill(.1),rate:24000});
await flush();
assert.ok(Math.abs(nodes[atNode+1].at-nodes[atNode].at-1.36)<0.001);
nodes[atNode].onended();
assert.equal(positions.at(-1),env.voiceStarts[1]);
nodes[atNode+1].onended();
console.log('Kokoro spoken text cleanup, British voices, paragraph pacing and original offsets passed.');

// Slow first generation: schedule only after the automatic lead is ready.
// The second worker deliberately finishes out of order.
const workers=[], starts=[], timeouts=new Map();
let clock=0, serialTest=0;
class Lane {
  constructor(){workers.push(this);this.jobs=[];}
  postMessage(job){this.jobs.push(job)}
  send(data){this.onmessage({data})}
  audio(value){
    const samples=new Float32Array(24000).fill(value);
    this.send({samples,rate:24000});
  }
  terminate(){this.terminated=true}
}
class ClockAudio extends AudioContext {
  createBuffer(channels,size,rate){return {duration:size/rate,copyToChannel(samples){this.value=samples[0]}}}
  createBufferSource(){
    return {connect(){},disconnect(){},stop(){this.stopped=true},start(at){this.at=at;starts.push(this)}};
  }
}
const sim={...env,Worker:Lane,AudioContext:ClockAudio,Date:{now:()=>clock},
  navigator:{hardwareConcurrency:8,deviceMemory:8},caches:{},state:{voice:'kokoro:af_heart',speed:1,player:'slow'},
  voiceQueue:['One','Two','Three','Four','Five'],voiceStarts:[0,3,6,11,15],
  setTimeout(fn,ms){timeouts.set(++serialTest,{fn,ms});return serialTest},
  clearTimeout(id){timeouts.delete(id)},playbackActive:true,playbackPaused:false,
  voiceStalled(){throw Error('Unexpected stall')},voiceOptions:()=>''};
sim.window=sim;
vm.runInNewContext(kokoroSource,sim);
const playback=sim.echoKokoro;
playback.begin();
clock=950;
workers[0].audio(.1);await flush();
assert.equal(starts.length,0);
assert.match(playback.label(),/Preparing/);
assert.equal(workers[1].jobs[0].cacheOnly,true);
workers[1].send({ready:true});
assert.equal(workers[0].jobs.at(-1).text,'Two');
assert.equal(workers[1].jobs.at(-1).text,'Three');
workers[1].audio(.3);await flush();
assert.equal(starts.length,0,'Do not play passage three before passage two');
workers[0].audio(.2);await flush();
assert.deepEqual(starts.map(n=>Math.round(n.buffer.value*10)),[1,2,3]);
assert.deepEqual(starts.map(n=>n.at),[0,1,2]);
workers[1].send({error:'helper stopped'});
workers[0].audio(.5);await flush();
assert.equal(workers[0].jobs.at(-1).text,'Four');
workers[0].audio(.4);await flush();
assert.deepEqual(starts.map(n=>Math.round(n.buffer.value*10)),[1,2,3,4,5]);
sim.playbackGeneration++;
playback.stop();
assert.ok(starts.every(n=>n.stopped));
sim.voiceQueue=['Slow start','Still working'];
playback.begin();
clock+=1300;
workers[0].audio(.6);await flush();
assert.equal(starts.length,5);
assert.ok(![...timeouts.values()].some(t=>t.ms===4000 || t.ms===10000));
assert.match(playback.label(),/1 of 2 passages/);
workers[0].audio(.7);await flush();
assert.equal(starts.length,7);
starts.at(-1).onended();
assert.equal(starts.length,7,'The ready passages should start automatically');
sim.playbackGeneration++;
playback.stop();
sim.voiceQueue=['Cancel','Before playback'];
playback.begin();clock+=900;
workers[0].audio(.8);await flush();
assert.match(playback.label(),/1 of 2 passages/);
sim.playbackGeneration++;
playback.stop();
assert.equal(starts.length,7);
const padded=new Float32Array(24000);
padded.fill(.2,4800,19200);
const helpers={};
vm.runInNewContext(kokoroSource.slice(kokoroSource.indexOf('  function trimPadding'),kokoroSource.indexOf('  function schedule')),helpers);
assert.equal(helpers.trimPadding({samples:padded,rate:24000}).samples.length,16560);
console.log('Adaptive buffering, parallel generation order, helper failure recovery, cancellation and silence trimming passed.');

const sampleSource=fs.readFileSync('web-app/reader-samples.js','utf8');
const bookEnv={};
vm.runInNewContext(appSource.slice(appSource.indexOf('function speechChunks'),appSource.indexOf('function canUseGoogleVoice')),bookEnv);
vm.runInNewContext(sampleSource.match(/var quietText =[\s\S]*?\.join\([^)]*\)/)[0],bookEnv);
sim.speechChunks=bookEnv.speechChunks;
const book={text:bookEnv.quietText};
sim.state.player='quiet';
sim.voiceQueue=playback.chunksFrom(book,book.text,0);
const tap=book.text.indexOf('ordinary Tuesday');
const fromWord=playback.chunksFrom(book,book.text,tap);
assert.equal(fromWord.join(''),book.text.slice(tap));
assert.deepEqual(fromWord.slice(1),sim.voiceQueue.slice(1-fromWord.length));
sim.voiceStarts=[];
let cursor=0;
for(const chunk of sim.voiceQueue){sim.voiceStarts.push(cursor);cursor+=chunk.length;}
const oldStarts=starts.length;
playback.begin();
playback.prepareAll();
let processed=0;
while(starts.length===oldStarts && processed<sim.voiceQueue.length){
  clock+=2200;
  workers.at(-1).audio(.4);
  await flush();
  processed++;
}
assert.equal(processed,sim.voiceQueue.length);
assert.equal(starts.length-oldStarts,sim.voiceQueue.length);
const clips=starts.slice(oldStarts);
for(let i=1;i<clips.length;i++){
  const interval=clips[i].at-clips[i-1].at;
  assert.ok(interval>=1 && interval<1.37,'No unscheduled gaps');
}
for(const clip of clips)clip.onended();
const jobs=workers.at(-1).jobs.length;
playback.begin();
for(let i=0;i<clips.length;i++)starts[oldStarts+clips.length+i].onended();
assert.equal(workers.at(-1).jobs.length,jobs);
sim.playbackGeneration++;playback.stop();
console.log('Full preparation with synthetic audio, replay and tap offsets passed for',processed,'A Quiet Mind passages.');

// With a warm CPU running at half listening speed, starting after two
// clips would underrun. Automatically prepare a bounded short selection.
const slow={...sim,navigator:{hardwareConcurrency:2,deviceMemory:2},state:{...sim.state,player:'half-speed'},
  voiceQueue:['A','B','C','D','E','F'],voiceStarts:[0,1,2,3,4,5]};
slow.window=slow;
vm.runInNewContext(kokoroSource,slow);
const first=starts.length;
slow.echoKokoro.begin();
for(let i=0;i<6;i++){
  clock+=2000;
  ctx.currentTime+=2;
  workers.at(-1).audio(.1);
  await flush();
  if(i<5)assert.equal(starts.length,first,'Hold a slow short book until consecutive audio is ready');
}
assert.deepEqual(starts.slice(first).map(n=>n.at),[12,13,14,15,16,17]);
slow.echoKokoro.stop();

// Use the real codec and fresh reader instances over a shared disk cache.
const disk=new Map();
const store={
  async match(key){return disk.get(key)?.clone()},
  async put(key,value){disk.set(key,value)}
};
function player(texts){
  const p={...sim,Response,caches:{open:async()=>store},currentUser:{id:77},
    state:{...sim.state,player:'cached'},voiceQueue:texts,voiceStarts:texts.map((_,i)=>i*3)};
  p.window=p;
  vm.runInNewContext(fs.readFileSync('web-app/reader-audio-codec.js','utf8'),p);
  vm.runInNewContext(kokoroSource,p);
  return p;
}
async function until(check){
  for(let i=0;i<100;i++){if(check())return;await flush()}
  assert.ok(check(),'Expected playback task to finish');
}
const p=player(['aaa','bbb','ccc']);
const startCount=starts.length,workerCount=workers.length;
p.echoKokoro.begin();
await until(()=>workers.length===workerCount+1);
const primary=workers[workerCount];
primary.send({generating:true});
const secondary=workers[workerCount+1];
assert.ok(secondary.jobs[0].cacheOnly);
secondary.send({ready:true});
await until(()=>secondary.jobs.length===2);
assert.equal(secondary.jobs.at(-1).text,'bbb');
secondary.audio(.2);
await flush();
assert.equal(starts.length,startCount);
primary.audio(.1);
await until(()=>disk.size===2);
const lane=[primary,secondary].find(w=>w.jobs.at(-1).text==='ccc');
lane.audio(.3);
await until(()=>disk.size===3 && starts.length===startCount+3);
p.echoKokoro.stop();
const fresh=player(['aaa','bbb','ccc']);
const afterWorkers=workers.length;
fresh.echoKokoro.begin();
await until(()=>starts.length===startCount+6);
assert.equal(workers.length,afterWorkers,'Both synthesis lanes must persist clips for replay');
assert.deepEqual(starts.slice(-3).map(n=>n.at),[0,1,2]);
fresh.echoKokoro.stop();

// Seek away while the generator is occupied. Saved audio must start
// without waiting for the stale job or sending it to the helper.
const seek=player(['new']);
seek.echoKokoro.begin();
await until(()=>workers.length===afterWorkers+1);
const stale=workers.at(-1);
stale.send({generating:true});
seek.playbackGeneration++;
seek.echoKokoro.stop();
seek.voiceQueue=['aaa'];
seek.echoKokoro.begin();
await until(()=>starts.length===startCount+7);
assert.equal(stale.jobs.length,1);
stale.audio(.4);
await flush();
assert.equal(disk.size,3);
seek.echoKokoro.stop();
console.log('Slow automatic preparation, persistent helper clips, fresh replay and cached seek during synthesis passed.');

// Do not synthesize twice when the reader catches an active download.
const overlap=player(['new']);
const countBefore=workers.length;
const downloading=overlap.echoKokoro.synthesize({bookId:'cached',text:'new',offset:0,voice:overlap.state.voice,speed:1});
await until(()=>workers.length===countBefore+1);
const downloader=workers.at(-1);
const scheduled=starts.length;
overlap.echoKokoro.begin();
await flush();
downloader.audio(.2);
await downloading;
await until(()=>starts.length===scheduled+1);
assert.equal(downloader.jobs.length,1);
overlap.echoKokoro.stop();
console.log('Playback and a simultaneous download shared one generation.');

// Verify narration text fixes (2000-2009 years and common abbreviations) and clipping protection.
const cleanPlayer = player(['In 2000 vs. 2005, and 2026, etc.']);
const sentBeforeClean = workers.length;
cleanPlayer.echoKokoro.begin();
await until(() => workers.length === sentBeforeClean + 1);
const cleanWorker = workers.at(-1);
assert.equal(cleanWorker.jobs[0].text, 'In two thousand versus two thousand five, and twenty 26, etcetera');
cleanWorker.audio(0.1);
await flush();
cleanPlayer.echoKokoro.stop();
console.log('Spoken text fixes for 2000-2009 years and vs./etc. passed.');

// Verify Phase 8 text preprocessing & Phase 3 cross-voice loudness gains.
assert.equal(cleanPlayer.echoKokoro.spokenText('Chapter IV — $25.50 at St. Jude, No. 3, £10, €5.25.'), 'Chapter 4, 25 dollars and 50 cents at Saint Jude, Number 3, 10 pounds, 5 euros and 25 cents.');
assert.equal(cleanPlayer.echoKokoro.spokenText('I think approx. 2 lbs, dept. A, Jr.'), 'I think approximately 2 lbs, department A, Junior');
assert.ok(cleanPlayer.echoKokoro.voiceGains.am_adam < cleanPlayer.echoKokoro.voiceGains.am_michael, 'Loudness gain balances Adam vs Michael');
console.log('Phase 3 loudness gains and Phase 8 preprocessing tests passed.');
