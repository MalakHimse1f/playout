# PL-020: Explain which Layout poses the feature ships

UI refactor

## Intent

Replace the unexplained Target pose label in the Layout pose picker with wording that tells the reader which poses the feature ships in.

## Definition of done

```gherkin
Scenario: Open the pose picker
  Given a device has a pose the feature ships in and another available pose
  When the user opens Pose
  Then the picker explains which pose ships and both poses remain selectable
```
