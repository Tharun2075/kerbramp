/* Runs inside the sandboxed copy (opaque origin). Classic script. Holds the page copy,
   runs axe-core on it, applies data-only patches and undoes them. MIT, Kerbramp. */
(function () {
  'use strict';
  var port = null, els = [], order = new WeakMap(), orig = [], contrast = {}, undoLog = {}, touched = new Set(), nextToken = 1, loaded = false, fresh = false;
  var FIELD = 'input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=reset]):not([type=image]),select,textarea';
  var GENERIC = /^(image|img|picture|photo|graphic|icon|logo|button|link|label|input|field|text|title|untitled|heading|alt|description|placeholder|here|click here)$/i;
  var attrNames = function (el) { return Element.prototype.getAttributeNames.call(el); };
  var getA = function (el, n) { return Element.prototype.getAttribute.call(el, n); };
  var setA = function (el, n, v) { Element.prototype.setAttribute.call(el, n, v); };
  var delA = function (el, n) { Element.prototype.removeAttribute.call(el, n); };
  var squash = function (s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); };
  var wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

  addEventListener('message', function first(e) {
    if (port || e.source !== parent || !e.ports[0]) return;
    port = e.ports[0];
    removeEventListener('message', first);
    port.onmessage = function (m) {
      var d = m.data;
      Promise.resolve().then(function () { return OPS[d.op](d.arg || {}); }).then(
        function (r) { port.postMessage({ i: d.i, r: r }); },
        function (x) { port.postMessage({ i: d.i, x: String(x && x.message || x).slice(0, 300) }); });
    };
  });
  ['click', 'auxclick', 'submit', 'dragstart', 'drop'].forEach(function (t) {
    addEventListener(t, function (e) { e.preventDefault(); e.stopImmediatePropagation(); }, true);
  });
  addEventListener('keydown', function (e) { if (e.key === 'Enter') e.preventDefault(); }, true);

  function clean(doc, base, paste) {
    var scripts = 0, own = null;
    els.forEach(function (el) {
      var tag = el.localName;
      if (tag === 'script') scripts++;
      if (tag === 'base' && own === null && getA(el, 'href')) own = getA(el, 'href');
      if (/^(script|noscript|iframe|frame|object|embed|base|portal|fencedframe)$/.test(tag) ||
          (tag === 'link' && !/^\s*stylesheet\s*$/i.test(getA(el, 'rel') || '')) ||
          (tag === 'meta' && (getA(el, 'http-equiv') !== null || /referrer/i.test(getA(el, 'name') || '')))) {
        Element.prototype.remove.call(el);
        return;
      }
      attrNames(el).forEach(function (n) {
        var v = getA(el, n);
        if (/^on/i.test(n) || /^(target|ping|autofocus|referrerpolicy|nonce)$/i.test(n)) delA(el, n);
        else if (/^(href|xlink:href|src|action|formaction|data|to|from|values)$/i.test(n) && /^javascript:/i.test(v.replace(/[\u0000-\u0020]/g, ''))) {
          if (tag === 'a' || tag === 'area') setA(el, n, '#'); else delA(el, n);
        }
      });
    });
    if (!paste && base) {
      try { if (own) base = new URL(own, base).href; } catch (x) { /* keep the page address */ }
      var b = doc.createElement('base');
      setA(b, 'href', base);
      doc.head.insertBefore(b, doc.head.firstChild);
    }
    return scripts;
  }

  function settle(list, ms) {
    var all = list.map(function (el) {
      return new Promise(function (ok) {
        el.addEventListener('load', function () { ok(true); }, { once: true });
        el.addEventListener('error', function () { ok(false); }, { once: true });
      });
    });
    return function () { return Promise.all(all.map(function (p) { return Promise.race([p, wait(ms).then(function () { return false; })]); })); };
  }

  function load(a) {
    var doc = new DOMParser().parseFromString(String(a.html), 'text/html');
    els = Array.from(Document.prototype.querySelectorAll.call(doc, '*'));
    order = new WeakMap(); contrast = {}; undoLog = {}; touched = new Set();
    els.forEach(function (el, i) { order.set(el, i); });
    orig = els.map(function (el) { return { tag: el.localName, attrs: attrNames(el).map(function (n) { return [n, getA(el, n)]; }) }; });
    var title = squash(doc.title), scripts = clean(doc, a.base, a.paste);
    var sheets = els.filter(function (el) { return el.localName === 'link' && el.isConnected && getA(el, 'href') && !el.disabled; });
    var imgs = els.filter(function (el) { return el.localName === 'img' && el.isConnected && (getA(el, 'src') || getA(el, 'srcset')); });
    imgs.forEach(function (el) { delA(el, 'loading'); });
    var css = settle(sheets, 3500), pics = settle(imgs, 3500);
    var calm = new CSSStyleSheet();
    calm.replaceSync('*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;transition:none!important;caret-color:transparent!important}' +
      /* Films stay off in the copy, and many pages keep a film unseen until a script starts it: show its still picture. */
      'video[poster]{opacity:1!important}');
    document.adoptedStyleSheets = [calm];
    document.replaceChild(document.adoptNode(doc.documentElement), document.documentElement);
    loaded = true;
    /* A <marquee> moves without CSS. Moving text covers other text, so every scan would find something else. */
    var halt = function () { document.querySelectorAll('marquee').forEach(function (m) { HTMLMarqueeElement.prototype.stop.call(m); }); };
    halt();
    return Promise.all([css(), pics()]).then(function (r) {
      halt();
      /* Fonts are asked for only once the style sheets are in and the page is laid out. */
      if (document.body) document.body.getBoundingClientRect();
      return Promise.race([document.fonts.ready, wait(2500)]).then(function () { return r; });
    }).then(function (r) {
      fresh = true;
      var body = document.body, text = squash(body && body.innerText);
      var things = body ? body.querySelectorAll('img,input,select,textarea,button,a[href],video,svg').length : 0;
      return { title: title, lang: getA(document.documentElement, 'lang') || '', elements: els.length, scripts: scripts,
        jsOnly: scripts > 0 && text.length < 40 && things < 3, cssBlocked: r[0].indexOf(false) >= 0,
        width: innerWidth, height: Math.max(document.documentElement.scrollHeight, body ? body.scrollHeight : 0) };
    });
  }

  /* The first scan waits until nothing has moved or changed colour between two looks, two seconds at most. */
  function looks() {
    var h = 0;
    els.forEach(function (el) {
      if (!el.isConnected) return;
      var b = el.getBoundingClientRect(), t = b.x.toFixed(1) + ',' + b.y.toFixed(1) + ',' + b.width.toFixed(1) + ',' + b.height.toFixed(1), c = getComputedStyle(el);
      t += c.color + c.backgroundColor + c.visibility + c.opacity;
      for (var i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0;
    });
    return h;
  }
  function atRest() {
    if (!fresh) return Promise.resolve();
    fresh = false;
    var end = performance.now() + 2000, last = looks(), same = 0;
    return (function again() {
      return wait(120).then(function () {
        var now = looks();
        same = now === last ? same + 1 : 0; last = now;
        if (same < 2 && performance.now() < end) return again();
      });
    })();
  }

  function scan(a) {
    return atRest().then(function () { return check(a); });
  }
  function check(a) {
    return axe.run(document, Object.assign({}, a.options, { elementRef: true })).then(function (res) {
      contrast = {};
      var pick = function (list) {
        var out = [], seen = {};
        list.forEach(function (rule) {
          rule.nodes.forEach(function (n) {
            var i = order.has(n.element) ? order.get(n.element) : -1, sel = String(n.target[0]);
            var key = rule.id + '|' + (i < 0 ? sel : i), hit = (n.any[0] || n.all[0] || n.none[0] || {});
            if (seen[key]) return;
            seen[key] = 1;
            if (rule.id === 'color-contrast' && hit.data) contrast[i] = hit.data;
            out.push({ key: key, rule: rule.id, idx: i, selector: sel.slice(0, 300), msg: squash(hit.message || rule.help).slice(0, 300) });
          });
        });
        return out;
      };
      return { violations: pick(res.violations), incomplete: pick(res.incomplete) };
    });
  }

  /* colour arithmetic, WCAG 2.x relative luminance */
  function rgb(s) {
    var m = String(s).match(/^rgba?\(([\d.]+)[, ]+([\d.]+)[, ]+([\d.]+)(?:[,/ ]+([\d.]+))?\)$/);
    if (m) return [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]];
    m = String(s).match(/^#([0-9a-f]{6})/i);
    return m ? [0, 2, 4].map(function (i) { return parseInt(m[1].substr(i, 2), 16); }).concat(1) : null;
  }
  function lum(c) {
    var f = function (v) { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  }
  function over(c, b) { return [0, 1, 2].map(function (i) { return c[i] * c[3] + b[i] * (1 - c[3]); }).concat(1); }
  function ratio(f, b) { var x = lum(over(f, b)), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
  function hex(c) { return '#' + c.slice(0, 3).map(function (v) { return ('0' + Math.round(v).toString(16)).slice(-2); }).join(''); }
  function backOf(el) {
    var stack = [];
    for (var e = el; e; e = e.parentElement) {
      var s = getComputedStyle(e), c = rgb(s.backgroundColor);
      if (s.backgroundImage !== 'none') return null;
      if (c && c[3] > 0) { stack.push(c); if (c[3] === 1) break; }
    }
    return stack.reduceRight(function (b, c) { return over(c, b); }, [255, 255, 255, 1]);
  }
  function need(el) {
    var s = getComputedStyle(el), px = parseFloat(s.fontSize);
    return px >= 24 || (px >= 18.66 && +s.fontWeight >= 700) ? 3 : 4.5;
  }
  /* How much see-through ancestors fade an element, and what lies behind its text once it is solid itself. */
  function faded(el) {
    for (var e = el.parentElement, o = 1; e; e = e.parentElement) o *= +getComputedStyle(e).opacity;
    return o;
  }
  function backs(el, b) { var own = +getComputedStyle(el).opacity < 1 ? backOf(el) : null; return own ? [b, own] : [b]; }
  function worst(c, behind, keep) { return Math.min.apply(null, behind.map(function (b) { return ratio([c[0], c[1], c[2], c[3] * keep], b); })); }
  function nearest(f, behind, want, keep) {
    var to = lum(behind[0]) > 0.18 ? 0 : 255;
    for (var t = 0; t <= 1; t += 0.02) {
      var c = [0, 1, 2].map(function (i) { return Math.round(f[i] + (to - f[i]) * t); }).concat(1);
      if (worst(c, behind, keep) >= want + 0.1) return hex(c);
    }
    return to ? '#ffffff' : '#000000';
  }

  /* Copies are made in a document without a window, so that they load nothing. */
  var still = document.implementation.createHTMLDocument('');
  var bare = function (el) { return still.importNode(el, false); };
  function startTag(el) {
    var h = bare(el).outerHTML, end = '</' + el.localName + '>';
    return h.slice(-end.length) === end ? h.slice(0, -end.length) : h;
  }
  function mask(s, n) {
    s = String(s);
    /* The numbers that draw a shape are no phone number, and neither is a date. Five digits in a row before any decimal point draw nothing. */
    if (/^(d|points|viewbox|transform)$/i.test(n) && !/(^|[^\d.])\d{5}/.test(s) && { d: /^\s*m[\d\s.,+\-mlhvcsqtaze]*$/i, points: /^[\d\s.,+\-e]*$/i, viewbox: /^[\d\s.,+\-e]*$/i, transform: /^\s*((matrix|translate|scale|rotate|skew[xy])\([\d\s.,+\-e]*\)[\s,]*)+$/i }[String(n).toLowerCase()].test(s)) return String(s);
    return String(s).replace(/[^\s@"'<>:]+@[^\s@"'<>]+\.[a-z]{2,}/gi, '[email]').replace(/\+?\d[\d\s().-]{7,}\d/g, function (m) { return /^(?:(?:19|20)\d\d([-.])(?:0?[1-9]|1[0-2])\1(?:0?[1-9]|[12]\d|3[01])|(?:0?[1-9]|[12]\d|3[01])([-.])(?:0?[1-9]|[12]\d|3[01])\2(?:19|20)\d\d)$/.test(m) ? m : '[phone]'; }).replace(/data:[^"')\s]{20,}/g, 'data:[bytes]');
  }
  /* The same for a piece of code: only a drawing attribute inside a tag is read as a drawing. */
  function maskCode(html) {
    return html.replace(/<[a-z](?:"[^"]*"|[^">])*>|[^<]+|</gi, function (part) {
      return part[0] !== '<' ? mask(part) : part.split(/(\s(?:d|points|viewBox|transform)="[^"]*")/i).map(function (s, i) {
        var at = s.indexOf('"') + 1;
        return i % 2 ? s.slice(0, at) + mask(s.slice(at, -1), s.slice(1, at - 2)) + '"' : mask(s);
      }).join('');
    });
  }
  function safeTag(el) {
    var c = bare(el);
    attrNames(c).forEach(function (n) {
      if (n === 'value') return delA(c, n);
      var v = mask(getA(c, n), n);
      setA(c, n, v.length > 160 ? v.slice(0, 160) : v);
    });
    return startTag(c);
  }
  function cut(s, max) {
    var b = new TextEncoder().encode(s);
    return b.length <= max ? s : new TextDecoder().decode(b.slice(0, max)).replace(/\uFFFD+$/, '');
  }
  function near(el) {
    for (var e = el.parentElement, t = ''; e && e !== document.documentElement; e = e.parentElement) {
      t = squash(e.innerText);
      if (t.length > 12) return t;
    }
    return t;
  }
  function orphanLabel(el) {
    if (!el.matches(FIELD)) return -1;
    var flow = Array.from(document.querySelectorAll('label,' + FIELD)), p = flow.indexOf(el), l = flow[p - 1];
    if (!l || l.localName !== 'label' || getA(l, 'for') || l.querySelector(FIELD) || !squash(l.textContent)) return -1;
    return order.has(l) ? order.get(l) : -1;
  }
  /* A list item between a tab list (or menu) and its tabs hides them from each other. The W3C pattern gives the item no role of its own. */
  function between(el) {
    if (el.localName !== 'li' || !el.parentElement || Array.from(el.attributes).some(function (x) { return /^(role|tabindex|contenteditable|aria-.*)$/i.test(x.name); })) return '';
    var set = (getA(el.parentElement, 'role') || '').trim().toLowerCase(), want = set === 'tablist' ? /^tab$/ : /^menu(bar)?$/.test(set) ? /^menuitem(checkbox|radio)?$/ : null, kids = Array.from(el.children), roles;
    if (!want || Array.from(el.childNodes).some(function (x) { return x.nodeType === 3 && x.data.trim(); })) return '';
    roles = kids.map(function (k) { return (getA(k, 'role') || '').trim().toLowerCase(); });
    if (roles.filter(function (r) { return want.test(r); }).length !== 1 || !roles.every(function (r) { return want.test(r) || (set !== 'tablist' && r === 'menu'); })) return '';
    return set === 'tablist' ? 'tab' : 'menu';
  }
  function headingBefore(el) {
    var h = Array.from(document.querySelectorAll('h1,h2,h3,h4,h5,h6')), i = h.indexOf(el);
    return i > 0 ? +h[i - 1].localName[1] : 0;
  }
  /* Many pages show an empty stand-in until a script puts the real picture in. The real address waits beside it. */
  function late(el) {
    if (el.naturalWidth > 2 && el.naturalHeight > 2 && !/^data:/.test(el.currentSrc || el.src || '')) return '';
    var names = ['data-src', 'data-original', 'data-lazy-src', 'data-lazy', 'data-src-template'];
    for (var i = 0; i < names.length; i++) {
      var v = squash(getA(el, names[i]) || '');
      if (!v || /[{}\s]/.test(v)) continue;
      try { var u = new URL(v, document.baseURI); if (/^https?:$/.test(u.protocol)) return u.href.slice(0, 2000); } catch (e) { /* not an address */ }
    }
    return '';
  }
  /* The words on it that the browser really shows, in the order of the code. */
  function wordsShown(el) {
    for (var walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), t = [], n; (n = walk.nextNode());) {
      var home = n.parentElement;
      if (!n.data.trim() || home.closest('[aria-hidden="true"]') || home.closest('svg title,svg desc,svg metadata,svg defs,svg symbol')) continue;
      var r = document.createRange(), s = getComputedStyle(home);
      r.selectNodeContents(n);
      if (r.getClientRects().length && parseFloat(s.fontSize) > 0 && axe.commons.dom.isVisibleOnScreen(home)) t.push(n.data);
    }
    return squash(t.join(' ')).replace(/"/g, "'");
  }
  /* The classes of the two elements around it, no further than its list item. */
  function around(el) {
    for (var e = el.parentElement, i = 0, t = []; e && i < 2; e = e.localName === 'li' ? null : e.parentElement, i++) t.push(squash(getA(e, 'class') || ''));
    return squash(t.join(' '));
  }
  function describe(a) {
    return a.items.map(function (it) {
      var el = els[it.idx];
      if (!el || !el.isConnected) return null;
      var tag = safeTag(el), inner = /^(html|body|head)$/.test(el.localName) ? '' : el.innerHTML.slice(0, 6000)
        .replace(/(<textarea[^>]*>)[\s\S]*?(<\/textarea>)/gi, '$1$2').replace(/\svalue=("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
      /* Elements with the same key can share one answer: same colours, or the same code with the same picture or address. */
      var c = [], pair = orphanLabel(el), d = contrast[it.idx], same = '', round = null; /* a text only for a link without words or a picture */
      if (it.rule === 'color-contrast' && d && d.fgColor && d.bgColor) {
        var want = parseFloat(d.expectedContrastRatio) || need(el);
        same = [d.fgColor, d.bgColor, want].join(' ');
        c.push('text ' + d.fgColor + ' on ' + d.bgColor + ', contrast ' + d.contrastRatio + ', needs ' + want + ', nearest passing text colour ' + nearest(rgb(d.fgColor), backs(el, rgb(d.bgColor)), want, faded(el)));
      }
      if (it.rule === 'label-content-name-mismatch') { var words = withTree(function () { return wordsShown(el); }); if (words.length <= 200) c.push('words shown: "' + words + '"'); }
      if (it.rule === 'heading-order') { var hb = headingBefore(el); c.push('previous heading level: ' + (hb || 'none') + ', suggested level: h' + Math.min(6, hb + 1)); }
      if (pair >= 0) c.push('unattached label right before it: "' + squash(els[pair].textContent).slice(0, 80) + '" (answer setAttr id to join them)');
      if (getA(el, 'placeholder')) c.push('placeholder: "' + getA(el, 'placeholder').slice(0, 80) + '"');
      if (/^(image-alt|link-name|input-image-alt)$/.test(it.rule) && el.matches('[src],[href]') && el.outerHTML.length < 200000) same = squash(el.outerHTML);
      /* A link without words or a picture may get its icon from a class around it, so that is told and is part of the key. */
      if (it.rule === 'link-name' && !el.querySelector('img,svg') && !squash(el.textContent)) {
        round = around(el);
        if (round) c.push('class around it: "' + round.slice(0, 80) + '"');
        if (same) same += ' ' + round;
      }
      var link = el.closest('a[href]');
      if (link) c.push('link goes to: ' + (getA(link, 'href') || '').split(/[?#]/)[0].slice(0, 100)); /* what follows ? or # can hold private codes */
      if (it.last) c.push('last try failed: ' + String(it.last).slice(0, 120));
      c.push('text near it: "' + near(el).slice(0, 220) + '"');
      var pic = /^(link|button)-name$/.test(it.rule) && el.querySelector('img:not([alt])');
      var shown = el.localName === 'img' ? String(el.currentSrc || el.src || '').slice(0, 200000) : '';
      return { idx: it.idx, part: it.rule === 'listitem' ? between(el) : '', quiet: it.rule === 'image-alt' ? mask(beside(el)).slice(0, 80) : '', picture: pic && order.has(pic) ? order.get(pic) : -1, tag: tag, round: round, same: same && it.rule + ' ' + (it.last || '') + ' ' + same, html: cut(tag + maskCode(inner) + (el.localName === 'html' ? '' : '</' + el.localName + '>'), 2000),
        context: mask(c.join('; ')).slice(0, 490), pair: pair, img: el.localName === 'img' ? late(el) || shown : '', spare: late(el) && /^data:/.test(shown) ? shown : '' };
    });
  }

  function withTree(fn) {
    var made = false;
    try { axe.setup(document.documentElement); made = true; return fn(); } catch (x) { return fn(); } finally { if (made) axe.teardown(); }
  }
  function info(el) {
    var r = el.getBoundingClientRect(), role = '', name = '';
    try {
      var v = axe.utils.getNodeFromTree(el);
      role = axe.commons.aria.getRole(v) || '';
      name = el.localName === 'html' ? '' : squash(axe.commons.text.accessibleTextVirtual(v));
    } catch (x) { /* element outside the tree: no role, no name */ }
    return { role: String(role).slice(0, 60), name: name.slice(0, 200), box: { x: Math.round(r.left + scrollX), y: Math.round(r.top + scrollY), w: Math.round(r.width), h: Math.round(r.height) } };
  }
  function infoMany(a) { return withTree(function () { return a.idx.map(function (i) { return els[i] && els[i].isConnected ? info(els[i]) : null; }); }); }

  /* A small picture inside a link or button that already shows its words. W3C: such a picture gets an empty
     description, or the words would be read out twice (w3.org/WAI/tutorials/images/decorative). */
  function beside(el) {
    var home = el.localName === 'img' && el.closest('a[href],button'), b = el.getBoundingClientRect();
    if (!home || !b.width || !b.height || b.width > 96 || b.height > 96) return '';
    var t = squash(home.innerText);
    return /[\p{L}]{2}/u.test(t) && !GENERIC.test(t) ? t : '';
  }
  /* What nobody can see or hear: joiners, direction marks, fillers and the blank braille cell. */
  var UNSEEN = /[\p{Cf}\p{Default_Ignorable_Code_Point}\u2800]/gu;
  /* Is this wording only there to silence the checker? */
  function empty(el, name, v, human) {
    var t = squash(v), low = t.toLowerCase();
    if (!t) return name === 'alt' && (human || beside(el)) ? '' : 'The suggested text is empty.';
    var plain = squash(t.replace(UNSEEN, ''));
    if (!/[\p{L}\p{N}\p{S}]/u.test(plain)) return 'The suggested text has no letter, digit or symbol that can be read out.';
    if (GENERIC.test(plain)) return 'The suggested text "' + plain.slice(0, 40) + '" says nothing about this element.';
    var file = '';
    try { file = decodeURIComponent((getA(el, 'src') || '').split(/[?#]/)[0].split('/').pop()).toLowerCase(); } catch (x) { file = ''; }
    if (/\.(jpe?g|png|gif|webp|svg|avif|bmp)$/i.test(t) || (file && !/^data:/.test(getA(el, 'src')) && (low === file || low === file.replace(/\.[a-z0-9]+$/, '')))) return 'The suggested text is only the file name.';
    var nextTo = [el.previousElementSibling, el.nextElementSibling].filter(function (s) { return s && (name === 'alt' || s.localName === el.localName); })
      .map(function (s) { return s.innerText || getA(s, 'aria-label') || getA(s, 'alt'); });
    if (name === 'alt') { var l = el.closest('a,figure,button'); if (l) nextTo.push(l.innerText); }
    if (nextTo.some(function (s) { return squash(s).toLowerCase() === low; })) return 'The suggested text only repeats the text beside it.';
    return '';
  }
  function interactive(el) {
    return getA(el, 'role') || el.matches('a[href],area[href],button,select,textarea,summary,input:not([type=hidden]),[tabindex],[contenteditable]');
  }
  var refuse = function (why) { return { status: 'refused', why: why }; };
  function track(el) { touched.add(order.get(el)); }
  function putAttr(el, n, v, log) {
    var old = getA(el, n);
    log.push(function () { if (old === null) delA(el, n); else setA(el, n, old); });
    setA(el, n, v); track(el);
  }
  function putStyle(el, prop, v, log) {
    var s = (getA(el, 'style') || '').trim(), re = new RegExp('(^|;)\\s*' + prop + '\\s*:[^;]*', 'i');
    putAttr(el, 'style', re.test(s) ? s.replace(re, '$1' + (/^;/.test(s.match(re)[0]) ? ' ' : '') + prop + ': ' + v) : (s ? s.replace(/;?\s*$/, '; ') : '') + prop + ': ' + v, log);
  }

  function change(f, log) {
    var el = els[f.idx], p = f.patch, v = String(p.value);
    if (!el || !el.isConnected) return refuse('The element is no longer on the page.');
    if (p.op === 'setText') {
      if (el.children.length || !el.closest('body') || el.matches('input,img,br,hr,select,textarea,video,audio,canvas')) return refuse('Only plain text can be replaced, and this element holds other parts.');
      var bad = empty(el, 'text', v, f.human);
      if (bad) return { status: f.human ? 'refused' : 'human', why: bad };
      var kids = Array.from(el.childNodes);
      log.push(function () { el.replaceChildren.apply(el, kids); });
      el.textContent = squash(v); track(el);
      return null;
    }
    if (p.op === 'setTag') {
      if (!/^h[1-6]$/.test(el.localName) || !/^h[1-6]$/.test(v)) return refuse('Only a heading can change its level.');
      if (v === el.localName) return refuse('The heading already has this level.');
      var cs = getComputedStyle(el), look = [['font-size', cs.fontSize], ['font-weight', cs.fontWeight], ['margin', [cs.marginTop, cs.marginRight, cs.marginBottom, cs.marginLeft].join(' ')]];
      var n = document.createElement(v), i = f.idx;
      attrNames(el).forEach(function (a) { setA(n, a, getA(el, a)); });
      n.append.apply(n, Array.from(el.childNodes));
      el.replaceWith(n); els[i] = n; order.set(n, i); track(n);
      look.forEach(function (x) { putStyle(n, x[0], x[1], []); });
      log.push(function () { el.append.apply(el, Array.from(n.childNodes)); n.replaceWith(el); els[i] = el; });
      return null;
    }
    if (p.op === 'setStyle') {
      if (!/^(color|background-color)$/.test(p.name) || !/^(#[0-9a-f]{3,8}|rgba?\([\d.,%\s/]+\)|[a-z]{3,30})$/i.test(v) || !CSS.supports('color', v)) return refuse('This is not a colour that can be used here.');
      putStyle(el, p.name, v, log);
      var s = getComputedStyle(el), at = p.name === 'color' ? 'color' : 'backgroundColor', d = contrast[f.idx] || {};
      /* A see-through element fades every colour, so its text is drawn solid in the new one. */
      var behind = p.name === 'color' && rgb(d.bgColor) ? backs(el, rgb(d.bgColor)) : [backOf(el)];
      if (p.name === 'color' && +s.opacity < 1) putStyle(el, 'opacity', '1', log);
      var t = document.createElement('i');
      t.style.color = v; document.body.append(t); var asked = rgb(getComputedStyle(t).color); t.remove();
      if (asked && hex(rgb(s[at]) || [0, 0, 0]) !== hex(asked)) putStyle(el, p.name, v + ' !important', log); /* a rule of the page is stronger */
      var probe = rgb(s[at]);
      if (!probe || !asked || hex(probe) !== hex(asked)) return refuse('The page\'s own style overrides this colour.');
      if (!behind[0]) return refuse('The colour behind this text cannot be measured.');
      var got = worst(rgb(s.color), p.name === 'color' ? behind : [backOf(el) || behind[0]], faded(el)), want = need(el);
      if (got < want) return refuse('The suggested colour is still too pale: ' + (Math.floor(got * 10) / 10) + ' to 1.');
      return null;
    }
    if (p.op === 'setAttr' && p.name === 'role') {
      if (v !== 'presentation' || !between(el)) return refuse('This role cannot be given here.');
      putAttr(el, 'role', v, log);
      return null;
    }
    if (p.op !== 'setAttr' || !/^(alt|aria-label|lang|title|for|id)$/.test(p.name)) return refuse('This kind of change is not allowed.');
    if (p.name === 'id' || p.name === 'for') {
      if (!/^[A-Za-z][\w:.-]{0,60}$/.test(v)) return refuse('This is not a usable id.');
      var pair = f.pair >= 0 ? els[f.pair] : null;
      if (pair) {
        if (el.id) v = el.id;
        else if (document.getElementById(v)) return refuse('The id "' + v + '" is already used on this page.');
        else putAttr(el, 'id', v, log);
        putAttr(pair, 'for', v, log);
        return null;
      }
      if (p.name === 'id') {
        if (el.id) return refuse('The element already has an id.');
        if (document.getElementById(v)) return refuse('The id "' + v + '" is already used on this page.');
        putAttr(el, 'id', v, log);
        return null;
      }
      var hits = Array.from(document.querySelectorAll('[id]')).filter(function (x) { return getA(x, 'id') === v; });
      if (el.localName !== 'label' || hits.length !== 1 || !hits[0].matches(FIELD) || hits[0].labels.length || getA(hits[0], 'aria-label') || getA(hits[0], 'aria-labelledby')) return refuse('The label does not point to exactly one form box without a label.');
      putAttr(el, 'for', v, log);
      return null;
    }
    if (p.name === 'lang') {
      if (!/^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i.test(v)) return refuse('This is not a language code.');
    } else {
      if (p.name === 'alt' && !el.matches('img,area,input[type=image]')) return refuse('Only a picture can have a picture description.');
      if (p.name === 'aria-label') {
        if (!interactive(el)) return refuse('A hidden label on this element would not be read out.');
        var seen = el.matches('select,textarea,input') ? '' : squash(el.innerText).toLowerCase();
        if (seen && squash(v).toLowerCase().indexOf(seen) < 0) return refuse('The label does not contain the text that is visible on the element.');
      }
      var poor = empty(el, p.name, v, f.human);
      if (poor) return { status: f.human ? 'refused' : 'human', why: poor };
      v = squash(v);
    }
    putAttr(el, p.name, v, log);
    return null;
  }
  function show(f) {
    var el = els[f.idx];
    if (!el) return '';
    if (f.patch.op === 'setStyle') {
      var cs = getComputedStyle(el), clear = f.patch.name === 'color' && (+cs.opacity < 1 || el.style.opacity === '1');
      return f.patch.name + ':' + cs.getPropertyValue(f.patch.name) + (clear ? '; opacity:' + cs.opacity : '');
    }
    if (f.patch.op === 'setTag') return '<' + el.localName + '>';
    if (f.patch.op === 'setText') return startTag(el) + squash(el.textContent) + '</' + el.localName + '>';
    return (f.pair >= 0 && /^(id|for)$/.test(f.patch.name) ? startTag(els[f.pair]) + ' ' : '') + startTag(el);
  }
  function tidy(s) { return s.replace(/rgb\((\d+), (\d+), (\d+)\)/, function (m) { return hex(rgb(m)); }).replace(/data:[^"')\s]{40,}/g, 'data:...').slice(0, 1000); }
  function apply(a) {
    var pre = withTree(function () { return a.fixes.map(function (f) { return els[f.idx] && els[f.idx].isConnected ? info(els[f.idx]) : { role: '', name: '', box: { x: 0, y: 0, w: 0, h: 0 } }; }); });
    return a.fixes.map(function (f, i) {
      var log = [], was = new Set(touched), out = { info: pre[i], before: tidy(show(f)), after: '', token: 0, status: 'applied', why: '' }, no = change(f, log);
      if (no) {
        log.reverse().forEach(function (u) { u(); });
        touched = was;
        out.status = no.status; out.why = no.why;
        out.after = f.patch.op === 'setStyle' ? f.patch.name + ':' + String(f.patch.value).slice(0, 60) : f.patch.op === 'setTag' ? '<' + String(f.patch.value).slice(0, 10) + '>' :
          f.patch.op === 'setText' ? String(f.patch.value).slice(0, 200) : String(f.patch.name).slice(0, 20) + '="' + String(f.patch.value).slice(0, 200) + '"';
      } else { out.after = tidy(show(f)); out.token = nextToken++; undoLog[out.token] = log; }
      return out;
    });
  }
  function undo(a) {
    a.tokens.slice().reverse().forEach(function (t) {
      (undoLog[t] || []).slice().reverse().forEach(function (u) { u(); });
      delete undoLog[t];
    });
    return true;
  }
  /* What changed, per element, against the page as it was read. */
  function edits() {
    var out = [];
    touched.forEach(function (i) {
      var el = els[i], o = orig[i], had = new Map(o.attrs), set = [];
      ['alt', 'aria-label', 'lang', 'title', 'for', 'id', 'role', 'style'].forEach(function (n) { var v = getA(el, n); if (v !== null && v !== had.get(n)) set.push([n, v]); });
      out.push({ idx: i, tag: o.tag, attrs: o.attrs, newTag: el.localName, set: set, text: el.children.length ? null : el.textContent });
    });
    return { tags: orig.map(function (o) { return o.tag; }), edits: out };
  }

  var OPS = { load: load, scan: scan, describe: describe, info: infoMany, apply: apply, undo: undo, edits: edits, ping: function () { return typeof axe === 'object' ? axe.version : ''; } };
})();
