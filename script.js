// =====================================================================
// Ristorante de Algoritmi Caotici — menu site logic
//  * Loads menu.json defensively
//  * Hash-based routing (#selection / #vegetarian / #meat) so views are
//    shareable links and the browser back button works
//  * "Feed Me" roulette: random dish picker with a slot-machine spin
//  * Lorenz attractor canvas animation in the header (the house logo)
//  * Easter eggs: Pango approves (3rd spin of the visit), pet the cat,
//    secret #pango dish, and a footer that argues about refunds
// =====================================================================

'use strict';

let menuData = {};
let currentView = 'selection';
// dishId -> { item, category } for whatever is currently rendered. Wine
// buttons key off this instead of dish names, so duplicate names in the
// same category (e.g. a veggie and a meat "Pasta Carbonara") can never
// cross-wire each other's pairings.
let pairingIndex = new Map();

// ---------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------

// Escape user-supplied (menu.json) text before injecting into innerHTML,
// so quotes/special characters in dish names can never break the markup.
function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

// Resolve dish image paths: images/foo.ext -> images/resized/foo.jpg
// (batch-optimized photos; originals stay untouched in images/).
function resolveImg(src) {
    if (typeof src !== 'string') return null;
    const trimmed = src.trim();
    if (!/^(https?:\/\/|images\/|\.jpeg|\.jpg|\.png)/.test(trimmed)) return null;
    const m = trimmed.match(/^images\/([^/]+)\.([A-Za-z]{2,5})$/i);
    if (m) return `images/resized/${m[1]}.jpg`;
    return trimmed;
}

// Stable element id for a dish, used by the roulette to jump to it.
function dishId(category, name) {
    return `dish-${encodeURIComponent(category + '::' + name)}`;
}

function isComingSoon(category) {
    return /coming soon/i.test(category);
}

function isMeatItem(item) {
    return item && item.type && String(item.type).trim() === 'meat';
}

// Spice level: optional "spice" field in menu.json (1=mild, 2=medium, 3=hot).
function spiceLevel(item) {
    const n = Number(item && item.spice);
    return (Number.isFinite(n) && n >= 1 && n <= 3) ? Math.round(n) : 0;
}

function spiceBadge(item) {
    const n = spiceLevel(item);
    if (!n) return '';
    return `<span class="spice-level" role="img" aria-label="Spice level: ${n} of 3" title="Spice level: ${n} of 3">${'🌶️'.repeat(n)}</span>`;
}

// Flat list of every dish, for the roulette. "Coming Soon" dishes are
// excluded on purpose — the roulette should serve things you can order.
function allDishes() {
    const dishes = [];
    for (const category in menuData) {
        if (isComingSoon(category)) continue;
        const items = menuData[category];
        if (!Array.isArray(items)) continue;
        for (const item of items) {
            if (typeof item !== 'object' || item === null || !item.name) continue;
            dishes.push({ category, ...item });
        }
    }
    return dishes;
}

// ---------------------------------------------------------------------
// Wine pairings. Optional per-dish "pairing" object in menu.json:
//   "pairing": { "type": "white", "name": "Verdicchio", "spoof": "...", "note": "..." }
// "pairing": false explicitly opts a dish out. When the field is absent,
// the little engine below suggests something from flavor keywords.
// Pasta and meat always get a suggestion; most starters stay unpaired
// on purpose (only loud flavors earn a badge there).
// ---------------------------------------------------------------------

const WINE_TYPE_LABELS = {
    red: 'Red', white: 'White', rose: 'Rosé',
    sparkling: 'Sparkling', 'non-alcoholic': 'Non-Alcoholic'
};

// Keyword rules, checked in order — first match wins. "spoof" is the
// playful alias shown under the real name; optional in menu.json too.
const WINE_RULES = [
    { id: 'sushi', test: /sushi|sashimi|nori|miso/i,
      pick: { type: 'white', name: 'Grüner Veltliner', spoof: 'Green Thumb',
              note: 'A crisp Austrian white that keeps raw, briny, and wasabi things tasting like themselves.' } },
    { id: 'heat', test: /spicy|chili|chipotle|buffalo|sriracha|\bhot\b|fire|holy|arrabbiata|jalape|cholula|\bheat\b/i,
      pick: { type: 'sparkling', name: 'Lambrusco', spoof: 'Fizzy & Furious',
              note: 'A dry, bubbly red aimed squarely at heat: the bubbles scrub the palate clean between bites.' } },
    { id: 'aromatic', test: /masala|paneer|gobi|aloo|tandoori|curry|five spice|sichuan|mapo|asian|jeera|naan/i,
      pick: { type: 'white', name: 'Gewürztraminer', spoof: 'Spice Routes',
              note: 'An aromatic white that wanders a spice bazaar without flinching once.' } },
    { id: 'american', test: /mac and cheese|cheese.*steak|philly|\bsub\b|burger|fries|bagel|bbq|deli/i,
      pick: { type: 'red', name: 'Pinot Noir', spoof: 'Pinning Noir',
              note: 'Light, fruity, and easygoing — a comfort-food wine that never upstages the cheese pull.' } },
    { id: 'pizza', test: /pizza|calzone|marinara|'za/i,
      pick: { type: 'red', name: 'Montepulciano', spoof: 'House Frappino',
              note: 'The house pour for tomato-and-cheese emergencies: plummy, mid-weight, endlessly repeatable.' } }
];

// Starters are the quiet category: only the loud flavors (heat, spice-route
// aromatics, sushi) earn a badge there. Everything else is handwritten-only.
const STARTER_RULE_IDS = ['sushi', 'heat', 'aromatic'];

function pastaPick(item) {
    const text = `${item.name || ''} ${item.desc || ''}`.toLowerCase();
    if (/cream|creamy|alfredo|vodka|truffle|ros(e|é)|bianco|carbonara|cheese/.test(text)) {
        return { type: 'white', name: 'Pinot Grigio', spoof: 'The Cream Riser',
                 note: 'A clean, citrusy white that cuts through cream like a knife through garlic bread.' };
    }
    return { type: 'red', name: 'Chianti Classico', spoof: 'Chianti-ly Mine',
             note: 'The classic pasta pour: tart cherry, a little bite, and enough acidity to reset for the next bite.' };
}

const MEAT_DEFAULT = { type: 'red', name: 'Napa Cabernet', spoof: 'Cab-eh-heaven',
    note: 'A full-bodied house red for the grill: dark fruit, firm structure, zero apologies.' };

function wineSuggestion(item, category) {
    if (!item) return null;
    if (item.pairing === false || item.pairing === null) return null;
    if (typeof item.pairing === 'object') return { source: 'house', pairing: item.pairing };

    const cat = String(category || '');
    if (isComingSoon(cat)) return null; // not orderable yet — stay quiet

    const text = `${item.name || ''} ${item.desc || ''}`.toLowerCase();
    const rules = /^\s*starters\s*$/i.test(cat)
        ? WINE_RULES.filter(r => STARTER_RULE_IDS.includes(r.id))
        : WINE_RULES;

    for (const rule of rules) {
        if (rule.test.test(text)) return { source: 'engine', pairing: rule.pick };
    }
    // Category defaults are engine-derived too; "house" is reserved for
    // pairings handwritten into menu.json.
    if (isMeatItem(item)) return { source: 'engine', pairing: MEAT_DEFAULT };
    if (/pasta/i.test(cat)) return { source: 'engine', pairing: pastaPick(item) };
    return null;
}

function openPairing(item, category) {
    const sug = wineSuggestion(item, category);
    const overlay = document.getElementById('pairing-overlay');
    if (!sug || !overlay) return;

    const p = sug.pairing;
    document.getElementById('pairing-source').textContent =
        sug.source === 'house' ? 'House pairing' : 'The algorithm suggests';
    document.getElementById('pairing-dish').textContent = item.name || '';
    const chip = document.getElementById('pairing-type');
    chip.textContent = WINE_TYPE_LABELS[p.type] || p.type || 'Wine';
    chip.setAttribute('data-type', p.type || '');
    document.getElementById('pairing-name').textContent = p.name || '';
    const spoofEl = document.getElementById('pairing-spoof');
    spoofEl.textContent = p.spoof ? `aka “${p.spoof}”` : '';
    spoofEl.hidden = !p.spoof;
    document.getElementById('pairing-note').textContent = p.note || '';

    overlay.hidden = false;
    const closeBtn = document.getElementById('pairing-close');
    if (closeBtn) closeBtn.focus();
}

function closePairing() {
    const overlay = document.getElementById('pairing-overlay');
    if (overlay) overlay.hidden = true;
}

// ---------------------------------------------------------------------
// Data loading (defensive against malformed JSON)
// ---------------------------------------------------------------------

document.addEventListener('DOMContentLoaded', () => {
    // Cache-bust menu.json: the browser must always see the latest menu,
    // even right after editing the file (python http.server sends no
    // cache-control headers, so browsers are free to cache it aggressively).
    fetch('menu.json?t=' + Date.now())
        .then(res => {
            if (!res.ok) throw new Error(`HTTP ${res.status}: menu.json not found or inaccessible`);
            return res.text();
        })
        .then(text => {
            try {
                menuData = JSON.parse(text);
                if (typeof menuData !== 'object' || Array.isArray(menuData)) {
                    throw new Error('menu.json is not a valid object structure');
                }
            } catch (parseError) {
                console.error('[Menu] JSON parse error:', parseError.message);
                throw new Error('menu.json contains invalid JSON format');
            }

            attachEventListeners();
            initLorenz();

            // Route to whatever view the URL hash asks for (deep links,
            // browser back/forward). Falls back to the selection page.
            applyView(viewFromHash(), false);
            window.addEventListener('hashchange', () => applyView(viewFromHash(), true));
        })
        .catch(error => {
            console.error('[Menu] Failed to load menu data:', error.message);
            // Fallback: embedded test data so the UI still works offline.
            menuData = {
                'Test': [
                    { name: 'Burrata', desc: 'Test item - JSON failed to load' },
                    { name: 'Pepperoni Pizza', desc: 'Meat dish', type: 'meat' }
                ]
            };
            attachEventListeners();
            applyView(viewFromHash(), false);
            window.addEventListener('hashchange', () => applyView(viewFromHash(), true));
        });
});

function viewFromHash() {
    const h = (location.hash || '').replace('#', '');
    return (h === 'vegetarian' || h === 'meat' || h === 'pango') ? h : 'selection';
}

// ---------------------------------------------------------------------
// View management (hash-routed)
// ---------------------------------------------------------------------

function navigate(view) {
    const target = view === 'selection' ? '' : `#${view}`;
    if (location.hash === target || (target === '' && location.hash === '')) {
        applyView(view, true); // re-apply anyway (e.g. fresh render needed)
    } else {
        location.hash = target; // hashchange triggers applyView
    }
}

function applyView(view, scroll) {
    currentView = view;

    const selection = document.getElementById('selection');
    const container = document.getElementById('menu-container');
    const navbar = document.getElementById('navbar');

    const pangoPage = document.getElementById('pango-page');

    if (view === 'selection') {
        if (selection) selection.style.display = 'block';
        if (container) { container.style.display = 'none'; container.classList.remove('visible'); }
        if (pangoPage) pangoPage.style.display = 'none';
        if (navbar) navbar.classList.remove('visible');
        if (scroll) window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
    }

    if (selection) selection.style.display = 'none';
    if (pangoPage) pangoPage.style.display = 'none';

    // Secret dish view: no menu rendering, just the Pango card.
    if (view === 'pango') {
        if (pangoPage) pangoPage.style.display = 'block';
        if (navbar) navbar.classList.add('visible');
        if (scroll) window.scrollTo({ top: 0, behavior: 'auto' });
        return;
    }

    if (container) { container.style.display = 'block'; container.classList.add('visible'); }
    if (navbar) navbar.classList.add('visible');

    if (view === 'vegetarian') {
        renderMenu(getVegItems(), 'Vegetarian Menu');
    } else if (view === 'meat') {
        renderMenu(getMeatItems(), 'Meat Dishes');
    }

    if (scroll) window.scrollTo({ top: 0, behavior: 'auto' });
}

// ---------------------------------------------------------------------
// Menu filtering
// ---------------------------------------------------------------------

function getVegItems() {
    const result = {};
    for (const category in menuData) {
        const items = menuData[category];
        if (!Array.isArray(items)) continue;
        const kept = items.filter(item =>
            typeof item === 'object' && item !== null && !isMeatItem(item));
        if (kept.length) result[category] = kept;
    }
    return result;
}

function getMeatItems() {
    const result = {};
    for (const category in menuData) {
        const items = menuData[category];
        if (!Array.isArray(items)) continue;
        const kept = items.filter(item =>
            typeof item === 'object' && item !== null && isMeatItem(item));
        if (kept.length) result[category] = kept;
    }
    return result;
}

// ---------------------------------------------------------------------
// Menu rendering
// ---------------------------------------------------------------------

function renderMenu(items, title) {
    const container = document.getElementById('menu-container');
    if (!container) return;

    container.innerHTML = '';
    pairingIndex.clear();

    if (Object.keys(items).length === 0) {
        container.appendChild(makeBackButton());
        return;
    }

    const anySpicy = Object.values(items).some(list =>
        Array.isArray(list) && list.some(i => spiceLevel(i) > 0));
    let html = `<h1 class="menu-title">${escapeHtml(title)}</h1>`;
    if (anySpicy) {
        html += `<p class="spice-legend">Spice guide: 🌶 mild &nbsp;·&nbsp; 🌶🌶 medium &nbsp;·&nbsp; 🌶🌶🌶 hot</p>`;
    }

    for (const category in items) {
        const catItems = items[category];
        if (!Array.isArray(catItems) || catItems.length === 0) continue;

        const soon = isComingSoon(category);
        html += `
            <div class="menu-section${soon ? ' coming-soon' : ''}" data-category="${escapeHtml(category)}">
                <div class="menu-header" role="button" tabindex="0" aria-expanded="false">
                    <h3>${escapeHtml(category)}${soon ? '<span class="coming-soon-badge">coming soon</span>' : ''}</h3>
                    <span class="chevron" aria-hidden="true">&#9660;</span>
                </div>
                <div class="menu-content">`;

        for (const item of catItems) {
            const img = resolveImg(item.img);
            const imgHtml = img
                ? `<img src="${escapeHtml(img)}" alt="${escapeHtml(item.name)}" class="menu-image" loading="lazy">`
                : '';
            const sug = wineSuggestion(item, category);
            pairingIndex.set(dishId(category, item.name), { item, category });
            const wineBtn = sug
                ? `<button type="button" class="wine-btn" data-dish="${escapeHtml(dishId(category, item.name))}" title="Wine pairing" aria-label="Wine pairing for ${escapeHtml(item.name)}">🍷</button>`
                : '';

            html += `
                <div class="menu-item-card" id="${escapeHtml(dishId(category, item.name))}">
                    <div class="item-row">
                        <span class="item-name">${escapeHtml(item.name)}${spiceBadge(item)}</span>
                        <span class="item-right">
                            ${wineBtn}
                            <span class="item-price">${escapeHtml(item.price)}</span>
                        </span>
                    </div>
                    <p class="item-desc">${escapeHtml(item.desc)}</p>
                    ${imgHtml}
                </div>`;
        }

        html += `</div></div>`;
    }

    container.insertAdjacentHTML('beforeend', html);
    container.appendChild(makeBackButton());

    setupScrollReveal(container);
}

function makeBackButton() {
    const btn = document.createElement('button');
    btn.className = 'go-back-btn';
    btn.textContent = 'Return to Selection';
    btn.addEventListener('click', () => navigate('selection'));
    return btn;
}

// Staggered fade-in of category sections as they scroll into view.
function setupScrollReveal(container) {
    const sections = container.querySelectorAll('.menu-section');
    sections.forEach((section, index) => {
        section.style.opacity = '0';
        section.style.transform = `translateY(${index * 20}px)`;
        section.style.transition = `opacity 0.5s ease ${index * 0.1}s, transform 0.5s ease`;
    });

    const observer = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            if (entry.isIntersecting) {
                entry.target.style.opacity = '1';
                entry.target.style.transform = 'translateY(0)';
                observer.unobserve(entry.target);
            }
        });
    }, { threshold: 0.1 });

    sections.forEach(section => observer.observe(section));
}

// ---------------------------------------------------------------------
// Event wiring
// ---------------------------------------------------------------------

function attachEventListeners() {
    // Desktop navigation
    document.getElementById('card-veg').addEventListener('click', () => navigate('vegetarian'));
    document.getElementById('card-meat').addEventListener('click', () => navigate('meat'));
    document.getElementById('btn-veg').addEventListener('click', () => navigate('vegetarian'));
    document.getElementById('btn-meat').addEventListener('click', () => navigate('meat'));
    document.getElementById('btn-back').addEventListener('click', () => navigate('selection'));
    document.getElementById('view-menu-btn').addEventListener('click', () => navigate('vegetarian'));

    // Mobile menu buttons
    const mobileVeg = document.getElementById('mobile-veg');
    const mobileMeat = document.getElementById('mobile-meat');
    const mobileBack = document.getElementById('mobile-back');
    if (mobileVeg) mobileVeg.addEventListener('click', () => { navigate('vegetarian'); closeMobile(); });
    if (mobileMeat) mobileMeat.addEventListener('click', () => { navigate('meat'); closeMobile(); });
    if (mobileBack) mobileBack.addEventListener('click', () => { navigate('selection'); closeMobile(); });

    // Hamburger
    const hamburger = document.getElementById('hamburger');
    if (hamburger) hamburger.addEventListener('click', openMobile);

    const closeBtn = document.getElementById('close-mobile');
    if (closeBtn) closeBtn.addEventListener('click', closeMobile);

    // Feed Me roulette buttons (selection page + nav + mobile menu)
    ['feed-me-btn', 'btn-roulette', 'mobile-roulette'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.addEventListener('click', openRoulette);
    });

    // Roulette overlay controls
    document.getElementById('roulette-go').addEventListener('click', rouletteGo);
    document.getElementById('roulette-again').addEventListener('click', startSpin);
    document.getElementById('roulette-close').addEventListener('click', closeRoulette);

    // Wine pairing overlay controls
    const pairingClose = document.getElementById('pairing-close');
    if (pairingClose) pairingClose.addEventListener('click', closePairing);

    // Pango page back button (secret #pango route)
    const pangoBack = document.getElementById('pango-back');
    if (pangoBack) pangoBack.addEventListener('click', () => navigate('selection'));

    // Footer refund policy — the "No refunds." line argues back
    const footerBtn = document.getElementById('footer-refunds');
    const refundPanel = document.getElementById('refund-policy');
    if (footerBtn && refundPanel) {
        footerBtn.addEventListener('click', () => {
            const nowHidden = !refundPanel.hidden;
            refundPanel.hidden = nowHidden;
            footerBtn.setAttribute('aria-expanded', nowHidden ? 'false' : 'true');
        });
    }

    // Easter egg: petting the Lorenz attractor
    initCatPetting();

    // Delegated dropdown toggles. Lives OUTSIDE renderMenu() on purpose -
    // attaching inside renderMenu stacked duplicates on every render and
    // double-toggled sections (once "on", once "off" per click).
    const container = document.getElementById('menu-container');
    if (container) {
        container.addEventListener('click', (e) => {
            const wineBtn = e.target.closest('.wine-btn');
            if (wineBtn) {
                const entry = pairingIndex.get(wineBtn.dataset.dish);
                if (entry) openPairing(entry.item, entry.category);
                return;
            }
            const header = e.target.closest('.menu-header');
            if (header) toggleSection(header);
        });
        container.addEventListener('keydown', (e) => {
            const header = e.target.closest('.menu-header');
            if (header && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                toggleSection(header);
            }
        });
    }
}

function toggleSection(header) {
    const section = header.parentElement;
    const isActive = section.classList.toggle('active');
    header.setAttribute('aria-expanded', isActive ? 'true' : 'false');
}

// Close mobile menu when clicking outside the overlay (ignore the
// hamburger itself, or the opening click would immediately close it).
document.addEventListener('click', (e) => {
    if (e.target && e.target.closest('#hamburger')) return;
    const pairing = document.getElementById('pairing-overlay');
    if (pairing && !pairing.hidden && !pairing.contains(e.target) && !e.target.closest('.wine-btn')) {
        closePairing();
    }
    const mobileMenu = document.getElementById('mobile-menu');
    if (mobileMenu && mobileMenu.classList.contains('open') && !mobileMenu.contains(e.target)) {
        closeMobile();
    }
});

document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const pairing = document.getElementById('pairing-overlay');
    if (pairing && !pairing.hidden) { closePairing(); return; }
    const roulette = document.getElementById('roulette-overlay');
    if (roulette && !roulette.hidden) { closeRoulette(); return; }
    closeMobile();
});

function openMobile() {
    const m = document.getElementById('mobile-menu');
    if (m) m.classList.add('open');
}

function closeMobile() {
    const m = document.getElementById('mobile-menu');
    if (m) m.classList.remove('open');
}

// ---------------------------------------------------------------------
// FEED ME ROULETTE
// ---------------------------------------------------------------------

let rouletteDishes = [];
let spinTimer = null;
let currentPick = null;
// Easter egg: after 3 revealed spins in one page visit, Pango approves.
let spinsThisVisit = 0;
let lastVerdictIndex = -1;

const PANGO_VERDICTS = [
    'Pango has reviewed this decision and found it adequate.',
    'Pango sniffed it. Proceed.',
    'Pango walked across the screen. That means yes.',
    'Pango knocked an ingredient off the counter. Consider it seasoned.',
    'Pango is purring. Draw your own conclusions.'
];

function openRoulette() {
    // Starters are excluded on purpose: the roulette serves main-event chaos.
    rouletteDishes = allDishes().filter(d => !/^starters/i.test(String(d.category || '')));
    const overlay = document.getElementById('roulette-overlay');
    const details = document.getElementById('roulette-details');
    const nameEl = document.getElementById('roulette-name');
    const catEl = document.getElementById('roulette-category');

    if (!overlay) return;
    closeMobile();

    overlay.hidden = false;
    details.hidden = true;
    nameEl.className = 'roulette-name';
    nameEl.innerHTML = '&nbsp;';
    catEl.textContent = '';
    const spiceEl = document.getElementById('roulette-spice');
    if (spiceEl) spiceEl.textContent = '';
    const approval = document.getElementById('pango-approval');
    if (approval) approval.hidden = true;

    if (rouletteDishes.length === 0) {
        nameEl.textContent = 'No dishes found... add some to menu.json!';
        return;
    }

    startSpin();
}

function startSpin() {
    if (spinTimer) clearTimeout(spinTimer);

    const nameEl = document.getElementById('roulette-name');
    const catEl = document.getElementById('roulette-category');
    const details = document.getElementById('roulette-details');
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    details.hidden = true;
    nameEl.classList.add('spinning');
    nameEl.classList.remove('revealed');

    // Pick the winner up front, then animate toward it.
    const winnerIndex = Math.floor(Math.random() * rouletteDishes.length);
    currentPick = rouletteDishes[winnerIndex];

    if (reduceMotion) {
        revealPick();
        return;
    }

    // Slot-machine: cycle names with ease-out deceleration.
    const totalSteps = 22 + Math.floor(Math.random() * 8);
    let step = 0;

    const tick = () => {
        // Cycle through random other dishes for the illusion of speed.
        const display = rouletteDishes[Math.floor(Math.random() * rouletteDishes.length)];
        nameEl.textContent = display.name;
        catEl.textContent = display.category;
        step++;

        if (step >= totalSteps) {
            nameEl.textContent = currentPick.name;
            catEl.textContent = currentPick.category;
            revealPick();
            return;
        }

        // Ease-out: delays grow toward the end for a slow-down feel.
        const progress = step / totalSteps;
        const delay = 45 + Math.pow(progress, 3) * 320;
        spinTimer = setTimeout(tick, delay);
    };

    tick();
}

function revealPick() {
    const nameEl = document.getElementById('roulette-name');
    const catEl = document.getElementById('roulette-category');
    const details = document.getElementById('roulette-details');
    const imgEl = document.getElementById('roulette-img');
    const descEl = document.getElementById('roulette-desc');
    const kicker = document.getElementById('roulette-label');

    nameEl.classList.remove('spinning');
    nameEl.classList.add('revealed');
    nameEl.textContent = currentPick.name;
    catEl.textContent = currentPick.category;
    const spiceEl = document.getElementById('roulette-spice');
    const sp = spiceLevel(currentPick);
    if (spiceEl) spiceEl.textContent = sp ? '🌶️'.repeat(sp) + ` (${sp} of 3)` : '';
    kicker.textContent = "The chaotic algorithms have decided...";

    descEl.textContent = currentPick.desc || '';
    const img = resolveImg(currentPick.img);
    if (img) {
        imgEl.src = img;
        imgEl.alt = currentPick.name;
        imgEl.hidden = false;
    } else {
        imgEl.hidden = true;
    }

    details.hidden = false;

    // Easter egg: Pango starts reviewing decisions on the 3rd spin.
    spinsThisVisit++;
    maybeShowPangoApproval();
}

function maybeShowPangoApproval() {
    const approval = document.getElementById('pango-approval');
    const verdictEl = document.getElementById('pango-verdict');
    if (!approval || !verdictEl || spinsThisVisit < 3) return;

    // Rotate verdicts, never the same one twice in a row.
    let idx;
    do {
        idx = Math.floor(Math.random() * PANGO_VERDICTS.length);
    } while (PANGO_VERDICTS.length > 1 && idx === lastVerdictIndex);
    lastVerdictIndex = idx;

    verdictEl.textContent = PANGO_VERDICTS[idx];
    if (approval.hidden) {
        approval.hidden = false;
        approval.classList.remove('approve-pop');
        void approval.offsetWidth; // restart the pop animation
        approval.classList.add('approve-pop');
    }
}

function rouletteGo() {
    if (!currentPick) return;
    closeRoulette();

    // Route to the correct menu (veg/meat) and jump to the dish.
    navigate(isMeatItem(currentPick) ? 'meat' : 'vegetarian');

    // Wait for the render triggered by the hashchange, then reveal.
    requestAnimationFrame(() => {
        setTimeout(() => focusDish(currentPick), 60);
    });
}

function focusDish(dish) {
    // Expand the dish's category section.
    const section = document.querySelector(`.menu-section[data-category="${CSS.escape(dish.category)}"]`);
    if (section && !section.classList.contains('active')) {
        const header = section.querySelector('.menu-header');
        if (header) toggleSection(header);
    }

    // Scroll to the dish card and pulse-highlight it.
    const card = document.getElementById(dishId(dish.category, dish.name));
    if (card) {
        card.scrollIntoView({ behavior: 'smooth', block: 'center' });
        card.classList.add('highlighted');
        setTimeout(() => card.classList.remove('highlighted'), 2600);
    }
}

function closeRoulette() {
    const overlay = document.getElementById('roulette-overlay');
    if (overlay) overlay.hidden = true;
    if (spinTimer) { clearTimeout(spinTimer); spinTimer = null; }
}

// ---------------------------------------------------------------------
// EASTER EGGS: petting the cat + tiny toasts
// ---------------------------------------------------------------------

let catPetClicks = 0;
let lastPetToast = 0;

// Click the Lorenz attractor three times and Pango acknowledges you.
// Cooldown keeps it from becoming a nag button.
function initCatPetting() {
    const canvas = document.getElementById('lorenz-canvas');
    if (!canvas) return;
    canvas.addEventListener('click', () => {
        catPetClicks++;
        const now = Date.now();
        if (catPetClicks < 3 || now - lastPetToast < 30000) return;
        lastPetToast = now;
        catPetClicks = 0;
        showToast('Pango was here first. 🐾');
        canvas.classList.add('petted');
        setTimeout(() => canvas.classList.remove('petted'), 900);
    });
}

function showToast(message, duration = 3000) {
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.setAttribute('role', 'status');
    toast.textContent = message;
    document.body.appendChild(toast);
    requestAnimationFrame(() => toast.classList.add('show'));
    setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => toast.remove(), 400);
    }, duration);
}

// ---------------------------------------------------------------------
// LORENZ ATTRACTOR — the house logo.
// Deterministic chaos: dx/dt = σ(y−x), dy/dt = x(ρ−z)−y, dz/dt = xy−βz.
// The trajectory is precomputed ONCE, then replayed as a finite loop
// (draw → hold → clear → repeat) at a capped frame rate. Nothing grows
// without bound, so it stays cheap and the picture never gets cluttered.
// ---------------------------------------------------------------------

function initLorenz() {
    const canvas = document.getElementById('lorenz-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const SIGMA = 10, RHO = 28, BETA = 8 / 3;
    const DT = 0.006;
    const POINT_COUNT = 5000;    // long enough to fully trace the butterfly
    const DRAW_MS = 10000;       // duration of one full draw pass
    const HOLD_MS = 2000;        // pause at the end before restarting
    const FRAME_MS = 1000 / 30;  // capped at 30fps to stay light
    const COLOR_FROM = [70, 165, 201];  // teal
    const COLOR_TO = [236, 65, 89];     // red

    // Precompute the trajectory once; the animation only replays it.
    const path = new Array(POINT_COUNT + 1);
    {
        let x = 0.9, y = 0.8, z = 1.2;
        const deriv = (px, py, pz) => [
            SIGMA * (py - px),
            px * (RHO - pz) - py,
            px * py - BETA * pz
        ];
        for (let i = 0; i <= POINT_COUNT; i++) {
            path[i] = { x, y, z };
            const k1 = deriv(x, y, z);
            const k2 = deriv(x + DT / 2 * k1[0], y + DT / 2 * k1[1], z + DT / 2 * k1[2]);
            const k3 = deriv(x + DT / 2 * k2[0], y + DT / 2 * k2[1], z + DT / 2 * k2[2]);
            const k4 = deriv(x + DT * k3[0], y + DT * k3[1], z + DT * k3[2]);
            x += DT / 6 * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]);
            y += DT / 6 * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1]);
            z += DT / 6 * (k1[2] + 2 * k2[2] + 2 * k3[2] + k4[2]);
        }
    }

    let rafId = null;
    let running = true;
    let cursor = 0;              // segments already drawn in this pass
    let phase = 'draw';          // 'draw' -> 'hold' -> restart
    let phaseStart = performance.now();
    let lastFrame = 0;

    function restartPass() {
        cursor = 0;
        phase = 'draw';
        phaseStart = performance.now();
        const rect = canvas.getBoundingClientRect();
        ctx.clearRect(0, 0, rect.width, rect.height);
    }

    function resize() {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const rect = canvas.getBoundingClientRect();
        canvas.width = Math.max(1, Math.round(rect.width * dpr));
        canvas.height = Math.max(1, Math.round(rect.height * dpr));
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        restartPass();
    }

    // Fixed classic view (x horizontal, z vertical) with light perspective
    // depth from y. No rotation: every loop replays the exact same picture.
    function project(p, w, h) {
        const persp = 1 + p.y / 90;
        const scale = (h / 62) * persp;
        return {
            px: w / 2 + p.x * scale,
            py: h / 2 - (p.z - 25) * scale * 0.92
        };
    }

    function strokeSegment(i, w, h) {
        const a = project(path[i], w, h);
        const b = project(path[i + 1], w, h);
        const t = i / POINT_COUNT;
        const r = Math.round(COLOR_FROM[0] + (COLOR_TO[0] - COLOR_FROM[0]) * t);
        const g = Math.round(COLOR_FROM[1] + (COLOR_TO[1] - COLOR_FROM[1]) * t);
        const bl = Math.round(COLOR_FROM[2] + (COLOR_TO[2] - COLOR_FROM[2]) * t);
        ctx.beginPath();
        ctx.moveTo(a.px, a.py);
        ctx.lineTo(b.px, b.py);
        ctx.strokeStyle = `rgb(${r},${g},${bl})`;
        ctx.lineWidth = 1.3;
        ctx.globalAlpha = 0.65;
        ctx.stroke();
    }

    function frame(now) {
        if (!running) return;
        rafId = requestAnimationFrame(frame);

        if (now - lastFrame < FRAME_MS) return; // fps cap
        lastFrame = now;

        const rect = canvas.getBoundingClientRect();
        const w = rect.width, h = rect.height;
        if (w === 0 || h === 0) return;

        if (phase === 'draw') {
            const progress = Math.min((now - phaseStart) / DRAW_MS, 1);
            const target = Math.floor(progress * POINT_COUNT);
            for (let i = cursor; i < target; i++) strokeSegment(i, w, h);
            cursor = target;
            if (progress >= 1) {
                phase = 'hold';
                phaseStart = now;
            }
        } else if (phase === 'hold' && now - phaseStart >= HOLD_MS) {
            restartPass();
        }
        ctx.globalAlpha = 1;
    }

    function drawStatic() {
        // prefers-reduced-motion: render the full attractor once, no loop.
        const rect = canvas.getBoundingClientRect();
        for (let i = 0; i < POINT_COUNT; i++) strokeSegment(i, rect.width, rect.height);
        ctx.globalAlpha = 1;
    }

    resize();
    window.addEventListener('resize', () => {
        resize();
        if (reduceMotion) drawStatic();
    });

    // Pause the loop while the tab is hidden (saves battery).
    document.addEventListener('visibilitychange', () => {
        if (reduceMotion) return;
        if (document.hidden) {
            running = false;
            if (rafId) cancelAnimationFrame(rafId);
        } else if (!running) {
            running = true;
            lastFrame = 0;
            restartPass(); // restart cleanly rather than resuming mid-pass
            rafId = requestAnimationFrame(frame);
        }
    });

    if (reduceMotion) {
        drawStatic();
    } else {
        rafId = requestAnimationFrame(frame);
    }
}