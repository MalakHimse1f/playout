# PL-070: Comment pin bubbles can be hidden under the next page's frames

Bug

## Current behavior

Since PL-014, each page's frame layer is isolated so pins stay under the stuck page heading. A pin's hover bubble near the bottom of a page can no longer reach over the next page's row of frames.

## Desired behavior

A pin's bubble is fully readable wherever the pin sits, while stuck page headings and device heads still stay above pins.

## Definition of done

```gherkin
Scenario: Pin near the bottom of a page
  Given a comment pin on the lowest frame of a page with another page below
  When the user hovers the pin
  Then the whole bubble is visible above the next page's frames
  And the stuck page heading and device heads still cover pins scrolled under them
```
