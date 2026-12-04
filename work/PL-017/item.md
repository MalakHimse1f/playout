# PL-017: Builder engineering stops appear as generic product questions

Bug

## Current behavior

Backlog can hold an order for a named engineering owner, but builder replies are flattened to generic product questions when a build stops.

## Desired behavior

Route a builder’s engineering stop to the responsible engineer using the order’s existing engineering context.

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
