# PL-618: Applying a kit preset trusts approvals sent in the request, so one approval marked owner passes from any seat

Bug
Category: Minor bugs
Parent: PL-612
Serves: Better tools
Changes: Settings/component kits

## Current behavior

Found by the review of PR #11, the PL-612 Owner seat (2026-12-10). This was already the case before PL-612. Applying a kit preset checks playbook part ownership against the approvals that come in the request. Since PL-612, one approval there marked with the Owner seat passes every part, whatever seat the person sending it sits in. Only the person running Playout can use that route, so no visitor can use it.

## Desired behavior

Part ownership for a kit preset is checked against approvals Playout recorded, never against ones sent with the request.

## Definition of done

```gherkin
Scenario: Forged approval
  Given the person running Playout sits in the product seat
  When they apply a preset that changes engineering-owned parts and send an approval marked owner
  Then the preset is refused
```
