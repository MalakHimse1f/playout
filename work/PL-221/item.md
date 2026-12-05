# PL-221: Data and integration contracts travel with each work order

Enhancement
Category: New features
Blocks: PL-226
Serves: Better tools
Changes: Decide/data and integrations card

## Desired behavior

Lane, 2026-12-05: "takes a PM from concept to Engineer ready. If it doesn't do that yet, we have to get it up to that standard"

The audit (docs/research/engineer-ready-audit.md) names missing data and integration agreements as the second readiness gap. The feature export has no field contract or persistence lifecycle, and no versioned API contract.

Each slice gets a Data and integrations decision in Decide. It is either N/A with a reason, or applicable. When applicable, engineering owns it and gives one of two things:

- A link to an existing file in the repo, such as a JSON Schema, OpenAPI or AsyncAPI file, with its version, owner, the operations this slice uses and the failure cases it must handle.
- An engineering record that names entities and fields, where data lives, how long it is kept, and any migration.

A local-only design or an existing repo convention counts when it answers the product behavior. Each work order that touches the data or the interface carries only the part it needs, under a Contract heading. Playout does not invent a contract. When nobody has decided, the ready check says so.

```gherkin
Scenario: A linked OpenAPI file reaches the work order
  Given engineering links api/openapi.yaml version 3.2 for the "POST /checkins" operation
  When the work orders are written
  Then the "Save a check-in" order has a Contract heading naming that file, version and operation
```

## Desired user experience and UI

Decide gets a "Data and integrations" card per slice with three choices: Not decided, N/A, and Applicable. N/A asks for a reason. Applicable offers "Link a file" (repo path picker, version, owner, operations, failure cases) or "Write a record". The card is marked "Engineering owns this" and product seats can comment but not edit.

The ready check gets a line "Data and integrations decided". Each work order shows a short Contract box with the link or the record and its revision. See wireframe.html.

## Definition of done

```gherkin
Scenario: Undecided holds the slice
  Given the slice saves check-ins and the card says Not decided
  When the ready check runs
  Then "Data and integrations decided" fails

Scenario: N/A with a reason passes
  Given engineering marks the card N/A with the reason "Display only, no stored data"
  When the ready check runs
  Then the line passes and the handoff shows the reason

Scenario: Engineering record in the order
  Given engineering writes a record for CheckIn with fields date and createdAt kept on the device
  When the work orders are written
  Then each order that saves or reads check-ins shows that record under Contract

Scenario: Only engineering edits it
  Given I hold a product seat
  When I open the Data and integrations card
  Then I can comment but not change it

Scenario: Linked file changed after approval
  Given the linked OpenAPI file changed after the slice was approved
  When I open the handoff
  Then the Contract box says the file changed since approval
```
