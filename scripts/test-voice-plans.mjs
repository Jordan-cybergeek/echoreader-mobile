import fs from 'node:fs';
import assert from 'node:assert/strict';
import vm from 'node:vm';
const read = name => fs.readFileSync('web-app/'+name+'.js','utf8');
const app = read('app'), ai = read('ai');
let calls=0, device=[], timeout;
const env = {
  currentUser:null, state:{voice:'kokoro:af_heart'}, playbackGeneration:1, playbackPaused:false,
  voiceQueue:['First line'], voiceIndex:0, voiceLastEvent:0,
  voiceOptions:()=>'<option selected>Local</option>', speakVoiceAt:i=>device.push(i),
  AbortController, setTimeout:fn=>{timeout=fn},clearTimeout(){},
  fetch:(_,options)=>{calls++;return new Promise((_,reject)=>options.signal.addEventListener('abort',()=>reject(Error('Timeout'))))},
  document:{addEventListener(){}}
};
env.window=env;
vm.runInNewContext(app.slice(app.indexOf('function canUseGoogleVoice'),app.indexOf('function voiceOptions()')),env);
assert.equal(env.state.voice,'');
vm.runInNewContext('(function(){'+ai.slice(ai.indexOf('var CLOUD_PREFIX'),ai.indexOf('var style = document.createElement'))+'})();',env);
const cloud='cloud:en-US-Chirp3-HD-Charon';
for(const user of [null,{id:2,echo_plus:false},{id:2,echo_plus:'false'}]){
  env.currentUser=user;
  env.state.voice=cloud;
  assert.doesNotMatch(env.voiceOptions(),/cloud:/);
  env.speakVoiceAt(0);
  env.normalizeReadingVoice();
  assert.equal(env.state.voice,'');
}
assert.equal(calls,0);
for(const user of [{id:2,echo_plus:true},{id:3,echo_pro_plus:true}]){
  env.currentUser=user;
  env.state.voice='';
  const options=env.voiceOptions();
  assert.ok(options.includes(cloud)&&options.indexOf('Local')<options.indexOf(cloud));
  env.state.voice=cloud;
  assert.ok(env.voiceOptions().includes(cloud+'" selected'));
  assert.equal(env.voiceOptions().match(/ selected/g).length,1);
}
env.speakVoiceAt(0);
assert.equal(calls,1);
timeout();
await new Promise(resolve=>setImmediate(resolve));
assert.deepEqual(device,[0,0,0,0]);
console.log('Voice plan checks passed, including timeout fallback at the same passage.');
