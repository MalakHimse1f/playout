# Layout and UI patterns: foldables and iPhone Duo first

Research scout note, 2026-12-03. Read this file, not the sources, for the answers.

**Mobbin: connected and used (second pass, 2026-12-03).** 14 searches (12 screen, 2 flow). Mobbin's platform filter is iOS or web only, so Android was not searched on its own. **No foldable, iPhone Duo, or tablet-size screen came back**; the foldable and iPad queries returned iPhone-width screens. Mobbin observations are in the "Mobbin: what real screens show" section and are tagged `[A]`. Named-app examples from Apple or Google's own pages (Mail, Notes, Keynote, News, App Store, iOS Settings, Google's Reply sample) stay `[O]`.

**Tags.** `[O]` official (Apple, Google/Android, Material, or a government design system; link given). `[T]` third-party write-up, not official, treat as weak. `[kit]` a claim from this repo's `kits/devices/` (the repo's own description, not verified against the source). `[I]` my inference from the official text. `[A]` observed in a named Mobbin screen (app named; screenshots read only, none saved to the repo).

**Sources read:** Apple HIG "Designing for iPhone Duo" (dated 2026-09-09), Apple "Preparing your app for iPhone Duo", Apple tech talk 111463 "Strike a pose with adaptive layouts on iPhone Duo", Apple HIG split views, sidebars, lists and tables, settings, onboarding, searching, search fields, layout; Apple NavigationSplitView and NavigationStack docs; Android adaptive-apps guides (list-detail, canonical layouts, learn about foldables, make your app fold aware, handle configuration changes, adaptive do's and don'ts); Material 3 canonical layouts (list-detail, supporting pane), layout parts, navigation rail; GOV.UK, USWDS, ONS breadcrumb guidance; Vaadin master-detail.

---

## Answers to the two scenarios

### Scenario 1: Settings, three levels deep (Personalization > Display > Text size)

Short version: **the platform default is one level per Back press on a phone, and a Back press that stays inside the detail column on a wide screen. On Android two-pane layouts the default Back does not pop one level; it can skip levels or leave the flow.** Details per platform:

**iPhone (compact, and iPad in Slide Over)**
- The system collapses the split view into one stack. `[O]` "with narrow sizes like on iPhone ... the navigation split view collapses all of its columns into a stack, and shows the last column that displays useful information." https://developer.apple.com/documentation/SwiftUI/NavigationSplitView
- Back removes the top view, one at a time: `[O]` "remove views using built-in, platform-appropriate controls, like a Back button or a swipe gesture." https://developer.apple.com/documentation/swiftui/navigationstack
- So level 3 back goes to level 2, then to the root. `[I]` from the two quotes above.

**iPad and open iPhone Duo (regular width)**
- The sidebar (level 1) stays put. The detail column holds its own NavigationStack. Level 2 and level 3 push inside the detail column, and Back pops only inside it. `[O]` Apple's pattern is a NavigationStack in the detail pane of a split view: "Selecting an article ... pushes the selected article onto the navigation stack." https://developer.apple.com/tutorials/app-dev-training/displaying-multi-column-navigation
- Apple advises: "show no more than two levels of hierarchy in a sidebar. When a data hierarchy is deeper than two levels, consider using a split view interface that includes a content list between the sidebar items and detail view." `[O]` https://developer.apple.com/design/human-interface-guidelines/sidebars
- `[I]` Whether the Back control leaves the detail column and goes to the sidebar when the detail stack is at its root is not stated in the pages read. Not confirmed.

**Open iPhone Duo (inner display, regular width)**
- Same as iPad: the split view expands and the detail column keeps its own stack. `[O]` "On iPhone Duo, a split view expands on the inner display and collapses to a single pane on the outer display." https://developer.apple.com/design/human-interface-guidelines/designing-for-iphone-duo
- Fold to closed: the split view collapses to one pane, showing the last column with useful content. Level 3 stays on top; the list is hidden. `[O]` (collapse rule above) plus `[I]` that the stack survives the fold, since Apple says to "keep functionality and the state of elements the same between displays." `[O]`
- Unfold again: the split view returns with the detail on the right. `[I]`
- Apple tip: to choose which column is shown when collapsed, set `preferredCompactColumn`. `[O]` https://developer.apple.com/documentation/SwiftUI/NavigationSplitView

**Android phone (compact, medium)**
- One pane. Level 3 is a normal back-stack push and Back goes one level down. `[O]` "On compact and medium window size classes, apps display a single pane; and so, navigation to any destination displays one pane." https://developer.android.com/develop/adaptive-apps/guides/get-started-with-adaptive-apps
- Default back in Compose's `NavigableListDetailPaneScaffold` is `PopUntilScaffoldValueChange`. In single-pane layout: "pressing back will skip through content changes within the detail view and return to the list view." `[O]` https://developer.android.com/develop/adaptive-apps/guides/list-detail
- **Consequence for a settings drill-down:** if levels 2 and 3 both live in the detail pane, the default Back on a phone jumps from level 3 straight to the list, skipping level 2. `[I]` from that quote. A settings drill-down needs `PopLatest` or `PopUntilContentChange` instead. (The same page calls the default "recommended in most cases"; checked 2026-12-03.)

**Android foldable or tablet (expanded, two panes)**
- Two panes: settings list left, detail right. The default Back does not pop level 3 because the layout does not change: "changing the email content in the detailed pane doesn't alter the underlying layout structure. Therefore, the back button might exit the app or the current navigation flow." `[O]` https://developer.android.com/develop/adaptive-apps/guides/list-detail
- So on an open foldable, default Back from level 3 may leave the settings flow. `[O]`+`[I]`. Fix options listed in the official doc: `PopUntilContentChange` ("pressing back will revert to Item 1, regardless of the layout"), `PopUntilCurrentDestinationChange`, or `PopLatest` ("Use this option for back navigation without skipping intermediate states"). `[O]`
- Official note: multi-pane layouts "may create navigation backstacks that are not possible in single-pane layouts ... If the device size changes mid-navigation, this behavior may produce unintuitive results." `[O]`
- Fold from two panes to closed: "the detail pane remains visible and the list pane is hidden." Back then returns to the list. `[O]` https://developer.android.com/develop/adaptive-apps/guides/canonical-layouts
- Unfold from closed detail: "the list and detail are shown together, and the list indicates that the item corresponding to the content in the detail pane is selected." `[O]` (same page)
- Folding is a configuration change. Default behaviour: "configuration changes recreate the app activity, and all activity state is lost." Save state in `onSaveInstanceState()` or a ViewModel. `[O]` https://developer.android.com/develop/adaptive-apps/guides/get-started-with-adaptive-apps and https://developer.android.com/guide/topics/resources/runtime-changes.html
- Third-party `[T]` (not official): a developer write-up says `rememberListDetailPaneScaffoldNavigator` keeps the detail item across a fold, and that a nested NavHost in the detail pane gets its own Back handler at the flow root. https://proandroiddev.com/mastering-adaptive-uis-in-jetpack-compose-a-dive-into-navigablelistdetailpanescaffold-b921d8082ebb

**Web SaaS**
- Hierarchy is shown with breadcrumbs, not with a stack. GOV.UK: use breadcrumbs "when you need to help users understand and move between the multiple levels of a website." `[O]` https://design-system.service.gov.uk/components/breadcrumbs
- USWDS: "Breadcrumbs allow a user to navigate 'up' to a parent section instead of 'Back' to the previous page." `[O]`; "a mobile-friendly breadcrumb may show only a page's direct parent." `[O]` https://designsystem.digital.gov/components/breadcrumb
- ONS: "Research has shown users do not often trust the browser back button" in linear transactions, so a single "back" link is used. `[O]` https://service-manual.ons.gov.uk/design-system/components/breadcrumbs
- Multi-level two-pane: Vaadin nests master-detail layouts and collapses the outermost level first when space runs out. `[O]` https://vaadin.com/docs/latest/components/master-detail-layout
- `[I]` For a web settings page: left section list + content, deep pages get a route per level and a breadcrumb plus in-app back link. Each level is a URL so browser Back and deep links work.

**Mobbin (scenario 1):** no screen shows a third settings level on any device. See the Mobbin section.

**Where Playout's guidance and kits stand on scenario 1:** nothing in `guidance/` or `kits/` describes a third level or the Back behaviour. The gap is real. See the contradictions section.

---

### Scenario 2: A single long list on two panes, one kind of item

Facts first:
- On an open Duo, lists that scroll "don't displace": `[O]` Apple tech talk 111463 "Continuous scrolling content like articles, feeds, documents, and lists don't displace." https://developer.apple.com/videos/play/tech-talks/111463 and the HIG Duo page: "Articles, feeds, documents and lists that scroll continuously do not displace."
- Apple's Mail example is the same item type split into list and message: "Mail, for example, shows either a list of emails (primary) or an email (secondary) when the device is closed. When it's open, it shows both side by side." `[O]` https://developer.apple.com/design/human-interface-guidelines/designing-for-iphone-duo
- Android: "Use a two-pane layout to browse collections and switch between items quickly." Medium width: "Use a single-pane layout for information-dense content or deep focus." `[O]` https://m3.material.io/foundations/layout/canonical-examples/list-detail
- Material: "For content with a parent-child relationship, use a list-detail layout instead" (supporting pane is for secondary content "only meaningful in relation to the primary content"). `[O]` https://m3.material.io/foundations/layout/canonical-examples/supporting-pane

Options, each with a trade-off:

| Option | Shape | Trade-off | Basis |
|---|---|---|---|
| A. Mail-style list-detail | Left: list. Right: selected item (or empty state until a row is picked) | Needs a real item to show and an empty state on open. Best for browsing. | `[O]` Mail example; Android empty detail state on unfold |
| B. Single list across the whole width | Rows run across both halves; no second pane until tap | Text crosses the hinge. Android: "text overlaying the fold can be hard to read." Scroll content is exempt from the no-cross rule. | `[O]` Android learn-about-foldables; `[O]` Apple "do not displace" |
| C. Two-column grid split at the centre | Items in two even columns | Only suits cards or short tiles, not text rows. Reading order is unclear. Apple: "prefer an even number of columns so content divides cleanly." | `[O]` Apple Duo HIG |
| D. Section index + items | Left: sections or facets of the same list (A–Z, month). Right: items in that section | Adds a level. Apple allows an extra level on the inner display "if it makes sense for your content." | `[O]` Apple Duo HIG |
| E. Supporting pane | Left (about two-thirds): list. Right: context of the same type (recent, related) | Needs real secondary content. Material says supporting content must be meaningful relative to the primary. | `[O]` Material supporting pane |
| F. Stay single pane | One list at every width | Wastes width. Official for medium width and dense content. Lowest risk. | `[O]` Material list-detail, medium |

`[I]` Recommendation for "one long list of one type": use A when the open width is expanded (Android 840 dp+, iOS regular width), F when it is medium (Android 600–839 dp). Do not force a fixed 1/2 split; Apple says split views adapt their widths to the fold. Keep the list whole and never split it across the hinge (scrolling content is exempt, so B is allowed, but read it as text across a fold).

---

## Mobbin: what real screens show (2026-12-03)

Source: Mobbin search results, read in this session only. Screens are static and iPhone-width (iOS) or desktop-width (web). Coverage: no Android, iPad, foldable, tabletop or iPhone Duo screen. Phone-width drawer: Obsidian's file list slides over the open note `[A]`.

Per screen type (`[A]` = observed in the named app; nothing here is inferred unless marked):
- **Settings, phone:** grouped sections with headers; rows with value and chevron; back arrow top-left; Log out at the bottom (Klook, Citi Bike, Shopify). A choice inside settings opens a sheet over the page with Cancel and Save, then closes back to the page (Reddit, Community Guide > Header layout). Option pages use radio rows (Phantom Developer Settings). Settings open as a sheet with a grab handle (Copilot). Sub-page with a live preview on top (Notion Mail, Swipe Settings). Save top-right on an edit page (MacroFactor, Shortcuts).
- **Settings, web:** section list left, content right: folk, Plausible (a "Back to sites" link above), Searchable (in a modal). Contra puts a section list in a second column inside the content area. Spellbook uses one long column of grouped rows.
- **Long list and detail, web:** three columns: app nav, narrow list, detail panel. Productboard Feedback (selected row highlighted, detail fields on the right), Braintrust Patterns, Microsoft Loop (page tree and document), Expensify (list dimmed behind the open item's detail).
- **Long list, phone:** full-width rows in a sheet under a search field: Airbnb destination search, Lloyds alphabetical list (rank names). One list, no split.
- **Detail, phone:** back arrow and title, then stacked content. Long text collapses into accordions (AllTrails: "When to visit", "Fees"). Hours expand inline (DoorDash). A map, then sections (Airbnb "Getting there").
- **Feed, phone:** tabs at top (TradingView: For you / Editors' picks / Following; AllTrails: You / Community / Following); one column of cards; floating bottom tab bar (AllTrails, TradingView). TikTok: top tabs over a two-column grid of tiles.
- **Profile, phone:** avatar, name, stats row, row list, then content tabs (AllTrails: Photos / Reviews / Feed / Completed; Medium: Home / Reposts / Activity / Lists / About). OpenTable: stats in three equal columns.
- **Onboarding, phone (flows):** Lloyds, 13 screens: welcome card with privacy text and a full-width button; "Are you new?" radio list with Next disabled until a choice; a step checklist with done, current and locked states. bunq, 15 screens: checkbox groups with "Select all"; form steps with a 3-step indicator and a Back link.
- **Search, phone:** field at top with cancel or camera icon. Klarna: recent searches, then a featured list. Airbnb: suggestion rows (icon and two-line label) in a sheet.
- **Editor, phone:** formatting toolbar as a bar above the keyboard (stoic.); block-tool bar at the bottom with Close and Next on top (Medium); suggestion chips and an "Ask for changes" field at the bottom (ChatGPT, edit screen).
- **Dashboard, web:** KPI cards in a row, charts in a two-column grid (folk, Partnership dashboard); a three-column chart grid under a top filter bar (Braintrust); KPI row with a full-width chart (Retool, app preview inside its builder).
- **Checkout and payment, phone (flows):** Bird: saved methods list, "Add payment method" rows, promo-code row, radio or check picker. Blackbird: summary with a toggle and a two-tile row (Tip, Payment), then a primary slider button "Checkout"; payment choice in a bottom sheet with a toggle and a "Payment method" row, then a "Choose card" radio list.

**Scenario checks (Mobbin)**
- **Three levels of settings (scenario 1):** no Mobbin screen shows a third level pushed onto a stack. Closest: Productboard (web) Settings, with nav, then a list of Drivers, then a right-hand drawer with "Revenue Impact" fields; breadcrumb "Settings / Drivers" at the top; the list stays visible and partly covered by the drawer `[A]`. On phone the deepest settings step seen is a sheet over a settings page (Reddit), closed with Save or Cancel, not a push `[A]`. What Back does on a device split: not visible in any screen. `[I]` A right-hand drawer over a list is the web equivalent of a third level; the screenshots do not say what Back does.
- **Long list of one type (scenario 2):** the list stays in a narrow column and the open item opens in a second column (Productboard, Braintrust, Microsoft Loop, Expensify) `[A]`. No Mobbin screen shows one long list split across both halves of a wide or folded screen. `[I]` The web examples support list plus detail; they do not show a split list.

---

## Patterns by screen type

Wireframe notation: `[ ]` a pane, `|` a fold or hinge, `>` a push, `≡` the bar. Official source tags follow each row.

### Lists
```
iPhone / folded Duo:   [≡ Title   +]          (large title, one column)
                       [ Row         > ]
                       [ Row         > ]
                       [≡ tab] [≡ tab]         (tab bar, bottom on iPhone)
Duo open, split:       [ Sidebar | Row  > ]   [ Detail ]
Android foldable open: [ List      | ] [ Detail (selected row) ]
```
`[O]` Apple lists: "a table that helps people navigate through a hierarchy persistently highlights the selected row." https://developer.apple.com/design/human-interface-guidelines/components/layout-and-organization/lists-and-tables

### Detail
```
Phone:   [≡ < Back   Title]  (one pane; Back returns to list)
Two pane:[ List ] | [≡ Title  Actions ]   (no Back in two-pane detail)
```
`[O]` Material: "Back button: Appears in detail view only for single-pane layouts." https://m3.material.io/foundations/layout/canonical-examples/list-detail

### Settings
```
Phone, 3 levels:  [Settings] > [Display] > [Text size]        one stack, Back pops one
Duo / tablet:     [Sections | Display list | Text size ]       sidebar stays; detail stacks
Android 2-pane:   [Sections] | [Display > Text size]          default Back may leave flow
```
`[O]` Apple: "iOS Settings uses a hierarchy of lists to help people choose options." https://developer.apple.com/design/human-interface-guidelines/components/layout-and-organization/lists-and-tables . `[O]` "Minimize the number of settings" and "prefer letting people modify task-specific options without going to your settings area." https://developer.apple.com/design/human-interface-guidelines/settings

### Forms
```
Phone:   [≡ Cancel   Title   Save]  field / field / field  (sheet)
Duo open: fields in one column, centred on the inner display; no field across the fold
```
`[kit]` `kits/devices/duo.json` (book state): "Sheets slide over so they do not rest in the fold" and "keep interactive elements away from the hinge"; the kit cites Apple's Duo guidance but I did not see these exact lines on Apple's page. `[I]` for field layout. Apple forms page was **not found** in this pass.

### Search
```
Phone:  [≡ Title          🔍 ]   or   tab bar: [Home][Search]
Duo:    search in top bar of the list pane; results fill the detail
```
`[O]` Apple: "If search is important, give it a primary position ... search is a dedicated tab" and "place search at the bottom if there's room." https://developer.apple.com/design/human-interface-guidelines/searching and https://developer.apple.com/design/human-interface-guidelines/components/navigation-and-search/search-fields

### Media (video, audio)
```
Duo seated (partly folded, portrait): [ video  ]  -- upper region, content seen at a distance
                                      [ controls ]  -- lower region, interactive
Duo book (landscape):                 [ video ] | [ transcript ]   (playback stays off the hinge)
Android tabletop:                     [ playback ] / [ controls  ]  (playback above the fold)
```
`[O]` Apple tech talk 111463: video "fills the upper half with playback controls below" in the seated pose (kit says the same). `[kit]` Android tabletop note in `kits/devices/android-fold.json`: "Put playback above the fold and controls and supporting content just below it." It cites Android's make-your-app-fold-aware page; I did not find that exact line there. Note the Apple tech talk also says Podcasts uses an arrangement view with "Now Playing" and "transcript".

### Onboarding
```
Phone:  [full-screen step, one action]  o o o  [Continue]
Duo:    same steps, one column on closed; centred on open (no split)
```
`[O]` Apple onboarding: "design a flow that's fast, fun, and optional." and "Teach through interactivity." https://developer.apple.com/design/human-interface-guidelines/onboarding . Fold-specific onboarding: not found.

### Dashboards and feeds
```
Phone:       [≡ Title]  [card] [card] [card]          single column
Medium:      [card][card]  (feed grid)                 Material feed
Duo open:    [ card ][ card ] | [ card ][ card ]      even columns; no card across the fold
```
`[O]` Material feed: "arrange elements like cards in a configurable grid." https://m3.material.io/foundations/layout/canonical-layouts . `[O]` Apple: "prefer an even number of columns." Web dashboard pattern: observed on Mobbin (`[A]`, see the Mobbin section).

### Tables
```
Phone:    list-style rows (no columns)
Duo open: [ Sidebar | Mail-style table | Detail ]        (Mail in iPadOS uses a table in a split view)
Android:  table in expanded layout; not found in this pass
```
`[O]` Apple: "several apps — such as Mail in iPadOS and macOS — use a table within a split view." https://developer.apple.com/design/human-interface-guidelines/components/layout-and-organization/lists-and-tables

---

## Platform cards

### iPhone Duo (official, poses from the repo kit checked against Apple)

Apple's Duo HIG is dated 2026-09-09 and names these ideas: poses, reserved regions (the folding region and the cameras), split views that adapt, arrangement views, and vertical controls. Apple does not name the poses "tabletop" or "book": it uses "partially folded like a book" and "placed down on a surface". The repo kit calls the flat-on-table pose "seated".

| Pose | Width class | Bars | Layout rule (Apple unless tagged) |
|---|---|---|---|
| Closed, portrait (outer display) | compact | vertical bar on trailing side | one pane; split view collapses; Back at top of the bar `[O]` |
| Closed, landscape | compact | vertical bar | same as closed; overflow bottom-up `[O]` |
| Open, landscape | regular | vertical bar on trailing side | two panes; Apple says controls "remain on the side in landscape" `[O]`; the kit says sidebar and content columns keep horizontal bars and the detail column uses the vertical bar `[kit]` |
| Open, portrait | regular | horizontal top and bottom | "the one pose with standard horizontal bars" `[O]` |
| Partially folded, like a book (landscape) | two regions | vertical | split views give two equal-ish columns; keep interactive elements off the hinge; scrolling content does not displace `[O]` |
| Partially folded, seated (portrait) | two regions | horizontal (bottom controls) | overlay arrangement: primary in bottom part, secondary in top part `[O]` |
| Tent (outer display, landscape) | compact | vertical | Apple names "standing on its edges" as a pose; the kit's StandBy and photo-facing description is `[kit]`, not seen on Apple's page |

The bar is not always on the right. When two apps share the inner display side by side, each puts its controls along its outer edge, so the left app has them on the left. `[O]` Apple Duo HIG, vertical controls. (Checked 2026-12-03.)

Duo wireframes:
```
Closed (compact):     [ one column  ]  |≡|    <- bar on trailing side
Open landscape:       [ sidebar ][ list ][ detail ] |≡|  <- detail keeps vertical bar
Open portrait:        ≡ top bar ≡
                      [ one column, both panes stacked or split by size class ]
                      ≡ tab bar ≡
Book (partly folded): [ left region ] ‖ [ right region ]   (hinge centre excluded)
```
`[O]` The kit diagrams match these rules. `[O]` "Design two layouts, not one per pose: compact width for the outer display, regular width for the inner display." (kit text; Apple says the same: "A compact width layout for the outer display and a regular width layout for the inner display give you the fundamentals for every pose.")

Apple's exact numbers (bar width, hinge angle, folding-region width) are **not published**. The kit's 84 pt bar, 27 pt fold and hinge angles are marked by the kit as estimates. I did not verify them.

### Android phone (official)
- Compact: one pane, bottom navigation bar, single column. `[O]` Material navigation rail guidance: "Compact: Don't use a standard navigation rail ... Use a navigation bar instead." https://m3.material.io/components/navigation-rail/guidelines
- Medium (600–839 dp): one pane recommended, two panes allowed for browsing. `[O]`
- Expanded (840+ dp): two panes, navigation rail. `[O]`

### Android foldables (deepest; official, with the repo kit checked against it)

**Folded (compact):** "Folded, the device is similar to a standard phone; a single column layout with a bottom navigation bar is straightforward but effective." `[O]` https://developer.android.com/develop/adaptive-apps/guides/foldables/learn-about-foldables

**Unfolded flat, portrait:** width depends on the unfolded aspect ratio. Medium: one pane recommended, two panes allowed. Expanded: two panes. `[O]` Material canonical list-detail.

**Unfolded flat, landscape:** "a two-pane layout with a navigation rail makes excellent use of the wide screen." `[O]` learn-about-foldables.

**Tabletop (horizontal fold, half opened):** "Split content into two areas when the device is half opened—top and bottom in tabletop posture." `[O]` learn-about-foldables. "UI controls near the fold can be difficult for users to access, and text overlaying the fold can be hard to read." `[O]`

**Book (vertical fold, half opened):** "left and right in book posture." `[O]` learn-about-foldables.

Android does not expose the hinge angle; the API gives state (FLAT, HALF_OPENED) and orientation, and "animations or logic based on the precise hinge angle must be tuned to the device." `[O]` https://developer.android.com/develop/adaptive-apps/guides/foldables/make-your-app-fold-aware

### Web SaaS
Breakpoint-based. Breadcrumbs for hierarchy, a single back link for linear flows, and nested master-detail for multi-level. Sources: GOV.UK, USWDS, ONS, Vaadin (above). Official web guidance on Duo-like folds: none. `[I]`

---

## Playout today: where the repo agrees and where it contradicts

Read from `kits/devices/duo.json`, `kits/devices/android-fold.json`, `kits/devices/README.md`, `guidance/wire.md`, `guidance/stages/layout.md`, `guidance/stages/build.md`.

**Agrees with official:**
- Duo pose set and bar placement match Apple's Duo HIG: vertical bars on the trailing side in closed and open-landscape, horizontal in open-portrait and seated, "the one pose with standard horizontal bars" matches Apple. `[O]`
- Duo kit says "Back or Close goes at the top of the bar", matching Apple's placement order. `[O]`
- Android foldable kit: folded = single column with bottom navigation; tabletop = playback above fold, controls below. Both match Android. `[O]`
- Build rule "Choose by size class and available width, never by device name" matches Apple: "Don't choose a layout by idiom." `[O]`

**Contradicts or is incomplete:**
1. **Two panes on every wide state.** `guidance/wire.md` line 81 says "Two panes unless the state's rules ask for three" and `guidance/stages/layout.md` line 23 says a wide state "is not a stretched phone screen. Its second pane shows what one tap in the first pane would open." Apple says show an extra level on the inner display "if it makes sense for your content," and Android says medium width should be single-pane for dense content. For a flat single list, the rule forces a detail pane that has nothing to show. Options A–F above give other choices. `[O]` vs repo.
2. **Fixed 1/2 and 1/2 split on open foldable.** `guidance/wire.md` line 81: "On an open foldable prefer 1/2 and 1/2." Apple says split views "adapt their columns' width and margins" to the fold and recommends "a layout container that adapts automatically." Android's book-posture split is left/right, which the kit's 1/2 matches, but a medium-width open screen should be one pane. `[O]`
3. **Regular width = panes.** `guidance/wire.md` line 80: "Regular width (an open foldable, a tablet): panes." Android medium (600–839 dp) is one pane recommended, two panes allowed. Apple's regular width is a split view only where it "makes sense." `[O]`
4. **Settings and Back are not covered.** `guidance/` and `kits/` have no third-level or Back rule. On Android two-pane layouts, the default Back does not pop one level (scenario 1). The repo needs an explicit rule, e.g. "Back pops one level, on every width" and which `BackNavigationBehavior` to use. `[O]` gap.
5. **Kit's book state says "Split views give both columns equal width."** Apple says the system adjusts widths "to match the symmetry of the inner display"; it does not say equal. Minor, but the claim is stronger than the source. `[O]` gap.
6. **Duo kit "Keep interactive elements away from the hinge... Except for scrolling content."** Consistent with Apple's "scroll does not displace." Not a contradiction, but the exception needs the list rule from scenario 2.

---

## What I could not confirm

- **Device layouts (iPhone Duo, foldables, tablets).** Mobbin returned none. Mobbin screens are static: they show what is on screen, not transitions or Back behaviour.
- **Forms and tables on Android and web.** Not found in this pass (Mobbin has no Android-only search). Dashboards on web are in the Mobbin section.
- **Apple forms page** and an Apple onboarding page for Duo. Not found.
- **Whether the Duo Back control leaves the detail column** when a regular-width detail stack is at its root. Not stated.
- **Whether a NavigationSplitView stack survives a fold on Duo without a recreate.** Apple says keep state the same; it does not say the stack is preserved. Tagged inference.
- **Android nested NavHost inside the detail pane and its Back.** Only a third-party write-up describes it. Official pages describe the pop behaviours, not nesting.
- **Apple's word for "tabletop".** Not found; the kit says "seated".
- **Duo numbers** (84 pt bar, 27 pt fold, hinge angles). Apple publishes none; the kit marks them as estimates. Not verified.
- **Expo's Duo ship date** (2026-10-23) is from a third-party blog. I did not verify it and did not use it.
