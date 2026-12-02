---
title: Labels
summary: Resolve class, confidence, and custom text next to detections.
---

# Labels

The label annotation renderer derives display text from semantic detections.
`BaseLabelStyle` can use a class name, caller metadata, or a custom resolver and
can include confidence without storing presentation strings in model output.

<div class="supervision-layer-playground">
  <iframe
    data-supervision-playground-src="demo/?embed=annotation-renderer&amp;renderer=labels"
    loading="lazy"
    title="Interactive label visualization playground"
  ></iframe>
</div>

## Add the label renderer

```ts
session.setPresentation({
  renderers: [
    annotationRenderers.label({
      style: new BaseLabelStyle({
        background: { alpha: 0.9 },
        includeConfidence: true,
        textStyle: { fontSize: 14 },
      }),
    }),
  ],
});
```

Labels need a resolvable detection rectangle for placement, but the box layer
does not need to be visible. Use placement and offset options to move text
without changing the geometry.

## Keep labels on screen

By default a label is drawn where its placement puts it, and the edge of the
media can cut it off. Set `keepWithin` on `BaseLabelStyle`, or on a custom
style's draw instruction, to keep the whole label visible:

```ts
annotationRenderers.label({
  style: new BaseLabelStyle({ keepWithin: "viewport" }),
});
```

Where the requested placement would cross an edge, the label flips to the other
side of its rectangle on that axis: from above to below (or back), and from
left-aligned to right-aligned. A label for a point, such as a keypoint name,
flips to the left of the point at the right edge and below it at the top edge.
Where neither side fits, the label shifts inside, keeping its top-left corner
visible when it is larger than the area. `Center` labels only shift. The flip
applies before a `layout` callback, which receives the kept position. A label
whose box is wholly outside the area, such as one scrolled out of a zoomed
view, stays beside its box out of view rather than piling up at the edge.

`"media"` keeps the label on the part of the media the viewport shows, so it
follows pans and zooms. `"viewport"` keeps it inside the whole renderer
viewport and lets it draw over the margin around the media; a hover label
crossing in and out of the margin does not resize the drawing surface. Only the
part of a label over the media takes hover and clicks; a part drawn over the
margin picks nothing. A pan moves only the kept labels, and a label being
dragged stays on its dragged box.
`keepWithin` is opt-in: without it, placement is unchanged. It is honored by
the browser renderer.
Labels from an interaction style, such as a hovered keypoint's name, take the
same option on their instruction.

Labels round all four corners unless an edge touches a displayed detection box.
The corners along that attachment stay square: a label above a box has square
bottom corners, and a label below it has square top corners. Offsets that detach
the label restore all four rounded corners. Set `background.topCornersOnly` to
`true` to always round only the top pair, or `false` to always round all four,
and choose the radius with `background.cornerRadius`.

A custom `LabelStyle` can return an optional `layout(bounds, viewportScale)`
callback on its draw instruction. Web and React Native call it after measuring
text and padding and applying placement. `bounds` is a readonly rectangle in
media pixels; return finite `{ x, y }` coordinates to translate the label while
preserving its measured size. The translated rectangle drives both drawing and
reported label bounds on web, including picking. Return
`background: { topCornersOnly: false }` to round all corners at a detached
position, or `true` to round only the top pair. React Native honors
`background.topCornersOnly` on the instruction even without a layout callback,
and retains its default all-corner rounding when the flag is omitted.

The callback runs again for changed text, styles, scale, and editing geometry.
Use the supplied measured rectangle rather than previously reported bounds;
those describe the previous rendered position.

See [Interactive Picking](../recipes/interactive-picking.md) for hover-only
labels and selection-aware presentation.
