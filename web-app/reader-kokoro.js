// Optional on-device English narration. Only load the model after consent.
(function () {
  const voices = new Map([['kokoro:af_heart','Heart'], ['kokoro:am_michael','Michael']]);
  const selected = () => voices.get(state.voice);
  const options = window.voiceOptions;
  window.voiceOptions = function () {
    const html = options();
    const list = Array.from(voices, ([id,name]) =>
      '<option value="'+id+'"'+(state.voice===id?' selected':'')+'>Kokoro · '+name+' (US English)</option>').join('');
    // Preserve the existing default selection, including browsers without device voices.
    return (selected() ? html.replace(/ selected/g,'') : html) + '<optgroup label="Experimental: Kokoro AI · On device">'+list+'</optgroup>';
  };

  let approved = false, hint = '';
  function allow() {
    if (!selected() || approved) return true;
    approved = window.confirm('Try experimental Kokoro English narration on this device? The first play downloads a 92 MB model plus voice and runtime files. Use Wi-Fi if possible. Your book text stays on the device for narration. You can switch back to a device voice at any time.');
    return approved;
  }

  function synthesisWorker() {
    let model;
    self.onmessage = async ({data}) => {
      try {
        if (!model) {
          const {KokoroTTS} = await import('https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/+esm');
          postMessage({initializing:true});
          const options = {
            dtype:'q8',
            progress_callback: item => {
              if (item.file?.endsWith('.onnx') && item.status==='progress' && item.loaded>0)
                postMessage({loaded:item.loaded, progress:item.total ? Math.min(100, Math.floor(item.loaded/item.total*100)) : -1});
            }
          };
          model = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', {...options, device:'wasm'});
          postMessage({backend:'wasm', fallback:false});
        }
        if(data.warm){postMessage({ready:true});return;}
        postMessage({generating:true});
        const wav = await model.generate(data.text, {voice:data.voice, speed:data.speed});
        const samples = wav.audio.slice();
        postMessage({samples,rate:wav.sampling_rate || 24000},[samples.buffer]);
      } catch (error) { postMessage({error:String(error.message || error)}); }
    };
  }
  let worker, context, source, pending, tick, busyText='', idle;
  const waiting = () => Boolean(selected() && busyText && playbackActive);
  function message(text) {
    const changed = Boolean(busyText)!==Boolean(text);
    busyText = text;
    if(changed && typeof renderPlayer==='function') renderPlayer();
    const el = document.querySelector('#player .player-author');
    if (el && selected()) el.textContent = text || 'Kokoro · '+selected();
    refreshReaderTransport();
  }
  function syncStatus() {
    const status = document.querySelector('[data-voice-status]');
    if (!status) return;
    const same = status.dataset.voiceStatus === state.player;
    const panel = status.closest('.voice-wait');
    if (panel) panel.hidden = !(same && selected() && (playbackActive ? busyText : playbackPaused && hint));
    status.textContent = same && selected() ? (playbackActive ? busyText : playbackPaused ? hint : '') : '';
  }
  function switchToEnglishDeviceVoice(reason) {
    const id = state.player;
    const voice = typeof voiceFor === 'function' ? voiceFor() : null;
    if ((reason && playbackPaused) || !selected() || !id || !voice || !/^en(?:[-_]|$)/i.test(voice.lang || '') ||
        (!nativeVoice() && (!window.speechSynthesis || typeof SpeechSynthesisUtterance !== 'function'))) return false;
    const at = Number.isFinite(state.playerCharacter) ? state.playerCharacter : 0;
    stop();
    dispose();
    state.voice = voice.voiceURI;
    state.experimentalVoiceOptIn = false;
    document.querySelectorAll('#reader-voice,#voice-setting').forEach(el => {
      el.innerHTML = voiceOptions();
      el.value = state.voice;
    });
    if (typeof save === 'function') save();
    playFromCharacter(id, at);
    if (reason) notify(reason + ' Switched to English device voice (' + voice.name + ').');
    return true;
  }
  if (typeof document.addEventListener === 'function') document.addEventListener('click', event => {
    const fallback = event.target.closest('[data-use-device]');
    if (!fallback || !selected()) return;
    const id = fallback.parentElement.querySelector('[data-voice-status]').dataset.voiceStatus;
    if (id !== state.player) return;
    if (!switchToEnglishDeviceVoice()) fallback.textContent='No English device voice available';
  });
  function dispose() {
    clearTimeout(idle);
    worker?.terminate();
    worker = null;
    if (pending) { clearTimeout(pending.timer); clearTimeout(pending.noticeTimer); pending.done(); pending.reject(Error('Cancelled')); pending = null; }
  }
  function stop() {
    clearInterval(tick);
    session=null;
    for(const {node} of queue.splice(0)){
      node.onended=null;
      node.stop();
      node.disconnect();
    }
    source=null;
    if (pending) {
      // Interrupt work without discarding an already initialised model.
      if (!pending.generating && !pending.warm) dispose();
      else pending.abandoned=true;
    }

    busyText='';hint='';
    clearTimeout(idle);
    idle=setTimeout(dispose,300000);
  }
  function fail(gen, error) {
    if (gen!==playbackGeneration) return;
    console.warn('Kokoro unavailable',error?.stage || 'audio',error?.message || error?.name);
    stop();
    dispose();
    const reason=error?.stage || 'Audio playback';
    const failure=error?.timedOut?' timed out after 90 seconds.':' failed'+(error?.message?': '+error.message+'.':'.');
    hint='Kokoro '+reason.toLowerCase()+failure+' Tap Resume to retry Kokoro or use a device voice.';
    voiceStalled();
    notify(hint);
  }
  // A slow connection must not spend the time reserved for synthesis.
  function watch(job, stage) {
    clearTimeout(job.timer);
    job.stage=stage;
    job.timer=setTimeout(()=>{
      if (job!==pending) return;
      pending=null;
      job.done();
      dispose();
      job.reject(Object.assign(Error('Voice timeout'),{stage,timedOut:true}));
    },90000);
  }
  function reportSlowGeneration(job) {
    if (pending!==job || job.abandoned || !session || playbackPaused) return;
    if (source) {
      job.noticeTimer=setTimeout(()=>reportSlowGeneration(job),3000);
      return;
    }
    message('Kokoro is still generating audio. It will play when ready.');
  }
  function generate(index) {
    clearTimeout(idle);
    if (pending?.abandoned || pending?.warm) {
      const generation = playbackGeneration;
      return pending.completed.then(() => {
        if (generation !== playbackGeneration) throw Error('Cancelled');
        return generate(index);
      });
    }
    return new Promise((resolve,reject)=>{
      if (!worker) {
        const url=URL.createObjectURL(new Blob(['('+synthesisWorker.toString()+')()'],{type:'text/javascript'}));
        try { worker=new Worker(url); } finally { URL.revokeObjectURL(url); }
        const instance=worker;
        const finish = data => {
          if (instance!==worker || !pending) return;
          if (data.initializing) {
            watch(pending,'Voice model setup');
            return;
          }
          if (data.backend) {
            if (!pending.warm) message(data.backend === 'webgpu' ? 'Kokoro using GPU…' : data.fallback ? 'GPU unavailable; using CPU…' : 'Kokoro using CPU…');
            return;
          }
          if (typeof data.progress==='number') {
            if (data.loaded > (pending.loaded || 0)) {
              pending.loaded=data.loaded;
              watch(pending,data.progress===100?'Kokoro startup':'Voice model download');
            }
            const label = data.progress < 0 ? 'Downloading voice model…' : data.progress >= 100 ? 'Starting Kokoro…' : 'Downloading voice model · '+data.progress+'%';
            if ((!pending.warm || (session && !source)) && label !== busyText) message(label);
            return;
          }
          if (data.generating) {
            pending.generating=true;
            watch(pending,'Speech generation');
            const generating=pending;
            pending.noticeTimer=setTimeout(()=>reportSlowGeneration(generating),12000);
            if (!source && !pending.abandoned) message('Preparing narration…');
            return;
          }
          const job=pending;
          clearTimeout(job.timer);
          clearTimeout(job.noticeTimer);
          pending=null;
          job.done();
          if (job.warm && data.ready) job.resolve();
          else if (data.error || !data.samples?.length) {
            const detail=typeof data.error==='string'?data.error:data.error?'Kokoro worker failed':'Kokoro returned no audio';
            job.reject(Object.assign(Error(detail),{stage:job.stage}));
          }
          else job.resolve(data);
        };
        worker.onmessage=e=>finish(e.data);
        worker.onerror=event=>finish({error:event.message || 'Kokoro worker failed'});
      }
      let done;
      const completed = new Promise(resolveDone=>{done=resolveDone});
      pending={resolve,reject,done,completed,warm:index===-1};
      watch(pending,'Kokoro loading');
      worker.postMessage(index===-1 ? {warm:true} : {text:voiceQueue[index],voice:state.voice.slice(7),speed:Number(state.speed)||1});
    });
  }
  // Start model setup when a reader explicitly selects and approves Kokoro.
  if(typeof document.addEventListener==='function')document.addEventListener('change',event=>{
    if(!['reader-voice','voice-setting'].includes(event.target.id) || !approved || !selected() || worker || session)return;
    generate(-1).then(()=>{
      if(!session){clearTimeout(idle);idle=setTimeout(dispose,300000);}
    }).catch(()=>{if(!session && !pending)dispose();});
  });
  // Keep one generator busy, but schedule audio independently on the audio clock.
  const queue=[];
  const recent=new Map();
  let bytes=0, session=null;
  function remember(key,data){
    const size=data.samples.byteLength;
    if(size>24*1024*1024)return;
    while(bytes+size>24*1024*1024){
      const oldest=recent.keys().next().value;
      bytes-=recent.get(oldest).samples.byteLength;
      recent.delete(oldest);
    }
    recent.set(key,data);
    bytes+=size;
  }
  function activate(item){
    const {index,node,at}=item;
    voiceIndex=index;
    source=node;
    const chunk=voiceQueue[index],offset=voiceStarts[index];
    let lastTime=context.currentTime,stalledTicks=0,started=false;
    if(busyText)message('Starting audio…');
    tick=setInterval(()=>{
      if(queue[0]!==item || playbackPaused)return;
      if(context.currentTime<=lastTime){
        if(++stalledTicks>=25){
          stalledTicks=0;
          hint='Audio did not start. Tap Resume or select a device voice.';
          pausePlayback();
          notify(hint);
        }
        return;
      }
      lastTime=context.currentTime;
      stalledTicks=0;
      if(!started){
        started=true;
        if(busyText)message('');
        beginNarrationChunk(index,'cloud');
      }
      const fraction=Math.max(0,Math.min(1,(context.currentTime-at)/node.buffer.duration));
      publishNarrationPosition(offset+Math.floor(chunk.length*fraction),'cloud-audio');
    },180);
  }
  function schedule(run,index,data){
    const buffer=context.createBuffer(1,data.samples.length,data.rate);
    buffer.copyToChannel(data.samples,0);
    const node=context.createBufferSource();
    node.buffer=buffer;
    node.connect(context.destination);
    const at=Math.max(context.currentTime,run.end);
    const item={index,node,at};
    run.end=at+buffer.duration;
    node.onended=()=>{
      if(run!==session || run.gen!==playbackGeneration || queue[0]!==item)return;
      clearInterval(tick);
      queue.shift();
      node.disconnect();
      source=null;
      publishNarrationPosition(voiceStarts[index]+voiceQueue[index].length,'chunk-end');
      if(queue.length)activate(queue[0]);
      else if(index+1===voiceQueue.length){stop();finishPlayback();return;}
      else if(run.error){fail(run.gen,run.error);return;}
      else message('Preparing next passage…');
      fill(run);
    };
    node.start(at);
    queue.push(item);
    if(queue.length===1)activate(item);
  }
  async function fill(run){
    if(run.busy || run.error || run!==session)return;
    run.busy=true;
    try{
      while(run===session && run.gen===playbackGeneration && queue.length<5 && run.index<voiceQueue.length){
        const index=run.index++;
        const key=JSON.stringify([typeof currentUser==='undefined'?null:currentUser?.id,state.player,state.voice,state.speed,voiceQueue[index]]);
        let data=recent.get(key);
        if(!data){
          data=await generate(index);
          if(run!==session || run.gen!==playbackGeneration)return;
          remember(key,data);
        }
        schedule(run,index,data);
      }
    }catch(error){
      if(run!==session || run.gen!==playbackGeneration)return;
      // Finish buffered audio before reporting a failed future passage.
      if(queue.length)run.error=error;
      else fail(run.gen,error);
    }finally{run.busy=false;}
  }
  function begin(){
    const gen=playbackGeneration;
    try{
      context ||= new AudioContext();
      const run=session={gen,index:0,end:context.currentTime};
      context.resume().catch(e=>{if(run===session)fail(gen,e);});
      message('Loading Kokoro…');
      fill(run);
    }catch(e){queueMicrotask(()=>fail(gen,e));}
  }
  function resume() {
    if (!selected() || !context || !source) return false;
    const gen=playbackGeneration;
    hint='';
    context.resume().catch(e=>fail(gen,e));
    return true;
  }
  window.echoKokoro={selected,waiting,syncStatus,allow,begin,stop,resume,
    pause:()=>{if(selected() && context) context.suspend().catch(()=>{});},
    label:()=>busyText || 'Kokoro · '+selected()};
})();
