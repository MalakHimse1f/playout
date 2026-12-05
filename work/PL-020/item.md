# PL-020: Explain which Layout poses the feature ships

UI refactor

## Intent

Replace the unexplained Target pose label in the Layout pose picker with wording that tells the reader which poses the feature ships in.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): a pose the feature ships in reads "Ships in this feature" in the pose picker, as in the wireframe, and the "Every target pose" option reads "Every pose it ships in" so the picker no longer says "target pose" anywhere. Other "target pose" wording outside the pose picker (device menu counts, inspector, Layout step copy) is left as it is.

## Definition of done

```gherkin
Scenario: Open the pose picker
  Given a device has a pose the feature ships in and another available pose
  When the user opens Pose
  Then the picker explains which pose ships and both poses remain selectable
```
