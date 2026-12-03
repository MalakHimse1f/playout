# UI component library: research

Date: 2026-12-03. Scope: research only. Nothing is built.

Tags: **[O#]** official page (list at the end) · **[R]** seen in this repository · **[I]** my inference · **NF** not found on any page I read · **†** kit name not on a page I read; check before use.

## 1. Summary

- Kits compared: SwiftUI, Jetpack Compose Material 3, MUI (Material UI for React), shadcn/ui. Not added: UIKit, Flutter Material, Bootstrap. UIKit and Flutter overlap heavily with SwiftUI and M3, and I did not fetch their docs. Bootstrap is common on the web, but I did not check it, so I cannot say it is as common as the four.
- The core list has 26 neutral components (§2). Each maps to a real name per kit, or to NF.
- **The owner's sheet example is not supported by official sources.** No SwiftUI, Compose, MUI or shadcn bottom sheet enters from a side edge (§3). This needs an owner decision.

## 2. Component list

Kit names come from the pages in the Sources list. A name marked † is not on a page I read.

| # | Neutral name | SwiftUI | Compose M3 | MUI | shadcn/ui | Purpose | Shape and where it sits |
|---|---|---|---|---|---|---|---|
| 1 | Navigation bar | `NavigationStack` + `.toolbar` [R] | `TopAppBar` † [O10] | `AppBar` [O21] | NF | Title, back, a few actions | Top edge, full width, one row. Static. [O8] |
| 2 | Tab bar | `TabView` / `Tab` [O34] | `NavigationBar` † [O10] | `BottomNavigation` [O21] | NF | Switch between 2–5 top-level areas | Bottom edge on iPhone, floating [O3]. Top on iPad [O3]. Vertical on Duo [O2]. |
| 3 | Sidebar / rail / drawer | `NavigationSplitView` sidebar [O35] | `NavigationRail` † (mid), `ModalNavigationDrawer` [O13] | `Drawer` permanent or temporary [O18] | `Sidebar` [O26] | Persistent section list | Leading edge [O7]. Collapses to a stack in compact width [O35]. |
| 4 | Bottom sheet | `.sheet` with `.presentationDetents` [O30, O31] | `ModalBottomSheet` [O11] | `Drawer` / `SwipeableDrawer` anchor `bottom` [O18, O19] | `Drawer` [O28] or `Sheet` side `bottom` [O27] | Secondary task, dismissible | Anchored to the bottom [O10, O11]. Grabber; swipe to dismiss [O1]. Medium detent is about half height [R]. |
| 5 | Side sheet | `.inspector` (trailing column, regular width) [O32] | NF in Compose [O16] | `Drawer` anchor `right` [O18] | `Sheet` side `right` [O27] | Supplementary content or filters | Anchored to the side [O16]. Standard in medium and expanded widths, modal in compact [O16, O17]. Max width 400 dp, 16 dp margin when detached [O17]. |
| 6 | Dialog | `.alert` [O31] | `Dialog` / `AlertDialog` † [O12, O41] | `Dialog` [O20] | `Dialog`, `Alert Dialog` [O26] | Critical message, a few actions | Centered card over a dimmed screen [I]. |
| 7 | Action sheet / confirmation | `.confirmationDialog` [O36] | NF (use a bottom sheet with a list) [I] | NF (use Menu or Dialog) | NF (use Dropdown Menu or Alert Dialog) | One of several related actions | iPhone: bottom action sheet [I]. iPad and Mac: a small card at the control [R, not on the pages read]. |
| 8 | Popover / menu | `.popover` [O33] | `Menus` [O10] | `Popover` [O22]; `Menu` † | `Popover` [O29], `Dropdown Menu` [O26] | Small contextual content beside a control | Anchored to its trigger with an arrow [O33]. Avoid in compact width; use a sheet [O4]. |
| 9 | Toast | NF (use an inline banner row) [R] | `Snackbar` [O10] | `Snackbar` [O23] | `Toast` [O26] | Brief status message | Floats over content at the bottom [I]. Auto-hides [O23]. |
| 10 | Button | `Button` with `.buttonStyle` [R] | `Button` [O10] | `Button` [O21] | `Button` [O26] | Primary action | Inline. |
| 11 | Floating action button | NF | `Floating action button` [O10] | `Floating Action Button` [O21] | NF | One primary action on a screen | Bottom right, floats over content [I]. |
| 12 | Segmented control | `Picker` with `.pickerStyle(.segmented)` [R] | `Segmented button` [O10] | `Toggle Button` group † [O21] | `Toggle Group` [O26] | 2–5 choices that change a view | Inline, equal segments. About five at most on iPhone [O24]. |
| 13 | Text field | `TextField` [R] | `Text inputs` [O10]; `TextField` † | `TextField` [O21] | `Input`, `Textarea` [O26] | Typed input | Inline. Keyboard covers the lower part of a portrait phone [R]. |
| 14 | Toggle | `Toggle` [R] | `Switch` [O10] | `Switch` [O21] | `Switch` [O26] | On or off | Inline. |
| 15 | Checkbox | NF on iOS [O25] | `Checkbox` [O10] | `Checkbox` [O21] | `Checkbox` [O26] | Choose several | Inline. |
| 16 | Radio group | NF on iOS [I] | `Radio button` [O10] | `Radio Group` [O21] | `Radio Group` [O26] | Choose one of a few | Inline. |
| 17 | Slider | `Slider` † | `Slider` [O10] | `Slider` [O21] | `Slider` [O26] | Pick a value in a range | Inline. |
| 18 | Select / menu picker | `Picker` (menu style) [R] | `Menus` [O10] | `Select` [O21] | `Select`, `Native Select` [O26] | Pick one from a long list | Inline; the list opens as a menu or sheet. |
| 19 | Date picker | `DatePicker` † | `Date pickers` [O10] | Date pickers (MUI X package) [O21] | `Date Picker`, `Calendar` [O26] | Choose a date | Inline or in a dialog. |
| 20 | Progress | `ProgressView` [R]; `Gauge` for a ring [R] | `Progress indicators` [O10] | `Progress` [O21] | `Progress`, `Spinner` [O26] | Work in progress | Inline. |
| 21 | Card | `GroupBox` [R] | `Card` [O10] | `Card` [O21] | `Card` [O26] | Grouped content about one subject | Inline box. |
| 22 | List | `List` with `.insetGrouped` [R] | `Lists` [O10] | `List` [O21] | `Item` (list rows) † [O26] | Vertical rows | Fills the body. Scrolls itself [R]. |
| 23 | Table | `Table` † | NF | `Table` [O21] | `Table`, `Data Table` [O26] | Rows and columns of data | Fills the body; scrolls sideways on phones [I]. |
| 24 | Tabs (in-screen) | NF as a bar; use a segmented control [O24] | `Tabs` [O10] | `Tabs` [O21] | `Tabs` [O26] | Switch sections inside one screen | In the body, under the title. |
| 25 | Badge | `.badge` modifier [O34] | `Badge` [O10] | `Badge` [O21] | `Badge` [O26] | Count or status on an item | Corner of an icon or tab. |
| 26 | Search field | `.searchable` † | `Search bar` [O10] | NF | `Command`, `Combobox` (closest) [I] | Find content | Top of the body or in the navigation bar [O8]. |

**Deferred (common, but not core):** avatar, skeleton, accordion or disclosure, chip, stepper, chart, carousel, pagination, time picker, tooltip.

**Not found:** an iOS checkbox, a Compose side sheet, a shadcn or MUI bottom tab bar, a floating action button in SwiftUI or shadcn, a SwiftUI toast.

## 3. Check of the owner's sheet example

Owner's words: "a swiftUI bottom sheet should fly in from the side in our prototype."

**Finding: no official page I read shows a SwiftUI bottom sheet entering from a side edge.**

- iPhone in landscape (compact height): a sheet becomes a full-screen cover [O30].
- iPad, regular width: sheets are centered over a dimmed view, as page or form sheets [O1, O37].
- macOS: a rounded card floats over its parent window [O1].
- Duo, inner display: sheets are centered [O38]. Duo, outer display: a sheet's buttons lay out vertically on the side [O38, O39]. Partly folded (book): sheets slide over so they do not rest in the fold [O39].
- visionOS: avoid a sheet that emerges from the bottom edge [O1]. This implies bottom emergence is the default there.
- Compose `ModalBottomSheet` is anchored to the bottom [O10, O11]. MUI `anchor="bottom"` [O18, O19]. shadcn `side="bottom"` [O27].

**Side entry exists, under other names:**

- SwiftUI `.inspector`: a trailing column in a regular-width layout; a sheet in compact width [O32].
- Material side sheet: anchored to the side. Standard in medium and expanded widths, modal in compact [O16, O17]. The RTL note says it moves to the left [O16]. Trailing in LTR is my inference.
- MUI `Drawer` anchor `left` or `right` [O18]. shadcn `Sheet` side `left` or `right` [O27].

**Motion:** the pages I read give no motion timings and no entry direction for a bottom sheet. "Fly in" cannot be checked against them. The kit schema allows only `static` and `linear-width` motion [R].

**Decision for the owner:** keep the bottom sheet entering from the bottom (matches all four kits), or call the example a side sheet or inspector. I have not chosen for them.

## 4. Placement by device and pose

Entry edge is stated only where an official page says it. Otherwise the cell is marked [I] or NF.

| Device / pose | Bottom sheet | Side panel | Dialog / alert | Tab bar | Sidebar / rail / drawer |
|---|---|---|---|---|---|
| iPhone portrait (compact) | Rises from bottom [I]; the edge is not stated on the pages read | `.inspector` becomes a sheet [O32] | Centered [I] | Bottom, floats [O3] | NF |
| iPhone landscape (compact height) | Full-screen cover [O30] | Same as a sheet [O30] | Centered [I] | NF | NF |
| iPad, regular width | Centered page or form sheet [O1, O37] | Trailing column [O32] | Centered [I] | Top; can become a sidebar [O3] | Leading edge [O7] |
| iPad, compact width | Sheet with part of the background visible at top [O37] | Sheet [O32] | Centered [I] | Top [O3] | Leading; collapses to a stack [O35] |
| Duo closed (outer, compact) | Buttons in a vertical bar on the side [O38, O39] | Sheet [O32] | [I] | Vertical bar on the side [O2] | Columns collapse to one stack [O38] |
| Duo book (partly folded) | Slides over; does not rest in the fold [O39] | Sheet [I] | Moves to the trailing side [O40] | Vertical, on the side [O2] | Columns tile 50/50 [O40] |
| Duo open (inner, regular) | Centered [O38] | Trailing column [O32] [I for Duo] | Adapts to the pose [O38] | Sidebar placement is optional [O38] | Sidebar optional [O38] |
| Duo tabletop or seated | NF | NF | Top region for distance viewing; bottom for controls [O40] | NF | NF |
| Android compact (phone; folded foldable) | Bottom, `ModalBottomSheet` [O10, O11] | Modal side sheet [O16] | Centered [I] | Navigation bar, bottom [O10] [I for the edge] | None |
| Android medium, 600–839 dp | Bottom sheet [O11] | Standard side sheet [O16] | Centered [I] | Navigation rail [O10] | Rail [O10] |
| Android expanded, 840–1199 dp | Bottom sheet [O11] | Standard side sheet [O16] | Centered [I] | Rail or drawer [O10] | Navigation drawer [O13] |
| Android foldable, book posture | NF | NF | Keep dialogs and pop-ups off the fold [O14] | NF | Split content left and right [O14] |
| Android foldable, tabletop | NF | NF | Keep dialogs and pop-ups off the fold [O14] | NF | Split content top and bottom [O14] |
| Web, MUI | Drawer anchor `bottom` [O18, O19] | Drawer anchor `right` [O18] | `Dialog`, centered [O20] | `BottomNavigation` [O21] | Permanent drawer recommended on desktop [O18] |
| Web, shadcn | `Drawer` [O28] or `Sheet` side `bottom` [O27] | `Sheet` side `right` [O27] | `Dialog` [O26] | NF | `Sidebar` [O26] |
| macOS | Card floats over parent window [O1] | NF | Alert [O5] | NF | Leading [O7]; toolbar top [O8] |

Windows is not covered by this research.

## 5. What already exists in Playout

- `kits/components/README.md` and `schema.json`: revision schema v1 with 35 node types, 17 facts with unit and source, drawing states (`rest`, `focus`, `disabled`), and motion that is `static` or `linear-width` only [R].
- `kits/components/swiftui.json`: 35 parts, one per node type. Every part has `motion: static`. Sources cite Playout as publisher, not Apple. The `sheet` part has detents `medium` and `large`, and no edge, side or anchor [R].
- `kits/components/swiftui.json`, `alert` part: says a confirmation dialog is a small card anchored to its control, with no Cancel. That matches iPad and Mac. On iPhone, `confirmationDialog` is an action sheet [O36, R]. Not verified for iPhone.
- `kits/components/swiftui.json` is the only components kit. There are no Compose, MUI or shadcn files.
- `guidance/wire.md`: `sheet` has `detent` medium or large. `alert` has `style` alert or dialog, and `from`. `panes` have roles sidebar, content and detail. No edge, side or placement field [R].
- `src/core/wire.js`: the kit path maps `sheet` and `alert` to `card` (`kitPrimitive`), so presentations are drawn as in-flow cards. Motion uses `kitMotion` with from, to and duration [R].
- `kits/devices/`: seven targets (iphone, duo, ipad, android-fold, web, mac, windows) with 32 states. `duo.json` cites Apple's Duo tech talks for sheets and alerts [R].

## 6. What is missing

- Side panel and side sheet parts. There is no inspector node.
- An edge or placement field on any part, and an entry motion other than linear width.
- A tab bar that can sit at the bottom, top or side. `tabs` has no position.
- Neutral parts for toast (only an in-flow `banner`), FAB, popover and menu, checkbox, radio, slider, date picker, table, search field and badge.
- Kit files for Compose M3, MUI and shadcn.
- Official links per entry. `swiftui.json` cites only Playout as publisher.

## 7. Plan for the kit

1. **Owner decision first:** bottom sheet from the bottom, or the example becomes a side sheet or inspector.
2. **Schema v2:** add `place` (region: top, bottom, leading, trailing, center, fill, anchored) and `enter` (edge plus motion: slide, fade, none) per device and pose. Key the overrides to the seven device targets and their states. Add `kit` (optional) and `source` (URL) per entry. Keep the existing facts.
3. **Library files:** one JSON per kit under `kits/components/`: `swiftui.json` (exists; to be updated), then `compose-m3.json`, `mui.json` and `shadcn.json`. Each entry maps a neutral name to the real name, its placement, and its official link. A spec names a kit, or none.
4. **Mock:** `src/core/wire.js` draws each neutral component with the placement from §4. A bottom sheet is drawn at the bottom and a side sheet on the side. Accuracy is shape and position, not exact visuals.
5. **Tests:** the schema validates; every entry has a link; every neutral component maps to a real name in at least one kit or is marked optional; the placement table covers all seven device targets.
6. **Order:** SwiftUI and Compose first (the most common mobile pair), then MUI and shadcn.

## 8. Could not confirm

- The edge a SwiftUI sheet enters from on iPhone. The pages I read do not state it.
- Motion timings and entry directions for any kit.
- Compose dialog placement; navigation rail edge; the Compose class names marked † (`TopAppBar`, `NavigationBar`, `TextField`, `Switch`, `Slider`, `RadioButton`, `IconButton`, `SegmentedButton`, `FloatingActionButton`, `Chip`).
- The MUI `Dialog` default transition. The official API page lists `Collapse` [O20]; I could not reconcile that with the MUI transition docs. Check before use.
- The shadcn `Sheet` default side and the `Drawer` default swipe direction. Neither is stated on the pages I read [O27, O28].
- SwiftUI names marked †: `Slider`, `DatePicker`, `Table`, `.searchable`, and the iOS checkbox.
- Official point and dp sizes for tab bars, toolbars and bottom sheet heights. I have only the M3 side-sheet numbers and the Compose breakpoints.
- Per-device sheet edges on Duo. Apple states the behavior, not the edge.
- Windows, and kits beyond the four.

## Sources

- [O1] Apple HIG, Sheets: https://developer.apple.com/design/human-interface-guidelines/sheets
- [O2] Apple HIG, Designing for iPhone Duo: https://developer.apple.com/design/human-interface-guidelines/designing-for-iphone-duo
- [O3] Apple HIG, Tab bars: https://developer.apple.com/design/human-interface-guidelines/tab-bars
- [O4] Apple HIG, Popovers: https://developer.apple.com/design/human-interface-guidelines/popovers
- [O5] Apple HIG, Alerts: https://developer.apple.com/design/human-interface-guidelines/alerts
- [O6] Apple HIG, Action sheets: https://developer.apple.com/design/human-interface-guidelines/action-sheets
- [O7] Apple HIG, Sidebars: https://developer.apple.com/design/human-interface-guidelines/sidebars
- [O8] Apple HIG, Toolbars: https://developer.apple.com/design/human-interface-guidelines/toolbars
- [O9] Apple HIG, Lists and tables: https://developer.apple.com/design/human-interface-guidelines/lists-and-tables
- [O10] Android Developers, Material components in Compose: https://developer.android.com/develop/ui/compose/components
- [O11] Android Developers, Bottom sheets: https://developer.android.com/develop/ui/compose/components/bottom-sheets
- [O12] Android Developers, Dialog: https://developer.android.com/develop/ui/compose/components/dialog
- [O13] Android Developers, Navigation drawer: https://developer.android.com/develop/ui/compose/components/drawer
- [O14] Android Developers, Learn about foldables: https://developer.android.com/guide/topics/large-screens/learn-about-foldables
- [O15] Android Developers, Use window size classes: https://developer.android.com/develop/ui/compose/layouts/adaptive/use-window-size-classes
- [O16] Material Design 3, Side sheets: https://m3.material.io/components/side-sheets
- [O17] Material Design 3, Side sheet specs: https://m3.material.io/components/side-sheets/specs
- [O18] MUI, Drawer: https://mui.com/material-ui/react-drawer
- [O19] MUI, SwipeableDrawer API: https://mui.com/material-ui/api/swipeable-drawer
- [O20] MUI, Dialog API: https://mui.com/material-ui/api/dialog
- [O21] MUI, Material UI components: https://mui.com/material-ui/all-components
- [O22] MUI, Popover: https://mui.com/material-ui/react-popover
- [O23] MUI, Snackbar: https://mui.com/material-ui/react-snackbar
- [O24] Apple HIG, Segmented controls: https://developer.apple.com/design/human-interface-guidelines/segmented-controls
- [O25] Apple HIG, Toggles: https://developer.apple.com/design/human-interface-guidelines/toggles
- [O26] shadcn/ui, Components: https://ui.shadcn.com/docs/components
- [O27] shadcn/ui, Sheet: https://ui.shadcn.com/docs/components/base/sheet
- [O28] shadcn/ui, Drawer: https://ui.shadcn.com/docs/components/base/drawer
- [O29] shadcn/ui, Popover: https://ui.shadcn.com/docs/components/base/popover
- [O30] Apple SwiftUI, sheet(isPresented:onDismiss:content:): https://developer.apple.com/documentation/swiftui/view/sheet(ispresented:ondismiss:content:)
- [O31] Apple SwiftUI, Modal presentations (detents, alerts, confirmation dialogs): https://developer.apple.com/documentation/swiftui/modal-presentations
- [O32] Apple SwiftUI, inspector(isPresented:content:): https://developer.apple.com/documentation/swiftui/view/inspector(isPresented:content:)
- [O33] Apple SwiftUI, popover(isPresented:attachmentAnchor:arrowEdge:content:): https://developer.apple.com/documentation/swiftui/view/popover(ispresented:attachmentanchor:arrowedge:content:)
- [O34] Apple SwiftUI, TabView: https://developer.apple.com/documentation/swiftui/tabview
- [O35] Apple SwiftUI, NavigationSplitView: https://developer.apple.com/documentation/swiftui/navigationsplitview
- [O36] Apple SwiftUI, confirmationDialog(_:isPresented:titleVisibility:actions:): https://developer.apple.com/documentation/SwiftUI/View/confirmationDialog(_:isPresented:titleVisibility:actions:)-46zbb
- [O37] Apple UIKit, UIModalPresentationStyle.pageSheet: https://developer.apple.com/documentation/uikit/uimodalpresentationstyle/pagesheet
- [O38] Apple Tech Talk 111461, Prepare your app for iPhone Duo: https://developer.apple.com/videos/play/tech-talks/111461
- [O39] Apple Tech Talk 111466, Design for iPhone Duo: https://developer.apple.com/videos/play/tech-talks/111466
- [O40] Apple Tech Talk 111463, Strike a pose with adaptive layouts on iPhone Duo: https://developer.apple.com/videos/play/tech-talks/111463
- [O41] Android Developers, androidx.compose.material3 package reference: https://developer.android.com/reference/kotlin/androidx/compose/material3/package-summary

Compose window size classes (O15): compact under 600 dp width; medium 600–839 dp; expanded 840–1199 dp; large 1200–1599 dp; extra-large 1600 dp and up. Height: compact under 480 dp; medium 480–899 dp; expanded 900 dp and up.
