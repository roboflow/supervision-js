---
title: Vertex Labels
summary: Name each keypoint with a small label beside its point.
---

# Vertex Labels

The vertex-label annotation renderer draws one label per keypoint, such as
`left_wrist` beside a wrist. Each label is an ordinary label anchored to its
point, so it shares the label renderer's text, background, placement and
picking behavior. It draws only the names: add the keypoint renderer for the
points and skeleton.

<div class="supervision-layer-playground">
  <iframe
    data-supervision-playground-src="demo/?embed=annotation-renderer&amp;renderer=vertex-labels"
    loading="lazy"
    title="Interactive vertex label visualization playground"
  ></iframe>
</div>

The playground uses the frozen basketball fixture's COCO-17 pose keypoints and
names each point from the COCO keypoint order.

## Add the vertex-label renderer

```ts
session.setPresentation({
  renderers: [
    annotationRenderers.keypoints(),
    annotationRenderers.vertexLabel({
      style: new BaseVertexLabelStyle({
        placement: LabelPlacement.Top,
        text: (_detection, { keypointIndex }) => names[keypointIndex],
      }),
    }),
  ],
});
```

Label text comes from, in order:

1. the `text` resolver, which receives the keypoint's `keypointIndex`, `point`
   and `visibility`;
2. the vertex `name` from the class's skeleton `definitions`;
3. the keypoint index.

Return `null` or an empty string from `text` to skip one keypoint. Keypoints
marked `NotLabeled` are never labeled, and `includeOccluded: false` also skips
occluded ones. `background`, `textStyle`, `placement` and `offset` accept a
resolver with the same keypoint context, so each point can have its own color.
Labels sit centered on their point unless `placement` says otherwise.
