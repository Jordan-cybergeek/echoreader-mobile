/* Production entry: the separate design preview never loads this file. */
startAuth();
if (typeof navigator !== 'undefined' && navigator.serviceWorker && typeof navigator.serviceWorker.register === 'function' && /^https?:$/i.test(location.protocol)) {
  var registerEchoSw = function () {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(function () {});
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', registerEchoSw);
  else registerEchoSw();
}
