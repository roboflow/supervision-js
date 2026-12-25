import {
  AnnotationGestureStateKind,
  AnnotationHandleKind,
  BaseKeypointStyle,
  getAnnotationHandles,
  getDetectionRect,
  lightenColor,
  resolveAnnotationStyleState,
  resolveStyleValue,
  type AnnotationEditingEngine,
  type AnnotationEditingPreviewStyleContext,
  type AnnotationEditingState,
  type AnnotationGuideContext,
  type AnnotationGuideExtent,
  type AnnotationOverlayStyle,
  type AnnotationStyleContext,
  type AnnotationVisibility,
  type BoxFillStyle,
  type BoxStrokeStyle,
  type DetectionFrame,
  type DetectionPickResult,
  type DetectionStyleValue,
  type Detection,
  type KeypointStyle,
  type OpenStrokeStyle,
  type Point,
  type PreviewOverlayData,
  type Rect,
  type ShapeStyle,
} from "supervision-js-core";
import type { Graphics as PixiGraphics } from "pixi.js";
import {
  drawPixiPath,
  resolvePixiStroke,
  resolveScreenLength,
} from "./pixi-path";
import {
  drawPixiKeypointInstruction,
  drawPixiShapeInstruction,
} from "./pixi-vector-layer";

export interface PixiAnnotationHandleBounds {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** What the pointer guides are drawn from. */
export interface PixiAnnotationGuideDrawContext {
  frame: DetectionFrame | undefined;
  /** Pointer over the interaction hit area, in media pixels. */
  pointer: Point | null;
  marquee: { x: number; y: number; width: number; height: number } | null;
  viewportScale: number;
  mediaWidth: number;
  mediaHeight: number;
  hoveredPick?: DetectionPickResult | null;
  /** Kind of the selected annotation's handle under the pointer. */
  hoveredHandle?: AnnotationHandleKind | null;
  /** Pointer anywhere over the viewport, margin included, in media pixels. */
  viewportPointer?: Point | null;
  /** The whole viewport in media pixels. */
  viewportBounds?: PixiAnnotationHandleBounds;
}

export interface PixiAnnotationOverlayDrawContext extends PixiAnnotationGuideDrawContext {
  selectedDetectionIds: readonly (string | number)[];
  visibility?: AnnotationVisibility;
  previewOverlay?: PreviewOverlayData | null;
  now: number;
}

export interface PixiAnnotationOverlayLayer {
  attachGraphics(graphics: PixiGraphics): void;
  /**
   * Gives the guides a surface of their own, so a move that only moves them
   * redraws nothing else. Without it they draw with the rest of the overlay.
   */
  attachGuideGraphics(graphics: PixiGraphics): void;
  setStyle(style: AnnotationOverlayStyle | null | undefined): void;
  setKeypointStyle(style: KeypointStyle | null | undefined): void;
  setShapeStyle(style: ShapeStyle | null | undefined): void;
  getRenderedEditingBox(): PixiRenderedEditingBox | undefined;
  getGuideExtent(): AnnotationGuideExtent;
  /**
   * Whether guides may move on any pointer move: they span the viewport, or
   * `visible` shows them without a creation tool.
   */
  guidesFollowPointer(): boolean;
  /** Where the guides last drawn cross, in media pixels. */
  getDrawnGuidePoint(): Point | undefined;
  /** Media-space bounds of the guides last drawn across the viewport. */
  getViewportGuideBounds(): PixiAnnotationHandleBounds | undefined;
  draw(
    context: PixiAnnotationOverlayDrawContext,
  ): PixiAnnotationHandleBounds | undefined;
  /** Redraws only the guides, on their own surface; a no-op without one. */
  drawGuides(context: PixiAnnotationGuideDrawContext): void;
}

export interface PixiRenderedEditingBox {
  readonly detection: Detection;
  readonly rect: Rect;
}

export function createPixiAnnotationOverlayLayer(
  editingEngine?: AnnotationEditingEngine,
  initialStyle?: AnnotationOverlayStyle | null,
  initialKeypointStyle?: KeypointStyle | null,
  initialShapeStyle?: ShapeStyle | null,
): PixiAnnotationOverlayLayer {
  let graphics: PixiGraphics | undefined;
  let guideGraphics: PixiGraphics | undefined;
  let renderedEditingBox: PixiRenderedEditingBox | undefined;
  let viewportGuideBounds: PixiAnnotationHandleBounds | undefined;
  let drawnGuidePoint: Point | undefined;
  let style = resolveAnnotationOverlayStyle(initialStyle);
  let keypointStyle =
    initialKeypointStyle === undefined
      ? new BaseKeypointStyle()
      : initialKeypointStyle;
  let shapeStyle = initialShapeStyle ?? null;

  return {
    attachGraphics(next) {
      graphics = next;
    },
    attachGuideGraphics(next) {
      guideGraphics = next;
    },
    setStyle(next) {
      if (next !== undefined) style = resolveAnnotationOverlayStyle(next);
    },
    setKeypointStyle(next) {
      if (next !== undefined) keypointStyle = next;
    },
    setShapeStyle(next) {
      if (next !== undefined) shapeStyle = next;
    },
    getRenderedEditingBox() {
      return renderedEditingBox;
    },
    getGuideExtent() {
      return style.guide.extent ?? "media";
    },
    guidesFollowPointer() {
      const { extent, visible } = style.guide;
      return (
        extent === "viewport" ||
        visible === true ||
        typeof visible === "function"
      );
    },
    getDrawnGuidePoint() {
      return drawnGuidePoint;
    },
    getViewportGuideBounds() {
      return viewportGuideBounds;
    },
    draw(context) {
      renderedEditingBox = undefined;
      if (guideGraphics) redrawGuides(guideGraphics, context);
      if (!graphics) return;
      graphics.clear();
      drawExternalPreview(
        graphics,
        context.previewOverlay,
        context.viewportScale,
        style,
      );
      renderedEditingBox = drawEditingPreview(
        graphics,
        editingEngine,
        context,
        style,
        keypointStyle,
        shapeStyle,
      );
      const handleBounds = drawSelectionHandles(
        graphics,
        context,
        style,
        editingEngine,
      );
      drawMarquee(graphics, context.marquee, style);
      if (!guideGraphics) redrawGuides(graphics, context);
      drawLoading(graphics, context, style);
      return handleBounds;
    },
    drawGuides(context) {
      if (guideGraphics) redrawGuides(guideGraphics, context);
    },
  };

  function redrawGuides(
    target: PixiGraphics,
    context: PixiAnnotationGuideDrawContext,
  ) {
    if (target === guideGraphics) target.clear();
    const guides = drawGuides(target, editingEngine, context, style);
    drawnGuidePoint = guides?.point;
    viewportGuideBounds = guides?.viewportBounds;
  }
}

function drawEditingPreview(
  graphics: PixiGraphics,
  engine: AnnotationEditingEngine | undefined,
  context: Parameters<PixiAnnotationOverlayLayer["draw"]>[0],
  style: ResolvedAnnotationOverlayStyle,
  keypointStyle: KeypointStyle | null,
  shapeStyle: ShapeStyle | null,
): PixiRenderedEditingBox | undefined {
  const state = engine?.getState();
  const detection = state?.preview;
  if (!detection) return;
  const { frame } = context;
  const indexOf = (id: string | number | null | undefined) =>
    id === null || id === undefined
      ? -1
      : (frame?.detections.findIndex((source) => source.id === id) ?? -1);
  // Each moving detection takes its source's place in the frame.
  const previews = new Map<number, Detection>();
  for (const companion of state.groupPreviews ?? []) {
    const index = indexOf(companion.id);
    if (index >= 0) previews.set(index, companion);
  }
  const sourceIndex = indexOf(state.activeDetectionId);
  if (sourceIndex >= 0) previews.set(sourceIndex, detection);
  const detections =
    frame?.detections.map((source, index) => previews.get(index) ?? source) ??
    [];
  const previewFrame: DetectionFrame = {
    ...frame,
    detections: sourceIndex < 0 ? [...detections, detection] : detections,
    mediaTime: frame?.mediaTime ?? 0,
  };
  // Companions first, so the pressed detection draws on top of them.
  for (const [index, companion] of previews)
    if (index !== sourceIndex)
      drawPreviewDetection(
        graphics,
        state,
        companion,
        index,
        previewFrame,
        context,
        style,
        keypointStyle,
        shapeStyle,
      );
  return drawPreviewDetection(
    graphics,
    state,
    detection,
    sourceIndex < 0 ? detections.length : sourceIndex,
    previewFrame,
    context,
    style,
    keypointStyle,
    shapeStyle,
  );
}

function drawPreviewDetection(
  graphics: PixiGraphics,
  state: AnnotationEditingState,
  detection: Detection,
  detectionIndex: number,
  previewFrame: DetectionFrame,
  context: Parameters<PixiAnnotationOverlayLayer["draw"]>[0],
  style: ResolvedAnnotationOverlayStyle,
  keypointStyle: KeypointStyle | null,
  shapeStyle: ShapeStyle | null,
): PixiRenderedEditingBox | undefined {
  const { viewportScale } = context;
  const previewVisibility = resolveAnnotationStyleState(
    detection,
    context.visibility,
  );
  const previewContext: AnnotationStyleContext = {
    detectionIndex,
    frame: previewFrame,
    mediaTime: previewFrame.mediaTime,
    selected: true,
    viewportScale,
    ...previewVisibility,
    isCreating:
      state.kind === AnnotationGestureStateKind.Creating ||
      previewVisibility.isCreating,
  };
  if (previewContext.hidden) return;
  // Mask previews retain their source layers (the brush owns their pixels),
  // so their decorations must stay there rather than be drawn a second time.
  const replacesSource =
    !detection.mask &&
    state.activeDetectionId !== null &&
    (state.kind === AnnotationGestureStateKind.Moving ||
      state.kind === AnnotationGestureStateKind.Resizing ||
      state.kind === AnnotationGestureStateKind.Rotating);
  const shapes =
    state.kind === AnnotationGestureStateKind.Creating || replacesSource
      ? shapeStyle?.resolve(detection, previewContext)
      : undefined;
  let renderedBox: PixiRenderedEditingBox | undefined;
  const styleContext: AnnotationEditingPreviewStyleContext = {
    gestureKind: state.kind,
    viewportScale,
  };
  const stroke = resolveStyleValue(
    style.editingPreview.stroke,
    detection,
    styleContext,
  )!;
  const boxFill = resolveStyleValue(
    style.editingPreview.boxFill,
    detection,
    styleContext,
  )!;
  const polygonFill = resolveStyleValue(
    style.editingPreview.polygonFill,
    detection,
    styleContext,
  )!;
  const closeZoneStroke = resolveStyleValue(
    style.editingPreview.closeZoneStroke,
    detection,
    styleContext,
  )!;
  const resolveDraft = <TValue>(
    value:
      | DetectionStyleValue<TValue, AnnotationEditingPreviewStyleContext>
      | undefined,
  ) => resolveStyleValue(value, detection, styleContext);
  // Rects coexist with keypoints and OBBs as independent editable geometry.
  // Polygon, polyline and mask rects are derived bounds instead.
  if (
    detection.rect &&
    !detection.mask &&
    !detection.polygon &&
    !detection.polyline
  ) {
    const { x, y, width, height } = detection.rect;
    // The source detection is hidden while it is edited, so the preview
    // carries the box fill as well as its outline.
    graphics
      .roundRect(
        x - width / 2,
        y - height / 2,
        width,
        height,
        resolveScreenLength(1, viewportScale),
      )
      .fill(boxFill);
    drawPixiPath(
      graphics,
      [
        { x: x - width / 2, y: y - height / 2 },
        { x: x + width / 2, y: y - height / 2 },
        { x: x + width / 2, y: y + height / 2 },
        { x: x - width / 2, y: y + height / 2 },
      ],
      true,
      stroke,
      viewportScale,
    );
    if (
      width > 0 &&
      height > 0 &&
      (boxFill.alpha > 0 || (stroke.alpha > 0 && stroke.width > 0))
    ) {
      renderedBox = { detection, rect: detection.rect };
    }
  }
  for (const instruction of shapes ?? [])
    drawPixiShapeInstruction(graphics, instruction, viewportScale);
  if (detection.polygon) {
    if (state.kind === AnnotationGestureStateKind.Creating) {
      drawCreatingPolygon(
        graphics,
        detection.polygon.points,
        viewportScale,
        stroke,
        closeZoneStroke,
        {
          closingStroke: resolveDraft(style.editingPreview.draftClosingStroke),
          cursorStroke: resolveDraft(style.editingPreview.draftCursorStroke),
          vertexFill: resolveDraft(style.editingPreview.draftVertexFill),
          vertexStroke: resolveDraft(style.editingPreview.draftVertexStroke),
          vertexShape: style.editingPreview.draftVertexShape ?? "circle",
        },
      );
      return renderedBox;
    }
    graphics
      .poly(
        detection.polygon.points.flatMap(({ x, y }) => [x, y]),
        true,
      )
      .fill(polygonFill);
    drawPixiPath(
      graphics,
      detection.polygon.points,
      true,
      stroke,
      viewportScale,
    );
  }
  // Keep the OBB's own vertices visible alongside any independent rect.
  if (detection.orientedBox) {
    graphics
      .poly(
        detection.orientedBox.points.flatMap(({ x, y }) => [x, y]),
        true,
      )
      .fill(polygonFill);
    drawPixiPath(
      graphics,
      detection.orientedBox.points,
      true,
      stroke,
      viewportScale,
    );
  }
  if (detection.polyline)
    drawPixiPath(
      graphics,
      detection.polyline.points,
      false,
      stroke,
      viewportScale,
    );
  if (detection.keypoints && keypointStyle) {
    const instruction = keypointStyle.resolve(detection, previewContext);
    if (instruction)
      drawPixiKeypointInstruction(graphics, instruction, viewportScale);
  }
  return renderedBox;
}

const CREATION_VERTEX_RADIUS = 6;
const CREATION_VERTEX_STROKE_WIDTH = 1.5;
/** The editing engine's close zone (`CLOSE_ZONE_SCREEN_PX`): a press inside this ring closes the draft. */
const CREATION_CLOSE_ZONE_RADIUS = 7;
const CREATION_CLOSE_DOT_RADIUS = 6;
const CREATION_CLOSE_COLOR_MIN_DISTANCE = 100;

/**
 * Render a multi-click polygon as an open, progressive gesture. The editing
 * engine stores the live cursor as the final point, while every preceding
 * point is a committed vertex in the current gesture.
 */
function drawCreatingPolygon(
  graphics: PixiGraphics,
  points: readonly Point[],
  viewportScale: number,
  stroke: BoxStrokeStyle,
  closeZoneStroke: BoxStrokeStyle,
  draft: {
    readonly closingStroke: BoxStrokeStyle | undefined;
    readonly cursorStroke: BoxStrokeStyle | undefined;
    readonly vertexFill: BoxFillStyle | undefined;
    readonly vertexStroke: BoxStrokeStyle | undefined;
    readonly vertexShape: "circle" | "square";
  },
) {
  if (points.length < 2) return;

  const placed = points.slice(0, -1);
  const cursor = points.at(-1)!;
  const first = placed[0]!;
  const last = placed.at(-1)!;
  const nearClose =
    placed.length >= 3 &&
    Math.hypot(cursor.x - first.x, cursor.y - first.y) * viewportScale <=
      CREATION_CLOSE_ZONE_RADIUS;

  drawPixiPath(graphics, placed, false, stroke, viewportScale);

  if (nearClose) {
    drawPixiPath(
      graphics,
      [last, first],
      false,
      {
        ...closeZoneStroke,
        color: resolveCloseHighlightColor(stroke.color, closeZoneStroke.color),
        width: stroke.width * 1.5,
      },
      viewportScale,
    );
  } else {
    const ghostStroke: BoxStrokeStyle = {
      ...stroke,
      alpha: stroke.alpha * 0.6,
      dash: [6, 4],
      width: stroke.width * 0.8,
    };
    const cursorStroke = draft.cursorStroke ?? ghostStroke;
    const closingStroke = draft.closingStroke ?? ghostStroke;
    if (isVisibleStroke(cursorStroke)) {
      drawPixiPath(
        graphics,
        [last, cursor],
        false,
        cursorStroke,
        viewportScale,
      );
    }
    if (placed.length >= 3 && isVisibleStroke(closingStroke)) {
      drawPixiPath(
        graphics,
        [cursor, first],
        false,
        closingStroke,
        viewportScale,
      );
    }
  }

  const vertexFill = draft.vertexFill ?? {
    alpha: stroke.alpha,
    color: lightenColor(stroke.color, 0.5),
  };
  const vertexStroke = resolvePixiStroke(
    draft.vertexStroke ?? {
      alpha: stroke.alpha,
      color: stroke.color,
      width: CREATION_VERTEX_STROKE_WIDTH,
    },
    viewportScale,
  );
  for (const [index, point] of placed.entries()) {
    if (nearClose && index === 0) continue;
    drawHandleShape(
      graphics,
      draft.vertexShape,
      point,
      resolveScreenLength(CREATION_VERTEX_RADIUS, viewportScale),
    )
      .fill(vertexFill)
      .stroke(vertexStroke);
  }

  if (placed.length < 3) return;
  const closeRadius = resolveScreenLength(
    CREATION_CLOSE_ZONE_RADIUS,
    viewportScale,
  );
  if (!nearClose) {
    graphics
      .circle(first.x, first.y, closeRadius)
      .stroke(
        resolvePixiStroke(
          { ...stroke, alpha: stroke.alpha * 0.5, width: stroke.width * 0.5 },
          viewportScale,
        ),
      );
    return;
  }

  const highlightColor = resolveCloseHighlightColor(
    stroke.color,
    closeZoneStroke.color,
  );
  graphics
    .circle(first.x, first.y, closeRadius)
    .fill({ alpha: 0.2, color: highlightColor })
    .stroke(
      resolvePixiStroke(
        {
          ...closeZoneStroke,
          color: highlightColor,
          width: stroke.width,
        },
        viewportScale,
      ),
    );
  // The first vertex keeps its shape inside the round close zone.
  drawHandleShape(
    graphics,
    draft.vertexShape,
    first,
    resolveScreenLength(CREATION_CLOSE_DOT_RADIUS, viewportScale),
  ).fill({ alpha: 1, color: highlightColor });
}

/** A disc, or a square as wide as that disc, centered on the point. */
function drawHandleShape(
  graphics: PixiGraphics,
  shape: "circle" | "square",
  point: Point,
  radius: number,
): PixiGraphics {
  return shape === "square"
    ? graphics.rect(point.x - radius, point.y - radius, radius * 2, radius * 2)
    : graphics.circle(point.x, point.y, radius);
}

function isVisibleStroke(stroke: BoxStrokeStyle) {
  return stroke.alpha > 0 && stroke.width > 0;
}

function resolveCloseHighlightColor(
  creationColor: number,
  preferredHighlight: number,
) {
  const red =
    ((creationColor >> 16) & 0xff) - ((preferredHighlight >> 16) & 0xff);
  const green =
    ((creationColor >> 8) & 0xff) - ((preferredHighlight >> 8) & 0xff);
  const blue = (creationColor & 0xff) - (preferredHighlight & 0xff);
  return Math.hypot(red, green, blue) >= CREATION_CLOSE_COLOR_MIN_DISTANCE
    ? preferredHighlight
    : 0xffffff;
}

function drawSelectionHandles(
  graphics: PixiGraphics,
  context: Parameters<PixiAnnotationOverlayLayer["draw"]>[0],
  style: ResolvedAnnotationOverlayStyle,
  engine: AnnotationEditingEngine | undefined,
): PixiAnnotationHandleBounds | undefined {
  let bounds: PixiAnnotationHandleBounds | undefined;
  const selected = new Set(context.selectedDetectionIds);
  for (const [detectionIndex, detection] of (
    context.frame?.detections ?? []
  ).entries()) {
    if (detection.id === undefined || !selected.has(detection.id)) continue;
    const styleContext: AnnotationStyleContext = {
      detectionIndex,
      frame: context.frame!,
      mediaTime: context.frame!.mediaTime,
      selected: true,
      viewportScale: context.viewportScale,
    };
    const fill = resolveStyleValue(
      style.selectionHandle.fill,
      detection,
      styleContext,
    ) ?? { alpha: 1, color: 0xffffff };
    const stroke = resolveStyleValue(
      style.selectionHandle.stroke,
      detection,
      styleContext,
    ) ?? { alpha: 1, color: 0x2563eb, width: 2 };
    const vertexFill =
      resolveStyleValue(
        style.selectionHandle.vertexFill,
        detection,
        styleContext,
      ) ?? fill;
    const vertexStroke =
      resolveStyleValue(
        style.selectionHandle.vertexStroke,
        detection,
        styleContext,
      ) ?? stroke;
    const resizeFill =
      resolveStyleValue(
        style.selectionHandle.resizeFill,
        detection,
        styleContext,
      ) ?? fill;
    const resizeStroke =
      resolveStyleValue(
        style.selectionHandle.resizeStroke,
        detection,
        styleContext,
      ) ?? stroke;
    // Handles ride on the live preview so they follow a move or reshape.
    const state = engine?.getState();
    const preview =
      state &&
      (state.kind === AnnotationGestureStateKind.Moving ||
        state.kind === AnnotationGestureStateKind.Resizing ||
        state.kind === AnnotationGestureStateKind.Rotating) &&
      detection.id !== undefined
        ? state.activeDetectionId === detection.id
          ? state.preview
          : (state.groupPreviews?.find(({ id }) => id === detection.id) ?? null)
        : null;
    const source = preview ?? detection;
    const handles =
      engine?.getHandles?.(source, context.viewportScale) ??
      getAnnotationHandles(source, context.viewportScale);
    // Hidden handles still count toward the bounds, so the surface keeps its
    // size through the drag.
    // A whole-annotation drag hides them from the press; a handle drag from
    // its first move, so a click on a vertex or side never blinks them.
    const moving =
      state?.kind === AnnotationGestureStateKind.Moving &&
      (state.activeDetectionId === detection.id ||
        state.groupPreviews?.some(({ id }) => id === detection.id) === true);
    const hidden =
      (moving || preview !== null) &&
      style.selectionHandle.hideWhileDragging === true &&
      handles.find(({ id }) => id === state?.activeHandleId)?.kind !==
        AnnotationHandleKind.Keypoint;
    // A box's center mark rides on the preview too, and stays while its
    // handles are hidden.
    if (
      style.selectionHandle.centerMark !== undefined &&
      handles.length > 0 &&
      source.rect &&
      !source.polygon &&
      !source.polyline &&
      !source.mask
    ) {
      const centerMark = resolveStyleValue(
        style.selectionHandle.centerMark,
        detection,
        styleContext,
      );
      if (centerMark)
        drawCenterMark(
          graphics,
          source.rect,
          centerMark,
          context.viewportScale,
        );
    }
    // Stems sit behind the controls, including the edge midpoint they start at.
    for (const handle of handles) {
      if (handle.stemFrom && !hidden) {
        drawPixiPath(
          graphics,
          [handle.stemFrom, handle.point],
          false,
          stroke,
          context.viewportScale,
        );
      }
    }
    for (const handle of handles) {
      const alpha =
        handle.kind === AnnotationHandleKind.AddVertex
          ? style.selectionHandle.addVertexAlpha
          : handle.kind === AnnotationHandleKind.Keypoint
            ? style.selectionHandle.keypointAlpha
            : handle.kind === AnnotationHandleKind.Resize && handle.span
              ? (style.selectionHandle.sideAlpha ?? 1)
              : 1;
      if (alpha <= 0) continue;
      const radius = Math.max(handle.radius, handle.hitSize / 2);
      bounds = {
        left: Math.min(bounds?.left ?? Infinity, handle.point.x - radius),
        top: Math.min(bounds?.top ?? Infinity, handle.point.y - radius),
        right: Math.max(bounds?.right ?? -Infinity, handle.point.x + radius),
        bottom: Math.max(bounds?.bottom ?? -Infinity, handle.point.y + radius),
      };
      if (hidden) continue;
      const vertex = handle.kind === AnnotationHandleKind.Vertex;
      const resize = handle.kind === AnnotationHandleKind.Resize;
      const handleFill = vertex ? vertexFill : resize ? resizeFill : fill;
      const handleStroke = vertex
        ? vertexStroke
        : resize
          ? resizeStroke
          : stroke;
      drawHandleShape(
        graphics,
        (vertex
          ? style.selectionHandle.vertexShape
          : resize
            ? style.selectionHandle.resizeShape
            : undefined) ?? "circle",
        handle.point,
        handle.radius,
      );
      graphics.fill({ ...handleFill, alpha: handleFill.alpha * alpha });
      graphics.stroke(
        resolvePixiStroke(
          { ...handleStroke, alpha: handleStroke.alpha * alpha },
          context.viewportScale,
        ),
      );
    }
  }
  return bounds;
}

const CENTER_MARK_SIZE = 10;

/** Four ticks around a box's center, 10 screen px across, the middle half open. */
function drawCenterMark(
  graphics: PixiGraphics,
  rect: Rect,
  stroke: OpenStrokeStyle,
  viewportScale: number,
) {
  const outer = resolveScreenLength(CENTER_MARK_SIZE / 2, viewportScale);
  const inner = outer / 2;
  const { x, y } = rect;
  for (const [from, to] of [
    [
      { x: x - outer, y },
      { x: x - inner, y },
    ],
    [
      { x: x + inner, y },
      { x: x + outer, y },
    ],
    [
      { x, y: y - outer },
      { x, y: y - inner },
    ],
    [
      { x, y: y + inner },
      { x, y: y + outer },
    ],
  ] as const)
    drawPixiPath(graphics, [from, to], false, stroke, viewportScale);
}

function drawMarquee(
  graphics: PixiGraphics,
  marquee: { x: number; y: number; width: number; height: number } | null,
  style: ResolvedAnnotationOverlayStyle,
) {
  if (!marquee) return;
  graphics.rect(marquee.x, marquee.y, marquee.width, marquee.height);
  graphics.fill(style.marquee.fill);
}

/**
 * Crosshair through the pointer. Media guides follow the pointer over the
 * interaction hit area and span the media; viewport guides follow it anywhere
 * over the viewport and span all of it, and their bounds are returned so the
 * scene can extend its surface over the margin. Returns nothing when no guides
 * are drawn.
 */
function drawGuides(
  graphics: PixiGraphics,
  engine: AnnotationEditingEngine | undefined,
  context: PixiAnnotationGuideDrawContext,
  style: ResolvedAnnotationOverlayStyle,
):
  | {
      readonly point: Point;
      readonly viewportBounds: PixiAnnotationHandleBounds | undefined;
    }
  | undefined {
  const { extent, visible } = style.guide;
  const spansViewport = extent === "viewport";
  // Guides the host enables follow the scene's own pointer, which stays under
  // the cursor through pans and zooms and needs no interaction layer.
  const followsPointer =
    spansViewport || visible === true || typeof visible === "function";
  const bounds = spansViewport
    ? context.viewportBounds
    : {
        left: 0,
        top: 0,
        right: context.mediaWidth,
        bottom: context.mediaHeight,
      };
  const pointer = followsPointer ? context.viewportPointer : context.pointer;
  if (!pointer || !bounds) return;
  if (
    followsPointer &&
    !spansViewport &&
    (pointer.x < bounds.left ||
      pointer.x > bounds.right ||
      pointer.y < bounds.top ||
      pointer.y > bounds.bottom)
  )
    return;
  if (visible === undefined) {
    // The original default: media guides for a creation tool over a frame.
    if (!engine?.hasCreationTool() || !context.frame) return;
  } else if (
    typeof visible === "function"
      ? !visible(resolveGuideContext(pointer, engine, context))
      : !visible
  ) {
    return;
  }
  for (const stroke of [style.guide.shadowStroke, style.guide.stroke]) {
    drawPixiPath(
      graphics,
      [
        { x: bounds.left, y: pointer.y },
        { x: bounds.right, y: pointer.y },
      ],
      false,
      stroke,
      context.viewportScale,
    );
    drawPixiPath(
      graphics,
      [
        { x: pointer.x, y: bounds.top },
        { x: pointer.x, y: bounds.bottom },
      ],
      false,
      stroke,
      context.viewportScale,
    );
  }
  return {
    point: { x: pointer.x, y: pointer.y },
    viewportBounds: spansViewport ? bounds : undefined,
  };
}

function resolveGuideContext(
  point: Point,
  engine: AnnotationEditingEngine | undefined,
  context: PixiAnnotationGuideDrawContext,
): AnnotationGuideContext {
  const engineKind = engine?.getState().kind ?? AnnotationGestureStateKind.Idle;
  return {
    creationTool: engine?.hasCreationTool() ?? false,
    gestureKind:
      engineKind === AnnotationGestureStateKind.Idle && context.marquee
        ? AnnotationGestureStateKind.DragSelecting
        : engineKind,
    hoveredHandle: context.hoveredHandle ?? null,
    hoveredPick: context.hoveredPick ?? null,
    overMedia:
      point.x >= 0 &&
      point.y >= 0 &&
      point.x <= context.mediaWidth &&
      point.y <= context.mediaHeight,
    point: { x: point.x, y: point.y },
  };
}

function drawExternalPreview(
  graphics: PixiGraphics,
  preview: PreviewOverlayData | null | undefined,
  viewportScale: number,
  style: ResolvedAnnotationOverlayStyle,
) {
  if (!preview) return;
  for (const points of preview.hoverPolygons ?? []) {
    graphics
      .poly(
        points.flatMap(({ x, y }) => [x, y]),
        true,
      )
      .fill(style.externalPreview.hoverFill);
    drawPixiPath(
      graphics,
      points,
      true,
      style.externalPreview.hoverStroke,
      viewportScale,
    );
  }
  for (const points of preview.draftPolygons ?? []) {
    graphics
      .poly(
        points.flatMap(({ x, y }) => [x, y]),
        true,
      )
      .fill(style.externalPreview.draftFill);
    drawPixiPath(
      graphics,
      points,
      true,
      style.externalPreview.draftStroke,
      viewportScale,
    );
  }
  for (const point of preview.points ?? []) {
    const radius = resolveScreenLength(
      style.externalPreview.pointRadius ?? DEFAULT_PREVIEW_POINT_RADIUS,
      viewportScale,
    );
    drawHandleShape(
      graphics,
      style.externalPreview.pointShape ?? "circle",
      point,
      radius,
    ).fill(
      point.positive
        ? style.externalPreview.positivePointFill
        : style.externalPreview.negativePointFill,
    );
    graphics.stroke(
      resolvePixiStroke(style.externalPreview.pointStroke, viewportScale),
    );
  }
}

function drawLoading(
  graphics: PixiGraphics,
  context: Parameters<PixiAnnotationOverlayLayer["draw"]>[0],
  style: ResolvedAnnotationOverlayStyle,
) {
  const values = context.visibility?.loadingDetectionIds;
  if (!values) return;
  const loading = values instanceof Set ? values : new Set(values);
  const angle = (context.now / 500) % (Math.PI * 2);
  for (const detection of context.frame?.detections ?? []) {
    if (
      detection.id === undefined ||
      !loading.has(detection.id) ||
      resolveAnnotationStyleState(detection, context.visibility).hidden
    ) {
      continue;
    }
    const rect = getDetectionRect(detection);
    if (!rect) continue;
    graphics.beginPath();
    graphics.arc(
      rect.x,
      rect.y,
      resolveScreenLength(10, context.viewportScale),
      angle,
      angle + Math.PI * 1.5,
    );
    const stroke = resolvePixiStroke(
      style.loading.stroke,
      context.viewportScale,
    );
    graphics.stroke({
      ...stroke,
      alpha: stroke.alpha * (0.5 + Math.sin(angle) * 0.25),
    });
  }
}

interface ResolvedAnnotationOverlayStyle {
  readonly editingPreview: {
    readonly stroke: NonNullable<
      NonNullable<AnnotationOverlayStyle["editingPreview"]>["stroke"]
    >;
    readonly boxFill: NonNullable<
      NonNullable<AnnotationOverlayStyle["editingPreview"]>["boxFill"]
    >;
    readonly polygonFill: NonNullable<
      NonNullable<AnnotationOverlayStyle["editingPreview"]>["polygonFill"]
    >;
    readonly closeZoneStroke: NonNullable<
      NonNullable<AnnotationOverlayStyle["editingPreview"]>["closeZoneStroke"]
    >;
    readonly draftVertexFill?: NonNullable<
      AnnotationOverlayStyle["editingPreview"]
    >["draftVertexFill"];
    readonly draftVertexStroke?: NonNullable<
      AnnotationOverlayStyle["editingPreview"]
    >["draftVertexStroke"];
    readonly draftCursorStroke?: NonNullable<
      AnnotationOverlayStyle["editingPreview"]
    >["draftCursorStroke"];
    readonly draftClosingStroke?: NonNullable<
      AnnotationOverlayStyle["editingPreview"]
    >["draftClosingStroke"];
    readonly draftVertexShape?: "circle" | "square";
  };
  readonly selectionHandle: {
    readonly fill: NonNullable<
      NonNullable<AnnotationOverlayStyle["selectionHandle"]>["fill"]
    >;
    readonly stroke: NonNullable<
      NonNullable<AnnotationOverlayStyle["selectionHandle"]>["stroke"]
    >;
    readonly vertexFill?: NonNullable<
      AnnotationOverlayStyle["selectionHandle"]
    >["vertexFill"];
    readonly vertexStroke?: NonNullable<
      AnnotationOverlayStyle["selectionHandle"]
    >["vertexStroke"];
    readonly vertexShape?: "circle" | "square";
    readonly resizeFill?: NonNullable<
      AnnotationOverlayStyle["selectionHandle"]
    >["resizeFill"];
    readonly resizeStroke?: NonNullable<
      AnnotationOverlayStyle["selectionHandle"]
    >["resizeStroke"];
    readonly resizeShape?: "circle" | "square";
    readonly sideAlpha: number;
    readonly centerMark?: NonNullable<
      AnnotationOverlayStyle["selectionHandle"]
    >["centerMark"];
    readonly hideWhileDragging?: boolean;
    readonly addVertexAlpha: number;
    readonly keypointAlpha: number;
  };
  readonly marquee: { readonly fill: BoxFillStyle };
  readonly guide: {
    readonly stroke: BoxStrokeStyle;
    readonly shadowStroke: BoxStrokeStyle;
    readonly extent?: AnnotationGuideExtent;
    readonly visible?: NonNullable<AnnotationOverlayStyle["guide"]>["visible"];
  };
  readonly externalPreview: {
    readonly hoverFill: BoxFillStyle;
    readonly hoverStroke: BoxStrokeStyle;
    readonly draftFill: BoxFillStyle;
    readonly draftStroke: BoxStrokeStyle;
    readonly positivePointFill: BoxFillStyle;
    readonly negativePointFill: BoxFillStyle;
    readonly pointStroke: BoxStrokeStyle;
    readonly pointShape?: "circle" | "square";
    readonly pointRadius?: number;
  };
  readonly loading: { readonly stroke: BoxStrokeStyle };
}

/** Screen pixels from a prompt point's center to its edge. */
const DEFAULT_PREVIEW_POINT_RADIUS = 5;

const DEFAULT_ANNOTATION_OVERLAY_STYLE: ResolvedAnnotationOverlayStyle = {
  editingPreview: {
    stroke: { alpha: 1, color: 0x00ff66, width: 2 },
    boxFill: { alpha: 0.08, color: 0x00ff66 },
    polygonFill: { alpha: 0.16, color: 0x22c55e },
    closeZoneStroke: { alpha: 1, color: 0x22c55e, width: 2 },
  },
  selectionHandle: {
    fill: { alpha: 1, color: 0xffffff },
    stroke: { alpha: 1, color: 0x2563eb, width: 2 },
    addVertexAlpha: 0.55,
    keypointAlpha: 1,
    sideAlpha: 1,
  },
  marquee: { fill: { alpha: 0.2, color: 0x3b82f6 } },
  guide: {
    stroke: { alpha: 1, color: 0xffffff, dash: [6, 4], width: 1 },
    shadowStroke: { alpha: 0.75, color: 0x000000, dash: [6, 4], width: 3 },
  },
  externalPreview: {
    hoverFill: { alpha: 0.12, color: 0x60a5fa },
    hoverStroke: { alpha: 0.8, color: 0x60a5fa, width: 2 },
    draftFill: { alpha: 0.2, color: 0x22c55e },
    draftStroke: { alpha: 1, color: 0x22c55e, width: 2 },
    positivePointFill: { alpha: 1, color: 0x22c55e },
    negativePointFill: { alpha: 1, color: 0xef4444 },
    pointStroke: { alpha: 1, color: 0xffffff, width: 2 },
  },
  loading: { stroke: { alpha: 1, color: 0xffffff, width: 2 } },
};

function resolveAnnotationOverlayStyle(
  style: AnnotationOverlayStyle | null | undefined,
): ResolvedAnnotationOverlayStyle {
  return {
    editingPreview: {
      ...DEFAULT_ANNOTATION_OVERLAY_STYLE.editingPreview,
      ...style?.editingPreview,
    },
    selectionHandle: {
      ...DEFAULT_ANNOTATION_OVERLAY_STYLE.selectionHandle,
      ...style?.selectionHandle,
    },
    marquee: {
      ...DEFAULT_ANNOTATION_OVERLAY_STYLE.marquee,
      ...style?.marquee,
    },
    guide: {
      ...DEFAULT_ANNOTATION_OVERLAY_STYLE.guide,
      ...style?.guide,
    },
    externalPreview: {
      ...DEFAULT_ANNOTATION_OVERLAY_STYLE.externalPreview,
      ...style?.externalPreview,
    },
    loading: {
      ...DEFAULT_ANNOTATION_OVERLAY_STYLE.loading,
      ...style?.loading,
    },
  };
}
