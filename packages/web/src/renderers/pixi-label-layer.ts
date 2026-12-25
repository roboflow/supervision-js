import type { BufferedDetectionTimeline } from "supervision-js-core";
import type { DetectionFrame } from "supervision-js-core";
import type {
  AnnotationStyleContext,
  Detection,
  LabelBackgroundStyle,
  LabelBoundary,
  LabelDrawInstruction,
  LabelStyle,
  VertexLabelStyle,
  LabelTextStyle,
  Rect,
  DetectionPickPoint,
  DetectionPickResult,
} from "supervision-js-core";
import {
  centerRectToTopLeftRect,
  DetectionPickTarget,
  LabelPlacement,
} from "supervision-js-core";
import type {
  Container as PixiContainer,
  Filter as PixiFilter,
  Graphics as PixiGraphics,
  Text as PixiText,
} from "pixi.js";
import type { PixiRenderedBoxFrame } from "./pixi-box-layer";

type RoundedLabelCorners = "all" | "top" | "bottom";

interface PixiLabelEntry {
  readonly background: PixiGraphics;
  readonly label: PixiText;
  backgroundHeight: number;
  backgroundKey: string | null;
  backgroundWidth: number;
  labelAlpha: number | null;
  translationX: number;
  translationY: number;
  renderedBox: Rect | undefined;
  text: string | null;
  textStyleKey: string | null;
  textHeight: number;
  textWidth: number;
  instruction: LabelDrawInstruction | undefined;
  /** Placement the label was drawn at, after any flip to keep it visible. */
  placement: LabelPlacement;
  /** Whether `keepWithin` placed it: its box overlaps the boundary. */
  kept: boolean;
}

interface LabelHitRect {
  readonly detectionIndex: number;
  /** Key of the label entry this rectangle belongs to. */
  readonly key: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

type LabelCaptureBounds = Pick<LabelHitRect, "height" | "width" | "x" | "y">;

/** Media-space area a `keepWithin` label is kept inside, or undefined while unknown. */
export type PixiLabelBoundaryResolver = (
  boundary: LabelBoundary,
) => LabelCaptureBounds | undefined;

export interface PixiLabelLayerOptions {
  readonly Container: new () => PixiContainer;
  readonly Graphics: new () => PixiGraphics;
  readonly Text: new (options: { text?: string; style?: unknown }) => PixiText;
  readonly detectionTimeline: BufferedDetectionTimeline;
  readonly labelStyle: LabelStyle | undefined;
  /** Per-keypoint labels, drawn after each detection's own label. */
  readonly vertexLabelStyle?: VertexLabelStyle | undefined;
  readonly getRenderedBoxes?: () => PixiRenderedBoxFrame | undefined;
  readonly resolveContextState?: (
    detection: Detection,
  ) => Partial<AnnotationStyleContext>;
  /** Areas for `keepWithin`; without it, labels are placed as requested. */
  readonly getBoundary?: PixiLabelBoundaryResolver;
}

export interface PixiLabelLayer {
  createContainer(): PixiContainer;
  drawFrame(mediaTime: number, viewportScale?: number): void;
  /** Draw a transient creation label with the same style as committed data. */
  drawCreationPreview(
    detection: Detection | null,
    mediaTime: number,
    viewportScale?: number,
    renderedBox?: Rect,
  ): void;
  updateEditingBox(
    id: string | number,
    renderedBox: Rect | undefined,
    preview?: Detection | null,
  ): void;
  setLabelStyle(labelStyle: LabelStyle | null): void;
  setVertexLabelStyle(vertexLabelStyle: VertexLabelStyle | null): void;
  setBackgroundAntialiasFilter(filter: PixiFilter | null): void;
  translateDetection(id: string | number, x: number, y: number): boolean;
  getDetectionLabelBounds(id: string | number): {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  } | null;
  /** Union of the visible labels kept within the viewport, in media pixels. */
  getViewportLabelBounds(): {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  } | null;
  /** Whether a visible label depends on where the viewport is. */
  keepsLabelsWithin(): boolean;
  /** The topmost label hit under the point that `accept`, when given, takes. */
  pickDetectionAtPoint(
    point: DetectionPickPoint,
    mediaTime: number,
    accept?: (pick: DetectionPickResult) => boolean,
  ): DetectionPickResult | null;
  destroy(): void;
}

export function createPixiLabelLayer({
  Container,
  Graphics,
  Text,
  detectionTimeline,
  labelStyle,
  vertexLabelStyle,
  getRenderedBoxes,
  resolveContextState,
  getBoundary,
}: PixiLabelLayerOptions): PixiLabelLayer {
  const entries: PixiLabelEntry[] = [];
  let container: PixiContainer | undefined;
  let currentLabelStyle = labelStyle;
  let currentVertexLabelStyle = vertexLabelStyle;
  // A versioned source can replace a frame without changing its media time or
  // frame index. Buffered frames are immutable snapshots, so retain by object.
  let lastFrame: DetectionFrame | undefined;
  let lastBoxFrame: PixiRenderedBoxFrame | undefined;
  let styleVersion = 0;
  let drawnStyleVersion = -1;
  let lastViewportScale = 0;
  let hitRects: LabelHitRect[] = [];
  let previewEntry: PixiLabelEntry | undefined;
  let previewBounds: LabelCaptureBounds | undefined;
  let previewIndex = 0;
  // A kept label moves with the viewport. Only the boundaries the drawn labels
  // use are watched, and a change re-places those labels without a redraw.
  const frameBoundaries = new Set<LabelBoundary>();
  let drawnBoundaryKey: string | null = null;
  let backgroundFilter: PixiFilter | null = null;
  let backgroundFilters: PixiFilter[] | null = null;
  let backgroundsGrouped = false;
  const backgroundGroups: PixiContainer[] = [];
  const entriesByDetectionKey = new Map<string, PixiLabelEntry>();
  const boundsByDetectionKey = new Map<string, LabelHitRect>();

  const clearLayout = () => {
    hitRects = [];
    entriesByDetectionKey.clear();
    boundsByDetectionKey.clear();
  };

  const hideEntriesFrom = (startIndex: number) => {
    for (let index = startIndex; index < entries.length; index += 1) {
      entries[index]!.background.visible = false;
      entries[index]!.label.visible = false;
      entries[index]!.instruction = undefined;
    }
  };

  const createEntry = () => {
    const entry: PixiLabelEntry = {
      background: new Graphics(),
      backgroundHeight: 0,
      backgroundKey: null,
      translationX: 0,
      translationY: 0,
      renderedBox: undefined,
      backgroundWidth: 0,
      label: new Text({ text: "", style: {} }),
      labelAlpha: null,
      text: null,
      textStyleKey: null,
      textHeight: 0,
      textWidth: 0,
      instruction: undefined,
      placement: LabelPlacement.Top,
      kept: false,
    };
    container?.addChild(entry.background, entry.label);
    return entry;
  };

  /** Resolves each boundary at most once for one draw. */
  const createBoundaryCache = (): PixiLabelBoundaryResolver | undefined => {
    if (!getBoundary) return undefined;
    const cache = new Map<LabelBoundary, LabelCaptureBounds | undefined>();
    return (boundary) => {
      if (!cache.has(boundary)) cache.set(boundary, getBoundary(boundary));
      return cache.get(boundary);
    };
  };

  /** The creation preview's boundary, while it shows and keeps within one. */
  const previewBoundary = () =>
    previewEntry?.label.visible
      ? previewEntry.instruction?.keepWithin
      : undefined;

  const describeBoundaries = (boundaries: PixiLabelBoundaryResolver) =>
    [...new Set([...frameBoundaries, previewBoundary()])]
      .filter((boundary) => boundary !== undefined)
      .map((boundary) => {
        const rect = boundaries(boundary);
        return rect
          ? `${boundary}:${rect.x},${rect.y},${rect.width},${rect.height}`
          : `${boundary}:`;
      })
      .join("|");

  const keepsLabelsWithin = () =>
    frameBoundaries.size > 0 ||
    Boolean(
      previewEntry?.label.visible && previewEntry.instruction?.keepWithin,
    );

  /**
   * Moves a retained label to where its instruction places it now, with its
   * current translation. Reports whether anything moved.
   */
  const placeRetainedEntry = (
    key: string,
    entry: PixiLabelEntry,
    boundaries: PixiLabelBoundaryResolver | undefined,
  ) => {
    const instruction = entry.instruction;
    const bounds = boundsByDetectionKey.get(key);
    if (!instruction || !bounds || !entry.label.visible) return false;
    if (instruction.layout) {
      updateBounds(
        key,
        drawInstruction(
          entry,
          instruction,
          lastViewportScale,
          entry.renderedBox,
          entry.translationX,
          entry.translationY,
          false,
          boundaries,
        ),
      );
      return true;
    }
    const anchor = resolveLabelPosition(
      instruction,
      bounds.width,
      bounds.height,
      entry.translationX,
      entry.translationY,
      instruction.keepWithin ? boundaries?.(instruction.keepWithin) : undefined,
    );
    // A box coming into view can be kept at the very place it was requested,
    // and still has to count toward what the canvas covers.
    const keptChanged = anchor.kept !== entry.kept;
    entry.kept = anchor.kept;
    if (
      anchor.x === bounds.x &&
      anchor.y === bounds.y &&
      anchor.placement === entry.placement
    )
      return keptChanged;
    const flipped = anchor.placement !== entry.placement;
    entry.placement = anchor.placement;
    const next = { ...bounds, x: anchor.x, y: anchor.y };
    entry.background.x = next.x;
    entry.background.y = next.y;
    if (flipped && instruction.background) {
      // The box moves with the label, so attachment is judged against the
      // box where it is drawn now.
      const box = entry.renderedBox && {
        ...entry.renderedBox,
        x: entry.renderedBox.x + entry.translationX,
        y: entry.renderedBox.y + entry.translationY,
      };
      drawBackground(
        entry,
        instruction.background,
        next.x,
        next.y,
        next.width,
        next.height,
        lastViewportScale,
        resolveRoundedCorners(
          instruction.background,
          anchor.placement,
          next,
          box,
          lastViewportScale,
        ),
      );
    }
    entry.label.x =
      next.x + (instruction.background?.paddingX ?? 0) / lastViewportScale;
    entry.label.y =
      next.y + (instruction.background?.paddingY ?? 0) / lastViewportScale;
    updateBounds(key, next);
    return true;
  };

  const ensureEntry = (index: number) => {
    let entry = entries[index];

    if (!entry) {
      entry = createEntry();
      entries[index] = entry;
    }

    return entry;
  };

  const hideCreationPreview = () => {
    previewBounds = undefined;
    if (!previewEntry) return;
    previewEntry.background.visible = false;
    previewEntry.label.visible = false;
    previewEntry.instruction = undefined;
  };

  const syncBackgroundCaptures = () => {
    if (!container || (!backgroundFilter && !backgroundsGrouped)) return;
    for (const group of backgroundGroups) {
      group.removeChildren();
      group.filters = null;
    }
    container.removeChildren();
    backgroundsGrouped = backgroundFilter !== null;
    const orderedEntries = previewEntry
      ? [
          ...entries.slice(0, previewIndex),
          previewEntry,
          ...entries.slice(previewIndex),
        ]
      : entries;
    if (!backgroundFilter) {
      for (const entry of orderedEntries) {
        container.addChild(entry.background, entry.label);
      }
      return;
    }

    let groupIndex = 0;
    const run: PixiLabelEntry[] = [];
    let runBounds: LabelCaptureBounds | undefined;
    const padding =
      backgroundFilter.padding / Math.max(lastViewportScale, 1e-6);
    const flushRun = () => {
      if (run.length === 0) return;
      if (run.some((entry) => entry.background.visible)) {
        const group = (backgroundGroups[groupIndex] ??= new Container());
        groupIndex += 1;
        group.label = "label-background-aa";
        group.filters = backgroundFilters;
        container!.addChild(group);
        for (const entry of run) group.addChild(entry.background);
      } else {
        for (const entry of run) container!.addChild(entry.background);
      }
      for (const entry of run) container!.addChild(entry.label);
      run.length = 0;
      runBounds = undefined;
    };

    for (const entry of orderedEntries) {
      if (entry.background.visible || entry.label.visible) {
        const padded = resolveCaptureBounds(entry, padding);
        // Reordering a disjoint run leaves translucent overlapping chips and
        // their text in the same paint order as the original label pairs.
        if (runBounds && rectanglesOverlap(runBounds, padded)) flushRun();
        runBounds = runBounds ? unionCaptureBounds(runBounds, padded) : padded;
      }
      run.push(entry);
    }
    flushRun();
  };

  const redrawFrame = (
    frame: DetectionFrame,
    mediaTime: number,
    viewportScale: number,
    renderedBoxes: ReadonlyMap<number, Rect> | undefined,
    boundaries: PixiLabelBoundaryResolver | undefined,
  ) => {
    let drawnCount = 0;
    clearLayout();
    frameBoundaries.clear();

    if (!currentLabelStyle && !currentVertexLabelStyle) {
      hideEntriesFrom(0);
      return;
    }

    const orderedDetections = frame.detections
      .map((detection, detectionIndex) => ({ detection, detectionIndex }))
      .sort(
        (left, right) =>
          (left.detection.zIndex ?? left.detectionIndex) -
          (right.detection.zIndex ?? right.detectionIndex),
      );

    const drawLabel = (
      key: string,
      instruction: LabelDrawInstruction,
      detectionIndex: number,
      renderedBox: Rect | undefined,
    ) => {
      const entry = ensureEntry(drawnCount);
      const hitRect = drawInstruction(
        entry,
        instruction,
        viewportScale,
        renderedBox,
        0,
        0,
        true,
        boundaries,
      );
      entriesByDetectionKey.set(key, entry);
      if (instruction.keepWithin) frameBoundaries.add(instruction.keepWithin);
      const bounds = { ...hitRect, detectionIndex, key };
      boundsByDetectionKey.set(key, bounds);
      hitRects.push(bounds);
      drawnCount += 1;
    };

    for (const { detection, detectionIndex } of orderedDetections) {
      const context = {
        detectionIndex,
        frame,
        mediaTime,
        viewportScale,
        ...resolveContextState?.(detection),
      };
      const key = detectionKey(detection, detectionIndex);
      const instruction = currentLabelStyle?.resolve(detection, context);

      if (instruction) {
        drawLabel(
          key,
          instruction,
          detectionIndex,
          renderedBoxes?.get(detectionIndex),
        );
      }

      currentVertexLabelStyle
        ?.resolve(detection, context)
        ?.forEach((vertexInstruction, vertexIndex) => {
          drawLabel(
            vertexLabelKey(key, vertexIndex),
            vertexInstruction,
            detectionIndex,
            undefined,
          );
        });
    }

    hideEntriesFrom(drawnCount);
  };

  const updateBounds = (key: string, rect: LabelCaptureBounds) => {
    const bounds = boundsByDetectionKey.get(key);
    if (!bounds) return;
    bounds.x = rect.x;
    bounds.y = rect.y;
    bounds.width = rect.width;
    bounds.height = rect.height;
  };

  return {
    createContainer() {
      if (!container) {
        container = new Container();
      }

      return container;
    },

    drawFrame(mediaTime, viewportScale) {
      const resolvedViewportScale = viewportScale ?? 1;
      const frame = detectionTimeline.selectFrame(mediaTime);
      const boxFrame = getRenderedBoxes?.();
      const matchingBoxFrame = boxFrame?.frame === frame ? boxFrame : undefined;

      if (
        frame === lastFrame &&
        matchingBoxFrame === lastBoxFrame &&
        drawnStyleVersion === styleVersion &&
        resolvedViewportScale === lastViewportScale
      ) {
        // Only the boundaries can have moved: re-place the kept labels.
        if (drawnBoundaryKey === null) return;
        const boundaries = createBoundaryCache()!;
        const key = describeBoundaries(boundaries);
        if (key === drawnBoundaryKey) return;
        drawnBoundaryKey = key;
        let moved = false;
        for (const [entryKey, entry] of entriesByDetectionKey) {
          if (entry.instruction?.keepWithin) {
            moved = placeRetainedEntry(entryKey, entry, boundaries) || moved;
          }
        }
        // A draft left on screen keeps its label inside through a pan too.
        if (previewEntry?.instruction && previewBoundary()) {
          previewBounds = drawInstruction(
            previewEntry,
            previewEntry.instruction,
            resolvedViewportScale,
            previewEntry.renderedBox,
            0,
            0,
            true,
            boundaries,
          );
          moved = true;
        }
        if (moved) syncBackgroundCaptures();
        return;
      }

      lastFrame = frame;
      lastBoxFrame = matchingBoxFrame;
      drawnStyleVersion = styleVersion;
      lastViewportScale = resolvedViewportScale;
      drawnBoundaryKey = null;

      if (!frame) {
        frameBoundaries.clear();
        clearLayout();
        hideEntriesFrom(0);
        syncBackgroundCaptures();
        return;
      }

      const boundaries = createBoundaryCache();
      redrawFrame(
        frame,
        mediaTime,
        resolvedViewportScale,
        matchingBoxFrame?.rects,
        boundaries,
      );
      if ((frameBoundaries.size > 0 || previewBoundary()) && boundaries) {
        drawnBoundaryKey = describeBoundaries(boundaries);
      }
      syncBackgroundCaptures();
    },

    drawCreationPreview(detection, mediaTime, viewportScale, renderedBox) {
      if (!detection || !currentLabelStyle) {
        hideCreationPreview();
        syncBackgroundCaptures();
        return;
      }

      const resolvedViewportScale = viewportScale ?? 1;
      const frame: DetectionFrame = { detections: [detection], mediaTime };
      const instruction = currentLabelStyle.resolve(detection, {
        detectionIndex: 0,
        ...resolveContextState?.(detection),
        ephemeral: false,
        frame,
        isCreating: true,
        mediaTime,
        viewportScale: resolvedViewportScale,
      });

      if (!instruction) {
        hideCreationPreview();
        syncBackgroundCaptures();
        return;
      }

      if (!previewEntry) {
        previewIndex = entries.length;
        previewEntry = createEntry();
      }
      const boundaries = createBoundaryCache();
      previewBounds = drawInstruction(
        previewEntry,
        instruction,
        resolvedViewportScale,
        renderedBox,
        0,
        0,
        true,
        boundaries,
      );
      // Watch the preview's boundary from here, unless the frame's labels
      // already set what the next draw compares against.
      if (drawnBoundaryKey === null && instruction.keepWithin && boundaries) {
        drawnBoundaryKey = describeBoundaries(boundaries);
      }
      syncBackgroundCaptures();
    },

    updateEditingBox(id, renderedBox, preview) {
      const activeKey = `id:${String(id)}`;
      let captureContentsChanged = false;
      const boundaries = createBoundaryCache();
      for (const [key, entry] of entriesByDetectionKey) {
        const bounds = boundsByDetectionKey.get(key);
        const instruction = entry.instruction;
        if (
          !bounds ||
          !instruction ||
          (key !== activeKey && !instruction.layout)
        )
          continue;
        const active = key === activeKey;
        if (active) entry.renderedBox = renderedBox;
        if (!instruction.layout) {
          if (instruction.background) {
            drawBackground(
              entry,
              instruction.background,
              bounds.x,
              bounds.y,
              bounds.width,
              bounds.height,
              lastViewportScale,
              resolveRoundedCorners(
                instruction.background,
                entry.placement,
                bounds,
                renderedBox,
                lastViewportScale,
              ),
            );
          }
          continue;
        }
        // A layout callback can depend on any current editing geometry. Resolve
        // the active preview without replacing the committed move anchor.
        const frame = lastFrame;
        const hasPreview = active && preview && frame;
        const previewInstruction = hasPreview
          ? currentLabelStyle?.resolve(preview, {
              detectionIndex: bounds.detectionIndex,
              frame,
              mediaTime: frame.mediaTime,
              viewportScale: lastViewportScale,
              ...resolveContextState?.(preview),
            })
          : undefined;
        captureContentsChanged = true;
        if (hasPreview && !previewInstruction) {
          entry.background.visible = false;
          entry.label.visible = false;
          continue;
        }
        updateBounds(
          key,
          drawInstruction(
            entry,
            previewInstruction ?? instruction,
            lastViewportScale,
            entry.renderedBox,
            previewInstruction ? 0 : entry.translationX,
            previewInstruction ? 0 : entry.translationY,
            false,
            boundaries,
          ),
        );
      }
      if (captureContentsChanged) syncBackgroundCaptures();
    },

    setLabelStyle(nextLabelStyle) {
      currentLabelStyle = nextLabelStyle ?? undefined;
      styleVersion += 1;
    },

    setVertexLabelStyle(nextVertexLabelStyle) {
      currentVertexLabelStyle = nextVertexLabelStyle ?? undefined;
      styleVersion += 1;
    },

    setBackgroundAntialiasFilter(filter) {
      if (filter === backgroundFilter) return;
      backgroundFilter = filter;
      backgroundFilters = filter ? [filter] : null;
      syncBackgroundCaptures();
    },

    translateDetection(id, x, y) {
      const detectionEntryKey = `id:${String(id)}`;
      const vertexPrefix = vertexLabelKey(detectionEntryKey, "");
      const boundaries = createBoundaryCache();
      let translated = false;
      // A detection's own label and its keypoint labels move together.
      for (const [key, entry] of entriesByDetectionKey) {
        if (key !== detectionEntryKey && !key.startsWith(vertexPrefix))
          continue;
        translated = true;
        entry.translationX = x;
        entry.translationY = y;
        if (entry.instruction?.layout) {
          updateBounds(
            key,
            drawInstruction(
              entry,
              entry.instruction,
              lastViewportScale,
              entry.renderedBox,
              x,
              y,
              false,
              boundaries,
            ),
          );
        } else if (entry.instruction) {
          placeRetainedEntry(key, entry, boundaries);
        }
      }
      if (!translated) return false;
      syncBackgroundCaptures();
      return true;
    },

    getDetectionLabelBounds(id) {
      const bounds = boundsByDetectionKey.get(`id:${String(id)}`);
      if (
        !bounds ||
        !entriesByDetectionKey.get(`id:${String(id)}`)?.label.visible
      )
        return null;
      return {
        height: bounds.height,
        width: bounds.width,
        x: bounds.x,
        y: bounds.y,
      };
    },

    getViewportLabelBounds() {
      if (!keepsLabelsWithin()) return null;
      let union: LabelCaptureBounds | undefined;
      for (const [key, entry] of entriesByDetectionKey) {
        const bounds = boundsByDetectionKey.get(key);
        if (
          !bounds ||
          !entry.label.visible ||
          !entry.kept ||
          entry.instruction?.keepWithin !== "viewport"
        )
          continue;
        union = union ? unionCaptureBounds(union, bounds) : bounds;
      }
      if (
        previewBounds &&
        previewEntry?.label.visible &&
        previewEntry.kept &&
        previewEntry.instruction?.keepWithin === "viewport"
      ) {
        union = union
          ? unionCaptureBounds(union, previewBounds)
          : previewBounds;
      }
      return union
        ? { height: union.height, width: union.width, x: union.x, y: union.y }
        : null;
    },

    keepsLabelsWithin,

    pickDetectionAtPoint(point, mediaTime, accept) {
      const frame = detectionTimeline.selectFrame(mediaTime);
      if (!frame) return null;
      for (let index = hitRects.length - 1; index >= 0; index -= 1) {
        const rect = hitRects[index]!;
        const detection = frame.detections[rect.detectionIndex];
        if (
          !detection ||
          !entriesByDetectionKey.get(rect.key)?.label.visible ||
          !(
            point.x >= rect.x &&
            point.x <= rect.x + rect.width &&
            point.y >= rect.y &&
            point.y <= rect.y + rect.height
          )
        )
          continue;
        const pick = {
          detection,
          detectionIndex: rect.detectionIndex,
          frame,
          mediaTime,
          point,
          target: DetectionPickTarget.Label,
        };
        if (!accept || accept(pick)) return pick;
      }
      return null;
    },

    destroy() {
      for (const group of backgroundGroups) {
        group.filters = null;
        if (!group.parent) group.destroy({ children: false });
      }
      backgroundFilter = null;
      backgroundFilters = null;
      hideEntriesFrom(0);
      hideCreationPreview();
      entries.length = 0;
      previewEntry = undefined;
      previewBounds = undefined;
      frameBoundaries.clear();
      drawnBoundaryKey = null;
      clearLayout();
      container = undefined;
    },
  };
}

function drawInstruction(
  entry: PixiLabelEntry,
  instruction: LabelDrawInstruction,
  viewportScale: number,
  renderedBox?: Rect,
  translationX = 0,
  translationY = 0,
  retainInstruction = true,
  getBoundary?: PixiLabelBoundaryResolver,
) {
  if (retainInstruction) {
    entry.instruction = instruction;
    entry.translationX = 0;
    entry.translationY = 0;
    entry.renderedBox = renderedBox;
  }
  const textStyle = resolveTextStyle(instruction.textStyle);
  const textStyleKey = createTextStyleKey(textStyle);
  const textAlpha = instruction.textStyle?.alpha ?? 1;

  if (entry.text !== instruction.text) {
    entry.label.text = instruction.text;
    entry.text = instruction.text;
  }

  if (entry.textStyleKey !== textStyleKey) {
    entry.label.style = textStyle as PixiText["style"];
    entry.textStyleKey = textStyleKey;
  }

  // Pixi rasterizes text at its font size times its resolution. Keeping the
  // font at screen size and counter-scaling the zoom keeps the texture at the
  // on-screen size, so zooming neither blurs nor rerasterizes the label.
  entry.label.scale.set(1 / viewportScale);
  entry.label.visible = true;

  if (entry.labelAlpha !== textAlpha) {
    entry.label.alpha = textAlpha;
    entry.labelAlpha = textAlpha;
  }

  let background = instruction.background;
  const paddingX = (background?.paddingX ?? 0) / viewportScale;
  const paddingY = (background?.paddingY ?? 0) / viewportScale;
  entry.textWidth = entry.label.width;
  entry.textHeight = entry.label.height;
  const width = entry.textWidth + paddingX * 2;
  const height = entry.textHeight + paddingY * 2;
  const anchor = resolveLabelPosition(
    instruction,
    width,
    height,
    translationX,
    translationY,
    instruction.keepWithin ? getBoundary?.(instruction.keepWithin) : undefined,
  );
  entry.placement = anchor.placement;
  entry.kept = anchor.kept;
  const measured = { x: anchor.x, y: anchor.y, width, height };
  const adjusted = instruction.layout?.(measured, viewportScale);
  const { x, y } = adjusted ?? measured;
  if (
    instruction.layout &&
    (!adjusted || !Number.isFinite(x) || !Number.isFinite(y))
  ) {
    throw new RangeError("Label layout must return finite coordinates.");
  }
  if (background && adjusted?.background?.topCornersOnly !== undefined) {
    background = {
      ...background,
      topCornersOnly: adjusted.background.topCornersOnly,
    };
  }

  entry.label.x = x + paddingX;
  entry.label.y = y + paddingY;

  if (!background) {
    entry.background.visible = false;
    entry.backgroundKey = null;
    return { height, width, x, y };
  }

  const corners = resolveRoundedCorners(
    background,
    anchor.placement,
    { x, y, width, height },
    renderedBox,
    viewportScale,
  );
  drawBackground(
    entry,
    background,
    x,
    y,
    width,
    height,
    viewportScale,
    corners,
  );
  return { height, width, x, y };
}

function resolveCaptureBounds(
  entry: PixiLabelEntry,
  padding: number,
): LabelCaptureBounds {
  const { background, label } = entry;
  const x = Math.min(
    background.visible ? background.x : Infinity,
    label.visible ? label.x : Infinity,
  );
  const y = Math.min(
    background.visible ? background.y : Infinity,
    label.visible ? label.y : Infinity,
  );
  return {
    height:
      Math.max(
        background.visible ? background.y + entry.backgroundHeight : -Infinity,
        label.visible ? label.y + entry.textHeight : -Infinity,
      ) -
      y +
      padding * 2,
    width:
      Math.max(
        background.visible ? background.x + entry.backgroundWidth : -Infinity,
        label.visible ? label.x + entry.textWidth : -Infinity,
      ) -
      x +
      padding * 2,
    x: x - padding,
    y: y - padding,
  };
}

function rectanglesOverlap(
  left: LabelCaptureBounds,
  right: LabelCaptureBounds,
) {
  return (
    left.x < right.x + right.width &&
    right.x < left.x + left.width &&
    left.y < right.y + right.height &&
    right.y < left.y + left.height
  );
}

function unionCaptureBounds(
  left: LabelCaptureBounds,
  right: LabelCaptureBounds,
): LabelCaptureBounds {
  const x = Math.min(left.x, right.x);
  const y = Math.min(left.y, right.y);
  return {
    height: Math.max(left.y + left.height, right.y + right.height) - y,
    width: Math.max(left.x + left.width, right.x + right.width) - x,
    x,
    y,
  };
}

/**
 * Top-left of a measured label. With a boundary, each axis keeps the requested
 * side when the label fits there, flips to the other side of the rectangle
 * when that fits instead, and otherwise shifts the requested position inside.
 */
function resolveLabelPosition(
  instruction: LabelDrawInstruction,
  width: number,
  height: number,
  translationX = 0,
  translationY = 0,
  boundary?: LabelCaptureBounds,
): { x: number; y: number; placement: LabelPlacement; kept: boolean } {
  const placement = instruction.placement ?? LabelPlacement.Top;
  const { rect } = instruction;
  const left = rect.x - rect.width / 2 + translationX;
  const top = rect.y - rect.height / 2 + translationY;
  const right = left + rect.width;
  const bottom = top + rect.height;
  // A box outside the area keeps its label beside it, out of view with it,
  // rather than pinned to the edge.
  if (
    !boundary ||
    right < boundary.x ||
    left > boundary.x + boundary.width ||
    bottom < boundary.y ||
    top > boundary.y + boundary.height
  ) {
    const anchor = resolveRequestedLabelPosition(instruction, width, height);
    return {
      kept: false,
      placement,
      x: anchor.x + translationX,
      y: anchor.y + translationY,
    };
  }

  const offsetX = instruction.offsetX ?? 0;
  const offsetY = instruction.offsetY ?? 0;
  const above = top - height - offsetY;
  const below = bottom + offsetY;
  const insideTop = top + offsetY;
  const insideBottom = bottom - height - offsetY;
  const vertical: readonly (readonly [number, LabelPlacement])[] =
    placement === LabelPlacement.Top
      ? [
          [above, LabelPlacement.Top],
          [below, LabelPlacement.Bottom],
        ]
      : placement === LabelPlacement.Bottom
        ? [
            [below, LabelPlacement.Bottom],
            [above, LabelPlacement.Top],
          ]
        : placement === LabelPlacement.InsideTop
          ? [
              [insideTop, LabelPlacement.InsideTop],
              [insideBottom, LabelPlacement.InsideBottom],
            ]
          : placement === LabelPlacement.InsideBottom
            ? [
                [insideBottom, LabelPlacement.InsideBottom],
                [insideTop, LabelPlacement.InsideTop],
              ]
            : [[rect.y + translationY - height / 2 + offsetY, placement]];
  const horizontal =
    placement === LabelPlacement.Center
      ? [rect.x + translationX - width / 2 + offsetX]
      : [left + offsetX, right - width - offsetX];
  const [y, keptPlacement] = keepWithinSpan(
    vertical,
    height,
    boundary.y,
    boundary.y + boundary.height,
  );
  const [x] = keepWithinSpan(
    horizontal.map((start) => [start, placement] as const),
    width,
    boundary.x,
    boundary.x + boundary.width,
  );
  return { kept: true, placement: keptPlacement, x, y };
}

/** First candidate that fits the span, else the first shifted inside it. */
function keepWithinSpan(
  candidates: readonly (readonly [number, LabelPlacement])[],
  size: number,
  min: number,
  max: number,
): readonly [number, LabelPlacement] {
  const fitting = candidates.find(
    ([start]) => start >= min && start + size <= max,
  );
  if (fitting) return fitting;
  const [start, placement] = candidates[0]!;
  // A label larger than the span keeps its leading edge visible.
  return [Math.max(min, Math.min(start, max - size)), placement];
}

function resolveRequestedLabelPosition(
  instruction: LabelDrawInstruction,
  width: number,
  height: number,
) {
  const { rect } = instruction;
  const offsetX = instruction.offsetX ?? 0;
  const offsetY = instruction.offsetY ?? 0;
  const { x: left, y: top } = centerRectToTopLeftRect(rect);

  switch (instruction.placement ?? LabelPlacement.Top) {
    case LabelPlacement.Bottom:
      return {
        x: left + offsetX,
        y: top + rect.height + offsetY,
      };
    case LabelPlacement.Center:
      return {
        x: rect.x - width / 2 + offsetX,
        y: rect.y - height / 2 + offsetY,
      };
    case LabelPlacement.InsideBottom:
      return {
        x: left + offsetX,
        y: Math.max(0, top + rect.height - height - offsetY),
      };
    case LabelPlacement.InsideTop:
      return {
        x: left + offsetX,
        y: top + offsetY,
      };
    case LabelPlacement.Top:
      return {
        x: left + offsetX,
        y: Math.max(0, top - height - offsetY),
      };
  }
}

function drawBackground(
  entry: PixiLabelEntry,
  background: LabelBackgroundStyle,
  x: number,
  y: number,
  width: number,
  height: number,
  viewportScale: number,
  corners: RoundedLabelCorners,
) {
  const graphics = entry.background;
  const backgroundKey = createBackgroundKey(background, corners);

  graphics.visible = true;
  graphics.x = x;
  graphics.y = y;

  if (
    entry.backgroundKey === backgroundKey &&
    entry.backgroundWidth === width &&
    entry.backgroundHeight === height
  ) {
    return;
  }

  entry.backgroundKey = backgroundKey;
  entry.backgroundWidth = width;
  entry.backgroundHeight = height;

  graphics.clear();
  const radius = Math.min(
    (background.cornerRadius ?? 0) / viewportScale,
    width / 2,
    height / 2,
  );

  if (corners === "top" && radius > 0) {
    graphics
      .moveTo(0, height)
      .lineTo(0, radius)
      .quadraticCurveTo(0, 0, radius, 0)
      .lineTo(width - radius, 0)
      .quadraticCurveTo(width, 0, width, radius)
      .lineTo(width, height)
      .closePath();
  } else if (corners === "bottom" && radius > 0) {
    graphics
      .moveTo(0, 0)
      .lineTo(width, 0)
      .lineTo(width, height - radius)
      .quadraticCurveTo(width, height, width - radius, height)
      .lineTo(radius, height)
      .quadraticCurveTo(0, height, 0, height - radius)
      .closePath();
  } else {
    graphics.roundRect(0, 0, width, height, radius);
  }

  graphics.fill({
    alpha: background.alpha,
    color: background.color,
  });
}

function resolveTextStyle(textStyle: LabelTextStyle | undefined) {
  return {
    fill: textStyle?.color ?? 0xffffff,
    fontFamily: textStyle?.fontFamily ?? "Inter, sans-serif",
    fontSize: textStyle?.fontSize ?? 13,
    fontWeight: textStyle?.fontWeight ?? "600",
  };
}

function createTextStyleKey(textStyle: ReturnType<typeof resolveTextStyle>) {
  return [
    textStyle.fill,
    textStyle.fontFamily,
    textStyle.fontSize,
    textStyle.fontWeight,
  ].join(":");
}

function resolveRoundedCorners(
  background: LabelBackgroundStyle,
  placement: LabelPlacement,
  label: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  },
  renderedBox: Rect | undefined,
  viewportScale: number,
): RoundedLabelCorners {
  if (background.topCornersOnly !== undefined) {
    return background.topCornersOnly ? "top" : "all";
  }
  if (!renderedBox) return "all";
  const box = centerRectToTopLeftRect(renderedBox);
  const epsilon = 1e-6 / viewportScale;
  if (
    Math.min(label.x + label.width, box.x + box.width) -
      Math.max(label.x, box.x) <=
    epsilon
  ) {
    return "all";
  }
  switch (placement) {
    case LabelPlacement.Top:
      return Math.abs(label.y + label.height - box.y) <= epsilon
        ? "top"
        : "all";
    case LabelPlacement.Bottom:
      return Math.abs(label.y - box.y - box.height) <= epsilon
        ? "bottom"
        : "all";
    case LabelPlacement.InsideTop:
      return Math.abs(label.y - box.y) <= epsilon ? "bottom" : "all";
    case LabelPlacement.InsideBottom:
      return Math.abs(label.y + label.height - box.y - box.height) <= epsilon
        ? "top"
        : "all";
    case LabelPlacement.Center:
      return "all";
  }
}

function createBackgroundKey(
  background: LabelBackgroundStyle,
  corners: RoundedLabelCorners,
) {
  return [
    background.alpha,
    background.color,
    background.cornerRadius ?? 0,
    background.paddingX ?? 0,
    background.paddingY ?? 0,
    corners,
  ].join(":");
}

/** Entry key of one keypoint label, under its detection's key. */
function vertexLabelKey(detectionEntryKey: string, vertexIndex: number | "") {
  return `${detectionEntryKey}#vertex:${vertexIndex}`;
}

function detectionKey(detection: Detection, detectionIndex: number) {
  return detection.id === undefined
    ? `index:${detectionIndex}`
    : `id:${String(detection.id)}`;
}
