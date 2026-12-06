# PL-192: Browser tests can't click inside zoomed concept screens

Bug
Category: Minor bugs
Parent: PL-182
Serves: Better tools
Changes: flow canvas test helper

## Current behavior

Playwright computes wrong click points inside the concept screen iframes under the canvas's CSS zoom, so tests of clicking an element on a screen need raw mouse clicks (`test/web/concepts-canvas.test.js`). Real mouse clicks work. Found by the PL-182 run, 2026-12-05.

## Desired behavior

A small test helper clicks a data-el inside a zoomed concept screen reliably, and the canvas tests use it.

## Definition of done

```gherkin
Scenario: Click helper
  Given the concepts canvas zoomed to 60%
  When a test clicks element balance-today on a screen through the helper
  Then the spec entry balance-today is selected
```
