---
title: Public API
group: Guides
summary: The supported browser package surface and its advanced boundaries.
---

# Public API

The `supervision` browser package is session-first. The public API should make the common path
easy while keeping renderer internals replaceable.

This guide describes the current package boundary. It is intentionally smaller
than the implementation.

Today, `supervision` is the browser package. It is built on a
platform-neutral internal core package, but browser users should continue to
import from `supervision`:

```ts
import { createMediaSession } from "supervision";
```

Install the current browser release with `npm install supervision`. See
[Application Integration](application-integration.md) for the supported
consumer workflow.

The web video engine subpaths are included in `supervision` starting with the 0.2 release series.

The split keeps detections, timelines, styles, retention policies, source
composition, and picking contracts reusable without making Pixi, Mediabunny,
workers, or browser storage part of those core concepts.

## Primary API

Start here for normal application code:

- `createMediaSession()`
- `MediaSession`
- `MediaSessionOptions`
- `MediaSessionState`
- `MediaSessionStatus`
- `MediaSessionActivity`
- `MediaFrameClock` and optional `session.frameClock` / `renderer.frameClock`
  for exact indexed timing. The clock is `null` for unindexed media; its
  `frameCount`, `firstTimestamp`, `endTimestamp`, `duration`, `timeAt`,
  `durationAt`, and `indexAtOrBefore` members use presentation time rather
  than an assumed frame rate;
- `MediaFrameNavigation` and optional `session.frameNavigation` /
  `renderer.frameNavigation` for exact indexed moves and latest-wins scrubs on
  push-presented indexed sources. Use the ordinary time controls when it is
  `null`;
- optional `session.setDisplay()` / `renderer.setDisplay()` to resize existing
  push-presented output without recreating the source or session. Web video
  engine sources expose it when configured with a display-box decode strategy;
- media controls on `MediaSession`: `play`, `pause`, `seek`, frame stepping,
  playback rate, and current-presentation `refresh`;
- `session.captureFrame()` when a host needs an encoded JPEG `Blob` for the
  raw media frame currently presented by the renderer. The result includes that
  frame's media timestamp and dimensions; it never exposes a renderer canvas
  or composited annotations;
- renderer source/frame readouts for timeline UI, including estimated frame
  rate, count, and current index while media timestamps remain canonical;
- `DetectionFrame`
- `DetectionFrame.coordinateSpace` when detections were produced against a
  differently sized copy of the media; the renderer projects vector geometry
  into media space for every detection input, so static frames, caller-owned
  sources, composite sources, and appended frames all behave the same. A
  composite composes children that were each inferred at a different size, and
  every child is projected from its own space before composition
- depth maps: `MediaSessionOptions.depth` (a `DepthMap`, or a `depth.json`
  manifest the session fetches and decodes, for a still image or a clip over
  video media), and the `depth` annotation renderer. Depth is its own channel
  beside detections, never a `DetectionFrame` field, and a map is stretched
  over the media rectangle rather than projected by `coordinateSpace`. Which
  media draws which depth, and what plays, is in
  [Depth maps](../annotation-renderers/depth.md#where-depth-works)
- `Detection`
- `Detection.trackerId` for identity assigned by a tracking post-processor
- `Rect`
- `DetectionMask`
- `PolygonGeometry`
- `OrientedBoxGeometry`
- `PolylineGeometry`
- `KeypointGeometry`
- `BaseBoxStyle`
- `BoxShape`
- `BaseMaskStyle`
- `BaseOrientedBoxStyle`
- `BasePolygonStyle`
- `BasePolylineStyle`
- `BaseKeypointStyle`
- `BaseLabelStyle`
- `BasePercentageBarStyle`
- `PercentageBarPlacement`
- `BaseVertexLabelStyle`
- `BaseInteractionStyle`
- `BaseFocusStyle`
- `annotationRenderers`
- `annotationRendererKinds`
- `AnnotationRenderer`
- `AnnotationRendererKind`
- `RegionAnnotationRenderer`
- `detectionPostProcessors`
- `createDetectionPostProcessingPipeline()`
- `TrackingGeometry`
- `DetectionPostProcessingMode`
- `prepareMedia()`
- `prepareMediaProgressively()`
- `probeMedia()`
- `MediaErrorKind` and `MediaSourceError` for branching on media failures

These are the concepts a user should be able to understand without knowing how
Pixi, Mediabunny, workers, or prepared mask artifacts are wired internally.

## Annotation Renderers

`MediaRendererPresentation.renderers` is the unified presentation surface for
annotation visualization. An annotation renderer consumes semantic detections
and contributes to the renderer-owned scene. The built-ins retain the
established draw order and backend paths for masks, boxes, vectors, and labels.

`MediaRendererPresentation.annotationAntialiasing` enables smoothing for all
annotation edges, including focus and interaction, without filtering video
frames. Use `true` for FXAA at output density or `2` for FXAA captured at twice
that density in each dimension. It smooths label
backgrounds while keeping text sharp. Separated label runs share captures;
overlaps split captures to preserve blending and draw order. It defaults to
`false` and can change in an existing
session. See
[Presentation Styles](presentation-styles.md#smooth-annotation-edges).

```ts
import { annotationRenderers, BaseBoxStyle, BaseLabelStyle } from "supervision";

session.setPresentation({
  renderers: [
    annotationRenderers.box({
      style: new BaseBoxStyle({
        stroke: { color: 0x8b5cf6, width: 2 },
      }),
    }),
    annotationRenderers.label({
      style: new BaseLabelStyle(),
    }),
  ],
});
```

The current built-ins are `box`, `box-corners`, `depth`, `ellipse`, `heatmap`, `marker`, `mask`,
`maskHalo`, `orientedBox`, `polygon`, `polyline`, `keypoints`, `label`, `percentageBar`, `vertexLabel`,
and the multi-instance `region` renderer for asset overlays and current-frame media
crops; `heatmap` and `depth` also support multiple instances with distinct ids;
`annotationRendererKinds` enumerates that vocabulary and
`AnnotationRendererKind` names it in application code. When supplied, the list
is authoritative: omitted built-ins are
disabled, and `renderers: []` disables every built-in layer. For a listed
renderer, an explicit `style` wins; otherwise its matching legacy style field
provides the default. A source-specific override can refine a selected layer,
but cannot re-enable an omitted layer. The existing `boxStyle`, `maskStyle`,
and related presentation fields remain supported for compatibility and
source-specific style overrides. New global presentation code should prefer
the renderer list.
`region` carries its target, source, anchor, transform, and composition
configuration directly because it does not lower into one of the legacy style
fields. Its browser backend supports URL-based assets and crops of the existing
renderer-owned media texture. Media crops may request exact mask coverage,
which reuses the renderer's prepared GPU ID-mask artifact, or polygon coverage
for canonical closed polygons. Asset transforms may use an
explicit media- or screen-space size; screen-space assets stay the same visible
size across differently sized detections and viewport zoom. Multiple region,
heatmap, or depth descriptors may coexist when each has a unique `id`.
Media sources may also request bounded `blur` or `pixelate` effects through
`source.effect`; those semantic settings stay independent of the browser filter
implementation and operate on the renderer-owned current frame.
Do not pass Pixi display objects or custom drawing callbacks: the public API
describes semantic renderer configuration while the browser backend owns
composition and resource lifetime.

## Advanced Public API

These exports are public because serious integrations need them, but they are
not the first thing most users should reach for:

- `createMediaRenderer()` for lower-level renderer ownership;
- `createMediaStreamRendererSource()` for adapting a browser `MediaStream`
  without adding a second visible video layer; its bounded snapshot queue is
  latest-frame-wins, so a temporarily slow renderer resumes at the live edge
  instead of replaying stale frames. Its `onPresentedFrame` option reports
  `MediaStreamPresentedFrame` metadata — media time plus, where the browser
  supplies them, RTP timestamp, dimensions, presentation time, and expected
  display time — so a host can correlate transport-side results with what is on
  screen without opening a second hidden video. No DOM element or vendor object
  crosses that boundary, and every field beyond `mediaTime` is optional;
- `createWebVideoEngineMediaRendererSource()` and `openWebVideoEngineMediaSource()`
  for video presented by the web video engine, which owns the playhead and
  hands each selected frame to the host. The renderer atomically composites
  annotations from that frame's identity and acknowledges it once displayed.
  Its source is a URL or a `Blob`, because it reads the video twice: once for
  the frames it presents, and once for the thumbnails and single-frame grabs
  its sample sink answers. A `ReadableStream` can be read only once, so pass
  one to `WebVideoEngine` directly instead.
  Both are also exported from `supervision/web-video-engine`, alongside the
  engine's own types; the subpath and the root give the same two functions. The
  source types are among those engine types: `UrlVideoSource`,
  `BlobVideoSource`, and the `SourceKind` values that build one are imported
  from `supervision/web-video-engine`, not from the package root. Importing the
  subpath does not evaluate the root entry, so an application that wants only
  the video engine does not run the renderer graph. The engine is loaded
  dynamically at the moment one of these opens a source, so an application that
  never opens one pays nothing in its bundle to import `supervision`. Pass
  `display` to size the decode to the box the frames are painted into; without
  it they decode at the source's full resolution however small that box is.
  Under this source the renderer also answers `getRenderCount()` and
  `getPreparedAnnotationWindow()`, which report `null` for pulled media that
  plays. A still image renders on change too, so it answers
  `getRenderCount()`;
- `DetectionFrameSource` for caller-owned range loading. `loadFrames` receives
  optional `DetectionFrameLoadOptions`; a source that returns its own frames
  unchanged can ignore it, while a source that flattens child frames uses
  `coordinateSpace` to project each child before composing. A
  `WritableDetectionFrameSource` is accepted anywhere a session accepts
  `detections.source` or a `detections.sources[].source`; the session borrows
  that source and never disposes it. Write through the session when it should
  refresh the visible result, or call `session.refresh()` after a direct source
  mutation. `detections.autoRefresh: false` leaves every redraw to the host;
- `LiveMediaSession`, the shape `createMediaSession()` returns. It guarantees
  `appendLiveDetectionFrame()` and `finalizeDetectionCoverage()`, which stay
  optional on `MediaSession` so controllers and test doubles written against the
  previous shape remain assignable;
- `WritableDetectionFrameSource` and `createWritableDetectionFrameSource()` for
  streaming inference ingestion. `appendLiveFrame()` and `finalizeCoverage()`
  are optional members of `WritableDetectionFrameSource`, so a source written
  before they existed still satisfies the interface;
  `createWritableDetectionFrameSource()` returns the narrower
  `LiveWritableDetectionFrameSource`, which requires both, and the session
  surfaces them as `session.appendLiveDetectionFrame()` and
  `session.finalizeDetectionCoverage()`;
- `projectDetectionFrame()`, `projectDetectionFrames()`, and
  `createProjectedDetectionFrameSource()` when a host wants the same
  coordinate-space projection outside a session;
- `detections.sources`, `MediaSessionDetectionSourceOptions`, and
  `createCompositeDetectionFrameSource()` for composing model predictions,
  draft annotations, review overlays, or other app-owned detection streams over
  one media item;
- `session.setRenderQuality()` for runtime DPR/quality changes without
  rebuilding the media session. The renderer synchronizes the canvas,
  display-sized masks, and display-box video output when quality or container
  dimensions change. Native and capped video strategies, and masks configured
  without a display box, keep their own resolution policy;
- `session.setDepth()` to swap or remove a depth map or manifest without
  reopening the media, `renderer.getActiveDepth()` for the map on screen, `readDepthAt()`
  for the stored value, disparity, metres, and confidence under a media point,
  `computeDepthPercentileRange()` to lock a frame's automatic colour range,
  `depthColormapColors()` for a legend in the renderer's own colours, and
  `parseDepthManifest()` to validate the `depth.json` a producer writes;
- cold detection stores for custom persistence and testing;
- chunked detection sources for large static detection datasets;
- media normalization functions and options;
- interaction and picking options;
- polygons, oriented boxes, polylines, keypoints, shared class-color helpers,
  and visibility controls;
- render-preparation diagnostics, worker options, mask preview scale, and
  optional fine-quality playback gating.
- ordered detection post-processing, bounded out-of-order buffering, tracking
  diagnostics, in-place derived detection updates, optional raw-copy
  preservation, and worker options.

`RenderPreparationMode.Auto` uses the package's embedded Blob worker when the
browser supports it and falls back to main-thread preparation after a worker
failure. `RenderPreparationMode.Worker` is strict: worker creation or runtime
failures reject instead of silently changing execution modes.

Hosts whose Content Security Policy blocks Blob workers may supply a
`RenderPreparationWorkerFactory` and host the self-contained script exported at
`supervision/render-preparation-worker`. That subpath is a deployment asset,
not a JavaScript API; its message protocol is intentionally internal.

Tracking uses the same deployment pattern. The self-contained script at
`supervision/detection-post-processing-worker` can be hosted by strict-CSP
applications through a `DetectionPostProcessingWorkerFactory`; its protocol is
also private.

### Live And Progressive Detections

A producer that streams results into a session has four supported contracts:

- `session.appendDetectionFrames()` writes a batch. Frames that declare
  `coordinateSpace` are normalized into media space before storage; rectangles,
  polygons, oriented boxes, polylines, and keypoints scale, while masks keep
  their own intrinsic dimensions and are never scaled twice.
- `session.appendLiveDetectionFrame()` writes the newest result for a live
  stream. It stays active until the next live frame supersedes it, at which
  point the previous frame is closed at the new frame's `mediaTime`. At most two
  frames are written per call, so append cost does not grow with retained
  history. Tune the open-ended hold with
  `detections.appendable.live.holdSeconds` (default 60 seconds).

  Live writes are serialized inside the source and the newest causal result
  wins: concurrent appends are applied in call order, and a result older than
  the newest accepted live frame is dropped rather than reopening coverage the
  source already closed. A repeat of the current frame's identity is treated as
  a revision and replaces it. Because the hold is a placeholder for "still
  current" rather than covered data, retention windows are measured against the
  producer's real coverage, not against the hold.

- `session.finalizeDetectionCoverage(endTime?)` closes the last frame at the
  end of media, defaulting to the renderer's reported duration. It sets that
  frame's exclusive end to the requested time, extending a finite frame whose
  container declared a duration past the last decoded sample, or shortening a
  live frame that is still held open. Without it, reported availability either
  leaves a terminal sliver uncovered or claims time past the end of media. It is
  idempotent.
- `session.refresh()` still redraws on demand. By default the session also
  redraws itself when a write actually changed the frame selected for the
  displayed time. Live writes, batch writes, and coverage finalization all use
  the same rule: a result the source dropped as stale changes nothing, and a
  frame whose interval does not contain the displayed time cannot change what
  is on screen. A frame written without an
  `endTime` stays selected until a later frame supersedes it, so one appended
  behind the displayed time still redraws, and rewriting the most recent one
  with a real end redraws for the time it stops covering. Requests arriving during a redraw
  collapse into a single follow-up. Set `detections.autoRefresh: false` to own
  every redraw.

Retention windows evict in place when the cold store implements `pruneFrames`
(the built-in memory store does), so a long-running stream does not reload and
rewrite everything it keeps on every append. `pruneFrames` rejects a retention
floor that is not finite and non-negative rather than silently emptying a
dataset. Stores without that hook keep working through a reload-and-replace
fallback.

### Media Failures

Media failures carry a stable `MediaErrorKind` instead of asking applications to
match decoder, demuxer, or container message text:

```ts
import { MediaErrorKind, getMediaErrorKind } from "supervision";

const state = session.getState();

if (state.renderer?.source.errorKind === MediaErrorKind.UnsupportedFormat) {
  // Application-owned, localized copy.
}
```

`MediaSourceError` preserves the originating failure on `cause`. Public media
sources — finite video, `MediaStream`, and image sources — wrap what they throw,
and `getMediaErrorKind()` classifies any caught value, including one that never
passed through a source boundary. Unrecognized failures stay representable as
`MediaErrorKind.Unknown`, and new kinds may be added over time, so treat unknown
values like `Unknown`. `MediaSourceState.errorKind` is optional, so state
fixtures written before it existed keep type-checking; read it as
`state.renderer?.source.errorKind ?? null`.

Finite video sources present a zero-based timeline. Media trimmed through an
edit list carries decodable samples ahead of presentation time zero; those are
not presented, and the session reports `firstTimestamp` as the presentation
start rather than the negative decode start.

When a detection source uses `MediaStart` conversion, renderer time is
`detectionTime + firstTimestamp`; source coverage remains in detection-timeline
coordinates.

## Editing API

Annotation editing is a supported advanced API at the dedicated subpath:

```ts
import {
  createAnnotationEditingEngine,
  createEditableAnnotationFrameSession,
  createMaskBrushEditor,
} from "supervision/editing";
```

The host creates and owns the editing engine, commits semantic detections to
its own source or persistence layer, and owns undo/redo. Pass the engine through
`createMediaSession({ renderer: { editingEngine } })` so the session routes
pointer gestures and renders previews. `maskBrush` and `previewOverlay` use the
same session renderer options. The renderer never writes application data.

The mask brush preview uploads only the part of its raster that changed. A
`MaskBrushEditor` passes `subscribeTextureUpdates` listeners the rectangle each
update touched; a host that wraps the editor in its own `maskBrush.editor`
should pass that rectangle on, because a listener called without one uploads
the whole raster, which costs a frame on large images.

Configured marker, ellipse, box-corner, and percentage-bar styles also render
against the live editing preview, so their decorations follow creation, move,
resize, and rotation gestures. Their style context preserves the detection's
frame position and visibility; `isCreating` identifies a creation preview.
`AnnotationOverlayStyle` controls the editable geometry and handles, including
the oriented-box outline and fill. A multi-click polygon draft takes its placed
vertices from `editingPreview.draftVertexFill` and `draftVertexStroke`, and the
segments to and from the pointer from `draftCursorStroke` and
`draftClosingStroke`; each defaults to a variant of `editingPreview.stroke`.
`draftVertexShape: "square"` draws those vertices as squares instead of discs.
Once a polygon draft has three vertices, a press within 7 CSS pixels of its
first vertex closes it. The overlay rings the first vertex at that radius and
fills the ring while the pointer is inside it.
A press within 1 CSS pixel of the last placed vertex completes a polygon,
polyline or keypoint draft, as the second press of a double click does. A
press any further away adds a vertex, however fast it follows the last one.
A selected polygon or polyline takes its vertex handles from
`selectionHandle.vertexFill`, `vertexStroke` and `vertexShape`, which default
to the handle `fill`, `stroke` and a disc; its edge midpoints keep the handle
`fill` and `stroke`. A selected box or oriented box takes its resize handles
from `selectionHandle.resizeFill`, `resizeStroke` and `resizeShape`, which
default the same way. `selectionHandle.sideAlpha` fades the handle of a box
side that resizes along its whole length; at 0 the side shows no handle and
still resizes from anywhere along it. `selectionHandle.centerMark`, a stroke,
draws a small crosshair at a selected box's center.
`selectionHandle.hideWhileDragging: true` stops drawing the handles of the
annotation being moved, resized, reshaped or rotated until release: from the
press for a whole-annotation move, and from the first pointer move that
produces a preview for a handle. A keypoint drag keeps them, and so do the
other selected annotations.

The prompt points of a `previewOverlay` are discs of 5 screen pixels from
center to edge; `externalPreview.pointShape: "square"` and `pointRadius` draw
them as squares or at another size.

`AnnotationOverlayStyle.guide` draws a dashed crosshair through the pointer.
By default it spans the media while the engine has a creation tool. Set
`guide.extent: "viewport"` to span the whole renderer viewport instead, the
margin around the media included, following the pointer over that margin too.
Set `guide.visible` to `true`, or to a predicate that receives an
`AnnotationGuideContext`, to show the guides in any mode, with or without an
editing engine. The context carries the pointer in media pixels, whether it is
over the media, whether a creation tool is set, the gesture in progress
(`DragSelecting` for a marquee), the hovered pick, and the kind of the primary
selection's handle under the pointer, as a press would grab it
(`hoveredHandle`, always null without an editing engine). The renderer may call
the predicate on any overlay draw, so derive the answer from the context.
Enabled guides follow every pointer move and stay under a still pointer
through pans and zooms; media guides show only while the pointer is over the
media. Moving the guides redraws nothing else, and hovering in and out does not
resize the drawing surface. Tracking works inside an open shadow root. Both
fields are optional, and omitting them keeps the media-only default.

```ts
import { AnnotationGestureStateKind } from "supervision/editing";

session.setPresentation({
  annotationOverlayStyle: {
    guide: {
      extent: "viewport",
      // Follow the pointer in Select mode too, but not over an annotation or
      // its handles there, and never during a drag.
      visible: ({ creationTool, gestureKind, hoveredHandle, hoveredPick }) =>
        gestureKind === AnnotationGestureStateKind.Idle &&
        (creationTool || (hoveredPick === null && hoveredHandle === null)),
    },
  },
});
```

With an editing engine, retained boxes, polygons, polylines, keypoints, and
shape decorations share detection order: higher `Detection.zIndex` is in front;
missing values use the detection's frame index, and equal values follow frame
order. By default, masks remain a prepared fill layer below this geometry.
Set `renderer.maskOrder: "detection"` to include independent masks in the same
ordered stack, with or without an editing engine. Labels and interaction overlays
stay above it. Without an editing engine or this opt-in, the dense renderer keeps
its separate geometry layers; `zIndex` orders detections within each layer.

Set `interaction.preferTopmost: true` to pick that stack rather than prefer
smaller shapes or subtargets in other detections. For standalone
`pickDetectionAtPoint`, pass `{ preferTopmost: true, maskOrder: "detection" }`
to use the same ordering. This policy interprets rectangles accompanying paths
or masks as bounds, so they do not create a second box hit target. Mask fills
stay below vector geometry when `maskOrder` is omitted. Keypoints and edges
retain priority within the chosen detection. Leave `preferTopmost` unset for
the default smallest-object policy or when accompanying rectangles are
independent box targets.

Enable `interaction.multiSelect` for Shift-click selection toggles and
drag-selection from empty space. `onSelectionChange` reports the full ordered
selection; `onSelect` reports its primary pick. Shift-clicking a detection in
Select mode changes selection without starting a move. Shift-click and the
secondary button still delete an editable polygon/polyline vertex when its
selected vertex handle is hit; active creation tools keep their gesture priority.

Shift held when a box corner or side handle is pressed resizes the box about
its center for the whole drag: the opposite corner or side moves by as much the
other way. Shift is read at the press only, so letting it go or pressing it
later changes nothing. Each edge is then kept inside the media on its own, so a
box grown past an edge is cut there, and that bound wins over the 5 pixel
minimum size. Oriented boxes resize from the opposite edge with or without
Shift. With `multiSelect`, a Shift press on a selected box's resize handle
starts that resize; released without moving, it still toggles the selection.

By default a plain click on a vertex or an edge's midpoint handle edits
nothing: a drag moves the vertex or inserts one. To edit paths on click, pass
`vertexClick: "delete"` to `createAnnotationEditingEngine()`, which deletes a
clicked vertex while keeping at least three polygon or two polyline vertices,
and `vertexInsertion: "edge"`, which lets a press anywhere along an edge insert
a vertex: a click inserts it at the closest point on the edge, and a drag
places it under the pointer. `edgeHitWidth` sets how wide that band is in
CSS pixels, 6 by default. Edge insertion applies only while no creation
tool is set, unless you also pass `edgeInsertionWithCreationTool: true`: a
press on the selected annotation's edge then inserts a vertex with a tool set
too, except while a path is being drawn. A vertex click deletes with a creation tool set too: the selected
vertex takes the press ahead of the tool, so the click places no point.
Every handle (a vertex, a keypoint, an edge's midpoint, a box corner or side,
and a rotation handle) moves with the first pixel of travel, so a short nudge
moves it and never counts as a click. Moving a whole shape still waits for the
pointer to travel 4 pixels, so a click on a shape never moves it. Pass
`viewportScale` to `createAnnotationEditingEngine()` to measure those pixels on
screen; without it they are media pixels.

A box or oriented box released less than 250 ms after its press is a click,
and is dropped with the creation tool's `onRejected()`, when the diagonal of
the box as drawn, inside the media, is 25 media pixels or less. That size does
not depend on the zoom: zoomed out, a quick small drag already draws a box big
enough to keep.

While a creation tool is set, a press on the selection's handles still grabs
them, and every other press starts a new annotation, or adds a point to an open
multi-click draft. The renderer then shows the creation cursor everywhere off
the selection's handles, over detections too.

Pass `onGroupCommit` to `createAnnotationEditingEngine()` to move a whole
multi-selection. With no creation tool set, a press without Shift off the
handles on one member moves every member by the pointer's delta. Each member is kept inside the media on
its own as a single move keeps it, so a member at an edge stops while the
others go on; locked and mask members stay put. On release the engine calls
`onGroupCommit` once with every moved detection and the one it replaces, the
pressed one first, and not `onCommit`: apply them as one edit. A press
released without moving selects that member alone, as before. During the move
`engine.getState().groupPreviews` holds the other members as they move,
`onFastTranslate` fires once per moved detection with its own delta, the
pressed detection last, and the renderer hides every moving detection behind
its preview. The renderer moves a group only when no other detection in the
frame shares a member's id, compared as strings; otherwise, and for an engine
without `onGroupCommit`, the pressed member moves alone. A custom engine
receives the other members as `beginMove`'s third argument. As for a single
move, a host that changes the displayed frame during a move cancels it with
`engine.cancel()`.

Use `interaction.onPointerPress` when a host gesture needs the renderer's
resolved target before selection or editing begins. It receives normalized
`input`, the visible composed `pick` (including labels and masks, or `null`
for empty space), and `selectedHandle` for the primary selected detection's
semantic handle. This follows existing primary-selection routing; a matching
handle need not have a drawn editing overlay. The handle includes its owning
`pick`, which can differ from the detection underneath it. Repeated hits and
locked detections are reported even when selection does not change.

Return `"continue"` to keep the renderer's normal behavior, or `"handled"`
to skip its selection, editing, marquee, and subsequent tap handling for that
press. The host owns movement, completion, and cancellation of its gesture;
let release and cancellation events continue to the renderer so it can retire
its tap suppression. The browser may report coordinates outside media; there,
`"continue"` permits only selected-handle editing with an editing engine.
Return `"continue"` only while preserving selection and
editing state: the default route uses the snapshot resolved before the callback.
Return `"handled"` when the host changes that state. Without this callback,
the renderer retains its default selection and editing routing. Modifier keys
are forwarded to editing engines independently of this callback. A handled
press does not suppress the renderer's ordinary hover and cursor updates.

A press on the primary selection's keypoint handle edits that keypoint even
where another detection lies on top of it, but hover takes the detection on
top. Set `interaction.hoverSelectedKeypoints: true` to hover that keypoint
instead: `onHover` reports it, and the interaction style receives it as a
hovered keypoint of the selected detection, so a keypoint name drawn on hover
shows for a covered point too. Elsewhere hover is unchanged.

Marquee selection includes intersecting detection bounds by default. Set
`interaction.marqueeSelectionMode: "contained"` to select only detections whose
entire bounds lie inside the rectangle, including bounds exactly on its edges.
This applies in either drag direction and leaves Shift-click selection unchanged.

Restore host-owned selections with
`session.renderer.setSelectedDetection({ detectionIds: selectedIds })`.
Duplicate ids are ignored, missing or hidden detections are excluded, and the
last valid id is the primary pick returned by the method. An empty list clears
selection. `detectionIds` takes precedence over `detectionId` or
`detectionIndex` when supplied together; singular selectors continue to select
one detection. Use the full list rather than restoring only the primary pick
after a refresh or application state update.

Synchronizing the same creation tool is idempotent: `setCreationTool(null)`
keeps a selection drag alive when the engine is already in Select mode. To
abort a gesture explicitly, call `engine.cancel()`.

Route Undo to `engine.undoCreation()` before committed history. It removes one
vertex from an active multi-click draft and returns `true`, including when the
last vertex cancels the draft and releases its pointer. It never commits a
preview. A `false` result means no multi-click draft owns Undo; it does not
consume or cancel an active box, freehand, move, or resize gesture. Consult
committed history only when `engine.getState().kind` is
`AnnotationGestureStateKind.Idle`, cancelling an active gesture explicitly
first if needed. Escape, tool changes, and media changes still cancel through
`engine.cancel()`; draft vertices never enter persisted history.

`createAnnotationEditingEngine()` returns a `ConfiguredAnnotationEditingEngine`
that guarantees `undoCreation()`, `pointerCancel()`, `getHandles()` and
`setModifiers()`. It extends the published `BuiltInAnnotationEditingEngine`,
which continues to guarantee draft Undo and contact cancellation; handle and
modifier capabilities remain optional on that interface and the broader
`AnnotationEditingEngine`. Existing custom engines and
`DraftUndoAnnotationEditingEngine` implementations remain compatible.

A native `pointercancel` or unexpected loss of pointer capture ends the active
contact. Continuous box, freehand, move, and resize gestures are discarded.
Multi-click drafts retain every vertex accepted on `pointerDown`, including the
interrupted contact's vertex, and can continue with another contact. Interruption
resets double-click timing and removes the hover preview tail; it does not call
`onCancel()` or `onRejected()` when the draft survives. Polygon closure and
double-click completion also take effect on `pointerDown`; interruption cannot
undo a detection already committed there. Normal capture release after
`pointerUp` leaves a multi-click draft intact.

The session routes these native interruptions automatically. Hosts routing input
directly can call the same method without supplying coordinates:

```ts
canvas.addEventListener("pointercancel", (event) => {
  engine.pointerCancel?.(event.pointerId);
});
```

`pointerCancel()` without an identity addresses the active contact, including
unidentified input. A different known pointer or a draft between contacts is a
no-op. `cancel()` deliberately discards the whole edit, including a draft between
contacts; use it for Escape, tool changes, and media changes. Custom engines can
implement `pointerCancel` to provide contact-specific behavior. For a custom
engine without it, the session falls back to `cancel()` only when the engine
reports the interrupted pointer as its owner.

Editing callbacks can start another gesture. The engine settles its internal
state before calling them and does not overwrite that successor with completion
cleanup. `onCommit` runs before terminal idle subscriptions, allowing hosts to
consume gesture context before releasing it in an idle subscriber.
Explicit cancellation or gesture replacement in `releasePointer` can preempt a
pending commit.

Browser-routed box creation, movement, and resizing stay inside the natural
media dimensions in both previews and commits. Moving a box preserves its size
when it fits the media; a previously oversized box is fitted to the media on
edit. Resizing can cross the opposite edge while keeping the fixed anchor inside
the media. The renderer supplies `AnnotationPointerInput.mediaDimensions`; callers
routing input directly can supply the same optional dimensions to enable these
constraints, or omit them for unbounded geometry editing.

Because of those constraints, the point a gesture places can lag behind the
pointer or leave it. `engine.getState().activePoint` gives that point in media
pixels, where the preview has it, so a host can follow it rather than the
pointer, for example to magnify the pixels around it. While resizing, once the
handle moves, it is the dragged polygon or polyline vertex (an inserted one
too), keypoint, or corner of a box or oriented box: held at a box's minimum
size, or past the opposite corner when the drag crosses it. For a box side, it
is the moved side's point nearest the pointer, not the side's midpoint. While
creating, it is the dragged corner of a new box, the end of a multi-click draft,
or the last point of a freehand stroke. It is `null` while idle, while moving or
rotating a whole shape, and before a pressed handle moves. The field is optional
on `AnnotationEditingState`, so custom engines need not report it;
`createAnnotationEditingEngine()` always does.

```ts
import { AnnotationGestureStateKind } from "supervision/editing";

// `lens` is the host's own magnifier element.
engine.subscribe(({ kind, activePoint }) => {
  if (kind === AnnotationGestureStateKind.Resizing && activePoint) {
    lens.show(session.renderer.mediaToScreen(activePoint));
  } else {
    lens.hide();
  }
});
```

Creation tools may provide `onRejected()` to handle a completed drag or
freehand stroke that produced no committed detection. The engine calls it
after returning to idle. Escape, tool changes, and explicit cancellation do
not call it, so hosts can clear selection on an empty drawing click without
interpreting every cancellation as a click.

The generated API reference has a separate Editing module for this entrypoint.

Native oriented-rectangle creation, rotation and local-axis resize are available
from `supervision/editing`. `resolveRotation` constrains each rotation candidate
with the current pointer modifiers; `rotationHandle` configures its ordered edge
and CSS-pixel offset. Factory results expose `getHandles()` and `setModifiers()`
for direct-input hosts; both remain optional on previously published engine
interfaces. See [Oriented Box](../annotation-renderers/oriented-box.md)
for ordered corner helpers, gesture semantics and a standalone example. General
quadrilaterals remain renderable, pickable and movable.

`Rect` is center-based: `x` and `y` are the media-pixel center, while `width`
and `height` are its extent. `TopLeftRect` is only for explicit canvas/layout
boundaries. There is no legacy top-left rectangle mode. `Rect` also stays
axis-aligned: it never gains a rotation field. A rotated or otherwise
non-axis-aligned box is a separate `OrientedBoxGeometry` on
`Detection.orientedBox`, four explicit media-pixel vertices ordered clockwise
from the box's own top-left corner. Nothing in `supervision-js` derives an
oriented box from a mask or a plain `rect`; a producer that only has one of
those computes the quadrilateral itself.

Advanced APIs should remain renderer-neutral. They may expose timing,
diagnostics, and data-flow contracts, but they should not expose Pixi containers,
textures, shaders, or Mediabunny objects.

## Not Public Yet

These are implementation details, even when they are important to performance:

- Pixi scene layers;
- Mediabunny adapter internals;
- worker message protocols;
- ID-mask artifact payloads;
- shader palette formats;
- packed depth textures, the depth colour-table texture, and how depth frames
  are selected for a media time;
- prepared render-window cache internals;
- demo-only Roboflow or SAM3 request code;
- React components or hooks in the browser package. The private experimental
  React Native package has a separate `./react` entrypoint.

Prepared artifacts are runtime representations. Detections remain semantic data.
Apps should feed detections and styles into a session, not construct renderer
artifacts directly.

## React Boundary

React integration should be a separate thin adapter later. It should create and
destroy vanilla `MediaSession` instances, subscribe to session state, and pass
props into `session.setPresentation()` or session options.

It should not own media decoding, media timing, frame stepping, render loops,
detection buffering, inference ingestion, worker orchestration, or Pixi
composition. Timeline UI should subscribe to session state and read
`state.renderer?.presentedTime` for the displayed timestamp, then call session
navigation methods. `renderer.onFrame` is a per-sample diagnostic callback for
pulled renderers, not a provider-independent display clock.

The browser package remains vanilla TypeScript/JavaScript. React wrappers should
wrap `MediaSession`; they should not shape media timing, rendering, buffering,
or prepared artifact internals.

## React Native Boundary

React Native support is experimental and private. The current mobile package
depends on the platform-neutral core concepts, not on the browser package.
Pixi, Mediabunny, DOM APIs, browser workers, and IndexedDB remain browser
implementation details.

The private package now has a generic `createMediaSession()` core, a
package-owned `MediaSessionView` and `useMediaSession()` hook at
`supervision-js-react-native/react`, and platform adapter subpaths. These are
mobile experiments, not exports from `supervision-js` and not part of the
stable browser-package promise.

Mobile apps can feed detections from on-device inference engines, but inference
is outside the rendering package boundary. The library renders and interacts
with detections regardless of how they were produced.

The experimental iOS saved-video path is analysis-paced: it processes each
decoded frame as quickly as inference permits rather than trying to match wall
clock playback. `createReactNativeVideoFileSession()` presents the same
`MediaSession` controls and state surface as the generic path, while keeping
its native decoder, worklet runtime, and Skia resources private to the package.
Pause, play/resume, and stop are available; seeking is intentionally
unsupported until native decoding can reposition accurately. The older
`createReactNativeVideoSession()` name remains a deprecated forwarding alias.

Saved-video decoding on Android is implemented as an **experimental**
Nitro/C++ source backed by `AMediaExtractor` and `AMediaCodec`, delivering an
API-26+ RGBA `AHardwareBuffer` to the existing ExecuTorch and Skia consumers
with explicit timestamp and release ownership. It requires Android API 26;
older hosts report the stable `android-video-file-source-requires-api-26`
reason, and hosts without the native module keep the usual fallback
diagnostics. Rotated videos (portrait phone recordings with a
`rotation-degrees` track metadata) are rejected with an explicit error until
the GPU rotation pass lands. The pipeline is validated end-to-end on an
emulator; physical-device validation and performance numbers are still pending.

React Native currently shares editing geometry, picking, and gesture semantics
through `createReactNativeAnnotationGestureAdapter`. Native hosts own drawing
editing affordances from `AnnotationOverlayStyle` until a native overlay
renderer is introduced.

Route interrupted native contacts through the adapter's optional capability:

```ts
gestureAdapter.pointerCancel?.(pointerId);
```

The experimental `./react/live-inference` entrypoint owns the live VisionCamera
worklet through `useReactNativeLiveInference()`; applications provide model
runners and serializable configuration, not frame callbacks. This keeps the
generic `./react` entry usable without the optional Worklets peer.

## Compatibility Posture

The package is pre-1.0. The strongest compatibility promise is around the
session-first model:

See [Migrating to 0.4](migrating-to-0.4.md) for changed editing gestures,
[Migrating to 0.3](migrating-to-0.3.md) for the new editing enum members, and
[Migrating to 0.2](migrating-to-0.2.md) for earlier playback and interaction
presentation changes.

1. one media item maps to one session;
2. detections are semantic input;
3. styles define presentation;
4. the renderer owns visual composition;
5. prepared artifacts stay internal.

When adding exports, prefer one of these outcomes:

- add to the primary API because most apps need it;
- add to advanced API because integrations need it;
- keep it internal until a real second use case appears.

## Inspecting source pixels

Pass `renderer: { pixelInspection: { minScale: 3 } }` to `createMediaSession()`
(or `pixelInspection` to `createMediaRenderer()`) to display distinct source
pixels at high zoom. The threshold is the actual media-to-screen scale in CSS
pixels per natural media pixel, including fit and user zoom; it is independent
of display pixel ratio. A positive, finite `minScale` is required.

Media is smoothly sampled below the threshold, and distinct pixels are restored
when zoom, container resizing, or a new frame crosses it. This policy affects
only media display: annotations keep their configured styles, and `captureFrame()`
still returns the presented source pixels. Brightness/contrast adjustments retain
the configured renderer resolution, including on Retina displays. Omit the option for smooth sampling
at every zoom.

`renderer.setDisplayAdjustments({ brightness, contrast, gamma, autoContrast })`
changes only media display. Brightness, contrast and gamma default to `1`; gamma
above `1` brightens midtones. For still images, `autoContrast: true` applies
Contrast Limited Adaptive Histogram Equalization (CLAHE) instead of manual
contrast. Brightness and gamma remain active. Auto contrast is ignored for video;
passing an empty object restores the unadjusted display. Source pixels and
annotation styles are unchanged.

`renderer.setViewportTransform({ scale, x, y })` applies an exact transform in
natural media pixels and container-relative CSS pixels. Explicit updates work
while the viewport is locked and can restore scales outside the ordinary gesture
zoom range. `setViewportLocked(true)` blocks pointer pan/zoom; toolbar resets and
restored host state remain available. After unlocking, zoom gestures can move a
restored scale gradually toward the ordinary range without jumping to its bounds.
