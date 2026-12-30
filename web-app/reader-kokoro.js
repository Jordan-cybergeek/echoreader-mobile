// Optional on-device narration. Only load the model after consent.
(function () {
  const voices = new Map([
    ['kokoro:af_heart','Heart'], ['kokoro:af_bella','Bella'], ['kokoro:af_nicole','Nicole'],
    ['kokoro:af_sarah','Sarah'], ['kokoro:af_sky','Sky'], ['kokoro:am_adam','Adam'],
    ['kokoro:am_echo','Echo'], ['kokoro:am_michael','Michael'],
    ['kokoro:bf_emma','Emma'], ['kokoro:bf_alice','Alice'], ['kokoro:bf_lily','Lily'],
    ['kokoro:bm_daniel','Daniel'], ['kokoro:bm_george','George'], ['kokoro:bm_lewis','Lewis']
  ]);
  const intl=typeof echoLanguageEngine==='function'?echoLanguageEngine():null;
  const details=voice=>intl?.voices[String(voice).slice(7)];
  for(const [id,[,,name]] of Object.entries(intl?.voices||{}))voices.set('kokoro:'+id,name);
  const piperInfo=voice=>(window.echoPiperArabic?.voices&&window.echoPiperArabic.voices[String(voice||'')])||null;
  const isPiper=voice=>Boolean(piperInfo(voice));
  const brand=()=>isPiper(state.voice)?'Piper':'Kokoro';
  const rawVoice=voice=>{const v=String(voice||'');return v.startsWith('piper:')?v:v.slice(7);};
  const spokenFor=(text,voice)=>isPiper(voice)?(String(text||'').normalize('NFC').replace(/[\u00ad\u200b\ufeff]/g,'').replace(/\s+/gu,' ').trim()||String(text||'')):details(voice)?text.normalize('NFC').replace(/\u00ad/g,''):spokenText(text);
  const selected = () => voices.get(state.voice) || (isPiper(state.voice)?piperInfo(state.voice).name:undefined);
  const options = window.voiceOptions;
  window.voiceOptions = function () {
    const html = options();
    const list = Array.from(voices, ([id,name]) =>
      '<option value="'+id+'"'+(state.voice===id?' selected':'')+'>Kokoro · '+name+' ('+(details(id)?.[1] || (id.startsWith('kokoro:b')?'UK':'US')+' English')+')</option>').join('');
    // Preserve the existing default selection, including browsers without device voices.
    return (selected() ? html.replace(/ selected/g,'') : html) + '<optgroup label="Experimental: Kokoro AI · On device">'+list+'</optgroup>';
  };

  let approved = false, hint = '';
  const cachedBooksByOwner = new Map();
  function cachedBooksSet(owner = ownerId()) {
    if (cachedBooksByOwner.has(owner)) return cachedBooksByOwner.get(owner);
    const set = new Set();
    try {
      const saved = JSON.parse(localStorage.getItem('echoreader-kokoro-cached-books-' + owner) || '[]');
      if (Array.isArray(saved)) saved.forEach(id => set.add(String(id)));
    } catch {}
    cachedBooksByOwner.set(owner, set);
    return set;
  }
  function markBookCached(bookId, owner = ownerId()) {
    if (bookId == null) return;
    const set = cachedBooksSet(owner);
    if (set.has(String(bookId))) return;
    set.add(String(bookId));
    try { localStorage.setItem('echoreader-kokoro-cached-books-' + owner, JSON.stringify([...set])); } catch {}
  }
  function allow(bookId) {
    if (isPiper(state.voice)) return window.echoPiperArabic ? window.echoPiperArabic.allow(state.voice) : false;
    if (!selected() || approved) return true;
    if (bookId != null && cachedBooksSet().has(String(bookId))) return true;
    approved = window.confirm('Try experimental Kokoro narration on this device? The first play downloads a 92 MB model plus voice and runtime files. Additional languages share a pronunciation pack (19 MB). Use Wi-Fi if possible. Your book text stays on the device for narration. You can switch back to a device voice at any time.');
    return approved;
  }

  // Measured gentle loudness gains (70% blend toward mean speech RMS 0.1048, clamped [0.75, 1.35])
  // so switching narrators avoids ~5 dB volume jumps without regenerating downloaded audio.
  const VOICE_GAINS = Object.freeze({
    af_bella: 1.052, af_heart: 1.089, af_nicole: 0.91, af_sarah: 0.952, af_sky: 1.159,
    am_adam: 0.81, am_echo: 1.013, am_michael: 1.222,
    bf_alice: 0.938, bf_emma: 0.941, bf_lily: 1.006,
    bm_daniel: 1.001, bm_george: 0.984, bm_lewis: 1.145
  });
  function romanToInt(str) {
    const map = { I: 1, V: 5, X: 10, L: 50, C: 100 };
    const s = str.toUpperCase();
    let total = 0;
    for (let i = 0; i < s.length; i++) {
      const cur = map[s[i]] || 0, next = map[s[i + 1]] || 0;
      total += cur < next ? -cur : cur;
    }
    return total > 0 ? total : str;
  }
  // Only the synthesizer sees this copy. Never edit the imported book or its offsets.
  function spokenText(raw){
    const text=raw
      .replace(/\u00ad[ \t]*\r?\n[ \t]*/g,'')
      .replace(/[\u00ad\u200b\ufeff]/g,'')
      .replace(/[ﬀﬁﬂﬃﬄ]/g,ch=>ch.normalize('NFKC'))
      .replace(/([a-z])-[ \t]*\r?\n[ \t]*(?=[a-z])/g,'$1-')
      .replace(/[“”]/g,'"').replace(/[‘’]/g,"'")
      .replace(/…/g,'...')
      .replace(/\s*[—–]\s*/g,', ')
      .replace(/^\s*(?:page\s*)?\d{1,4}\s*$/gim,' ')
      .replace(/[\u2022\u25a0\u25aa\u25cf]+/g,'')
      .replace(/\b(Chapter|Part|Book|Section|Act|Volume)\s+([IVXLC]{1,7})\b/gi,(_,kind,num)=>kind+' '+romanToInt(num))
      .replace(/\$([0-9]+(?:,[0-9]{3})*)(?:\.([0-9]{2}))?\b/g,(_,whole,cents)=>{
        const n=whole.replace(/,/g,'');
        const unit=n==='1'?'dollar':'dollars';
        return cents&&cents!=='00'?n+' '+unit+' and '+Number(cents)+' cents':n+' '+unit;
      })
      .replace(/£([0-9]+(?:,[0-9]{3})*)(?:\.([0-9]{2}))?\b/g,(_,whole,pence)=>{
        const n=whole.replace(/,/g,'');
        const unit=n==='1'?'pound':'pounds';
        return pence&&pence!=='00'?n+' '+unit+' and '+Number(pence)+' pence':n+' '+unit;
      })
      .replace(/€([0-9]+(?:,[0-9]{3})*)(?:\.([0-9]{2}))?\b/g,(_,whole,cents)=>{
        const n=whole.replace(/,/g,'');
        const unit=n==='1'?'euro':'euros';
        return cents&&cents!=='00'?n+' '+unit+' and '+Number(cents)+' cents':n+' '+unit;
      })
      .replace(/\b(\d{1,2})\/(\d{1,2})\/(\d{2,4})\b/g,'$1 $2 $3')
      .replace(/\b(\d)(st|nd|rd|th)\b/gi,'$1 $2')
      .replace(/\b2000\b/g,'two thousand')
      .replace(/\b200([1-9])\b/g,(_,d)=>'two thousand '+['one','two','three','four','five','six','seven','eight','nine'][d-1])
      .replace(/\b20([1-9]\d)\b/g,'twenty $1')
      .replace(/\b(Mr|Mrs|Ms|Dr|Prof)\.(?=\s+[A-Z])/g,(_,title)=>({
        Mr:'Mister',Mrs:'Missus',Ms:'Miz',Dr:'Doctor',Prof:'Professor'
      })[title])
      .replace(/\bSt\.(?=\s+[A-Z])/g,'Saint')
      .replace(/\bJr\.(?=\s|$|[,;])/g,'Junior')
      .replace(/\bSr\.(?=\s|$|[,;])/g,'Senior')
      .replace(/\bNo\.\s*(?=\d)/g,'Number ')
      .replace(/\bapprox\.(?=\s)/gi,'approximately')
      .replace(/\bdept\.(?=\s)/gi,'department')
      .replace(/\bvs\.(?=\s)/gi,'versus')
      .replace(/\betc\.(?=\s|$)/gi,'etcetera')
      .replace(/\be\.g\.(?=\s)/gi,'for example')
      .replace(/\bi\.e\.(?=\s)/gi,'that is')
      .replace(/\s+/gu,' ').trim();
    if (/^(?:chapter|part|section|book)\s+(?:\d+|[IVXLCDM]+|one|two|three|four|five|six|seven|eight|nine|ten)\b/i.test(text)
        && /\n\s*$/u.test(raw) && !/[.!?:…]$/u.test(text)) return text+'.';
    return text || raw;
  }
  function edgeSilence(data,reverse){
    const {samples,rate}=data;
    const limit=Math.min(samples.length,Math.ceil(rate*0.4));
    let i=0;
    while(i<limit && Math.abs(samples[reverse?samples.length-1-i:i])<0.003)i++;
    return i/rate;
  }
  function breath(text){
    if(/\n\s*\n/u.test(text))return 0.36;
    if(/^(?:chapter|part|section|book|prologue|epilogue)\b/i.test(text.trim()) && /\n\s*$/.test(text))return 0.3;
    if(/[.!?…]["'”’)\]]*\s*$/u.test(text))return 0.18;
    if(/[,;:—–]["'”’)\]]*\s*$/u.test(text))return 0.08;
    return 0;
  }

  function workerSource(){
    const piper=window.echoPiperArabic;
    const piperSource=piper&&typeof piper.engineSource==='string'?piper.engineSource:'null';
    const piperSpecs=piper&&piper.engineSpecs?JSON.stringify(piper.engineSpecs):'{}';
    return '('+synthesisWorker.toString()+')('+(intl?echoLanguageEngine.toString():'null')+','+piperSource+','+piperSpecs+')';
  }
  function synthesisWorker(factory, piperFactory, piperSpecs) {
    const languages=factory?.();
    const piper=piperFactory?piperFactory(piperSpecs||{}):null;
    let model;
    self.onmessage = async ({data}) => {
      try {
        if (piper && piper.handles(data.voice)) {
          if (data.warm) { await piper.load(data.voice); postMessage({ready:true}); return; }
          postMessage({generating:true});
          const wav = await piper.generate(data);
          const samples = wav.samples;
          postMessage({samples,rate:wav.rate},[samples.buffer]);
          return;
        }
        const foreign=languages?.voices[data.voice];
        if(foreign)await languages.library();
        if (!model) {
          if(data.cacheOnly){
            const fetchAsset=self.fetch.bind(self);
            self.fetch=async(input,options)=>{
              const url=String(input?.url || input);
              if(!/\.onnx(?:$|[?#])/i.test(url))return fetchAsset(input,options);
              const cached=await self.caches.match(url);
              if(!cached)throw Error('Model is not cached');
              return cached;
            };
          }
          const {KokoroTTS} = foreign ? await languages.library() : await import('https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/+esm');
          postMessage({initializing:true});
          const fileSizes = new Map();
          const options = {
            dtype:'q8',
            progress_callback: item => {
              if (item.file && item.total) fileSizes.set(item.file, item.total);
              let modelBytes = 0;
              for (const size of fileSizes.values()) modelBytes += size;
              if (item.file?.endsWith('.onnx') && item.status==='progress' && item.loaded>0)
                postMessage({loaded:item.loaded, modelBytes, progress:item.total ? Math.min(100, Math.floor(item.loaded/item.total*100)) : -1});
            }
          };
          // Kokoro's WebGPU output can be corrupt on some GPUs. WASM is slower but sounds correct.
          model = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', {...options, device:'wasm'});
          postMessage({backend:'wasm', fallback:false});
        }
        if(data.warm){postMessage({ready:true});return;}
        postMessage({generating:true});
        const wav = foreign ? await languages.generate(model,data) : await model.generate(data.text, {voice:data.voice, speed:data.speed});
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
    if (el && selected()) el.textContent = text || brand()+' · '+selected();
    refreshReaderTransport();
  }
  function syncStatus() {
    const status = document.querySelector('[data-voice-status]');
    const same = status?.dataset.voiceStatus === state.player;
    const all=status?.parentElement?.querySelector('[data-kokoro-all]');
    if(all)all.hidden=!(same && selected() && playbackActive && session?.canPrepare && !session.all && !queue.length);
    const clear=status?.parentElement?.querySelector('[data-kokoro-clear]');
    if(clear)clear.hidden=!(same && selected());
    const panel = status?.closest('.voice-wait');
    if (panel) panel.hidden = !(same && selected() && (playbackActive ? busyText : playbackPaused && hint));
    if(status)status.textContent = same && selected() ? (playbackActive ? busyText : playbackPaused ? hint : '') : '';
    if(previewPlayer && previewPlayer!==state.player){previewText='';previewPlayer=null;}
    const preview=document.querySelector('[data-kokoro-preview]');
    if(preview){
      preview.hidden=!selected() || playbackActive;
      preview.setAttribute('aria-busy',previewBusy?'true':'false');
    }
    const previewStatus=document.querySelector('[data-kokoro-preview-status]');
    if(previewStatus)previewStatus.textContent=previewLock ? previewText : (selected() && !playbackActive ? (previewText || 'Tap play on a voice to hear a short sample.') : '');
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
    const all=event.target.closest('[data-kokoro-all]');
    if(all){
      if(all.parentElement.querySelector('[data-voice-status]')?.dataset.voiceStatus===state.player)prepareAll();
      return;
    }
    const preview=event.target.closest('[data-kokoro-preview]');
    if(preview){
      if(selected() && !playbackActive)previewVoice();
      return;
    }
    const clear=event.target.closest('[data-kokoro-clear]');
    if(clear){
      if(clear.parentElement.querySelector('[data-voice-status]')?.dataset.voiceStatus===state.player)clearAudioCache();
      return;
    }
    const fallback = event.target.closest('[data-use-device]');
    if (!fallback || !selected()) return;
    const id = fallback.parentElement.querySelector('[data-voice-status]').dataset.voiceStatus;
    if (id !== state.player) return;
    if (!switchToEnglishDeviceVoice()) fallback.textContent='No English device voice available';
  });
  function dispose() {
    clearTimeout(idle);
    retireHelper();
    worker?.terminate();
    worker = null;
    if (pending) { clearTimeout(pending.timer); clearTimeout(pending.noticeTimer); pending.done(); pending.reject(Error('Cancelled')); pending = null; }
  }
  function stop() {
    clearInterval(tick);
    session=null;
    if(helperJob?.run)retireHelper();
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
    stopPreview();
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
    hint=brand()+' '+reason.toLowerCase()+failure+' Tap Resume to retry '+brand()+' or use a device voice.';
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
      clearTimeout(job.noticeTimer);
      job.done();
      worker?.terminate();
      worker=null;
      job.reject(Object.assign(Error('Voice timeout'),{stage,timedOut:true}));
    },90000);
  }
  function reportSlowGeneration(job) {
    if (pending!==job || job.abandoned || !session || playbackPaused || session.buffering) return;
    if (source) {
      job.noticeTimer=setTimeout(()=>reportSlowGeneration(job),3000);
      return;
    }
    message(brand()+' is still generating audio. It will play when ready.');
  }
  let previewContext=null, previewNode=null, previewSample=null, previewTimer=null, previewText='', previewBusy=false, previewPlayer=null, previewToken=0, previewLock=false;
  // Older shared caches have no reliable owner. Never read or remove them here.
  function ownerId(){
    const id=typeof currentUser==='undefined'?null:currentUser?.id;
    return id==null?'guest':'user-'+encodeURIComponent(String(id));
  }
  const cacheName=owner=>'echoreader-kokoro-audio-v4-'+owner;
  let storageEpoch=0;
  function audioKey(bookId,voice,speed,text,offset=0,quality=window.EchoAudioCodec?.getQuality()||64){
    const raw=spokenFor(text==null?'':text,voice);
    let hash=2166136261;
    for(let i=0;i<raw.length;i++){hash^=raw.charCodeAt(i);hash=Math.imul(hash,16777619)}
    const fields=[ownerId(),bookId,voice,Number(speed),quality,offset,raw.length,hash>>>0];
    if(details(voice))fields.push(details(voice)[0],intl.version);
    const identity=JSON.stringify(fields);
    return 'https://echoreader.local/kokoro-audio/v4/'+encodeURIComponent(identity);
  }
  async function verifiedClip(cache,key,response){
    try{
      const stored=response||await cache.match(key);
      if(!stored)return null;
      const voice=stored.headers.get('X-Echo-Voice');
      if(details(voice) && (stored.headers.get('X-Echo-Language')!==details(voice)[0] ||
        stored.headers.get('X-Echo-Model')!==intl.version))return null;
      const buffer=await stored.arrayBuffer();
      if(buffer.byteLength!==Number(stored.headers.get('X-Echo-Bytes')) || buffer.byteLength<17 || buffer.byteLength>24*1024*1024)return null;
      const header=new DataView(buffer);
      const count=header.getUint32(12,true);
      const kbps=Number(stored.headers.get('X-Echo-Kbps'));
      if(![32,64,96].includes(kbps) || header.getUint32(0,true)!==0x44415245 ||
         header.getUint8(5)!==kbps || header.getUint32(8,true)!==kbps*250 ||
         !count || 16+Math.ceil(count/2)!==buffer.byteLength)return null;
      const decoded=window.EchoAudioCodec.decode(buffer);
      if(!decoded || decoded.samples?.length!==count)return null;
      decoded.speed=Number(stored.headers.get('X-Echo-Speed'))||1;
      decoded.kbps=kbps;
      return decoded;
    }catch{return null;}
  }
  async function openAudio(owner){
    if(!window.caches?.open || !window.EchoAudioCodec)throw Error('Offline audio storage is unavailable on this device');
    return window.caches.open(cacheName(owner));
  }
  async function writeAudioCacheKey(cache,key,data,meta){
    if(!data?.samples?.length || data.samples.byteLength>24*1024*1024)throw Error('Invalid audio passage');
    const encoded=window.EchoAudioCodec.encode(data.samples,data.rate||24000,meta?.quality);
    const headers={
      'Content-Type':'application/octet-stream',
      'Content-Length':String(encoded.bytes),
      'X-Echo-Bytes':String(encoded.bytes),
      'X-Echo-Rate':String(encoded.rate),
      'X-Echo-Kbps':String(encoded.kbps),
      'X-Echo-Duration':String(encoded.seconds)
    };
    const info=meta||{};
    if(info.bookId!=null)headers['X-Echo-Book']=String(info.bookId);
    if(details(info.voice)){
      headers['X-Echo-Language']=details(info.voice)[0];
      headers['X-Echo-Model']=intl.version;
    }
    if(info.voice)headers['X-Echo-Voice']=String(info.voice);
    if(info.speed!=null)headers['X-Echo-Speed']=String(info.speed);
    if(Number.isFinite(info.chapterIndex))headers['X-Echo-Chapter']=String(info.chapterIndex);
    if(Number.isFinite(info.chunkIndex))headers['X-Echo-Chunk']=String(info.chunkIndex);
    await cache.put(key,new Response(encoded.buffer,{headers}));
    if(info.bookId!=null)markBookCached(info.bookId);
    return encoded;
  }
  async function clearAudioCache(){
    const owner=ownerId();
    storageEpoch++;
    if(typeof window.dispatchEvent==='function' && typeof window.CustomEvent==='function')window.dispatchEvent(new window.CustomEvent('echo:audiobook-cleared'));
    recent.clear();
    bytes=0;
    cachedBooksByOwner.delete(owner);
    try{localStorage.removeItem('echoreader-kokoro-cached-books-'+owner);}catch{}
    try{
      if(!window.caches?.delete)throw Error();
      await window.caches.delete(cacheName(owner));
      if(owner===ownerId())notify('Saved Kokoro audio cleared.');
    }catch{if(owner===ownerId())notify('Could not clear saved audio. Please retry.');}
  }
  async function synthesize(request){
    const owner=ownerId(),epoch=storageEpoch;
    const check=()=>{
      if(owner!==ownerId() || epoch!==storageEpoch || (request.isCurrent && !request.isCurrent()))throw Error('Cancelled');
    };
    const text=String(request.text||'');
    const asked=String(request.voice||'');
    const voice=/^(kokoro|piper):/.test(asked)?asked:isPiper(state.voice)?state.voice:'kokoro:'+(asked||state.voice.slice(7));
    const speed=Number(request.speed)||1;
    const quality=request.quality||window.EchoAudioCodec?.getQuality();
    const key=audioKey(request.bookId,voice,speed,text,request.offset,quality);
    const cache=await openAudio(owner);
    const cached=await verifiedClip(cache,key);
    check();
    if(cached)return {...cached,cached:true,verified:true,key};
    const data=await renderOnce(key,()=>generate(-3,{text:spokenFor(text,voice),voice:rawVoice(voice),speed}));
    check();
    await writeAudioCacheKey(cache,key,data,{...request,voice,speed,quality});
    check();
    const clip=await verifiedClip(cache,key);
    check();
    if(!clip)throw Error('Saved passage could not be read');
    return {...clip,cached:false,verified:true,key};
  }
  function stopPreview(){
    previewToken++;
    clearTimeout(previewTimer);
    try{previewNode?.stop();}catch{}
    previewNode=null;
    if(previewSample){try{previewSample.pause();previewSample.removeAttribute('src');previewSample.load();}catch{}previewSample=null;}
    previewBusy=false;
    previewLock=false;
  }
  // Preview one Kokoro voice. Uses prerecorded samples first so users don't need to
  // download the 92 MB model just to hear a narrator. Never changes state.voice.
  function previewVoice(value, customText, hooks){
    const target=/^kokoro:/.test(String(value||'')) ? value : state.voice;
    if(!/^kokoro:/.test(target) || (previewBusy && !customText))return false;
    const sampleId=target.slice(7);
    if(!customText && voices.has(target) && typeof Audio==='function'){
      stopPreview();
      previewPlayer=state.player;
      const token=previewToken;
      previewBusy=true;
      previewText='Playing a short voice sample…';
      syncStatus();
      const audio=new Audio('voice-samples/kokoro-'+sampleId+(details(target)?'.wav?v=1':'.mp3?v=3'));
      previewSample=audio;
      audio.addEventListener('ended',()=>{if(token!==previewToken)return;previewSample=null;previewBusy=false;previewText='Sample finished. Choose a voice and tap Listen when you’re ready.';syncStatus();});
      audio.addEventListener('error',()=>{if(token!==previewToken)return;previewSample=null;previewBusy=false;previewText='Could not play the prerecorded sample.';syncStatus();});
      const attempt=audio.play();
      if(attempt?.catch)attempt.catch(()=>{if(token!==previewToken)return;previewSample=null;previewBusy=false;previewText='Could not play the prerecorded sample.';syncStatus();});
      return true;
    }
    const borrowed=target!==state.voice;
    if(borrowed){
      if(!approved){
        approved=window.confirm('Try experimental Kokoro narration on this device? The first play downloads a 92 MB model plus voice and runtime files. Additional languages share a pronunciation pack (19 MB). Use Wi-Fi if possible. Your book text stays on the device for narration. You can switch back to a device voice at any time.');
      }
      if(!approved)return false;
    }else if(!allow())return false;
    previewPlayer=state.player;
    stopPreview();
    previewToken++;
    const token=previewToken;
    previewBusy=true;
    previewLock=borrowed;
    previewContext ||= new AudioContext();
    previewContext.resume().catch(()=>{});
    previewText='Making a short sample with this voice…';
    syncStatus();
    previewTimer=setTimeout(()=>{if(token!==previewToken)return;previewBusy=false;previewLock=false;previewText='Preview is taking longer than expected. Try again in a moment.';syncStatus();hooks?.onError?.();},90000);
    generate(-2,{text:customText || 'A quiet mind makes room for new ideas. This is EchoReader.',voice:sampleId,speed:Number(state.speed)||1}).then(data=>{
      clearTimeout(previewTimer);
      if(token!==previewToken)return;
      previewBusy=false;
      if(previewPlayer!==state.player && !customText)return;
      const buffer=previewContext.createBuffer(1,data.samples.length,data.rate);
      buffer.copyToChannel(data.samples,0);
      previewNode=previewContext.createBufferSource();
      previewNode.connect(previewContext.destination);
      previewNode.buffer=buffer;
      previewNode.onended=()=>{if(token!==previewToken)return;previewNode=null;previewLock=false;previewText='Sample finished. Choose a voice and tap Listen when you’re ready.';syncStatus();hooks?.onEnd?.();};
      previewNode.start();
      previewText='Playing a short voice sample…';
      syncStatus();
      hooks?.onPlay?.();
    }).catch(error=>{
      clearTimeout(previewTimer);
      if(token!==previewToken)return;
      previewBusy=false;
      previewLock=false;
      previewText='Could not make a preview. Please try again.';
      console.warn('Kokoro voice preview failed',error?.message||error);
      syncStatus();
      hooks?.onError?.();
    });
    return true;
  }
  async function generate(index,override,run) {
    if(run && !live(run))throw Error('Cancelled');
    if(run && !approved && !allow())throw Error(brand()+' model download was cancelled');
    clearTimeout(idle);
    if (pending) {
      const previous = pending;
      const generation = playbackGeneration;
      await previous.completed;
      if ((previous.abandoned || previous.warm) && generation !== playbackGeneration) throw Error('Cancelled');
      return generate(index,override,run);
    }
    return new Promise((resolve,reject)=>{
      if (!worker) {
        const url=URL.createObjectURL(new Blob([workerSource()],{type:'text/javascript'}));
        try { worker=new Worker(url); } finally { URL.revokeObjectURL(url); }
        const instance=worker;
        const finish = data => {
          if (instance!==worker || !pending) return;
          if (data.initializing) {
            watch(pending,'Voice model setup');
            return;
          }
          if (data.backend) {
            if (!pending.warm) message(brand()+' using CPU…');
            return;
          }
          if (typeof data.progress==='number') {
            if (typeof localStorage!=='undefined' && data.modelBytes>0) {
              try {
                const key='echoreader-kokoro-model-bytes-v1';
                if(data.modelBytes>(Number(localStorage.getItem(key))||0))localStorage.setItem(key,String(data.modelBytes));
              } catch {}
            }
            // Separate downloads (voice model, pronunciation files) each restart progress at 0.
            if (data.loaded > (pending.loaded || 0) || data.progress !== pending.progress) {
              pending.loaded=Math.max(pending.loaded || 0, data.loaded || 0);
              pending.progress=data.progress;
              watch(pending,data.progress===100?brand()+' startup':'Voice model download');
            }
            const label = data.progress < 0 ? 'Downloading voice model…' : data.progress >= 100 ? 'Starting '+brand()+'…' : 'Downloading voice model · '+data.progress+'%';
            if ((!pending.warm || (session && !source)) && label !== busyText) message(label);
            return;
          }
          if (data.generating) {
            pending.generating=true;
            if(pending.run && live(pending.run) && voiceQueue.length>2 && pending.index===0)prepareHelper();
            watch(pending,'Speech generation');
            const generating=pending;
            pending.noticeTimer=setTimeout(()=>reportSlowGeneration(generating),12000);
            if (!source && !pending.abandoned && !session?.buffering) message('Preparing narration…');
            return;
          }
          const job=pending;
          clearTimeout(job.timer);
          clearTimeout(job.noticeTimer);
          pending=null;
          job.done();
          if (job.warm && data.ready) job.resolve();
          else if (data.error || !data.samples?.length) {
            const detail=typeof data.error==='string'?data.error:data.error?brand()+' worker failed':brand()+' returned no audio';
            job.reject(Object.assign(Error(detail),{stage:job.stage}));
          }
          else {
            job.resolve(data);
          }
        };
        worker.onmessage=e=>finish(e.data);
        worker.onerror=event=>finish({error:event.message || brand()+' worker failed'});
      }
      let done;
      const completed = new Promise(resolveDone=>{done=resolveDone});
      pending={resolve,reject,done,completed,warm:index===-1,index,run};
      watch(pending,brand()+' loading');
      worker.postMessage(index===-1 ? {warm:true,voice:rawVoice(state.voice)} : override || payload(index));
    });
  }
  // Start model setup when a reader explicitly selects and approves Kokoro.
  if(typeof document.addEventListener==='function')document.addEventListener('change',event=>{
    if(!['reader-voice','voice-setting'].includes(event.target.id))return;
    stopPreview();
    previewText='';
    previewPlayer=state.player;
    syncStatus();
    if(isPiper(state.voice) || !approved || !selected() || worker || session)return;
    generate(-1).then(()=>{
      if(!session){clearTimeout(idle);idle=setTimeout(dispose,300000);}
    }).catch(()=>{if(!session && !pending)dispose();});
  });
  // A second WASM instance is only useful when the first one is single-threaded.
  // Keep smaller devices on one worker. Never download a second ONNX model.
  let helper=null, helperReady=false, helperJob=null, helperDisabled=false;
  function retireHelper(disable=false){
    const job=helperJob;
    helperJob=null;
    if(job)clearTimeout(job.timer);
    helper?.terminate();
    helper=null;
    helperReady=false;
    if(disable)helperDisabled=true;
    if(job?.run===session && session){
      if(session.error){session.failedIndex=Math.min(job.index,session.failedIndex);fill(session);return;}
      job.run.retry=job.index;
      fill(job.run);
    }
  }
  function prepareHelper(){
    const nav=window.navigator;
    if(isPiper(state.voice) || helper || helperDisabled || window.crossOriginIsolated || !window.caches ||
      !(nav?.hardwareConcurrency>=6 && nav.deviceMemory>=8))return;
    try{
      const url=URL.createObjectURL(new Blob([workerSource()],{type:'text/javascript'}));
      try{helper=new Worker(url);}finally{URL.revokeObjectURL(url);}
      const instance=helper;
      const onFailure=()=>{if(instance===helper)retireHelper(true);};
      instance.onerror=onFailure;
      instance.onmessage=({data})=>{
        if(instance!==helper || !helperJob)return;
        if(data.error)return onFailure();
        if(data.ready){
          clearTimeout(helperJob.timer);
          helperJob=null;
          helperReady=true;
          if(session)fill(session);
          return;
        }
        if(!data.samples)return;
        if(!data.samples.length || !helperJob.run)return onFailure();
        const {run,index,key,timer,slot,started}=helperJob;
        clearTimeout(timer);
        helperJob=null;
        if(live(run)){
          run.reads.delete(index);
          savePlayback(slot,data);
          received(run,index,key,data,started);
        }
      };
      helperJob={timer:setTimeout(onFailure,30000)};
      instance.postMessage({warm:true,cacheOnly:true,voice:rawVoice(state.voice)});
    }catch{retireHelper(true);}
  }
  function parallelPassage(run,index,key,slot){
    helperJob={run,index,key,slot,started:Date.now(),timer:setTimeout(()=>retireHelper(true),90000)};
    try{helper.postMessage(payload(index));}catch{retireHelper(true);}
  }
  function payload(index){
    return {text:spokenFor(voiceQueue[index],state.voice),voice:rawVoice(state.voice),speed:Number(state.speed)||1};
  }

  const queue=[];
  const recent=new Map();
  let bytes=0, session=null;
  function remember(key,data){
    if(recent.has(key))return;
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
      const fraction=Math.max(0,Math.min(1,(context.currentTime-at)/Math.max(0.01,item.duration||node.buffer.duration)));
      publishNarrationPosition(offset+Math.floor(chunk.length*fraction),'cloud-audio');
    },180);
  }
  // Retain quiet consonants and a small safety margin. Never trim within speech.
  function trimPadding(data){
    const {samples,rate}=data;
    const keep=Math.ceil(rate*0.045);
    let first=0,last=samples.length;
    while(first<last && Math.abs(samples[first])<0.0005)first++;
    while(last>first && Math.abs(samples[last-1])<0.0005)last--;
    if(last-first<rate*0.08)return data;
    return {rate,samples:samples.subarray(Math.max(0,first-keep),Math.min(samples.length,last+keep))};
  }
  // Apply per-voice gentle loudness normalization and prevent digital clipping.
  function normalizeAndLimit(samples, voiceId){
    const rawId=String(voiceId||'').replace(/^kokoro:/,'');
    const targetGain=VOICE_GAINS[rawId]||1;
    let peak=0;
    for(let i=0;i<samples.length;i++){
      const abs=Math.abs(samples[i]*targetGain);
      if(abs>peak)peak=abs;
    }
    const gain=peak>0.98 ? targetGain*(0.98/peak) : targetGain;
    if(Math.abs(gain-1)<0.005)return samples;
    const scaled=new Float32Array(samples.length);
    for(let i=0;i<samples.length;i++)scaled[i]=samples[i]*gain;
    return scaled;
  }
  function schedule(run,index,data){
    data=trimPadding(data);
    const safeSamples=normalizeAndLimit(data.samples,state.voice);
    const buffer=context.createBuffer(1,safeSamples.length,data.rate);
    buffer.copyToChannel(safeSamples,0);
    const node=context.createBufferSource();
    node.buffer=buffer;
    const targetSpeed=Number(state.speed)||1;
    const clipSpeed=Number(data.speed)||targetSpeed;
    const playbackRate=clipSpeed>0 && Math.abs(clipSpeed-targetSpeed)>0.01 ? Math.max(0.5,Math.min(2,targetSpeed/clipSpeed)) : 1;
    if(playbackRate!==1 && node.playbackRate)node.playbackRate.value=playbackRate;
    node.connect(context.destination);
    // Only add silence missing from the model's own pauses.
    const gap=index ? Math.max(0,breath(voiceQueue[index-1])/targetSpeed-run.tail-edgeSilence(data,false)/playbackRate) : 0;
    const at=Math.max(context.currentTime,run.end+gap);
    run.tail=edgeSilence(data,true)/playbackRate;
    const duration=buffer.duration/playbackRate;
    const item={index,node,at,duration};
    run.end=at+duration;
    node.onended=()=>{
      if(run!==session || run.gen!==playbackGeneration || queue[0]!==item)return;
      clearInterval(tick);
      queue.shift();
      node.disconnect();
      source=null;
      publishNarrationPosition(voiceStarts[index]+voiceQueue[index].length,'chunk-end');
      if(queue.length)activate(queue[0]);
      else if(index+1===voiceQueue.length){stop();finishPlayback();return;}
      else if(run.error && run.next===run.failedIndex){fail(run.gen,run.error);return;}
      else {
        run.recovered=true;
        run.limit=8;
        message('Preparing next passage…');
      }
      fill(run);
    };
    node.start(at);
    queue.push(item);
    if(queue.length===1)activate(item);
  }
  // Reuse the same sentence boundaries after a rewind or word tap. Only
  // the new partial first sentence needs a fresh render on a cache hit.
  const layouts=new WeakMap();
  function chunksFrom(book,text,offset){
    let layout=layouts.get(book);
    if(!layout || layout.text!==text){
      layout={text,chunks:speechChunks(text,true)};
      layouts.set(book,layout);
    }
    if(!offset)return layout.chunks.slice();
    let skipped=0;
    for(let i=0;i<layout.chunks.length;i++){
      const part=layout.chunks[i];
      if(skipped+part.length>offset){
        const rest=layout.chunks.slice(i);
        rest[0]=part.slice(offset-skipped);
        if(!rest[0].trim() && rest.length>1)rest.splice(0,2,rest[0]+rest[1]);
        return rest;
      }
      skipped+=part.length;
    }
    return [];
  }
  function prepareAll(){
    const run=session;
    if(!run?.canPrepare || queue.length || run.gen!==playbackGeneration)return;
    run.all=true;
    message('Preparing all remaining passages…');
    fill(run);
  }
  // Read ahead independently of inference. A rewind can hit disk while an
  // abandoned render is still finishing. Both workers use the same entries.
  function live(run){
    return run===session && run.gen===playbackGeneration && run.owner===ownerId();
  }
  function memoryKey(run,index){
    return JSON.stringify([run.owner,state.player,state.voice,state.speed,run.quality,voiceQueue[index]]);
  }
  async function findCachedClip(cache,run,index,meta,exactKey){
    let clip=await verifiedClip(cache,exactKey);
    if(clip)return clip;
    // Reuse a 1x downloaded recording at any playback speed via playbackRate.
    if(Number(meta.speed)!==1){
      const baseKey=audioKey(meta.bookId,meta.voice,1,voiceQueue[index],voiceStarts[index],run.quality);
      clip=await verifiedClip(cache,baseKey);
      if(clip)return clip;
    }
    // When resuming mid-passage (e.g. from saved timestamp), slice the enclosing cached chunk.
    if(index===0 && Array.isArray(state.books)){
      const book=state.books.find(b=>b && b.id===meta.bookId);
      const layout=book && layouts.get(book);
      if(layout){
        let pos=0;
        for(let j=0;j<layout.chunks.length;j++){
          const full=layout.chunks[j];
          if(pos<=voiceStarts[0] && pos+full.length>voiceStarts[0] && voiceStarts[0]>pos){
            const speeds=Number(meta.speed)!==1?[meta.speed,1]:[1];
            for(const spd of speeds){
              const fullKey=audioKey(meta.bookId,meta.voice,spd,full,pos,run.quality);
              const fullClip=await verifiedClip(cache,fullKey);
              if(fullClip){
                const ratio=Math.max(0,Math.min(0.95,(voiceStarts[0]-pos)/Math.max(1,full.length)));
                const cut=Math.floor(fullClip.samples.length*ratio);
                return {...fullClip,samples:fullClip.samples.subarray(cut)};
              }
            }
            break;
          }
          pos+=full.length;
        }
      }
    }
    return null;
  }
  function prefetch(run){
    if(!run.cache)return;
    const end=Math.min(voiceQueue.length,run.index+5);
    for(let i=run.index;i<end;i++){
      if(run.reads.has(i) || recent.has(memoryKey(run,i)))continue;
      const meta={bookId:state.player,voice:state.voice,speed:state.speed,quality:run.quality};
      const key=audioKey(meta.bookId,meta.voice,meta.speed,voiceQueue[i],voiceStarts[i],run.quality);
      const slot={owner:run.owner,epoch:storageEpoch,key,meta,loading:true};
      run.reads.set(i,slot);
      run.cache.then(async cache=>{
        if(!live(run))return;
        slot.cache=cache;
        if(cache){
          const clip=await findCachedClip(cache,run,i,meta,key);
          if(clip){clip.fromCache=true;markBookCached(meta.bookId,run.owner);}
          slot.clip=clip;
        }
        if(!live(run))return;
        slot.loading=false;
        fill(run);
      });
    }
  }
  // Playback can catch up to an offline download or an in-flight seek.
  // Share only the same account, voice, position, text and quality.
  const renders=new Map();
  function renderOnce(key,create){
    if(!key)return create();
    if(renders.has(key))return renders.get(key);
    const task=create().finally(()=>renders.delete(key));
    renders.set(key,task);
    return task;
  }
  function savePlayback(target,data){
    if(target?.cache && target.owner===ownerId() && target.epoch===storageEpoch){
      writeAudioCacheKey(target.cache,target.key,data,target.meta).catch(()=>{});
    }
  }
  function flushReady(run){
    if(!run.ready.has(run.next))return;
    // A cached opening or a short title can finish before the first
    // uncached sentence. Look past it without holding a fully saved book.
    if(!queue.length && !run.error && run.cache && !run.next && !run.slow){
      const first=run.ready.get(0);
      if(!first.fromCache && (run.warmAt==null || first.samples.length<first.rate*1.2)){
        const probe=Math.min(2,voiceQueue.length);
        let ready=0;
        while(ready<probe && run.ready.has(ready))ready++;
        if(ready<probe){
          run.buffering=true;
          if(run.busy || helperJob?.run===run)run.slow=true;
          return;
        }
      }
    }
    if(!queue.length && !run.error && (run.all || run.slow || run.next)){
      const remaining=voiceQueue.length-run.next;
      // A cold model can distort the first result. Measure again with the
      // next passage before committing to a long wait. Bound automatic
      // buffering by both duration and count on long books.
      const deep=run.recovered || run.behind;
      const finishShort=deep && run.canPrepare && remaining<=32;
      const target=run.all || finishShort ? remaining : Math.min(deep?24:3,remaining);
      let count=0,seconds=0;
      while(count<target && run.ready.has(run.next+count)){
        const clip=run.ready.get(run.next+count);
        seconds+=clip.samples.length/clip.rate;
        count++;
      }
      const lead=deep ? 60 : 10;
      if(count<target && (run.all || finishShort || count<2 || seconds<lead)){
        run.limit=Math.max(run.limit,target);
        run.buffering=true;
        const progress=run.all || finishShort || target<=3 ? count+' of '+target+' passages' : Math.floor(seconds)+'s ready';
        message('Preparing · '+progress);
        return;
      }
    }
    run.buffering=false;
    run.limit=run.behind || run.recovered ? 12 : run.slow ? 8 : 5;
    while(run.ready.has(run.next)){
      const index=run.next++;
      const data=run.ready.get(index);
      run.ready.delete(index);
      schedule(run,index,data);
    }
  }
  function received(run,index,key,data,started){
    const seconds=data.samples.length/data.rate;
    const now=Date.now();
    // Use aggregate throughput across both workers. Exclude model startup.
    if(run.warmAt==null){
      run.warmAt=now;
    }else{
      // Exclude idle time when the queue was full.
      if(run.lastRender<started)run.warmAt+=started-run.lastRender;
      run.rendered+=seconds;
      run.behind=(now-run.warmAt)>run.rendered*1000;
    }
    run.lastRender=now;
    if(run.behind || now-started>seconds*650){
      run.slow=true;
      if(voiceQueue.length-run.next>2)prepareHelper();
    }
    remember(key,data);
    run.ready.set(index,data);
    fill(run);
  }
  function fill(run){
    if(!live(run))return;
    try{
      flushReady(run);
      if(run.error){
        if(!queue.length && run.next===run.failedIndex)fail(run.gen,run.error);
        return;
      }
      while(run.retry!=null || (queue.length+run.index-run.next<run.limit && run.index<voiceQueue.length)){
        prefetch(run);
        const index=run.retry ?? run.index;
        const key=memoryKey(run,index);
        const slot=run.reads.get(index);
        const cached=recent.get(key) || slot?.clip;
        if(!cached && slot?.loading)return;
        const parallel=run.busy && helperReady && !helperJob && !renders.has(slot?.key);
        if(!cached && run.busy && !parallel)return;
        if(run.retry!=null)run.retry=null;
        else run.index++;
        if(cached){
          run.reads.delete(index);
          remember(key,cached);
          run.ready.set(index,cached);
          flushReady(run);
        }else if(parallel){
          parallelPassage(run,index,key,slot);
        }else{
          run.reads.delete(index);
          if(run.buffering && !queue.length)run.slow=true;
          run.busy=true;
          const started=Date.now();
          renderOnce(slot?.key,()=>generate(index,null,run)).then(data=>{
            if(!live(run))return;
            run.busy=false;
            savePlayback(slot,data);
            received(run,index,key,data,started);
          }).catch(error=>{
            if(!live(run))return;
            run.busy=false;
            run.error=error;
            run.failedIndex=index;
            fill(run);
          });
        }
      }
    }catch(error){fail(run.gen,error);}
  }
  function begin(){
    clearTimeout(idle);
    const gen=playbackGeneration;
    try{
      context ||= new AudioContext();
      const owner=ownerId();
      const cache=window.caches?.open && window.EchoAudioCodec ? openAudio(owner).catch(()=>null) : null;
      const run=session={gen,owner,cache,quality:window.EchoAudioCodec?.getQuality()||64,
        index:0,next:0,limit:5,ready:new Map(),reads:new Map(),rendered:0,end:context.currentTime};
      // Keep full preparation limited to short selections on memory-constrained devices.
      run.canPrepare=voiceQueue.length>1 && voiceQueue.length<=60 && voiceQueue.join('').length<=3200*(Number(state.speed)||1);
      context.resume().catch(e=>{if(run===session)fail(gen,e);});
      message('Loading '+brand()+'…');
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
  window.echoKokoro={prepareAll,chunksFrom,selected,brand,waiting,syncStatus,allow,begin,stop,resume,preview:previewVoice,stopPreview,synthesize,
    approve:()=>{approved=true;},
    markBookCached,
    voiceGains:VOICE_GAINS,
    spokenText, languageInfo:details,
    isReady:()=>Boolean(worker),
    keyFor:audioKey,ownerId,cacheName,verifiedClip,clearAudioCache,
    busy:()=>Boolean(pending || session?.busy || (session && session.index<voiceQueue.length && queue.length<3)),
    pause:()=>{if(selected() && context) context.suspend().catch(()=>{});},
    label:()=>busyText || brand()+' · '+selected()};
})();
