# PL-002: Backlog hides drafts when someone else settles a question

Bug

## Current behavior

Backlog stops showing the composer when another person settles a product question, making the draft disappear. Decide and Layout already show unsent text when a discussion closes.

## Desired behavior

Keep unsent text readable and copyable on the Backlog order after the discussion closes.

## Definition of done

```gherkin
Scenario: Question settled during drafting
  Given a user has an unsent reply on a Backlog question
  When a teammate settles the question and Backlog updates
  Then the exact draft is visible and copyable while the thread stays closed to replies
```
