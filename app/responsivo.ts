// @ts-nocheck
import { greatbookNative } from './native/greatbookNative'

window.greatbookNative = greatbookNative

// Apply saved theme immediately to prevent flash/reset between pages
try {
  const _t = localStorage.getItem('theme')
  if (_t === 'dark') document.documentElement.setAttribute('data-theme', 'dark')
  const _fs = localStorage.getItem('fontSize')
  if (_fs) document.documentElement.style.setProperty('--font-size', _fs)
  const _ff = localStorage.getItem('fontFamily')
  if (_ff === 'sans') document.documentElement.style.setProperty('--font-body', "'Poppins', sans-serif")
  else if (_ff === 'serif') document.documentElement.style.setProperty('--font-body', "'Playfair Display', serif")
} catch {}

const persist = (key: string, value: string): void => {
  localStorage.setItem(key, value)
  void greatbookNative.storage.set(key, value)
}

try {
  if (!greatbookNative.isTauri && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js')
} catch {}

let deferredPrompt = null
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  deferredPrompt = e
})

async function initGreatbookUI() {
  try {
    void greatbookNative.storage.hydrate([
      'theme', 'fontSize', 'fontFamily', 'installDismissed',
    ]).then(() => {
      const t = localStorage.getItem('theme');
      if (t === 'dark') {
        document.documentElement.setAttribute('data-theme', 'dark');
        document.querySelectorAll('.theme-btn').forEach(b => { b.textContent = '☀'; });
      }
      const fs = localStorage.getItem('fontSize');
      if (fs) document.documentElement.style.setProperty('--font-size', fs);
      const ff = localStorage.getItem('fontFamily');
      if (ff === 'sans') document.documentElement.style.setProperty('--font-body', "'Poppins', sans-serif");
      else if (ff === 'serif') document.documentElement.style.setProperty('--font-body', "'Playfair Display', serif");
    }).catch((e) => {
      console.warn('hydrate skipped:', e);
    });

    const menuToggle = document.querySelector('.menu-toggle');
    const menuContainer = document.querySelector('.menu-mobile-container');
    const menuItems = document.querySelectorAll('.mobile-menu-list li');
    const body = document.body;

    if (greatbookNative.isTauri) {
      document.querySelectorAll<HTMLAnchorElement>('a[href="descargas.html"]').forEach((link) => {
        link.textContent = 'Actualizaciones'
      })
    }

    let isMenuOpen = false;

    const floatBlockStyle = document.createElement('style');
    floatBlockStyle.id = 'menu-float-block';
    floatBlockStyle.textContent =
      'html.mobile-menu-active .settings-toggle,' +
      'html.mobile-menu-active .settings-panel,' +
      'html.mobile-menu-active .back-to-top,' +
      'html.mobile-menu-active .read-progress-bar,' +
      'html.mobile-menu-active .page-transition,' +
      'html.mobile-menu-active .font-controls{' +
      'display:none!important;visibility:hidden!important;opacity:0!important;pointer-events:none!important;z-index:-1!important}';
    const html = document.documentElement;

    function hideFloats() {
      html.classList.add('mobile-menu-active');
      if (!document.getElementById('menu-float-block')) document.head.appendChild(floatBlockStyle);
    }
    function showFloats() {
      html.classList.remove('mobile-menu-active');
      const s = document.getElementById('menu-float-block');
      if (s) s.remove();
    }

    function openMenu() {
        isMenuOpen = true;
        const navMobile = document.querySelector('.nav-mobile');
        if (navMobile && window.innerWidth <= 576) {
            const rect = navMobile.getBoundingClientRect();
            menuContainer.style.top = Math.max(rect.bottom + 8, 56) + 'px';
        } else {
            menuContainer.style.top = '';
        }
        menuToggle.classList.add('active');
        menuToggle.setAttribute('aria-expanded', 'true');
        body.classList.add('menu-open');
        menuContainer.classList.add('active');
        hideFloats();
        menuItems.forEach((li) => li.classList.add('animate'));
    }

    function closeMenu() {
        isMenuOpen = false;
        menuToggle.classList.remove('active');
        menuToggle.setAttribute('aria-expanded', 'false');
        body.classList.remove('menu-open');
        showFloats();
        document.querySelectorAll('.mobile-menu-list li').forEach((li) => { li.classList.remove('animate'); });
        menuContainer.classList.remove('active');
    }

    if (menuToggle && menuContainer) {
        menuToggle.addEventListener('click', (e) => { e.stopPropagation(); !isMenuOpen ? openMenu() : closeMenu(); });
        menuContainer.addEventListener('click', (e) => { if (e.target === menuContainer) closeMenu(); });
        menuItems.forEach(li => { li.querySelector('a').addEventListener('click', closeMenu); });
    }

    function normalizeId(id) {
        return id.toLowerCase().replace(/_0+/g, '_').replace('.html', '');
    }

    const currentPath = window.location.pathname;
    const fileName = currentPath.split('/').pop() || 'index.html';

    const isChapterPage = document.querySelector('.chapter-content');
    if (isChapterPage) {
        const h2 = document.querySelector('.chapter-content h2');
        const title = h2 ? h2.textContent.trim() : fileName;

        if (fileName === 'chapter.html') {
            const params = new URLSearchParams(window.location.search);
            const id = params.get('id');
            if (id && h2) {
                const parts = id.split('_');
                if (parts.length >= 2) {
                    const bookBaseId = normalizeId(parts[0] + '_' + parts[1]);
                    persist('last_cap_' + bookBaseId, JSON.stringify({
                        chapter: 'chapter.html?id=' + id,
                        title: title,
                        time: Date.now()
                    }));
                    persist('read_' + normalizeId(id), '1');
                }
            }
        } else {
            const parts = fileName.split('_');
            if (parts.length >= 2) {
                const bookBaseId = normalizeId(parts[0] + "_" + parts[1]);
                persist(`last_cap_${bookBaseId}`, JSON.stringify({
                    chapter: fileName,
                    title: title,
                    time: Date.now()
                }));
                persist(`read_${normalizeId(fileName)}`, '1');
            }
        }
    }

    const bookTitleEl = document.querySelector('.book-info h1');
    if (bookTitleEl) {
        const bookId = normalizeId(fileName.replace('.html', ''));
        persist(`book_${bookId}`, bookTitleEl.textContent.trim());
    }

    const chapterListEl = document.querySelector('.chapter-menu .chapter-list');
    if (chapterListEl) {
        chapterListEl.querySelectorAll('a[href]').forEach(link => {
            const href = link.getAttribute('href')
            if (href && !href.startsWith('#') && localStorage.getItem(`read_${normalizeId(href)}`)) {
                link.classList.add('read')
            }
        })
    }

    const savedTheme = localStorage.getItem('theme');
    if (savedTheme === 'dark') html.setAttribute('data-theme', 'dark');

    function toggleTheme() {
        const isDark = html.getAttribute('data-theme') === 'dark';
        html.setAttribute('data-theme', isDark ? '' : 'dark');
        persist('theme', isDark ? '' : 'dark');
        document.querySelectorAll('.theme-btn').forEach(b => { b.textContent = isDark ? '☀' : '☾'; });
    }

    document.addEventListener('error', (e) => {
        if (e.target.tagName === 'IMG' && !e.target.hasAttribute('data-error')) {
            e.target.setAttribute('data-error', '1');
            e.target.src = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect fill="%23e0e0e0" width="100" height="100" rx="8"/><text x="50" y="58" text-anchor="middle" font-size="36" fill="%23999">📖</text></svg>';
            e.target.style.objectFit = 'contain';
            e.target.style.padding = '20%';
            e.target.alt = 'Imagen no disponible';
        }
    }, true);

    const installBanner = document.createElement('div');
    installBanner.id = 'installBanner';
    installBanner.className = 'install-banner';
    installBanner.innerHTML = '<span>Instala GreatBook Library para leer sin conexión</span><button id="installBtn">Instalar</button><button id="installClose" aria-label="Cerrar">&times;</button>';
    document.body.appendChild(installBanner);
    if (deferredPrompt && !localStorage.getItem('installDismissed')) installBanner.classList.add('show');
    document.getElementById('installBtn').addEventListener('click', () => {
      if (deferredPrompt) {
        deferredPrompt.prompt()
        deferredPrompt.userChoice.then(() => { deferredPrompt = null; installBanner.classList.remove('show') })
      }
    });
    document.getElementById('installClose').addEventListener('click', () => {
      installBanner.classList.remove('show');
      persist('installDismissed', '1');
    });

    const offlineBanner = document.createElement('div');
    offlineBanner.className = 'offline-banner';
    offlineBanner.textContent = 'Sin conexión - algunos contenidos pueden no estar disponibles';
    document.body.insertBefore(offlineBanner, document.body.firstChild);
    function updateOnlineStatus() {
        offlineBanner.classList.toggle('show', !navigator.onLine);
    }
    window.addEventListener('online', updateOnlineStatus);
    window.addEventListener('offline', updateOnlineStatus);
    updateOnlineStatus();

    if (isChapterPage) {
        const progressBar = document.createElement('div');
        progressBar.className = 'read-progress-bar';
        body.appendChild(progressBar);

        let scrollId = normalizeId(fileName);
        if (fileName === 'chapter.html') {
            const id = new URLSearchParams(window.location.search).get('id');
            if (id) scrollId = normalizeId(id);
        }
        await greatbookNative.storage.hydrate([
            `scroll_${scrollId}`,
            `read_${scrollId}`,
        ])

        let progressRaf = 0;
        function updateProgress() {
            progressRaf = 0;
            const scrollTop = window.scrollY;
            const docHeight = document.documentElement.scrollHeight - window.innerHeight;
            const pct = docHeight > 0 ? Math.min((scrollTop / docHeight) * 100, 100) : 0;
            progressBar.style.width = pct + '%';
        }
        window.addEventListener('scroll', () => {
            if (!progressRaf) progressRaf = requestAnimationFrame(updateProgress);
        }, { passive: true });
        updateProgress();

        const savedPct = localStorage.getItem('scroll_' + scrollId);
        if (savedPct) {
            const docHeight = document.documentElement.scrollHeight - window.innerHeight;
            const targetY = (parseFloat(savedPct) / 100) * docHeight;
            setTimeout(() => window.scrollTo(0, targetY), 50);
        }

        let scrollTimer;
        window.addEventListener('scroll', () => {
            clearTimeout(scrollTimer);
            scrollTimer = setTimeout(() => {
                const scrollTop = window.scrollY;
                const docHeight = document.documentElement.scrollHeight - window.innerHeight;
                const pct = docHeight > 0 ? (scrollTop / docHeight) * 100 : 0;
                persist('scroll_' + scrollId, pct.toString());
            }, 2000);
        }, { passive: true });

        const navLinks = document.querySelectorAll('.chapter-nav-link');
        let prevLink = null, nextLink = null;
        navLinks.forEach(link => {
            if (link.querySelector('.fa-arrow-left')) prevLink = link;
            if (link.querySelector('.fa-arrow-right')) nextLink = link;
        });

        document.addEventListener('keydown', (e) => {
            if (e.key === 'ArrowLeft' && prevLink) { e.preventDefault(); prevLink.click(); }
            if (e.key === 'ArrowRight' && nextLink) { e.preventDefault(); nextLink.click(); }
        });
    }

    const savedSize = localStorage.getItem('fontSize');
    if (savedSize) html.style.setProperty('--font-size', savedSize);

    const savedFont = localStorage.getItem('fontFamily');
    if (savedFont === 'sans') html.style.setProperty('--font-body', "'Poppins', sans-serif");
    else if (savedFont === 'serif') html.style.setProperty('--font-body', "'Playfair Display', serif");

    if (true) {

        const setBtn = document.createElement('button');
        setBtn.className = 'settings-toggle';
        setBtn.innerHTML = '<span aria-hidden="true">⚙</span>';
        setBtn.setAttribute('aria-label', 'Ajustes de lectura');
        body.appendChild(setBtn);

        const panel = document.createElement('div');
        panel.className = 'settings-panel';
        panel.innerHTML = '<div class="settings-row"><span class="settings-label">Tamaño</span><button id="fontDec">A−</button><button id="fontInc">A+</button></div><div class="settings-row"><span class="settings-label">Fuente</span><button class="font-toggle-btn" data-font="serif">Serif</button><button class="font-toggle-btn active" data-font="sans">Sans</button></div><div class="settings-row"><span class="settings-label">Tema</span><button class="theme-btn settings-theme-btn">' + (html.getAttribute('data-theme') === 'dark' ? '☀' : '☾') + '</button></div>';
        body.appendChild(panel);

        setBtn.addEventListener('click', (e) => { e.stopPropagation(); panel.classList.toggle('show'); });
        document.addEventListener('click', (e) => {
            if (!panel.contains(e.target) && e.target !== setBtn) panel.classList.remove('show');
        });

        const baseSizes = [0.85, 0.95, 1.05, 1.15, 1.25, 1.35];
        let sizeIndex = savedSize ? baseSizes.indexOf(parseFloat(savedSize)) : 2;
        if (sizeIndex === -1) sizeIndex = 2;

        function applyFontSize() {
            const val = baseSizes[sizeIndex] + 'em';
            html.style.setProperty('--font-size', val);
            persist('fontSize', val);
        }
        document.getElementById('fontDec').addEventListener('click', () => {
            sizeIndex = Math.max(0, sizeIndex - 1);
            applyFontSize();
        });
        document.getElementById('fontInc').addEventListener('click', () => {
            sizeIndex = Math.min(baseSizes.length - 1, sizeIndex + 1);
            applyFontSize();
        });

        const fontBtns = panel.querySelectorAll('.font-toggle-btn');
        if (savedFont) {
            fontBtns.forEach(b => {
                b.classList.toggle('active', b.dataset.font === savedFont);
            });
        }
        fontBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                fontBtns.forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                const font = btn.dataset.font === 'serif' ? "'Playfair Display', serif" : "'Poppins', sans-serif";
                html.style.setProperty('--font-body', font);
                persist('fontFamily', btn.dataset.font);
            });
        });

        const panelThemeBtn = panel.querySelector('.settings-theme-btn');
        if (panelThemeBtn) panelThemeBtn.addEventListener('click', toggleTheme);
    }

    const transition = document.createElement('div');
    transition.className = 'page-transition';
    body.appendChild(transition);

    document.addEventListener('click', (e) => {
        const link = e.target.closest('a');
        if (!link) return;
        const href = link.getAttribute('href');
        if (!href || href.startsWith('#') || href.startsWith('http') || href.startsWith('//') || link.hasAttribute('download') || link.getAttribute('target') === '_blank') return;
        e.preventDefault();
        transition.classList.add('active');
        setTimeout(() => { window.location.href = href; }, 250);
    });

    window.addEventListener('pageshow', () => {
        transition.classList.remove('active');
    });

  } catch(e) { console.error('UI:', e); }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => { void initGreatbookUI(); });
} else {
  void initGreatbookUI();
}
