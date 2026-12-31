/* سياسة التطبيقات — إعدادات عند الحاجة، ثيمات، وتثبيت حقيقي.
   ملف مشترك: بيحط زرار ⚙ صغير فوق شريط التبويبات، بيفتح لوحة إعدادات،
   بيحفظ الثيم على الجهاز، وبيستخدم beforeinstallprompt بتاع المتصفح.
   الترتيب: تحميله في <head> قبل الـbody عشان الثيم يتطبق قبل الرسم. */
(function () {
  'use strict';
  var KEY = 'app.policy.v1';
  var root = document.documentElement;

  var S = {};
  try { S = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { S = {}; }
  if (['auto', 'light', 'dark'].indexOf(S.theme) < 0) S.theme = 'auto';
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} }

  var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  function resolved() {
    if (S.theme === 'light' || S.theme === 'dark') return S.theme;
    return (mq && mq.matches) ? 'dark' : 'light';
  }
  var meta = document.querySelector('meta[name="theme-color"]');
  var lightColor = meta ? meta.getAttribute('content') : '';
  var darkColor = root.getAttribute('data-dark-theme-color') || '#11161a';

  function paint() {
    var t = resolved();
    root.setAttribute('data-theme', t);
    if (meta) meta.setAttribute('content', t === 'dark' ? darkColor : lightColor);
    if (typeof window.__appThemeHook === 'function') {
      try { window.__appThemeHook(t, S.theme); } catch (e) {}
    }
  }
  paint();

  if (mq) {
    var onSys = function () { if (S.theme === 'auto') { paint(); syncChips(); } };
    if (mq.addEventListener) mq.addEventListener('change', onSys);
    else if (mq.addListener) mq.addListener(onSys);
  }

  /* ---------- التثبيت ---------- */
  function standalone() {
    try {
      return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
        (window.matchMedia && window.matchMedia('(display-mode: fullscreen)').matches) ||
        (window.matchMedia && window.matchMedia('(display-mode: minimal-ui)').matches) ||
        window.navigator.standalone === true;
    } catch (e) { return false; }
  }
  var installed = standalone();
  var deferred = null;
  var iOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferred = e;
    renderInstall();
  });
  window.addEventListener('appinstalled', function () {
    installed = true;
    deferred = null;
    renderInstall();
  });

  function install() {
    if (!deferred) return;
    var ev = deferred;
    deferred = null;
    try { ev.prompt(); } catch (e) {}
    var p = ev.userChoice;
    if (p && typeof p.then === 'function') {
      p.then(function (choice) {
        if (choice && choice.outcome === 'accepted') installed = true;
        renderInstall();
      }, function () { renderInstall(); });
    } else {
      renderInstall();
    }
  }

  /* ---------- الواجهة ---------- */
  var gear, sheet, backdrop, installBox, chips;

  function el(tag, cls, txt) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt != null) n.textContent = txt;
    return n;
  }

  function build() {
    if (document.querySelector('.pol-gear')) return;

    gear = el('button', 'pol-gear');
    gear.type = 'button';
    gear.setAttribute('aria-label', 'المظهر والتثبيت');
    gear.setAttribute('title', 'المظهر والتثبيت');
    gear.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
      '<circle cx="12" cy="12" r="3.2"/>' +
      '<path d="M19.1 14.6a1.5 1.5 0 0 0 .3 1.65l.05.05a1.8 1.8 0 1 1-2.55 2.55l-.05-.05a1.5 1.5 0 0 0-1.65-.3 1.5 1.5 0 0 0-.9 1.37V20a1.8 1.8 0 1 1-3.6 0v-.08a1.5 1.5 0 0 0-.98-1.37 1.5 1.5 0 0 0-1.65.3l-.05.05a1.8 1.8 0 1 1-2.55-2.55l.05-.05a1.5 1.5 0 0 0 .3-1.65 1.5 1.5 0 0 0-1.37-.9H4a1.8 1.8 0 1 1 0-3.6h.08a1.5 1.5 0 0 0 1.37-.98 1.5 1.5 0 0 0-.3-1.65l-.05-.05a1.8 1.8 0 1 1 2.55-2.55l.05.05a1.5 1.5 0 0 0 1.65.3h.02c.6-.25 1-.83 1.02-1.48V4a1.8 1.8 0 1 1 3.6 0v.08c.02.65.42 1.23 1.02 1.48a1.5 1.5 0 0 0 1.65-.3l.05-.05a1.8 1.8 0 1 1 2.55 2.55l-.05.05a1.5 1.5 0 0 0-.3 1.65v.02c.25.6.83 1 1.48 1.02H20a1.8 1.8 0 1 1 0 3.6h-.08c-.65.02-1.23.42-1.48 1.02Z"/>' +
      '</svg>';

    backdrop = el('div', 'pol-backdrop');
    backdrop.hidden = true;

    sheet = el('div', 'pol-sheet');
    sheet.hidden = true;
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-modal', 'true');
    sheet.setAttribute('aria-label', 'المظهر والتثبيت');

    var head = el('div', 'pol-head');
    head.appendChild(el('strong', 'pol-title', 'المظهر والتثبيت'));
    var x = el('button', 'pol-x', '✕');
    x.type = 'button';
    x.setAttribute('aria-label', 'إغلاق');
    head.appendChild(x);
    sheet.appendChild(head);

    var g1 = el('div', 'pol-group');
    g1.appendChild(el('div', 'pol-label', 'المظهر'));
    chips = el('div', 'pol-chips');
    [['auto', 'زي الجهاز'], ['light', 'فاتح'], ['dark', 'غامق']].forEach(function (pair) {
      var b = el('button', 'pol-chip', pair[1]);
      b.type = 'button';
      b.setAttribute('data-theme-choice', pair[0]);
      b.addEventListener('click', function () { setTheme(pair[0]); });
      chips.appendChild(b);
    });
    g1.appendChild(chips);
    sheet.appendChild(g1);

    var g2 = el('div', 'pol-group');
    g2.appendChild(el('div', 'pol-label', 'التطبيق على الجهاز'));
    installBox = el('div', 'pol-install');
    g2.appendChild(installBox);
    sheet.appendChild(g2);

    sheet.appendChild(el('div', 'pol-note', 'الثيم والتثبيت محفوظين على جهازك.'));

    document.body.appendChild(gear);
    document.body.appendChild(backdrop);
    document.body.appendChild(sheet);

    gear.addEventListener('click', openSheet);
    x.addEventListener('click', closeSheet);
    backdrop.addEventListener('click', closeSheet);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !sheet.hidden) closeSheet();
    });

    syncChips();
    renderInstall();
  }

  function syncChips() {
    if (!chips) return;
    var kids = chips.querySelectorAll('.pol-chip');
    for (var i = 0; i < kids.length; i++) {
      var on = kids[i].getAttribute('data-theme-choice') === S.theme;
      kids[i].classList.toggle('is-on', on);
      kids[i].setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }

  function renderInstall() {
    if (!installBox) return;
    installBox.innerHTML = '';
    if (installed) {
      installBox.appendChild(el('span', 'pol-ok', 'التطبيق مثبّت على الجهاز ✓'));
      return;
    }
    if (deferred) {
      var b = el('button', 'pol-install-btn', 'ثبّت التطبيق');
      b.type = 'button';
      b.addEventListener('click', install);
      installBox.appendChild(b);
      installBox.appendChild(el('p', 'pol-hint', 'هيفتحلك المتصفح نافذة التثبيت.'));
      return;
    }
    if (iOS) {
      var p = el('p', 'pol-hint');
      p.innerHTML = 'للتثبيت على الآيفون: اضغط زر المشاركة <span class="pol-share">⬆</span> تحت، وبعدين <b>«إضافة إلى الشاشة الرئيسية»</b>.';
      installBox.appendChild(p);
      return;
    }
    installBox.appendChild(el('p', 'pol-hint',
      'التثبيت بيظهر هنا لما المتصفح يسمح بيه. لو مش ظاهر، افتح قائمة المتصفح واختار «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية».'));
  }

  function openSheet() {
    if (!sheet) build();
    sheet.hidden = false;
    backdrop.hidden = false;
    syncChips();
    renderInstall();
  }
  function closeSheet() {
    if (!sheet) return;
    sheet.hidden = true;
    backdrop.hidden = true;
  }

  function setTheme(v) {
    if (['auto', 'light', 'dark'].indexOf(v) < 0) return;
    S.theme = v;
    save();
    paint();
    syncChips();
    if (typeof window.__appPolicyOnTheme === 'function') {
      try { window.__appPolicyOnTheme(v); } catch (e) {}
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', build);
  } else {
    build();
  }

  window.__appPolicy = {
    theme: function () { return S.theme; },
    resolved: resolved,
    setTheme: setTheme,
    installState: function () { return installed ? 'installed' : (deferred ? 'prompt' : (iOS ? 'ios' : 'none')); },
    install: install,
    open: openSheet,
    close: closeSheet
  };
})();
