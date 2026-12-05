# PL-017: Builder engineering stops appear as generic product questions

Bug

## Current behavior

Backlog can hold an order for a named engineering owner, but builder replies are flattened to generic product questions when a build stops.

## Desired behavior

Route a builder’s engineering stop to the responsible engineer using the order’s existing engineering context.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): a builder reports an engineering stop in a new optional `engineering: [{ question, ref }]` list of its build reply, beside the product `questions`. Playout raises it as an engineering build stop on the order: the owner comes from the named engineering record, or from the order's own record when the name matches none, and orders that wait on it are held. When one reply has both kinds, the order stops for engineering and each product question still opens a product comment on the order, without changing its state. Unattended runs still go past a stopped order whose checks pass, the same as for a product question.

## Definition of done

```gherkin
Scenario: Engineering owner is recorded
  Given a work order has an engineering reference with a named owner
  When its builder stops on that engineering question
  Then Backlog names the engineer and keeps the order held for engineering resolution

Scenario: Product question
  Given a builder needs a product choice on an order
  When the builder stops with that question
  Then the order still opens the product discussion
```
