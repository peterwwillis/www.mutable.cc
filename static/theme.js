/* Light / dark theme.
   Runs in <head> so the right theme is set before the page paints.
   Order: saved choice, then the operating system setting, then light. */
(function () {
  var KEY = "mutable-theme";

  function saved() {
    try {
      return localStorage.getItem(KEY);
    } catch (error) {
      return null;
    }
  }

  function systemTheme() {
    if (window.matchMedia &&
        window.matchMedia("(prefers-color-scheme: dark)").matches) {
      return "dark";
    }
    return "light";
  }

  function markButtons(mode) {
    var buttons = document.querySelectorAll("[data-theme-set]");
    for (var index = 0; index < buttons.length; index++) {
      var isCurrent = buttons[index].getAttribute("data-theme-set") === mode;
      buttons[index].setAttribute("aria-pressed", isCurrent ? "true" : "false");
    }
  }

  function apply(mode) {
    if (mode !== "dark" && mode !== "light") {
      mode = "light";
    }
    document.documentElement.setAttribute("data-theme", mode);
    markButtons(mode);
    return mode;
  }

  function choose(mode) {
    apply(mode);
    try {
      localStorage.setItem(KEY, mode);
    } catch (error) {
      /* Private mode, or storage turned off. The theme still works. */
    }
  }

  apply(saved() || systemTheme());

  document.addEventListener("DOMContentLoaded", function () {
    markButtons(document.documentElement.getAttribute("data-theme"));
    var buttons = document.querySelectorAll("[data-theme-set]");
    for (var index = 0; index < buttons.length; index++) {
      buttons[index].addEventListener("click", function () {
        choose(this.getAttribute("data-theme-set"));
      });
    }
  });
})();
