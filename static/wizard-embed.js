/* Size an embedded wizard iframe to fit its content.

   The wizard page is a full standalone document in static/calculate-ai-cost/.
   On the project page it sits in an iframe so its styles and scripts stay
   separate from the site's. This script grows the iframe to the height of the
   page inside it, and keeps following it as the results re-rank. */
(function () {
  'use strict';

  var frame = document.getElementById('ai-cost-wizard-frame');
  if (!frame) return;

  function fit() {
    try {
      var doc = frame.contentDocument;
      if (!doc || !doc.body) return;
      var height = Math.max(
        doc.documentElement.scrollHeight,
        doc.body.scrollHeight
      );
      frame.style.height = height + 'px';
    } catch (error) {
      /* Cross-origin or not loaded yet: keep the default height. */
    }
  }

  function watch() {
    fit();
    try {
      var body = frame.contentDocument.body;
      if (body && 'ResizeObserver' in window) {
        new ResizeObserver(fit).observe(body);
      } else {
        window.setInterval(fit, 500);
      }
    } catch (error) {
      /* Cross-origin: the default height still shows the page. */
    }
  }

  frame.addEventListener('load', watch);
})();
