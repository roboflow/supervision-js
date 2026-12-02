import type { Detection, Rect, TopLeftRect } from "#types/detections";
import type { AnnotationStyleContext } from "#types/style";

export enum LabelPlacement {
  Top = "top",
  Bottom = "bottom",
  InsideTop = "insideTop",
  InsideBottom = "insideBottom",
  Center = "center",
}

export enum LabelVisibilityMode {
  Always = "always",
  HoveredOnly = "hoveredOnly",
}

export type LabelStyleContext = AnnotationStyleContext;

/**
 * Area a label is kept inside. `"media"` is the part of the media the viewport
 * shows. `"viewport"` is the whole renderer viewport, so the label may draw
 * over the margin around the media.
 */
export type LabelBoundary = "media" | "viewport";

/**
 * Text styling for a rendered detection label.
 */
export interface LabelTextStyle {
  readonly color: number;
  readonly alpha?: number;
  readonly fontFamily?: string;
  readonly fontSize?: number;
  readonly fontWeight?: string | number;
}

/**
 * Background styling for a rendered detection label.
 */
export interface LabelBackgroundStyle {
  readonly color: number;
  readonly alpha: number;
  readonly cornerRadius?: number;
  readonly paddingX?: number;
  readonly paddingY?: number;
  /**
   * Round only the top corners when true, all four when false. Omit to follow
   * the label's attachment to a displayed box.
   */
  readonly topCornersOnly?: boolean;
}

/**
 * Label offset in media pixels.
 */
export interface LabelOffsetStyle {
  readonly x?: number;
  readonly y?: number;
}

/**
 * Renderer-neutral label drawing instruction.
 */
export interface LabelDrawInstruction {
  readonly rect: Rect;
  readonly text: string;
  readonly textStyle?: LabelTextStyle;
  readonly background?: LabelBackgroundStyle;
  readonly offsetX?: number;
  readonly offsetY?: number;
  readonly placement?: LabelPlacement;
  /**
   * Keep the whole label inside this area. Where the requested placement
   * would cross an edge, the label flips to the other side of its rectangle on
   * that axis: above and below for the vertical placements, and from left- to
   * right-aligned horizontally. Where neither side fits, it shifts inside.
   * `Center` only shifts. A label whose rectangle lies wholly outside the
   * area is placed as requested, out of view with it. Omit to place every
   * label as requested, where the edge of the media can cut it off. Applies
   * before `layout`. The browser renderer honors it. Only the part of a label
   * over the media takes hover and clicks: a part drawn over the margin
   * around it picks nothing.
   */
  readonly keepWithin?: LabelBoundary;
  /**
   * Translate the measured, padded label after default placement. Bounds and
   * returned x/y use media pixels; viewportScale maps media to display pixels.
   * Both web and native renderers use the returned position for text and
   * background. Return finite coordinates; invalid positions throw RangeError.
   * Dimensions remain measured by the renderer. The optional background flag
   * overrides corner rounding for this layout only.
   */
  readonly layout?: (
    bounds: Readonly<TopLeftRect>,
    viewportScale: number,
  ) => {
    readonly x: number;
    readonly y: number;
    readonly background?: Pick<LabelBackgroundStyle, "topCornersOnly">;
  };
}

/**
 * Label presentation contract.
 *
 * This is the `supervision-js` equivalent of a label annotator: it converts one
 * semantic detection into optional label text and renderer-neutral style data.
 */
export interface LabelStyle {
  resolve(
    detection: Detection,
    context: LabelStyleContext,
  ): LabelDrawInstruction | undefined;
}
