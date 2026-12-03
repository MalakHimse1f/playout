# How this team wants specs made

Rules for Playout's agents on this project. The repository's own `AGENTS.md` covers how code is written.

## Specs
- Scenarios are written as Given, When, Then.
- One page per slice. A scenario is at most six lines.
- Words on screen are part of the spec: write the real label, not "a button".

## Scope
- We estimate in days. The allowance for one slice is in `playout.json`.
- Everything the brief lists is required in the first slice. Cut extras first.
- No notifications, widgets, charts, accounts, sharing or sync unless the brief asks.

## States
- Every screen says what it shows when it is empty.
- Data is on the device, so loading and offline do not apply. Say so once, do not repeat it per scenario.
- An error state is needed only where the user can enter something invalid.

## Engineering's side
- Storage, data model, navigation code and tests are engineering's. Never ask product to choose them.
- Stop and ask engineering when: a scenario cannot be built with system components; a rule about dates or weeks is unclear; anything would need a new dependency.

## Sign-off
- A named engineer signs off anything that changes the data model after first release, or asks for a permission.
