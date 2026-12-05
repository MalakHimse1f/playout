import { componentById, components, groups, kits, sheetSources } from '../../kits/library/components.js';
import { drawPart } from '../../kits/library/draw.js';

export { componentById, components, groups, kits, sheetSources };

export const libraryComponent = (id) => Object.hasOwn(componentById, id) ? componentById[id] : null;

export function libraryKit(kit) {
  return kit?.status === 'built-in' && Object.hasOwn(kits, kit.id) ? kit.id : null;
}

export function nameFor(id, kit, target) {
  return kit && Object.hasOwn(kits, kit) && (!target || kits[kit].targets.includes(target))
    ? libraryComponent(id)?.names[kit] ?? null : null;
}

/** The reference page for a component in a kit, else the kit's own page. */
export function docFor(id, kit) {
  return kit && Object.hasOwn(kits, kit) ? libraryComponent(id)?.docs[kit] ?? kits[kit].source : null;
}

export function screenComponents(layout, screen) {
  const choices = layout.studio?.library?.[screen.id];
  return [...new Set([...(screen.library ?? []), ...Object.keys(choices ?? {})])]
    .filter((id) => libraryComponent(id) && (choices?.[id] ?? screen.library?.includes(id)));
}

export function screenLibrary(layout, screen, target) {
  return { ids: screenComponents(layout, screen), kit: layout.libraryKit, target };
}

const APPLE = ['iphone', 'ipad', 'duo'];

/** Which platform's look a drawing takes: the device decides, a web kit picks between web looks. */
export function lookFor(kit, target) {
  if (APPLE.includes(target)) return 'ios';
  if (target === 'mac') return 'mac';
  if (target === 'android-fold') return 'md3';
  return kit === 'mui' ? 'mui' : 'web';
}

const lookNames = { ios: 'iOS', mac: 'macOS', md3: 'Android', mui: 'Material UI', web: 'the web' };

// ------------------------------------------------------------------ regions

function regionsOf(regions) {
  const by = Object.fromEntries(regions.map((region) => [region.id, region]));
  const split = Boolean(by['strip-left']);
  const strip = by.strip ?? null;
  const book = Boolean(by.left && by.right && !split);
  const stacked = Boolean(by.top && by.bottom);
  const main = split ? by.right : by.main || by.cover || regions.find((r) => r.role !== 'strip') || regions[0];
  const app = regions.filter((r) => !(split && (r.id === 'left' || r.id === 'strip-left')));
  return {
    by, split, strip, book, stacked, main, app,
    screen: stacked ? by.top : book ? by.left : main, // titles and content
    ctrl: stacked ? by.bottom : book ? by.right : main, // controls and presentations
    side: by.sidebar || by.nav || null, // a window's own navigation column
  };
}

function inner(region) {
  const s = { t: 0, r: 0, b: 0, l: 0, ...region.safe };
  return { ...s, w: region.w - s.l - s.r, h: region.h - s.t - s.b, right: region.w - s.r, bottom: region.h - s.b };
}

const narrow = (region, look) => look === 'ios' || look === 'mac' ? region.cls.h === 'compact' : inner(region).w < 600;

// ------------------------------------------------------------------ placement

const PRESENTED = ['bottom', 'cover', 'centered', 'book', 'seated'];

/** Every piece of a component in this viewport, with the caption and entry of its main piece. */
function plan(id, target, regions, kit) {
  const item = libraryComponent(id);
  if (!item || !regions.length) return null;
  const look = lookFor(kit, target);
  const R = regionsOf(regions);
  const pieces = [];
  const ios = look === 'ios';
  const md = look === 'md3';
  const webby = look === 'web' || look === 'mui';
  const scrims = (cls = '') => R.app.forEach((region) => pieces.push({ kind: 'scrim', host: region, entry: 'fade', cls }));
  const add = (piece) => { pieces.push(piece); return piece; };
  let caption = '';
  let main;

  // A presented panel: sheets, side panels, and popovers that turn into sheets on a narrow screen.
  function sheet({ kind = 'sheet', title = item.title } = {}) {
    if (ios) {
      const host = R.ctrl;
      const a = inner(host);
      let mode;
      let box;
      let entry = 'bottom';
      let barControls = false;
      if (target === 'duo' && R.book) {
        mode = 'book';
        entry = 'away';
        box = { x: 18, y: host.h * .1, w: a.right - 36, h: host.h * .8 - a.b };
        caption = 'Slides over to the trailing side, off the fold';
      } else if (target === 'duo' && R.stacked) {
        mode = 'seated';
        const w = Math.min(a.w - 32, 560);
        box = { x: (host.w - w) / 2, y: 18, w, h: a.bottom - 26 };
        caption = 'In the lower half, where the controls are';
      } else if (host.cls.v === 'compact') {
        mode = 'cover';
        barControls = Boolean(R.strip);
        box = { x: a.l, y: 8, w: a.w - (R.strip ? 8 : 0), h: host.h - 8 };
        caption = R.strip ? 'Fills the screen; its buttons move to the bar' : 'Fills the screen on a short display';
      } else if (host.cls.h === 'regular') {
        mode = 'centered';
        entry = 'bottom';
        const w = Math.min(580, a.w - 80);
        const h = Math.min(620, a.h - 100);
        box = { x: a.l + (a.w - w) / 2, y: a.t + (a.h - h) / 2, w, h };
        caption = 'Centered over the screen';
      } else {
        mode = 'bottom';
        barControls = Boolean(R.strip);
        const top = host.h * .47;
        box = { x: 8, y: top, w: a.right - 8 - (R.strip ? 8 : 8), h: host.h - top - 8 };
        caption = R.strip ? 'Rises from the bottom; its buttons move to the bar' : 'Rises from the bottom, half height';
      }
      scrims('lk-dim-ios');
      main = add({ kind: 'panel', host, box, mode, entry, cls: `lk-ios-sheet lk-glassy lk-${mode}`, p: { mode, barControls, w: box.w } });
      if (barControls) {
        const strip = R.strip;
        const y = Math.max((strip.safe?.t ?? 0) + 4, box.y - strip.y + 10);
        add({ kind: 'panel', host: strip, box: { x: 20, y, w: 44, h: 100 }, mode: 'vertical', entry: 'fade', cls: 'lk-strip-stack', html: drawSheetControls() });
      }
      return main;
    }
    if (look === 'mac') {
      const host = R.main;
      const w = Math.min(460, host.w - 80);
      caption = 'A card that drops from the top of the window';
      main = add({ kind: 'panel', host, box: { x: (host.w - w) / 2, y: 0, w, h: Math.min(300, host.h - 60) }, mode: 'centered', entry: 'top', cls: 'lk-mac-sheet', p: { mode: 'centered' } });
      return main;
    }
    const host = kind === 'side' && R.stacked ? R.screen : R.ctrl;
    const a = inner(host);
    if (kind === 'side') {
      const modal = !md || narrow(host, look);
      if (modal) scrims(md ? 'lk-dim-md' : 'lk-dim-web');
      const w = md ? Math.min(400, a.w - 56) : look === 'mui' ? Math.min(320, host.w * .8) : Math.min(host.w * .75, 384);
      const box = md && modal ? { x: a.right - w - 16, y: a.t + 16, w, h: a.h - 32 } : md ? { x: a.right - w, y: a.t, w, h: a.h } : { x: host.w - w, y: 0, w, h: host.h };
      caption = md ? (modal ? 'From the trailing edge, over the content' : 'Beside the content, on the trailing side') : 'From the right edge';
      main = add({ kind: 'panel', host, box, mode: 'right', entry: 'side', cls: `lk-side lk-side-${look}${md && modal ? ' lk-detached' : ''}`, p: { mode: 'right', w } });
      return main;
    }
    scrims(md ? 'lk-dim-md' : 'lk-dim-web');
    if (md) {
      const w = Math.min(a.w, 640);
      const h = Math.min(host.h * (R.stacked ? .82 : .5), 420);
      caption = w < a.w ? 'Rises from the bottom, centered and no wider than 640 dp' : 'Rises from the bottom';
      main = add({ kind: 'panel', host, box: { x: (host.w - w) / 2, y: host.h - h, w, h }, mode: R.stacked ? 'seated' : 'bottom', entry: 'bottom', cls: 'lk-md-sheet', p: { mode: 'bottom', w } });
      main.style = { 'padding-bottom': a.b + 8 };
      return main;
    }
    const h = look === 'mui' ? 260 : 380;
    caption = 'Rises from the bottom edge';
    main = add({ kind: 'panel', host, box: { x: 0, y: host.h - h, w: host.w, h }, mode: 'bottom', entry: 'bottom', cls: `lk-${look}-sheet`, p: { mode: 'bottom', w: host.w } });
    return main;
  }

  // macOS: these live in the window's toolbar, the 52 pt band above the content.
  const macTool = (box, cls, extra = {}) => add({ kind: 'panel', host: R.main, box: { ...box, y: box.y - 52 }, mode: 'top', entry: '', cls: `lk-up ${cls}`, ...extra });
  const macSearchX = () => R.main.w - 16 - 177;

  function drawSheetControls() {
    return `${drawGlass('close')}${drawGlass('check', true)}`;
  }

  // The control an anchored panel opens from, top trailing.
  function trigger() {
    if (ios && R.strip) {
      const strip = R.strip;
      add({ kind: 'panel', host: strip, box: { x: 20, y: (strip.safe?.t ?? 0) + 4, w: 44, h: 44 }, mode: 'trigger', entry: '', cls: 'lk-anchor-wrap', html: drawGlass('more', false, 'lk-anchor') });
      const host = R.strip.id === 'strip' && R.book ? R.by.right : R.main;
      return { host, x: inner(host).right - 8, y: strip.y + (strip.safe?.t ?? 0) + 4, side: 'left' };
    }
    const host = R.screen;
    const a = inner(host);
    if (look === 'mac') {
      const x = macSearchX() - 12 - 32;
      macTool({ x, y: 12, w: 40, h: 28 }, 'lk-anchor-wrap lk-mac-toolbg', { html: '<i class="lk-mac-tbbtn lk-anchor" style="width:32em;height:28em"></i>' });
      return { host: R.main, x: x + 32, y: 6, side: 'below' };
    }
    if (ios) {
      const y = a.t + 5;
      const size = 44;
      add({ kind: 'panel', host, box: { x: a.right - 16 - size, y, w: size, h: size }, mode: 'trigger', entry: '', cls: 'lk-anchor-wrap', html: drawGlass('more', false, 'lk-anchor'), push: { t: size + 10 } });
      return { host, x: a.right - 16, y: y + size + 8, side: 'below' };
    }
    if (md) {
      add({ kind: 'panel', host, box: { x: a.right - 4 - 48, y: a.t + 8, w: 48, h: 48 }, mode: 'trigger', entry: '', cls: 'lk-anchor-wrap', html: '<i class="lk-md-iconbtn lk-anchor" style="width:40em;height:40em"></i>', push: { t: 64 } });
      return { host, x: a.right - 12, y: a.t + 8, side: 'over' };
    }
    add({ kind: 'panel', host, box: { x: a.right - 16 - 40, y: 12, w: 40, h: 36 }, mode: 'trigger', entry: '', cls: 'lk-anchor-wrap', html: `<i class="lk-web-icon lk-outline lk-anchor" style="width:36em;height:36em"></i>`, push: { t: 56 - a.t } });
    return { host, x: a.right - 16, y: 12 + 36 + 4, side: 'below' };
  }

  function anchored(w, cls, { arrow = false } = {}) {
    const at = trigger();
    const box = at.side === 'left'
      ? { x: at.x - w, y: at.y, w }
      : { x: Math.max(8, at.x - w), y: at.y, w };
    main = add({ kind: 'panel', host: at.host, box, mode: 'popover', entry: 'anchor', cls: `${cls}${arrow ? ' lk-arrow' : ''}`, p: { mode: 'popover', w }, auto: true });
    return main;
  }

  function inlinePiece(where = 'end', content = false) {
    const host = content || !R.stacked ? R.screen : R.ctrl;
    caption = where === 'top' ? 'At the top of the content' : 'In the screen content';
    main = add({ kind: where === 'top' ? 'top' : 'inline', host, mode: 'inline', entry: '', p: { mode: 'inline', w: inner(host).w - 32, compact: narrow(host, look) } });
    return main;
  }

  switch (id) {
    case 'navigation-bar': {
      if (ios && R.strip) {
        const strip = R.strip;
        main = add({ kind: 'panel', host: strip, box: { x: 20, y: (strip.safe?.t ?? 0) + 4, w: 44, h: 152 }, mode: 'vertical', entry: '', cls: 'lk-strip-stack', p: { mode: 'vertical' } });
        const a = inner(R.screen);
        add({ kind: 'panel', host: R.screen, box: { x: a.l + 16, y: a.t + 10, w: a.w - 32, h: 36 }, mode: 'title', entry: '', cls: 'lk-bar-title', p: { mode: 'title' }, push: { t: 50 } });
        caption = 'Buttons go down the bar on the side; the title stays above the content';
      } else {
        const host = webby ? R.main : R.screen;
        const a = inner(host);
        const h = ios ? 54 : look === 'mac' ? 52 : md ? 64 : look === 'mui' ? (host.w < 600 ? 56 : 64) : 56;
        if (look === 'mac') {
          const x = R.side ? 0 : 84;
          main = macTool({ x, y: 0, w: host.w - x, h: 52 }, 'lk-topbar lk-topbar-mac lk-mac-toolbg', { p: { mode: 'top', w: host.w - x } });
          caption = 'The window toolbar is the navigation bar';
          break;
        }
        const box = webby ? { x: 0, y: 0, w: host.w, h } : { x: a.l, y: a.t, w: a.w, h };
        main = add({ kind: 'panel', host, box, mode: 'top', entry: '', cls: `lk-topbar lk-topbar-${look}`, p: { mode: 'top', w: box.w }, push: { t: box.y + h - a.t } });
        caption = 'Along the top';
      }
      break;
    }
    case 'tab-bar': {
      if (ios && R.strip) {
        const strip = R.strip;
        const h = 3 * 54;
        main = add({ kind: 'panel', host: strip, box: { x: 14, y: strip.h - (strip.safe?.b ?? 0) - h - 6, w: 56, h }, mode: 'vertical', entry: '', cls: 'lk-strip-tabs', p: { mode: 'vertical' } });
        caption = 'At the foot of the bar on the side';
      } else if (ios && target === 'ipad' && R.main.cls.h === 'regular') {
        const a = inner(R.main);
        const w = 4 * 86 + 8;
        main = add({ kind: 'panel', host: R.main, box: { x: (R.main.w - w) / 2, y: a.t + 6, w, h: 46 }, mode: 'top', entry: '', cls: 'lk-ios-tabbar lk-glassy lk-ios-tabtop', p: { mode: 'top' }, push: { t: 56 } });
        caption = 'Floats at the top center on iPad';
      } else if (ios) {
        const host = R.ctrl;
        const a = inner(host);
        const w = a.w > 520 ? 4 * 92 + 16 : a.w - 42;
        main = add({ kind: 'panel', host, box: { x: a.l + (a.w - w) / 2, y: host.h - 21 - 62, w, h: 62 }, mode: 'tabs', entry: '', cls: 'lk-ios-tabbar lk-glassy', p: { mode: 'tabs' } });
        caption = 'Floats at the bottom';
      } else if (look === 'mac') {
        main = add({ kind: 'panel', host: R.main, box: { x: (R.main.w - 230) / 2, y: 12, w: 230, h: 24 }, mode: 'top', entry: '', cls: 'lk-mac-tabs', p: { mode: 'top' } });
        caption = 'As tabs at the top of the window';
      } else if (md) {
        const wide = !R.stacked && (R.book || inner(R.screen).w >= 600);
        if (wide) {
          const host = R.screen;
          const a = inner(host);
          main = add({ kind: 'panel', host, box: { x: a.l, y: a.t, w: 80, h: a.h }, mode: 'rail', entry: '', cls: 'lk-md-rail', p: { mode: 'rail' }, push: { l: 80 } });
          caption = 'A navigation rail along the leading edge';
        } else {
          const host = R.ctrl;
          const a = inner(host);
          main = add({ kind: 'panel', host, box: { x: 0, y: host.h - a.b - 80, w: host.w, h: 80 + a.b }, mode: 'tabs', entry: '', cls: 'lk-md-navbar', p: { mode: 'tabs' }, style: { 'padding-bottom': a.b }, push: { b: 80 } });
          caption = R.stacked ? 'A navigation bar at the bottom of the lower half' : 'A navigation bar along the bottom';
        }
      } else {
        const host = R.main;
        const phone = host.w < 600;
        if (phone) {
          const h = look === 'mui' ? 56 : 64;
          main = add({ kind: 'panel', host, box: { x: 0, y: host.h - h, w: host.w, h }, mode: 'tabs', entry: '', cls: `lk-bnavbar lk-bnavbar-${look}`, p: { mode: 'tabs' }, push: { b: h } });
          caption = 'Along the bottom on a phone-sized window';
        } else {
          const h = look === 'mui' ? 48 : 56;
          main = add({ kind: 'panel', host, box: { x: 0, y: 0, w: host.w, h }, mode: 'top', entry: '', cls: `lk-topnav lk-topnav-${look}`, p: { mode: 'top', w: host.w }, push: { t: h } });
          caption = look === 'mui' ? 'As tabs along the top on wider windows' : 'As links in the top navigation on wider windows';
        }
      }
      break;
    }
    case 'sidebar': {
      if (ios) {
        const host = R.stacked ? R.ctrl : R.screen;
        if (R.book) {
          const left = R.by.left;
          main = add({ kind: 'panel', host: left, box: { x: 0, y: 0, w: left.w, h: left.h }, mode: 'rail', entry: '', cls: 'lk-ios-sidebar lk-hosted', p: { mode: 'rail' }, style: { padding: `${inner(left).t + 12}em 12em ${inner(left).b + 12}em` } });
          caption = 'Takes the left half; the content takes the right';
        } else if (host.cls.h === 'regular') {
          const a = inner(host);
          const w = Math.min(320, a.w * .4);
          main = add({ kind: 'panel', host, box: { x: a.l + 8, y: 8, w, h: host.h - 16 }, mode: 'rail', entry: '', cls: 'lk-ios-sidebar lk-glassy', p: { mode: 'rail' }, style: { 'padding-top': Math.max(a.t, 8) + 4 }, push: { l: w + 8 } });
          caption = 'A column along the leading edge';
        } else {
          const a = inner(host);
          main = add({ kind: 'panel', host, box: { x: 0, y: 0, w: host.w, h: host.h }, mode: 'stack', entry: '', cls: 'lk-ios-stack', p: { mode: 'stack' }, style: { padding: `${a.t}em ${a.r + 16}em 0 ${a.l + 16}em` } });
          caption = 'On a narrow screen the sidebar becomes the first page';
        }
      } else if (look === 'mac') {
        const host = R.side ?? R.main;
        const w = R.side ? host.w : 200;
        main = add({ kind: 'panel', host, box: { x: 0, y: 0, w, h: host.h }, mode: 'rail', entry: '', cls: 'lk-mac-sidebar', p: { mode: 'rail' }, push: R.side ? undefined : { l: w } });
        caption = 'In the sidebar along the leading edge';
      } else if (R.side) {
        main = add({ kind: 'panel', host: R.side, box: { x: 0, y: 0, w: R.side.w, h: R.side.h }, mode: 'rail', entry: '', cls: `lk-${look}-sidebar lk-hosted`, p: { mode: 'rail' } });
        caption = 'In the navigation pane along the leading edge';
      } else {
        const host = R.book ? R.by.left : R.screen;
        const a = inner(host);
        const permanent = md ? (R.book || a.w >= 840) : look === 'mui' ? host.w >= 600 : host.w >= 768;
        const w = R.book ? host.w : md ? Math.min(360, host.w - 56) : look === 'mui' ? (permanent ? 240 : 250) : (permanent ? 256 : 288);
        if (!permanent) scrims(md ? 'lk-dim-md' : 'lk-dim-web');
        main = add({ kind: 'panel', host, box: { x: 0, y: 0, w, h: host.h }, mode: permanent ? 'rail' : 'left', entry: permanent ? '' : 'left', cls: `lk-${look}-sidebar${permanent ? '' : ' lk-modal'}`, p: { mode: permanent ? 'rail' : 'left' }, style: { 'padding-top': a.t + (md ? 12 : 0), 'padding-bottom': a.b }, push: permanent && !R.book ? { l: w - a.l } : undefined });
        caption = R.book ? 'Takes the left half; the content takes the right' : permanent ? 'Always shown along the leading edge' : 'Slides in from the leading edge over the content';
      }
      break;
    }
    case 'tabs':
    case 'breadcrumbs':
      inlinePiece('top', true);
      if (id === 'tabs' && ios) caption = 'iOS has no tab row inside a screen; a segmented control takes its place';
      break;
    case 'toolbar': {
      if (ios && R.strip) {
        const strip = R.strip;
        main = add({ kind: 'panel', host: strip, box: { x: 20, y: (strip.safe?.t ?? 0) + 4, w: 44, h: 152 }, mode: 'vertical', entry: '', cls: 'lk-strip-stack', p: { mode: 'vertical' } });
        caption = 'Down the bar on the side, above the tabs';
      } else if (ios) {
        const host = R.ctrl;
        const a = inner(host);
        const w = Math.min(a.w - 32, 480);
        main = add({ kind: 'panel', host, box: { x: a.l + (a.w - w) / 2, y: host.h - 21 - 48, w, h: 48 }, mode: 'tabs', entry: '', cls: 'lk-ios-toolbar', p: { mode: 'tabs' } });
        caption = 'Floating buttons along the bottom';
      } else if (look === 'mac') {
        main = macTool({ x: macSearchX() - 12 - 116, y: 12, w: 124, h: 28 }, 'lk-mac-toolbar lk-mac-toolbg', { p: { mode: 'top' } });
        caption = 'macOS puts these in the window toolbar at the top';
      } else if (md) {
        const host = R.ctrl;
        const a = inner(host);
        if (a.w >= 600 || R.book) {
          main = add({ kind: 'panel', host, box: { x: (host.w - 264) / 2, y: a.bottom - 16 - 64, w: 264, h: 64 }, mode: 'floating', entry: '', cls: 'lk-md-ftbwrap', p: { mode: 'floating' } });
          caption = 'A floating toolbar at the bottom center on wide screens';
        } else {
          main = add({ kind: 'panel', host, box: { x: 0, y: host.h - a.b - 80, w: host.w, h: 80 + a.b }, mode: 'bottom-bar', entry: '', cls: 'lk-md-bottombar', p: { mode: 'bottom-bar' }, style: { 'padding-bottom': a.b }, push: { b: 80 } });
          caption = 'A bottom app bar with the main action on the right';
        }
      } else if (look === 'mui') {
        main = add({ kind: 'panel', host: R.main, box: { x: 0, y: R.main.h - 64, w: R.main.w, h: 64 }, mode: 'bottom-bar', entry: '', cls: 'lk-mui-bottombar', p: { mode: 'bottom-bar' }, push: { b: 64 } });
        caption = 'An app bar along the bottom';
      } else if (R.main.w < 640) {
        main = add({ kind: 'panel', host: R.main, box: { x: 0, y: R.main.h - 56, w: R.main.w, h: 56 }, mode: 'bottom-bar', entry: '', cls: 'lk-web-bottombar', p: { mode: 'bottom-bar' }, push: { b: 56 } });
        caption = 'Along the bottom on a phone-sized window';
      } else {
        inlinePiece('top', true);
        caption = 'A row of buttons above the content on wider windows';
      }
      break;
    }
    case 'search': {
      if (ios) {
        if (R.strip) {
          const a = inner(R.screen);
          main = add({ kind: 'panel', host: R.screen, box: { x: a.l + 16, y: a.t + 8, w: a.w - 32, h: 44 }, mode: 'top', entry: '', cls: 'lk-ios-searchwrap', p: { mode: 'top-trailing' }, push: { t: 60 } });
          caption = 'Above the content; text fields stay horizontal beside the bar';
        } else if (R.screen.cls.h === 'regular' && !R.stacked) {
          const a = inner(R.screen);
          main = add({ kind: 'panel', host: R.screen, box: { x: a.right - 16 - 280, y: a.t + 5, w: 280, h: 44 }, mode: 'top-trailing', entry: '', cls: 'lk-ios-searchwrap', p: { mode: 'top-trailing' }, push: { t: 54 } });
          caption = 'In the toolbar at the top trailing corner';
        } else {
          const host = R.ctrl;
          const a = inner(host);
          const w = Math.min(a.w - 32, 520);
          main = add({ kind: 'panel', host, box: { x: a.l + (a.w - w) / 2, y: host.h - 21 - 48, w, h: 48 }, mode: 'bottom', entry: '', cls: 'lk-ios-searchwrap', p: { mode: 'bottom' } });
          caption = 'At the bottom, within reach of the thumb';
        }
      } else if (look === 'mac') {
        main = macTool({ x: macSearchX(), y: 12, w: 177, h: 28 }, 'lk-mac-searchwrap lk-mac-toolbg', { p: { mode: 'top-trailing' } });
        caption = 'In the window toolbar, trailing';
      } else if (md) {
        const host = R.screen;
        const a = inner(host);
        const w = Math.min(a.w - 32, 720);
        main = add({ kind: 'panel', host, box: { x: a.l + (a.w - w) / 2, y: a.t + 8, w, h: 56 }, mode: 'top', entry: '', cls: 'lk-md-searchwrap', p: { mode: 'top' }, push: { t: 72 } });
        caption = 'A search bar at the top';
      } else {
        inlinePiece('top', true);
        main.p.w = R.main.w;
        caption = look === 'web' ? 'At the top of the page; ⌘K opens a command menu' : 'At the top of the page';
      }
      break;
    }
    case 'pagination':
      inlinePiece('end', true);
      caption = 'Below the results';
      break;
    case 'bottom-sheet':
      sheet();
      break;
    case 'side-panel': {
      if (ios && (R.ctrl.cls.h === 'compact' || R.ctrl.cls.v === 'compact')) {
        sheet();
        caption = `${caption}. On a narrow screen an inspector shows as a sheet`;
      } else if (ios) {
        const host = R.ctrl;
        const a = inner(host);
        const w = Math.min(320, a.w * .45);
        main = add({ kind: 'panel', host, box: { x: a.right - w, y: 0, w, h: host.h }, mode: 'inspector', entry: 'side', cls: 'lk-ios-inspector', p: { mode: 'inspector' }, style: { 'padding-top': a.t + 8, 'padding-bottom': a.b } });
        caption = 'A column on the trailing side';
      } else if (look === 'mac') {
        const host = R.main;
        main = add({ kind: 'panel', host, box: { x: host.w - 260, y: 0, w: 260, h: host.h }, mode: 'inspector', entry: 'side', cls: 'lk-mac-inspector', p: { mode: 'inspector' } });
        caption = 'A column on the trailing side of the window';
      } else {
        sheet({ kind: 'side' });
      }
      break;
    }
    case 'dialog': {
      const host = look === 'mac' ? R.main : R.ctrl;
      const a = inner(host);
      const w = { ios: Math.min(326, a.w - 48), mac: 260, md3: Math.min(312, a.w - 48), mui: Math.min(444, a.w - 64), web: Math.min(512, a.w - 32) }[look];
      if (look !== 'mac') scrims(`lk-dim-${ios ? 'ios' : md ? 'md' : 'web'}`);
      main = add({ kind: 'panel', host, box: { x: a.l + a.w / 2, y: a.t + a.h / 2, w }, center: true, mode: 'dialog', entry: 'center', cls: `lk-dialog lk-dialog-${look}`, p: { mode: 'dialog', w } });
      caption = R.book ? 'Centered on the trailing side, off the fold' : R.stacked ? 'Centered in the lower half' : 'Centered over a dimmed screen';
      if (look === 'mac') caption = 'Centered in the window';
      break;
    }
    case 'confirmation': {
      if (md) {
        sheet();
        caption = 'Android lists the choices in a bottom sheet';
      } else {
        anchored(ios ? 250 : look === 'mac' ? 220 : 224, `lk-menu lk-menu-${look}`);
        caption = ios ? 'Opens from the button that asked; no Cancel button' : 'A menu that opens from its button';
      }
      break;
    }
    case 'popover': {
      if (ios && R.ctrl.cls.h === 'compact' && !R.strip) {
        sheet();
        caption = 'On a narrow screen a popover shows as a sheet';
      } else if (ios && R.strip && R.ctrl.cls.h === 'compact') {
        sheet();
        caption = 'On the outer display a popover shows as a sheet';
      } else {
        anchored({ ios: 320, mac: 260, md3: 280, mui: 240, web: 288 }[look], `lk-pop lk-pop-${look}`, { arrow: ios || look === 'mac' });
        caption = 'Next to the control that opened it';
      }
      break;
    }
    case 'menu':
      anchored({ ios: 250, mac: 200, md3: 200, mui: 180, web: 224 }[look], `lk-menu lk-menu-${look}`);
      caption = 'Opens from its button';
      break;
    case 'toast': {
      const host = R.ctrl;
      const a = inner(host);
      if (ios || look === 'mac') {
        main = add({ kind: 'panel', host: R.screen, box: { x: inner(R.screen).l + inner(R.screen).w / 2, y: inner(R.screen).t + 10, w: 210 }, center: 'x', mode: 'toast', entry: 'top', cls: 'lk-toast-ios lk-glassy', p: { mode: 'toast' } });
        caption = `${lookNames[look]} has no toast; apps draw a small capsule near the top`;
      } else if (md) {
        const wide = a.w >= 600;
        const w = wide ? Math.min(560, a.w - 48) : a.w - 32;
        main = add({ kind: 'panel', host, box: { x: wide ? a.l + 24 : a.l + 16, y: a.bottom - 16 - 48, w, h: 48 }, mode: 'toast', entry: 'bottom', cls: 'lk-snack', p: { mode: 'toast' } });
        caption = wide ? 'Bottom, aligned to the leading edge' : 'Along the bottom';
      } else if (look === 'mui') {
        const phone = host.w < 600;
        const w = phone ? host.w - 16 : 344;
        main = add({ kind: 'panel', host, box: { x: phone ? 8 : 24, y: host.h - (phone ? 8 : 24) - 48, w, h: 48 }, mode: 'toast', entry: 'bottom', cls: 'lk-snack lk-snack-mui', p: { mode: 'toast' } });
        caption = phone ? 'Across the bottom' : 'Bottom left';
      } else {
        const phone = host.w < 600;
        const w = phone ? host.w - 32 : 356;
        main = add({ kind: 'panel', host, box: { x: phone ? 16 : host.w - 32 - w, y: host.h - (phone ? 16 : 32) - 70, w, h: 70 }, mode: 'toast', entry: 'bottom', cls: 'lk-sonner', p: { mode: 'toast' } });
        caption = phone ? 'Across the bottom' : 'Bottom right';
      }
      break;
    }
    case 'tooltip':
      inlinePiece('end', true);
      caption = ios && target !== 'ipad' ? 'iPhone has no tooltips; touch has no pointer to rest' : 'Beside its button while the pointer rests on it';
      break;
    case 'fab': {
      const host = R.ctrl;
      const a = inner(host);
      const size = md || look === 'mui' || look === 'web' ? 56 : ios ? 56 : 44;
      const margin = md ? (a.w >= 600 ? 24 : 16) : look === 'mui' ? 16 : 24;
      main = add({ kind: 'panel', host, box: { x: a.right - margin - size, y: a.bottom - margin - size, w: size, h: size }, mode: 'fab', entry: 'center', cls: `lk-fab lk-fab-${look}`, p: { mode: 'fab' } });
      caption = md || look === 'mui' ? 'Bottom right, over the content' : `Not a ${lookNames[look]} control; apps that want one float it bottom right`;
      break;
    }
    default: {
      const content = ['list', 'card', 'table', 'accordion', 'carousel', 'avatar', 'badge', 'divider', 'empty-state', 'skeleton', 'alert-banner', 'progress', 'spinner'].includes(id);
      inlinePiece('end', content);
    }
  }
  return { look, caption, main, pieces };
}

const drawGlass = (name, on = false, extra = '') => `<i class="lk-glass lk-round${on ? ' lk-glass-on' : ''} ${extra}" style="width:44em;height:44em">${glassIcon(name)}</i>`;
const glassIcon = (name) => {
  const paths = { close: 'M6.5 6.5l11 11M17.5 6.5l-11 11', check: 'M5 12.5l4.5 4.5L19 7.5', more: '' };
  const inner = name === 'more' ? '<circle cx="5.5" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="18.5" cy="12" r="1.6" fill="currentColor" stroke="none"/>' : `<path d="${paths[name]}"/>`;
  return `<svg class="lk-ic" style="width:20em;height:20em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
};

/** Placement and entry in the current viewport. Measurements are wireframe proportions. */
export function placement(id, target, regions, kit) {
  const result = plan(id, target, regions, kit);
  if (!result) return null;
  const { main, caption, look } = result;
  return {
    mode: main.mode, host: main.host, caption, entry: main.entry, look,
    coverBar: result.pieces.some((piece) => piece.host.role === 'strip' && piece.mode === 'vertical' && piece !== main && id !== 'navigation-bar'),
    strip: regionsOf(regions).strip,
    narrowSheet: look === 'md3',
    webEdge: look === 'web' || look === 'mui',
    pieces: result.pieces,
  };
}

const r1 = (n) => Math.round(n * 10) / 10;
const box = (b, center) => {
  if (!b) return '';
  const parts = [`left:${r1(b.x)}em`, `top:${r1(b.y)}em`];
  if (b.w !== undefined) parts.push(`width:${r1(b.w)}em`);
  if (b.h !== undefined) parts.push(`height:${r1(b.h)}em`);
  if (center === true) parts.push('transform:translate(-50%,-50%)');
  if (center === 'x') parts.push('transform:translateX(-50%)');
  return parts.join(';');
};
const styleOf = (o = {}) => Object.entries(o).map(([k, v]) => `${k}:${typeof v === 'number' ? `${r1(v)}em` : v}`).join(';');

/**
 * Draw settled components and mark entries that an interactive preview can play.
 * push: per region, how far fixed bars and columns move the content in, in points.
 * tapped(id): whether a flow starts from the pattern, so the prototype makes it a control like a drawn part.
 */
export function libraryDrawing(library, regions, behave = () => null, tapped = () => false) {
  const inline = new Map();
  const top = new Map();
  const layers = new Map();
  const push = new Map();
  const append = (map, key, html) => map.set(key, (map.get(key) ?? '') + html);
  for (const id of library?.ids ?? []) {
    const result = plan(id, library.target, regions, library.kit);
    if (!result) continue;
    for (const piece of result.pieces) {
      if (piece.push) {
        const was = push.get(piece.host.id) ?? { t: 0, r: 0, b: 0, l: 0 };
        for (const [side, n] of Object.entries(piece.push)) was[side] = Math.max(was[side], Math.round(n));
        push.set(piece.host.id, was);
      }
      const entry = piece.entry ?? '';
      if (piece.kind === 'scrim') {
        append(layers, piece.host.id, `<div class="lbc-layer"><div class="lbc lbc-scrim ${piece.cls}" data-library-scrim="${id}" data-entry="${entry}"></div></div>`);
        continue;
      }
      const inner = piece.html ?? drawPart(id, result.look, piece.p ?? {});
      const flow = piece.kind === 'inline' || piece.kind === 'top';
      // The main piece carries the pattern's scroll or motion behavior (PL-195), with its marker.
      const moves = piece === result.main ? behave(id) : null;
      const tap = piece === result.main && tapped(id) ? ` data-part="${id}" data-wf-tap` : '';
      const own = piece === result.main ? ` data-library-component="${id}"${tap}${moves?.attr ?? ''}` : '';
      const cls = `lbc lbc-${flow ? 'inline' : piece.mode} lbc-kind-${id} lk-${result.look}${flow ? ` lk-inline-${id}` : ` lk-piece ${piece.cls ?? ''}`}`;
      const style = flow ? styleOf(piece.style) : [box(piece.box, piece.center), styleOf(piece.style), moves?.style].filter(Boolean).join(';');
      const html = `<div class="${cls}"${own} data-entry="${entry}"${style ? ` style="${style}"` : ''}>${inner}${moves?.mark ?? ''}</div>`;
      if (flow) append(piece.kind === 'top' ? top : inline, piece.host.id, html);
      else append(layers, piece.host.id, `<div class="lbc-layer">${html}</div>`);
    }
  }
  return { inline, top, layers, push };
}


function approvedBinding(kit, node, targets) {
  if (kit?.status !== 'approved' || !node || !Object.hasOwn(kit.bindings ?? {}, node)) return null;
  const platform = { iphone: 'ios', ipad: 'ios', duo: 'ios', mac: 'mac', 'android-fold': 'android', web: 'web', windows: 'windows' };
  const matches = targets.some((target) => platform[target] === kit.platform || (kit.platform === 'desktop' && ['web', 'windows'].includes(target)));
  return !kit.platform || !targets.length || matches ? kit.bindings[node] : null;
}

export function partBinding(record, part, targets) {
  const fromRepo = record.stage.ground?.catalog?.find((entry) => entry.node === part.node
    && entry.footing === 'read' && entry.ref && entry.built_with === part.built_with);
  if (fromRepo) return fromRepo.built_with;

  const kit = record.kitWork;
  if (kit?.status === 'approved') return approvedBinding(kit, part.node, targets) ?? '';
  const id = part.library ?? components.find((item) => item.node === part.node)?.id;
  const selected = libraryKit(kit);
  return (targets.length ? targets.map((target) => nameFor(id, selected, target)).find(Boolean)
    : nameFor(id, selected)) ?? '';
}

export function componentLine(record, screen, id, targets = screen.states.map(({ target }) => target)) {
  const item = libraryComponent(id);
  const kit = libraryKit(record.kitWork);
  if (!item) return '';
  const team = approvedBinding(record.kitWork, item.node, targets);
  const name = team || targets.map((target) => nameFor(id, kit, target)).find(Boolean);
  return name ? `${item.title} (${name})` : item.title;
}
