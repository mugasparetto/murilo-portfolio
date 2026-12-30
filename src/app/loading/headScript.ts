import {
  FOLLOW,
  GIVE_UP_MS,
  NEARLY,
  STALLED_MS,
  STAR_MEDIA,
  WEIGHTS,
} from "./weights";

/**
 * The intro's first decision, made in an inline script in `<head>` (see
 * app/layout), so it is made before anything is painted and before any of the
 * app's own script has arrived.
 *
 * - **Which intro**, as `data-intro` on `<html>`, by where the page opens:
 *   `hero` at the top of the homepage; `tunnel` at a work's own address
 *   (`/:uid`), or where the browser is about to put it back partway down the
 *   Works tunnel; none anywhere else (a hash, a scroll restored to the About
 *   section), where there is something to read at once. Where it was left is
 *   read from sessionStorage, as the browser's own restore comes too late to
 *   ask.
 * - **Hold**, as `data-intro-hold`: globals.css hides the page's UI and holds
 *   the scroll under it until the reveal starts.
 * - **That there will be a canvas**, as `data-canvas`. The name and the
 *   headline are placed by the canvas and hidden until it has done so. Without
 *   the attribute they are laid out by CSS instead: no script, no WebGL (the
 *   app takes it off, see `canvasFailed` in ./intro), or a script that failed.
 * - **The outline's width**, as `--intro-line`: the canvas outline is 2 of the
 *   canvas's pixels, and the canvas's pixel ratio is the screen's held to
 *   1..1.5 (the `dpr` given to <Canvas />), so the HTML one matches it exactly.
 * - **The hero's own files**, asked for here because only this knows whether
 *   the page opens on it. The fonts are asked for by <IntroShell />.
 * - **The count, until the app runs.** The page's script is its biggest
 *   download on a first visit, and nothing in it can count itself. So this
 *   counts the page's own `/_next` files as they finish against those the HTML
 *   lists, and moves the count by the JS share of ./weights. The app stops it
 *   and carries on from the number it had reached.
 * - **The way out.** If the app never takes over, the page is let go: soon
 *   after one of its files fails, or once nothing has arrived for a while.
 *   The app may still make it after that (the bundler asks again for a file
 *   that failed), and then finds a page with no intro.
 *
 * Without script none of this runs, nothing is hidden and there is no loader:
 * the page shows as it is.
 *
 * Plain ES5 in a string: it runs as is, before any bundle, in every browser
 * that gets the page. Everything in a try: whatever it can't do, it leaves the
 * page alone.
 */

/** keep in step with the `dpr` given to <Canvas /> in ClientProvider */
const DPR_MAX = 1.5;

/** how long the bundler's second try at a failed file has */
const RETRY_MS = 2000;

/** where the page at an address was left; the address follows */
const PLACE_KEY = "intro:at:";

export const introHeadScript = `(function () {
  var d = document.documentElement;
  var head = (window.__intro = { claimed: false, shown: 0, y: 0, at: "" });
  function letGo() {
    if (head.claimed) return;
    if (head.stop) head.stop();
    d.removeAttribute("data-intro");
    d.removeAttribute("data-intro-hold");
    d.removeAttribute("data-canvas");
  }
  d.setAttribute("data-canvas", "");
  try {
    addEventListener("error", function (e) {
      var t = e.target;
      if (t && t.tagName === "SCRIPT" && /\\/_next\\//.test(t.src)) setTimeout(letGo, ${RETRY_MS});
    }, true);

    var store = null;
    try { store = window.sessionStorage; } catch (e) {}
    function get(key) { try { return (store && store.getItem(key)) || ""; } catch (e) { return ""; } }
    function here() { return location.pathname.replace(/\\/+$/, "") || "/"; }

    // which stretch of the page is on the screen: "", "tunnel" or "contact"
    function stretch() {
      var works = document.getElementById("works"), contact = document.getElementById("contact");
      if (contact && contact.getBoundingClientRect().top < innerHeight / 2) return "contact";
      return works && works.getBoundingClientRect().top < -innerHeight / 2 ? "tunnel" : "";
    }
    function leave() {
      try { store && store.setItem("${PLACE_KEY}" + here(), Math.round(scrollY) + " " + stretch()); } catch (e) {}
    }
    addEventListener("pagehide", leave);
    // a phone may drop a page in the background without another word
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "hidden") leave();
    });

    var nav = performance.getEntriesByType ? performance.getEntriesByType("navigation")[0] : null;
    var back = nav && (nav.type === "reload" || nav.type === "back_forward");
    var left = back ? get("${PLACE_KEY}" + here()).split(" ") : [];
    head.y = Number(left[0]) || 0;

    var target = "";
    if (here() !== "/") target = "tunnel";
    else if (location.hash && location.hash !== "#") target = "";
    else if (head.y > 2) { target = left[1] ? "tunnel" : ""; head.at = left[1] || ""; }
    else target = "hero";

    if (!target) {
      setTimeout(letGo, ${GIVE_UP_MS});
      return;
    }

    var dpr = Math.min(Math.max(1, window.devicePixelRatio || 1), ${DPR_MAX});
    d.style.setProperty("--intro-line", 2 / dpr + "px");
    d.setAttribute("data-intro", target);
    d.setAttribute("data-intro-hold", "");

    var star = matchMedia("${STAR_MEDIA}").matches;

    // each the way its loader will ask for it, or it would be fetched twice.
    // The model at low priority: a preload is otherwise ahead of the script,
    // which is what the page needs first
    function ask(href, as, low) {
      var link = document.createElement("link");
      link.rel = "preload";
      link.as = as;
      link.crossOrigin = "anonymous";
      if (low) link.setAttribute("fetchpriority", "low");
      link.href = href;
      document.head.appendChild(link);
    }
    if (target === "hero") {
      ask("/models/test-material.glb", "fetch", true);
      if (star) ask("/textures/star.webp", "image");
    }

    var W = ${JSON.stringify(WEIGHTS)}[target], F = ${JSON.stringify(FOLLOW)}, all = 0;
    for (var item in W) if (item !== "star" || star) all += W[item];
    var last = 0, raf = 0, text = "", polled = -1e9, js = 0, moved = 0;

    function measure(now) {
      var tags = document.querySelectorAll('script[src*="/_next/"]');
      var listed = {}, total = 0, done = 0;
      for (var i = 0; i < tags.length; i++) {
        // the polyfills are for browsers that don't fetch the rest
        if (!tags[i].noModule && !listed[tags[i].src]) { listed[tags[i].src] = 1; total++; }
      }
      var entries = performance.getEntriesByType("resource");
      for (var j = 0; j < entries.length; j++) {
        if (listed[entries[j].name] === 1 && entries[j].responseEnd > 0) { listed[entries[j].name] = 2; done++; }
      }
      // the list is whole only once the HTML is
      if (!total || document.readyState === "loading") return;
      if (done / total > js) { js = done / total; moved = now; }
    }

    function tick(now) {
      raf = requestAnimationFrame(tick);
      var dt = last ? Math.min((now - last) / 1000, 0.1) : 0;
      last = now;
      if (!moved) moved = now;
      if (now - polled > 80) { polled = now; measure(now); }
      if (now - moved > ${STALLED_MS} || now > ${GIVE_UP_MS}) return letGo();

      var goal = Math.min((js * W.js) / all, ${NEARLY});
      if (goal > head.shown) {
        var step = (goal - head.shown) * (1 - Math.exp(-dt * F.ease));
        head.shown = Math.min(goal, head.shown + Math.max(F.min * dt, Math.min(F.max * dt, step)));
      }

      var n = Math.floor(head.shown * 100);
      var next = ("00" + n).slice(-3);
      if (next === text) return;
      var shell = document.getElementById("intro");
      var count = shell && shell.querySelector(".intro-count");
      if (!count) return;
      text = next;
      count.textContent = next;
      shell.setAttribute("aria-valuenow", String(n));
    }
    raf = requestAnimationFrame(tick);
    head.stop = function () { cancelAnimationFrame(raf); };
  } catch (e) {
    letGo();
  }
})();`;
