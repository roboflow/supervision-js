import { BaseBoxStyle, centerRectToTopLeftRect } from "supervision-js-core";
import {
  BoxShape,
  type BoxDrawInstruction,
  type BoxStyle,
} from "supervision-js-core";
import type { BufferedDetectionTimeline } from "supervision-js-core";
import type { DetectionFrame } from "supervision-js-core";
import type {
  AnnotationStyleContext,
  Detection,
  Rect,
} from "supervision-js-core";
import type { Graphics as PixiGraphics } from "pixi.js";
import type { Container as PixiContainer } from "pixi.js";
import { drawPixiPath, resolvePixiStroke } from "./pixi-path";
import { detectionRenderOrder } from "./detection-render-order";

export interface PixiBoxLayerState {
  /** The frame this layer resolved and drew. The timeline's answer for one
   *  media time moves when a load lands, so this is the only record of which
   *  frame the screen actually got. */
  readonly activeDetectionFrame: DetectionFrame | undefined;
  readonly activeDetectionFrameTime: number | null;
  readonly activeDetectionFrameIndex: number | null;
  readonly activeDetectionCount: number;
  readonly activeDetectionIndexes: readonly number[];
}

export interface PixiRenderedBoxFrame {
  readonly frame: DetectionFrame;
  readonly rects: ReadonlyMap<number, Rect>;
}

export interface PixiBoxLayer {
  createContainer(): PixiContainer | undefined;
  attachGraphics(graphics: PixiGraphics): void;
  drawFrame(mediaTime: number, viewportScale?: number): PixiBoxLayerState;
  getRenderedBoxes(): PixiRenderedBoxFrame | undefined;
  setBoxStyle(boxStyle: BoxStyle | null | undefined): void;
  invalidate(): void;
  invalidateDetection(id: string | number): void;
  translateDetection(id: string | number, x: number, y: number): boolean;
}

export function createPixiBoxLayer(options: {
  readonly detectionTimeline: BufferedDetectionTimeline;
  readonly boxStyle: BoxStyle | null | undefined;
  readonly Container?: new () => PixiContainer;
  readonly container?: PixiContainer;
  /** Ordered rendering retains each frame detection independently of its public ID. */
  readonly retainByIndex?: boolean;
  readonly Graphics?: new () => PixiGraphics;
  readonly resolveContextState?: (
    detection: Detection,
  ) => Partial<AnnotationStyleContext>;
}): PixiBoxLayer {
  let boxStyle: BoxStyle | null =
    options.boxStyle === undefined ? new BaseBoxStyle() : options.boxStyle;
  let boxGraphics: PixiGraphics | undefined;
  // Source revisions may replace semantic content at the same timeline key.
  // The buffered timeline owns immutable frame snapshots, so object identity
  // distinguishes a new revision without redrawing while one frame remains active.
  let lastDrawnDetectionFrame: DetectionFrame | undefined;
  let lastDrawnState: PixiBoxLayerState | undefined;
  let hasDrawnDetectionFrame = false;
  let isDirty = true;
  let lastViewportScale = 0;
  let retainedContainer = options.container;
  const retainedEntries = new Map<string, PixiGraphics>();
  /** What each retained entry last drew, so an unchanged box keeps its geometry. */
  const retainedSignatures = new Map<string, string>();
  const invalidatedDetections = new Set<string>();
  const renderedRects = new Map<number, Rect>();
  let renderedBoxFrame: PixiRenderedBoxFrame | undefined;

  const usingRetainedEntries = Boolean(options.Container && options.Graphics);

  return {
    createContainer() {
      if (!usingRetainedEntries) return undefined;
      retainedContainer ??= new options.Container!();
      retainedContainer.sortableChildren = true;
      return retainedContainer;
    },

    attachGraphics(graphics) {
      boxGraphics = graphics;
    },

    drawFrame(mediaTime, viewportScale = 1) {
      const detectionFrame = options.detectionTimeline.selectFrame(mediaTime);

      if (
        !isDirty &&
        hasDrawnDetectionFrame &&
        detectionFrame === lastDrawnDetectionFrame &&
        viewportScale === lastViewportScale
      ) {
        return lastDrawnState ?? getBoxLayerState(detectionFrame, []);
      }

      isDirty = false;
      hasDrawnDetectionFrame = true;
      lastDrawnDetectionFrame = detectionFrame;
      lastViewportScale = viewportScale;
      if (!usingRetainedEntries) boxGraphics?.clear();

      const activeDetectionIndexes: number[] = [];
      const activeKeys = new Set<string>();
      renderedRects.clear();
      renderedBoxFrame = detectionFrame
        ? { frame: detectionFrame, rects: renderedRects }
        : undefined;

      if (boxStyle && detectionFrame) {
        const orderedDetections = detectionFrame.detections
          .map((detection, detectionIndex) => ({ detection, detectionIndex }))
          .sort(
            (left, right) =>
              (left.detection.zIndex ?? left.detectionIndex) -
              (right.detection.zIndex ?? right.detectionIndex),
          );

        for (const { detectionIndex, detection } of orderedDetections) {
          const key = options.retainByIndex
            ? `index:${detectionIndex}`
            : detectionKey(detection, detectionIndex);
          const instruction = boxStyle.resolve(detection, {
            detectionIndex,
            frame: detectionFrame,
            mediaTime,
            viewportScale,
            ...options.resolveContextState?.(detection),
          });

          if (!instruction) {
            const display = retainedEntries.get(key);
            if (display) display.visible = false;
            continue;
          }

          activeDetectionIndexes.push(detectionIndex);
          if (usingRetainedEntries) {
            activeKeys.add(key);
            const display = ensureRetainedEntry(key);
            display.visible = true;
            display.zIndex = options.container
              ? detectionRenderOrder(detectionFrame)[detectionIndex]! * 2
              : (detection.zIndex ?? detectionIndex);
            display.position?.set?.(0, 0);
            // A hover or selection change resolves every box again, but usually
            // changes only a few. Rebuilding an unchanged box's geometry would
            // make Pixi tessellate it and rebuild the render instructions.
            // A box that only fades, as a hover or selection dims the others,
            // keeps its geometry and changes the display's alpha, which needs
            // no new render instructions.
            const { drawn, alpha } = separateBoxAlpha(instruction);
            const signature = boxSignature(drawn, viewportScale);
            if (
              invalidatedDetections.has(key) ||
              retainedSignatures.get(key) !== signature
            ) {
              display.clear();
              drawBoxInstruction(display, drawn, viewportScale);
              retainedSignatures.set(key, signature);
            }
            display.alpha = alpha;
            retainRenderedBox(detectionIndex, instruction);
            invalidatedDetections.delete(key);
          } else {
            drawBoxInstruction(boxGraphics, instruction, viewportScale);
            if (boxGraphics) retainRenderedBox(detectionIndex, instruction);
          }
        }
      }
      if (usingRetainedEntries) {
        for (const [key, display] of retainedEntries) {
          if (!activeKeys.has(key)) display.visible = false;
        }
      }

      lastDrawnState = getBoxLayerState(detectionFrame, activeDetectionIndexes);

      return lastDrawnState;
    },

    getRenderedBoxes() {
      return renderedBoxFrame;
    },

    setBoxStyle(nextBoxStyle) {
      if (nextBoxStyle === undefined) {
        return;
      }

      boxStyle = nextBoxStyle;
      isDirty = true;
    },

    invalidate() {
      isDirty = true;
    },

    invalidateDetection(id) {
      invalidatedDetections.add(keyForId(id));
      isDirty = true;
    },

    translateDetection(id, x, y) {
      const display = retainedEntries.get(keyForId(id));
      if (!display) return false;
      display.position?.set?.(x, y);
      return true;
    },
  };

  function keyForId(id: string | number) {
    return options.retainByIndex
      ? `index:${lastDrawnDetectionFrame?.detections.findIndex((detection) => detection.id === id) ?? -1}`
      : `id:${String(id)}`;
  }

  function retainRenderedBox(
    detectionIndex: number,
    instruction: BoxDrawInstruction,
  ) {
    if (
      instruction.rect.width > 0 &&
      instruction.rect.height > 0 &&
      ((instruction.fill && (instruction.fill.alpha ?? 1) > 0) ||
        (instruction.stroke &&
          instruction.stroke.width > 0 &&
          (instruction.stroke.alpha ?? 1) > 0))
    ) {
      renderedRects.set(detectionIndex, instruction.rect);
    }
  }

  function ensureRetainedEntry(key: string) {
    let display = retainedEntries.get(key);
    if (!display) {
      display = new options.Graphics!();
      retainedEntries.set(key, display);
      retainedContainer?.addChild(display);
    }
    return display;
  }
}

/**
 * A box painted by its stroke alone, or by its fill alone, draws that paint
 * opaque and returns its alpha for the display. Any other box draws as given.
 */
function separateBoxAlpha(instruction: BoxDrawInstruction): {
  drawn: BoxDrawInstruction;
  alpha: number;
} {
  const fillAlpha = instruction.fill ? (instruction.fill.alpha ?? 1) : 0;
  const strokeAlpha =
    instruction.stroke && instruction.stroke.width > 0
      ? (instruction.stroke.alpha ?? 1)
      : 0;
  if (fillAlpha === 0 && strokeAlpha > 0 && strokeAlpha < 1)
    return {
      drawn: { ...instruction, stroke: { ...instruction.stroke!, alpha: 1 } },
      alpha: strokeAlpha,
    };
  if (strokeAlpha === 0 && fillAlpha > 0 && fillAlpha < 1)
    return {
      drawn: { ...instruction, fill: { ...instruction.fill!, alpha: 1 } },
      alpha: fillAlpha,
    };
  return { drawn: instruction, alpha: 1 };
}

/** Everything a box draw reads, as one comparable value. */
function boxSignature(instruction: BoxDrawInstruction, viewportScale: number) {
  return JSON.stringify([instruction, viewportScale]);
}

function detectionKey(detection: Detection, detectionIndex: number) {
  return detection.id === undefined
    ? `index:${detectionIndex}`
    : `id:${String(detection.id)}`;
}

function drawBoxInstruction(
  graphics: PixiGraphics | undefined,
  instruction: BoxDrawInstruction,
  viewportScale: number,
) {
  if (!graphics) {
    return;
  }

  const { rect } = instruction;
  const { x: left, y: top } = centerRectToTopLeftRect(rect);

  if (instruction.stroke?.dash?.length) {
    if (instruction.fill) {
      graphics.rect(left, top, rect.width, rect.height);
      graphics.fill(instruction.fill);
    }

    drawPixiPath(
      graphics,
      [
        { x: left, y: top },
        { x: left + rect.width, y: top },
        { x: left + rect.width, y: top + rect.height },
        { x: left, y: top + rect.height },
      ],
      true,
      instruction.stroke,
      viewportScale,
    );
    return;
  }

  if (instruction.shape === BoxShape.RoundedRect) {
    graphics.roundRect(
      left,
      top,
      rect.width,
      rect.height,
      instruction.cornerRadius ?? 0,
    );
  } else {
    graphics.rect(left, top, rect.width, rect.height);
  }

  if (instruction.fill) {
    graphics.fill(instruction.fill);
  }

  if (instruction.stroke) {
    graphics.stroke(resolvePixiStroke(instruction.stroke, viewportScale));
  }
}

function getBoxLayerState(
  detectionFrame: DetectionFrame | undefined,
  activeDetectionIndexes: readonly number[],
): PixiBoxLayerState {
  return {
    activeDetectionCount: activeDetectionIndexes.length,
    activeDetectionFrame: detectionFrame,
    activeDetectionIndexes,
    activeDetectionFrameIndex: detectionFrame?.frameIndex ?? null,
    activeDetectionFrameTime: detectionFrame?.mediaTime ?? null,
  };
}
