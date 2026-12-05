# PL-197: The refactor board: a whiteboard of how other apps do it, compared with yours

Enhancement

## Desired behavior

Asked by Lane, 2026-12-05 10:15 (stylized layouts; UI research and refactor; send refactor to backlog). Built on the Windows desktop (DESKTOP-AM157V8) and merged back on the Mac.

The refactor research (PL-196) opens as a board that is more visual than Playout's other canvases: a whiteboard and mood board. Groups of real screens from other apps (images with the app's name and source), the person's current screens in their own group, stickies that say what each competitor does differently and where the current version breaks convention, and curved arrows linking a sticky or a pattern to the screens it is about. The person pans and zooms through it. The board's layout is data (cards, stickies, images, arrows with from/to anchors), written by the research agents and laid out readably by Playout. Take Content Studio's board (Lane's `content-studio` project on the desktop) as the visual inspiration: stickies, curved connectors, loose grouping, while keeping Playout's design tokens. Images are shown from the stored files; nothing on the board runs scripts.

Decided 2026-12-05 by the orchestrator for Lane (daytime run; Lane may change it): the board is its own canvas module with its own data file, not a reuse of the concepts canvas, because it needs free placement, stickies and connectors.

Decided 2026-12-05 by the orchestrator for Lane (daytime run; Lane may change it): `board.json` holds no coordinates. The research says what is on the board (groups, cards, stickies, arrows with from/to anchors) and Playout lays it out: "Yours" on the left, pattern stickies in the middle, one group per app in up to three columns, arrows as curves between the facing sides. Agents cannot misplace or overlap things, and hand placement (x and y per group) can be added later as optional fields. The shape is in docs/REPOSITORY-FORMAT.md, section 5.

Decided 2026-12-05 by the orchestrator for Lane (daytime run; Lane may change it): stickies stay in Playout's grays (no yellow), tilted a little, so the board keeps Playout's tokens while reading as a whiteboard; the board opens only from its address (/p/<project>/f/<feature>/refactor) until PL-196 adds the way in. It opens fitted to the window when sticky text is still at least 11px that way; otherwise it opens on "Yours" and the first pattern at a zoom where sticky text is at least 11px (100% on a 1440-wide window, 65% on a phone), with Fit one click away. Long arrows go through the gaps between groups instead of across them; an arrow too short to see attaches from the side.

```gherkin
Scenario: Board shows examples and yours
  Given refactor research for "onboarding" found 5 apps
  When I open the refactor board
  Then I see my current screens in one group and each app's screens in its own group with its name and source
```

## Desired user experience and UI

Large pannable board. Left cluster: "Yours" with current screens. Other clusters: one per app (3-8), each with 2-4 screen images and a sticky ("Asks for name after value, not before"). Pattern stickies in the middle with curved arrows to examples. A legend: sticky = finding, arrow = "this example shows it". See wireframe.html.

## Definition of done

```gherkin
Scenario: Board shows examples and yours
  Given refactor research for "onboarding" found 5 apps
  When I open the refactor board
  Then I see my current screens in one group and each app's screens in its own group with its name and source

Scenario: Stickies and arrows
  Given a finding that the current version asks for an account before showing value
  When the board is drawn
  Then a sticky states it and a curved arrow points to my screen it is about

Scenario: Navigate
  When I pan and zoom the board
  Then it moves smoothly and stays readable
```
