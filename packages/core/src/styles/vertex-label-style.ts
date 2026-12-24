import { resolveStyleValue } from "#styles/style-value";
import { KeypointVisibility, type Detection } from "#types/detections";
import type { SkeletonDefinitions } from "#types/detections";
import {
  LabelPlacement,
  type LabelBackgroundStyle,
  type LabelBoundary,
  type LabelDrawInstruction,
  type LabelOffsetStyle,
  type LabelTextStyle,
} from "#types/label-style";
import type {
  DetectionStylePredicate,
  DetectionStyleValue,
} from "#types/style";
import type {
  VertexLabelContext,
  VertexLabelStyle,
  VertexLabelStyleContext,
} from "#types/vertex-label-style";
import { lightenColor, resolveContrastTextColor } from "#utils/color";

export interface BaseVertexLabelStyleOptions {
  /**
   * Class skeleton definitions. A vertex's `name` becomes its default label
   * text, and its `color` its default background.
   */
  readonly definitions?: SkeletonDefinitions;
  /**
   * Label text for one keypoint. Return undefined to fall back to the vertex
   * name, then to the keypoint index. Return null or an empty string to skip
   * that keypoint.
   */
  readonly text?: DetectionStyleValue<
    string | null | undefined,
    VertexLabelContext
  >;
  /**
   * Label background. Pass a resolver for per-keypoint colors.
   */
  readonly background?: DetectionStyleValue<
    Partial<LabelBackgroundStyle> | undefined,
    VertexLabelContext
  >;
  /**
   * Label text style. Pass a resolver for per-keypoint colors or sizes.
   */
  readonly textStyle?: DetectionStyleValue<
    Partial<LabelTextStyle> | undefined,
    VertexLabelContext
  >;
  /**
   * Placement relative to the keypoint. Defaults to `Center`, a label drawn
   * over its point. `Top` draws it above the point.
   */
  readonly placement?: DetectionStyleValue<LabelPlacement, VertexLabelContext>;
  /**
   * Label offset in media pixels.
   */
  readonly offset?: DetectionStyleValue<
    LabelOffsetStyle | null | undefined,
    VertexLabelContext
  >;
  /**
   * Keep each label fully inside this area. Omit to place labels as requested.
   */
  readonly keepWithin?: LabelBoundary;
  /**
   * Label occluded keypoints too. Defaults to true. Keypoints marked
   * `NotLabeled` are never labeled.
   */
  readonly includeOccluded?: boolean;
  /**
   * Return false to skip every label of a detection.
   */
  readonly shouldRender?: DetectionStylePredicate<VertexLabelStyleContext>;
}

/**
 * Default vertex label style.
 *
 * Draws one label per visible keypoint, with the text from a resolver, the
 * class's skeleton vertex name, or the keypoint index.
 */
export class BaseVertexLabelStyle implements VertexLabelStyle {
  constructor(private readonly options: BaseVertexLabelStyleOptions = {}) {}

  resolve(
    detection: Detection,
    context: VertexLabelStyleContext,
  ): readonly LabelDrawInstruction[] | undefined {
    const geometry = detection.keypoints;

    if (
      !geometry ||
      context.hidden ||
      this.options.shouldRender?.(detection, context) === false
    ) {
      return undefined;
    }

    const definition = detection.className
      ? this.options.definitions?.[detection.className]
      : undefined;
    const includeOccluded = this.options.includeOccluded ?? true;

    return geometry.points.flatMap((point, keypointIndex) => {
      const visibility =
        geometry.visibility?.[keypointIndex] ?? KeypointVisibility.Visible;

      if (
        visibility === KeypointVisibility.NotLabeled ||
        (visibility === KeypointVisibility.Occluded && !includeOccluded) ||
        !Number.isFinite(point.x) ||
        !Number.isFinite(point.y)
      ) {
        return [];
      }

      const vertex = definition?.vertices[keypointIndex];
      const vertexContext: VertexLabelContext = {
        ...context,
        keypointIndex,
        point,
        visibility,
        ...(vertex?.name === undefined ? {} : { vertexName: vertex.name }),
      };
      const resolvedText = resolveStyleValue(
        this.options.text,
        detection,
        vertexContext,
      );
      const text =
        resolvedText === undefined
          ? (vertex?.name ?? String(keypointIndex))
          : resolvedText;

      if (!text) {
        return [];
      }

      const background = this.resolveBackground(
        detection,
        vertexContext,
        vertex?.color,
      );
      const offset = resolveStyleValue(
        this.options.offset,
        detection,
        vertexContext,
      );

      return [
        {
          background,
          ...(offset?.x === undefined ? {} : { offsetX: offset.x }),
          ...(offset?.y === undefined ? {} : { offsetY: offset.y }),
          ...(this.options.keepWithin === undefined
            ? {}
            : { keepWithin: this.options.keepWithin }),
          placement:
            resolveStyleValue(
              this.options.placement,
              detection,
              vertexContext,
            ) ?? LabelPlacement.Center,
          rect: { height: 0, width: 0, x: point.x, y: point.y },
          text,
          textStyle: this.resolveTextStyle(
            detection,
            vertexContext,
            background,
          ),
        },
      ];
    });
  }

  private resolveBackground(
    detection: Detection,
    context: VertexLabelContext,
    vertexColor: number | undefined,
  ): LabelBackgroundStyle {
    const background = resolveStyleValue(
      this.options.background,
      detection,
      context,
    );
    const color = background?.color ?? vertexColor ?? 0x111827;

    return {
      alpha: background?.alpha ?? 0.72,
      color: context.hovered ? lightenColor(color) : color,
      cornerRadius: background?.cornerRadius ?? 3,
      paddingX: background?.paddingX ?? 4,
      paddingY: background?.paddingY ?? 2,
      topCornersOnly: background?.topCornersOnly ?? false,
    };
  }

  private resolveTextStyle(
    detection: Detection,
    context: VertexLabelContext,
    background: LabelBackgroundStyle,
  ): LabelTextStyle {
    const textStyle = resolveStyleValue(
      this.options.textStyle,
      detection,
      context,
    );

    return {
      alpha: textStyle?.alpha ?? 1,
      color: textStyle?.color ?? resolveContrastTextColor(background.color),
      fontFamily: textStyle?.fontFamily ?? "Inter, sans-serif",
      fontSize: textStyle?.fontSize ?? 11,
      fontWeight: textStyle?.fontWeight ?? "600",
    };
  }
}
