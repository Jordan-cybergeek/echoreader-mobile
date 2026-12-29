// This factory is also serialized into the existing Kokoro worker. Keep it self-contained.
// Only the selected voice downloads its style. No text is sent to asset hosts.
function echoLanguageEngine() {
  const voices = {
    em_alex: ["es","Spanish","Álex","27809e9eafdcbcfff90a3016c697568676531de2a2c39cee29c96c7bd6b83e95"],
    hf_alpha: ["hi","Hindi","Alpha","040be6a4425411cc01fda5fd06693c76bfa78572632852bc8cda9c99232ffb56"],
    pf_dora: ["pt-br","Brazilian Portuguese","Dora","3da7b5b2d91847ebf5646f57631af6ececae3c29a89cd300f06edf9aa6cfe9ee"],
    pm_alex: ["pt-br","Brazilian Portuguese","Alex","0175c753f59c54e7fd5a995bedef0c5ff2fb67e0043dd3dcb2ae74ec2acbeb2a"],
    pm_santa: ["pt-br","Brazilian Portuguese","Santa","8b012db3185778afe2e45a62cbad69db73021774fe68dda634bcc748a982eede"],
    if_sara: ["it","Italian","Sara","409b69248798fcdc2542330c76953d230710f19b057e59cb82fdc3c4cf71265c"],
    ef_dora: ['es','Spanish','Dora','f66ec66bd295acb18372e37008533a9a3228483ccd294e7538d5d9294ac9a532'],
    ff_siwis: ['fr-fr','French','Siwis','a35f5675ad08948e326ae75fd0ea16ba5d0042e4f76b5f3d1df77d0a48c54861']
  };
  const version='kokoro-82m-v1-q8/espeak-ng-1.0.2/ipa1';
  const cdn='https://cdn.jsdelivr.net/npm/';
  const ort=cdn+'@huggingface/transformers@3.5.1/dist/ort-wasm-simd-threaded.jsep.';
  const prefix=cdn+'espeak-ng@1.0.2/dist/espeak-ng.';
  const runtime=[
    [cdn+'kokoro-js@1.2.1/dist/kokoro.web.js','6067712fe4c43cdb36c762f860a5ab8d96ea1d9c8882466438eb9f3d0d20be8f'],
    [ort+'mjs','08fb86ec433c78bfb032c5d84a68b8e8e5a8d81268fa39e24314179a5767a5b9'],
    [ort+'wasm','c46655e8a94afc45338d4cb2b840475f88e5012d524509916e505079c00bfa39']
  ];
  const speech=[
    [prefix+'js','406c6655a6cacf34d84fc69dc4478c81b71518809080ce2d05df1b706d76429d'],
    [prefix+'wasm','10d24bb7e4124e983aa9cd8cd96c52c8ea4b607d81956ec70846684e2827d532']
  ];
  async function asset([url,digest],store='echo-kokoro-tools-v1'){
    const cache=await caches.open(store);
    const hit=await cache.match(url);
    const response=hit || await fetch(url,{credentials:'omit'});
    if(!response.ok)throw Error('Could not download language assets');
    const data=await response.arrayBuffer();
    const sha=await crypto.subtle.digest('SHA-256',data);
    if(Array.from(new Uint8Array(sha),x=>x.toString(16).padStart(2,'0')).join('')!==digest){
      if(hit)await cache.delete(url);
      throw Error('Language asset verification failed. Retry while online.');
    }
    if(!hit)await cache.put(url,new Response(data));
    return data;
  }
  const load=spec=>Promise.all(spec.map(file=>asset(file)));
  const blob=(bytes,type='application/javascript')=>URL.createObjectURL(new Blob([bytes],{type}));
  async function moduleFrom(bytes){
    const url=blob(bytes);
    try{return await import(url);}finally{URL.revokeObjectURL(url);}
  }
  let loaded,cli;
  async function init(){
    const [js,mjs,wasm]=await load(runtime);
    const api=await moduleFrom(js);
    api.env.wasmPaths={mjs:blob(mjs),wasm:blob(wasm,'application/wasm')};
    return api;
  }
  function library(){return loaded ||= init();}
  async function phonemes(text,lang){
    if(!cli){
      const [js,wasmBinary]=await load(speech);
      cli={create:(await moduleFrom(js)).default,wasmBinary};
    }
    // Pass input as data after "--". Preserve sentence marks outside eSpeak.
    const fragments=text.normalize('NFC').replace(/\u00ad/g,'').split(/([,;:!?.…।]+|\n+)/u);
    const result=[];
    for(const part of fragments){
      if(!part.trim()){if(part.includes('\n'))result.push(' ');continue;}
      if(/^[,;:!?.…।]+$/u.test(part)){result.push(part.replaceAll('।','.'));continue;}
      const engine=await cli.create({wasmBinary:cli.wasmBinary,arguments:['-q','--phonout=ipa','--ipa=3','-v',lang,'--',part.trim()]});
      const phones=engine.FS.readFile('ipa',{encoding:'utf8'}).trim()
        .replace(/\([a-z-]+\)/gi,'').replace(/[\r\n]+/g,' ')
        .replace(/[^\s]\u200d[^\s]/gu,pair=>({
          'aɪ':'I','aʊ':'W','dz':'ʣ','dʒ':'ʤ','eɪ':'A','oʊ':'O','əʊ':'Q','ss':'S','ts':'ʦ','tʃ':'ʧ','ɔɪ':'Y'
        })[pair.replace('\u200d','')] || pair)
        .replace(/[\u200d-]/g,'');
      if(phones)result.push(' '+phones);
    }
    return result.join('').trim().replace(/\s+/g,' ');
  }
  const installed=new Set();
  async function generate(model,{voice,text,speed}){
    const [lang,,,digest]=voices[voice];
    if(!installed.has(voice)){
      const url='https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/voices/'+voice+'.bin';
      await asset([url,digest],'kokoro-voices');
      installed.add(voice);
    }
    const ipa=await phonemes(text,lang);
    if(!ipa)throw Error('No pronounceable text');
    async function render(input){
      const ids=model.tokenizer(input,{truncation:false}).input_ids;
      if(ids.dims.at(-1)<=2)throw Error('Unsupported characters');
      if(ids.dims.at(-1)<=511)return (await model.generate_from_ids(ids,{voice,speed})).audio;
      const half=Math.floor(input.length/2);
      const gap=input.lastIndexOf(' ',half);
      const at=gap>half/2?gap:half;
      const left=await render(input.slice(0,at).trim()),right=await render(input.slice(at).trim());
      const joined=new Float32Array(left.length+right.length);
      joined.set(left);joined.set(right,left.length);
      return joined;
    }
    return {audio:await render(ipa),sampling_rate:24000};
  }
  return {voices,version,library,generate,phonemes};
}
