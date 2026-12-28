'use strict';

const WHATSAPP_NUMBER = '919899681143';
const WHATSAPP_DEFAULT_TEXT =
  'Hi Aastha, I came across Unlayering Minds and would like to enquire about booking a counselling session.';
const WHATSAPP_URL = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(WHATSAPP_DEFAULT_TEXT)}`;

const SUBPAGE_FOLDERS = [
  'about',
  'services',
  'how-it-works',
  'contact',
  'book',
  'terms',
  'privacy',
  'refund',
];

const PRIMARY_NAV_KEYS = new Set([
  'about',
  'services',
  'how-it-works',
  'contact',
  'book',
]);

const pageHtmlCache = new Map();
const pendingPrefetches = new Map();
let carouselTimerId = null;

/**
 * Extracts matching route folder segment from pathname if inside a subpage folder.
 */
function matchSubpageFolder(pathname) {
  const path = (pathname || '/').toLowerCase();
  const segments = path.split('/').filter(Boolean);
  for (let i = 0; i < segments.length; i += 1) {
    if (SUBPAGE_FOLDERS.includes(segments[i])) {
      return segments[i];
    }
  }
  return '';
}

/**
 * Returns relative root prefix based on current pathname.
 * '../' inside /<route>/ folders, './' at root.
 */
function getRoot(pathname) {
  const path =
    typeof pathname === 'string'
      ? pathname
      : (typeof window !== 'undefined' ? window.location.pathname : '/');
  return matchSubpageFolder(path) ? '../' : './';
}

/**
 * Validates that a root-relative path does not begin with '//' or '/\' (open-redirect guard).
 */
function isSafeRootRelativePath(raw) {
  return typeof raw === 'string' && raw.startsWith('/') && !/^\/[\\/]/.test(raw);
}

/**
 * Validates that a parsed URL stays strictly same-origin over HTTP/HTTPS.
 */
function isSafeInternalUrl(candidateHref, baseHref, expectedOrigin) {
  if (typeof candidateHref !== 'string' || !candidateHref.trim()) return null;
  let parsed;
  try {
    parsed = new URL(candidateHref, baseHref);
  } catch (_err) {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }
  if (expectedOrigin && parsed.origin !== expectedOrigin) {
    return null;
  }
  return parsed;
}

/**
 * Rewrites data-raw-href / root-relative href and src attributes inside container
 * using the computed root prefix so persistent nav/footer links adapt cleanly.
 */
function fixLinks(container, root) {
  const scope = container || document;
  const prefix = root || getRoot();
  scope.querySelectorAll('[href]').forEach((el) => {
    const raw = el.dataset.rawHref || el.getAttribute('href');
    if (isSafeRootRelativePath(raw)) {
      el.dataset.rawHref = raw;
      const suffix = raw === '/' ? '' : raw.slice(1);
      el.setAttribute('href', prefix + suffix);
    }
  });
  scope.querySelectorAll('[src]').forEach((el) => {
    const raw = el.dataset.rawSrc || el.getAttribute('src');
    if (isSafeRootRelativePath(raw)) {
      el.dataset.rawSrc = raw;
      el.setAttribute('src', prefix + raw.slice(1));
    }
  });
}

/**
 * Activates non-render-blocking font stylesheets without inline event handlers.
 */
function enableAsyncFonts() {
  document.querySelectorAll('link[data-async-font]').forEach((link) => {
    if (link.media !== 'all') {
      link.media = 'all';
    }
  });
}

/**
 * Resolves which nav key corresponds to the current pathname.
 */
function resolvePageKey(pathname) {
  const path = (pathname || '/').toLowerCase();
  const matched = matchSubpageFolder(path);
  if (matched) {
    return PRIMARY_NAV_KEYS.has(matched) ? matched : '';
  }
  if (path === '/' || path.endsWith('/') || path.endsWith('/index.html') || path === 'index.html') {
    return 'home';
  }
  return '';
}

/**
 * Marks the active navigation link in desktop and mobile menus.
 */
function setActiveNav(pathname) {
  const pageKey = resolvePageKey(
    typeof pathname === 'string' ? pathname : window.location.pathname
  );
  document.querySelectorAll('[data-page]').forEach((link) => {
    const isMatch = link.getAttribute('data-page') === pageKey;
    link.classList.toggle('active', isMatch);
    if (isMatch) {
      link.setAttribute('aria-current', 'page');
    } else {
      link.removeAttribute('aria-current');
    }
  });
}

let closeMobileMenu = () => {};

/**
 * Configures mobile hamburger toggle, clones desktop social links into
 * the mobile menu (single source of truth), and handles outside/link clicks.
 */
function setupHamburger() {
  const toggleBtn = document.getElementById('nav-toggle');
  const mobileMenu = document.getElementById('mobile-menu');
  const footerSocials = document.querySelector('.footer-socials');
  const mobileSocials = document.getElementById('mobile-socials');

  if (!toggleBtn || !mobileMenu) return;
  if (toggleBtn.dataset.bound === 'true') return;
  toggleBtn.dataset.bound = 'true';

  if (footerSocials && mobileSocials && mobileSocials.children.length === 0) {
    footerSocials.querySelectorAll('a').forEach((anchor) => {
      const linkClone = document.createElement('a');
      linkClone.href = anchor.href;
      linkClone.target = '_blank';
      linkClone.rel = 'noopener noreferrer';
      const svgIcon = anchor.querySelector('svg');
      if (svgIcon) {
        linkClone.appendChild(svgIcon.cloneNode(true));
      }
      const labelText = document.createElement('span');
      labelText.textContent = anchor.getAttribute('aria-label') || anchor.textContent.trim();
      linkClone.appendChild(labelText);
      mobileSocials.appendChild(linkClone);
    });
  }

  function setMenuState(open) {
    toggleBtn.classList.toggle('is-open', open);
    mobileMenu.classList.toggle('is-open', open);
    toggleBtn.setAttribute('aria-expanded', String(open));
    mobileMenu.setAttribute('aria-hidden', String(!open));
  }

  closeMobileMenu = () => setMenuState(false);

  toggleBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    const isOpen = toggleBtn.classList.contains('is-open');
    setMenuState(!isOpen);
  });

  mobileMenu.querySelectorAll('a').forEach((link) => {
    link.addEventListener('click', () => setMenuState(false));
  });

  document.addEventListener('click', (event) => {
    if (!mobileMenu.classList.contains('is-open')) return;
    if (!mobileMenu.contains(event.target) && !toggleBtn.contains(event.target)) {
      setMenuState(false);
    }
  });
}

/**
 * Calmly deepens the pinned header surface on scroll (zero hide/show jitter).
 */
function setupScrollNav() {
  const header = document.getElementById('site-header');
  if (!header || header.dataset.scrollBound === 'true') return;
  header.dataset.scrollBound = 'true';

  const syncHeader = () => {
    const activeHeader = document.getElementById('site-header');
    if (!activeHeader) return;
    activeHeader.classList.toggle('is-scrolled', (window.scrollY || 0) > 16);
  };

  syncHeader();
  window.addEventListener('scroll', syncHeader, { passive: true });
}

/**
 * Pure helper to wrap slide index across total slides.
 */
function wrapSlideIndex(index, total) {
  if (total <= 0) return 0;
  return ((index % total) + total) % total;
}

/**
 * Sets up the testimonials carousel with arrows, dots, auto-advance,
 * hover pause, and touch-swipe support.
 */
function setupCarousel() {
  if (carouselTimerId !== null) {
    window.clearInterval(carouselTimerId);
    carouselTimerId = null;
  }

  const shell = document.getElementById('testimonials-carousel');
  if (!shell) return;

  const track = shell.querySelector('.carousel-track');
  const slides = Array.from(shell.querySelectorAll('.testimonial-slide'));
  const prevBtn = shell.querySelector('[data-carousel-prev]');
  const nextBtn = shell.querySelector('[data-carousel-next]');
  const dots = Array.from(shell.querySelectorAll('.carousel-dot'));

  if (!track || slides.length === 0) return;

  let currentIndex = 0;
  let touchStartX = 0;
  let touchDeltaX = 0;

  function goToSlide(index) {
    currentIndex = wrapSlideIndex(index, slides.length);
    track.style.transform = `translateX(-${currentIndex * 100}%)`;
    dots.forEach((dot, idx) => {
      const active = idx === currentIndex;
      dot.classList.toggle('is-active', active);
      dot.setAttribute('aria-selected', String(active));
    });
  }

  function startAutoAdvance() {
    stopAutoAdvance();
    carouselTimerId = window.setInterval(() => {
      goToSlide(currentIndex + 1);
    }, 5500);
  }

  function stopAutoAdvance() {
    if (carouselTimerId !== null) {
      window.clearInterval(carouselTimerId);
      carouselTimerId = null;
    }
  }

  if (prevBtn) {
    prevBtn.addEventListener('click', () => {
      goToSlide(currentIndex - 1);
      startAutoAdvance();
    });
  }

  if (nextBtn) {
    nextBtn.addEventListener('click', () => {
      goToSlide(currentIndex + 1);
      startAutoAdvance();
    });
  }

  dots.forEach((dot, idx) => {
    dot.addEventListener('click', () => {
      goToSlide(idx);
      startAutoAdvance();
    });
  });

  shell.addEventListener('mouseenter', stopAutoAdvance);
  shell.addEventListener('mouseleave', startAutoAdvance);
  shell.addEventListener('focusin', stopAutoAdvance);
  shell.addEventListener('focusout', startAutoAdvance);

  track.addEventListener(
    'touchstart',
    (e) => {
      touchStartX = e.changedTouches[0].clientX;
      touchDeltaX = 0;
      stopAutoAdvance();
    },
    { passive: true }
  );

  track.addEventListener(
    'touchmove',
    (e) => {
      touchDeltaX = e.changedTouches[0].clientX - touchStartX;
    },
    { passive: true }
  );

  track.addEventListener('touchend', () => {
    if (Math.abs(touchDeltaX) > 40) {
      goToSlide(touchDeltaX < 0 ? currentIndex + 1 : currentIndex - 1);
    }
    touchDeltaX = 0;
    startAutoAdvance();
  });

  goToSlide(0);
  startAutoAdvance();
}

/**
 * Sets up the FAQ accordion on index.html with smooth, zero-jitter height
 * transitions on both phone and desktop, plus accessible aria-expanded state.
 */
function setupFaqAccordion() {
  const items = Array.from(document.querySelectorAll('.faq-item'));
  if (items.length === 0) return;

  const prefersReduced =
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function setPanelOpen(item, trigger, open) {
    const panel = item.querySelector('.faq-panel');
    if (!panel) return;

    if (panel.dataset.animTimer) {
      window.clearTimeout(Number(panel.dataset.animTimer));
      delete panel.dataset.animTimer;
    }

    trigger.setAttribute('aria-expanded', String(open));

    if (prefersReduced) {
      item.classList.toggle('is-open', open);
      panel.style.height = open ? 'auto' : '0px';
      return;
    }

    if (open) {
      if (item.classList.contains('is-open') && panel.style.height === 'auto') return;
      item.classList.add('is-open');
      const startHeight = panel.getBoundingClientRect().height;
      panel.style.height = `${startHeight}px`;
      void panel.offsetHeight;
      panel.style.height = `${panel.scrollHeight}px`;
      panel.dataset.animTimer = String(
        window.setTimeout(() => {
          if (item.classList.contains('is-open')) {
            panel.style.height = 'auto';
          }
          delete panel.dataset.animTimer;
        }, 300)
      );
    } else {
      if (!item.classList.contains('is-open')) return;
      panel.style.height = `${panel.getBoundingClientRect().height}px`;
      void panel.offsetHeight;
      item.classList.remove('is-open');
      panel.style.height = '0px';
      panel.dataset.animTimer = String(
        window.setTimeout(() => {
          delete panel.dataset.animTimer;
        }, 300)
      );
    }
  }

  items.forEach((item) => {
    const trigger = item.querySelector('.faq-trigger');
    const panel = item.querySelector('.faq-panel');
    if (!trigger || !panel) return;

    if (!item.classList.contains('is-open')) {
      panel.style.height = '0px';
    }

    trigger.addEventListener('click', () => {
      const willOpen = !item.classList.contains('is-open');

      items.forEach((other) => {
        if (other !== item && other.classList.contains('is-open')) {
          const otherBtn = other.querySelector('.faq-trigger');
          if (otherBtn) setPanelOpen(other, otherBtn, false);
        }
      });

      setPanelOpen(item, trigger, willOpen);
    });
  });
}

/**
 * Adds gentle, progressive scroll-reveal animations using IntersectionObserver.
 */
function setupScrollReveal() {
  const targets = document.querySelectorAll(
    '.practice-ribbon-inner, .section-head-split, .section-head-center, .help-card, .service-card, .session-detail-card, .pricing-card, .timeline-step, .how-prep-card, .how-reassurance-box, .book-box, .book-meta-card, .cta-box, .about-portrait-card, .about-intro-card, .about-practice-card, .therapist-note-card, .about-ig-card, .therapist-portrait-col, .therapist-content, .carousel-shell, .editorial-quote, .faq-item, .policy-content, .contact-card'
  );
  if (targets.length === 0) return;

  document.documentElement.classList.add('js-reveal-enabled');

  targets.forEach((el, idx) => {
    el.classList.add('reveal');
    const staggerStep = idx % 3;
    el.style.setProperty('--reveal-delay', `${staggerStep * 45}ms`);
    const rect = el.getBoundingClientRect();
    if (rect.top < window.innerHeight + 60) {
      el.classList.add('is-revealed');
    }
  });

  if (typeof IntersectionObserver === 'undefined') {
    targets.forEach((el) => el.classList.add('is-revealed'));
    return;
  }

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-revealed');
          observer.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.01, rootMargin: '0px 0px 100px 0px' }
  );

  targets.forEach((el) => {
    if (!el.classList.contains('is-revealed')) {
      observer.observe(el);
    }
  });
}

/**
 * Injects a welcoming circular glowing bottom-right WhatsApp logo using safe DOM APIs.
 */
function injectWhatsApp() {
  if (document.querySelector('.whatsapp-float')) return;

  const wrap = document.createElement('div');
  wrap.className = 'whatsapp-float-wrap';

  const link = document.createElement('a');
  link.href = WHATSAPP_URL;
  link.className = 'whatsapp-float';
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.setAttribute('aria-label', 'Message Aastha on WhatsApp');

  const glowRing = document.createElement('span');
  glowRing.className = 'whatsapp-glow-ring';
  glowRing.setAttribute('aria-hidden', 'true');
  link.appendChild(glowRing);

  const svgNs = 'http://www.w3.org/2000/svg';
  const icon = document.createElementNS(svgNs, 'svg');
  icon.setAttribute('viewBox', '0 0 32 32');
  icon.setAttribute('width', '28');
  icon.setAttribute('height', '28');
  icon.setAttribute('fill', 'currentColor');
  icon.setAttribute('aria-hidden', 'true');

  const path = document.createElementNS(svgNs, 'path');
  path.setAttribute(
    'd',
    'M16.01 3.2c-7.06 0-12.8 5.74-12.8 12.8 0 2.26.59 4.46 1.71 6.4L3.1 28.8l6.58-1.72a12.76 12.76 0 0 0 6.33 1.67h.01c7.06 0 12.8-5.74 12.8-12.8s-5.74-12.75-12.81-12.75zm7.45 18.21c-.31.88-1.82 1.68-2.53 1.78-.65.1-1.47.14-2.37-.15-.55-.18-1.25-.41-2.15-.8-3.78-1.63-6.25-5.44-6.44-5.69-.19-.25-1.54-2.05-1.54-3.91 0-1.86.97-2.78 1.32-3.16.34-.38.75-.47 1-.47h.72c.23 0 .54-.09.84.64.31.75 1.06 2.58 1.15 2.77.1.19.16.41.03.66-.13.25-.19.41-.38.63-.19.22-.4.49-.57.66-.19.19-.39.39-.17.77.22.38.98 1.61 2.11 2.61 1.45 1.29 2.67 1.69 3.05 1.88.38.19.6.16.82-.1.22-.25.95-1.11 1.2-1.49.25-.38.51-.31.85-.19.35.13 2.2 1.04 2.57 1.23.38.19.63.28.72.44.1.16.1.92-.21 1.8z'
  );
  icon.appendChild(path);

  link.appendChild(icon);

  const notifBadge = document.createElement('span');
  notifBadge.className = 'whatsapp-notif-badge';
  notifBadge.setAttribute('aria-hidden', 'true');
  notifBadge.textContent = '1';
  link.appendChild(notifBadge);

  wrap.appendChild(link);
  document.body.appendChild(wrap);
}

/**
 * Fetches and caches same-origin page HTML in memory.
 */
async function fetchPageHtml(urlHref) {
  const safeUrl = isSafeInternalUrl(urlHref, window.location.href, window.location.origin);
  if (!safeUrl) {
    throw new Error('Blocked unsafe navigation URL');
  }
  const normalizedHref = safeUrl.href;

  if (pageHtmlCache.has(normalizedHref)) {
    return pageHtmlCache.get(normalizedHref);
  }
  if (pendingPrefetches.has(normalizedHref)) {
    return pendingPrefetches.get(normalizedHref);
  }

  const requestPromise = fetch(normalizedHref, { credentials: 'same-origin' })
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.text();
    })
    .then((html) => {
      pageHtmlCache.set(normalizedHref, html);
      pendingPrefetches.delete(normalizedHref);
      return html;
    })
    .catch((err) => {
      pendingPrefetches.delete(normalizedHref);
      throw err;
    });

  pendingPrefetches.set(normalizedHref, requestPromise);
  return requestPromise;
}

function isInternalNavigableAnchor(anchor) {
  if (!anchor) return null;
  if (anchor.hasAttribute('download')) return null;
  const targetAttr = anchor.getAttribute('target');
  if (targetAttr && targetAttr !== '_self') return null;

  const rawHref = anchor.getAttribute('href') || '';
  if (
    !rawHref ||
    rawHref.startsWith('#') ||
    rawHref.startsWith('mailto:') ||
    rawHref.startsWith('tel:')
  ) {
    return null;
  }

  return isSafeInternalUrl(anchor.href, window.location.href, window.location.origin);
}

function prefetchUrl(href) {
  const safeUrl = isSafeInternalUrl(href, window.location.href, window.location.origin);
  if (!safeUrl) return;
  if (pageHtmlCache.has(safeUrl.href) || pendingPrefetches.has(safeUrl.href)) return;
  fetchPageHtml(safeUrl.href).catch(() => {});
}

function scheduleBackgroundPrefetch(root) {
  const primaryPaths = ['', 'about/', 'services/', 'how-it-works/', 'contact/', 'book/'];
  const runPrefetch = () => {
    const base = new URL(root, window.location.href);
    primaryPaths.forEach((segment) => {
      const url = new URL(segment, base).href;
      if (url !== window.location.href) {
        prefetchUrl(url);
      }
    });
  };

  const triggerIdle = () => {
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(runPrefetch, { timeout: 2500 });
    } else {
      window.setTimeout(runPrefetch, 1200);
    }
  };

  if (document.readyState === 'complete') {
    triggerIdle();
  } else {
    window.addEventListener('load', triggerIdle, { once: true });
  }
}

/**
 * Initializes interactive behaviors inside <main>.
 */
function initPageContent() {
  setupCarousel();
  setupFaqAccordion();
  setupScrollReveal();
}

/**
 * Navigates between static pages smoothly by swapping <main> while keeping
 * the fixed header, footer, and WhatsApp button mounted without refreshing.
 */
async function navigateToUrl(targetUrl, pushState) {
  const nextUrl = isSafeInternalUrl(targetUrl, window.location.href, window.location.origin);
  if (!nextUrl) return;

  const currentMain = document.querySelector('main');
  if (!currentMain) {
    window.location.assign(nextUrl.href);
    return;
  }

  try {
    const htmlText = await fetchPageHtml(nextUrl.href);
    const parsed = new DOMParser().parseFromString(htmlText, 'text/html');
    const nextMain = parsed.querySelector('main');
    if (!nextMain) {
      window.location.assign(nextUrl.href);
      return;
    }

    if (pushState) {
      window.history.pushState({ url: nextUrl.href }, '', nextUrl.href);
    }

    if (parsed.title) {
      document.title = parsed.title;
    }
    const nextDesc = parsed.querySelector('meta[name="description"]');
    const curDesc = document.querySelector('meta[name="description"]');
    if (nextDesc && curDesc) {
      curDesc.setAttribute('content', nextDesc.getAttribute('content') || '');
    }

    const importedMain = document.importNode(nextMain, true);
    importedMain.querySelectorAll('script, iframe, object, embed').forEach((node) => node.remove());

    const nextRoot = getRoot(nextUrl.pathname);
    fixLinks(importedMain, nextRoot);
    currentMain.replaceWith(importedMain);

    fixLinks(document.getElementById('site-header'), nextRoot);
    fixLinks(document.getElementById('site-footer'), nextRoot);
    setActiveNav(nextUrl.pathname);

    const header = document.getElementById('site-header');
    if (header) header.classList.remove('nav-hidden');
    closeMobileMenu();

    initPageContent();

    if (nextUrl.hash) {
      const hashTarget = document.getElementById(nextUrl.hash.slice(1));
      if (hashTarget) {
        hashTarget.scrollIntoView({ behavior: 'smooth' });
        return;
      }
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  } catch (_err) {
    window.location.assign(nextUrl.href);
  }
}

function setupSmoothNav() {
  if (
    typeof window === 'undefined' ||
    (window.location.protocol !== 'http:' && window.location.protocol !== 'https:')
  ) {
    return;
  }

  // Cache current page HTML immediately so back navigation is zero-latency
  pageHtmlCache.set(window.location.href, document.documentElement.outerHTML);

  const handleIntentPrefetch = (event) => {
    const anchor = event.target && event.target.closest ? event.target.closest('a[href]') : null;
    const nextUrl = isInternalNavigableAnchor(anchor);
    if (nextUrl && nextUrl.pathname !== window.location.pathname) {
      prefetchUrl(nextUrl.href);
    }
  };

  document.addEventListener('pointerenter', handleIntentPrefetch, true);
  document.addEventListener('focusin', handleIntentPrefetch, true);
  document.addEventListener('touchstart', handleIntentPrefetch, { passive: true, capture: true });

  document.addEventListener('click', (event) => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }

    const anchor = event.target.closest('a[href]');
    const nextUrl = isInternalNavigableAnchor(anchor);
    if (!nextUrl) return;

    if (
      nextUrl.pathname === window.location.pathname &&
      nextUrl.search === window.location.search
    ) {
      closeMobileMenu();
      return;
    }

    event.preventDefault();
    navigateToUrl(nextUrl.href, true);
  });

  window.addEventListener('popstate', () => {
    navigateToUrl(window.location.href, false);
  });
}

/**
 * Main initializer: zero-network-wait setup with safe DOM bindings and background prefetch.
 */
function init() {
  const root = getRoot();

  enableAsyncFonts();
  fixLinks(document, root);
  setActiveNav();
  setupHamburger();
  setupScrollNav();
  initPageContent();
  injectWhatsApp();
  setupSmoothNav();

  const yearEl = document.getElementById('footer-year');
  if (yearEl) {
    yearEl.textContent = String(new Date().getFullYear());
  }

  scheduleBackgroundPrefetch(root);
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', init);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    getRoot,
    resolvePageKey,
    wrapSlideIndex,
    isSafeRootRelativePath,
    isSafeInternalUrl,
    WHATSAPP_URL,
  };
}
