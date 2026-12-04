// How each library component is drawn, per platform look. Grayscale wireframes: the shape,
// parts and proportions of the real control, not its colors. Inside a drawing 1em is one point
// (dp on Android, CSS px on the web), so sizes below are the platform's own numbers.
// Looks: ios (iPhone, iPad, iPhone Duo; iOS 26 and later), mac, md3 (Compose Material 3),
// mui (Material UI) and web (shadcn/ui, and the web when no kit is chosen).

const r1 = (n) => Math.round(n * 10) / 10;
const E = (n) => `${r1(n)}em`;
const css = (o) => o ? ` style="${Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== false)
  .map(([k, v]) => `${k}:${typeof v === 'number' ? E(v) : v}`).join(';')}"` : '';
const ENT = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ENT[c]);

/** A box. cls is one or more lk- classes; o is a style object in points. */
const x = (cls, o, inner = '') => `<i class="${cls}"${css(o)}>${inner}</i>`;
/** A run of text at a point size. */
// Spacing on a text run is in points too, not in its own font size.
const pts = (v) => typeof v === 'number' ? `calc(${r1(v)}*var(--wp))` : String(v).replace(/(-?\d+(?:\.\d+)?)em/g, 'calc($1*var(--wp))');
const t = (text, size, cls = '', o = {}) => `<span class="lk-t ${cls}"${css({ 'font-size': E(size), ...Object.fromEntries(Object.entries(o).map(([k, v]) => [k, pts(v)])) })}>${esc(text)}</span>`;
/** A gray line standing for text. */
const bar = (w, h = 6, cls = '') => x(`lk-bar ${cls}`, { width: typeof w === 'number' ? w : w, height: h });
const row = (inner, o = {}, cls = '') => x(`lk-row ${cls}`, o, inner);
const col = (inner, o = {}, cls = '') => x(`lk-col ${cls}`, o, inner);
const grow = (inner = '', o = {}) => x('lk-grow', o, inner);

const P = (d) => `<path d="${d}"/>`;
const C = (cx, cy, r) => `<circle cx="${cx}" cy="${cy}" r="${r}"/>`;
const D = (cx, cy, r = 1.6) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="currentColor" stroke="none"/>`;
const ICONS = {
  back: P('M15 5l-7 7 7 7'),
  arrow: P('M19 12H5M11 6l-6 6 6 6'),
  chevron: P('M9 5l7 7-7 7'),
  down: P('M6 9l6 6 6-6'),
  updown: P('M8 9.5l4-4 4 4M8 14.5l4 4 4-4'),
  left: P('M15 6l-6 6 6 6'),
  right: P('M9 6l6 6-6 6'),
  close: P('M6.5 6.5l11 11M17.5 6.5l-11 11'),
  check: P('M5 12.5l4.5 4.5L19 7.5'),
  plus: P('M12 5v14M5 12h14'),
  minus: P('M5 12h14'),
  more: D(5.5, 12) + D(12, 12) + D(18.5, 12),
  vmore: D(12, 5.5) + D(12, 12) + D(12, 18.5),
  menu: P('M4 7h16M4 12h16M4 17h16'),
  search: C(10.5, 10.5, 6) + P('M15 15l5 5'),
  mic: '<rect x="9" y="3.5" width="6" height="11" rx="3"/>' + P('M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3'),
  home: P('M4 11l8-7 8 7v8.5a.5.5 0 0 1-.5.5H15v-6H9v6H4.5a.5.5 0 0 1-.5-.5z'),
  star: P('M12 3.6l2.55 5.3 5.85.75-4.3 4.05 1.1 5.8L12 16.65 6.8 19.5l1.1-5.8-4.3-4.05 5.85-.75z'),
  person: C(12, 8, 3.8) + P('M4.8 20.4c1.1-3.9 3.8-5.9 7.2-5.9s6.1 2 7.2 5.9'),
  gear: C(12, 12, 3) + C(12, 12, 7) + P('M12 2.6v2.4M12 19v2.4M2.6 12h2.4M19 12h2.4'),
  share: P('M12 4v11M7.5 8.5L12 4l4.5 4.5M5.5 12v7.5h13V12'),
  trash: P('M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 12.5h9l1-12.5'),
  edit: P('M4.5 19.5l1-4.4L15.8 4.8a2.1 2.1 0 0 1 3 0l.4.4a2.1 2.1 0 0 1 0 3L8.9 18.5z'),
  heart: P('M12 19.5s-7.5-4.4-7.5-10A4 4 0 0 1 12 7a4 4 0 0 1 7.5 2.5c0 5.6-7.5 10-7.5 10z'),
  folder: P('M3.5 7.5V18a1 1 0 0 0 1 1h15a1 1 0 0 0 1-1V9a1 1 0 0 0-1-1H12l-2-2.5H4.5a1 1 0 0 0-1 1z'),
  inbox: P('M3.5 13.5L6.4 5.6h11.2l2.9 7.9v5.4a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1zM3.5 13.5h4.7l1.4 2.6h4.8l1.4-2.6h4.7'),
  calendar: '<rect x="4" y="5" width="16" height="15" rx="3"/>' + P('M4 10h16M8.5 3v3.5M15.5 3v3.5'),
  info: C(12, 12, 8.4) + P('M12 11v5.5') + D(12, 7.9, 1.2),
  bell: P('M6.4 16.4v-5.6a5.6 5.6 0 0 1 11.2 0v5.6l1.6 2H4.8zM10.2 21h3.6'),
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/>' + P('M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3'),
  filter: P('M4 6h16M7 12h10M10 18h4'),
  grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>',
  loader: P('M12 3a9 9 0 1 0 9 9'),
};
const ic = (name, size = 22, cls = '', weight = 1.9) => `<svg class="lk-ic ${cls}" style="width:${E(size)};height:${E(size)}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${weight}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] ?? ICONS.star}</svg>`;

// ------------------------------------------------------------------ shared pieces

const sectionIcons = ['home', 'star', 'person', 'gear'];
const sectionNames = ['Home', 'Saved', 'Profile', 'Settings'];

/** An iOS glass circle with a symbol, as toolbar buttons are drawn from iOS 26. */
const glass = (name, size = 44, cls = '') => x(`lk-glass lk-round ${cls}`, { width: size, height: size }, ic(name, size * .46, '', 2.1));
/** iOS grouped list section with rows. */
function iosGroup(rows, { width = '100%', inset = 0 } = {}) {
  return x('lk-ios-group', { width, 'margin-left': inset || undefined }, rows.map((r, i) =>
    x(`lk-ios-row${i ? ' lk-sep-top' : ''}`, { height: r.h ?? 44 }, r.html)).join(''));
}
const iosRow = (label, trail = '', lead = '') => `${lead}${t(label, 17, 'lk-grow')}${trail}`;
const iosChevron = () => ic('chevron', 14, 'lk-t3', 2.6);

/** Lines of placeholder content for a panel body. */
const lines = (widths, h = 7, gap = 10) => col(widths.map((w) => bar(w, h)).join(''), { gap });

// Calendar month: weekday letters and day numbers with one day selected.
function month({ cell = 40, size = 15, selected = 3, ring = false, lead = 1, days = 31, title = true } = {}) {
  const cells = [];
  for (let i = 0; i < lead; i += 1) cells.push(x('lk-day', { width: cell, height: cell }));
  for (let d = 1; d <= days; d += 1) {
    cells.push(x(`lk-day${d === selected ? (ring ? ' lk-day-ring' : ' lk-day-on') : ''}`, { width: cell, height: cell }, t(String(d), size)));
  }
  const heads = ['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d) => x('lk-day', { width: cell, height: cell * .7 }, t(d, size * .8, 'lk-t3'))).join('');
  return col(`${title ? '' : ''}${x('lk-cal', { width: cell * 7 }, heads + cells.join(''))}`, {});
}

// ------------------------------------------------------------------ the drawings

const D_ = {};

// ---------- navigation bar
D_['navigation-bar'] = {
  ios(p) {
    if (p.mode === 'vertical') return `${glass('back', 44)}${glass('share', 44)}${glass('more', 44)}`;
    if (p.mode === 'title') return t('Title', 28, 'lk-b');
    return `${glass('back', 44)}${grow(t('Title', 17, 'lk-b lk-center'))}${glass('more', 44)}`;
  },
  mac() {
    return `${row(ic('left', 17, 'lk-t2', 2.2) + ic('right', 17, 'lk-t3', 2.2), { gap: 10 })}${t('Title', 15, 'lk-b')}${grow()}${x('lk-mac-tb', {}, ic('share', 17) + ic('more', 17))}${x('lk-mac-search', { width: 177, height: 28 }, ic('search', 13, 'lk-t3') + t('Search', 13, 'lk-t3'))}`;
  },
  md3() {
    return `${ic('arrow', 24)}${grow(t('Title', 22))}${ic('search', 24)}${ic('vmore', 24)}`;
  },
  mui(p) {
    return `${ic('menu', 24)}${grow(t('Title', 20, 'lk-m'))}${p.w >= 600 ? ic('search', 24) : ''}${x('lk-round lk-avatar-inv', { width: 32, height: 32 })}`;
  },
  web(p) {
    const wide = p.w >= 768;
    return `${x('lk-logo', { width: 24, height: 24 })}${t('Acme', 15, 'lk-b')}${wide ? row(['Products', 'Pricing', 'Docs'].map((n, i) => t(n, 14, i ? 'lk-t2' : 'lk-m')).join(''), { gap: 24, 'margin-left': 24 }) : ''}${grow()}${wide ? x('lk-web-btn lk-outline', { height: 36, padding: '0 14em' }, t('Sign in', 14, 'lk-m')) : ''}${wide ? x('lk-web-btn lk-fill', { height: 36, padding: '0 14em' }, t('Get started', 14, 'lk-m')) : x('lk-web-icon', { width: 36, height: 36 }, ic('menu', 18))}`;
  },
};

// ---------- tab bar
function tabItems(n, draw) {
  return Array.from({ length: n }, (_, i) => draw(sectionIcons[i], sectionNames[i], i === 0)).join('');
}
D_['tab-bar'] = {
  ios(p) {
    if (p.mode === 'vertical') return tabItems(3, (name, label, on) => x(`lk-ios-vtab${on ? ' lk-on' : ''}`, { width: 56, height: 50 }, ic(name, 22, '', on ? 2.3 : 1.8)));
    if (p.mode === 'top') return tabItems(4, (name, label, on) => x(`lk-ios-ttab${on ? ' lk-on' : ''}`, { height: 36, padding: '0 16em' }, t(label, 15, on ? 'lk-b' : '')));
    return tabItems(4, (name, label, on) => x(`lk-ios-tab${on ? ' lk-on' : ''}`, {}, ic(name, 24, '', on ? 2.3 : 1.8) + t(label, 10, on ? 'lk-b' : 'lk-t2')));
  },
  mac() {
    return tabItems(3, (name, label, on) => x(`lk-mac-seg${on ? ' lk-on' : ''}`, { height: 22, padding: '0 12em' }, t(label, 13, on ? 'lk-m' : '')));
  },
  md3(p) {
    if (p.mode === 'rail') {
      return `${x('lk-md-railtop', {}, ic('menu', 24) + x('lk-md-fab', { width: 56, height: 56, 'border-radius': 16 }, ic('edit', 24)))}${tabItems(4, (name, label, on) => x('lk-md-railitem', {}, x(`lk-md-ind${on ? ' lk-on' : ''}`, { width: 56, height: 32 }, ic(name, 24, '', on ? 2.3 : 1.8)) + t(label, 12, on ? 'lk-b' : 'lk-t2')))}`;
    }
    return tabItems(4, (name, label, on) => x('lk-md-navitem', {}, x(`lk-md-ind${on ? ' lk-on' : ''}`, { width: 64, height: 32 }, ic(name, 24, '', on ? 2.3 : 1.8)) + t(label, 12, on ? 'lk-b' : 'lk-t2')));
  },
  mui(p) {
    if (p.mode === 'top') return tabItems(3, (name, label, on) => x(`lk-mui-tab${on ? ' lk-on' : ''}`, { height: 48, padding: '0 16em' }, t(label.toUpperCase(), 14, on ? 'lk-m' : 'lk-t2')));
    return tabItems(3, (name, label, on) => x('lk-mui-bnav', {}, ic(name, 24, on ? '' : 'lk-t2', on ? 2.3 : 1.8) + t(label, on ? 14 : 12, on ? 'lk-m' : 'lk-t2')));
  },
  web(p) {
    if (p.mode === 'top') return tabItems(4, (name, label, on) => x(`lk-web-navlink${on ? ' lk-on' : ''}`, { height: 32, padding: '0 12em' }, t(label, 14, on ? 'lk-m' : 'lk-t2')));
    return tabItems(4, (name, label, on) => x('lk-web-bnav', {}, ic(name, 22, on ? '' : 'lk-t3', on ? 2.2 : 1.8) + t(label, 11, on ? 'lk-m' : 'lk-t3')));
  },
};

// ---------- sidebar
function sideRows(n, draw) {
  return ['inbox', 'star', 'folder', 'person', 'gear'].slice(0, n).map((name, i) => draw(name, ['Inbox', 'Starred', 'Projects', 'Shared', 'Settings'][i], i === 0)).join('');
}
D_.sidebar = {
  ios(p) {
    if (p.mode === 'stack') {
      return `${row(t('Title', 34, 'lk-b'), { padding: '6em 0 10em' })}${iosGroup(['inbox', 'star', 'folder', 'person'].map((name, i) => ({ html: iosRow(['Inbox', 'Starred', 'Projects', 'Shared'][i], iosChevron(), x('lk-ios-sym', { width: 29, height: 29 }, ic(name, 17))) })))}`;
    }
    return `${t('Title', 28, 'lk-b', { padding: '0 0 8em 8em' })}${sideRows(5, (name, label, on) => x(`lk-ios-siderow${on ? ' lk-on' : ''}`, { height: 44 }, ic(name, 20) + t(label, 17)))}`;
  },
  mac() {
    return `${t('Favorites', 11, 'lk-b lk-t3', { padding: '0 0 2em 10em' })}${sideRows(5, (name, label, on) => x(`lk-mac-siderow${on ? ' lk-on' : ''}`, { height: 28 }, ic(name, 16) + t(label, 13)))}`;
  },
  md3() {
    return `${t('Mail', 14, 'lk-m lk-t2', { padding: '0 16em 10em' })}${sideRows(5, (name, label, on) => x(`lk-md-drawerrow${on ? ' lk-on' : ''}`, { height: 56 }, ic(name, 24) + t(label, 14, 'lk-m lk-grow') + (on ? t('24', 14, 'lk-m') : '')))}`;
  },
  mui() {
    return `${x('lk-mui-drawerhead', { height: 64 })}${sideRows(5, (name, label) => x('lk-mui-listrow', { height: 48 }, ic(name, 24, 'lk-t2') + t(label, 16)))}`;
  },
  web() {
    return `${row(x('lk-logo', { width: 32, height: 32, 'border-radius': 8 }) + col(t('Acme Inc', 14, 'lk-m') + t('Enterprise', 12, 'lk-t2'), { gap: 2 }), { gap: 8, padding: '8em' })}${t('Platform', 12, 'lk-m lk-t2', { padding: '8em 8em 4em' })}${sideRows(5, (name, label, on) => x(`lk-web-siderow${on ? ' lk-on' : ''}`, { height: 32 }, ic(name, 16) + t(label, 14)))}`;
  },
};

// ---------- in-screen tabs
D_.tabs = {
  ios: () => D_['segmented-control'].ios(),
  md3: () => ['Overview', 'Details', 'Reviews'].map((label, i) => x(`lk-md-tab${i ? '' : ' lk-on'}`, { height: 48 }, t(label, 14, i ? 'lk-m lk-t2' : 'lk-m'))).join(''),
  mui: () => ['Item one', 'Item two', 'Item three'].map((label, i) => x(`lk-mui-tab${i ? '' : ' lk-on'}`, { height: 48, padding: '0 16em' }, t(label.toUpperCase(), 14, i ? 'lk-m lk-t2' : 'lk-m'))).join(''),
  web: () => ['Account', 'Password', 'Team'].map((label, i) => x(`lk-web-tab${i ? '' : ' lk-on'}`, { height: 29, padding: '0 12em' }, t(label, 14, i ? 'lk-m lk-t2' : 'lk-m'))).join(''),
};

// ---------- bottom toolbar
D_.toolbar = {
  ios(p) {
    if (p.mode === 'vertical') return `${glass('share', 44)}${glass('heart', 44)}${glass('trash', 44)}`;
    return `${x('lk-glass lk-capsule lk-ios-tbgroup', { height: 48 }, ic('share', 21) + ic('heart', 21) + ic('copy', 21))}${grow()}${glass('plus', 48, 'lk-glass-on')}`;
  },
  mac: () => x('lk-mac-tbgroup', { height: 28 }, ['share', 'heart', 'trash'].map((n) => x('lk-mac-tbbtn', { width: 36, height: 28 }, ic(n, 16))).join('')),
  md3(p) {
    if (p.mode === 'floating') return x('lk-md-ftb', { height: 64 }, ic('share', 24) + ic('heart', 24) + ic('copy', 24) + ic('trash', 24));
    return `${row(ic('share', 24) + ic('heart', 24) + ic('copy', 24) + ic('trash', 24), { gap: 24, padding: '0 0 0 4em' })}${grow()}${x('lk-md-fab', { width: 56, height: 56, 'border-radius': 16 }, ic('plus', 24))}`;
  },
  mui: () => `${ic('menu', 24)}${grow()}${ic('search', 24)}${ic('vmore', 24)}`,
  web: () => `${['share', 'heart', 'copy', 'trash'].map((n) => x('lk-web-icon lk-ghost', { width: 36, height: 36 }, ic(n, 18))).join('')}`,
};

// ---------- search
D_.search = {
  ios(p) {
    const field = x('lk-glass lk-capsule lk-ios-search', { height: p.mode === 'top-trailing' ? 44 : 48 }, ic('search', 18, 'lk-t2', 2.3) + t('Search', 17, 'lk-t2 lk-grow') + (p.mode === 'top-trailing' ? '' : ic('mic', 18, 'lk-t2', 2.1)));
    return field;
  },
  mac: () => x('lk-mac-search', { width: '100%', height: 28 }, ic('search', 13, 'lk-t3') + t('Search', 13, 'lk-t3')),
  md3: () => x('lk-md-search', { height: 56 }, ic('menu', 24) + t('Search messages', 16, 'lk-t2 lk-grow') + x('lk-round lk-avatar', { width: 30, height: 30 })),
  mui: () => x('lk-mui-outlined', { height: 40, width: '100%' }, ic('search', 20, 'lk-t2') + t('Search…', 16, 'lk-t3')),
  web: (p) => x('lk-web-input lk-web-search', { height: 36, width: p.w >= 600 ? 260 : '100%' }, ic('search', 16, 'lk-t2') + t('Search documentation…', 14, 'lk-t2 lk-grow') + x('lk-kbd', {}, t('⌘K', 11, 'lk-m lk-t2'))),
};

// ---------- breadcrumbs and pagination (web patterns)
D_.breadcrumbs = {
  md3: () => D_.breadcrumbs.mui(),
  ios: () => D_.breadcrumbs.web(),
  mui: () => ['Home', 'Projects', 'Habit tracker'].map((n, i, a) => t(n, 16, i === a.length - 1 ? '' : 'lk-t2 lk-u') + (i < a.length - 1 ? t('/', 16, 'lk-t3') : '')).join(''),
  web: () => ['Home', 'Components', 'Breadcrumb'].map((n, i, a) => t(n, 14, i === a.length - 1 ? '' : 'lk-t2') + (i < a.length - 1 ? ic('chevron', 14, 'lk-t3', 2) : '')).join(''),
};
D_.pagination = {
  md3: () => D_.pagination.mui(),
  ios: () => D_.pagination.web(),
  mui: () => [ic('left', 18, 'lk-t3'), ...['1', '2', '3', '4', '…', '10'].map((n, i) => x(`lk-mui-page${i === 0 ? ' lk-on' : ''}`, { width: 32, height: 32 }, t(n, 14))), ic('right', 18)].join(''),
  web: () => [row(ic('left', 16) + t('Previous', 14, 'lk-m'), { gap: 4, padding: '0 10em' }), ...['1', '2', '3'].map((n, i) => x(`lk-web-page${i === 1 ? ' lk-on' : ''}`, { width: 36, height: 36 }, t(n, 14, 'lk-m'))), t('…', 14, 'lk-t2', { padding: '0 6em' }), row(t('Next', 14, 'lk-m') + ic('right', 16), { gap: 4, padding: '0 10em' })].join(''),
};

// ---------- sheets
function iosSheetHeader(p, title) {
  if (p.barControls) return row(t(title, 17, 'lk-b'), { height: 44, padding: '0 4em' });
  return row(`${glass('close', 44)}${grow(t(title, 17, 'lk-b lk-center'))}${glass('check', 44, 'lk-glass-on')}`, { height: 44 });
}
function iosSheetBody() {
  return iosGroup([
    { html: iosRow('Name', t('Value', 17, 'lk-t2')) },
    { html: iosRow('Repeat', t('Never', 17, 'lk-t2') + iosChevron()) },
    { html: iosRow('Reminder', switchIos(true)) },
  ]);
}
const switchIos = (on) => x(`lk-ios-switch${on ? ' lk-on' : ''}`, { width: 63, height: 28 }, x('lk-ios-thumb', { width: 38, height: 24 }));

D_['bottom-sheet'] = {
  ios(p) {
    const grabber = ['bottom', 'book', 'seated'].includes(p.mode) && !p.barControls ? '' : '';
    return `${grabber}${iosSheetHeader(p, 'Title')}${iosSheetBody()}`;
  },
  mac() {
    return `${t('Title', 15, 'lk-b')}${lines([260, 200])}${x('lk-mac-field', { height: 22, width: '100%' })}${row(grow() + x('lk-mac-btn', { height: 24, padding: '0 14em' }, t('Cancel', 13)) + x('lk-mac-btn lk-fill', { height: 24, padding: '0 14em' }, t('Save', 13)), { gap: 8, 'margin-top': 'auto' })}`;
  },
  md3() {
    return `${x('lk-md-handle', { width: 32, height: 4 })}${col(['share', 'copy', 'edit', 'trash'].map((n, i) => row(ic(n, 24, 'lk-t2') + t(['Share', 'Copy link', 'Edit', 'Delete'][i], 16), { height: 56, gap: 16 })).join(''), {})}`;
  },
  mui() {
    return col(['inbox', 'star', 'folder', 'person'].map((n, i) => row(ic(n, 24, 'lk-t2') + t(['Inbox', 'Starred', 'Send email', 'Drafts'][i], 16), { height: 48, gap: 32, padding: '0 16em' })).join(''), { padding: '8em 0' });
  },
  web() {
    return `${x('lk-web-handle', { width: 100, height: 8 })}${col(`${t('Move goal', 18, 'lk-sb lk-center')}${t('Set your daily activity goal.', 14, 'lk-t2 lk-center')}${row(x('lk-web-icon lk-outline lk-round', { width: 32, height: 32 }, ic('minus', 16)) + col(t('350', 56, 'lk-b lk-center lk-tight') + t('CALORIES/DAY', 11, 'lk-t2 lk-center'), {}) + x('lk-web-icon lk-outline lk-round', { width: 32, height: 32 }, ic('plus', 16)), { 'justify-content': 'center', gap: 24, padding: '12em 0' })}${x('lk-web-btn lk-fill lk-wide', { height: 36 }, t('Submit', 14, 'lk-m'))}${x('lk-web-btn lk-outline lk-wide', { height: 36 }, t('Cancel', 14, 'lk-m'))}`, { gap: 8, width: '100%', 'max-width': 384, margin: '0 auto' })}`;
  },
};

D_['side-panel'] = {
  ios(p) {
    if (['bottom', 'cover', 'centered', 'book', 'seated'].includes(p.mode)) return D_['bottom-sheet'].ios(p);
    return `${row(t('Inspector', 17, 'lk-b') + grow() + glass('close', 36), { height: 44 })}${iosGroup([
      { html: iosRow('Size', t('Medium', 17, 'lk-t2')) },
      { html: iosRow('Color', x('lk-round lk-swatch', { width: 22, height: 22 })) },
      { html: iosRow('Locked', switchIos(false)) },
    ])}${t('Details', 13, 'lk-t2', { padding: '8em 16em 0' })}${iosGroup([{ html: iosRow('Created', t('Today', 17, 'lk-t2')) }, { html: iosRow('Owner', t('You', 17, 'lk-t2')) }])}`;
  },
  mac() {
    return `${t('Inspector', 13, 'lk-b')}${col(['Size', 'Color', 'Owner'].map((n) => row(t(n, 13, 'lk-t2') + grow() + x('lk-mac-field', { width: 110, height: 22 }), { height: 30 })).join(''), {})}`;
  },
  md3(p) {
    return `${row(t('Title', 22) + grow() + ic('close', 24), { height: 48 })}${lines(['92%', '80%', '86%', '60%'])}${grow()}${row(x('lk-md-btn lk-fill', { height: 40 }, t('Save', 14, 'lk-m')) + x('lk-md-btn lk-outline', { height: 40 }, t('Cancel', 14, 'lk-m')), { gap: 8 })}`;
  },
  mui() {
    return col(['inbox', 'star', 'folder', 'person', 'gear'].map((n, i) => row(ic(n, 24, 'lk-t2') + t(['Inbox', 'Starred', 'Send email', 'Drafts', 'All mail'][i], 16), { height: 48, gap: 32, padding: '0 16em' })).join(''), { padding: '8em 0' });
  },
  web() {
    return `${x('lk-web-x', {}, ic('close', 16, 'lk-t2'))}${col(t('Edit profile', 18, 'lk-sb') + t('Make changes to your profile here.', 14, 'lk-t2'), { gap: 6 })}${col(['Name', 'Username'].map((n) => col(t(n, 14, 'lk-m') + x('lk-web-input', { height: 36, width: '100%' }), { gap: 8 })).join(''), { gap: 16, padding: '16em 0' })}${grow()}${x('lk-web-btn lk-fill lk-wide', { height: 36 }, t('Save changes', 14, 'lk-m'))}${x('lk-web-btn lk-outline lk-wide', { height: 36 }, t('Close', 14, 'lk-m'))}`;
  },
};

// ---------- dialog
D_.dialog = {
  ios: () => `${t('Delete this item?', 17, 'lk-b')}${t('This cannot be undone.', 15, 'lk-t2')}${row(x('lk-ios-abtn', { height: 48 }, t('Cancel', 17, 'lk-m')) + x('lk-ios-abtn', { height: 48 }, t('Delete', 17, 'lk-b')), { gap: 10, 'margin-top': 10 })}`,
  mac: () => `${x('lk-mac-appicon', { width: 64, height: 64 })}${t('Delete this item?', 13, 'lk-b lk-center')}${t('This cannot be undone.', 11, 'lk-t2 lk-center')}${row(x('lk-mac-btn lk-grow', { height: 24 }, t('Cancel', 13)) + x('lk-mac-btn lk-fill lk-grow', { height: 24 }, t('Delete', 13)), { gap: 8, 'margin-top': 6, width: '100%' })}`,
  md3: () => `${t('Discard draft?', 24)}${lines(['100%', '70%'], 7, 9)}${row(grow() + t('Cancel', 14, 'lk-m lk-u0') + t('Discard', 14, 'lk-m'), { gap: 24, 'margin-top': 12 })}`,
  mui: () => `${t("Use location service?", 20, 'lk-m')}${lines(['100%', '86%', '40%'], 7, 9)}${row(grow() + t('DISAGREE', 14, 'lk-m') + t('AGREE', 14, 'lk-m'), { gap: 24, 'margin-top': 8 })}`,
  web(p) {
    const stack = p.w < 640;
    const buttons = stack
      ? col(x('lk-web-btn lk-fill lk-wide', { height: 36 }, t('Continue', 14, 'lk-m')) + x('lk-web-btn lk-outline lk-wide', { height: 36 }, t('Cancel', 14, 'lk-m')), { gap: 8, 'margin-top': 8 })
      : row(grow() + x('lk-web-btn lk-outline', { height: 36, padding: '0 16em' }, t('Cancel', 14, 'lk-m')) + x('lk-web-btn lk-fill', { height: 36, padding: '0 16em' }, t('Continue', 14, 'lk-m')), { gap: 8, 'margin-top': 8 });
    return `${t('Are you absolutely sure?', 18, `lk-sb${stack ? ' lk-center' : ''}`)}${t('This action cannot be undone.', 14, `lk-t2${stack ? ' lk-center' : ''}`)}${buttons}`;
  },
};

// ---------- action choices
function menuRows(rows, size = 17, h = 44, cls = 'lk-menurow') {
  return rows.map(([label, name, strong]) => x(`${cls}${strong ? ' lk-strong' : ''}`, { height: h }, t(label, size, strong ? 'lk-b lk-grow' : 'lk-grow') + (name ? ic(name, size + 2) : ''))).join('');
}
D_.confirmation = {
  ios: () => `${t('Delete “Trip photos”?', 13, 'lk-t2 lk-center', { padding: '4em 8em 8em' })}${menuRows([['Delete', 'trash', true], ['Archive', 'inbox'], ['Duplicate', 'copy']])}`,
  mac: () => D_.confirmation.ios(),
  md3: () => D_['bottom-sheet'].md3(),
  mui: () => D_.menu.mui(),
  web: () => D_.menu.web(),
};

// ---------- popover and menu
D_.popover = {
  ios(p) {
    if (['bottom', 'cover', 'centered', 'book', 'seated'].includes(p.mode)) return D_['bottom-sheet'].ios(p);
    return `${t('Details', 17, 'lk-b')}${lines(['92%', '76%', '84%'])}${iosGroup([{ html: iosRow('Show more', switchIos(true)) }])}`;
  },
  mac: () => `${t('Details', 13, 'lk-b')}${lines(['92%', '76%', '60%'])}`,
  md3: () => `${t('Details', 16, 'lk-m')}${lines(['92%', '76%', '60%'])}`,
  mui: () => t('The content of the Popover.', 16, '', { padding: '16em' }),
  web: () => `${t('Dimensions', 14, 'lk-m')}${t('Set the dimensions for the layer.', 14, 'lk-t2')}${col(['Width', 'Height'].map((n, i) => row(t(n, 14, 'lk-grow') + x('lk-web-input', { height: 32, width: 150 }, t(i ? '25px' : '100%', 14)), {})).join(''), { gap: 8, 'margin-top': 6 })}`,
};
D_.menu = {
  ios: () => menuRows([['Copy', 'copy'], ['Share', 'share'], ['Rename', 'edit'], ['Delete', 'trash', true]]),
  mac: () => menuRows([['Copy', ''], ['Share…', ''], ['Rename', ''], ['Delete', '']], 13, 22, 'lk-macmenurow'),
  md3: () => ['edit', 'copy', 'share', 'trash'].map((n, i) => row(ic(n, 24, 'lk-t2') + t(['Edit', 'Copy', 'Share', 'Delete'][i], 14), { height: 48, gap: 12, padding: '0 12em' })).join(''),
  mui: () => ['Profile', 'My account', 'Logout'].map((n) => row(t(n, 16), { height: 36, padding: '0 16em' })).join(''),
  web: () => `${t('My Account', 14, 'lk-m', { padding: '6em 8em' })}${x('lk-web-sep')}${['Profile', 'Billing', 'Settings'].map((n, i) => row(t(n, 14, 'lk-grow') + t(['⇧⌘P', '⌘B', '⌘S'][i], 12, 'lk-t3'), { height: 32, padding: '0 8em' })).join('')}${x('lk-web-sep')}${row(t('Log out', 14), { height: 32, padding: '0 8em' })}`,
};

// ---------- toast
D_.toast = {
  ios: () => `${ic('check', 18, '', 2.4)}${t('Saved to Photos', 15, 'lk-m')}`,
  mac: () => D_.toast.ios(),
  md3: () => `${t('Message archived', 14, 'lk-grow')}${t('Undo', 14, 'lk-m')}`,
  mui: () => `${t('Note archived', 14, 'lk-grow')}${t('UNDO', 14, 'lk-m')}`,
  web: () => `${col(t('Event has been created', 13, 'lk-m') + t('Sunday, December 3 at 9:00 AM', 13, 'lk-t2'), { gap: 2, 'flex-grow': 1, 'min-width': 0 })}${x('lk-web-btn lk-fill', { height: 24, padding: '0 8em' }, t('Undo', 12, 'lk-m'))}`,
};

// ---------- tooltip: drawn as its trigger with the tip beside it
D_.tooltip = {
  ios: () => `${x('lk-tip lk-tip-ios', {}, t('Add to favorites', 13))}${glass('heart', 44)}`,
  mac: () => `${x('lk-mac-tbbtn', { width: 32, height: 28 }, ic('heart', 17))}${x('lk-tip lk-tip-mac', {}, t('Add to favorites', 11))}`,
  md3: () => `${x('lk-tip lk-tip-md', {}, t('Add to favorites', 12))}${x('lk-md-iconbtn', { width: 40, height: 40 }, ic('heart', 24))}`,
  mui: () => `${x('lk-md-iconbtn', { width: 40, height: 40 }, ic('trash', 24))}${x('lk-tip lk-tip-mui', {}, t('Delete', 11, 'lk-m'))}`,
  web: () => `${x('lk-tip lk-tip-web', {}, t('Add to library', 12))}${x('lk-web-btn lk-outline', { height: 36, padding: '0 14em' }, t('Hover', 14, 'lk-m'))}`,
};

// ---------- actions
D_.button = {
  ios: () => x('lk-ios-btn', { height: 50, padding: '0 28em' }, t('Continue', 17, 'lk-sb')),
  mac: () => x('lk-mac-btn lk-fill', { height: 24, padding: '0 16em' }, t('Continue', 13)),
  md3: () => x('lk-md-btn lk-fill', { height: 40 }, t('Continue', 14, 'lk-m')),
  mui: () => x('lk-mui-btn', { height: 36, padding: '0 16em' }, t('CONTINUE', 14, 'lk-m lk-wide-t')),
  web: () => x('lk-web-btn lk-fill', { height: 36, padding: '0 16em' }, t('Continue', 14, 'lk-m')),
};
D_['icon-button'] = {
  ios: () => `${glass('heart', 44)}${glass('share', 44)}${glass('plus', 44, 'lk-glass-on')}`,
  mac: () => `${x('lk-mac-tbbtn', { width: 32, height: 28 }, ic('heart', 17))}${x('lk-mac-tbbtn', { width: 32, height: 28 }, ic('share', 17))}`,
  md3: () => `${x('lk-md-iconbtn', { width: 40, height: 40 }, ic('heart', 24))}${x('lk-md-iconbtn lk-tonal', { width: 40, height: 40 }, ic('share', 24))}${x('lk-md-iconbtn lk-fill', { width: 40, height: 40 }, ic('plus', 24))}`,
  mui: () => `${x('lk-md-iconbtn', { width: 40, height: 40 }, ic('trash', 24, 'lk-t2'))}${x('lk-md-iconbtn', { width: 40, height: 40 }, ic('heart', 24, 'lk-t2'))}`,
  web: () => `${x('lk-web-icon lk-outline', { width: 36, height: 36 }, ic('heart', 16))}${x('lk-web-icon lk-outline', { width: 36, height: 36 }, ic('share', 16))}${x('lk-web-icon lk-fill', { width: 36, height: 36 }, ic('plus', 16))}`,
};
D_.fab = {
  ios: () => glass('plus', 56, 'lk-glass-on'),
  mac: () => glass('plus', 44, 'lk-glass-on'),
  md3: () => ic('edit', 24),
  mui: () => ic('plus', 24),
  web: () => ic('plus', 24),
};
D_.chip = {
  ios: () => ['All', 'Unread', 'Flagged'].map((n, i) => x(`lk-ios-chip${i ? '' : ' lk-on'}`, { height: 34, padding: '0 14em' }, t(n, 15, 'lk-m'))).join(''),
  mac: () => D_.chip.ios(),
  md3: () => ['Running', 'Walking', 'Cycling'].map((n, i) => x(`lk-md-chip${i ? '' : ' lk-on'}`, { height: 32 }, (i ? '' : ic('check', 18, '', 2.2)) + t(n, 14, 'lk-m'))).join(''),
  mui: () => ['Clickable', 'Deletable', 'Outlined'].map((n, i) => x(`lk-mui-chip${i === 2 ? ' lk-outline' : ''}`, { height: 32 }, t(n, 13) + (i === 1 ? x('lk-mui-chipx lk-round', { width: 16, height: 16 }, ic('close', 10, '', 3)) : ''))).join(''),
  web: () => ['Bold', 'Italic', 'Underline'].map((n, i) => x(`lk-web-toggle${i ? '' : ' lk-on'}`, { height: 36, padding: '0 10em' }, t(n, 14, 'lk-m'))).join(''),
};

// ---------- inputs
D_['text-field'] = {
  ios: () => iosGroup([{ html: t('Name', 17, 'lk-t3') }]),
  mac: () => row(t('Name:', 13) + x('lk-mac-field', { height: 22, width: 200 }), { gap: 8 }),
  md3: () => x('lk-md-filled', { height: 56 }, col(t('Label', 12, 'lk-t2') + t('Input text', 16), { gap: 2 })),
  mui: () => x('lk-mui-outlined lk-notched', { height: 56 }, x('lk-mui-notch', {}, t('Name', 12, 'lk-t2')) + t('Ada Lovelace', 16)),
  web: () => col(t('Email', 14, 'lk-m') + x('lk-web-input', { height: 36, width: '100%' }, t('m@example.com', 14, 'lk-t3')), { gap: 8 }),
};
D_['text-area'] = {
  ios: () => iosGroup([{ h: 120, html: col(t('Notes', 17, 'lk-t3'), { 'align-self': 'start', 'padding-top': 11 }) }]),
  mac: () => x('lk-mac-field', { height: 96, width: '100%' }),
  md3: () => x('lk-md-filled lk-top', { height: 120 }, col(t('Message', 12, 'lk-t2') + t('Type something…', 16, 'lk-t3'), { gap: 2 })),
  mui: () => x('lk-mui-outlined lk-notched lk-top', { height: 112 }, x('lk-mui-notch', {}, t('Multiline', 12, 'lk-t2')) + t('Default value', 16)),
  web: () => x('lk-web-input lk-top', { height: 64, width: '100%' }, t('Type your message here.', 14, 'lk-t3')),
};
const muiSwitch = (on) => x(`lk-mui-switch${on ? ' lk-on' : ''}`, { width: 34, height: 14 }, x('lk-mui-thumb lk-round', { width: 20, height: 20 }));
D_.switch = {
  ios: () => iosGroup([{ html: iosRow('Wi-Fi', switchIos(true)) }, { html: iosRow('Bluetooth', switchIos(false)) }]),
  mac: () => row(t('Show preview', 13, 'lk-grow') + x('lk-mac-switch lk-on', { width: 32, height: 18 }, x('lk-round lk-mac-knob', { width: 16, height: 16 })), { width: 240 }),
  md3: () => col([true, false].map((on, i) => row(t(i ? 'Dark theme' : 'Wi-Fi', 16, 'lk-grow') + x(`lk-md-switch${on ? ' lk-on' : ''}`, { width: 52, height: 32 }, x('lk-md-thumb lk-round', { width: on ? 24 : 16, height: on ? 24 : 16 }, on ? ic('check', 16, '', 2.6) : '')), { height: 56 })).join(''), {}),
  mui: () => row(muiSwitch(true) + t('Label', 16), { gap: 12, height: 38 }),
  web: () => row(x('lk-web-switch lk-on', { width: 32, height: 18 }, x('lk-round lk-web-knob', { width: 16, height: 16 })) + t('Airplane Mode', 14, 'lk-m'), { gap: 8, height: 24 }),
};
D_.checkbox = {
  ios: () => iosGroup(['Milk', 'Eggs', 'Bread'].map((n, i) => ({ html: x(`lk-ios-select lk-round${i === 1 ? '' : ' lk-on'}`, { width: 22, height: 22 }, i === 1 ? '' : ic('check', 14, '', 3)) + t(n, 17, 'lk-grow') }))),
  mac: () => col(['Show hidden files', 'Open in new window'].map((n, i) => row(x(`lk-mac-check${i ? '' : ' lk-on'}`, { width: 14, height: 14 }, i ? '' : ic('check', 11, '', 3)) + t(n, 13), { gap: 6, height: 20 })).join(''), {}),
  md3: () => col(['Notifications', 'Updates'].map((n, i) => row(x('lk-md-touch', { width: 40, height: 40 }, x(`lk-md-check${i ? '' : ' lk-on'}`, { width: 18, height: 18 }, i ? '' : ic('check', 14, '', 3))) + t(n, 16), { gap: 8, height: 48 })).join(''), {}),
  mui: () => col(['Label', 'Required'].map((n, i) => row(x('lk-md-touch', { width: 42, height: 42 }, x(`lk-md-check${i ? '' : ' lk-on'}`, { width: 18, height: 18 }, i ? '' : ic('check', 14, '', 3))) + t(n, 16), { gap: 0, height: 42 })).join(''), {}),
  web: () => row(x('lk-web-check lk-on', { width: 16, height: 16 }, ic('check', 12, '', 3)) + t('Accept terms and conditions', 14, 'lk-m'), { gap: 8, height: 24 }),
};
D_['radio-group'] = {
  ios: () => iosGroup(['Small', 'Medium', 'Large'].map((n, i) => ({ html: t(n, 17, 'lk-grow') + (i === 1 ? ic('check', 18, 'lk-b', 2.6) : '') }))),
  mac: () => col(['Small', 'Medium', 'Large'].map((n, i) => row(x(`lk-mac-radio lk-round${i === 1 ? ' lk-on' : ''}`, { width: 14, height: 14 }) + t(n, 13), { gap: 6, height: 20 })).join(''), {}),
  md3: () => col(['Small', 'Medium', 'Large'].map((n, i) => row(x('lk-md-touch', { width: 40, height: 40 }, x(`lk-md-radio lk-round${i === 1 ? ' lk-on' : ''}`, { width: 20, height: 20 })) + t(n, 16), { gap: 8, height: 48 })).join(''), {}),
  mui: () => col(t('Gender', 12, 'lk-t2') + ['Female', 'Male', 'Other'].map((n, i) => row(x('lk-md-touch', { width: 42, height: 42 }, x(`lk-md-radio lk-round${i ? '' : ' lk-on'}`, { width: 20, height: 20 })) + t(n, 16), { height: 42 })).join(''), {}),
  web: () => col(['Default', 'Comfortable', 'Compact'].map((n, i) => row(x(`lk-web-radio lk-round${i === 1 ? ' lk-on' : ''}`, { width: 16, height: 16 }) + t(n, 14, 'lk-m'), { gap: 12, height: 24 })).join(''), { gap: 8 }),
};
D_.slider = {
  ios: () => row(ic('minus', 16, 'lk-t3') + x('lk-ios-slider', { height: 6 }, x('lk-fillpart', { width: '45%' }) + x('lk-ios-knob', { width: 38, height: 24, left: '45%' })) + ic('plus', 16, 'lk-t3'), { gap: 12, height: 44, width: '100%' }),
  mac: () => x('lk-mac-slider', { height: 4, width: '100%' }, x('lk-fillpart', { width: '45%' }) + x('lk-round lk-mac-knob', { width: 20, height: 20, left: '45%' })),
  md3: () => x('lk-md-slider', { height: 44, width: '100%' }, x('lk-md-strack lk-on', { width: '45%', height: 16 }) + x('lk-md-handle-bar', { width: 4, height: 44 }) + x('lk-md-strack', { height: 16 }, x('lk-md-stop lk-round', { width: 4, height: 4 }))),
  mui: () => x('lk-mui-slider', { height: 4, width: '100%' }, x('lk-fillpart', { width: '30%' }) + x('lk-round lk-mui-sknob', { width: 20, height: 20, left: '30%' })),
  web: () => x('lk-web-slider', { height: 6, width: '100%' }, x('lk-fillpart', { width: '50%' }) + x('lk-round lk-web-sknob', { width: 16, height: 16, left: '50%' })),
};
D_.stepper = {
  ios: () => iosGroup([{ html: iosRow('Guests: 2', x('lk-ios-stepper', { width: 94, height: 32 }, ic('minus', 18, '', 2.2) + x('lk-vsep', { height: 18 }) + ic('plus', 18, '', 2.2))) }]),
  mac: () => row(t('Copies:', 13) + x('lk-mac-field', { width: 48, height: 22 }, t('2', 13)) + x('lk-mac-stepper', { width: 13, height: 22 }), { gap: 6 }),
  md3: () => row(x('lk-md-iconbtn lk-outline', { width: 40, height: 40 }, ic('minus', 20)) + t('2', 22) + x('lk-md-iconbtn lk-outline', { width: 40, height: 40 }, ic('plus', 20)), { gap: 16 }),
  mui: () => row(x('lk-mui-outlined', { height: 40, width: 120 }, t('2', 16, 'lk-grow')) + x('lk-md-iconbtn', { width: 40, height: 40 }, ic('minus', 20, 'lk-t2')) + x('lk-md-iconbtn', { width: 40, height: 40 }, ic('plus', 20, 'lk-t2')), { gap: 4 }),
  web: () => x('lk-web-input lk-web-number', { height: 36, width: 132 }, x('lk-web-numbtn', { width: 36, height: '100%' }, ic('minus', 14)) + t('2', 14, 'lk-grow lk-center') + x('lk-web-numbtn', { width: 36, height: '100%' }, ic('plus', 14))),
};
D_.picker = {
  ios: () => iosGroup([{ html: iosRow('Sort by', t('Date', 17, 'lk-t2') + ic('updown', 15, 'lk-t2', 2.4)) }]),
  mac: () => row(t('Sort by:', 13) + x('lk-mac-popup', { height: 22, width: 140 }, t('Date', 13, 'lk-grow') + x('lk-mac-popupcap', { width: 16, height: 16 }, ic('updown', 12, '', 2.6))), { gap: 8 }),
  md3: () => x('lk-md-filled', { height: 56 }, col(t('Sort by', 12, 'lk-t2') + t('Date', 16), { gap: 2, 'flex-grow': 1 }) + x('lk-tri', {})),
  mui: () => x('lk-mui-outlined lk-notched', { height: 56 }, x('lk-mui-notch', {}, t('Age', 12, 'lk-t2')) + t('Twenty', 16, 'lk-grow') + x('lk-tri', {})),
  web: () => x('lk-web-input', { height: 36, width: 180 }, t('Select a fruit', 14, 'lk-t3 lk-grow') + ic('down', 16, 'lk-t2')),
};
D_['segmented-control'] = {
  ios: () => x('lk-ios-seg', { height: 32, width: '100%' }, ['Day', 'Week', 'Month'].map((n, i) => x(`lk-ios-segi${i ? '' : ' lk-on'}`, {}, t(n, 14, 'lk-m'))).join('')),
  mac: () => x('lk-mac-segs', { height: 22 }, ['Day', 'Week', 'Month'].map((n, i) => x(`lk-mac-seg${i ? '' : ' lk-on'}`, { height: 22, padding: '0 12em' }, t(n, 13))).join('')),
  md3: () => x('lk-md-seg', { height: 40, width: '100%' }, ['Day', 'Week', 'Month'].map((n, i) => x(`lk-md-segi${i ? '' : ' lk-on'}`, {}, (i ? '' : ic('check', 18, '', 2.2)) + t(n, 14, 'lk-m'))).join('')),
  mui: () => x('lk-mui-seg', { height: 40 }, ['Left', 'Center', 'Right'].map((n, i) => x(`lk-mui-segi${i ? '' : ' lk-on'}`, { padding: '0 14em' }, t(n.toUpperCase(), 13, 'lk-m'))).join('')),
  web: () => x('lk-web-seg', { height: 36 }, ['Bold', 'Italic', 'Underline'].map((n, i) => x(`lk-web-segi${i ? '' : ' lk-on'}`, { padding: '0 12em' }, t(n, 14, 'lk-m'))).join('')),
};
D_['date-picker'] = {
  ios: () => x('lk-ios-group lk-pad', { width: '100%' }, row(t('December 2026', 17, 'lk-b') + ic('chevron', 14, '', 2.6) + grow() + ic('left', 20, '', 2.4) + ic('right', 20, '', 2.4), { gap: 6, height: 40 }) + month({ cell: 40, size: 18, selected: 3, lead: 2 })),
  mac: () => x('lk-mac-field', { height: 22, width: 120 }, t('12/3/2026', 13)),
  md3: () => col(x('lk-md-outlined', { height: 56, width: 280 }, col(t('Date', 12, 'lk-t2') + t('12/03/2026', 16), { gap: 2, 'flex-grow': 1 }) + ic('calendar', 24, 'lk-t2')) + x('lk-md-docked', { width: 360 }, row(t('Dec', 14, 'lk-m') + ic('down', 16) + grow() + t('2026', 14, 'lk-m') + ic('down', 16), { gap: 6, height: 48, padding: '0 12em' }) + month({ cell: 48, size: 14, selected: 3, lead: 2 })), { gap: 8 }),
  mui: () => x('lk-mui-outlined lk-notched', { height: 56, width: 260 }, x('lk-mui-notch', {}, t('Basic date picker', 12, 'lk-t2')) + t('12/03/2026', 16, 'lk-grow') + ic('calendar', 22, 'lk-t2')),
  web: () => col(x('lk-web-btn lk-outline lk-start', { height: 36, width: 240 }, ic('calendar', 16) + t('December 3rd, 2026', 14, 'lk-m')) + x('lk-web-cal', {}, row(x('lk-web-icon lk-outline', { width: 28, height: 28 }, ic('left', 14)) + grow(t('December 2026', 14, 'lk-m lk-center')) + x('lk-web-icon lk-outline', { width: 28, height: 28 }, ic('right', 14)), { height: 32 }) + month({ cell: 32, size: 13, selected: 3, lead: 2 })), { gap: 4 }),
};

// ---------- content
D_.list = {
  ios: () => iosGroup(['inbox', 'star', 'folder'].map((n, i) => ({ html: iosRow(['Inbox', 'Starred', 'Projects'][i], t(['12', '', '3'][i], 17, 'lk-t2') + iosChevron(), x('lk-ios-sym', { width: 29, height: 29 }, ic(n, 17))) }))),
  mac: () => col(['inbox', 'star', 'folder'].map((n, i) => row(ic(n, 16) + t(['Inbox', 'Starred', 'Projects'][i], 13), { height: 24, gap: 6, padding: '0 6em' }, i === 0 ? 'lk-mac-sel' : '')).join(''), {}),
  md3: () => col([0, 1, 2].map((i) => row(x('lk-round lk-avatar', { width: 40, height: 40 }, t('ABC'[i], 16, 'lk-m')) + col(t(['Headline', 'Brunch this weekend?', 'Summer BBQ'][i], 16) + t('Supporting text', 14, 'lk-t2'), { gap: 2, 'flex-grow': 1, 'min-width': 0 }) + ic('chevron', 20, 'lk-t2'), { height: 72, gap: 16 })).join(''), {}),
  mui: () => col(['inbox', 'folder', 'star'].map((n, i) => (i ? x('lk-mui-divider') : '') + row(ic(n, 24, 'lk-t2') + col(t(['Inbox', 'Drafts', 'Starred'][i], 16) + t('Jan 9, 2014', 14, 'lk-t2'), { gap: 2 }), { height: 64, gap: 32, padding: '0 16em' })).join(''), {}),
  web: () => col([0, 1].map((i) => x('lk-web-item', { padding: '12em 16em' }, col(t(['Basic Item', 'Your profile'][i], 14, 'lk-m') + t(['A simple item with title and description.', 'Verified and complete.'][i], 14, 'lk-t2'), { gap: 4, 'flex-grow': 1, 'min-width': 0 }) + x('lk-web-btn lk-outline', { height: 32, padding: '0 12em' }, t('Action', 14, 'lk-m')))).join(''), { gap: 12 }),
};
D_.card = {
  ios: () => x('lk-ios-groupbox', {}, row(ic('star', 17) + t('Today', 15, 'lk-sb'), { gap: 6 }) + lines(['90%', '64%'], 7, 9)),
  mac: () => x('lk-mac-box', {}, t('Today', 11, 'lk-t2') + lines(['90%', '64%'], 6, 8)),
  md3: () => x('lk-md-card', {}, x('lk-media', { height: 120 }) + col(t('Title', 22) + t('Subhead', 14, 'lk-t2') + lines(['96%', '70%'], 7, 8), { gap: 6, padding: '16em' }) + row(grow() + x('lk-md-btn lk-outline', { height: 40 }, t('Cancel', 14, 'lk-m')) + x('lk-md-btn lk-fill', { height: 40 }, t('Open', 14, 'lk-m')), { gap: 8, padding: '0 16em 16em' })),
  mui: () => x('lk-mui-card', {}, col(t('Word of the Day', 14, 'lk-t2') + t('benevolent', 24) + t('adjective', 16, 'lk-t2') + lines(['86%', '60%'], 7, 8), { gap: 6, padding: '16em' }) + row(t('LEARN MORE', 13, 'lk-m'), { padding: '8em 16em 12em' })),
  web: () => x('lk-web-card', {}, col(t('Create project', 16, 'lk-sb') + t('Deploy your new project in one click.', 14, 'lk-t2'), { gap: 6, padding: '24em 24em 0' }) + col(col(t('Name', 14, 'lk-m') + x('lk-web-input', { height: 36, width: '100%' }, t('Name of your project', 14, 'lk-t3')), { gap: 8 }), { padding: '24em' }) + row(x('lk-web-btn lk-outline', { height: 36, padding: '0 16em' }, t('Cancel', 14, 'lk-m')) + grow() + x('lk-web-btn lk-fill', { height: 36, padding: '0 16em' }, t('Deploy', 14, 'lk-m')), { padding: '0 24em 24em' })),
};
function tableRows(cols, rows, { size = 14, h = 40, head = 'lk-m lk-t2', cls = 'lk-web-tr' } = {}) {
  const line = (cells, hcls) => x(cls, { height: h }, cells.map((c, i) => t(c, size, `${hcls} lk-tc${i === cells.length - 1 ? ' lk-tr-end' : ''}`)).join(''));
  return line(cols, head) + rows.map((r) => line(r, '')).join('');
}
D_.table = {
  ios(p) {
    if (p.compact) return D_.list.ios();
    return x('lk-ios-table', {}, tableRows(['Name', 'Kind', 'Size'], [['Report', 'PDF', '2 MB'], ['Photos', 'Folder', '1.2 GB'], ['Notes', 'Text', '4 KB']], { size: 13, h: 28, head: 'lk-sb lk-t2', cls: 'lk-ios-tr' }));
  },
  mac: (p) => D_.table.ios({ ...p, compact: false }),
  md3: () => D_.list.md3(),
  mui: () => x('lk-mui-paper', {}, tableRows(['Dessert', 'Calories', 'Fat (g)'], [['Frozen yoghurt', '159', '6.0'], ['Ice cream', '237', '9.0'], ['Eclair', '262', '16.0']], { size: 14, h: 52, head: 'lk-m', cls: 'lk-mui-tr' })),
  web: () => tableRows(['Invoice', 'Status', 'Amount'], [['INV001', 'Paid', '$250.00'], ['INV002', 'Pending', '$150.00'], ['INV003', 'Unpaid', '$350.00']]),
};
D_.accordion = {
  ios: () => iosGroup([{ html: t('Details', 17, 'lk-grow') + ic('down', 14, 'lk-t2', 2.6) }, { h: 64, html: lines(['90%', '60%'], 7, 9) }, { html: t('Shipping', 17, 'lk-grow') + ic('chevron', 14, 'lk-t2', 2.6) }]),
  mac: () => D_.accordion.ios(),
  md3: () => D_.accordion.mui(),
  mui: () => col([true, false, false].map((open, i) => x(`lk-mui-acc${open ? ' lk-open' : ''}`, {}, row(t(`Accordion ${i + 1}`, 16, 'lk-grow') + ic(open ? 'down' : 'down', 22, 'lk-t2', 2), { height: open ? 64 : 48, padding: '0 16em' }) + (open ? col(lines(['92%', '70%'], 7, 8), { padding: '0 16em 16em' }) : ''))).join(''), {}),
  web: () => col([true, false, false].map((open, i) => x('lk-web-acc', {}, row(t(['Is it accessible?', 'Is it styled?', 'Is it animated?'][i], 14, 'lk-m lk-grow') + ic('down', 16, 'lk-t2'), { height: 52 }) + (open ? t('Yes. It adheres to the WAI-ARIA design pattern.', 14, '', { 'padding-bottom': 16 }) : ''))).join(''), {}),
};
D_.carousel = {
  ios: () => col(x('lk-media lk-ios-page', { height: 180 }) + row([0, 1, 2, 3].map((i) => x(`lk-round lk-pagedot${i ? '' : ' lk-on'}`, { width: 7, height: 7 })).join(''), { gap: 8, 'justify-content': 'center' }), { gap: 12 }),
  mac: () => D_.carousel.ios(),
  md3: () => row(x('lk-media lk-md-ci', { width: '58%', height: 200 }) + x('lk-media lk-md-ci', { width: '28%', height: 200 }) + x('lk-media lk-md-ci', { width: '10%', height: 200 }), { gap: 8 }),
  mui: () => col(x('lk-media', { height: 180 }) + row(t('BACK', 13, 'lk-m lk-t3') + grow(row([0, 1, 2].map((i) => x(`lk-round lk-pagedot${i ? '' : ' lk-on'}`, { width: 8, height: 8 })).join(''), { gap: 6, 'justify-content': 'center' })) + t('NEXT', 13, 'lk-m'), { height: 40, padding: '0 8em' }), { gap: 4 }),
  web: () => row(x('lk-web-icon lk-outline lk-round', { width: 32, height: 32 }, ic('left', 16)) + x('lk-web-card lk-web-slide', { height: 180 }, t('1', 36, 'lk-sb')) + x('lk-web-icon lk-outline lk-round', { width: 32, height: 32 }, ic('right', 16)), { gap: 12 }),
};
D_.avatar = {
  ios: () => ['A', 'B', 'C'].map((n) => x('lk-round lk-avatar', { width: 40, height: 40 }, t(n, 17, 'lk-sb'))).join(''),
  mac: () => D_.avatar.ios(),
  md3: () => ['A', 'B', 'C'].map((n) => x('lk-round lk-avatar', { width: 40, height: 40 }, t(n, 16, 'lk-m'))).join(''),
  mui: () => ['R', 'S', 'T'].map((n, i) => x(`lk-round lk-avatar${i === 1 ? ' lk-avatar-inv' : ''}`, { width: 40, height: 40 }, t(n, 20))).join(''),
  web: () => ['CN', 'LR', 'ER'].map((n) => x('lk-round lk-avatar lk-avatar-ring', { width: 32, height: 32 }, t(n, 12, 'lk-m'))).join(''),
};
D_.badge = {
  ios: () => `${x('lk-badged', {}, glass('bell', 44) + x('lk-badge-n lk-round', { 'min-width': 20, height: 20 }, t('3', 13, 'lk-b')))}${iosGroup([{ html: iosRow('Inbox', x('lk-badge-pill', { height: 22 }, t('12', 15, 'lk-m'))) }], { width: 220 })}`,
  mac: () => D_.badge.ios(),
  md3: () => `${x('lk-badged', {}, ic('bell', 24) + x('lk-badge-n lk-round', { 'min-width': 16, height: 16, top: -4, right: -6 }, t('3', 11, 'lk-m')))}${x('lk-badged', {}, ic('inbox', 24) + x('lk-badge-dot lk-round', { width: 6, height: 6, top: 0, right: 0 }))}`,
  mui: () => `${x('lk-badged', {}, ic('inbox', 24, 'lk-t2') + x('lk-badge-n lk-round', { 'min-width': 20, height: 20, top: -8, right: -10 }, t('4', 12, 'lk-m')))}`,
  web: () => ['Badge', 'Secondary', 'Outline'].map((n, i) => x(`lk-web-badge lk-v${i}`, { height: 22 }, t(n, 12, 'lk-m'))).join(''),
};
D_.divider = {
  ios: () => `${t('Above', 17)}${x('lk-hair', { width: '100%' })}${t('Below', 17)}`,
  mac: () => D_.divider.ios(),
  md3: () => `${t('Above', 16)}${x('lk-hair', { width: '100%' })}${t('Below', 16)}`,
  mui: () => D_.divider.md3(),
  web: () => `${t('Radix Primitives', 14, 'lk-m')}${x('lk-hair', { width: '100%' })}${row(t('Blog', 14) + x('lk-vsep', { height: 16 }) + t('Docs', 14) + x('lk-vsep', { height: 16 }) + t('Source', 14), { gap: 12 })}`,
};
D_['empty-state'] = {
  ios: () => `${ic('search', 48, 'lk-t3', 1.6)}${t('No Results', 22, 'lk-b lk-center')}${t('Check the spelling or try a new search.', 15, 'lk-t2 lk-center')}`,
  mac: () => D_['empty-state'].ios(),
  md3: () => `${x('lk-round lk-md-emptyic', { width: 72, height: 72 }, ic('inbox', 32, 'lk-t2'))}${t('No messages yet', 22, 'lk-center')}${t('New mail will appear here.', 14, 'lk-t2 lk-center')}${x('lk-md-btn lk-fill', { height: 40 }, t('Compose', 14, 'lk-m'))}`,
  mui: () => `${ic('inbox', 56, 'lk-t3', 1.5)}${t('No rows', 20, 'lk-center')}${t('Add an item to get started.', 14, 'lk-t2 lk-center')}${x('lk-mui-btn', { height: 36, padding: '0 16em' }, t('ADD ITEM', 14, 'lk-m'))}`,
  web: () => `${x('lk-web-emptyic', { width: 40, height: 40 }, ic('folder', 20))}${t('No projects yet', 18, 'lk-m lk-center')}${t('Get started by creating your first project.', 14, 'lk-t2 lk-center')}${row(x('lk-web-btn lk-fill', { height: 36, padding: '0 16em' }, t('Create project', 14, 'lk-m')) + x('lk-web-btn lk-outline', { height: 36, padding: '0 16em' }, t('Import', 14, 'lk-m')), { gap: 8 })}`,
};

// ---------- feedback
D_.progress = {
  ios: () => col(row(t('Downloading', 15) + grow() + t('45%', 15, 'lk-t2'), {}) + x('lk-track', { height: 4, 'border-radius': 2 }, x('lk-fillpart', { width: '45%' })), { gap: 8 }),
  mac: () => x('lk-track', { height: 6, 'border-radius': 3 }, x('lk-fillpart', { width: '45%' })),
  md3: () => x('lk-md-linear', { height: 4 }, x('lk-fillpart', { width: '45%' }) + x('lk-md-lgap', { width: 4 }) + x('lk-md-lrest', {}, x('lk-md-stop lk-round', { width: 4, height: 4 }))),
  mui: () => x('lk-track lk-mui-track', { height: 4 }, x('lk-fillpart', { width: '45%' })),
  web: () => x('lk-track', { height: 8, 'border-radius': 4, width: '60%' }, x('lk-fillpart', { width: '45%' })),
};
const spokes = (size) => `<svg class="lk-ic lk-t2" style="width:${E(size)};height:${E(size)}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true">${Array.from({ length: 8 }, (_, i) => {
  const a = (i * Math.PI) / 4;
  return `<path d="M${r1(12 + 5 * Math.sin(a))} ${r1(12 - 5 * Math.cos(a))}L${r1(12 + 9 * Math.sin(a))} ${r1(12 - 9 * Math.cos(a))}" opacity="${r1(.25 + i * .1)}"/>`;
}).join('')}</svg>`;
const arc = (size, weight, sweep = .7) => {
  const r = 12 - weight / 2 - .5;
  const c = 2 * Math.PI * r;
  return `<svg class="lk-ic" style="width:${E(size)};height:${E(size)}" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="${r1(r)}" stroke="currentColor" stroke-width="${weight}" stroke-linecap="round" stroke-dasharray="${r1(c * sweep)} ${r1(c)}" transform="rotate(-90 12 12)"/></svg>`;
};
D_.spinner = {
  ios: () => `${spokes(28)}${t('Loading', 15, 'lk-t2')}`,
  mac: () => spokes(20),
  md3: () => arc(48, 2, .72),
  mui: () => arc(40, 2.2, .6),
  web: () => `${`<svg class="lk-ic" style="width:${E(16)};height:${E(16)}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">${ICONS.loader}</svg>`}${t('Loading…', 14, 'lk-t2')}`,
};
D_.skeleton = {
  // SwiftUI redacts the real rows: the same layout with gray bars where text and images go.
  ios: () => iosGroup([150, 110, 180].map((w) => ({ html: x('lk-skel', { width: 29, height: 29, 'border-radius': 7 }) + x('lk-skel', { width: w, height: 14 }) + grow() + x('lk-skel', { width: 24, height: 14 }) }))),
  mac: () => D_.skeleton.ios(),
  md3: () => D_.skeleton.mui(),
  mui: () => col(x('lk-skel lk-skel-text', { width: '60%', height: 16 }) + x('lk-round lk-skel', { width: 40, height: 40 }) + x('lk-skel lk-sq', { width: '100%', height: 60 }) + x('lk-skel lk-skel-text', { width: '80%', height: 16 }), { gap: 8 }),
  web: () => row(x('lk-round lk-skel', { width: 48, height: 48 }) + col(x('lk-skel', { width: 250, height: 16 }) + x('lk-skel', { width: 200, height: 16 }), { gap: 8 }), { gap: 16 }),
};
D_['alert-banner'] = {
  ios: () => iosGroup([{ h: 60, html: ic('info', 22) + col(t('Backup paused', 15, 'lk-sb') + t('Connect to Wi-Fi to continue.', 13, 'lk-t2'), { gap: 2, 'flex-grow': 1, 'min-width': 0 }) + t('Retry', 15, 'lk-sb') }]),
  mac: () => D_['alert-banner'].ios(),
  md3: () => x('lk-md-banner', {}, row(ic('info', 24, 'lk-t2') + t('Backup paused. Connect to Wi-Fi.', 14, 'lk-grow'), { gap: 16 }) + row(grow() + t('Dismiss', 14, 'lk-m') + t('Retry', 14, 'lk-m'), { gap: 24 })),
  mui: () => x('lk-mui-alert', { height: 48 }, ic('info', 22) + t('Backup paused. Connect to Wi-Fi.', 14, 'lk-grow')),
  web: () => x('lk-web-alert', {}, ic('info', 16) + col(t('Heads up!', 14, 'lk-m') + t('You can add components to your app using the cli.', 14, 'lk-t2'), { gap: 4, 'min-width': 0 })),
};

const fallback = { mac: ['mac', 'ios'], mui: ['mui', 'md3', 'web'], ios: ['ios'], md3: ['md3', 'mui'], web: ['web', 'mui'] };

/** The inner HTML of one component in one look. p: { mode, w, h, compact, barControls }. */
export function drawPart(id, look, p) {
  const set = D_[id];
  if (!set) return '';
  const fn = (fallback[look] ?? [look]).map((key) => set[key]).find(Boolean) ?? Object.values(set)[0];
  return fn(p);
}

export const drawnLooks = (id) => Object.keys(D_[id] ?? {});
export const partIds = Object.keys(D_);
export { glass as glassButton, ic as libraryIcon };
