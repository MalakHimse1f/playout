# Device frame kit

Hardware frames drawn to scale: iPhone 17, iPhone Duo, iPad 11-inch, Pixel 11 Pro Fold, a web browser, a macOS window and a Windows 11 window. 7 targets, 32 states, 177 layout rules. The kit draws the hardware and the system's own furniture (status bar, home indicator, window buttons, toolbars). The caller fills the regions.

| File | What it is |
|---|---|
| `devices.js` | Data and renderer. ES module exporting `DV` (also the default export). No dependencies. Imports and renders in Node and in a browser; only `setState` needs a document. |
| `devices.css` | All styles. Every class starts with `dv-`. |

## Use

```html
<link rel="stylesheet" href="/kits/devices/devices.css">
<div id="slot" style="font-size:12px"></div>
<script type="module">
  import { DV } from '/kits/devices/devices.js';
  const fill = region => `<div>${region.id}</div>`;
  slot.innerHTML = DV.render('duo', 'open-landscape', fill);
  // later: fold it, in place, animated
  DV.setState(slot.firstElementChild, 'duo', 'book', fill);
</script>
```

The root element is `.dv`. Its width and height are in em, so the caller scales a frame with `font-size` on it or on any ancestor. **1 em = 19.65 pt** (dp on Android, CSS px on the web and Windows). At `font-size: 19.65px` one point is one CSS pixel.

The stylesheet reads `--bd --hair --f1 --f2 --t2 --t3 --spring --spring-d --glide --glide-d --sans --mono` from the page and falls back to the same values when they are missing. Set `--dv-status` on the frame or an ancestor to draw the status bar and home indicator in that color (white on a dark app); they are black without it, and where the status bar sits on the desk behind an iPad window.

## API

```
DV.targets                      [{id, name, group, vendor, kind, states:[{id, label, alias, orient, pose, display?}], sources, facts}]
DV.state(targetId, stateId)     full data for one state
DV.viewport(targetId, stateId)  {target, state, kind, pose, orient, regions:[{id, role, layer, display, unit,
                                 w, h, x, y, cls:{h,v}, safe:{t,r,b,l}, reserved:[{id,x,y,w,h}]}]}   all in points
DV.size(targetId, stateId, opts?)          {w, h} of the drawn frame in em, padding included
DV.render(targetId, stateId, fill, opts?)  → HTML string. fill(region) returns the HTML for that region
DV.setState(el, targetId, stateId, fill, opts?)   update a mounted .dv in place, animated. Returns el
DV.EM                           19.65
```

`opts`: `{guides, poseGuides, pad, cls}`. `guides` draws the safe area (dashed) and reserved regions (hatched). A pose that is about its reserved regions (iPhone Duo, Vertical controls) draws them even without `guides`; `poseGuides: false` stops that, so they show only when asked. `pad` is the clear margin around the hardware in em (default 0.5, windows 0.6). `cls` adds a class to the root. Unknown ids throw.

A region (as `fill` and `DV.state` see it) has `id`, `role` (`main | top | bottom | left | right | cover | strip`), `x y w h` in em, `pt {w,h}`, `safe` (em) and `safePt` (pt), `cls {h,v}` (the platform's size class), `reserved` and `note`. A region is the whole area the app's window covers, as the platform reports it: on a phone that includes the space under the status bar and home indicator, so content stays inside `safe`. `strip` is the vertical bar on iPhone Duo; it lies over the trailing edge of the region beside it.

`DV.state(...)` also carries `rules` (short layout rules, each `{t, src, url}`), `displays`, `body` (every hardware dimension with its source) and, on foldables, `hinge`, `rig`, `camera`, `fold` and `posture`.

## Targets and states

| Target id | State ids |
|---|---|
| `iphone` | `portrait` `landscape` |
| `duo` | `closed` `closed-landscape` `open-landscape` `open-portrait` `book` `seated` `tent` `vertical-controls` `split-view` `open-back` |
| `ipad` | `portrait` `landscape` `window-wide` `window-half` `window-narrow` |
| `android-fold` | `closed` `open` `open-landscape` `tabletop` `book` `open-back` |
| `web` | `phone` `tablet` `laptop` `wide` |
| `mac` | `default` `narrow` |
| `windows` | `default` `medium` `narrow` |

## How far to trust the numbers

Every number carries `src`: `published` (stated by the maker), `derived` (arithmetic on published numbers) or `estimate` (measured from a maker's diagram, taken from a third party, or chosen here). The estimates that matter when laying out:

- iPhone Duo point sizes (951 × 669 inner, 466 × 678 outer) are derived from App Store screenshot sizes; Apple publishes pixels, not points.
- iPhone Duo's 84 pt vertical bar, 34 pt bottom inset and 27 pt folding region are third-party readings or measurements of Apple's diagrams.
- iPhone 17 safe areas (62 top, 34 bottom) are third-party measurements.
- Pixel 11 Pro Fold dp sizes assume density = ppi ÷ 160 and may be off by 10% or more.
- Every hinge angle between 0° and 180° is an estimate.
- iPad window widths, macOS toolbar and sidebar sizes and the Windows caption button size are estimates.

Partially folded poses are two rigid halves in CSS 3D with live HTML on each half.
