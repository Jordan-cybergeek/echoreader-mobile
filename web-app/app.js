const KEY='nocturne-state-v1';
const samples=[
 {id:'shadow',title:'The Shadow of Memory',author:'Julian Vance',genre:'Literary Mystery',tone:'Fog · Memory · Secrets',color:['#E024E8','#7B2CBF','#050507'],description:'What we bury in the fog returns when the lantern flickers out.',chapters:18,progress:0,text:'Chapter One\n\nThe fog came up from the water just before midnight, folding the harbor into a quiet that felt almost deliberate. Elias Vale stood at the lighthouse window and watched the beam turn through the dark. Somewhere below, a bell rang once.\n\nHe had not heard that sound in twenty years. He had spent most of those years telling himself the past was a room he had locked. The sea, it seemed, had kept a copy of the key.\n\nAt the foot of the stairs lay a letter, damp at the edges, addressed in a hand he knew better than his own.'},
 {id:'archive',title:'The Midnight Archive',author:'Mara Ellery',genre:'Gothic Fiction',tone:'Libraries · Clocks · Wonder',color:['#7B2CBF','#00E5FF','#050507'],description:'Every book in the archive remembers the person who last opened it.',chapters:24,progress:68,text:'Chapter Seven: The Clocktower\n\nAt the stroke of twelve, the archive breathed. Dust lifted from the marble floor in a slow spiral, and every clock in the building began to run backward. Elian watched the second hand crawl against its own history.\n\nThe brass key in her pocket was warm. It had been cold when she found it in the atlas, hidden between two maps of a city that no longer existed.'},
 {id:'quiet',title:'A Quiet Mind',author:'Dr. Leona Park',genre:'Mindfulness',tone:'Stillness · Practice · Rest',color:['#00E5FF','#1A5CFF','#050507'],description:'Small rituals for finding a little more room inside the day.',chapters:12,progress:32,text:'Chapter Four: Begin Again\n\nA quiet mind is not an empty room. It is a room with a window open. Thoughts may arrive; they may leave. You do not need to follow each one down the street.\n\nTake one breath and feel where it begins. Take another and let it end. This is not a performance. It is a way of coming home to the moment already here.'},
 {id:'glass',title:'The Glass Cartographer',author:'Elena Rostov',genre:'Historical Fiction',tone:'Maps · Memory · Discovery',color:['#1A5CFF','#7B2CBF','#050507'],description:'A mapmaker redraws the borders of a world that refuses to stay still.',chapters:21,progress:0,text:'Prologue\n\nThe map was wrong by three miles and a century. Irena knew because she had walked the coast herself, following the old survey stones through winter rain.'},
 {id:'letters',title:'Letters from the Void',author:'Marcus Thorne',genre:'Science Fiction',tone:'Space · Letters · Hope',color:['#7B2CBF','#1A5CFF','#050507'],description:'A signal crosses the dark with one human voice inside it.',chapters:16,progress:0,text:'Transmission One\n\nIf this reaches anyone, please know that the stars look different from here. Not brighter. Just nearer to the things we have lost.'},
 {id:'echoes',title:'Echoes of Rain',author:'Sofia Laurent',genre:'Literary Fiction',tone:'Paris · Rain · Second chances',color:['#E024E8','#7B2CBF','#050507'],description:'A late-night café, a forgotten notebook, and the lives that almost met.',chapters:14,progress:0,text:'Chapter One\n\nThe rain made a second city in the café window, one that shimmered whenever a bus passed.'}
];
const plansSeed=[];
let state=loadState();let currentUser=null;let syncTimer=null;let authMode='login';let activeBook=null;let utterance=null;let toastTimer;let activeFilter='All';let activeSort='title';let playbackInterval=null;let playbackStartedAt=0;let playbackBase=0;let playbackOffset=0;let playbackActive=false;let playbackPaused=false;let lastPlaybackSave=0;let playbackGeneration=0;let adminCurrentPage=1;let activeAdminProfile=null;let adminSearchTimer=null;let activeAdminProfileTab='overview';let voiceList=[];let voiceQueue=[];let voiceStarts=[];let voiceIndex=0;let voiceTotalChars=1;let voiceUtterance=null;let voicePicked=null;let voiceWatchdog=null;let voiceLastEvent=0;let voiceErrors=0;let nativeVoiceToken='';
let googleAuthStatus='checking';let googleAuthStatusPromise=null;
function readerThemeState(saved){
 const choice=saved&&saved.readerAccent;
 return {readerAccent:saved&&saved.readerThemeVersion===3&&['original','purple','blue'].includes(choice)?choice:'original',readerThemeVersion:3};
}
function loadState(){let v={};try{v=JSON.parse(localStorage.getItem(KEY))||{}}catch{}return {books:Array.isArray(v.books)?v.books:[],plans:Array.isArray(v.plans)?v.plans:plansSeed,favorites:Array.isArray(v.favorites)?v.favorites:[],savedBookIds:Array.isArray(v.savedBookIds)?v.savedBookIds:[],player:v.player||null,playerPosition:Number(v.playerPosition)||0,playerDuration:Number(v.playerDuration)||0,playerCharacter:Number.isFinite(v.playerCharacter)?v.playerCharacter:null,followNarration:v.followNarration!==false,...readerThemeState(v),tutorialDismissed:v.tutorialDismissed===true,avatar:v.avatar||null,sessions:Number(v.sessions)||0,name:v.name||'Reader',minutes:Number(v.minutes)||0,nativeReadingClock:v.nativeReadingClock&&typeof v.nativeReadingClock==='object'?v.nativeReadingClock:null,speed:Number(v.speed)||1,theme:v.theme||'dark',voice:v.voice||'',experimentalVoiceOptIn:v.experimentalVoiceOptIn===true,readerPositions:v.readerPositions&&typeof v.readerPositions==='object'?v.readerPositions:{},starterBooksVersion:Number(v.starterBooksVersion)||0,deletedStarterBookIds:Array.isArray(v.deletedStarterBookIds)?v.deletedStarterBookIds:[],readerNotifications:Array.isArray(v.readerNotifications)?v.readerNotifications:[],pageSound:v.pageSound!==false,importSound:v.importSound!==false,notificationSound:v.notificationSound!==false}}
function save(){try{if(currentUser){if(!userCan('platform.sync')){notify('This account is in read-only mode.');return false}localStorage.setItem(`${KEY}:user-${currentUser.id}`,JSON.stringify(state));queueCloudSave()}else localStorage.setItem(KEY,JSON.stringify(state))}catch{notify('Storage is full. Try importing a smaller text file.');return false}}
function userCan(permission){return Array.isArray(currentUser?.permissions)&&currentUser.permissions.includes(permission)}
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function cover(book, extra = '') {
 const title = esc(book.title);
 const titleClass = String(book.title ?? '').length > 18 ? ' long-title' : '';
 const photo = book.customPhoto || (/^https:\/\/(?:images|plus)\.unsplash\.com\//.test(book.unsplash?.url) ? book.unsplash.url : '');
 if (photo) {
  return `<div class="cover ${extra} cloth-cover photo-jacket" style="--cloth:#253044" aria-hidden="true">
   <img referrerpolicy="no-referrer" src="${esc(photo)}" alt="">
   <span class="cover-title${titleClass}">${title}</span><span class="cover-rings"></span>
  </div>`;
 }
 if (book.cover) {
  return `<div class="cover ${extra} has-cover-image photo-jacket"><img class="cover-image" src="${esc(book.cover)}" alt=""><span class="cover-rings"></span></div>`;
 }
 const palette = ['#264e55', '#574576', '#82453d', '#304e72', '#635034', '#375848'];
 const index = Array.from(String(book.title)).reduce((sum, char) => sum + char.codePointAt(0), 0);
 return `<div class="cover ${extra} cloth-cover" style="--cloth:${palette[index % palette.length]}" aria-hidden="true">
  <span class="cover-title${titleClass}">${title}</span>
  <span class="cover-rings"></span>
 </div>`;
}
function card(b){return `<article class="book-card" data-open="${esc(b.id)}" tabindex="0" role="button" aria-label="Open ${esc(b.title)}">${cover(b)}<div class="book-title">${esc(b.title)}</div><div class="book-author">${esc(b.author)}</div>${photoCredit(b)}<div class="progress"><i style="width:${Number(b.progress)||0}%"></i></div></article>`}
let readerRouted=false;
let homeShelfCarouselCleanup=null;
function mountHomeShelfCarousel(){
 const section=document.querySelector('#view .home-shelf');
 const carousel=section?.querySelector('[data-home-shelf-carousel]');
 if(!section||!carousel)return;
 const track=carousel.querySelector('.home-shelf-track');
 const slides=Array.from(carousel.querySelectorAll('.home-shelf-slide'));
 const dots=Array.from(section.querySelectorAll('[data-home-shelf-to]'));
 const pauseButton=section.querySelector('[data-home-shelf-toggle]');
 if(!slides.length)return;
 const reducedMotion=typeof window.matchMedia==='function'&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
 let currentIndex=0, timer=null, isVisible=false, isHovering=false, hasFocus=false, userPaused=false, observer=null;
 const stop=()=>{if(timer!==null){window.clearInterval(timer);timer=null}};
 const show=(index)=>{
  currentIndex=(index+slides.length)%slides.length;
  track.style.transform=`translateX(-${currentIndex*100}%)`;
  slides.forEach((slide,slideIndex)=>{
   const inactive=slideIndex!==currentIndex;
   slide.setAttribute('aria-hidden',String(inactive));
   slide.inert=inactive;
  });
  dots.forEach((dot,dotIndex)=>{
   if(dotIndex===currentIndex)dot.setAttribute('aria-current','true');
   else dot.removeAttribute('aria-current');
  });
 };
 const start=()=>{
  if(timer!==null||slides.length<2||reducedMotion||userPaused||isHovering||hasFocus||!isVisible||document.hidden)return;
  timer=window.setInterval(()=>show(currentIndex+1),5000);
 };
 const onControlClick=(event)=>{
  const control=event.target.closest('[data-home-shelf-step],[data-home-shelf-to],[data-home-shelf-toggle]');
  if(!control||!section.contains(control))return;
  if(control.hasAttribute('data-home-shelf-toggle')){
   userPaused=!userPaused;
   control.textContent=userPaused?'Play':'Pause';
   control.setAttribute('aria-label',userPaused?'Resume slideshow':'Pause slideshow');
   control.setAttribute('aria-pressed',String(userPaused));
   if(userPaused)stop();else start();
   return;
  }
  if(control.hasAttribute('data-home-shelf-to'))show(Number(control.dataset.homeShelfTo));
  else show(currentIndex+Number(control.dataset.homeShelfStep));
  stop();
  start();
 };
 const onPointerEnter=()=>{isHovering=true;stop()};
 const onPointerLeave=()=>{isHovering=false;start()};
 const onFocusIn=()=>{hasFocus=true;stop()};
 const onFocusOut=(event)=>{if(!section.contains(event.relatedTarget)){hasFocus=false;start()}};
 const onVisibilityChange=()=>{if(document.hidden)stop();else start()};
 show(0);
 if(pauseButton&&reducedMotion)pauseButton.hidden=true;
 section.addEventListener('click',onControlClick);
 section.addEventListener('mouseenter',onPointerEnter);
 section.addEventListener('mouseleave',onPointerLeave);
 section.addEventListener('focusin',onFocusIn);
 section.addEventListener('focusout',onFocusOut);
 document.addEventListener('visibilitychange',onVisibilityChange);
 if('IntersectionObserver' in window){
  observer=new IntersectionObserver(entries=>{
   isVisible=entries.some(entry=>entry.isIntersecting);
   if(isVisible)start();else stop();
  },{threshold:.2});
  observer.observe(section);
 }else{isVisible=true;start()}
 homeShelfCarouselCleanup=()=>{
  stop();
  if(observer)observer.disconnect();
  section.removeEventListener('click',onControlClick);
  section.removeEventListener('mouseenter',onPointerEnter);
  section.removeEventListener('mouseleave',onPointerLeave);
  section.removeEventListener('focusin',onFocusIn);
  section.removeEventListener('focusout',onFocusOut);
  document.removeEventListener('visibilitychange',onVisibilityChange);
 };
}
function route(){return location.hash.slice(1).split('/')[0]||'home'}
function nav(){const page=route();const selected=page==='read'?'books':page==='discover'?'books':page==='pricing'?'you':page;document.querySelectorAll('[data-nav]').forEach(a=>{const active=a.dataset.nav===selected;a.classList.toggle('active',active);if(active)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current')})}
function render(){if(homeShelfCarouselCleanup){homeShelfCarouselCleanup();homeShelfCarouselCleanup=null}if(typeof syncEchoAssistantAccess==='function')syncEchoAssistantAccess();if(typeof ensureEchoReaderSamples==='function'){const previousCount=state.books.length;ensureEchoReaderSamples();if(state.books.length>previousCount&&typeof recordReaderNotification==='function')recordReaderNotification('Two short EchoReader sample books are ready in your library.',{title:'Your EchoReader collection',kind:'update'})}const secure=location.hash.match(/^#(verify|reset)\?/);if(secure){document.querySelector('.app-shell').hidden=true;renderTokenPage(secure[1]);return}const openDialog=document.querySelector('#reader-dialog');if(readerRouted&&openDialog&&openDialog.open&&route()!=='read'){readerRouted=false;try{openDialog.close()}catch{}}nav();const page=route();document.querySelector('.app-shell').classList.toggle('is-admin',page==='admin');if(page==='admin')document.querySelector('#global-search').value='';const view=document.querySelector('#view');const q=document.querySelector('#global-search').value.trim().toLowerCase();if(q){view.innerHTML=searchPage(q);renderAvatar();if(typeof mountLibraryActions==='function')mountLibraryActions();if(typeof mountReaderNotifications==='function')mountReaderNotifications();return}const renders={home:homePage,books:booksPage,plans:plansPage,pricing:pricingPage,discover:discoverPage,you:youPage,read:readerRoute,admin:adminPage};const enteringPlans=page==='plans'&&!view.querySelector('.reading-plans');
view.innerHTML=(renders[page]||homePage)();
if(page==='pricing'&&typeof window.mountMembershipPage==='function')setTimeout(function(){window.mountMembershipPage()},0);
mountHomeShelfCarousel();
if(enteringPlans)view.firstElementChild.dataset.motion='enter';
if(page==='admin')mountAdminFeaturePanels();else if(currentUser&&!userCan('platform.sync'))view.insertAdjacentHTML('afterbegin','<div class="account-restriction-banner" role="status">This account has restricted, read-only access. Contact support if you need more permissions.</div>');renderAvatar();renderPlayer();if(typeof mountLibraryActions==='function')mountLibraryActions();if(typeof mountReaderNotifications==='function')mountReaderNotifications();mountUserNotifications();mountUiSoundSettings();if(typeof mountReaderAppearance==='function')mountReaderAppearance();if(typeof mountReaderTour==='function')mountReaderTour();if(page==='books'&&window.echoAudiobook){window.echoAudiobook.applyOfflineBadges?.();window.echoAudiobook.refreshOfflineMap?.()}if(page==='read'){readerRouted=true;openReader(decodeURIComponent(location.hash.split('/')[1]||''))};if(page==='admin')loadAdminDashboard(adminCurrentPage);}
function readerRoute(){return '<div class="page"><div class="empty">Opening your reader…</div></div>'}
function heading(kicker,title,sub=''){return `<div class="eyebrow">${kicker}</div><h1>${title}</h1>${sub?`<p class="subtle">${sub}</p>`:''}`}
function greeting(date=new Date()){const h=date.getHours();return h<12?'Good morning':h<18?'Good afternoon':'Good evening'}
function updateLocalClock(){const now=new Date();const el=document.querySelector('[data-local-clock]');if(el){el.dateTime=now.toISOString();el.textContent=homeClock(now)}const g=document.querySelector('[data-greeting]');if(g)g.textContent=`${greeting(now)},`}
function renderAvatar(){const el=document.querySelector('.avatar');if(!el)return;const initial=esc(state.name.trim()[0]?.toUpperCase()||'E');el.innerHTML=state.avatar?`<img src="${esc(state.avatar)}" alt="">`:initial;el.setAttribute('aria-label','Your profile');el.title='Your profile'}
function avatarFromFile(file){return new Promise((resolve,reject)=>{const img=new Image();const url=URL.createObjectURL(file);img.onload=()=>{try{const size=512;const side=Math.min(img.naturalWidth,img.naturalHeight);const sx=(img.naturalWidth-side)/2;const sy=(img.naturalHeight-side)/2;const canvas=document.createElement('canvas');canvas.width=size;canvas.height=size;canvas.getContext('2d').drawImage(img,sx,sy,side,side,0,0,size,size);resolve(canvas.toDataURL('image/jpeg',0.84))}catch(error){reject(error)}finally{URL.revokeObjectURL(url)}};img.onerror=()=>{URL.revokeObjectURL(url);reject(new Error('Could not read image'))};img.src=url})}
let nativeBookToken='';
function nativeBookAvailable(){try{return !!(!window.echoKokoro?.selected()&&window.EchoApp&&typeof window.EchoApp.ttsPlayBook==='function'&&typeof window.EchoApp.ttsBookAvailable==='function'&&window.EchoApp.ttsBookAvailable()&&!String(state.voice||'').startsWith('cloud:'))}catch{return false}}
function nativeBookCurrent(){return typeof nativeBookToken==='string'&&(nativeBookToken===`book:${playbackGeneration}`||nativeBookToken.startsWith(`book:${playbackGeneration}:`))&&nativeBookAvailable()}
function nativeVoice(){try{return !!(window.EchoApp&&typeof window.EchoApp.ttsSpeak==='function'&&(!window.EchoApp.ttsAvailable||window.EchoApp.ttsAvailable()))}catch{return false}}
function deviceSpeechSynthesis(){return nativeVoice()?null:window.speechSynthesis}
function nativeVoiceStop(){nativeVoiceToken='';nativeBookToken='';try{if(window.EchoApp&&typeof window.EchoApp.ttsStopBook==='function')window.EchoApp.ttsStopBook();else if(window.EchoApp&&typeof window.EchoApp.ttsStop==='function')window.EchoApp.ttsStop()}catch{}}
function voiceStalled(){const at=currentPlayerPosition();playbackGeneration++;stopPlaybackTimer();stopVoiceWatchdog();voiceQueue=[];voiceIndex=0;playbackActive=false;playbackPaused=true;nativeVoiceStop();state.playerPosition=at;save();renderPlayer();notify('That voice stopped on this device. Choose another voice from your profile.')}
window.echoTtsDone=token=>{if(!nativeCallbackCurrent(token))return;voiceLastEvent=Date.now();voiceErrors=0;speakVoiceAt(voiceIndex+1)};
window.echoTtsError=token=>{if(!nativeCallbackCurrent(token))return;voiceLastEvent=Date.now();voiceErrors++;if(voiceErrors>1)voiceStalled();else speakVoiceAt(voiceIndex+1)};
function loadVoices(){
 try{
  if(nativeVoice()){
   const bridge=window.EchoApp;
   const raw=typeof bridge.ttsVoicesJSON==='function'?bridge.ttsVoicesJSON():typeof bridge.ttsVoices==='function'?bridge.ttsVoices():'[]';
   const list=typeof raw==='string'?JSON.parse(raw):raw;
   voiceList=Array.isArray(list)?list.filter(v=>v&&typeof v.voiceURI==='string'&&v.voiceURI.startsWith('android:')).map(v=>({voiceURI:v.voiceURI,name:String(v.name||'Android voice'),lang:String(v.lang||''),localService:v.localService===true,default:v.default===true})):[];
  }else{
   const synth=deviceSpeechSynthesis();const list=synth&&typeof synth.getVoices==='function'?synth.getVoices():[];
   voiceList=(list||[]).filter(v=>v&&v.voiceURI);
  }
 }catch{voiceList=[]}
 return voiceList;
}
function nativeCallbackCurrent(token){return typeof token==='string'&&token===nativeVoiceToken&&token===`${playbackGeneration}:${voiceIndex}`&&playbackActive&&!playbackPaused}
window.echoTtsRange=(token,start,end)=>{
 if(!nativeCallbackCurrent(token))return;
 const chunk=voiceQueue[voiceIndex]||'';const at=Number(start);const until=Number(end);
 if(!Number.isFinite(at)||!Number.isFinite(until)||at<0||at>=chunk.length||until<at)return;
 voiceLastEvent=Date.now();voiceErrors=0;
 if(narrationTiming)narrationTiming.boundaries=true;
 publishNarrationPosition((voiceStarts[voiceIndex]||0)+Math.floor(at),'boundary');
};
window.echoNativeVoicesReady=()=>{
 loadVoices();
 document.querySelectorAll('#reader-voice, #voice-setting').forEach(select=>{select.innerHTML=voiceOptions()});window.echoVoicePicker?.sync?.();
 if(state.player)renderPlayer();
 syncNativeBook();
};
function syncNativeBook(){
 try{
  if(!nativeBookAvailable()||typeof window.EchoApp.ttsBookSnapshot!=='function')return;
  const raw=window.EchoApp.ttsBookSnapshot();const snapshot=typeof raw==='string'?JSON.parse(raw):raw;
  if(!nativeBookToken&&snapshot&&['playing','paused'].includes(snapshot.state)&&state.books.some(book=>book.id===snapshot.bookId)){
   const generation=String(snapshot.token||'').match(/^book:(\d+)(?::[a-z0-9]+:[a-z0-9]+)?$/);
   if(!generation||!Number.isSafeInteger(Number(generation[1])))return;
   playbackGeneration=Number(generation[1]);nativeBookToken=snapshot.token;state.player=snapshot.bookId;
  }
  window.echoNativeBookState(snapshot?{...snapshot,reason:'snapshot'}:snapshot);
 }catch{}
}
window.echoNativeBookState=payload=>{
 if(!payload||typeof payload!=='object'||!nativeBookCurrent()||payload.token!==nativeBookToken||payload.bookId!==state.player)return;
 const book=state.books.find(item=>item.id===payload.bookId);if(!book)return;
 const previousActive=playbackActive,previousPaused=playbackPaused;
 const status=payload.state;if(!['playing','paused','stopped','ended','error'].includes(status))return;
 window.dispatchEvent(new CustomEvent('echo:native-book-state',{detail:payload}));
 const duration=Number(payload.duration);if(Number.isFinite(duration)&&duration>0)state.playerDuration=duration;
 const offset=Number(payload.offset);if(Number.isFinite(offset))publishNarrationPosition(offset,payload.reason==='seek'?'seek':payload.reason==='snapshot'?'snapshot':status==='ended'?'end':'boundary');
 narrationTiming=null;stopVoiceWatchdog();
 if(status==='error'){voiceStalled();return}
 if(status==='stopped'){
  nativeBookToken='';playbackGeneration++;stopPlaybackTimer();playbackActive=false;playbackPaused=false;state.player=null;state.playerPosition=0;state.playerDuration=0;state.playerCharacter=null;save();renderPlayer();return;
 }
 if(status==='ended'){
  nativeBookToken='';playbackGeneration++;stopPlaybackTimer();playbackActive=false;playbackPaused=false;state.playerPosition=state.playerDuration;save();renderPlayer();return;
 }
 playbackActive=status==='playing';playbackPaused=status==='paused';
 if(playbackActive){if(!previousActive||previousPaused)runPlaybackTimer();else updatePlayerTimeline()}
 else stopPlaybackTimer();
 if(previousActive!==playbackActive||previousPaused!==playbackPaused||payload.reason==='seek'||payload.reason==='snapshot'){save();renderPlayer()}
};
document.addEventListener('visibilitychange',()=>{if(!document.hidden)syncNativeBook()});
function voiceScore(v){const n=(v.name||'').toLowerCase();const lang=v.lang||'';let s=0;if(v.localService)s+=5;if(/neural|natural|premium|enhanced|siri/.test(n))s+=8;if(/google/.test(n))s+=5;if(/samantha|serena|daniel|karen|moira|tessa|artha|rishi|ava|allison|susan|zoe|evan|nathan|joelle|noelle|jamie|aria|jenny|guy|michelle|roger|steffan|libby|sonia|ryan|thomas|alex|tom|victoria/.test(n))s+=4;if(/compact|eloquence|novelty|whisper|bells|bubbles|trinoids|zarvox|albert|bahh|boing|jester|organ|superstar|wobble|cellos|pipe organ|grandma|grandpa|rocko|shelley|flo|eddy|reed|sandy|fred|ralph|kathy|princess|deranged|hysterical|bruce|agnes|junior/.test(n))s-=10;if(/^en(-|_)?(us|gb|za|au|nz|ie)/i.test(lang))s+=3;else if(/^en/i.test(lang))s+=2;return s}
function availableVoices(){loadVoices();const list=voiceList.slice();list.sort((a,b)=>voiceScore(b)-voiceScore(a)||(a.name||'').localeCompare(b.name||''));return list}
function voiceFor(){loadVoices();if(state.voice){const picked=voiceList.find(v=>v.voiceURI===state.voice)||voiceList.find(v=>v.name===state.voice);if(picked)return picked}const english=voiceList.filter(v=>/^en/i.test(v.lang||''));const pool=english.length?english:voiceList;if(!pool.length)return null;return pool.slice().sort((a,b)=>voiceScore(b)-voiceScore(a))[0]||null}
function currentVoiceName(){const v=voiceFor();return v?v.name:'device voice'}
function speechChunks(text,kokoro=false){
 const source=String(text||'');const chunks=[];let start=0;

 // Keep source slices exact. Page following and tap-to-read use UTF-16 offsets.
 if(kokoro){
  while(start<source.length){
   // Prefer complete sentences and paragraphs; only fall back to a long word boundary.
   const max=320;
   const part=source.slice(start,start+max+1);
   const sentences=[],clauses=[],spaces=[];
   let paragraph=0;
   for(const gap of part.matchAll(/\s+/gu)){
    const i=gap.index;
    if(i>max)break;
    const before=part.slice(0,i);
    const after=gap.index+gap[0].length;
    if(!before.trim())continue;
    const cut=Math.min(after,max);
    const heading=/^(?:chapter|part|book|section|prologue|epilogue)\b/i.test(before.trim()) && gap[0].includes('\n');
    if(heading || /\n\s*\n/u.test(gap[0])){
     paragraph=cut;
     break;
    }
    if(/(?:\b(?:Mr|Mrs|Ms|Dr|Prof|Rev|Capt|Gen|Sr|Jr|St|No|Fig|vs|e\.g|i\.e)|\b[A-Z])\.$/iu.test(before)
       || /(?:\b[A-Za-z]\.){2,}$/u.test(before)
       || (/[-\u00ad]$/u.test(before) && gap[0].includes('\n')))continue;
    spaces.push(cut);
    if(/[.!?…]["'”’)\]]*$/u.test(before))sentences.push(cut);
    else if(/[,;:—–]["'”’)\]]*$/u.test(before))clauses.push(cut);
   }
   // Give a paragraph its own pause. Group short sentences when they fit.
   const available=paragraph || (part.length<=max ? part.length : 0);
   const complete=sentences.filter(n=>n<=280).pop();
   let size=available>24 && complete>=24 ? complete : available;
   if(!size){
    size=complete || sentences[0] ||
         clauses.filter(n=>n>=28 && n<=80).pop() || clauses.find(n=>n>=28) ||
         spaces.filter(n=>n<=68).pop() || spaces[0] || max;
   }
   let end=start+size;
   if(end<source.length && /[\uD800-\uDBFF]/.test(source[end-1]) && /[\uDC00-\uDFFF]/.test(source[end]))end--;
   while(end<source.length && /\s/u.test(source[end]))end++;
   const chunk=source.slice(start,end);
   if(chunk.trim() || !chunks.length)chunks.push(chunk);
   else chunks[chunks.length-1]+=chunk;
   start=end;
  }
  return chunks;
 }
 while(start<source.length){
  const limit=260;
  const minimum=80;
  let end=Math.min(source.length,start+limit);
  if(end<source.length){
   const segment=source.slice(start,end);let cut=-1;let match;
   const boundaries=/[.!?…]["'”’)]?\s+|\n+/gu;
   while((match=boundaries.exec(segment)))if(match.index+match[0].length>=minimum)cut=match.index+match[0].length;
   if(cut<0){const whitespace=Math.max(segment.lastIndexOf(' '),segment.lastIndexOf('\n'));if(whitespace>=minimum)cut=whitespace+1}
   if(cut>0)end=start+cut;
   const a=source.charCodeAt(end-1),b=source.charCodeAt(end);if(a>=0xD800&&a<=0xDBFF&&b>=0xDC00&&b<=0xDFFF)end--;
  }
  chunks.push(source.slice(start,end));start=end;
 }
 return chunks;
}
function canUseGoogleVoice(){
  return currentUser?.id != null && (currentUser.echo_plus === true || currentUser.echo_pro_plus === true);
}
function normalizeReadingVoice(){
  if(String(state.voice || '').startsWith('cloud:') && !canUseGoogleVoice()) state.voice='';
  if(String(state.voice || '').startsWith('kokoro:') && !state.experimentalVoiceOptIn) state.voice='';
}
normalizeReadingVoice();
function voiceOptions(){const voices=availableVoices();if(!voices.length)return '<option value="">Device default voice</option>';const chosen=voiceFor();const rest=voices.filter(v=>!chosen||v.voiceURI!==chosen.voiceURI);return (chosen?[chosen]:[]).concat(rest).slice(0,80).map(v=>`<option value="${esc(v.voiceURI)}" ${chosen&&v.voiceURI===chosen.voiceURI?'selected':''}>${esc(v.name)}${v.lang?' · '+esc(v.lang):''}</option>`).join('')}
function stopVoiceWatchdog(){if(voiceWatchdog){clearInterval(voiceWatchdog);voiceWatchdog=null}}
function startVoiceWatchdog(){if(voiceWatchdog)return;voiceWatchdog=setInterval(()=>{if(!playbackActive||playbackPaused)return;const synth=deviceSpeechSynthesis();if(synth){if(synth.paused){try{synth.resume()}catch{}}if(synth.speaking||synth.pending){voiceLastEvent=Date.now();return}}const limit=synth?12000:45000;if(Date.now()-voiceLastEvent>limit){if(voiceIndex<voiceQueue.length-1)speakVoiceAt(voiceIndex+1);else finishPlayback()}},3000)}
function speakVoiceAt(index){const gen=playbackGeneration;const synth=deviceSpeechSynthesis();if(index>=voiceQueue.length){finishPlayback();return}const chunk=voiceQueue[index]||'';if(!chunk.trim()){speakVoiceAt(index+1);return}voiceIndex=index;const startChar=voiceStarts[index]||0;
if(!synth){if(!nativeVoice())return;nativeVoiceToken=`${gen}:${index}`;voiceLastEvent=Date.now();beginNarrationChunk(index,'native');try{if(voicePicked&&String(voicePicked.voiceURI||'').startsWith('android:')&&typeof window.EchoApp.ttsSetVoice==='function')window.EchoApp.ttsSetVoice(voicePicked.voiceURI);window.EchoApp.ttsSpeak(chunk,String(state.speed),nativeVoiceToken)}catch{voiceErrors++;if(voiceErrors>1)voiceStalled();else speakVoiceAt(index+1)}return}const u=new SpeechSynthesisUtterance(chunk);u.rate=state.speed;u.pitch=1;if(voicePicked){if(!String(voicePicked.voiceURI||'').startsWith('android:'))u.voice=voicePicked;if(voicePicked.lang)u.lang=voicePicked.lang}
u.onstart=()=>{if(playbackGeneration!==gen)return;voiceLastEvent=Date.now();voiceErrors=0;beginNarrationChunk(index,'device')};
u.onboundary=event=>{if(playbackGeneration!==gen||playbackPaused)return;voiceLastEvent=Date.now();if(narrationTiming)narrationTiming.boundaries=true;publishNarrationPosition(startChar+(event.charIndex||0),'boundary');const position=Math.min(state.playerDuration||0,((startChar+(event.charIndex||0))/voiceTotalChars)*(state.playerDuration||0));if(position>playbackBase){playbackBase=position;playbackStartedAt=Date.now();state.playerPosition=position}};
u.onend=()=>{if(playbackGeneration!==gen||playbackPaused)return;voiceLastEvent=Date.now();publishNarrationPosition(startChar+chunk.length,'chunk-end');narrationTiming=null;speakVoiceAt(index+1)};
u.onerror=event=>{voiceLastEvent=Date.now();if(playbackGeneration!==gen)return;const err=event&&event.error;if(err==='interrupted'||err==='canceled')return;voiceErrors++;if(voiceErrors>1){playbackGeneration++;stopPlaybackTimer();stopVoiceWatchdog();voiceQueue=[];voiceIndex=0;playbackActive=false;playbackPaused=true;state.playerPosition=Math.min(state.playerDuration||0,(startChar/voiceTotalChars)*(state.playerDuration||0));save();renderPlayer();notify('That voice stopped on this device. Choose another voice from your profile.');return}speakVoiceAt(index+1)};
voiceUtterance=u;utterance=u;try{synth.speak(u)}catch{voiceErrors++;if(voiceErrors>1){playbackGeneration++;stopPlaybackTimer();stopVoiceWatchdog();voiceQueue=[];voiceIndex=0;playbackActive=false;playbackPaused=true;state.playerPosition=Math.min(state.playerDuration||0,(startChar/voiceTotalChars)*(state.playerDuration||0));save();renderPlayer();notify('That voice stopped on this device. Choose another voice from your profile.')}else speakVoiceAt(index+1);return}if(synth.paused)try{synth.resume()}catch(error){console.warn('Device speech engine could not resume.',error)}}
function playbackText(b){return String(b.text||`${b.title} by ${b.author}. ${b.description}`).replace(/\r\n?/g,'\n').trim()}
function estimateDuration(text){return Math.max(1,text.trim().split(/\s+/).filter(Boolean).length/(2.5*state.speed))}
function formatTime(seconds){const n=Math.max(0,Math.floor(Number(seconds)||0));return `${Math.floor(n/60)}:${String(n%60).padStart(2,'0')}`}
function currentPlayerPosition(){if(window.echoKokoro?.selected())return state.playerPosition||0;if(playbackActive&&playbackStartedAt){const estimate=state.playerDuration||0;return Math.min(estimate,playbackBase+(Date.now()-playbackStartedAt)/1000)}return Math.max(0,Math.min(state.playerDuration||0,state.playerPosition||0))}
function updatePlayerTimeline(preview){
 const waveform=document.querySelector('[data-player-waveform]');
 if(!waveform)return;
 const duration=state.playerDuration||estimateDuration(playbackText(state.books.find(x=>x.id===state.player)||{}));
 const slider=document.querySelector('.player-seek');
 if(slider?.dataset.scrubbing && preview===undefined)return;
 const position=preview===undefined?currentPlayerPosition():preview;
 const value=Math.max(0,Math.min(duration,position));
 if(slider){
  slider.max=String(Math.max(1,Math.ceil(duration)));
  slider.value=String(Math.floor(value));
  slider.style.setProperty('--played', (100*value/Math.max(1,duration))+'%');
  slider.setAttribute('aria-valuetext',formatTime(value)+' of '+formatTime(duration));
 }
 const elapsed=document.querySelector('[data-elapsed]');
 const total=document.querySelector('[data-duration]');
 if(elapsed)elapsed.textContent=formatTime(value);
 if(total)total.textContent=formatTime(duration);
}
function stopPlaybackTimer(){if(playbackInterval){clearInterval(playbackInterval);playbackInterval=null}}
function runPlaybackTimer(){
 stopPlaybackTimer();playbackStartedAt=Date.now();playbackBase=state.playerPosition||0;playbackActive=true;playbackPaused=false;lastPlaybackSave=Date.now();
 if(narrationTiming&&narrationTiming.source!=='cloud')narrationTiming.startedAt=Date.now()-Math.max(0,(Number(state.playerCharacter)||0)-narrationTiming.start)/Math.max(1,narrationTiming.length)*narrationTiming.seconds*1000;
 playbackInterval=setInterval(()=>{
  const timing=narrationTiming;
  // Some device voices lack word events. Estimate only inside the speaking chunk;
  // never move ahead while a cloud request is still loading.
  if(timing&&timing.generation===playbackGeneration&&timing.source!=='cloud'&&!timing.boundaries){
   const fraction=Math.min(0.99,(Date.now()-timing.startedAt)/1000/Math.max(1,timing.seconds));
   publishNarrationPosition(timing.start+Math.floor(timing.length*fraction),'estimated');
  }
  state.playerPosition=currentPlayerPosition();updatePlayerTimeline();
  if(Date.now()-lastPlaybackSave>5000){save();lastPlaybackSave=Date.now()}
 },500);
}
function publishNarrationPosition(offset,source='boundary'){
 const book=state.books.find(x=>x.id===state.player);if(!book)return;
 const text=playbackText(book);const at=Math.max(0,Math.min(text.length,Math.floor(Number(offset)||0)));
 state.playerCharacter=at;
 book.progress=Math.max(Number(book.progress)||0,source==='end'?100:Math.min(99,Math.floor(at/Math.max(1,text.length)*100)));
 if(state.playerDuration){const position=at/Math.max(1,text.length)*state.playerDuration;state.playerPosition=position;playbackBase=position;playbackStartedAt=Date.now()}
 window.dispatchEvent(new CustomEvent('echo:narration-position',{detail:{bookId:book.id,offset:at,source}}));
}
function beginNarrationChunk(index,source='device'){
 const chunk=voiceQueue[index]||'';const start=voiceStarts[index]||0;
 narrationTiming={generation:playbackGeneration,index,start,length:chunk.length,startedAt:Date.now(),seconds:estimateDuration(chunk),source,boundaries:false};
 publishNarrationPosition(start,'chunk');
}
function playFromCharacter(id,offset){const book=state.books.find(item=>item.id===id);const text=book?playbackText(book):'';const at=Math.max(0,Math.floor(Number(offset)||0));return playFromPosition(id,0,at>=text.length&&text.length>0?0:at)}
function playFromPosition(id,position,exactOffset,quiet=false){
 const b=state.books.find(x=>x.id===id);if(!b)return;
 if(window.echoKokoro && !echoKokoro.allow(id))return;
 if(!window.echoKokoro?.selected()&&(!window.speechSynthesis||typeof SpeechSynthesisUtterance!=='function')&&!nativeVoice()){notify('Read aloud is not available on this device.');return}
 const text=playbackText(b)||'';if(!text.trim()){notify('This book has no text to read aloud yet.');return}
 const duration=estimateDuration(text);const target=Math.max(0,Math.min(duration,Number(position)||0));
 const exact=Number.isFinite(exactOffset);let offset=exact?Math.max(0,Math.min(text.length,Math.floor(exactOffset))):Math.floor(((target>=duration?0:target)/duration)*text.length);
 if(!exact&&offset>0&&/\S/u.test(text[offset-1]||''))while(offset<text.length&&/\S/u.test(text[offset]))offset++;
 if(!text.slice(offset).trim()){if(exact)return;offset=0}
 const chunks=window.echoKokoro?.selected() ? echoKokoro.chunksFrom(b,text,offset) : speechChunks(text.slice(offset));
 if(!chunks.length)return;
 // Invalidate old boundary/audio callbacks before cancellation can fire their events.
 ++playbackGeneration;try{window.echoKokoro?.stop();window.echoCloudPlayback?.stop()}catch{}try{if(window.speechSynthesis)window.speechSynthesis.cancel()}catch{}
 nativeVoiceStop();stopPlaybackTimer();stopVoiceWatchdog();narrationTiming=null;
 state.player=id;state.playerDuration=duration;state.playerPosition=offset/Math.max(1,text.length)*duration;state.playerCharacter=offset;
 voiceQueue=chunks;voiceStarts=[];let acc=offset;for(const chunk of chunks){voiceStarts.push(acc);acc+=chunk.length}
 voiceIndex=0;voiceTotalChars=Math.max(1,text.length);voiceErrors=0;voicePicked=voiceFor();voiceLastEvent=Date.now();playbackOffset=offset;playbackBase=state.playerPosition;playbackStartedAt=Date.now();
 playbackActive=true;playbackPaused=false;publishNarrationPosition(offset,'seek');
 if(window.echoKokoro?.selected()){echoKokoro.begin()}else if(nativeBookAvailable()){
  nativeBookToken=`book:${playbackGeneration}:${Date.now().toString(36)}:${Math.random().toString(36).slice(2,10)||'0'}`;
  try{window.EchoApp.ttsPlayBook(JSON.stringify({bookId:b.id,title:b.title,author:b.author,text,offset,rate:state.speed,duration,voiceURI:voicePicked?.voiceURI||'',cover:typeof b.cover==='string'&&b.cover.startsWith('data:image/')?b.cover:'',token:nativeBookToken}))}catch{nativeBookToken='';voiceStalled();return}
 }else{speakVoiceAt(0);startVoiceWatchdog()}
 runPlaybackTimer();save();renderPlayer();
 if(!quiet&&!window.echoKokoro?.selected()&&!String(state.voice).startsWith('cloud:'))notify(`Reading aloud with ${voicePicked?voicePicked.name:'your device voice'}.`);
}
function finishPlayback(){const book=state.books.find(x=>x.id===state.player);if(book)publishNarrationPosition(playbackText(book).length,'end');narrationTiming=null;playbackGeneration++;stopPlaybackTimer();stopVoiceWatchdog();voiceQueue=[];voiceIndex=0;playbackActive=false;playbackPaused=false;state.playerPosition=state.playerDuration;save();renderPlayer()}
function pausePlayback(){state.playerPosition=currentPlayerPosition();try{window.echoKokoro?.pause();window.echoCloudPlayback?.pause()}catch{}try{if(!window.echoKokoro?.selected()&&window.speechSynthesis)window.speechSynthesis.pause()}catch{}if(nativeBookCurrent()){try{window.EchoApp.ttsPauseBook()}catch{nativeVoiceStop()}}else nativeVoiceStop();playbackActive=false;playbackPaused=true;stopPlaybackTimer();save();renderPlayer()}
function toggleSpeech(id){const b=state.books.find(x=>x.id===id);if(!b)return;if(!window.echoKokoro?.selected()&&!("speechSynthesis"in window)&&!nativeVoice()){notify("Read aloud is unavailable in this browser.");return}if(state.player===id&&playbackActive){
 if(window.echoKokoro?.waiting()){
   ++playbackGeneration;
   echoKokoro.stop();
   narrationTiming=null;
   playbackActive=false;playbackPaused=true;
   stopPlaybackTimer();stopVoiceWatchdog();save();renderPlayer();
 }else pausePlayback();
 return
}if(state.player===id&&playbackPaused){if(nativeBookCurrent()){try{window.EchoApp.ttsResumeBook();return}catch{}}if(window.echoKokoro?.resume() || (window.echoCloudPlayback&&window.echoCloudPlayback.resume())){runPlaybackTimer();renderPlayer();return}const synth=deviceSpeechSynthesis();if(!window.echoKokoro?.selected()&&synth&&synth.paused){try{synth.resume()}catch{}runPlaybackTimer();renderPlayer();return}if(Number.isFinite(state.playerCharacter))playFromCharacter(id,state.playerCharacter);else playFromPosition(id,state.playerPosition);return}if(state.player!==id||(!playbackActive&&!playbackPaused))state.sessions++;const position=state.player===id&&state.playerPosition<state.playerDuration?state.playerPosition:0;trackActivity('listen_started',b.title);playFromPosition(id,position)}
function seekPlayback(position){const id=state.player;const b=state.books.find(x=>x.id===id);if(!b)return;const wasPlaying=playbackActive;const target=Math.max(0,Math.min(state.playerDuration,Number(position)||0));if(typeof stopUiSound==='function')stopUiSound('page');if(nativeBookCurrent()){publishNarrationPosition(Math.floor(target/Math.max(1,state.playerDuration)*playbackText(b).length),'seek');try{window.EchoApp.ttsSeekBook(target);save();renderPlayer();return}catch{}}if(wasPlaying){playFromPosition(id,target,undefined,true);return}++playbackGeneration;narrationTiming=null;try{window.echoKokoro?.stop();window.echoCloudPlayback?.stop()}catch{}try{if(window.speechSynthesis)window.speechSynthesis.cancel()}catch{}nativeVoiceStop();stopPlaybackTimer();playbackActive=false;playbackPaused=false;
 publishNarrationPosition(Math.floor(target/Math.max(1,state.playerDuration)*playbackText(b).length),'seek');
 // Keep the exact scrub time alongside the nearest character for resuming.
 state.playerPosition=target;
 save();
 renderPlayer();
}
function shiftPlayback(seconds){seekPlayback(currentPlayerPosition()+Number(seconds))}
function dateClockTimer(){updateLocalClock();clearInterval(dateClockTimer.timer);dateClockTimer.timer=setInterval(updateLocalClock,10000)}
function stopPlayback(){playbackGeneration++;narrationTiming=null;try{window.echoKokoro?.stop();window.echoCloudPlayback?.stop()}catch{}try{if(window.speechSynthesis)window.speechSynthesis.cancel()}catch{}nativeVoiceStop();stopPlaybackTimer();stopVoiceWatchdog();voiceQueue=[];voiceIndex=0;playbackActive=false;playbackPaused=false;state.player=null;state.playerPosition=0;state.playerDuration=0;state.playerCharacter=null;save();renderPlayer()}
function homeListenLabel(id) {
 if (state.player === id && playbackActive) return window.echoKokoro?.waiting() ? uiIcon('close',17)+' Cancel' : uiIcon('pause',17) + ' Pause';
 return uiIcon('headphones',17) + (state.player === id && playbackPaused ? ' Resume' : ' Listen');
}
function homeClock(now){
 return now.toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit'})+' · '+now.toLocaleDateString(undefined,{weekday:'short',day:'numeric',month:'short',year:'numeric'});
}
function homePage(){
 const now=new Date();
 const name=String(state.name||'').trim();
 const display=name && name!=='Reader' ? name : (currentUser?.name||name||'Reader');
 const books=state.books;
 const featured=books.find(b=>b.id===state.player)||books.find(b=>Number(b.progress)>0&&Number(b.progress)<100)||books[0];
 const otherBooks=featured?books.filter(book=>book.id!==featured.id):[];
 const visibleShelfBooks=otherBooks.slice(0,3);
 const additionalShelfBooks=otherBooks.slice(3,6);
 const progress=featured?Math.max(0,Math.min(100,Math.round(Number(featured.progress)||0))):0;
 return `<div class="page reader-home">
  <header class="home-heading"><div><time data-local-clock datetime="${now.toISOString()}">${esc(homeClock(now))}</time><h1><span data-greeting>${esc(greeting(now))},</span> <span>${esc(display)}</span></h1></div>${featured?`<button class="btn home-import" type="button" data-import>${uiIcon('plus',18)}<span>Add book</span></button>` : ''}</header>
  ${featured?`<section class="home-current-book" aria-labelledby="home-book-title">
   <div class="home-book-cover">${cover(featured)}</div>
   <div class="home-book-details"><span class="eyebrow">${progress===100?'Finished':progress?'Currently reading':featured.isEchoSample?'Sample book':'From your library'}</span><h2 id="home-book-title">${esc(featured.title)}</h2><p class="home-book-author">${esc(featured.author)}</p>
    <div class="home-progress-row"><span>Reading progress</span><strong>${progress}%</strong></div><div class="progress home-progress" role="progressbar" aria-label="${esc(featured.title)} reading progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progress}"><i style="width:${progress}%"></i></div>
   </div>
   ${photoCredit(featured)}<div class="home-book-actions">
    <button class="btn primary" type="button" data-read="${esc(featured.id)}">${uiIcon('library',17)} ${progress && progress<100 ? 'Continue reading' : 'Read'}</button>
    <button class="btn" type="button" data-play="${esc(featured.id)}">${homeListenLabel(featured.id)}</button>
   </div>
  </section>`:`<section class="home-empty"><div><h2>Your library is ready for a story.</h2><p>Import a book to start reading or listening.</p></div><button class="btn primary" type="button" data-import>${uiIcon('plus',18)} Import a book</button></section>`}
  ${featured && books.length>1 ? `<section class="next-reads" aria-label="More books">
    <header><h2>On your shelf</h2><a href="#books">View library &rsaquo;</a></header>
    ${visibleShelfBooks.map(book=>`
      <button type="button" data-read="${esc(book.id)}">
        <span class="next-cover">${cover(book)}</span>
        <span class="next-meta"><strong>${esc(book.title)}</strong><span>${esc(book.author || 'Your collection')}</span></span>
        <small>${Number(book.progress)>=100?'Finished':Number(book.progress)>0?Math.round(book.progress)+'%':'Read'}</small>
      </button>${photoCredit(book)}`).join('')}
  </section>` : ''}
  ${additionalShelfBooks.length ? `<section class="home-shelf" aria-labelledby="home-more-title">
    <div class="section-head"><h2 id="home-more-title">More to explore</h2><a href="#discover">Discover more &rsaquo;</a></div>
    <div class="home-shelf-carousel" data-home-shelf-carousel role="group" aria-roledescription="carousel" aria-label="More books from your shelf">
      <div class="home-shelf-track">
        ${additionalShelfBooks.map((book,index)=>`<div class="home-shelf-slide" role="group" aria-roledescription="slide" aria-label="${index+1} of ${additionalShelfBooks.length}" aria-hidden="${index!==0}" ${index?'inert':''}>
          <button class="home-shelf-card" type="button" data-read="${esc(book.id)}">
            <span class="home-shelf-thumb">${cover(book)}</span>
            <span class="home-shelf-meta"><strong>${esc(book.title)}</strong><small>${esc(book.author || 'Your collection')}</small></span>
          </button>
        </div>`).join('')}
      </div>
    </div>
    ${additionalShelfBooks.length>1?`<div class="home-shelf-controls" role="group" aria-label="Slideshow controls">
      <button type="button" data-home-shelf-step="-1" aria-label="Previous book">&lsaquo;</button>
      <div class="home-shelf-dots">${additionalShelfBooks.map((book,index)=>`<button type="button" data-home-shelf-to="${index}" aria-label="Show book ${index+1} of ${additionalShelfBooks.length}" ${index===0?'aria-current="true"':''}></button>`).join('')}</div>
      <button type="button" data-home-shelf-toggle aria-label="Pause slideshow" aria-pressed="false">Pause</button>
      <button type="button" data-home-shelf-step="1" aria-label="Next book">&rsaquo;</button>
    </div>`:''}
  </section>` : ''}
 </div>`;
}
function booksPage(){
 const allBooks=Array.isArray(state.books)?state.books:[];
 const filtered=allBooks.filter(book=>activeFilter==='All'||(activeFilter==='In progress'?Number(book.progress)>0&&Number(book.progress)<100:activeFilter==='Downloaded'?Boolean(window.echoAudiobook?.offlineStatus?.(book.id)):activeFilter==='Saved'?(state.savedBookIds||[]).includes(book.id):state.favorites.includes(book.id)));
 const books=filtered.slice().sort((a,b)=>{
  if(activeSort==='progress')return (Number(b.progress)||0)-(Number(a.progress)||0)||String(a.title||'').localeCompare(String(b.title||''));
  if(activeSort==='recent')return allBooks.indexOf(a)-allBooks.indexOf(b);
  return String(a.title||'').localeCompare(String(b.title||''));
 });
 const nextSort={title:'progress',progress:'recent',recent:'title'}[activeSort]||'title';
 const sortLabel={title:'Title',progress:'Progress',recent:'Recently added'}[activeSort]||'Title';
 return `<div class="page library-page">
  <h1>Library</h1>
  <nav class="library-view-tabs" aria-label="Library views"><a href="#books" aria-current="page">${uiIcon('library',17)} My books</a><a href="#discover">${uiIcon('compass',17)} Discover</a></nav>
  <div class="library-toolbar"><button class="btn primary" type="button" data-import>${uiIcon('plus',17)} Add a book</button><span>EPUB, TXT, Markdown and text-based PDF</span></div>
  <section class="library-collection" aria-labelledby="library-title">
   <div class="library-section-heading"><div><h2 id="library-title">Your collection</h2><span>${books.length} ${books.length===1?'title':'titles'}</span></div><button class="btn library-sort" type="button" data-sort data-next-sort="${nextSort}">${uiIcon('sliders',16)} Sort: ${sortLabel}</button></div>
   <div class="filters" role="group" aria-label="Filter library">${['All','In progress','Favorites','Saved','Downloaded'].map(filter=>`<button type="button" class="chip ${activeFilter===filter?'active':''}" data-filter="${filter}" aria-pressed="${activeFilter===filter}">${filter}</button>`).join('')}</div>
   ${books.length?`<div class="grid books">${books.map(card).join('')}</div>`:`<div class="library-empty"><span>${uiIcon(activeFilter==='All'?'library':'search',26)}</span><strong>${activeFilter==='All'?'Your library is empty':'No books in this view'}</strong><p>${activeFilter==='All'?'Add a book to begin reading and listening.':'Try another filter or add a book to your collection.'}</p>${activeFilter==='All'?`<button class="btn primary" type="button" data-import>${uiIcon('plus',17)} Add a book</button>`:''}</div>`}
  </section>
 </div>`;
}
function personalLibraryBooks(){return (Array.isArray(state.books)?state.books:[]).filter(book=>book&&(book.isUserBook||book.genre==='Imported book'||String(book.id||'').startsWith('import-')))}
function readingLocalDate(){const now=new Date();return `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`}
function readingPlanProgress(plan){const days=Math.max(1,Math.min(365,Math.floor(Number(plan.days)||7)));const done=Math.max(0,Math.min(days,Math.floor(Number(plan.done)||0)));return {days,done,percent:Math.round(done/days*100),complete:done===days}}
function plansPage(){
  const plans=Array.isArray(state.plans)?state.plans:[],today=readingLocalDate(),completeCount=plans.filter(plan=>readingPlanProgress(plan).complete).length;
  const logged=plans.reduce((total,plan)=>total+readingPlanProgress(plan).done,0),books=personalLibraryBooks();
  return `<div class="page reading-plans">
    <header class="reading-plans-heading"><div>${heading('YOUR READING RHYTHM','Reading plans','A little time for a story. A rhythm that belongs to you.')}</div><button class="btn primary" data-create-reading-plan aria-label="Create a reading plan">${uiIcon('plus',18)}<span>Create a plan</span></button></header>
    <section class="reading-plans-hero" aria-label="Your reading plan summary"><div class="reading-plans-hero-copy"><span class="reading-plans-kicker">ONE CHAPTER AT A TIME</span><h2>Small moments.<br><span>Stories that stay.</span></h2><p>Choose a gentle goal and log the days you spend reading or listening. Missing a day never resets your progress.</p><div class="reading-plans-summary"><div><strong>${plans.length-completeCount}</strong><span>Active ${plans.length-completeCount===1?'plan':'plans'}</span></div><div><strong>${logged}</strong><span>Days logged</span></div><div><strong>${completeCount}</strong><span>Completed</span></div></div></div><div class="reading-plans-hero-art" aria-hidden="true"><div class="reading-plans-hero-ring">${uiIcon('headphones',48)}<span>A little, often.</span></div><i></i><i></i></div></section>
    <details class="reading-plans-create" id="reading-plan-create"><summary>${uiIcon('plus',18)} Build your next reading ritual <span>Set your own pace</span></summary><form data-reading-plan-form><div class="reading-plans-form-grid"><label>Plan name<input name="title" required maxlength="80" placeholder="A chapter before bed" autocomplete="off"></label><label>Number of reading days<input name="days" type="number" min="1" max="365" step="1" value="7" required></label><label>Minutes per reading day<input name="minutes" type="number" min="1" max="240" step="1" value="15" required></label><label>A book to return to<select name="book"><option value="">Any book in my library</option>${books.map(book=>`<option value="${esc(book.id)}">${esc(book.title)}</option>`).join('')}</select></label></div><div class="reading-plans-form-footer"><p>New plans begin at zero. Log a reading day when you finish your session.</p><button class="btn primary" type="submit">${uiIcon('check',17)} Create reading plan</button></div></form></details>
    <section class="reading-plans-list section"><div class="section-head"><div><span class="reading-plans-kicker">MADE BY YOU</span><h2>Your rituals</h2></div><span class="reading-plans-list-count">${plans.length} ${plans.length===1?'plan':'plans'}</span></div>${plans.length?`<div class="reading-plans-grid">${plans.map(plan=>{const progress=readingPlanProgress(plan),doneToday=Array.isArray(plan.completedDates)&&plan.completedDates.includes(today),book=state.books.find(item=>item.id===plan.bookId);return `<article class="reading-plans-card ${progress.complete?'is-complete':''}"><div class="reading-plans-card-top"><span class="reading-plans-plan-icon">${uiIcon(progress.complete?'check':'calendar',21)}</span><span class="reading-plans-badge">${progress.complete?'Complete':doneToday?'Logged today':'Your pace'}</span><button class="reading-plans-remove" data-delete-reading-plan="${esc(plan.id)}" aria-label="Remove ${esc(plan.title)}">${uiIcon('close',17)}</button></div><h3>${esc(plan.title)}</h3><p>${plan.minutes?`${Math.max(1,Math.min(240,Number(plan.minutes)||15))} minutes on each reading day.`:esc(plan.detail||'Make a little room for a story.')}</p>${book?`<div class="reading-plans-linked-book">${uiIcon('library',15)}<span>${esc(book.title)}</span></div>`:''}<div class="reading-plans-progress-label"><span><strong>${progress.done}</strong> of ${progress.days} reading ${progress.days === 1 ? "day" : "days"}</span><strong>${progress.percent}%</strong></div><div class="reading-plans-progress" role="progressbar" aria-label="${esc(plan.title)} progress" aria-valuemin="0" aria-valuemax="${progress.days}" aria-valuenow="${progress.done}"><i style="width:${progress.percent}%"></i></div><button class="btn ${doneToday?'':'primary'} reading-plans-log" data-log-reading-day="${esc(plan.id)}" ${progress.complete&&!doneToday?'disabled':''}>${uiIcon(doneToday?'check':progress.complete?'check':'plus',17)}<span>${doneToday?'Logged today · Undo':progress.complete?'Plan complete':'Log a reading day'}</span></button></article>`}).join('')}</div>`:`<div class="reading-plans-empty"><span>${uiIcon('calendar',30)}</span><h3>Your next ritual starts here.</h3><p>A few minutes, a favourite book, and a goal that fits your day.</p><button class="btn primary" data-create-reading-plan>${uiIcon('plus',17)} Create your first plan</button></div>`}</section>
    <aside class="reading-plans-note">${uiIcon('bookmark',20)}<div><strong>There is no falling behind.</strong><p>Your plan counts the reading days you log. It is a personal goal, separate from your membership or narration allowance.</p></div></aside>
  </div>`;
}
function canEditPersonalLibrary(){if(currentUser&&!userCan('platform.sync')){notify('This account has read-only access.');return false}return true}
document.addEventListener('click',event=>{
  const trigger=event.target.closest('[data-create-reading-plan],[data-delete-reading-plan],[data-log-reading-day]');if(!trigger)return;
  if(trigger.hasAttribute('data-create-reading-plan')){const panel=document.querySelector('#reading-plan-create');if(panel){panel.open=true;panel.querySelector('input[name="title"]')?.focus();panel.scrollIntoView({block:'center',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'})}return}
  if(!canEditPersonalLibrary())return;
  if(trigger.hasAttribute('data-delete-reading-plan')){const id=trigger.dataset.deleteReadingPlan,plan=state.plans.find(item=>item.id===id);if(!plan||!confirm(`Remove “${plan.title}” and its recorded progress?`))return;state.plans=state.plans.filter(item=>item.id!==id);save();render();notify('Reading plan removed.');return}
  const plan=state.plans.find(item=>item.id===trigger.dataset.logReadingDay);if(!plan)return;const progress=readingPlanProgress(plan),date=readingLocalDate(),dates=Array.isArray(plan.completedDates)?plan.completedDates:[],index=dates.indexOf(date);if(index>=0){dates.splice(index,1);plan.done=Math.max(0,progress.done-1);plan.completedDates=dates;save();render();notify('Today’s reading day was undone.');return}if(progress.complete)return;plan.completedDates=[...dates,date];plan.done=progress.done+1;save();render();if(plan.done>=progress.days)celebratePlan(plan.title);else notify('One more day with a story. Your progress is saved.');
});
document.addEventListener('submit',event=>{const form=event.target;if(!form.matches('[data-reading-plan-form]'))return;event.preventDefault();if(!canEditPersonalLibrary()||!form.reportValidity())return;const values=new FormData(form),title=String(values.get('title')||'').trim().slice(0,80),days=Number(values.get('days')),minutes=Number(values.get('minutes')),bookId=String(values.get('book')||'');if(!title||!Number.isInteger(days)||days<1||days>365||!Number.isInteger(minutes)||minutes<1||minutes>240)return;const book=personalLibraryBooks().find(item=>item.id===bookId);state.plans=Array.isArray(state.plans)?state.plans:[];state.plans.unshift({id:'p'+Date.now()+Math.random().toString(16).slice(2,6),title,detail:`${minutes} minutes on each reading day.`,days,minutes,done:0,tag:'YOUR PLAN',completedDates:[],...(book?{bookId:book.id}:{})});save();render();notify('Your reading plan is ready. Start whenever you are.');});
function pricingPage(){return `<div class="page" id="membership-page"><div class="empty">Loading membership…</div></div>`}
const PERSONAL_LIBRARY_MOODS=['Atmospheric','Thoughtful','Restful','Mysterious','Hopeful'];
let personalDiscover={query:'',mood:'All',status:'all'};
function personalDiscoverResults(){const all=personalLibraryBooks(),query=personalDiscover.query.trim().toLocaleLowerCase();return all.filter(book=>{const progress=Math.max(0,Math.min(100,Number(book.progress)||0));return (personalDiscover.mood==='All'||book.mood===personalDiscover.mood)&&(personalDiscover.status==='all'||personalDiscover.status==='unread'&&progress===0||personalDiscover.status==='reading'&&progress>0&&progress<100||personalDiscover.status==='finished'&&progress===100||personalDiscover.status==='saved'&&(state.savedBookIds||[]).includes(book.id))&&(!query||[book.title,book.author,book.genre,book.mood].filter(Boolean).join(' ').toLocaleLowerCase().includes(query))})}
function discoverPage(motion='enter'){const all=personalLibraryBooks(),found=personalDiscoverResults(),unassigned=all.filter(book=>!PERSONAL_LIBRARY_MOODS.includes(book.mood)).length;return `<div class="page library-discover" data-motion="${motion}">
  <header class="library-discover-heading"><div><h1>Discover</h1></div><button class="btn primary" data-import aria-label="Import a book">${uiIcon('plus',18)}<span>Add a book</span></button></header>
  <nav class="library-view-tabs" aria-label="Library views"><a href="#books">${uiIcon('library',17)} My books</a><a href="#discover" aria-current="page">${uiIcon('compass',17)} Discover</a></nav>
  <section class="library-discover-controls" aria-label="Filter your personal library"><div class="library-discover-search-row"><label class="library-discover-search">${uiIcon('search',19)}<input data-personal-library-search type="search" placeholder="Find a title, author or mood" value="${esc(personalDiscover.query)}" aria-label="Search your imported books" autocomplete="off"></label><label class="library-discover-status"><span class="sr-only">Reading status</span><select data-personal-library-status aria-label="Reading status">${[['all','All reading statuses'],['unread','Not started'],['reading','In progress'],['finished','Finished'],['saved','Saved books']].map(([value,label])=>`<option value="${value}" ${personalDiscover.status===value?'selected':''}>${label}</option>`).join('')}</select></label></div><div class="library-discover-mood-heading"><span>Browse by mood</span><span>You set each book’s mood</span></div><div class="library-discover-moods" role="group" aria-label="Book mood">${['All',...PERSONAL_LIBRARY_MOODS].map(mood=>{const count=mood==='All'?all.length:all.filter(book=>book.mood===mood).length;return `<button class="library-discover-mood ${personalDiscover.mood===mood?'is-active':''}" data-personal-library-mood="${mood}" aria-pressed="${personalDiscover.mood===mood}"><span>${mood==='All'?'All books':mood}</span><span class="library-discover-mood-count">${count}</span></button>`}).join('')}</div>${unassigned?`<p class="library-discover-mood-help">${uiIcon('sliders',14)} ${unassigned} ${unassigned===1?'book has':'books have'} no mood yet. Choose one below each cover, or keep browsing All books.</p>`:''}</section>
  <section class="library-discover-results" aria-labelledby="personal-library-results-title"><div class="section-head"><div><h2 id="personal-library-results-title">${personalDiscover.mood==='All'?'From your shelf':esc(personalDiscover.mood)+' reads'}</h2></div><span class="library-discover-count" role="status" aria-live="polite">${found.length} ${found.length===1?'book':'books'}</span></div>${found.length?`<div class="library-discover-grid">${found.map(book=>{const progress=Math.max(0,Math.min(100,Number(book.progress)||0));return `<article class="library-discover-book"><button class="library-discover-book-open" data-open="${esc(book.id)}" aria-label="Open ${esc(book.title)}">${cover(book)}<span class="library-discover-book-overlay">${uiIcon('arrowRight',19)}</span></button><div class="library-discover-book-details">${photoCredit(book)}<h3>${esc(book.title)}</h3><span>${esc(book.author||'Your collection')}</span><div class="library-discover-book-progress"><span>${progress===0?'Ready to begin':progress===100?'Finished':Math.round(progress)+'% read'}</span>${(state.savedBookIds||[]).includes(book.id)?uiIcon('bookmark',13):''}</div><label class="library-discover-book-mood"><span class="sr-only">Mood for ${esc(book.title)}</span><select data-personal-book-mood="${esc(book.id)}" aria-label="Mood for ${esc(book.title)}"><option value="">Set a mood</option>${PERSONAL_LIBRARY_MOODS.map(mood=>`<option value="${mood}" ${book.mood===mood?'selected':''}>${mood}</option>`).join('')}</select></label></div></article>`}).join('')}</div>`:`<div class="library-discover-empty"><span>${uiIcon(all.length?'search':'library',32)}</span><h3>${all.length?'No books in this view yet.':'Make this shelf your own.'}</h3><p>${all.length?'Try a different mood, reading status, or search. Books without a mood are always available under All books.':'Import your first EPUB, TXT, Markdown or text-based PDF book. Discover will help you explore your own collection.'}</p>${all.length?`<button class="btn" data-personal-library-reset>${uiIcon('sliders',17)} Clear filters</button>`:`<button class="btn primary" data-import>${uiIcon('plus',17)} Import your first book</button>`}</div>`}</section>
 </div>`}
function renderPersonalDiscover(preserveSearch=false){const input=document.querySelector('[data-personal-library-search]'),focused=preserveSearch&&document.activeElement===input,position=focused?input.selectionStart:null;document.querySelector('#view').innerHTML=discoverPage(preserveSearch?'search':'filter');if(focused){const next=document.querySelector('[data-personal-library-search]');next?.focus();if(position!==null)try{next.setSelectionRange(position,position)}catch{}}}
document.addEventListener('click',event=>{const trigger=event.target.closest('[data-personal-library-mood],[data-personal-library-reset]');if(!trigger)return;if(trigger.hasAttribute('data-personal-library-reset'))personalDiscover={query:'',mood:'All',status:'all'};else personalDiscover.mood=trigger.dataset.personalLibraryMood;renderPersonalDiscover();});
document.addEventListener('input',event=>{if(!event.target.matches('[data-personal-library-search]'))return;personalDiscover.query=event.target.value;renderPersonalDiscover(true)});
document.addEventListener('change',event=>{if(event.target.matches('[data-personal-library-status]')){personalDiscover.status=event.target.value;renderPersonalDiscover();return}if(!event.target.matches('[data-personal-book-mood]'))return;if(!canEditPersonalLibrary()){renderPersonalDiscover();return}const book=personalLibraryBooks().find(item=>item.id===event.target.dataset.personalBookMood);if(!book)return;const mood=event.target.value;if(mood&&!PERSONAL_LIBRARY_MOODS.includes(mood))return;book.mood=mood;save();renderPersonalDiscover();notify(mood?`Mood set to ${mood}.`:'Mood label removed.');});
function googleAccountControl(){return ''}
function youPage(){
 const readingTime=typeof window.formatReadingTime==='function'?window.formatReadingTime(state.minutes):Math.floor(Number(state.minutes)||0)+'m';
 const initial=esc(state.name.trim()[0]?.toUpperCase()||'E');
 const membership=(currentUser?.plan_name||(currentUser?.echo_pro_plus?'EchoReader Pro Plus':currentUser?.echo_plus?'EchoReader Plus':'EchoReader Free')).toUpperCase();
 return `<div class="page profile-page">${heading('YOUR ECHO READER','Your profile','Your reading life, preferences and account details.')}
  <section class="profile-hero">
   <div class="profile-identity">
    <div class="profile-mark ${state.avatar?'has-photo':''}">${state.avatar?`<img src="${esc(state.avatar)}" alt="${esc(state.name)} profile picture">`:initial}</div>
    <div class="profile-copy"><span class="eyebrow">YOUR READING ROOM</span><h2>${esc(state.name)}</h2><p>${esc(currentUser?.email||'Your personal reading space')}</p>
     <div class="profile-actions"><button class="muted-link" data-avatar-upload>${state.avatar?'Change profile picture':'Upload profile picture'}</button>${state.avatar?'<button class="muted-link" data-remove-avatar>Remove picture</button>':''}<button class="muted-link" data-rename>Change display name</button></div>
    </div>
   </div>
   <div class="account-card">
    <span class="eyebrow">ACCOUNT</span><span class="tag">${membership}</span>
    ${currentUser?.email?`<span class="account-email">${esc(currentUser.email)}</span>`:'<span class="account-email">Saved on this device</span>'}
    <div class="account-links">${currentUser?.is_admin?'<a class="muted-link" href="#admin">Admin dashboard</a>':''}<a class="muted-link" href="#pricing">Plans &amp; pricing</a>${googleAccountControl()}<button class="muted-link" data-open-inbox>Inbox &amp; support</button></div>
   </div>
  </section>
  <section class="section grid cards profile-stats" aria-label="Your reading activity">
   <div class="metric"><span class="metric-icon">${uiIcon('clock',18)}</span><strong data-reading-time>${readingTime}</strong><span>TIME WITH STORIES</span></div>
   <div class="metric"><span class="metric-icon">${uiIcon('headphones',18)}</span><strong>${state.sessions}</strong><span>READING SESSIONS</span></div>
   <div class="metric"><span class="metric-icon">${uiIcon('library',18)}</span><strong>${state.books.length}</strong><span>BOOKS ON YOUR SHELF</span></div>
  </section>
  <section class="section panel profile-plans"><div><span class="eyebrow">YOUR ROUTINE</span><h3>Reading plans</h3><p>Set a reading goal and track the days you spend with a book.</p></div><a class="btn" href="#plans">${uiIcon('calendar',17)} View plans</a></section>
  <section class="section panel profile-settings">
   <div class="profile-section-heading"><div><span class="eyebrow">MAKE IT YOURS</span><h3>Reading preferences</h3></div><p>Your choices are saved automatically.</p></div>
   <div class="profile-setting-row"><div><strong>Speech speed</strong><span>Set the pace for read-aloud narration.</span></div><label class="profile-setting-control" for="speed-setting"><select id="speed-setting" aria-label="Speech speed">${[0.75,0.9,1,1.1,1.25,1.5].map(x=>`<option value="${x}" ${state.speed===x?'selected':''}>${x}×</option>`).join('')}</select></label></div>
   <button type="button" class="reader-settings-link" data-voice-picker-open aria-haspopup="dialog" aria-controls="voice-picker-dialog">
    <span class="reader-settings-link-icon">${uiIcon('headphones',20)}</span><span><strong>Voice settings</strong><small data-voice-current>${esc(voiceLabelFor(state.voice))}</small></span>${uiIcon('chevronRight',18)}
   </button>
   <select id="voice-setting" aria-label="Reading voice" hidden>${voiceOptions()}</select>
   <button type="button" class="reader-settings-link" data-profile-storage-open aria-haspopup="dialog" aria-controls="audiobook-storage-dialog">
    <span class="reader-settings-link-icon">${uiIcon('library',20)}</span><span><strong>Audiobook storage</strong><small>Manage downloads and audio quality</small></span>${uiIcon('chevronRight',18)}
   </button>
  </section>
  <section class="section panel profile-support">
   <div><span class="eyebrow">YOUR LIBRARY</span><h3>Take your books with you</h3><p>Keep a copy of your books and reading plans whenever you need one.</p></div><button class="btn small" data-export>${uiIcon('upload',16)} Export library</button>
  </section>
  ${currentUser?'<section class="section profile-signout"><div><strong>Sign out</strong><span>End your Echo Reader session on this device.</span></div><button class="btn profile-logout" type="button" data-logout>Log out</button></section>':''}
  <div class="page-foot">Your account keeps your library and reading progress together.</div>
 </div>`
}
function searchPage(q){const found=state.books.filter(b=>(b.title+' '+b.author+' '+b.genre+' '+b.tone).toLowerCase().includes(q));return `<div class="page">${heading('SEARCH','Results for “'+esc(q)+'”',`${found.length} ${found.length===1?'story':'stories'} in your local collection`)}<div class="grid books">${found.map(card).join('')}</div>${!found.length?`<div class="empty"><h3>No matching titles</h3><p>Try another title, author, or mood.</p></div>`:''}</div>`}
function renderPlayer(){
 const homeControl = document.querySelector('.home-book-actions [data-play]');
 if (homeControl) homeControl.innerHTML = homeListenLabel(homeControl.dataset.play);
 const el=document.querySelector('#player');
 const b=state.books.find(x=>x.id===state.player);
 if(!el)return;
 document.body.classList.toggle('has-player',Boolean(b));
 if(!b){refreshReaderTransport();if(window.readerMotion&&typeof window.readerMotion.hidePlayer==='function')window.readerMotion.hidePlayer(el);else el.hidden=true;return}
 const duration=Math.max(1,Number(state.playerDuration)||estimateDuration(playbackText(b)));
 const position=Math.max(0,Math.min(duration,Number(currentPlayerPosition())||0));
 const finished=position>=duration&&!playbackActive&&!playbackPaused;
 const status=window.echoKokoro?.waiting()?'Preparing voice':playbackActive?'Now listening':finished?'Listening complete':playbackPaused?'Paused':'Ready to listen';
 const preparing=window.echoKokoro?.waiting();
 const action=preparing?'Cancel narration':playbackActive?'Pause narration':finished?'Replay narration':position>0?'Resume narration':'Play narration';
 const icon=(name,size=20)=>typeof uiIcon==='function'?uiIcon(name,size):'';
 el.hidden=false;
 el.dataset.playbackState=playbackActive?'playing':playbackPaused?'paused':'ready';
 el.setAttribute('aria-label','Narration player');
 el.innerHTML=`
  <div class="player-heading">
   <button type="button" class="player-art" data-read="${esc(b.id)}" aria-label="Open ${esc(b.title)}"><span aria-hidden="true">${cover(b)}</span></button>
   <div class="player-info">
    <span class="player-eyebrow"><i aria-hidden="true"></i>${status}</span>
    <button type="button" class="player-book" data-read="${esc(b.id)}" title="${esc(b.title)}">${esc(b.title)}</button>
    <span class="player-author">${esc(window.echoKokoro?.selected()?echoKokoro.label():b.author)}</span>
   </div>
   <button type="button" class="player-close" data-stop aria-label="Stop narration and close player" title="Stop and close">${icon('close',18)}</button>
  </div>
  <div class="player-session">
   <div class="player-timeline">
    <div class="narration-visual" data-player-waveform aria-hidden="true"></div>
    <input class="player-seek" type="range" min="0" step="1" aria-label="Narration position">
    <div class="player-times"><span data-elapsed>${formatTime(position)}</span><span data-duration>${formatTime(duration)}</span></div>${photoCredit(b)}
   </div>
   <div class="player-controls">
    <div class="player-buttons" role="group" aria-label="Narration controls">
     <button type="button" class="player-skip" data-seek-step="-10" aria-label="Back 10 seconds" title="Back 10 seconds">${icon('skipBack',20)}<small>10</small></button>
     <button type="button" class="player-play" data-listen="${esc(b.id)}" aria-label="${action}" title="${action}">${icon(preparing?'close':playbackActive?'pause':'play',22)}</button>
     <button type="button" class="player-skip" data-seek-step="10" aria-label="Forward 10 seconds" title="Forward 10 seconds">${icon('skipForward',20)}<small>10</small></button>
    </div>
    <button type="button" class="player-open" data-read="${esc(b.id)}" aria-label="Open book reader">${icon('arrowRight',18)}</button>
   </div>
  </div>`;
 updatePlayerTimeline();
 refreshReaderTransport();
 if(window.readerMotion&&typeof window.readerMotion.showPlayer==='function'){window.readerMotion.showPlayer(el,b.id);updatePlayerTimeline()}
}
function refreshReaderTransport(){
 const button=document.querySelector('#reader-content [data-listen]');if(!button)return;
 const same=state.player===button.dataset.listen;const playing=same&&playbackActive;
 const preparing=playing && window.echoKokoro?.waiting();
 const label=preparing?'Cancel':playing?'Pause':same&&(playbackPaused||state.playerPosition>0)?'Resume':'Listen';
 button.innerHTML=uiIcon(preparing?'close':playing?'pause':'play',16)+' '+label;
 button.setAttribute('aria-label',label+' narration');
 window.echoKokoro?.syncStatus();
}
function voiceLabelFor(value){try{const tmp=document.createElement('div');tmp.innerHTML=voiceOptions();const opts=Array.from(tmp.querySelectorAll('option'));const hit=opts.find(o=>o.value===value)||opts.find(o=>o.selected)||opts[0];return hit?hit.textContent.trim():'Choose a voice'}catch{return 'Choose a voice'}}
function openReader(id,paged=false){const b=state.books.find(x=>x.id===id);if(!b)return;activeBook=b;const d=document.querySelector('#reader-dialog');document.querySelector('#reader-content').innerHTML=`<div class="reader-head"><strong>${esc(b.title)}</strong><div class="reader-toolbar"><div class="reader-voice-picker"><button type="button" class="reader-voice-chip" data-voice-picker-open aria-haspopup="dialog" aria-controls="voice-picker-dialog" aria-label="Change narrator voice"><span class="reader-voice-chip-label" aria-hidden="true">Narrator</span><span class="reader-voice-current" data-voice-current>${esc(voiceLabelFor(state.voice))}</span><span class="reader-voice-chevron" aria-hidden="true">▾</span></button><select id="reader-voice" class="reader-voice-native" tabindex="-1" aria-hidden="true">${voiceOptions()}</select></div><select id="reader-speed" aria-label="Narration speed">${[0.75,0.9,1,1.1,1.25,1.5].map(x=>`<option value="${x}" ${state.speed===x?'selected':''}>${x}×</option>`).join('')}</select><button class="btn small primary" data-listen="${esc(b.id)}">${uiIcon('play',16)} Listen</button><button class="btn small" data-close-reader>Close</button></div><div class="voice-wait" hidden><span role="status" data-voice-status="${esc(b.id)}"></span><button type="button" data-kokoro-all hidden>Prepare all</button><button type="button" data-kokoro-clear hidden>Clear saved audio</button><button type="button" data-use-device>Use device voice</button></div></div><article class="reader-body">${paged && b.text?'':esc(b.text||'This book has no readable text yet. Import a .epub, .txt, .md or .pdf book to read it here.')}</article>`;window.echoVoicePicker?.sync?.();if(!d.open)d.showModal();refreshReaderTransport();if(typeof mountLibraryActions==='function')mountLibraryActions()}
function hideSplash(){try{if(window.echoHideSplash)window.echoHideSplash()}catch{}}
function notify(s){if(typeof recordReaderNotification==='function')recordReaderNotification(s);playUiSound('notification');const t=document.querySelector('#toast');t.textContent=s;t.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.classList.remove('show'),2600)}
function openBook(id){const b=state.books.find(x=>x.id===id);if(!b)return;state.sessions++;save();trackActivity('book_open',b.title);location.hash=`read/${encodeURIComponent(id)}`}
function download(name,data,type){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data],{type}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)}
document.addEventListener('click',e=>{const t=e.target.closest('[data-sort]');if(!t)return;e.preventDefault();e.stopImmediatePropagation();activeSort=t.dataset.nextSort||'title';render();notify(`Sorted by ${activeSort==='recent'?'recently added':activeSort}.`)},true);
document.addEventListener('click',e=>{const t=e.target.closest('button,a,[data-open]');if(!t)return;if(t.dataset.planRequest){planRequest(t.dataset.planRequest);return}if(t.dataset.avatarUpload!==undefined){document.querySelector('#avatar-picker').click();return}if(t.dataset.removeAvatar!==undefined){state.avatar=null;save();render();notify('Profile picture removed.');return}if(t.dataset.seekStep!==undefined){shiftPlayback(t.dataset.seekStep);return}if(t.dataset.route){location.hash=t.dataset.route;return}if(t.dataset.read){openReader(t.dataset.read);return}if(t.dataset.play||t.dataset.listen){toggleSpeech(t.dataset.play||t.dataset.listen);return}if(t.dataset.stop!==undefined){stopPlayback();return}if(t.dataset.open){openBook(t.dataset.open);return}if(t.dataset.import!==undefined){playUiSound('import');document.querySelector('#file-picker').click();return}if(t.dataset.closeReader!==undefined){closeReader();return}if(t.dataset.filter){activeFilter=t.dataset.filter;render();return}if(t.dataset.mood){activeFilter=t.dataset.mood;render();return}if(t.dataset.saveLater){state.savedBookIds=Array.isArray(state.savedBookIds)?state.savedBookIds:[];const i=state.savedBookIds.indexOf(t.dataset.saveLater);i<0?state.savedBookIds.push(t.dataset.saveLater):state.savedBookIds.splice(i,1);save();render();notify(i<0?'Saved for later.':'Removed from Saved.');return}if(t.dataset.fav){const i=state.favorites.indexOf(t.dataset.fav);i<0?state.favorites.push(t.dataset.fav):state.favorites.splice(i,1);save();render();notify(i<0?'Saved to your library.':'Removed from favorites.');return}if(t.dataset.newPlan!==undefined){const title=prompt('What would you like to call your reading plan?');if(title?.trim()){state.plans.unshift({id:'p'+Date.now(),title:title.trim(),detail:'A reading rhythm made by you.',days:7,done:0,tag:'YOUR PLAN'});save();render()}return}if(t.dataset.rename!==undefined){const name=prompt('What name should Echo Reader use?',state.name);if(name?.trim()){state.name=name.trim();save();render()}return}if(t.dataset.export!==undefined){download('echo-reader-library.json',JSON.stringify(state,null,2),'application/json');return}});
document.addEventListener('click',event=>{const waveform=event.target.closest('[data-player-waveform]');if(!waveform||event.detail===0)return;const bounds=waveform.getBoundingClientRect();if(bounds.width<=0)return;const fraction=Math.max(0,Math.min(1,(event.clientX-bounds.left)/bounds.width));seekPlayback(fraction*(Number(state.playerDuration)||1))});
document.addEventListener('input', event=>{
 const slider=event.target;
 if(!slider.matches('.player-seek'))return;
 slider.dataset.scrubbing='true';
 updatePlayerTimeline(slider.valueAsNumber);
});
document.addEventListener('change', event=>{
 const slider=event.target;
 if(!slider.matches('.player-seek'))return;
 const focused=document.activeElement===slider;
 delete slider.dataset.scrubbing;
 seekPlayback(slider.valueAsNumber);
 if(focused)document.querySelector('.player-seek')?.focus({preventScroll:true});
});
document.addEventListener('pointercancel', event=>{
 if(!event.target.matches('.player-seek'))return;
 delete event.target.dataset.scrubbing;
 updatePlayerTimeline();
});
document.addEventListener('change',e=>{if(e.target.id==='voice-setting'||e.target.id==='reader-voice'){const oldVoice=state.voice;state.voice=e.target.value||'';
if(state.voice.startsWith('cloud:')&&!canUseGoogleVoice()){state.voice=oldVoice;e.target.innerHTML=voiceOptions();return}
if(window.echoKokoro&&!echoKokoro.allow()){state.voice=oldVoice;e.target.innerHTML=voiceOptions();return}
state.experimentalVoiceOptIn=/^(kokoro|piper):/.test(state.voice);
if(playbackPaused){++playbackGeneration;window.echoKokoro?.stop();window.echoCloudPlayback?.stop();nativeVoiceStop();window.speechSynthesis?.cancel()}
save();if(state.player&&playbackActive){if(Number.isFinite(state.playerCharacter))playFromCharacter(state.player,state.playerCharacter);else playFromPosition(state.player,currentPlayerPosition())}else renderPlayer();if(window.echoKokoro?.selected()){notify((echoKokoro.brand?echoKokoro.brand():'Kokoro')+' · '+echoKokoro.selected()+' selected.');return}const picked=voiceFor();notify(picked?`Reading voice set to ${picked.name}.`:'Using the best voice on this device.');return}if(e.target.matches('[data-plan-check]')){const p=state.plans.find(x=>x.id===e.target.dataset.planCheck);if(p){p.done=Math.max(0,Math.min(p.days,p.done+(e.target.checked?1:-1)));save();render()}}if(e.target.id==='speed-setting'||e.target.id==='reader-speed'){const position=currentPlayerPosition();const wasPlaying=playbackActive;const book=state.books.find(x=>x.id===state.player);const text=book?playbackText(book):'';const character=Number.isFinite(state.playerCharacter)?state.playerCharacter:Math.floor(position/Math.max(1,state.playerDuration)*text.length);state.speed=Number(e.target.value);if(book){state.playerDuration=estimateDuration(text);state.playerPosition=character/Math.max(1,text.length)*state.playerDuration;state.playerCharacter=character;if(wasPlaying)playFromCharacter(state.player,character);else{if(playbackPaused&&window.echoKokoro?.selected()){++playbackGeneration;echoKokoro.stop()}save();renderPlayer()}}else save()}});
document.querySelector('#global-search').addEventListener('input',render);
document.querySelector('#avatar-picker').addEventListener('change',async e=>{const file=e.target.files?.[0];if(!file)return;try{state.avatar=await avatarFromFile(file);save();renderAvatar();if(route()==='you')render();notify('Profile picture updated.')}catch{notify('That image could not be opened. Try another photo.')}finally{e.target.value=''}});
document.querySelector('#reader-dialog').addEventListener('click',e=>{if(e.target.id==='reader-dialog')closeReader()});
document.querySelector('#reader-dialog').addEventListener('cancel',e=>{e.preventDefault();closeReader()});
window.addEventListener('hashchange',()=>{render();window.scrollTo(0,0)});
if('speechSynthesis'in window){loadVoices();window.speechSynthesis.onvoiceschanged=()=>{loadVoices();document.querySelectorAll('#reader-voice,#voice-setting').forEach(sel=>{if(!sel.dataset.touched)sel.innerHTML=voiceOptions()});window.echoVoicePicker?.sync?.();if(state.player)renderPlayer()}}
function renderAuth(mode='login',message=''){
  hideSplash();authMode=mode;const signup=mode==='signup';const view=document.querySelector('#auth-view');view.hidden=false;document.querySelector('.app-shell').hidden=true;if(typeof syncEchoAssistantAccess==='function')syncEchoAssistantAccess();
  view.innerHTML=`<section class="auth-card"><a class="auth-brand" href="#"><img src="echo-reader-logo.jpeg?v=echo-reader-dashboard-4" alt=""><span>Echo Reader</span></a><div class="eyebrow">YOUR PERSONAL READING ROOM</div><h1>${signup?'Create your account':'Welcome back'}</h1><p class="subtle">${signup?'Sign up to keep your books and plans together.':'Log in to continue to your books and plans.'}</p><div class="auth-tabs"><button type="button" data-auth-mode="login" class="${!signup?'active':''}">Log in</button><button type="button" data-auth-mode="signup" class="${signup?'active':''}">Sign up</button></div><form id="auth-form" novalidate>${signup?`<label>Display name<input name="name" type="text" autocomplete="name" maxlength="80" required placeholder="Your name"></label>`:''}<label>Email address<input name="email" type="email" autocomplete="${signup?'email':'username'}" maxlength="254" required placeholder="you@example.com"></label><label>Password<span class="auth-pw"><input name="password" type="password" autocomplete="${signup?'new-password':'current-password'}" minlength="10" maxlength="72" required placeholder="At least 10 characters"><button type="button" class="auth-pw-toggle" data-pw-toggle aria-label="Show password" aria-pressed="false">Show</button></span></label><div class="auth-message" role="status" aria-live="polite">${esc(message)}</div><label class="auth-agree"><input type="checkbox" data-auth-agree><span>I agree to the <button type="button" data-legal-doc="terms">Terms &amp; Conditions</button> and <button type="button" data-legal-doc="privacy">Privacy Policy</button>.</span></label><button class="btn primary auth-submit" type="submit" disabled>${signup?'Create account':'Log in'}</button></form><div class="auth-recovery-links"><button type="button" data-auth-route="recover">Forgot password?</button><button type="button" data-auth-route="recover">Didn't get the verification email?</button></div><p class="auth-privacy">Admins can see your email, book titles and progress, Echo Plus status, recent usage and support messages. Book text and profile photos are not shown.</p><div class="auth-legal"><button type="button" data-legal-doc="terms">Terms &amp; Conditions</button><span aria-hidden="true">&#183;</span><button type="button" data-legal-doc="privacy">Privacy Policy</button></div></section>`;
  refreshGoogleAuthAvailability();
}
function applyGoogleAuthStatus(){
  document.querySelectorAll('[data-google-auth],[data-google-link]').forEach(link=>{const available=googleAuthStatus==='available';link.classList.toggle('is-unavailable',!available);link.classList.toggle('is-checking',googleAuthStatus==='checking');link.setAttribute('aria-disabled',String(!available));const label=link.querySelector('span');if(label&&link.matches('[data-google-auth]'))label.textContent=available?'Continue with Google':googleAuthStatus==='checking'?'Checking Google sign-in…':'Google sign-in is available on the hosted app';});
}
async function refreshGoogleAuthAvailability(force=false){
  if(!force&&googleAuthStatusPromise){applyGoogleAuthStatus();return googleAuthStatusPromise}
  googleAuthStatus='checking';applyGoogleAuthStatus();
  googleAuthStatusPromise=(async()=>{try{const response=await fetch('/api/google_auth.php?action=status',{credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'}});let data={};try{data=await response.json()}catch{}googleAuthStatus=response.ok&&data.available===true?'available':'unavailable'}catch{googleAuthStatus='unavailable'}applyGoogleAuthStatus();return googleAuthStatus==='available'})();
  return googleAuthStatusPromise;
}
function renderRecoveryPage(){
  hideSplash();
  const view=document.querySelector('#auth-view');view.hidden=false;document.querySelector('.app-shell').hidden=true;
  view.innerHTML='<section class="auth-card"><a class="auth-brand" href="#"><img src="echo-reader-logo.jpeg?v=echo-reader-dashboard-4" alt=""><span>Echo Reader</span></a><div class="eyebrow">EMAIL &amp; ACCOUNT RECOVERY</div><h1>Get back into your account</h1><p class="subtle">Request a password reset, resend verification, or ask the support team to review an account recovery request.</p><form data-recovery-form="request_reset"><h2>Password reset</h2><label>Account email<input name="email" type="email" autocomplete="email" maxlength="254" required></label><button class="btn primary" type="submit">Send reset link</button></form><form data-recovery-form="request_verification"><h2>Email verification</h2><label>Account email<input name="email" type="email" autocomplete="email" maxlength="254" required></label><button class="btn" type="submit">Resend verification link</button></form><form data-recovery-form="request_recovery"><h2>Can not access your email?</h2><label>Registered account email<input name="email" type="email" maxlength="254" required></label><label>Safe contact email<input name="contact_email" type="email" maxlength="254" required></label><label>What happened?<textarea name="description" minlength="10" maxlength="2000" required></textarea></label><button class="btn" type="submit">Create recovery request</button></form><p class="auth-message" data-recovery-message role="status" aria-live="polite"></p><button class="btn ghost" type="button" data-auth-route="login">Back to login</button></section>'
}
function renderTokenPage(mode){
  hideSplash();
  const view=document.querySelector('#auth-view');view.hidden=false;document.querySelector('.app-shell').hidden=true;
  const token=new URLSearchParams((location.hash.split('?')[1]||'')).get('token')||'';
  const verify=mode==='verify';
  view.innerHTML='<section class="auth-card"><a class="auth-brand" href="#"><img src="echo-reader-logo.jpeg?v=echo-reader-dashboard-4" alt=""><span>Echo Reader</span></a><div class="eyebrow">SECURE ACCOUNT LINK</div><h1>'+(verify?'Verify your email':'Choose a new password')+'</h1><p class="subtle">'+(verify?'Confirm this email address to finish the account change.':'This one-time link expires after 60 minutes.')+'</p><form data-token-form="'+(verify?'verify_email':'complete_reset')+'">'+(verify?'':'<label>New password<span class="auth-pw"><input type="password" name="password" minlength="10" maxlength="72" autocomplete="new-password" required><button type="button" class="auth-pw-toggle" data-pw-toggle aria-label="Show password" aria-pressed="false">Show</button></span></label>')+'<input type="hidden" name="token" value="'+esc(token)+'"><p class="auth-message" data-token-message role="status" aria-live="polite"></p><button class="btn primary" type="submit">'+(verify?'Confirm email':'Reset password')+'</button></form><button class="btn ghost" type="button" data-auth-route="login">Back to login</button></section>'
}
function renderForcedPasswordReset(){
  hideSplash();
  const view=document.querySelector('#auth-view');view.hidden=false;document.querySelector('.app-shell').hidden=true;
  view.innerHTML='<section class="auth-card"><div class="eyebrow">SECURITY UPDATE REQUIRED</div><h1>Choose a new password</h1><p class="subtle">An administrator requires a password change before you can continue. Administrators can never see your password.</p><form data-token-form="complete_forced_reset"><label>New password<span class="auth-pw"><input type="password" name="password" minlength="10" maxlength="72" autocomplete="new-password" required><button type="button" class="auth-pw-toggle" data-pw-toggle aria-label="Show password" aria-pressed="false">Show</button></span></label><p class="auth-message" data-token-message role="status" aria-live="polite"></p><button class="btn primary" type="submit">Update password</button></form><button class="btn ghost" type="button" data-logout>Log out</button></section>'
}

async function requestJSON(url,options={}){const headers={...(options.body?{'Content-Type':'application/json'}:{}),...(options.headers||{})};const response=await fetch(url,{credentials:'same-origin',...options,headers});let data={};try{data=await response.json()}catch{}if(!response.ok)throw new Error(data.error||'The request could not be completed.');return data}
async function syncCloudNow(){if(!currentUser||!state)return;await requestJSON('/api/data.php',{method:'POST',body:JSON.stringify({state})})}
function queueCloudSave(){if(currentUser&&!userCan('platform.sync'))return;clearTimeout(syncTimer);syncTimer=setTimeout(()=>syncCloudNow().catch(()=>notify('Saved on this device. Account sync will retry when you are online.')),700)}
async function openAccount(user,created=false){currentUser=user;if(typeof syncEchoAssistantAccess==='function')syncEchoAssistantAccess();if(user?.must_reset_password){renderForcedPasswordReset();return}let cloud=null;try{if(userCan('platform.read'))cloud=await requestJSON('/api/data.php')}catch{}const userKey=`${KEY}:user-${user.id}`,saved=localStorage.getItem(userKey),legacy=localStorage.getItem(KEY);if(cloud&&cloud.state&&Array.isArray(cloud.state.books)){state={...loadState(),...cloud.state,...readerThemeState(cloud.state)}}else if(saved){try{const savedState=JSON.parse(saved);state={...loadState(),...savedState,...readerThemeState(savedState)}}catch{state=loadState()}}else{state=loadState();if(!legacy||created)state.name=user.name||state.name}normalizeReadingVoice();try{localStorage.setItem(userKey,JSON.stringify(state));if(legacy)localStorage.removeItem(KEY)}catch{}hideSplash();document.querySelector('#auth-view').hidden=true;document.querySelector('.app-shell').hidden=false;document.querySelector('#global-search').value='';render();refreshGoogleAuthAvailability();dateClockTimer();trackActivity('app_open');if(!cloud?.state&&userCan('platform.sync'))try{await syncCloudNow()}catch{notify('Account is open. Cloud sync will retry when you are online.')}}
async function startAuth(){
  if(location.hash.startsWith('#verify?')){renderTokenPage('verify');return}if(location.hash.startsWith('#reset?')){renderTokenPage('reset');return}if(location.hash==='#recover'||location.hash==='#recovery'){renderRecoveryPage();return}
  const url=new URL(location.href),googleError=url.searchParams.get('google_error'),googleLinked=url.searchParams.get('google_linked')==='1';
  const googleMessages={not_configured:'Google sign-in is not configured yet. Use email and password for now.',cancelled:'Google sign-in was cancelled.',account_link_required:'This email already has an Echo Reader account. Log in with your password, then choose Connect Google from your profile.',email_mismatch:'That Google account uses a different email address. Choose the Google account with the same email as your Echo Reader account.',account_unavailable:'This Echo Reader account is unavailable. Contact support for assistance.',failed:'Google sign-in could not be completed. Please try again.'};
  if(googleError||googleLinked){url.searchParams.delete('google_error');url.searchParams.delete('google_linked');history.replaceState(null,'',url.pathname+(url.searchParams.toString()?`?${url.searchParams}`:'')+url.hash)}
  renderAuth('login','Checking your account…');
  try{const result=await requestJSON('/api/auth.php?action=me');if(result.user){await openAccount(result.user);if(googleLinked){currentUser.google_linked=true;if(location.hash!=='#you')location.hash='you';else render();notify('Your Google account is now connected.')}else if(googleError)notify(googleMessages[googleError]||googleMessages.failed)}else renderAuth('login',googleError?(googleMessages[googleError]||googleMessages.failed):googleLinked?'Google was connected, but your session expired. Please sign in again.':'')}
  catch{renderAuth('login','Account services could not be reached. Please refresh and try again.')}
}
document.querySelector('#auth-view').addEventListener('click',e=>{
  const mode=e.target.closest('[data-auth-mode]');if(mode){renderAuth(mode.dataset.authMode);return}
  const route=e.target.closest('[data-auth-route]');if(route){if(route.dataset.authRoute==='recover')renderRecoveryPage();else renderAuth('login');return}
});
document.querySelector('#auth-view').addEventListener('change',e=>{
  const box=e.target.closest('[data-auth-agree]');if(!box)return;
  const button=box.closest('form')?.querySelector('[type="submit"]');if(button)button.disabled=!box.checked;
});
document.addEventListener('click',async e=>{const link=e.target.closest('[data-google-auth],[data-google-link]');if(!link||googleAuthStatus==='available')return;e.preventDefault();const available=await refreshGoogleAuthAvailability(true);if(available){location.assign(link.href);return}const message='Google sign-in is not available in this local preview. Open the hosted PHP app after its Google settings are added.';const status=document.querySelector('#auth-view .auth-message');if(status&&!document.querySelector('#auth-view')?.hidden)status.textContent=message;else notify(message)},true);
document.querySelector('#auth-view').addEventListener('submit',async e=>{
  const form=e.target;
  if(form.id==='auth-form'){
    e.preventDefault();
    const agreeBox=form.querySelector('[data-auth-agree]');
    if(agreeBox&&!agreeBox.checked){const agreeMsg=form.querySelector('.auth-message');if(agreeMsg)agreeMsg.textContent='Tick the box to agree to the Terms & Conditions and Privacy Policy.';agreeBox.focus();return}
const button=form.querySelector('[type="submit"]'),message=form.querySelector('.auth-message'),fields=new FormData(form),body={email:String(fields.get('email')||'').trim(),password:String(fields.get('password')||'')};
    if(authMode==='signup')body.name=String(fields.get('name')||'').trim();
    body.agreed=true;
    button.disabled=true;message.textContent=authMode==='signup'?'Creating your account…':'Logging in…';
    try{const result=await requestJSON('/api/auth.php?action='+authMode,{method:'POST',body:JSON.stringify(body)});
      if(result.verification_required){message.textContent=result.message||'Check your email for a verification link.';button.disabled=false;return}
      await openAccount(result.user,authMode==='signup')
    }catch(error){message.textContent=error.message;button.disabled=false;if(/verif/i.test(error.message||'')){const old=document.querySelector('[data-resend-verify]');if(old)old.remove();message.insertAdjacentHTML('afterend',`<button class="btn auth-resend" type="button" data-resend-verify="${esc(body.email)}">Resend verification email</button><p class="auth-hint">No email after a few minutes? Check the spam or promotions folder. Messages come from no-reply@welcomed-firebrick-dunlin-77.hostingersite.com.</p>`)}}return
  }
  if(form.matches('[data-recovery-form]')){
    e.preventDefault();const button=form.querySelector('[type="submit"]'),message=document.querySelector('[data-recovery-message]'),fields=new FormData(form),body=Object.fromEntries(fields.entries());button.disabled=true;message.textContent='Submitting securely…';
    try{const result=await requestJSON('/api/recovery.php?action='+encodeURIComponent(form.dataset.recoveryForm),{method:'POST',body:JSON.stringify(body)});message.textContent=result.message||'Your request was received.';form.reset()}
    catch(error){message.textContent=error.message}finally{button.disabled=false}return
  }
  if(form.matches('[data-token-form]')){
    e.preventDefault();const button=form.querySelector('[type="submit"]'),message=form.querySelector('[data-token-message]'),fields=new FormData(form),body=Object.fromEntries(fields.entries()),action=form.dataset.tokenForm;button.disabled=true;message.textContent='Checking the secure link…';
    try{const result=await requestJSON('/api/recovery.php?action='+encodeURIComponent(action),{method:'POST',body:JSON.stringify(body)});
      if(action==='complete_forced_reset'){message.textContent='Password updated. Opening your account…';currentUser.must_reset_password=false;await openAccount(currentUser);return}
      if(currentUser){currentUser.email_verified=true;document.querySelector('#auth-view').hidden=true;document.querySelector('.app-shell').hidden=false;location.hash='home';render();notify(result.message||'Email verified. Welcome back.');return}
      location.hash='';renderAuth('login',result.message||'Done. You can continue.');return
    }catch(error){message.textContent=error.message;button.disabled=false}return
  }
});
document.addEventListener('click',async e=>{const resend=e.target.closest('[data-resend-verify]');if(resend){const email=resend.dataset.resendVerify;resend.disabled=true;const label=resend.textContent;resend.textContent='Sending…';try{const result=await requestJSON('/api/recovery.php?action=request_verification',{method:'POST',body:JSON.stringify({email})});resend.textContent=result.message||'Verification email sent.'}catch(error){resend.disabled=false;resend.textContent=label;notify(error.message||'Could not send the verification email.')}return}
  const button=e.target.closest('[data-logout]');if(!button)return;button.disabled=true;clearTimeout(syncTimer);try{await syncCloudNow()}catch{}try{await requestJSON('/api/auth.php?action=logout',{method:'POST',body:'{}'})}catch{button.disabled=false;notify('Could not log out. Check your connection and try again.');return}currentUser=null;if(typeof syncEchoAssistantAccess==='function')syncEchoAssistantAccess();location.reload()});
// Account startup is owned by app-start.js; preview.html uses isolated example data.
window.addEventListener('online',()=>{if(currentUser)queueCloudSave()});

function adminPage(){
  if(!currentUser?.is_admin){setTimeout(()=>{location.hash='you';notify('Administrator access is required.')},0);return '<div class="page">'+heading('PRIVATE AREA','Access restricted')+'</div>'}
  return '<div class="admin-shell"><aside class="admin-sidebar"><a class="admin-brand" href="#home"><img src="echo-reader-logo.jpeg?v=echo-reader-dashboard-4" alt=""><span>Echo Reader<small>ADMIN CONSOLE</small></span></a><div class="admin-identity"><span class="admin-avatar">'+esc(currentUser.name?.[0]?.toUpperCase()||'A')+'</span><span><b>'+esc(currentUser.name)+'</b><small>Administrator</small></span></div><div class="admin-side-label">WORKSPACE</div><button class="admin-nav active" data-admin-jump="admin-overview">◈ <span>Overview</span></button><button class="admin-nav" data-admin-jump="admin-analytics">⌁ <span>Analytics</span></button><button class="admin-nav" data-admin-jump="admin-users-section">♙ <span>User accounts</span></button><button class="admin-nav" data-admin-jump="admin-recovery-center">↻ <span>Email &amp; recovery</span></button><button class="admin-nav" data-admin-jump="admin-email-center">✉ <span>Email delivery</span></button><div class="admin-side-label">ACCOUNT</div><a class="admin-nav" href="#you">↗ <span>Back to app</span></a><div class="admin-side-foot">Private admin dashboard<br><span>Echo Reader</span></div></aside><main class="admin-main"><header class="admin-topline"><div><div class="admin-breadcrumb">DASHBOARDS <span>/</span> ACCOUNT MANAGEMENT</div><h1>Account management</h1><p>Manage users, access, verification, recovery and account history.</p></div><button class="btn small" data-admin-refresh>↻ &nbsp;Refresh</button></header><section id="admin-overview" class="admin-kpis"><div id="admin-summary" class="admin-kpi-grid"><div class="admin-card empty">Loading account metrics…</div></div></section><div class="admin-analytics-grid" id="admin-analytics"><section class="admin-card admin-chart-card"><div class="admin-card-head"><div><span class="admin-kicker">READER ACTIVITY</span><h2>Active readers</h2></div><span class="admin-chart-legend"><i></i> Active <i class="legend-new"></i> New users</span></div><div id="admin-activity-chart" class="admin-chart"></div></section><section class="admin-card admin-chart-card"><div class="admin-card-head"><div><span class="admin-kicker">SERVICE HEALTH</span><h2>API response time</h2></div><span class="admin-chart-legend"><i class="legend-cyan"></i> Average ms</span></div><div id="admin-performance-chart" class="admin-chart"></div><p class="admin-footnote">API timing only. Hostinger CPU and memory metrics are not available here.</p></section><section class="admin-card admin-chart-card"><div class="admin-card-head"><div><span class="admin-kicker">READING LIBRARY</span><h2>Book progress</h2></div></div><div id="admin-library-chart" class="admin-donut-row"></div></section><section class="admin-card admin-chart-card"><div class="admin-card-head"><div><span class="admin-kicker">MEMBERSHIP</span><h2>Echo Plus</h2></div><span class="admin-manual-tag">MANUAL</span></div><div id="admin-membership-chart" class="admin-donut-row"></div><p class="admin-footnote">Member status is manually managed. No payment provider is connected.</p></section></div><section class="admin-card admin-users-card" id="admin-users-section"><div class="admin-card-head admin-users-head"><div><span class="admin-kicker">ACCOUNT DIRECTORY</span><h2>Users <small id="admin-user-count"></small></h2></div><button class="btn small primary" data-admin-create-user>+ Create user</button></div><div class="admin-filter-row"><label class="admin-search">⌕ <input id="admin-search" type="search" placeholder="Search name, email, username or ID"></label><select id="admin-status-filter" aria-label="Filter account status"><option value="">All statuses</option><option value="active">Active</option><option value="suspended">Suspended</option><option value="deactivated">Deactivated</option></select><select id="admin-role-filter" aria-label="Filter role"><option value="">All roles</option><option value="admin">Administrator</option><option value="user">User</option></select><select id="admin-verification-filter" aria-label="Filter verification"><option value="">All verification</option><option value="verified">Verified</option><option value="unverified">Unverified</option></select><label>Joined from <input id="admin-date-from" type="date"></label><label>to <input id="admin-date-to" type="date"></label><select id="admin-sort" aria-label="Sort accounts"><option value="registration">Registration date</option><option value="last_login">Last login</option><option value="activity">Account activity</option></select></div><div class="admin-table-wrap"><div id="admin-users" class="admin-user-list"><div class="empty">Loading accounts…</div></div></div><div id="admin-pages" class="admin-pages"></div></section><section class="admin-card admin-users-card admin-data-section" id="admin-recovery-center"><div class="admin-card-head"><div><span class="admin-kicker">SECURE ACCOUNT RECOVERY</span><h2>Email &amp; account recovery</h2></div><select id="recovery-status-filter"><option value="pending">Pending requests</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="all">All requests</option></select></div><div id="admin-recovery-list" class="admin-recovery-list"><div class="empty">Loading recovery requests…</div></div></section><section class="admin-card admin-users-card admin-data-section" id="admin-email-center"><div class="admin-card-head"><div><span class="admin-kicker">EMAIL MANAGEMENT</span><h2>Email delivery status</h2></div></div><p class="admin-footnote">Status shows whether the configured PHP mail transport accepted a message. Bounce reporting is not available without a connected email provider.</p><div id="admin-email-delivery" class="admin-recovery-list"><div class="empty">Loading email status…</div></div></section><div class="admin-performance-note">Passwords are never shown to administrators. Recovery links use one-time expiring tokens. Sensitive actions require administrator password verification and are recorded in account history.</div></main><aside class="admin-right-rail"><section id="admin-support"><div class="admin-rail-head"><div><span class="admin-kicker">LIVE FEED</span><h2>Notifications</h2></div><span class="admin-live-dot"></span></div><div id="admin-notifications" class="admin-feed"><div class="empty">Loading activity…</div></div></section><section class="admin-support-section"><div class="admin-rail-head"><div><span class="admin-kicker">INBOX</span><h2>Support messages</h2></div></div><div id="admin-support-list" class="admin-support-list"><div class="empty">Loading messages…</div></div></section></aside><dialog id="admin-profile-dialog" class="admin-profile-dialog"><div id="admin-profile-content"><div class="empty">Loading account profile…</div></div></dialog></div>'
}
function adminLineChart(series, lines, labels) {
  const w=640,h=210,pad=28, all=series.flatMap(x=>lines.map(l=>Number(x[l.key])||0)),max=Math.max(1,...all), step=(w-pad*2)/Math.max(1,series.length-1);
  const points=key=>series.map((x,i)=>`${pad+i*step},${h-pad-((Number(x[key])||0)/max)*(h-pad*2)}`).join(' ');
  return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(labels)}">${[0,1,2,3].map(i=>`<line class="chart-grid" x1="${pad}" x2="${w-pad}" y1="${pad+i*(h-pad*2)/3}" y2="${pad+i*(h-pad*2)/3}"/>`).join('')}${lines.map((l,i)=>`<polyline class="chart-line chart-line-${i}" points="${points(l.key)}"/>`).join('')}${series.filter((_,i)=>i===0||i===series.length-1||i===Math.floor(series.length/2)).map(x=>`<text class="chart-axis" x="${pad+(series.indexOf(x))*step}" y="${h-5}" text-anchor="middle">${esc(String(x.day||'').slice(5))}</text>`).join('')}</svg>`;
}
function adminDonut(values, colors, legend, totalLabel='Total') {
  const sum=values.reduce((a,b)=>a+b,0),safe=sum||1;let cursor=0;const stops=values.map((v,i)=>{const start=cursor;cursor+=v/safe*100;return `${colors[i]} ${start}% ${cursor}%`}).join(',');
  return `<div class="admin-donut" style="--donut:conic-gradient(${stops})"><div><strong>${sum}</strong><span>${esc(totalLabel)}</span></div></div><ul class="admin-donut-legend">${legend.map((x,i)=>`<li><i style="--legend:${colors[i]}"></i><span>${esc(x)}</span><b>${values[i]}</b></li>`).join('')}</ul>`;
}
function adminStatusTag(status){const safe=['active','suspended','deactivated'].includes(status)?status:'active';return '<span class="admin-status-tag is-'+safe+'">'+safe+'</span>'}
function adminCan(permission){return Array.isArray(currentUser?.permissions)&&currentUser.permissions.includes(permission)}
function applyAdminPermissionVisibility(root=document){
  const actionPermissions={trigger_reset:'users.recovery',force_reset:'users.recovery',resend_verification:'users.email',manual_verify:'users.email',force_logout:'users.sessions',unlock:'users.recovery',delete_user:'users.delete',change_email:'users.email'};
  root.querySelectorAll('[data-admin-profile-action]').forEach(b=>{const p=actionPermissions[b.dataset.adminProfileAction];if(p&&!adminCan(p))b.hidden=true});
  root.querySelectorAll('[data-admin-set-status]').forEach(b=>{if(!adminCan('users.status'))b.hidden=true});
  root.querySelectorAll('[data-revoke-session]').forEach(b=>{if(!adminCan('security.sessions'))b.hidden=true});
  root.querySelectorAll('[data-admin-message]').forEach(b=>{if(!adminCan('support.view'))b.hidden=true});
  root.querySelectorAll('[data-admin-plus]').forEach(b=>{if(!adminCan('users.edit'))b.hidden=true});
  root.querySelectorAll('[data-admin-quick]').forEach(b=>{const p=b.dataset.action==='trigger_reset'?'users.recovery':'users.sessions';if(!adminCan(p))b.hidden=true});
  const create=root.querySelector('[data-admin-create-user]');if(create&&!adminCan('users.create'))create.hidden=true;
  const ticketCreate=root.querySelector('[data-ticket-create]');if(ticketCreate&&!adminCan('support.create'))ticketCreate.hidden=true;
  root.querySelectorAll('[data-admin-profile-form]').forEach(f=>{if(!adminCan('users.edit')){f.querySelectorAll('input[name="name"],input[name="username"],button[type="submit"]').forEach(x=>x.hidden=true)}});
  root.querySelectorAll('[data-admin-note-form]').forEach(f=>{if(!adminCan('users.notes'))f.hidden=true});
}
function mountAdminFeaturePanels(){
  const sidebar=document.querySelector('.admin-sidebar'),main=document.querySelector('.admin-main');if(!sidebar||!main)return;
  const nav=[['roles.view','admin-role-center','Roles & permissions'],['support.view','admin-support-center','Support centre'],['notifications.send','admin-notification-center','Notifications'],['analytics.view','admin-reports-center','Analytics & reports'],['security.view','admin-security-center','Security centre'],['users.view','admin-health-center','Account health']].filter(x=>adminCan(x[0]));
  const legacyNav=[['admin-analytics','analytics.view'],['admin-users-section','users.view'],['admin-recovery-center','users.recovery'],['admin-email-center','email.delivery.view']];legacyNav.forEach(([id,permission])=>{const button=sidebar.querySelector(`[data-admin-jump="${id}"]`),panel=main.querySelector('#'+id);if(button&&!adminCan(permission))button.hidden=true;if(panel&&!adminCan(permission))panel.hidden=true});
  const rail=document.querySelector('.admin-shell > .admin-right-rail');if(rail&&!adminCan('support.view'))rail.hidden=true;
  const accountLink=sidebar.querySelector('a[href="#you"]');nav.forEach((item,i)=>{if(!sidebar.querySelector(`[data-admin-jump="${item[1]}"]`))accountLink?.insertAdjacentHTML('beforebegin','<button class="admin-nav" data-admin-jump="'+item[1]+'">◆ <span>'+item[2]+'</span></button>')});
  const panels=[];
  if(adminCan('roles.view'))panels.push('<section class="admin-card admin-users-card admin-feature-panel" id="admin-role-center"><div class="admin-card-head"><div><span class="admin-kicker">ACCESS CONTROL</span><h2>Roles &amp; permissions</h2></div><button class="btn small" data-role-history>Permission history</button></div><div id="feature-roles"><div class="empty">Loading roles…</div></div><div id="feature-role-history" hidden></div></section>');
  if(adminCan('support.view'))panels.push('<section class="admin-card admin-users-card admin-feature-panel" id="admin-support-center"><div class="admin-card-head"><div><span class="admin-kicker">USER ASSISTANCE</span><h2>Support centre</h2></div><div><select id="feature-ticket-filter"><option value="all">All tickets</option><option value="open">Open</option><option value="pending">Pending</option><option value="in_progress">In progress</option><option value="escalated">Escalated</option><option value="resolved">Resolved</option><option value="closed">Closed</option></select><button class="btn small" data-ticket-create>Create ticket</button></div></div><div id="feature-tickets"><div class="empty">Loading support requests…</div></div></section>');
  if(adminCan('notifications.send'))panels.push('<section class="admin-card admin-users-card admin-feature-panel" id="admin-notification-center"><div class="admin-card-head"><div><span class="admin-kicker">COMMUNICATION</span><h2>Notifications &amp; announcements</h2></div></div><form class="feature-form" data-notification-form><label>Title<input name="title" maxlength="160" required></label><label>Type<select name="type"><option value="announcement">Announcement</option><option value="maintenance">Maintenance</option><option value="verification">Verification reminder</option><option value="policy">Policy update</option><option value="suspension_warning">Account warning</option><option value="welcome">Welcome</option><option value="security">Security alert</option></select></label><label>Audience<select name="target"><option value="all">All users</option><option value="selected">Selected user IDs</option><option value="role">Role</option><option value="status">Account status</option></select></label><label>Role key<input name="role" placeholder="standard_user"></label><label>Account status<select name="account_status"><option value="active">Active</option><option value="suspended">Suspended</option><option value="deactivated">Deactivated</option></select></label><label>Selected IDs<input name="user_ids" placeholder="12, 18, 25"></label><label class="admin-form-wide">Message<textarea name="message" maxlength="5000" required></textarea></label><div class="admin-form-wide"><strong>Preview</strong><div class="feature-notice-preview" data-notification-preview>Enter a title and message to preview.</div></div><p class="admin-footnote admin-form-wide">Announcements are in-app notifications. Scheduling is unavailable until a server scheduler is connected.</p><button class="btn primary" type="submit">Preview &amp; send</button></form><h3>Notification history</h3><div id="feature-notifications"><div class="empty">Loading history…</div></div></section>');
  if(adminCan('analytics.view'))panels.push('<section class="admin-card admin-users-card admin-feature-panel" id="admin-reports-center"><div class="admin-card-head"><div><span class="admin-kicker">REPORTING</span><h2>Analytics &amp; reports</h2></div><a class="btn small" data-report-export href="#">Export CSV</a></div><div class="admin-filter-row"><label>From<input id="report-from" type="date"></label><label>To<input id="report-to" type="date"></label><label>Role<input id="report-role" placeholder="Any role"></label><select id="report-status"><option value="">All statuses</option><option value="active">Active</option><option value="suspended">Suspended</option><option value="deactivated">Deactivated</option></select><button class="btn small primary" data-report-refresh>Run report</button></div><div id="feature-report"><div class="empty">Choose a date range and run the report.</div></div></section>');
  if(adminCan('security.view'))panels.push('<section class="admin-card admin-users-card admin-feature-panel" id="admin-security-center"><div class="admin-card-head"><div><span class="admin-kicker">SECURITY</span><h2>Security centre</h2></div><button class="btn small" data-security-refresh>Refresh</button></div><p class="admin-footnote" id="feature-security-note"></p><h3>Recent failed and successful logins</h3><div id="feature-logins"></div><h3>Active sessions</h3><div id="feature-sessions"></div><h3>Audit history</h3><div class="admin-filter-row"><input id="audit-admin-filter" type="number" min="1" placeholder="Admin ID"><input id="audit-user-filter" type="number" min="1" placeholder="User ID"><input id="audit-action-filter" placeholder="Action type"><label>From<input id="audit-from" type="date"></label><label>To<input id="audit-to" type="date"></label><button class="btn small" data-security-refresh>Apply filters</button></div><div id="feature-lockouts"></div><div id="feature-audit"></div></section>');
  if(adminCan('users.view'))panels.push('<section class="admin-card admin-users-card admin-feature-panel" id="admin-health-center"><div class="admin-card-head"><div><span class="admin-kicker">ACCOUNT HEALTH</span><h2>Accounts needing attention</h2></div><button class="btn small" data-health-refresh>Refresh</button></div><div id="feature-health"><div class="empty">Loading account health…</div></div></section>');
  if(adminCan('users.warn')||adminCan('users.restrict'))panels.push('<section class="admin-card admin-users-card admin-feature-panel" id="admin-moderation-center"><div class="admin-card-head"><div><span class="admin-kicker">MODERATION</span><h2>Warnings &amp; access restrictions</h2></div><button class="btn small" type="button" data-warning-history>Warning history</button></div><p class="admin-footnote">This platform has no user report queue or public user generated content to moderate. Account warnings and restrictions are available for ordinary user accounts.</p><form class="feature-form" data-moderation-form><label>User ID<input name="user_id" type="number" min="1" required></label><label>Action<select name="moderation_action"><option value="warning">Issue warning</option><option value="restrict">Restrict account access</option></select></label><label class="admin-form-wide">Warning message<textarea name="message" maxlength="1000"></textarea></label><label class="admin-form-wide">Reason<textarea name="reason" minlength="8" maxlength="500" required></textarea></label><button class="btn small primary" type="submit">Apply moderation action</button></form><div id="feature-warning-history"></div></section>');
  if(panels.length&&!main.querySelector('.admin-feature-panel'))main.insertAdjacentHTML('beforeend',panels.join(''));applyAdminPermissionVisibility(document.querySelector('.admin-shell')||document);
  if(adminCan('users.bulk')){const list=document.querySelector('#admin-users');if(list&&!document.querySelector('#admin-bulk-toolbar'))list.insertAdjacentHTML('beforebegin','<div id="admin-bulk-toolbar" class="admin-bulk-toolbar"><label><input type="checkbox" data-select-visible> Select visible</label><select id="admin-bulk-action"><option value="">Choose bulk action</option><option value="suspend">Suspend selected</option><option value="deactivate">Deactivate selected</option><option value="reactivate">Reactivate selected</option><option value="force_logout">Force logout selected</option></select><button class="btn small" data-bulk-apply>Apply</button></div>')}
  mountAdminUserListControls();
  if(adminCan('support.view')&&!document.querySelector('#feature-ticket-dialog'))document.querySelector('.admin-shell')?.insertAdjacentHTML('beforeend','<dialog id="feature-ticket-dialog" class="admin-profile-dialog"><div id="feature-ticket-content"></div></dialog>');
}
function mountAdminUserListControls(){
  const list=document.querySelector('#admin-users');if(!list)return;
  const wrap=list.closest('.admin-table-wrap');
  if(wrap&&!wrap.querySelector('.admin-list-heading'))list.insertAdjacentHTML('beforebegin','<div class="admin-list-heading" aria-hidden="true"><span>Select</span><span>User</span><span>Account details</span><span>Actions</span></div>');
  const sort=document.querySelector('#admin-sort');if(sort&&!document.querySelector('[data-admin-filter-reset]'))sort.insertAdjacentHTML('afterend','<button class="btn small" type="button" data-admin-filter-reset>Clear filters</button>');
  const toolbar=document.querySelector('#admin-bulk-toolbar');if(toolbar&&!toolbar.querySelector('#admin-selected-count'))toolbar.insertAdjacentHTML('beforeend','<span id="admin-selected-count" aria-live="polite">0 selected</span><button class="btn small" type="button" data-clear-selection>Clear selection</button>');
}
function updateAdminSelectionCount(){const count=document.querySelectorAll('[data-bulk-user]:checked').length,node=document.querySelector('#admin-selected-count');if(node)node.textContent=count+' selected'}
function syncAdminRoleFilter(roles,selected){const filter=document.querySelector('#admin-role-filter');if(!filter||!Array.isArray(roles))return;filter.innerHTML='<option value="">All roles</option>'+roles.map(role=>'<option value="'+esc(role.role_key)+'">'+esc(role.display_name)+'</option>').join('');filter.value=selected||''}
function featureRows(rows,render,empty='No records found.'){return rows?.length?'<div class="admin-detail-list">'+rows.map(render).join('')+'</div>':'<div class="empty">'+empty+'</div>'}
async function featureRequest(action,options={}){return requestJSON('/api/admin_features.php?action='+encodeURIComponent(action),options)}
async function loadAdminFeaturePanels(){
  const jobs=[];
  if(adminCan('roles.view'))jobs.push(loadFeatureRoles());if(adminCan('support.view'))jobs.push(loadFeatureTickets());if(adminCan('notifications.send'))jobs.push(loadFeatureNotifications());if(adminCan('analytics.view'))jobs.push(loadFeatureReport());if(adminCan('security.view'))jobs.push(loadFeatureSecurity());if(adminCan('users.view'))jobs.push(loadFeatureHealth());
  await Promise.allSettled(jobs);
}
async function loadFeatureRoles(){const node=document.querySelector('#feature-roles');if(!node)return;try{const data=await featureRequest('roles');node.innerHTML='<div class="feature-role-grid">'+data.roles.map(r=>'<article><strong>'+esc(r.display_name)+'</strong><small>'+esc(r.role_key)+' · '+Number(r.member_count)+' members</small><p>'+r.permissions.length+' permissions</p><button class="btn small" data-role-select="'+Number(r.id)+'">Edit role</button></article>').join('')+'</div><div class="feature-role-editor" id="feature-role-editor">'+(data.can_manage?'<form class="feature-form" data-role-create><label>New role key<input name="role_key" pattern="[a-z][a-z0-9_]{2,47}" required></label><label>Display name<input name="display_name" maxlength="80" required></label><label>Reason<input name="reason" minlength="8" maxlength="500" required></label><button class="btn small primary" type="submit">Create role</button></form>':'<p class="admin-footnote">Role changes are restricted to Super Admins.</p>')+'</div><div id="feature-role-permissions"></div>';window.adminFeatureRoles=data.roles;window.adminFeaturePermissions=data.permissions}catch(error){node.innerHTML='<div class="empty">'+esc(error.message)+'</div>'}}
async function openFeatureRole(roleId){const role=(window.adminFeatureRoles||[]).find(x=>Number(x.id)===Number(roleId));if(!role)return;const area=document.querySelector('#feature-role-permissions');if(!area)return;const can=adminCan('roles.manage');area.innerHTML='<h3>'+esc(role.display_name)+' permissions</h3>'+(can?'<form class="feature-form" data-role-rename><input type="hidden" name="role_id" value="'+Number(role.id)+'"><label>Role name<input name="display_name" value="'+esc(role.display_name)+'" maxlength="80" required></label><label>Reason<input name="reason" minlength="8" required></label><button class="btn small" type="submit">Save role name</button></form>':'')+'<div class="feature-permission-list">'+(window.adminFeaturePermissions||[]).map(p=>'<label><input type="checkbox" data-role-permission data-role-id="'+Number(role.id)+'" data-permission="'+esc(p.permission_key)+'" '+(role.permissions.includes(p.permission_key)?'checked':'')+' '+(!can?'disabled':'')+'><span><strong>'+esc(p.permission_key)+'</strong><small>'+esc(p.description)+'</small></span></label>').join('')+'</div><form class="feature-form" data-role-assign><input type="hidden" name="role_id" value="'+Number(role.id)+'"><label>Assign to user ID<input type="number" name="user_id" min="1" required></label><label>Reason<input name="reason" minlength="8" maxlength="500" required></label><button class="btn small primary" type="submit" '+(!adminCan('roles.assign')?'disabled':'')+'>Assign role</button></form>'}
async function loadFeatureTickets(){const node=document.querySelector('#feature-tickets');if(!node)return;try{const status=document.querySelector('#feature-ticket-filter')?.value||'all',data=await featureRequest('tickets&status='+encodeURIComponent(status));node.innerHTML=featureRows(data.tickets,t=>'<article class="admin-recovery-item"><div><strong>#'+Number(t.id)+' · '+esc(t.subject)+'</strong><span>'+esc(t.status)+' · '+esc(t.priority)+' · '+esc(t.category)+' · '+formatAdminDate(t.updated_at)+'</span><p>'+esc(t.user_name||'User #'+t.user_id)+' · '+esc(t.email||'')+' · '+(t.assigned_name?'Assigned to '+esc(t.assigned_name):'Unassigned')+'</p><small>'+Number(t.message_count)+' replies · first response '+(t.first_response_minutes===null?'pending':Number(t.first_response_minutes)+' min')+'</small></div><button class="btn small primary" data-ticket-view="'+Number(t.id)+'">Open</button></article>','No support tickets.')}catch(error){node.innerHTML='<div class="empty">'+esc(error.message)+'</div>'}}
async function openFeatureTicket(ticketId){const dlg=document.querySelector('#feature-ticket-dialog'),node=document.querySelector('#feature-ticket-content');if(!dlg||!node)return;node.innerHTML='<div class="empty">Loading ticket…</div>';dlg.showModal();try{const data=await featureRequest('ticket_view&ticket_id='+Number(ticketId)),t=data.ticket;node.innerHTML='<div class="admin-profile-head"><div><span class="admin-kicker">SUPPORT TICKET #'+Number(t.id)+'</span><h2>'+esc(t.subject)+'</h2><p>'+esc(t.user_name)+' · '+esc(t.category)+' · '+esc(t.status)+' · '+esc(t.priority)+'</p></div><button class="btn small" data-ticket-close>Close</button></div>'+featureRows(data.messages,m=>'<article><strong>'+esc(m.sender_name)+(Number(m.is_admin)?' · staff':'')+'</strong><span>'+formatAdminDate(m.created_at)+'</span><p>'+esc(m.message_body)+'</p></article>','No replies yet.')+(adminCan('support.respond')?'<form class="feature-form" data-ticket-reply><input type="hidden" name="ticket_id" value="'+Number(t.id)+'"><label>Reply<textarea name="message" maxlength="5000" required></textarea></label><button class="btn small primary" type="submit">Send reply</button></form>':'')+(adminCan('support.manage')?'<form class="feature-form" data-ticket-update><input type="hidden" name="ticket_id" value="'+Number(t.id)+'"><label>Status<select name="status">'+['open','pending','in_progress','escalated','resolved','closed'].map(x=>'<option value="'+x+'" '+(x===t.status?'selected':'')+'>'+x.replaceAll('_',' ')+'</option>').join('')+'</select></label><label>Priority<select name="priority">'+['low','normal','high','urgent'].map(x=>'<option value="'+x+'" '+(x===t.priority?'selected':'')+'>'+x+'</option>').join('')+'</select></label><label>Category<select name="category">'+['login','password','email','recovery','payment','technical','feature','security','general'].map(x=>'<option value="'+x+'" '+(x===t.category?'selected':'')+'>'+x+'</option>').join('')+'</select></label><label>Assign admin ID<input type="number" name="assigned_admin_id" min="0" value="'+Number(t.assigned_admin_id||0)+'"></label><label>Reason<input name="reason" minlength="5" maxlength="500" required></label><button class="btn small" type="submit">Update ticket</button></form>':'')+(adminCan('support.notes')?'<form class="feature-form" data-ticket-note><input type="hidden" name="ticket_id" value="'+Number(t.id)+'"><label>Private internal note<textarea name="note" maxlength="4000" required></textarea></label><button class="btn small" type="submit">Add note</button></form>'+featureRows(data.notes,n=>'<article><strong>Private note · '+esc(n.admin_name)+'</strong><span>'+formatAdminDate(n.created_at)+'</span><p>'+esc(n.note)+'</p></article>','No internal notes.'):'')}catch(error){node.innerHTML='<div class="empty">'+esc(error.message)+'</div>'}}
async function loadFeatureNotifications(){const node=document.querySelector('#feature-notifications');if(!node)return;try{const data=await featureRequest('notifications');node.innerHTML=featureRows(data.notifications,n=>'<article><strong>'+esc(n.title)+' · '+esc(n.notification_type)+'</strong><span>'+esc(n.audience_description)+' · '+Number(n.recipient_count)+' users · '+formatAdminDate(n.created_at)+'</span><p>'+esc(n.message)+'</p><small>'+esc(n.creator_name||'Administrator')+' · '+esc(n.status)+'</small></article>','No notifications sent yet.')}catch(error){node.innerHTML='<div class="empty">'+esc(error.message)+'</div>'}}
function reportQuery(){const p=new URLSearchParams({date_from:document.querySelector('#report-from')?.value||'',date_to:document.querySelector('#report-to')?.value||'',role:document.querySelector('#report-role')?.value.trim()||'',status:document.querySelector('#report-status')?.value||''});return p.toString()}
async function loadFeatureReport(){const node=document.querySelector('#feature-report');if(!node)return;const from=document.querySelector('#report-from'),to=document.querySelector('#report-to');if(!from.value){const today=new Date();to.value=today.toISOString().slice(0,10);today.setDate(today.getDate()-30);from.value=today.toISOString().slice(0,10)}try{const data=await featureRequest('analytics&'+reportQuery()),u=data.users,l=data.logins,t=data.tickets;node.innerHTML='<div class="admin-kpi-grid"><article class="admin-card admin-stat"><span>REGISTRATIONS</span><strong>'+Number(u.total)+'</strong></article><article class="admin-card admin-stat"><span>ACTIVE IN 30D</span><strong>'+Number(u.active_30d)+'</strong></article><article class="admin-card admin-stat"><span>VERIFIED EMAILS</span><strong>'+Number(u.verified)+'</strong></article><article class="admin-card admin-stat"><span>SUSPENDED</span><strong>'+Number(u.suspended)+'</strong></article><article class="admin-card admin-stat"><span>FAILED LOGINS</span><strong>'+Number(l.failed)+'</strong></article><article class="admin-card admin-stat"><span>SUPPORT TICKETS</span><strong>'+Number(t.total)+'</strong><small>'+Number(t.pending)+' unresolved · avg response '+Math.round(Number(t.avg_first_response_minutes)||0)+' min</small></article></div><h3>User growth by day</h3>'+featureRows(data.daily,d=>'<article><strong>'+esc(d.day)+'</strong><span>'+Number(d.registrations)+' registrations · '+Number(d.verified)+' verified</span></article>','No registrations in this date range.')}catch(error){node.innerHTML='<div class="empty">'+esc(error.message)+'</div>'}const a=document.querySelector('[data-report-export]');if(a)a.href='/api/admin_features.php?action=export_csv&'+reportQuery()}
async function loadFeatureSecurity(){const l=document.querySelector('#feature-logins');if(!l)return;try{const p=new URLSearchParams({admin_id:document.querySelector('#audit-admin-filter')?.value||'',user_id:document.querySelector('#audit-user-filter')?.value||'',action_filter:document.querySelector('#audit-action-filter')?.value||'',date_from:document.querySelector('#audit-from')?.value||'',date_to:document.querySelector('#audit-to')?.value||''});const data=await featureRequest('security&'+p.toString());document.querySelector('#feature-security-note').textContent=data.two_factor+' '+data.alerts.length+' email hashes had five or more failed attempts in the last day.';l.innerHTML=featureRows(data.logins,x=>'<article><strong>'+(x.succeeded?'Login succeeded':'Login failed')+' · '+esc(x.name||'Unknown account')+'</strong><span>'+formatAdminDate(x.created_at)+'</span><small>'+esc(x.user_agent||'Unknown device')+' · network hash '+esc((x.ip_hash||'').slice(0,12))+'</small></article>','No login events recorded.');document.querySelector('#feature-sessions').innerHTML=featureRows(data.sessions,x=>'<article><strong>'+esc(x.name)+' · User #'+Number(x.user_id)+'</strong><span>Started '+formatAdminDate(x.started_at)+' · Seen '+formatAdminDate(x.last_seen_at)+'</span><small>'+esc(x.user_agent||'Unknown device')+' · '+esc((x.ip_hash||'').slice(0,12))+'</small><button class="btn small" data-revoke-session="'+esc(x.session_hash)+'">Revoke all sessions</button></article>','No current active sessions.');document.querySelector('#feature-lockouts').innerHTML=data.lockouts.length?'<h3>Active account lockouts · '+data.lockouts.length+'</h3>'+featureRows(data.lockouts,x=>'<article><strong>Blocked login hash '+esc(x.email_hash.slice(0,12))+'</strong><span>'+Number(x.failures)+' attempts · until '+formatAdminDate(x.blocked_until)+'</span></article>'):'';document.querySelector('#feature-audit').innerHTML=featureRows(data.audits,x=>'<article><strong>'+esc(x.action.replaceAll('_',' '))+' · '+esc(x.actor_name||'Administrator')+'</strong><span>'+formatAdminDate(x.created_at)+' · target '+(x.target_user_id?'#'+Number(x.target_user_id):'—')+'</span><small>'+esc(x.reason||x.details||'')+' · '+(x.success?'success':'failed')+' · network hash '+esc((x.ip_hash||'').slice(0,12))+'</small><small>'+esc(x.previous_value||'')+' → '+esc(x.new_value||'')+'</small></article>','No audit events recorded.')}catch(error){l.innerHTML='<div class="empty">'+esc(error.message)+'</div>'}}
async function loadFeatureHealth(){const node=document.querySelector('#feature-health');if(!node)return;try{const data=await featureRequest('user_health');node.innerHTML=featureRows(data.users,u=>'<article><strong>'+esc(u.name)+' · #'+Number(u.id)+'</strong><span>'+esc(u.email)+' · '+esc(u.account_status)+'</span><small>'+(!u.email_verified_at?'Unverified email · ':'')+(u.profile_incomplete?'Incomplete profile · ':'')+(!u.last_active_at||new Date(String(u.last_active_at).replace(' ','T')+'Z')<new Date(Date.now()-30*86400000)?'Inactive · ':'')+(Number(u.failed_recent)>=5?'Repeated failed logins · ':'')+(Number(u.recovery_pending)?'Pending recovery · ':'')+(Number(u.support_pending)?'Unresolved support · ':'')+(u.force_password_reset?'Password reset required':'')+'</small><button class="btn small" data-admin-profile="'+Number(u.id)+'">Open account</button></article>','No accounts need attention.')}catch(error){node.innerHTML='<div class="empty">'+esc(error.message)+'</div>'}}
async function mountUserNotifications(){if(!userCan('platform.notifications')||document.querySelector('#user-notification-button'))return;const card=document.querySelector('.account-card');if(!card)return;card.insertAdjacentHTML('afterbegin','<button id="user-notification-button" class="muted-link" type="button">Notifications</button>');if(!document.querySelector('#user-notification-dialog'))document.body.insertAdjacentHTML('beforeend','<dialog id="user-notification-dialog" class="admin-profile-dialog"><div id="user-notification-list"><div class="empty">Loading notifications…</div></div></dialog>');}
async function openUserNotifications(){await mountUserNotifications();const dlg=document.querySelector('#user-notification-dialog'),node=document.querySelector('#user-notification-list');if(!dlg||!node)return;dlg.showModal();try{const data=await requestJSON('/api/notifications.php?action=list');node.innerHTML='<div class="admin-profile-head"><div><span class="admin-kicker">YOUR UPDATES</span><h2>Notifications</h2></div><button class="btn small" data-user-notification-close>Close</button></div>'+featureRows(data.notifications,n=>'<article><strong>'+esc(n.title)+' · '+esc(n.notification_type)+'</strong><span>'+formatAdminDate(n.delivered_at)+' · '+(n.read_at?'Read':'Unread')+'</span><p>'+esc(n.message)+'</p>'+(!n.read_at?'<button class="btn small" data-notification-read="'+Number(n.id)+'">Mark read</button>':'')+'</article>','No notifications yet.')}catch(error){node.innerHTML='<div class="empty">'+esc(error.message)+'</div>'}}
async function loadAdminDashboard(page=1){
  if(!currentUser?.is_admin)return;adminCurrentPage=page;
  if(!adminCan('users.view')){['.admin-kpis','.admin-analytics-grid','#admin-users-section','#admin-recovery-center','#admin-email-center','.admin-right-rail'].forEach(s=>{const el=document.querySelector(s);if(el)el.hidden=true});loadAdminFeaturePanels();return}
  const usersNode=document.querySelector('#admin-users');if(!usersNode)return;
  usersNode.innerHTML='<div class="empty">Loading accounts…</div>';
  const params=new URLSearchParams({page:String(page),q:document.querySelector('#admin-search')?.value.trim()||'',status:document.querySelector('#admin-status-filter')?.value||'',role:document.querySelector('#admin-role-filter')?.value||'',verification:document.querySelector('#admin-verification-filter')?.value||'',date_from:document.querySelector('#admin-date-from')?.value||'',date_to:document.querySelector('#admin-date-to')?.value||'',sort:document.querySelector('#admin-sort')?.value||'registration'});
  try{
    const account=await requestJSON('/api/account_admin.php?action=overview&'+params.toString());let legacy={counts:{},daily:[],library:{},feed:[]};if(adminCan('analytics.view')){try{legacy=await requestJSON('/api/admin.php?action=overview&page='+page)}catch{legacy={counts:{},daily:[],library:{},feed:[]}}}
    syncAdminRoleFilter(account.roles,params.get('role')||'');const c=account.counts;
    document.querySelector('#admin-user-count').textContent=account.total+' matching accounts';
    document.querySelector('#admin-summary').innerHTML=[
      ['TOTAL REGISTERED',c.total_users,'All user accounts'],['ACTIVE USERS',c.active_users,'Accounts currently enabled'],['NEW REGISTRATIONS',c.new_registrations,'Last 7 days'],['SUSPENDED',c.suspended_accounts,'Temporarily blocked'],['DEACTIVATED',c.deactivated_accounts,'Disabled accounts'],['UNVERIFIED EMAIL',c.unverified_emails,'Email confirmation pending'],['INACTIVE USERS',c.inactive_users,'No activity in 30 days'],['PENDING SUPPORT',c.pending_support,'Unread conversations'],['FAILED LOGINS',c.failed_logins,'Last 24 hours'],['ACTIVE SESSIONS',c.active_sessions,'Seen within 30 minutes']
    ].map(x=>'<article class="admin-card admin-stat"><span>'+x[0]+'</span><strong>'+Number(x[1]||0)+'</strong><small>'+x[2]+'</small></article>').join('');
    const days=legacy.daily||[];
    document.querySelector('#admin-activity-chart').innerHTML=days.length?adminLineChart(days,[{key:'active_users'},{key:'new_users'}],'Active readers and new users over 14 days'):'<div class="empty">No activity history yet.</div>';
    document.querySelector('#admin-performance-chart').innerHTML=days.length?adminLineChart(days,[{key:'average_ms'}],'Daily average API response time'):'<div class="empty">No API history yet.</div>';
    const lib=legacy.library||{};document.querySelector('#admin-library-chart').innerHTML=adminDonut([lib.in_progress||0,lib.completed||0,lib.not_started||0],['#E024E8','#00E5FF','#292934'],['In progress','Completed','Not started'],'Books');
    const premium=Number(legacy.counts.echo_plus)||0,standard=Math.max(0,(Number(legacy.counts.total_users)||0)-premium);document.querySelector('#admin-membership-chart').innerHTML=adminDonut([premium,standard],['#E024E8','#292934'],['Echo Plus','Standard'],'Users');
    usersNode.innerHTML=account.users.length?account.users.map(u=>{
      const verified=u.email_verified_at?'Verified':'Unverified',roleDisplay=(account.roles||[]).find(r=>r.role_key===u.role)?.display_name||u.role,search=esc((u.id+' '+u.name+' '+u.username+' '+u.email).toLowerCase());
      return '<article class="admin-user" role="listitem" data-user-search="'+search+'"><div class="admin-user-head"><div><strong>'+esc(u.name)+' <small>#'+Number(u.id)+'</small></strong><a href="mailto:'+esc(u.email)+'">'+esc(u.email)+'</a><span class="admin-username">@'+esc(u.username||'—')+'</span></div><span class="tag">'+esc(roleDisplay)+'</span></div><div class="admin-user-stats">'+adminStatusTag(u.account_status)+'<span>'+verified+'</span><span>Joined '+formatAdminDate(u.created_at)+'</span><span>Last login '+formatAdminDate(u.last_active_at)+'</span><span>'+Number(u.activity_30d||0)+' actions / 30d</span><span>'+Number(u.active_sessions||0)+' active sessions</span><span>Reset '+(u.force_password_reset?'required':'not required')+'</span></div><div class="admin-user-actions"><button class="btn small primary" data-admin-profile="'+Number(u.id)+'">View profile</button><button class="btn small" data-admin-message="'+Number(u.id)+'">Messages</button><button class="btn small" data-admin-plus="'+Number(u.id)+'" data-enabled="'+(!u.echo_plus)+'">'+(u.echo_plus?'Remove Echo Plus':'Grant Echo Plus')+'</button><button class="btn small" data-admin-quick="'+Number(u.id)+'" data-action="trigger_reset">Send reset link</button><button class="btn small" data-admin-quick="'+Number(u.id)+'" data-action="force_logout">Force logout</button>'+(Number(u.id)===Number(currentUser.id)?'<span class="subtle">Your administrator account</span>':'')+'</div></article>'
    }).join(''):'<div class="empty">No accounts match these filters.</div>';
    if(adminCan('users.bulk'))usersNode.querySelectorAll('.admin-user').forEach(row=>{const id=row.querySelector('[data-admin-profile]')?.dataset.adminProfile;if(id&&!row.querySelector('[data-bulk-user]'))row.insertAdjacentHTML('afterbegin','<label class="admin-user-select"><input type="checkbox" data-bulk-user="'+Number(id)+'"> Select account</label>')});
    applyAdminPermissionVisibility(usersNode);updateAdminSelectionCount();
    document.querySelector('#admin-pages').innerHTML=account.pages>1?'<button class="btn small" data-admin-page="'+Math.max(1,page-1)+'" '+(page<=1?'disabled':'')+'>Previous</button><span>Page '+account.page+' of '+account.pages+' · '+account.total+' accounts</span><button class="btn small" data-admin-page="'+Math.min(account.pages,page+1)+'" '+(page>=account.pages?'disabled':'')+'>Next</button>':'<span>'+account.total+' accounts</span>';
    const feed=document.querySelector('#admin-notifications'),support=document.querySelector('#admin-support-list'),items=legacy.feed||[];
    const unreadBadge=document.querySelector('#admin-unread-badge');if(unreadBadge)unreadBadge.textContent=String(c.pending_support||'');
    feed.innerHTML=items.length?items.map(x=>'<article class="admin-feed-item"><i class="feed-icon '+(x.type==='support'?'feed-support':'')+'">'+(x.type==='support'?'✉':x.type==='membership'?'✦':'◉')+'</i><div><strong>'+esc(x.name||'Echo Reader')+'</strong><p>'+esc(x.detail)+'</p><time>'+formatAdminDate(x.created_at)+'</time></div></article>').join(''):'<div class="empty">No recent activity yet.</div>';
    const threads=[...new Map(items.filter(x=>x.type==='support').map(x=>[x.user_id,x])).values()];support.innerHTML=threads.length?threads.map(x=>'<button class="admin-inbox-row" data-admin-message="'+x.user_id+'"><span class="feed-icon feed-support">✉</span><span><strong>'+esc(x.name)+'</strong><small>'+esc(x.detail)+'</small></span><b>›</b></button>').join(''):'<div class="admin-empty-note">No unread messages</div>';
    if(adminCan('users.recovery'))loadRecoveryCenter();if(adminCan('email.delivery.view'))loadEmailCenter();loadAdminFeaturePanels();
  }catch(error){usersNode.innerHTML='<div class="empty"><h3>Dashboard unavailable</h3><p>'+esc(error.message)+'</p></div>'}
}
async function adminStepUp(){
  const dialog=document.createElement('dialog');dialog.className='admin-stepup-dialog';
  dialog.innerHTML='<form class="admin-stepup-form"><h2>Verify administrator</h2><p>Re-enter your administrator password to authorize this sensitive action.</p><label>Password<span class="auth-pw"><input type="password" name="password" autocomplete="current-password" required><button type="button" class="auth-pw-toggle" data-pw-toggle aria-label="Show password" aria-pressed="false">Show</button></span></label><p class="auth-message" data-stepup-message></p><div><button class="btn" type="button" data-stepup-cancel>Cancel</button><button class="btn primary" type="submit">Verify</button></div></form>';
  document.body.append(dialog);dialog.showModal();
  return await new Promise(resolve=>{
    const finish=value=>{dialog.close();dialog.remove();resolve(value)};
    dialog.addEventListener('cancel',e=>{e.preventDefault();finish(false)});
    dialog.querySelector('[data-stepup-cancel]').addEventListener('click',()=>finish(false));
    dialog.querySelector('form').addEventListener('submit',async e=>{e.preventDefault();const button=dialog.querySelector('[type="submit"]'),message=dialog.querySelector('[data-stepup-message]');button.disabled=true;
      try{await requestJSON('/api/account_admin.php?action=step_up',{method:'POST',body:JSON.stringify({password:String(new FormData(e.target).get('password')||'')})});finish(true)}
      catch(error){message.textContent=error.message;button.disabled=false}
    });
  });
}
async function adminAccountAction(action,userId,extra={}){
  try{
    const highRisk=['set_status','change_email','resend_verification','manual_verify','trigger_reset','force_reset','force_logout','unlock','delete_user','review_recovery'].includes(action);
    if(highRisk&&!await adminStepUp())return;
    const payload={...extra,user_id:Number(userId)};
    if(['set_status','change_email','resend_verification','manual_verify','trigger_reset','force_reset','force_logout','unlock','delete_user','review_recovery'].includes(action)&&!payload.reason){payload.reason=prompt('Record the reason for this action:')||'';if(!payload.reason)return}
    if(action==='delete_user'){payload.confirmation=prompt('Type DELETE to permanently remove this account:')||'';payload.confirm_email=prompt('Type the account email address to confirm:')||'';if(!payload.confirmation||!payload.confirm_email)return}
    if(action==='manual_verify'){payload.confirm_email=prompt('Type the email address you verified:')||'';if(!payload.confirm_email)return}
    const result=await requestJSON('/api/account_admin.php?action='+encodeURIComponent(action),{method:'POST',body:JSON.stringify(payload)});
    notify(result.delivery?(result.delivery==='accepted'?'Email accepted by the mail transport.':'Email could not be sent; see delivery status.'):'Account action completed.');
    if(Number(userId)>0&&document.querySelector('#admin-profile-dialog')?.open)openAdminProfile(Number(userId),activeAdminProfileTab||'overview');
    loadAdminDashboard(adminCurrentPage);
  }catch(error){notify(error.message)}
}

async function loadRecoveryCenter(){
  const node=document.querySelector('#admin-recovery-list');if(!node)return;
  try{const status=document.querySelector('#recovery-status-filter')?.value||'pending',data=await requestJSON('/api/account_admin.php?action=recovery_list&status='+encodeURIComponent(status));
    node.innerHTML=data.requests.length?data.requests.map(r=>'<article class="admin-recovery-item"><div><strong>Request #'+Number(r.id)+' · '+esc(r.name||r.requested_email)+'</strong><span>'+esc(r.status)+' · '+formatAdminDate(r.created_at)+'</span><p><b>Account:</b> '+esc(r.requested_email)+' · <b>Contact:</b> '+esc(r.contact_email)+'</p><p>'+esc(r.description)+'</p>'+(r.identity_method?'<small>Identity check: '+esc(r.identity_method)+' · '+esc(r.resolution_reason||'')+'</small>':'')+'</div><div class="admin-user-actions">'+(r.status==='pending'?(r.user_id?'<button class="btn small primary" data-recovery-review="'+Number(r.id)+'" data-user-id="'+Number(r.user_id)+'" data-decision="approved">Verify &amp; approve</button>':'<span>Unmatched account; approval is unavailable.</span>')+'<button class="btn small" data-recovery-review="'+Number(r.id)+'" data-user-id="'+Number(r.user_id||0)+'" data-decision="rejected">Reject</button>':'')+'</div></article>').join(''):'<div class="empty">No recovery requests in this view.</div>';
  }catch(error){node.innerHTML='<div class="empty">'+esc(error.message)+'</div>'}
}
async function loadEmailCenter(){
  const node=document.querySelector('#admin-email-delivery');if(!node)return;
  try{const data=await requestJSON('/api/account_admin.php?action=email_center');node.innerHTML=data.delivery.length?data.delivery.map(m=>'<article class="admin-email-item"><div><strong>'+esc(m.message_type.replaceAll('_',' '))+' · '+esc(m.email)+'</strong><span>'+esc(m.name||('User #'+(m.user_id||'deleted')))+' · '+formatAdminDate(m.created_at)+'</span><small>Provider '+esc(m.provider)+' · '+esc(m.provider_reference||'No provider message ID')+'</small>'+(m.failure_detail?'<small class="admin-error">'+esc(m.failure_detail)+'</small>':'')+'</div><span class="admin-status-tag is-'+(m.status==='accepted'?'active':'deactivated')+'">'+esc(m.status)+'</span></article>').join(''):'<div class="empty">No account email has been sent yet.</div>'}catch(error){node.innerHTML='<div class="empty">'+esc(error.message)+'</div>'}
}

function adminProfileTable(rows,renderRow,empty){return rows?.length?'<div class="admin-detail-list">'+rows.map(renderRow).join('')+'</div>':'<div class="empty">'+empty+'</div>'}
function renderAdminProfile(profile,tab='overview'){
  const u=profile.user,tabs=[['overview','Overview'],['usage','Usage'],['personal','Personal Information'],['security','Account Security'],['login_history','Login History'],['activity_history','Activity History'],['support_history','Support History'],['admin_notes','Administrative Notes'],['account_changes','Account Changes']];
  let content='';
  if(tab==='overview')content='<div class="admin-profile-grid"><article><small>ACCOUNT ID</small><strong>#'+Number(u.id)+'</strong></article><article><small>ROLE</small><strong>'+esc(u.role)+'</strong></article><article><small>STATUS</small>'+adminStatusTag(u.account_status)+'</article><article><small>EMAIL</small><strong>'+esc(u.email)+'</strong><span>'+(u.email_verified_at?'Verified':'Unverified')+'</span></article><article><small>REGISTERED</small><strong>'+formatAdminDate(u.created_at)+'</strong></article><article><small>LAST LOGIN</small><strong>'+formatAdminDate(u.last_active_at)+'</strong></article><article><small>LOGIN COUNT</small><strong>'+Number(u.login_count)+'</strong></article><article><small>LIVE SESSIONS</small><strong>'+profile.active_sessions.length+'</strong></article></div>';
  if(tab==='usage'){
    const us=profile.usage;
    if(!us)content='<div class="empty">Usage is not available. You need the AI usage permission to see it.</div>';
    else{
      const tt=us.all_time||{},mo=us.this_month||{},pl=us.plan||{},pt=pl.tts||{},pa=pl.ai||{},fmt=n=>Number(n||0).toLocaleString('en-US');
      content='<div class="admin-profile-grid">'
        +'<article><small>VOICE CHARACTERS USED (SO FAR)</small><strong>'+fmt(tt.characters)+'</strong><span>'+fmt(tt.requests)+' voice requests</span></article>'
        +'<article><small>AI TOKENS USED (SO FAR)</small><strong>'+fmt(tt.tokens)+'</strong><span>Ask Echo assistant</span></article>'
        +'<article><small>ESTIMATED COST (SO FAR)</small><strong>$'+Number(tt.cost_usd||0).toFixed(4)+'</strong><span>our own record</span></article>'
        +'<article><small>LAST USED</small><strong>'+formatAdminDate(tt.last_used)+'</strong><span>First used: '+formatAdminDate(tt.first_used)+'</span></article>'
        +'</div><h3>This month on the '+esc(pl.plan_key||'free')+' plan</h3><div class="admin-profile-grid">'
        +'<article><small>VOICE CHARACTERS THIS MONTH</small><strong>'+fmt(mo.characters)+' of '+fmt(pt.limit)+'</strong><span>'+fmt(pt.remaining)+' left this month</span></article>'
        +'<article><small>AI TOKENS THIS MONTH</small><strong>'+fmt(mo.tokens)+' of '+fmt(pa.limit)+'</strong><span>'+fmt(pa.remaining)+' left this month</span></article>'
        +'<article><small>REQUESTS THIS MONTH</small><strong>'+fmt(mo.requests)+'</strong><span>Cost $'+Number(mo.cost_usd||0).toFixed(4)+'</span></article>'
        +'<article><small>ALLOWANCE RESETS</small><strong>'+(pt.resets_at?formatAdminDate(pt.resets_at):'—')+'</strong><span>Monthly allowance</span></article>'
        +'</div>';
    }
  }
  if(tab==='personal')content='<form class="admin-edit-form" data-admin-profile-form><label>Display name<input name="name" value="'+esc(u.name)+'" maxlength="80" required></label><label>Username<input name="username" value="'+esc(u.username||'')+'" pattern="[A-Za-z0-9_]{3,40}" required></label><div class="admin-form-wide"><small>Registered email</small><strong>'+esc(u.email)+'</strong><span>Email changes remain pending until the new address is verified.</span></div><button class="btn primary" type="submit">Save personal information</button><button class="btn" type="button" data-admin-profile-action="change_email">Change registered email</button></form><div class="admin-profile-grid"><article><small>PENDING EMAIL</small><strong>'+esc(u.pending_email||'None')+'</strong></article><article><small>EMAIL VERIFIED</small><strong>'+(u.email_verified_at?'Yes':'No')+'</strong></article></div>';
  if(tab==='security')content='<div class="admin-profile-grid"><article><small>ACCOUNT STATUS</small>'+adminStatusTag(u.account_status)+'</article><article><small>EMAIL VERIFICATION</small><strong>'+(u.email_verified_at?'Verified':'Unverified')+'</strong></article><article><small>PASSWORD RESET</small><strong>'+(u.force_password_reset?'Required at next login':'Not required')+'</strong></article><article><small>ACTIVE SESSIONS</small><strong>'+profile.active_sessions.length+'</strong></article><article><small>PENDING EMAIL</small><strong>'+esc(u.pending_email||'None')+'</strong></article></div><div class="admin-security-actions"><button class="btn" data-admin-profile-action="trigger_reset">Send password reset email</button><button class="btn" data-admin-profile-action="force_reset">Require password reset</button><button class="btn" data-admin-profile-action="resend_verification">Resend verification email</button><button class="btn" data-admin-profile-action="manual_verify">Verify email with documented proof</button><button class="btn" data-admin-profile-action="force_logout">Force logout from all devices</button><button class="btn" data-admin-profile-action="unlock">Unlock after security lockout</button><button class="btn" data-admin-set-status="active">Reactivate / unsuspend</button><button class="btn" data-admin-set-status="suspended">Suspend account</button><button class="btn" data-admin-set-status="deactivated">Deactivate account</button><button class="btn danger" data-admin-profile-action="delete_user">Permanently delete account</button></div>';
  if(tab==='login_history')content=adminProfileTable(profile.login_history,x=>'<article><strong>'+(x.succeeded?'Successful sign-in':'Failed sign-in')+'</strong><span>'+formatAdminDate(x.created_at)+'</span><small>'+esc(x.user_agent||'Unknown device')+' · network hash '+esc((x.ip_hash||'unknown').slice(0,12))+'</small></article>','No login history is recorded yet.');
  if(tab==='activity_history')content=adminProfileTable(profile.activity_history,x=>'<article><strong>'+esc(x.event_type.replaceAll('_',' '))+'</strong><span>'+formatAdminDate(x.created_at)+'</span><small>'+esc(x.book_title||'')+'</small></article>','No activity history is recorded yet.');
  if(tab==='support_history')content='<h3>Support tickets</h3>'+adminProfileTable(profile.support_tickets,x=>'<article><strong>#'+Number(x.id)+' · '+esc(x.subject)+'</strong><span>'+esc(x.status)+' · '+esc(x.priority)+' · '+esc(x.category)+' · '+formatAdminDate(x.created_at)+'</span><button class="btn small" data-ticket-view="'+Number(x.id)+'">Open ticket</button></article>','No tickets recorded.')+'<h3>Legacy support messages</h3>'+adminProfileTable(profile.support_history,x=>'<article><strong>'+(x.sender_is_admin?'Administrator reply':'User message')+'</strong><span>'+formatAdminDate(x.created_at)+'</span><p>'+esc(x.message_body)+'</p></article>','No support conversation history.');
  if(tab==='admin_notes')content='<form class="admin-note-form" data-admin-note-form><label for="admin-note-text">Private note</label><textarea id="admin-note-text" name="note" maxlength="4000" required placeholder="Add an internal account note"></textarea><button class="btn primary" type="submit">Add private note</button></form>'+adminProfileTable(profile.admin_notes,x=>'<article><strong>'+esc(x.admin_name)+'</strong><span>'+formatAdminDate(x.created_at)+'</span><p>'+esc(x.note)+'</p></article>','No private notes.');
  if(tab==='account_changes')content='<h3>Email change history</h3>'+adminProfileTable(profile.email_history,x=>'<article><strong>'+esc(x.old_email)+' → '+esc(x.new_email)+'</strong><span>'+formatAdminDate(x.created_at)+'</span><small>'+esc(x.reason||'Verified email change')+'</small></article>','No email changes recorded.')+'<h3>Administrative history</h3>'+adminProfileTable(profile.account_changes,x=>'<article><strong>'+esc(x.action.replaceAll('_',' '))+'</strong><span>'+formatAdminDate(x.created_at)+'</span><small>'+esc(x.details||'')+'</small></article>','No administrative changes recorded.');
  if(tab==='security'&&adminCan('security.impersonate')&&!Number(u.is_super_admin))content+='<button class="btn" type="button" data-admin-view-as="'+Number(u.id)+'">View as user (read-only)</button>';
  return '<div class="admin-profile-head"><div><span class="admin-kicker">ACCOUNT PROFILE · #'+Number(u.id)+'</span><h2>'+esc(u.name)+'</h2><p>@'+esc(u.username||'')+' · '+esc(u.email)+'</p></div><button class="btn small" data-admin-close-profile>Close</button></div><nav class="admin-profile-tabs" aria-label="Account profile tabs">'+tabs.map(x=>'<button type="button" class="'+(tab===x[0]?'active':'')+'" data-admin-profile-tab="'+x[0]+'">'+x[1]+'</button>').join('')+'</nav><section class="admin-profile-content">'+content+'</section>';
}
async function openAdminProfile(userId,tab='overview'){
  activeAdminProfileTab=tab;const dialog=document.querySelector('#admin-profile-dialog'),content=document.querySelector('#admin-profile-content');
  content.innerHTML='<div class="empty">Loading account profile…</div>';if(!dialog.open)dialog.showModal();
  try{activeAdminProfile=await requestJSON('/api/account_admin.php?action=profile&user_id='+Number(userId));content.innerHTML=renderAdminProfile(activeAdminProfile,tab);applyAdminPermissionVisibility(content)}
  catch(error){content.innerHTML='<div class="admin-profile-head"><h2>Account profile</h2><button class="btn small" data-admin-close-profile>Close</button></div><div class="empty">'+esc(error.message)+'</div>'}
}

async function openMessages(userId=null){const id=Number(userId||currentUser?.id);const dialog=document.querySelector('#inbox-dialog'),content=document.querySelector('#inbox-content');content.innerHTML='<div class="empty">Loading messages…</div>';if(!dialog.open)dialog.showModal();try{const data=await requestJSON(`/api/messages.php${currentUser?.is_admin?`?user_id=${id}`:''}`);if(id===Number(currentUser?.id)&&typeof markReaderSupportNotificationsRead==='function')markReaderSupportNotificationsRead();content.innerHTML=`<div class="reader-head"><strong>${currentUser?.is_admin?'User conversation':'Inbox & support'}</strong><button class="btn small" data-close-inbox>Close</button></div><div class="inbox-thread">${data.messages.length?data.messages.map(message=>`<article class="message-bubble ${message.from==='you'?'mine':''}"><span>${message.from==='you'?'You':message.from==='support'?'Echo Reader support':'User'}</span><p>${esc(message.body)}</p><time>${formatAdminDate(message.created_at)}</time></article>`).join(''):'<div class="empty">No messages yet. Send a message to Echo Reader support.</div>'}</div><form class="message-form" data-message-form data-user-id="${id}"><textarea name="message" maxlength="2000" required placeholder="${currentUser?.is_admin?'Write a reply…':'How can we help?'}"></textarea><button class="btn primary" type="submit">Send message</button></form>`}catch(error){content.innerHTML=`<div class="reader-head"><strong>Messages</strong><button class="btn small" data-close-inbox>Close</button></div><div class="empty">${esc(error.message)}</div>`}}
async function openSupportCenter(){await openMessages();if(currentUser?.is_admin)return;const content=document.querySelector('#inbox-content');try{const data=await featureRequest('my_tickets');content.insertAdjacentHTML('beforeend','<section class="my-support-tickets"><h3>Your support tickets</h3>'+featureRows(data.tickets,t=>'<article><strong>#'+Number(t.id)+' · '+esc(t.subject)+'</strong><span>'+esc(t.status)+' · '+esc(t.priority)+' · '+esc(t.category)+' · '+formatAdminDate(t.updated_at)+'</span><button class="btn small" data-own-ticket-open="'+Number(t.id)+'">View conversation</button></article>','No support tickets yet.')+'</section><form class="feature-form" data-own-ticket-create><h3>Open a support ticket</h3><label>Category<select name="category"><option value="login">Login problems</option><option value="password">Password problems</option><option value="email">Email problems</option><option value="recovery">Account recovery</option><option value="payment">Payment problems</option><option value="technical">Technical issues</option><option value="feature">Feature assistance</option><option value="security">Security concerns</option><option value="general">General enquiries</option></select></label><label>Subject<input name="subject" maxlength="180" required></label><label class="admin-form-wide">What do you need help with?<textarea name="message" maxlength="5000" required></textarea></label><button class="btn primary" type="submit">Create ticket</button></form>')}catch(error){content.insertAdjacentHTML('beforeend','<div class="empty">Support tickets are unavailable: '+esc(error.message)+'</div>')}}
async function openOwnTicket(ticketId){const node=document.querySelector('#inbox-content');try{const data=await featureRequest('ticket_view&ticket_id='+Number(ticketId)),t=data.ticket;node.innerHTML='<div class="reader-head"><strong>Ticket #'+Number(t.id)+' · '+esc(t.subject)+'</strong><button class="btn small" data-own-ticket-back>Back to support</button></div><p>'+esc(t.status)+' · '+esc(t.priority)+' · '+esc(t.category)+'</p><div class="inbox-thread">'+(data.messages.length?data.messages.map(m=>'<article class="message-bubble '+(Number(m.sender_id)===Number(currentUser.id)?'mine':'')+'"><span>'+esc(m.sender_name)+'</span><p>'+esc(m.message_body)+'</p><time>'+formatAdminDate(m.created_at)+'</time></article>').join(''):'<div class="empty">No replies yet.</div>')+'</div>'+(t.status==='closed'?'<p>This ticket is closed. Contact support to have it reopened.</p>':'<form class="message-form" data-own-ticket-reply><input type="hidden" name="ticket_id" value="'+Number(t.id)+'"><textarea name="message" maxlength="5000" required placeholder="Reply to support…"></textarea><button class="btn primary" type="submit">Send reply</button></form>')}catch(error){node.innerHTML='<div class="empty">'+esc(error.message)+'</div>'}}
function formatAdminDate(value){if(!value)return'Never';const date=new Date(String(value).replace(' ','T')+'Z');return Number.isNaN(date.getTime())?'Unknown':new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'}).format(date)}
document.addEventListener('click',async e=>{
  const jump=e.target.closest('[data-admin-jump]');if(jump){document.getElementById(jump.dataset.adminJump)?.scrollIntoView({behavior:'smooth',block:'start'});document.querySelectorAll('.admin-nav[data-admin-jump]').forEach(x=>x.classList.toggle('active',x===jump));return}
  if(e.target.closest('[data-close-inbox]')){document.querySelector('#inbox-dialog').close();return}
  if(e.target.closest('[data-admin-close-profile]')){document.querySelector('#admin-profile-dialog').close();return}
  if(e.target.closest('[data-open-inbox]')){openSupportCenter();return}
  const reply=e.target.closest('[data-admin-message]');if(reply){openMessages(reply.dataset.adminMessage);return}
  if(e.target.closest('[data-admin-refresh]')){loadAdminDashboard(adminCurrentPage);return}
  if(e.target.closest('[data-admin-filter-reset]')){['admin-search','admin-status-filter','admin-role-filter','admin-verification-filter','admin-date-from','admin-date-to'].forEach(id=>{const field=document.getElementById(id);if(field)field.value=''});const sort=document.querySelector('#admin-sort');if(sort)sort.value='registration';loadAdminDashboard(1);return}
  const page=e.target.closest('[data-admin-page]');if(page){loadAdminDashboard(Number(page.dataset.adminPage));return}
  const profile=e.target.closest('[data-admin-profile]');if(profile){openAdminProfile(Number(profile.dataset.adminProfile));return}
  const tab=e.target.closest('[data-admin-profile-tab]');if(tab&&activeAdminProfile){activeAdminProfileTab=tab.dataset.adminProfileTab;document.querySelector('#admin-profile-content').innerHTML=renderAdminProfile(activeAdminProfile,activeAdminProfileTab);applyAdminPermissionVisibility(document.querySelector('#admin-profile-content'));return}
  const actionButton=e.target.closest('[data-admin-profile-action]');if(actionButton&&activeAdminProfile){
    const action=actionButton.dataset.adminProfileAction,id=Number(activeAdminProfile.user.id);
    if(action==='change_email'){const email=prompt('Enter the new email address:');if(email)adminAccountAction(action,id,{email})}
    else adminAccountAction(action,id);
    return
  }
  const statusButton=e.target.closest('[data-admin-set-status]');if(statusButton&&activeAdminProfile){adminAccountAction('set_status',Number(activeAdminProfile.user.id),{status:statusButton.dataset.adminSetStatus});return}
  const quick=e.target.closest('[data-admin-quick]');if(quick){adminAccountAction(quick.dataset.action,Number(quick.dataset.adminQuick));return}
  const recovery=e.target.closest('[data-recovery-review]');if(recovery){
    const decision=recovery.dataset.decision,identity_method=decision==='approved'?(prompt('Describe the identity verification performed (for example, verified support case plus callback to existing contact):')||''):'Administrator review';
    if(decision==='approved'&&!identity_method)return;
    adminAccountAction('review_recovery',Number(recovery.dataset.userId),{request_id:Number(recovery.dataset.recoveryReview),decision,identity_method});return
  }
  if(e.target.closest('[data-admin-create-user]')){
    const name=prompt('New user display name:');if(!name)return;
    const username=prompt('New username (3–40 letters, numbers or underscores):');if(!username)return;
    const email=prompt('New user email address:');if(!email)return;
    if(!await adminStepUp())return;
    const reason=prompt('Reason for creating this account:')||'';if(!reason)return;
    try{await requestJSON('/api/account_admin.php?action=create_user',{method:'POST',body:JSON.stringify({name,username,email,reason})});notify('Account created. Verification and password setup emails were attempted.');loadAdminDashboard(1)}catch(error){notify(error.message)}
    return
  }
  const plus=e.target.closest('[data-admin-plus]');if(plus){plus.disabled=true;try{await requestJSON('/api/admin.php?action=set_echo_plus',{method:'POST',body:JSON.stringify({user_id:Number(plus.dataset.adminPlus),enabled:plus.dataset.enabled==='true'})});notify('Echo Plus status updated.');loadAdminDashboard(adminCurrentPage)}catch(error){plus.disabled=false;notify(error.message)}}
});
document.addEventListener('input',e=>{if(e.target.id!=='admin-search')return;clearTimeout(adminSearchTimer);adminSearchTimer=setTimeout(()=>loadAdminDashboard(1),300)});
document.addEventListener('change',e=>{if(e.target.matches('[data-bulk-user]')){updateAdminSelectionCount();return}if(['admin-status-filter','admin-role-filter','admin-verification-filter','admin-date-from','admin-date-to','admin-sort'].includes(e.target.id)){loadAdminDashboard(1);return}if(e.target.id==='recovery-status-filter')loadRecoveryCenter()});
document.querySelector('#inbox-dialog').addEventListener('click',e=>{if(e.target.id==='inbox-dialog')e.target.close()});
document.addEventListener('click',e=>{const open=e.target.closest('[data-own-ticket-open]');if(open){openOwnTicket(Number(open.dataset.ownTicketOpen));return}if(e.target.closest('[data-own-ticket-back]'))openSupportCenter()});
document.addEventListener('submit',async e=>{
  if(e.target.matches('[data-admin-profile-form]')){
    e.preventDefault();if(!activeAdminProfile)return;
    const form=e.target,fields=new FormData(form),button=form.querySelector('[type="submit"]');button.disabled=true;
    try{await requestJSON('/api/account_admin.php?action=update_profile',{method:'POST',body:JSON.stringify({user_id:Number(activeAdminProfile.user.id),name:String(fields.get('name')||''),username:String(fields.get('username')||'')})});notify('Profile information updated.');openAdminProfile(Number(activeAdminProfile.user.id),'personal');loadAdminDashboard(adminCurrentPage)}
    catch(error){notify(error.message);button.disabled=false}return
  }
  if(e.target.matches('[data-admin-note-form]')){
    e.preventDefault();if(!activeAdminProfile)return;
    const form=e.target,fields=new FormData(form),button=form.querySelector('[type="submit"]');button.disabled=true;
    try{await requestJSON('/api/account_admin.php?action=add_note',{method:'POST',body:JSON.stringify({user_id:Number(activeAdminProfile.user.id),note:String(fields.get('note')||'')})});notify('Private note added.');openAdminProfile(Number(activeAdminProfile.user.id),'admin_notes')}
    catch(error){notify(error.message);button.disabled=false}return
  }
  if(!e.target.matches('[data-message-form]'))return;
  e.preventDefault();const form=e.target,body=String(new FormData(form).get('message')||'').trim(),userId=Number(form.dataset.userId),submit=form.querySelector('[type="submit"]');if(!body)return;submit.disabled=true;
  try{await requestJSON('/api/messages.php',{method:'POST',body:JSON.stringify({user_id:userId,message:body})});openMessages(userId)}
  catch(error){submit.disabled=false;notify(error.message)}
});

document.addEventListener('click',async e=>{
  if(e.target.closest('#user-notification-button')){if(typeof openReaderNotifications==='function')openReaderNotifications();else openUserNotifications();return}
  if(e.target.closest('[data-user-notification-close]')){document.querySelector('#user-notification-dialog')?.close();return}
  const readNotice=e.target.closest('[data-notification-read]');if(readNotice){try{await requestJSON('/api/notifications.php?action=read',{method:'POST',body:JSON.stringify({id:Number(readNotice.dataset.notificationRead)})});openUserNotifications()}catch(error){notify(error.message)}return}
  const role=e.target.closest('[data-role-select]');if(role){openFeatureRole(Number(role.dataset.roleSelect));return}
  if(e.target.closest('[data-role-history]')){const node=document.querySelector('#feature-role-history');try{const data=await featureRequest('role_history');node.hidden=false;node.innerHTML='<h3>Permission history</h3>'+featureRows(data.history,x=>'<article><strong>'+esc(x.action.replaceAll('_',' '))+' · '+esc(x.actor_name||'Admin')+'</strong><span>'+formatAdminDate(x.created_at)+' · '+esc(x.role_name||'')+'</span><small>'+esc(x.permission_key||'')+' · '+esc(x.reason||'')+' · '+esc(x.previous_value||'')+' → '+esc(x.new_value||'')+'</small></article>','No role changes recorded.')}catch(error){notify(error.message)}return}
  const ticket=e.target.closest('[data-ticket-view]');if(ticket){openFeatureTicket(Number(ticket.dataset.ticketView));return}
  if(e.target.closest('[data-ticket-close]')){document.querySelector('#feature-ticket-dialog')?.close();return}
  if(e.target.closest('[data-ticket-create]')){const user_id=Number(prompt('User ID to create a support ticket for:')||0);if(!user_id)return;const subject=prompt('Ticket subject:')||'';if(!subject)return;const category=prompt('Category: login, password, email, recovery, payment, technical, feature, security or general','general')||'general';const message=prompt('Initial ticket message:')||'';if(!message)return;try{await featureRequest('ticket_create',{method:'POST',body:JSON.stringify({user_id,subject,category,message})});notify('Support ticket created.');loadFeatureTickets()}catch(error){notify(error.message)}return}
  if(e.target.closest('[data-report-refresh]')){loadFeatureReport();return}
  if(e.target.closest('[data-security-refresh]')){loadFeatureSecurity();return}
  if(e.target.closest('[data-health-refresh]')){loadFeatureHealth();return}
  if(e.target.closest('[data-warning-history]')){const id=Number(document.querySelector('[data-moderation-form] [name="user_id"]')?.value);if(!id)return;try{const data=await featureRequest('moderation_history&user_id='+id);document.querySelector('#feature-warning-history').innerHTML=featureRows(data.warnings,x=>'<article><strong>Warning · '+esc(x.admin_name)+'</strong><span>'+formatAdminDate(x.created_at)+'</span><p>'+esc(x.warning_message)+'</p><small>'+esc(x.reason)+'</small></article>','No warnings recorded.')}catch(error){notify(error.message)}return}
  if(e.target.closest('[data-select-visible]')){const checked=e.target.closest('[data-select-visible]').checked;document.querySelectorAll('[data-bulk-user]').forEach(x=>x.checked=checked);updateAdminSelectionCount();return}
  if(e.target.closest('[data-clear-selection]')){document.querySelectorAll('[data-bulk-user],[data-select-visible]').forEach(x=>x.checked=false);updateAdminSelectionCount();return}
  if(e.target.closest('[data-bulk-apply]')){const ids=[...document.querySelectorAll('[data-bulk-user]:checked')].map(x=>Number(x.dataset.bulkUser));const operation=document.querySelector('#admin-bulk-action')?.value;if(!ids.length||!operation){notify('Select accounts and a bulk action first.');return}if(!confirm('Apply '+operation.replaceAll('_',' ')+' to '+ids.length+' accounts?'))return;if(!await adminStepUp())return;const reason=prompt('Reason for this bulk action:')||'';if(!reason)return;try{const data=await featureRequest('bulk_users',{method:'POST',body:JSON.stringify({user_ids:ids,operation,reason})});notify(data.changed+' accounts updated; '+data.skipped+' skipped.');loadAdminDashboard(adminCurrentPage)}catch(error){notify(error.message)}return}
  const revoke=e.target.closest('[data-revoke-session]');if(revoke){if(!await adminStepUp())return;const reason=prompt('Reason for revoking this session:')||'';if(!reason)return;try{await featureRequest('revoke_session',{method:'POST',body:JSON.stringify({session_hash:revoke.dataset.revokeSession,reason})});notify('Active sessions revoked.');loadFeatureSecurity()}catch(error){notify(error.message)}return}
  const viewAs=e.target.closest('[data-admin-view-as]');if(viewAs){if(!await adminStepUp())return;const reason=prompt('Troubleshooting reason (8–500 characters):')||'';if(!reason)return;try{await featureRequest('impersonate_start',{method:'POST',body:JSON.stringify({user_id:Number(viewAs.dataset.adminViewAs),reason})});const data=await featureRequest('impersonate_view');let dlg=document.querySelector('#read-only-view-dialog');if(!dlg){document.body.insertAdjacentHTML('beforeend','<dialog id="read-only-view-dialog" class="admin-profile-dialog"><div id="read-only-view-content"></div></dialog>');dlg=document.querySelector('#read-only-view-dialog');dlg.addEventListener('cancel',event=>event.preventDefault())}document.querySelector('#read-only-view-content').innerHTML='<div class="admin-profile-head"><div><span class="admin-kicker">READ-ONLY TROUBLESHOOTING VIEW</span><h2>'+esc(data.user.name)+' · #'+Number(data.user.id)+'</h2><p>'+esc(data.user.email)+' · '+esc(data.user.role)+'</p></div><button class="btn small danger" data-impersonation-end>End view</button></div><p>Changes, messages, password actions and other account activity are disabled during this session. Book text and profile photos are hidden.</p>'+(data.state?'<h3>Library summary · '+Number(data.state.book_count)+' books</h3>'+featureRows(data.state.books,b=>'<article><strong>'+esc(b.title||'Untitled')+'</strong><span>'+esc(b.author||'')+' · '+Number(b.progress||0)+'% read</span></article>','No book details available.'):'<div class="empty">No saved library data.</div>');dlg.showModal()}catch(error){notify(error.message)}return}
  if(e.target.closest('[data-impersonation-end]')){try{await featureRequest('impersonate_end',{method:'POST',body:'{}'});document.querySelector('#read-only-view-dialog')?.close();notify('Read-only view ended.');loadAdminDashboard(adminCurrentPage)}catch(error){notify(error.message)}return}
});
document.addEventListener('change',async e=>{
  if(e.target.id==='feature-ticket-filter'){loadFeatureTickets();return}
  if(e.target.matches('[data-role-permission]')){if(!adminCan('roles.manage'))return;e.target.disabled=true;if(!await adminStepUp()){e.target.checked=!e.target.checked;e.target.disabled=false;return}const reason=prompt('Reason for this permission change:')||'';if(!reason){e.target.checked=!e.target.checked;e.target.disabled=false;return}try{await featureRequest('role_permission',{method:'POST',body:JSON.stringify({role_id:Number(e.target.dataset.roleId),permission_key:e.target.dataset.permission,granted:e.target.checked,reason})});await loadFeatureRoles();openFeatureRole(Number(e.target.dataset.roleId))}catch(error){e.target.checked=!e.target.checked;notify(error.message)}finally{e.target.disabled=false}}
});
document.addEventListener('input',e=>{if(!e.target.closest('[data-notification-form]'))return;const form=e.target.closest('[data-notification-form]'),f=new FormData(form),preview=form.querySelector('[data-notification-preview]');preview.innerHTML='<strong>'+esc(f.get('title')||'Notification title')+'</strong><p>'+esc(f.get('message')||'Notification message preview')+'</p><small>'+esc(f.get('type')||'announcement')+' · '+esc(f.get('target')||'all')+'</small>'});
document.addEventListener('submit',async e=>{
  const form=e.target,fields=new FormData(form);
  if(form.matches('[data-role-create]')){e.preventDefault();if(!await adminStepUp())return;try{await featureRequest('role_save',{method:'POST',body:JSON.stringify(Object.fromEntries(fields.entries()))});notify('Custom role created.');loadFeatureRoles()}catch(error){notify(error.message)}return}
  if(form.matches('[data-role-rename]')){e.preventDefault();if(!await adminStepUp())return;try{await featureRequest('role_save',{method:'POST',body:JSON.stringify(Object.fromEntries(fields.entries()))});notify('Role updated.');await loadFeatureRoles();openFeatureRole(Number(fields.get('role_id')))}catch(error){notify(error.message)}return}
  if(form.matches('[data-role-assign]')){e.preventDefault();if(!await adminStepUp())return;try{await featureRequest('role_assign',{method:'POST',body:JSON.stringify(Object.fromEntries(fields.entries()))});notify('Role assigned; existing sessions were ended.');loadAdminDashboard(adminCurrentPage);loadFeatureRoles()}catch(error){notify(error.message)}return}
  if(form.matches('[data-ticket-reply]')){e.preventDefault();try{await featureRequest('ticket_reply',{method:'POST',body:JSON.stringify(Object.fromEntries(fields.entries()))});openFeatureTicket(Number(fields.get('ticket_id')));loadFeatureTickets()}catch(error){notify(error.message)}return}
  if(form.matches('[data-ticket-update]')){e.preventDefault();try{await featureRequest('ticket_update',{method:'POST',body:JSON.stringify(Object.fromEntries(fields.entries()))});notify('Ticket updated.');openFeatureTicket(Number(fields.get('ticket_id')));loadFeatureTickets()}catch(error){notify(error.message)}return}
  if(form.matches('[data-ticket-note]')){e.preventDefault();try{await featureRequest('ticket_note',{method:'POST',body:JSON.stringify(Object.fromEntries(fields.entries()))});notify('Private support note added.');openFeatureTicket(Number(fields.get('ticket_id')))}catch(error){notify(error.message)}return}
  if(form.matches('[data-notification-form]')){e.preventDefault();const title=String(fields.get('title')||''),message=String(fields.get('message')||''),target=String(fields.get('target')||'all');if(!confirm('Preview before sending\n\n'+title+'\n\n'+message+'\n\nAudience: '+target+'\n\nSend this in-app notification now?'))return;if(!await adminStepUp())return;const ids=String(fields.get('user_ids')||'').split(',').map(x=>Number(x.trim())).filter(x=>x>0);const payload={title,message,type:fields.get('type'),target,role:fields.get('role'),account_status:fields.get('account_status'),user_ids:ids};try{let response=await fetch('/api/admin_features.php?action=notification_send',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}),data=await response.json();if(response.status===428&&data.recipient_count){if(!confirm('This will notify '+data.recipient_count+' users. Confirm this large audience?'))return;payload.confirm_large=true;response=await fetch('/api/admin_features.php?action=notification_send',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});data=await response.json()}if(!response.ok)throw new Error(data.error||'Notification could not be sent.');notify('Notification delivered to '+data.recipient_count+' users.');form.reset();loadFeatureNotifications()}catch(error){notify(error.message)}return}
  if(form.matches('[data-own-ticket-create]')){e.preventDefault();const payload={category:String(fields.get('category')||'general'),subject:String(fields.get('subject')||''),message:String(fields.get('message')||'')};try{await featureRequest('ticket_create',{method:'POST',body:JSON.stringify(payload)});notify('Support ticket created.');openSupportCenter()}catch(error){notify(error.message)}return}
  if(form.matches('[data-own-ticket-reply]')){e.preventDefault();const ticket_id=Number(fields.get('ticket_id')),message=String(fields.get('message')||'');try{await featureRequest('ticket_reply',{method:'POST',body:JSON.stringify({ticket_id,message})});openOwnTicket(ticket_id)}catch(error){notify(error.message)}return}
  if(form.matches('[data-moderation-form]')){e.preventDefault();const user_id=Number(fields.get('user_id')),action=String(fields.get('moderation_action'));if(!user_id)return;const payload={user_id,reason:String(fields.get('reason')||'')};if(action==='warning'){payload.message=String(fields.get('message')||'');try{await featureRequest('moderation_warning',{method:'POST',body:JSON.stringify(payload)});notify('Warning issued and user notified.');form.reset()}catch(error){notify(error.message)}}else{if(!confirm('Restrict this account to the permissions granted to the Restricted User role? Existing sessions will end.'))return;if(!await adminStepUp())return;try{await featureRequest('moderation_restrict',{method:'POST',body:JSON.stringify(payload)});notify('Account restricted; active sessions ended.');form.reset()}catch(error){notify(error.message)}}return}
});
function trackActivity(event,bookTitle=''){if(!currentUser||!userCan('platform.reading'))return;fetch('/api/activity.php',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({event,book_title:bookTitle})}).catch(()=>{})}

function coverImageFromFile(file){return new Promise((resolve,reject)=>{const image=new Image();const url=URL.createObjectURL(file);image.onload=()=>{try{const width=480,height=720,scale=Math.max(width/image.naturalWidth,height/image.naturalHeight),cropWidth=width/scale,cropHeight=height/scale,sx=(image.naturalWidth-cropWidth)/2,sy=(image.naturalHeight-cropHeight)/2,canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;canvas.getContext('2d').drawImage(image,sx,sy,cropWidth,cropHeight,0,0,width,height);resolve(canvas.toDataURL('image/jpeg',0.78))}catch(error){reject(error)}finally{URL.revokeObjectURL(url)}};image.onerror=()=>{URL.revokeObjectURL(url);reject(new Error('Could not read cover image'))};image.src=url})}
async function askForImportedCover(title,file){
 const image=await coverImageFromFile(file),dialog=document.createElement('dialog');
 dialog.className='reader-dialog import-cover-choice';
 dialog.setAttribute('aria-labelledby','import-cover-choice-title');
 dialog.innerHTML=`<div class="import-cover-choice-content">
  <h2 id="import-cover-choice-title">Choose a cover</h2>
  <p>We found cover artwork for <strong>${esc(title)}</strong>. Choose what to show in your library.</p>
  <img src="${esc(image)}" alt="Detected cover for ${esc(title)}">
  <div class="import-cover-choice-actions">
   <button type="button" class="btn primary" data-cover-choice="cover" autofocus>Use this cover</button>
   <button type="button" class="btn" data-cover-choice="colors">Use EchoReader colors</button>
  </div>
 </div>`;
 document.body.append(dialog);
 return new Promise(resolve=>{
  dialog.querySelectorAll('[data-cover-choice]').forEach(button=>button.addEventListener('click',()=>dialog.close(button.dataset.coverChoice)));
  dialog.addEventListener('cancel',event=>{event.preventDefault();dialog.close('colors')});
  dialog.addEventListener('close',()=>{const choice=dialog.returnValue;dialog.remove();resolve(choice==='cover'?image:null)},{once:true});
  dialog.showModal();
 });
}
function closeReader(){readerRouted=false;const dialog=document.querySelector('#reader-dialog');if(dialog&&dialog.open)dialog.close();if(location.hash.startsWith('#read')){location.hash='books'}else{try{render()}catch{}}}
function markdownToText(raw){return String(raw||'').replace(/\r\n?/g,'\n').replace(/```[\s\S]*?```/g,block=>block.replace(/```[^\n]*\n?/g,'').replace(/\n```$/,'')).replace(/!\[([^\]]*)\]\([^)]*\)/g,'$1').replace(/\[([^\]]+)\]\([^)]*\)/g,'$1').replace(/^\s{0,3}#{1,6}\s+/gm,'').replace(/^\s{0,3}>\s?/gm,'').replace(/(\*\*|__)(.*?)\1/g,'$2').replace(/(\*|_)(.*?)\1/g,'$2').replace(/`([^`]+)`/g,'$1').replace(/^\s*[-*+]\s+/gm,'\u2022 ').replace(/^\s*(-{3,}|\*{3,}|_{3,})\s*$/gm,'').replace(/\n{3,}/g,'\n\n').trim()}
let pdfLibPromise=null;
function loadPdfLib(){if(window.pdfjsLib)return Promise.resolve(window.pdfjsLib);if(pdfLibPromise)return pdfLibPromise;pdfLibPromise=new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';script.onload=()=>{try{window.pdfjsLib.GlobalWorkerOptions.workerSrc='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';resolve(window.pdfjsLib)}catch(error){reject(new Error('The PDF reader could not start.'))}};script.onerror=()=>{pdfLibPromise=null;reject(new Error('The PDF reader could not be downloaded. Check your connection.'))};document.head.appendChild(script)});return pdfLibPromise}
async function pdfBookFromFile(file){
 const lib=await loadPdfLib(),data=new Uint8Array(await file.arrayBuffer()),pdf=await lib.getDocument({data}).promise;
 const firstPage=await pdf.getPage(1),baseViewport=firstPage.getViewport({scale:1});
 let cover=null,coverError=null;
 try{
  const scale=Math.min(2,1440/Math.max(baseViewport.width,baseViewport.height),Math.max(960/baseViewport.width,1440/baseViewport.height));
  const viewport=firstPage.getViewport({scale}),canvas=document.createElement('canvas');
  canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
  const context=canvas.getContext('2d',{alpha:false});
  if(!context)throw Error('PDF cover rendering is unavailable.');
  await firstPage.render({canvasContext:context,viewport}).promise;
  cover=await new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('Could not render the PDF cover.')),'image/jpeg',.84));
  canvas.width=0;canvas.height=0;
 }catch(error){coverError=error}
 const lines=[];
 for(let pageNumber=1;pageNumber<=pdf.numPages;pageNumber++){
  const page=pageNumber===1?firstPage:await pdf.getPage(pageNumber),content=await page.getTextContent();
  let line='',lastTop=null;
  for(const item of content.items){
   if(typeof item.str!=='string')continue;
   const top=item.transform?item.transform[5]:null;
   if(lastTop!==null&&top!==null&&Math.abs(top-lastTop)>2){if(line.trim())lines.push(line.trim());line=''}
   line+=item.str;
   if(item.hasEOL){if(line.trim())lines.push(line.trim());line=''}
   if(top!==null)lastTop=top;
  }
  if(line.trim())lines.push(line.trim());
  lines.push('');
 }
 return {text:lines.join('\n').replace(/\n{3,}/g,'\n\n').trim(),cover,coverError};
}
function bookBase(name){return name.replace(/\.[^.]+$/,'').toLowerCase().replace(/\s+cover$/,'').replace(/[-_\s]+/g,' ').trim()}
function celebratePlan(title){playUiSound('notification');const celebration=document.createElement('div');celebration.className='plan-celebration';celebration.setAttribute('role','status');celebration.setAttribute('aria-live','polite');celebration.innerHTML=`<div class="celebration-confetti" aria-hidden="true">${Array.from({length:12},(_,i)=>`<i style="--i:${i};--dx:${(i-6)*12}px;--rotation:${i*75}deg;left:${20+i*5}%"></i>`).join('')}</div><div class="celebration-message"><span class="celebration-spark">✦</span><strong>Plan complete!</strong><span>${esc(title)} — congratulations.</span></div>`;document.body.append(celebration);setTimeout(()=>celebration.remove(),2800)}
document.addEventListener('click',e=>{const remove=e.target.closest('[data-remove-plan]');if(!remove)return;const plan=state.plans.find(p=>p.id===remove.dataset.removePlan);if(!plan)return;state.plans=state.plans.filter(p=>p.id!==plan.id);save();render();notify('Reading plan removed.')});
document.addEventListener('change',e=>{if(e.target.matches('[data-plan-check]')&&e.target.checked){const plan=state.plans.find(p=>p.id===e.target.dataset.planCheck);if(plan&&plan.done>=plan.days)celebratePlan(plan.title)}});
document.querySelector('#file-picker').addEventListener('change',async e=>{
  const files=Array.from(e.target.files||[]);
  if(!files.length)return;
  const isBook=file=>/\.(txt|md|markdown|pdf|epub)$/i.test(file.name);
  const textFiles=files.filter(isBook);
  const imageFiles=files.filter(file=>/^image\/(jpeg|png|webp)$/i.test(file.type)||/\.(jpe?g|png|webp)$/i.test(file.name));
  if(!textFiles.length){notify('Choose a .epub, .txt, .md or .pdf book. You can select its cover image at the same time.');e.target.value='';return}
  let added=0,coverWarnings=0;
  const importedIds=new Set();
  for(const file of textFiles){
    try{
      let text='', epub=null,pdfCover=null,pdfCoverError=null;
      if(/\.epub$/i.test(file.name)){
        notify(`Opening ${file.name}…`);
        epub=await readEpub(file);
        text=epub.text;
      }
      else if(/\.pdf$/i.test(file.name)){notify(`Reading ${file.name}…`);const pdf=await pdfBookFromFile(file);text=pdf.text;pdfCover=pdf.cover;pdfCoverError=pdf.coverError}
      else{const raw=await file.text();text=/\.(md|markdown)$/i.test(file.name)?markdownToText(raw):raw}
      text=(text||'').trim();
      if(!text){notify(`No readable text was found in ${file.name}. Scanned PDFs need to be text PDFs, or use a .txt or .md file instead.`);continue}
      const title=epub?.title||file.name.replace(/\.(txt|md|markdown|pdf|epub)$/i,'').replace(/[-_]/g,' ').trim()||'Untitled book';
      const base=bookBase(file.name),matchedCover=imageFiles.find(image=>bookBase(image.name)===base),sharedCover=textFiles.length===1?imageFiles.find(image=>bookBase(image.name)==='cover'):null,coverFile=matchedCover||sharedCover||epub?.cover||pdfCover;
      let coverImage=null;
      if(coverFile){try{coverImage=await askForImportedCover(title,coverFile)}catch{coverWarnings++}}
      else if(pdfCoverError)coverWarnings++;
      state.books.unshift({id:'import-'+Date.now()+Math.random().toString(16).slice(2,6),isUserBook:true,title,author:epub?.author||'Your collection',genre:'Imported book',tone:'Your own words',color:['#00E5FF','#1A5CFF','#050507'],description:'A book you brought to your reading room.',chapters:epub?.chapters||1,progress:0,text,...(coverImage?{cover:coverImage}:{})});
      importedIds.add(state.books[0].id);
      added++;
    }catch(error){notify(error&&error.message?`Could not read ${file.name}: ${error.message}`:`Could not read ${file.name}. Please try a .epub, .txt, .md or text-based .pdf file.`)}
  }
  if(added && save()===false){
    state.books=state.books.filter(book=>!importedIds.has(book.id));
    e.target.value='';
    return;
  }
  e.target.value='';
  location.hash='books';
  render();
  if(added){notify(coverWarnings?`${added===1?'Your book was':'Your books were'} imported. ${coverWarnings} cover${coverWarnings===1?'':'s'} could not be read, so EchoReader colors were kept.`:`${added===1?'Your book is':'Your books are'} ready on the Your Books shelf.`);if(window.readerMotion&&typeof window.readerMotion.importSucceeded==='function')window.readerMotion.importSucceeded(added)}
},true);

/* Show or hide a typed password so people can check it before they log in. */
document.addEventListener('click', function (event) {
  var button = event.target && event.target.closest ? event.target.closest('[data-pw-toggle]') : null;
  if (!button) return;
  var box = button.parentNode;
  var input = box && box.querySelector ? box.querySelector('input') : null;
  if (!input) return;
  var show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  button.textContent = show ? 'Hide' : 'Show';
  button.setAttribute('aria-pressed', show ? 'true' : 'false');
  button.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
  try { input.focus(); input.setSelectionRange(input.value.length, input.value.length); } catch (error) {}
});

/* Terms & Conditions and Privacy Policy, opened from the login and sign-up card. */
(function () {
  'use strict';
  var DOCS = {
    terms: {
      title: 'Terms & Conditions',
      html: '' +
        '<h3>1. About these terms</h3>' +
        '<p>These terms cover your use of Echo Reader. Echo Reader is a reading and listening app and website. The app and the website run in South Africa. By making an account, you agree to these terms.</p>' +
        '<h3>2. Your account</h3>' +
        '<ul>' +
        '<li>Give true details when you sign up.</li>' +
        '<li>Keep your password private. You are responsible for what happens under your account.</li>' +
        '<li>One account is for one person. Do not share your login.</li>' +
        '<li>You can change or delete your account at any time.</li>' +
        '</ul>' +
        '<h3>3. Your reading material</h3>' +
        '<p>The books and text you upload stay yours. Upload only material you have the right to use. We store and read your text only to give you the service, such as showing it and reading it aloud.</p>' +
        '<h3>4. Memberships and billing</h3>' +
        '<p>EchoReader offers EchoReader Free, EchoReader Plus and EchoReader Pro Plus. Free costs nothing. Plus and Pro Plus are paid monthly subscriptions. The price of each plan is shown on the Plans page and in the store before you buy.</p>' +
        '<ul>' +
        '<li>Paid plans renew each month until you cancel. We show you the price and billing period before you agree.</li>' +
        '<li>You can cancel at any time. After you cancel, you keep access until the end of the period you already paid for, or longer if the law or the store rules require it.</li>' +
        '<li>If you buy a plan in the Google Play Store or the Apple App Store, that store handles payment, renewal, cancellation and refunds under its own rules. You manage or cancel the subscription in that store account.</li>' +
        '<li>On the website, an approved payment provider handles the payment. EchoReader does not see or store your full card details.</li>' +
        '<li>If a payment is declined, we may keep the plan active for a short grace period. Fix the payment in the store or payment portal to keep access.</li>' +
        '<li>Cloud narration and Ask Echo have monthly usage allowances shown on the Plans page. Unused allowance does not carry over. When cloud narration is unavailable or used up, EchoReader uses your device voice.</li>' +
        '<li>A cancelled subscription follows the paid-through date confirmed by the payment provider. Upgrades and downgrades follow the rules of the channel where you bought the plan.</li>' +
        '<li>Refunds and cancellation rights follow South African consumer law, including the Consumer Protection Act 68 of 2008, and the rules of the store you bought from.</li>' +
        '<li>An administrator may give you a plan by hand for a limited period. It can also be removed by hand.</li>' +
        '</ul>' +
        '<p>Questions about a plan or a payment? Email <a href="mailto:info@echoreadermobile.co.za">info@echoreadermobile.co.za</a>.</p>' +
        '<h3>5. Fair use</h3>' +
        '<p>Do not use Echo Reader to:</p>' +
        '<ul>' +
        '<li>break the law, or upload illegal or harmful material;</li>' +
        '<li>attack, break into or overload the service;</li>' +
        '<li>copy, scrape or resell other people\'s content;</li>' +
        '<li>send spam or abuse to other users.</li>' +
        '</ul>' +
        '<h3>6. Voice and audio</h3>' +
        '<p>The spoken audio is made by a text-to-speech service. It can make mistakes. It is not a human reading and should not be used where a mistake could cause harm.</p>' +
        '<h3>7. Ending use</h3>' +
        '<p>You may stop using Echo Reader at any time. We may pause or close an account that breaks these terms.</p>' +
        '<h3>8. Availability</h3>' +
        '<p>We try to keep the service running, but we do not promise it is always online. Features may change or be removed.</p>' +
        '<h3>9. Liability</h3>' +
        '<p>The service is provided as it is. We are not liable for indirect loss or for lost data. Nothing in these terms limits your rights under South African consumer law.</p>' +
        '<h3>10. Changes to these terms</h3>' +
        '<p>We may update these terms. The newest version is always on this page. If the change is important, we will show a notice in the app.</p>' +
        '<h3>11. Law and contact</h3>' +
        '<p>These terms follow the law of South Africa. Questions? Email <a href="mailto:info@echoreadermobile.co.za">info@echoreadermobile.co.za</a>.</p>'
    },
    privacy: {
      title: 'Privacy Policy',
      html: '' +
        '<h3>1. Who we are</h3>' +
        '<p>Echo Reader is a reading and listening app and website. We run it in South Africa. We handle your personal information under the Protection of Personal Information Act (POPIA).</p>' +
        '<h3>2. What we collect</h3>' +
        '<ul>' +
        '<li>Account details: display name, email address, username and your password. We store the password only as a one-way hash, so no one can read it.</li>' +
        '<li>Your library: book titles, reading progress and reading plans.</li>' +
        '<li>Usage: sign-in times, recent actions and active sessions.</li>' +
        '<li>Support messages you send to us.</li>' +
        '<li>Optional profile photo.</li>' +
        '<li>Membership details: your plan, payment status, store or payment reference and dates. We do not store full card details.</li>' +
        '</ul>' +
        '<h3>3. What we do not show</h3>' +
        '<p>Administrators can see your email, book titles and progress, membership status, recent usage and support messages. They cannot see your book text, your profile photo or your card details. We do not sell your personal information.</p>' +
        '<h3>4. Why we use it</h3>' +
        '<ul>' +
        '<li>To give you the service and keep your library in place.</li>' +
        '<li>To keep accounts safe and to stop abuse.</li>' +
        '<li>To answer your support messages.</li>' +
        '<li>To show your progress and your reading plans.</li>' +
        '<li>To run memberships, usage allowances, billing, refunds and account recovery.</li>' +
        '</ul>' +
        '<h3>5. Who else sees it</h3>' +
        '<p>Our hosting provider stores the app and the database. Google Cloud text-to-speech reads your text aloud, so short pieces of text pass through that service to make the audio. When you buy or renew a paid plan, the payment provider or app store handles the payment and shares only the payment status, reference, amount, plan and account link with us. We do not receive or store your full card details. These providers may process the information only to give that service.</p>' +
        '<h3>6. Emails</h3>' +
        '<p>We send account emails, such as verification and password reset links. We do not send marketing email without your consent.</p>' +
        '<h3>7. How we keep it safe</h3>' +
        '<p>We use HTTPS for all traffic, one-way password hashes and limited administrator access. No system is fully safe, but we take these steps to protect your information.</p>' +
        '<h3>8. How long we keep it</h3>' +
        '<p>We keep your information while your account is open. When you delete your account, we remove your personal information, unless the law says we must keep it.</p>' +
        '<h3>9. Your rights</h3>' +
        '<p>You may ask for a copy of your information, ask us to correct it, ask us to delete it, or object to how we use it. Email <a href="mailto:info@echoreadermobile.co.za">info@echoreadermobile.co.za</a> and we will help. You can manage or cancel a paid plan in the store or payment portal where you bought it, and you can ask us to delete your account at any time.</p>' +
        '<h3>10. Children</h3>' +
        '<p>You must be 13 or older to make an account. If you are younger, ask a parent or guardian to agree first.</p>' +
        '<h3>11. Cookies and storage</h3>' +
        '<p>We use a session cookie to keep you signed in, and your browser storage for settings such as your colour theme. We do not use advertising trackers.</p>' +
        '<h3>12. Changes and contact</h3>' +
        '<p>If this policy changes, the newest version is on this page. Questions? Email <a href="mailto:info@echoreadermobile.co.za">info@echoreadermobile.co.za</a>.</p>'
    }
  };
  var dialog = null;

  function build() {
    if (dialog) return dialog;
    dialog = document.createElement('dialog');
    dialog.id = 'auth-legal-dialog';
    dialog.className = 'legal-dialog';
    dialog.setAttribute('aria-labelledby', 'legal-title');
    dialog.innerHTML = '<div class="legal-sheet"><div class="legal-head"><h2 id="legal-title">Terms</h2><button type="button" class="legal-close" data-legal-close aria-label="Close">Close</button></div><div class="legal-body" id="legal-body" tabindex="0"></div></div>';
    dialog.addEventListener('click', function (event) {
      if (event.target === dialog || event.target.closest('[data-legal-close]')) dialog.close();
    });
    document.body.appendChild(dialog);
    return dialog;
  }

  document.addEventListener('click', function (event) {
    var button = event.target.closest('[data-legal-doc]');
    if (!button) return;
    var doc = DOCS[button.getAttribute('data-legal-doc')];
    if (!doc) return;
    event.preventDefault();
    var box = build();
    if (!box.open) box.showModal();
    box.querySelector('#legal-title').textContent = doc.title;
    var body = box.querySelector('#legal-body');
    body.innerHTML = doc.html;
    body.scrollTop = 0;
    try { body.focus({ preventScroll: true }); } catch (error) {}
  });
})();
