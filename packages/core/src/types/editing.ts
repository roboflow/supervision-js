import type { Detection, Point, Rect } from "#types/detections";
import type { DetectionPickResult } from "#types/interaction";
import type { BoxFillStyle, BoxStrokeStyle } from "#types/box-style";
import type { OpenStrokeStyle } from "#types/paint-style";
import type { AnnotationStyleContext, DetectionStyleValue } from "#types/style";

export enum AnnotationGeometryKind {
  Box = "box",
  OrientedBox = "orientedBox",
  Polygon = "polygon",
  Polyline = "polyline",
  Keypoints = "keypoints",
  Mask = "mask",
}

export enum AnnotationGestureStateKind {
  Idle = "idle",
  Creating = "creating",
  Moving = "moving",
  Resizing = "resizing",
  Rotating = "rotating",
  DragSelecting = "dragSelecting",
}

export enum AnnotationHandleKind {
  Resize = "resize",
  Rotate = "rotate",
  Vertex = "vertex",
  AddVertex = "addVertex",
  Keypoint = "keypoint",
}

export interface AnnotationHandleDefinition {
  readonly id: string;
  readonly kind: AnnotationHandleKind;
  readonly point: Point;
  readonly cursor: string;
  readonly geometryIndex?: number;
  readonly edgeIndex?: number;
  readonly radius: number;
  readonly hitSize: number;
  /**
   * Media-space segment the handle also accepts the pointer along, in a band
   * `hitWidth` wide. Point hit areas are checked first, so corners and
   * keypoints keep priority over a box side.
   */
  readonly span?: {
    readonly from: Point;
    readonly to: Point;
    readonly hitWidth: number;
  };
  /** Media-space start of the stem drawn toward a rotation control. */
  readonly stemFrom?: Point;
}

export interface AnnotationPointerInput {
  readonly point: Point;
  readonly timestamp: number;
  /** Natural media size. Bounds box gestures and dragged or inserted polygon vertices. */
  readonly mediaDimensions?: Pick<Rect, "width" | "height">;
  readonly button?: number;
  readonly shiftKey?: boolean;
  readonly altKey?: boolean;
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  readonly detail?: number;
  readonly pointerId?: number;
}

/** Keyboard modifier snapshot; omitted keys are released. */
export type AnnotationModifierKeys = Pick<
  AnnotationPointerInput,
  "shiftKey" | "altKey" | "ctrlKey" | "metaKey"
>;

/** Rotation handle placement on an ordered rectangle's local edge. */
export interface AnnotationRotationHandleOptions {
  /** Ordered top/right/bottom/left edge; defaults to 0 (top). */
  readonly edgeIndex?: 0 | 1 | 2 | 3;
  /** Outward distance from the edge in CSS pixels; defaults to 24. */
  readonly offset?: number;
  /** Outward stem start distance in CSS pixels; defaults to 0 and must not exceed offset. */
  readonly stemOffset?: number;
}

export interface AnnotationHandleOptions {
  readonly rotationHandle?:
    | AnnotationRotationHandleOptions
    | ((detection: Detection) => AnnotationRotationHandleOptions);
  /**
   * Where a polygon or polyline takes the press that inserts a vertex.
   * `"midpoint"`, the default, takes it only on each edge's midpoint handle,
   * and only a drag inserts. `"edge"` also takes it anywhere along the edge,
   * in a band as wide as a box side's, and a click inserts the vertex at the
   * closest point on the edge. Vertex and midpoint hit areas keep priority.
   * An engine applies this only while no creation tool is set, unless its
   * `edgeInsertionWithCreationTool` is true.
   */
  readonly vertexInsertion?: "midpoint" | "edge";
  /**
   * Width in CSS pixels of the band along each edge that takes the insertion
   * press with `vertexInsertion: "edge"`, centered on the edge. Defaults to 6,
   * a box side's width. It stays that wide on screen at any zoom.
   */
  readonly edgeHitWidth?: number;
}

export interface AnnotationRotationContext {
  /** Original detection at gesture start, with its metadata and ordered axes. */
  readonly detection: Detection;
  /** Initial clockwise radians, in the geometry helper's [-PI, PI] convention. */
  readonly initialRotation: number;
  /** Latest raw pointer input, including the current modifier snapshot. */
  readonly input: AnnotationPointerInput;
}

export interface AnnotationCreationTool {
  readonly geometry: AnnotationGeometryKind;
  /** OrientedBox drag creation supplies clockwise corners with local +x along the dominant drag direction. */
  createDetection(geometry: Rect | readonly Point[]): Detection;
  readonly minVertices?: number;
  readonly mode?: "drag" | "multiClick" | "freehand";
  readonly shouldCommit?: (geometry: Rect | readonly Point[]) => boolean;
  /** Called when a completed creation gesture is rejected, never on cancel(). */
  readonly onRejected?: () => void;
}

export interface AnnotationEditingState {
  readonly kind: AnnotationGestureStateKind;
  readonly preview: Detection | null;
  readonly activeDetectionId: string | number | null;
  readonly activeHandleId: string | null;
  readonly pointerId: number | null;
  /**
   * Media-space point the gesture is placing, where `preview` has it after
   * the engine's own constraints. Follow this rather than the pointer, for
   * example to magnify the pixels around it: a polygon vertex or box edge
   * stops at the media bounds when the input carries `mediaDimensions`, and a
   * box keeps its minimum size and lets a corner cross the opposite one, so
   * the point can lag behind the pointer or leave it.
   *
   * While `Resizing`, once the handle has moved: the dragged polygon or
   * polyline vertex (an inserted one too), keypoint, or corner of a box or
   * oriented box. For a side, the point of the moved side nearest the
   * pointer, not its midpoint. Keypoints, polyline vertices and oriented
   * boxes are not bounded by the media.
   *
   * While `Creating`: the dragged corner of a new box, bounded by the media;
   * the end of a multi-click draft, which follows the pointer between clicks
   * and returns to the last vertex on Undo or an interrupted contact; or the
   * last point of a freehand stroke.
   *
   * `null` otherwise: idle, moving or rotating a whole shape, and a pressed
   * handle that has not moved yet. Optional so custom engines need not
   * report it; `createAnnotationEditingEngine()` always does.
   */
  readonly activePoint?: Point | null;
  /**
   * While `Moving` a group: the other detections that move with
   * `activeDetectionId`, each with its id, from the press on. They keep their
   * geometry until the move starts, then follow the pointer as `preview`
   * does. `preview` stays the pressed detection's. Absent for a single
   * detection, and always from an engine created without `onGroupCommit`.
   */
  readonly groupPreviews?: readonly Detection[];
}

/** One detection a group move changed, with the detection it replaces. */
export interface AnnotationGroupCommit {
  readonly detection: Detection;
  readonly previous: Detection;
}

export interface AnnotationEditingEngineOptions extends AnnotationHandleOptions {
  /** Constrain an absolute clockwise rotation candidate in radians. Called once
   * per preview or commit from original geometry, never from a prior preview.
   * Return finite radians; the engine normalizes the result to [-PI, PI]. */
  readonly resolveRotation?: (
    radians: number,
    context: AnnotationRotationContext,
  ) => number;
  readonly viewportScale?: () => number;
  /**
   * What a click on a polygon or polyline vertex does: a press released
   * where it started. A vertex moves with the first pixel of travel, as
   * every handle does, so a short nudge never counts as a click. `"none"`, the
   * default, leaves the geometry unchanged. `"delete"` removes the vertex as `deleteVertex()`
   * does, keeping at least three polygon or two polyline vertices. Keypoints
   * are not vertices. It applies while a creation tool is set too: a press on
   * the selected annotation's vertex takes that handle, so it never places a
   * new annotation's point.
   */
  readonly vertexClick?: "none" | "delete";
  /**
   * Keeps `vertexInsertion: "edge"` while a creation tool is set. A press on
   * the selected polygon's or polyline's edge then inserts a vertex, as it does
   * without a tool, instead of placing the first point of a new annotation.
   * A path being drawn keeps its presses: while it is drawn, the selected
   * annotation offers no insertion handle, its midpoints included, so the next
   * point never inserts into it. Defaults to false.
   */
  readonly edgeInsertionWithCreationTool?: boolean;
  readonly onStateChange?: (state: AnnotationEditingState) => void;
  readonly onPreview?: (preview: Detection | null) => void;
  /** Runs before terminal idle subscribers; getState() already reflects completion. */
  readonly onCommit?: (
    detection: Detection,
    previous: Detection | null,
  ) => void;
  /**
   * Turns on group moves: `beginMove` with companions then moves them too,
   * and their release calls this once, never `onCommit`, with every detection
   * moved: the pressed one first, then the companions in the order
   * `beginMove` received them. Apply them as one edit. Without it,
   * `beginMove` ignores companions and moves the pressed detection alone.
   */
  readonly onGroupCommit?: (commits: readonly AnnotationGroupCommit[]) => void;
  /** Whole-edit cancellation; a contact interruption that retains a draft does not call this. */
  readonly onCancel?: () => void;
  /** During a group move: once per moved detection, the companions first and the pressed detection last. */
  readonly onFastTranslate?: (
    id: string | number,
    dx: number,
    dy: number,
  ) => void;
  readonly capturePointer?: (pointerId: number) => void;
  readonly releasePointer?: (pointerId: number) => void;
}

export interface AnnotationEditingEngine {
  getState(): AnnotationEditingState;
  /** Configured semantic handles; adapters fall back to getAnnotationHandles. */
  getHandles?(
    detection: Detection,
    viewportScale?: number,
  ): readonly AnnotationHandleDefinition[];
  /**
   * Recompute an already-moved rotation preview without moving or committing.
   * A box resize reads Shift once, at the press, and ignores later changes.
   */
  setModifiers?(modifiers: AnnotationModifierKeys): void;
  setCreationTool(tool: AnnotationCreationTool | null): void;
  pointerDown(
    input: AnnotationPointerInput,
    pick?: DetectionPickResult | null,
  ): void;
  pointerMove(input: AnnotationPointerInput): void;
  pointerUp(input: AnnotationPointerInput): void;
  /** Ends an interrupted contact without discarding accepted multi-click vertices.
   * An omitted identity addresses the active contact; no active contact is a no-op. */
  pointerCancel?(pointerId?: number): void;
  keyDown(key: string): void;
  /** Remove the last multi-click draft vertex. Returns false when no path is active.
   * Consumes the final vertex by cancelling the draft, without committing it. */
  undoCreation?(): boolean;
  /**
   * With `input.shiftKey`, a box corner or side resizes the box about its
   * center for the whole drag. Oriented boxes resize from the opposite edge.
   */
  beginHandleDrag(
    detection: Detection,
    handle: AnnotationHandleDefinition,
    input: AnnotationPointerInput,
  ): void;
  /**
   * Starts moving the picked detection as `pointerDown` does without a
   * creation tool. With `onGroupCommit`, `companions` move by the same
   * pointer delta, each one kept inside the media on its own as a single move
   * would be; locked and mask companions stay put. Locked and mask detections
   * do not move. The renderer calls it for a press on a member of a
   * multi-selection, with the rest of the selection as companions.
   */
  beginMove?(
    pick: DetectionPickResult,
    input: AnnotationPointerInput,
    companions?: readonly Detection[],
  ): void;
  deleteVertex(detection: Detection, vertexIndex: number): Detection | null;
  /** Discards the gesture and all uncommitted draft vertices. */
  cancel(): void;
  hasCreationTool(): boolean;
  subscribe(listener: (state: AnnotationEditingState) => void): () => void;
  subscribeFastTranslate(
    listener: (id: string | number, dx: number, dy: number) => void,
  ): () => void;
}

/** The built-in editing engine guarantees multi-click draft Undo. */
export interface DraftUndoAnnotationEditingEngine extends AnnotationEditingEngine {
  undoCreation(): boolean;
}

export interface BuiltInAnnotationEditingEngine extends DraftUndoAnnotationEditingEngine {
  pointerCancel(pointerId?: number): void;
}

/** Factory engine with configured handle placement and live modifier updates. */
export interface ConfiguredAnnotationEditingEngine extends BuiltInAnnotationEditingEngine {
  getHandles(
    detection: Detection,
    viewportScale?: number,
  ): readonly AnnotationHandleDefinition[];
  setModifiers(modifiers: AnnotationModifierKeys): void;
}

export interface PreviewOverlayPoint extends Point {
  readonly positive: boolean;
}

export interface PreviewOverlayData {
  readonly hoverPolygons?: readonly (readonly Point[])[];
  readonly draftPolygons?: readonly (readonly Point[])[];
  readonly points?: readonly PreviewOverlayPoint[];
}

/** Presentation context for a live annotation editing preview. */
export interface AnnotationEditingPreviewStyleContext {
  readonly gestureKind: AnnotationGestureStateKind;
  /** Media-to-screen scale. Screen-space style values are divided by this. */
  readonly viewportScale: number;
}

/**
 * How far the pointer guides reach. `"media"` spans the whole media and shows
 * only while the pointer is over it. `"viewport"` spans the whole renderer
 * viewport, the margin around the media included, and follows the pointer
 * over that margin too. (A label's `LabelBoundary` `"media"` is narrower: the
 * part of the media the viewport shows.)
 */
export type AnnotationGuideExtent = "media" | "viewport";

/** What the renderer knows when it decides whether to draw the pointer guides. */
export interface AnnotationGuideContext {
  /** Pointer in media pixels; outside the media bounds over the margin. */
  readonly point: Point;
  /** Whether the pointer is over the media rather than the margin around it. */
  readonly overMedia: boolean;
  /** Whether the editing engine has a creation tool set. */
  readonly creationTool: boolean;
  /**
   * The gesture in progress: the editing engine's, or `DragSelecting` while a
   * marquee is dragged. `Idle` when there is none or no editing engine.
   */
  readonly gestureKind: AnnotationGestureStateKind;
  /**
   * The detection under the pointer, or null over empty media and the margin.
   * Selection handles are not picks: see `hoveredHandle`.
   */
  readonly hoveredPick: DetectionPickResult | null;
  /**
   * Kind of the primary selection's handle under the pointer, as a press would
   * grab it, or null. Always null without an editing engine.
   */
  readonly hoveredHandle: AnnotationHandleKind | null;
}

/** Renderer-neutral presentation for editing affordances and previews. */
export interface AnnotationOverlayStyle {
  readonly editingPreview?: {
    /**
     * Static or annotation-aware preview styling. Resolver support keeps
     * creation, move, and resize previews aligned with the annotation class.
     */
    readonly stroke?: DetectionStyleValue<
      BoxStrokeStyle,
      AnnotationEditingPreviewStyleContext
    >;
    /** Fill for box creation previews. */
    readonly boxFill?: DetectionStyleValue<
      BoxFillStyle,
      AnnotationEditingPreviewStyleContext
    >;
    readonly polygonFill?: DetectionStyleValue<
      BoxFillStyle,
      AnnotationEditingPreviewStyleContext
    >;
    readonly closeZoneStroke?: DetectionStyleValue<
      BoxStrokeStyle,
      AnnotationEditingPreviewStyleContext
    >;
    /**
     * Fill of the vertices already placed in a multi-click polygon draft.
     * Defaults to the preview stroke's color lightened halfway to white.
     */
    readonly draftVertexFill?: DetectionStyleValue<
      BoxFillStyle,
      AnnotationEditingPreviewStyleContext
    >;
    /**
     * Outline of those vertices, in screen pixels. Defaults to the preview
     * stroke's color, 1.5 px wide.
     */
    readonly draftVertexStroke?: DetectionStyleValue<
      BoxStrokeStyle,
      AnnotationEditingPreviewStyleContext
    >;
    /**
     * Shape of those vertices. `"circle"`, the default, draws a disc;
     * `"square"` draws a square as wide as that disc.
     */
    readonly draftVertexShape?: "circle" | "square";
    /**
     * Segment from a polygon draft's last vertex to the pointer. Defaults to
     * a dashed, fainter copy of the preview stroke.
     */
    readonly draftCursorStroke?: DetectionStyleValue<
      BoxStrokeStyle,
      AnnotationEditingPreviewStyleContext
    >;
    /**
     * Segment from the pointer back to the first vertex once three vertices
     * are placed. Defaults to the same dashed stroke as `draftCursorStroke`;
     * a transparent stroke hides it.
     */
    readonly draftClosingStroke?: DetectionStyleValue<
      BoxStrokeStyle,
      AnnotationEditingPreviewStyleContext
    >;
  };
  readonly selectionHandle?: {
    /**
     * Static or annotation-aware handle fills. Resolver support keeps handles
     * visually aligned with each selected annotation, including multi-select.
     */
    readonly fill?: DetectionStyleValue<BoxFillStyle, AnnotationStyleContext>;
    readonly stroke?: DetectionStyleValue<
      BoxStrokeStyle,
      AnnotationStyleContext
    >;
    readonly addVertexAlpha?: number;
    /**
     * Fill, outline and shape of the vertex handles of a selected polygon or
     * polyline. Each defaults to the handle `fill`, the handle `stroke` and
     * `"circle"`. `"square"` draws a square as wide as the disc, with the
     * same hit area.
     */
    readonly vertexFill?: DetectionStyleValue<
      BoxFillStyle,
      AnnotationStyleContext
    >;
    readonly vertexStroke?: DetectionStyleValue<
      BoxStrokeStyle,
      AnnotationStyleContext
    >;
    readonly vertexShape?: "circle" | "square";
    /**
     * Fill, outline and shape of the resize handles of a selected box or
     * oriented box, at its corners and sides. Each defaults to the handle
     * `fill`, the handle `stroke` and `"circle"`.
     */
    readonly resizeFill?: DetectionStyleValue<
      BoxFillStyle,
      AnnotationStyleContext
    >;
    readonly resizeStroke?: DetectionStyleValue<
      BoxStrokeStyle,
      AnnotationStyleContext
    >;
    readonly resizeShape?: "circle" | "square";
    /**
     * Alpha for the handle of a box side that resizes along its whole length.
     * At 0 nothing is drawn at the side's midpoint, and the side still resizes
     * from anywhere along it. An oriented box's sides resize from their
     * midpoint only and keep their handle. Defaults to 1.
     */
    readonly sideAlpha?: number;
    /**
     * A crosshair at the center of a selected box (a skeleton's box too, not an
     * oriented box): four ticks, 10 screen pixels across with the middle half
     * open, in this stroke. It follows a move or resize and stays while
     * `hideWhileDragging` hides the handles. Not drawn by default.
     */
    readonly centerMark?: DetectionStyleValue<
      OpenStrokeStyle,
      AnnotationStyleContext
    >;
    /**
     * Stops drawing the handles of the annotation being dragged until the
     * gesture ends: from the press for a move of the whole annotation (a press
     * that ends as a click too), and from the first pointer move that produces
     * a preview for a box corner or side, a polygon or polyline vertex (an
     * inserted one too), or the rotation handle. A keypoint drag
     * keeps them, and other selected annotations keep theirs. Hidden handles
     * still count toward the overlay bounds, so the drawing surface keeps its
     * size. Defaults to `false`.
     */
    readonly hideWhileDragging?: boolean;
    /**
     * Alpha for keypoint handles. Keypoint markers are already drawn by the
     * keypoint style, so consumers that treat the marker itself as the handle
     * set 0 to keep hit testing without a second disc over every point.
     */
    readonly keypointAlpha?: number;
  };
  readonly marquee?: {
    readonly fill?: BoxFillStyle;
  };
  /** Dashed crosshair lines through the pointer. */
  readonly guide?: {
    readonly stroke?: BoxStrokeStyle;
    readonly shadowStroke?: BoxStrokeStyle;
    /** How far the lines reach. Defaults to `"media"`. */
    readonly extent?: AnnotationGuideExtent;
    /**
     * When the lines show. Defaults to while the editing engine has a
     * creation tool and a detection frame is loaded. Set to `true` or a
     * predicate to show them in any mode, with or without an editing engine;
     * they then follow every pointer move and stay under a still pointer
     * through pans and zooms. The renderer may call the predicate on any
     * overlay draw, so derive the answer from the context it receives.
     */
    readonly visible?: boolean | ((context: AnnotationGuideContext) => boolean);
  };
  readonly externalPreview?: {
    readonly hoverFill?: BoxFillStyle;
    readonly hoverStroke?: BoxStrokeStyle;
    readonly draftFill?: BoxFillStyle;
    readonly draftStroke?: BoxStrokeStyle;
    readonly positivePointFill?: BoxFillStyle;
    readonly negativePointFill?: BoxFillStyle;
    readonly pointStroke?: BoxStrokeStyle;
    /**
     * Shape of the prompt points. `"circle"`, the default, draws a disc;
     * `"square"` draws a square as wide as that disc.
     */
    readonly pointShape?: "circle" | "square";
    /**
     * Half the width of a prompt point, in screen pixels at any zoom.
     * Defaults to 5.
     */
    readonly pointRadius?: number;
  };
  readonly loading?: {
    readonly stroke?: BoxStrokeStyle;
  };
}
