# PL-123: Gap children lose their parent reference on an engineering stop

Bug

## Current behavior

Since PL-076 a gap child carries the parent's engineering references, but raiseEngineeringStop (src/core/engineering-refs.js ~583) only accepts the child's own refs, so a stop citing a parent ref loses its id and owner. The handed-off path of resolveProfileForPrompt (profile-http.js ~1145) silently drops the profile block when a gap child's snapshot revision is missing; a corrupted revision file throws a raw JSON error that doesn't name the revision; and gap children opened before PL-076 still read live engineering settings. Found by the PL-076 run and review, 2026-12-05.

## Desired behavior

An engineering stop in a gap child keeps the cited parent reference and its owner; every missing or unreadable pinned revision stops the stage naming it; older gap children are flagged or given their parent's context.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): older gap children (opened before PL-076, so no `engineeringContext`) are flagged, not backfilled. Their research and build engineering blocks carry a note saying the records are today's settings and to raise an engineering stop on a conflict. Backfilling was rejected because the parent's accepted records were never snapshotted, so any backfill would still be today's settings presented as the parent's.

## Definition of done

```gherkin
Scenario: Stop keeps the parent reference
  Given a gap child pinned to its parent's engineering references
  When its build raises an engineering stop citing a parent reference
  Then the stop names that reference and routes to its owner
```
