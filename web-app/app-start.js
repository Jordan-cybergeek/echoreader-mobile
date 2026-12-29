/* Production entry: the separate design preview never loads this file. */
startAuth();
if (typeof navigator !== 'undefined' && navigator.serviceWorker && typeof navigator.serviceWorker.register === 'function' && /^https?:$/i.test(location.protocol)) {
  var showSwUpdateToast = function (waitingWorker) {
    if (!waitingWorker || document.querySelector('.sw-update-toast')) return;
    var bar = document.createElement('div');
    bar.className = 'sw-update-toast';
    bar.setAttribute('role', 'status');
    bar.setAttribute('aria-live', 'polite');
    bar.innerHTML = '<span>Update ready</span><button type="button" data-sw-refresh>Refresh</button><button type="button" class="sw-update-dismiss" data-sw-dismiss aria-label="Dismiss update notice">Later</button>';
    bar.addEventListener('click', function (event) {
      if (event.target.closest('[data-sw-dismiss]')) { bar.remove(); return; }
      if (!event.target.closest('[data-sw-refresh]')) return;
      var busyDownload = window.echoAudiobook && window.echoAudiobook.currentJob && window.echoAudiobook.currentJob()?.status === 'running';
      var busyAudio = typeof playbackActive !== 'undefined' && playbackActive;
      if ((busyDownload || busyAudio) && !window.confirm('An audiobook is currently playing or downloading. Refresh now to finish updating? Saved passages are kept.')) return;
      waitingWorker.postMessage({ type: 'SKIP_WAITING' });
    });
    document.body.appendChild(bar);
  };
  var registerEchoSw = function () {
    var refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (refreshing) return;
      refreshing = true;
      location.reload();
    });
    navigator.serviceWorker.register('./sw.js', { scope: './' }).then(function (reg) {
      if (reg.waiting && navigator.serviceWorker.controller) showSwUpdateToast(reg.waiting);
      reg.addEventListener('updatefound', function () {
        var next = reg.installing;
        if (!next) return;
        next.addEventListener('statechange', function () {
          if (next.state === 'installed' && navigator.serviceWorker.controller) showSwUpdateToast(next);
        });
      });
    }).catch(function () {});
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', registerEchoSw);
  else registerEchoSw();
}
