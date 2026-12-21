// Wavedash (wavedash.com) hook. On Wavedash the page has a global `Wavedash` object and the game
// stays behind Wavedash's loading screen until it calls Wavedash.init(); anywhere else (GitHub
// Pages, a local server) there is no such object and this does nothing.
//
// A plain script, loaded before openachievements (which waits for init to read the stats). It
// needs nothing from js/main.js: it follows the page's own loading screen, reporting the width of
// #loadbar as the progress and calling init once #loading is hidden (the game is shown). An error
// while loading, or LOAD_WAIT without the game showing (no WebGL, say), shows the page anyway,
// with the game's own message, rather than leave the player in front of Wavedash's loader.
// tools/wavedash.sh adds it to the Wavedash build's index.html; the site does not load it.
(function () {
  var sdk0 = window.Wavedash;
  if (!sdk0) return;
  var LOAD_WAIT = 90000;
  var done = false;
  function call(name, arg) {
    var run = function (sdk) {
      try {
        var r = sdk && typeof sdk[name] === 'function' ? sdk[name](arg) : null;
        if (r && typeof r.then === 'function') r.then(null, function () {});
      } catch (e) { /* never let the platform break the game */ }
    };
    try {
      var sdk = window.Wavedash;
      if (!sdk) return;
      if (typeof sdk[name] === 'function') run(sdk);
      else if (typeof sdk.then === 'function') sdk.then(run, function () {});
    } catch (e) { /* no Wavedash */ }
  }
  function progress(x) {
    if (!done) call('updateLoadProgressZeroToOne', Math.min(1, Math.max(0, Number(x) || 0)));
  }
  function ready() {
    if (done) return;
    done = true;
    call('updateLoadProgressZeroToOne', 1);
    call('init');
  }
  window.WavedashHook = { progress: progress, ready: ready };
  window.addEventListener('error', ready);
  window.addEventListener('unhandledrejection', ready);
  setTimeout(ready, LOAD_WAIT);

  function watch() {
    var loading = document.getElementById('loading');
    var bar = document.getElementById('loadbar');
    var sub = document.getElementById('loadsub');
    if (!loading) return ready();
    progress(0.05);
    var check = function () {
      if (loading.hidden) return ready();
      var w = bar && parseFloat(bar.style.width);
      if (isFinite(w)) progress(0.1 + 0.85 * (w / 100));
    };
    new MutationObserver(check).observe(loading, { attributes: true, subtree: true, attributeFilter: ['hidden', 'style'] });
    // boot() shows its errors (and "no WebGL") in #loadsub and stops: show the page then.
    // While loading its text ends with an ellipsis ("Si appende il noren…").
    if (sub) new MutationObserver(function () {
      if (!/…\s*$/.test(sub.textContent)) ready();
    }).observe(sub, { childList: true, characterData: true, subtree: true });
    check();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch);
  else watch();
})();
