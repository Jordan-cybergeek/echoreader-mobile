function photoCredit(book) {
  const photo = book?.unsplash;
  if (!photo) return '';
  const tag = '?utm_source=echo_reader&utm_medium=referral';
  return '<small class="photo-credit">Photo by <a target="_blank" rel="noopener noreferrer" href="https://unsplash.com/@' +
    encodeURIComponent(photo.username) + tag + '">' + esc(photo.author) +
    '</a> on <a target="_blank" rel="noopener noreferrer" href="https://unsplash.com/' + tag + '">Unsplash</a></small>';
}

const previewCoverSamples = [
  {name:'Misty mountain sunrise', terms:['mountain','mist','sunrise'], scene:'mountains', sky:'#142b50', glow:'#f6aa83', dark:'#253b5e', light:'#7c91a6'},
  {name:'Quiet ocean at dusk', terms:['ocean','sea','water','coast'], scene:'ocean', sky:'#182a52', glow:'#e99b83', dark:'#183b5a', light:'#668d9a'},
  {name:'Moonlit forest', terms:['forest','woods','trees','green'], scene:'forest', sky:'#142f32', glow:'#d7d5a1', dark:'#102424', light:'#486b58'},
  {name:'City lights at night', terms:['city','night','lights','urban'], scene:'city', sky:'#1d2348', glow:'#e9bd7c', dark:'#15172e', light:'#51516f'},
];

function isLocalCoverPreview() {
  return document.body.classList.contains('design-preview') || location.protocol === 'file:';
}

function previewCoverArtwork(sample) {
  const scenes = {
    mountains:'<circle cx="347" cy="190" r="50" fill="url(#glow)"/><path d="M0 430 116 236l79 96 93-151 192 249v290H0Z" fill="#314965"/><path d="m0 505 153-153 83 93 126-178 118 152v301H0Z" fill="url(#ground)"/><path d="m105 251 11-15 12 15m146-60 14-20 15 20" fill="none" stroke="#e2d4ca" stroke-width="7" opacity=".7"/>',
    ocean:'<circle cx="347" cy="202" r="48" fill="url(#glow)"/><path d="M0 355q94-37 183 0t179 0q58-24 118 0v365H0Z" fill="#234b68"/><path d="M0 423q86-34 171 0t171 0q72-28 138 0v297H0Z" fill="url(#ground)"/><path d="M0 496q93-25 185 0t185 0q60-18 110 0M0 577q83-21 168 0t168 0q81-17 144 0" fill="none" stroke="#b4c8bb" stroke-width="6" opacity=".48"/>',
    forest:'<circle cx="352" cy="179" r="39" fill="url(#glow)" opacity=".9"/><path d="M0 356 76 168l78 188 51-141 94 180 65-208 116 269v264H0Z" fill="#29483d"/><path d="m32 462 75-221 86 221 55-161 97 190 56-215 91 214v230H32Z" fill="url(#ground)"/><path d="M0 604q95-40 191 0t191 0q50-20 98 0v116H0Z" fill="#102522"/>',
    city:'<circle cx="354" cy="170" r="37" fill="url(#glow)"/><path d="M0 421h68V279h61v171h45V224h88v208h42V300h71v158h46V256h59v464H0Z" fill="url(#ground)"/><path d="M81 313h14v20H81zm0 48h14v20H81zm109-92h17v23h-17zm39 0h17v23h-17zm-39 49h17v23h-17zm39 0h17v23h-17zm112 11h15v20h-15zm46-44h15v21h-15zm44 30h15v21h-15z" fill="#f0c98b" opacity=".82"/>',
  };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 720"><defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="${sample.sky}"/><stop offset="1" stop-color="${sample.glow}"/></linearGradient><linearGradient id="ground" x2="0" y2="1"><stop stop-color="${sample.light}"/><stop offset="1" stop-color="${sample.dark}"/></linearGradient><radialGradient id="glow"><stop stop-color="#fff0c4"/><stop offset="1" stop-color="${sample.glow}"/></radialGradient></defs><rect width="480" height="720" fill="url(#sky)"/>${scenes[sample.scene]}<rect y="680" width="480" height="40" fill="${sample.dark}" opacity=".25"/></svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

function localPreviewCoverResults(query) {
  const normalized = query.toLowerCase();
  return previewCoverSamples
    .filter(sample => sample.terms.some(term => normalized.includes(term)))
    .map(sample => ({...sample, artwork:previewCoverArtwork(sample)}));
}

async function coverRequest(payload) {
  if (isLocalCoverPreview())
    throw Error('Live Unsplash search is only available in the hosted app. This preview has offline illustrations and device photos.');
  return requestJSON('/api/unsplash.php', {method:'POST',body:JSON.stringify(payload)});
}

function chooseBookCover(book) {
  const localPreview = isLocalCoverPreview();
  const dialog = document.createElement('dialog');
  dialog.className = 'cover-picker';
  dialog.setAttribute('aria-label','Choose book cover');
  dialog.innerHTML = `<header><h2>Choose cover</h2><button type="button" aria-label="Close">×</button></header>
    <form><input type="search" aria-label="${localPreview ? 'Search sample covers' : 'Search Unsplash'}" placeholder="Try misty mountains" required maxlength="60"><button class="btn primary">Search</button></form>
    <p role="status">${localPreview ? 'Offline preview illustrations only; these are not Unsplash photos.' : 'Search Unsplash by subject. Only your search words are sent.'}</p>
    <div class="cover-results"></div>
    <footer><button class="btn small" data-file>Use device photo</button>
    <input hidden type="file" accept="image/png,image/jpeg,image/webp">
    ${book.unsplash || book.customPhoto ? '<button class="btn small" data-original>Restore original</button>' : ''}</footer>`;
  document.body.append(dialog);
  const status = dialog.querySelector('[role=status]');
  const results = dialog.querySelector('.cover-results');
  const input = dialog.querySelector('[type=file]');
  dialog.querySelector('header button').onclick = () => dialog.close();
  dialog.onclose = () => dialog.remove();
  let busy = false;
  async function run(task) {
    if (busy) return;
    busy = true;
    dialog.setAttribute('aria-busy','true');
    try { await task(); }
    catch (error) { status.textContent = error.message || 'Could not update this cover.'; }
    finally { busy = false; dialog.removeAttribute('aria-busy'); }
  }
  function apply(photo, local) {
    if (!dialog.open || !state.books.includes(book)) return;
    const previous = {unsplash:book.unsplash, customPhoto:book.customPhoto};
    book.unsplash = photo;
    book.customPhoto = local;
    if (save() === false) {
      Object.assign(book,previous);
      status.textContent = 'Could not save this cover. Check storage and account access.';
      return;
    }
    dialog.close();
    render();
    notify('Cover updated.');
  }
  dialog.querySelector('[data-file]').onclick = () => { if(!busy) input.click(); };
  input.onchange = () => run(async () => {
    const file = input.files[0];
    if (!file) return;
    if (!['image/png','image/jpeg','image/webp'].includes(file.type)) throw Error('Choose a PNG, JPEG or WebP photo.');
    apply(undefined, await coverImageFromFile(file));
  });
  const reset = dialog.querySelector('[data-original]');
  if (reset) reset.onclick = () => run(() => apply());
  dialog.querySelector('form').onsubmit = e => {
    e.preventDefault();
    run(async () => {
      const query = dialog.querySelector('[type=search]').value.trim();
      if (!query) return;
      results.replaceChildren();
      let photos;
      if (localPreview) {
        photos = localPreviewCoverResults(query);
        status.textContent = photos.length ? 'Choose one of these offline preview illustrations. They are not Unsplash photos.' : 'No sample illustration matches. Try mountains, ocean, forest or city.';
      } else {
        status.textContent = 'Searching Unsplash…';
        ({photos} = await coverRequest({query}));
        status.textContent = photos.length ? 'Choose a photo to use as your cover.' : 'No photos found. Try another subject.';
      }
      for (const photo of photos) {
        const unsplash = localPreview ? null : {url:photo.url,author:photo.author,username:photo.username};
        const display = localPreview ? {title:book.title,customPhoto:photo.artwork} : {title:book.title,unsplash};
        const tile = document.createElement('div');
        tile.innerHTML = '<button aria-label="Use ' + esc(photo.name || photo.alt) + '">' + cover(display) + '</button>' +
          (localPreview ? '<small class="photo-credit">Offline preview illustration</small>' : photoCredit({unsplash}));
        tile.querySelector('button').onclick = () => run(async () => {
          if (localPreview) {
            apply(undefined, photo.artwork);
          } else {
            status.textContent = 'Saving cover…';
            const response = await coverRequest({selection:photo.token});
            if (!response.ok) throw Error('Please select the photo again.');
            apply(unsplash);
          }
        });
        results.append(tile);
      }
    });
  };
  dialog.showModal();
}