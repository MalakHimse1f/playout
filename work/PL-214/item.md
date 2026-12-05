# PL-214: Refactor research picks off-topic examples and has loose ends in the Mobbin check, downloads and file names

Bug
Category: Moderate bugs
Parent: PL-196
Serves: Better tools
Changes: flow refactor research

## Current behavior

Since PL-196 (review and real run, 2026-12-05): on a personal-finance onboarding the web examples all came from one gallery (SaaSFrame) and were B2B fintech (Wise Business, Arc, Cake Equity, Duffel), not consumer finance apps like YNAB or Monarch. The Mobbin check and search can't be stopped (a stall takes about 80 s). After "Continue with web sources" once, later runs never check Mobbin again. Visitors still see Start, Try again and Continue (the server refuses them). Example image URLs are fetched without limits, so they can reach localhost or the LAN. An example app named like "Yours Upload" overwrites the person's uploaded screen. The capture plan may type a made-up password into the owner's sign-up form. The throwaway Chrome profile folder is left when Playout exits. "Found 9 apps" shows when 8 are kept.

## Desired behavior

The first point (direct competitors, from at least two sources) moved to PL-212 on 2026-12-05, which changed the examples guidance and check with the board; its scenario below is judged there.


Examples are direct competitors of the product, from at least two sources; Stop ends the Mobbin check at once; the web-sources choice applies to one run; visitors see no run buttons; images download only from public https addresses with a size limit; example file names never collide with the person's screens; the capture never types a password; leftover profiles are removed on start; counts match what is kept.

## Definition of done

```gherkin
Scenario: Direct competitors
  Given a refactor of a personal-finance onboarding without Mobbin
  When the research picks examples
  Then most example apps are consumer personal-finance apps
  And the examples come from at least two sources
```
