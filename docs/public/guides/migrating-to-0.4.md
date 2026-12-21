---
title: Migrating to 0.4
group: Guides
summary: Review Shift box resizes, quick-click cancellation, and the creation cursor when upgrading from 0.3.
---

# Migrating to 0.4

Version `0.4.0` changes how three editing gestures behave without any opt-in,
and adds optional controls for group moves and handle appearance. It removes no
public API and adds no required member, so code that compiles against `0.3.9`
needs no type changes. Applications that do not use an annotation editing engine
need no changes.

Upgrade to the latest 0.4 release with:

```sh
npm install supervision@^0.4.0
```

A compatible `0.3.x` range does not pick up `0.4.0`; applications must opt in.

## Review changed editing behavior

| Gesture                                                                | In `0.3.9`                                                 | In `0.4.0`                                                                               |
| ---------------------------------------------------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Shift held when a box corner or side handle is pressed                 | Resizes from the opposite corner or side                   | Resizes about the box's center for the whole drag                                        |
| Shift press on a selected box's resize handle, with `multiSelect`      | Toggles the selection at the press and starts no resize    | Starts the resize; toggles the selection at the release if nothing moved                 |
| Box or oriented box released less than 250 ms after its creation press | Dropped when the pointer traveled 25 screen pixels or less | Dropped when the diagonal of the drawn box, inside the media, is 25 media pixels or less |
| Hover over a detection while a creation tool is set                    | Shows the `move` or `pointer` cursor                       | Shows the creation cursor everywhere off the selection's handles                         |

Oriented boxes still resize from the opposite edge, with or without Shift.

Check these places in the application:

- **Shift shortcuts and help text.** Update any copy or shortcut that relied on
  Shift doing nothing during a box resize, or on a Shift press on a handle
  toggling the selection immediately.
- **Creation tests.** Quick-click cancellation no longer depends on
  `viewportScale`. A quick small drag can now be kept when zoomed out and
  dropped when zoomed in. A dropped box still calls the creation tool's
  `onRejected()`.
- **Cursor assertions.** Tests that expect `move` or `pointer` over a detection
  while a creation tool is set need the creation cursor instead.

## Adopt the optional additions

These are off by default. Without them, moves and handles behave and look as
they did in `0.3.9`.

- `onGroupCommit` on `createAnnotationEditingEngine()` moves a whole
  multi-selection together. The release calls it once with every moved
  detection, and does not call `onCommit`, so apply the list as one edit.
- `selectionHandle.resizeFill`, `resizeStroke`, `resizeShape`, `sideAlpha`,
  `centerMark` and `hideWhileDragging` control how a selected box's handles are
  drawn, and whether handles stay visible during a drag.
- `externalPreview.pointShape` and `pointRadius` control the prompt points of a
  `previewOverlay`.

## Existing engine implementations

`beginMove` is optional on `AnnotationEditingEngine`, and `groupPreviews` is
optional on `AnnotationEditingState`, so structurally typed engines and test
doubles need not add them. A custom engine without `beginMove` keeps moving one
detection at a time.

See [Public API](public-api.md) for the full behavior of each gesture and
option. If upgrading from `0.2.x`, also apply
[Migrating to 0.3](migrating-to-0.3.md).
