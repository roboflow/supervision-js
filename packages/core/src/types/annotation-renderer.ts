import type { BoxStyle } from "#types/box-style";
import type { BoxCornerStyle } from "#types/box-corner-style";
import type {
  DepthColormap,
  DepthQuantity,
  DepthRange,
  DepthSampling,
} from "#types/depth-map";
import type { EllipseStyle } from "#types/ellipse-style";
import type { KeypointStyle } from "#types/keypoint-style";
import type { LabelStyle } from "#types/label-style";
import type { MaskHaloStyle } from "#types/mask-halo-style";
import type { MaskStyle } from "#types/mask-style";
import type { MarkerStyle } from "#types/marker-style";
import type { OrientedBoxStyle } from "#types/oriented-box-style";
import type { PercentageBarStyle } from "#types/percentage-bar-style";
import type { VertexLabelStyle } from "#types/vertex-label-style";
import type { PolygonStyle } from "#types/polygon-style";
import type { PolylineStyle } from "#types/polyline-style";
import type { AnnotationStyleContext } from "#types/style";
import type { Detection } from "#types/detections";

/**
 * The built-in annotation renderer vocabulary.
 *
 * These stay plain string literals so `{ kind: "box" }` remains assignable to
 * the public descriptor union from JavaScript and TypeScript alike.
 */
export const annotationRendererKinds = [
  "box",
  "box-corners",
  "depth",
  "ellipse",
  "heatmap",
  "keypoints",
  "label",
  "mask",
  "maskHalo",
  "marker",
  "orientedBox",
  "percentageBar",
  "polygon",
  "polyline",
  "region",
  "vertexLabel",
] as const;

/** One supported built-in annotation renderer kind. */
export type AnnotationRendererKind = (typeof annotationRendererKinds)[number];

/**
 * A renderer configured in a media presentation.
 *
 * Renderers are the public unit of annotation visualization. Every renderer
 * consumes semantic detections and contributes to the renderer-owned scene;
 * individual backends decide how to draw or prepare it.
 */
export type AnnotationRenderer =
  | BoxAnnotationRenderer
  | BoxCornerAnnotationRenderer
  | DepthAnnotationRenderer
  | EllipseAnnotationRenderer
  | HeatmapAnnotationRenderer
  | KeypointAnnotationRenderer
  | LabelAnnotationRenderer
  | MaskAnnotationRenderer
  | MaskHaloAnnotationRenderer
  | MarkerAnnotationRenderer
  | OrientedBoxAnnotationRenderer
  | PercentageBarAnnotationRenderer
  | VertexLabelAnnotationRenderer
  | PolygonAnnotationRenderer
  | PolylineAnnotationRenderer
  | RegionAnnotationRenderer;

/**
 * The descriptor of one renderer kind.
 *
 * This resolves to `never` for a kind that has no descriptor, which makes an
 * incomplete addition to {@link annotationRendererKinds} fail to compile where
 * the kind's metadata or factory is declared.
 */
export type AnnotationRendererOfKind<TKind extends AnnotationRendererKind> =
  Extract<AnnotationRenderer, { kind: TKind }>;

interface BaseAnnotationRenderer {
  /** Stable identity within one presentation. */
  readonly id: string;
}

export interface BoxAnnotationRenderer extends BaseAnnotationRenderer {
  readonly kind: "box";
  readonly style?: BoxStyle | null;
}

export interface BoxCornerAnnotationRenderer extends BaseAnnotationRenderer {
  readonly kind: "box-corners";
  readonly style?: BoxCornerStyle | null;
}

/**
 * Colours the session's depth map over the media.
 *
 * The map comes from the session's `depth` option, not from detections, and is
 * stretched over the whole media rectangle. Changing a setting here recolours
 * the map without reloading or re-uploading it. Descriptors with distinct ids
 * may coexist, for example two colormaps split by `wipe`.
 */
export interface DepthAnnotationRenderer extends BaseAnnotationRenderer {
  readonly kind: "depth";
  /** Colour table, with the near end warm or bright. Defaults to `"turbo"`. */
  readonly colormap?: DepthColormap;
  /**
   * Colours disparity (inverse depth) or metric depth. Defaults to
   * `"disparity"`. Depth needs metric data or a camera; without one the map
   * is coloured as disparity.
   */
  readonly quantity?: DepthQuantity;
  /**
   * `"clip"` uses the map's own display range, `"auto"` the frame's 2nd to
   * 98th percentile, and `{ min, max }` a fixed range in the quantity's unit:
   * pixels of disparity, or metres of depth. Without a camera, a metric
   * map's disparity is inverse depth in 1/m; relative inverse depth keeps
   * its own unit. Values outside clamp to the ends.
   * Defaults to `"clip"`, which behaves as `"auto"` for a map without a
   * display range.
   */
  readonly range?: "clip" | "auto" | DepthRange;
  /** Overall alpha from 0 to 1. Defaults to 1. */
  readonly opacity?: number;
  /**
   * `"auto"` samples the nearest map pixel when the map is at least media
   * size and filters edge-aware when it is smaller. Defaults to `"auto"`.
   */
  readonly sampling?: DepthSampling;
  /** Share of the media width, from the left, the map covers. Defaults to 1. */
  readonly wipe?: number;
  /**
   * `0xRRGGBB` painted where the map has no depth, or `null` to leave those
   * pixels unpainted. Defaults to `null`.
   */
  readonly noDepthColor?: number | null;
}

export interface EllipseAnnotationRenderer extends BaseAnnotationRenderer {
  readonly kind: "ellipse";
  readonly style?: EllipseStyle | null;
}

/** Colours scalar heatmap samples without changing the underlying scores. */
export interface HeatmapAnnotationRenderer extends BaseAnnotationRenderer {
  readonly kind: "heatmap";
  /** Multiplies each heatmap's model threshold; defaults to 1. */
  readonly thresholdScale?: number;
  /** Minimum alpha for visible samples, from 0 to 1; defaults to 0. */
  readonly minimumAlpha?: number;
  /** Overall alpha multiplier, from 0 to 1; defaults to 1. */
  readonly opacity?: number;
  /** Upper score mapped to the final colour stop; defaults to 1. */
  readonly maximumScore?: number;
  /** Positions from 0 to 1 map scores from 0 to `maximumScore`. */
  readonly colorStops?: readonly HeatmapColorStop[];
}

export interface HeatmapColorStop {
  readonly position: number;
  readonly color: number;
}

export interface KeypointAnnotationRenderer extends BaseAnnotationRenderer {
  readonly kind: "keypoints";
  readonly style?: KeypointStyle | null;
}

export interface LabelAnnotationRenderer extends BaseAnnotationRenderer {
  readonly kind: "label";
  readonly style?: LabelStyle | null;
}

export interface MaskAnnotationRenderer extends BaseAnnotationRenderer {
  readonly kind: "mask";
  readonly style?: MaskStyle | null;
}

/**
 * Soft glow that follows the exact mask silhouette.
 *
 * The backend blurs the prepared mask coverage on the GPU and reuses the
 * mask renderer's prepared artifacts; listing this kind without the mask
 * renderer still prepares the required mask coverage internally.
 */
export interface MaskHaloAnnotationRenderer extends BaseAnnotationRenderer {
  readonly kind: "maskHalo";
  readonly style?: MaskHaloStyle | null;
}

export interface MarkerAnnotationRenderer extends BaseAnnotationRenderer {
  readonly kind: "marker";
  readonly style?: MarkerStyle | null;
}

/**
 * Draws one explicit oriented quadrilateral per detection.
 *
 * Presentation-only, like `box-corners` and `ellipse`: it never reinterprets
 * `rect` as rotatable and never mutates semantic detection geometry.
 */
export interface OrientedBoxAnnotationRenderer extends BaseAnnotationRenderer {
  readonly kind: "orientedBox";
  readonly style?: OrientedBoxStyle | null;
}

export interface PercentageBarAnnotationRenderer extends BaseAnnotationRenderer {
  readonly kind: "percentageBar";
  readonly style?: PercentageBarStyle | null;
}

/** One label per keypoint, drawn with the shared label machinery. */
export interface VertexLabelAnnotationRenderer extends BaseAnnotationRenderer {
  readonly kind: "vertexLabel";
  readonly style?: VertexLabelStyle | null;
}

export interface PolygonAnnotationRenderer extends BaseAnnotationRenderer {
  readonly kind: "polygon";
  readonly style?: PolygonStyle | null;
}

export interface PolylineAnnotationRenderer extends BaseAnnotationRenderer {
  readonly kind: "polyline";
  readonly style?: PolylineStyle | null;
}

/** Sources currently supported by a region renderer. */
export const RegionRendererSourceKind = {
  Asset: "asset",
  Media: "media",
} as const;

export type RegionRendererSourceKind =
  (typeof RegionRendererSourceKind)[keyof typeof RegionRendererSourceKind];

/** Media-space regions currently supported by a region renderer. */
export const RegionRendererRegionKind = {
  Bounds: "bounds",
  KeypointAnchor: "keypoint-anchor",
} as const;

export type RegionRendererRegionKind =
  (typeof RegionRendererRegionKind)[keyof typeof RegionRendererRegionKind];

/** Semantic coverage used to clip pixels sampled from the current media. */
export const RegionRendererCoverageKind = {
  Mask: "mask",
  Polygon: "polygon",
} as const;

export type RegionRendererCoverageKind =
  (typeof RegionRendererCoverageKind)[keyof typeof RegionRendererCoverageKind];

/** Filter effects that can be applied to a current-frame media region. */
export const RegionRendererMediaEffectKind = {
  Blur: "blur",
  Pixelate: "pixelate",
} as const;

export type RegionRendererMediaEffectKind =
  (typeof RegionRendererMediaEffectKind)[keyof typeof RegionRendererMediaEffectKind];

/** Coordinate space used by an explicit region-renderer size. */
export const RegionRendererSizeSpace = {
  Media: "media",
  Screen: "screen",
} as const;

export type RegionRendererSizeSpace =
  (typeof RegionRendererSizeSpace)[keyof typeof RegionRendererSizeSpace];

/** Composition modes currently supported by a region renderer. */
export const RegionRendererComposeMode = {
  Over: "over",
} as const;

export type RegionRendererComposeMode =
  (typeof RegionRendererComposeMode)[keyof typeof RegionRendererComposeMode];

export type RegionRendererTargetValue =
  string | number | readonly (string | number)[];

export type RegionRendererTargetContext = AnnotationStyleContext;

/** Selects detections consumed by a region renderer. All configured fields match. */
export interface RegionRendererTarget {
  readonly id?: RegionRendererTargetValue;
  readonly className?: string | readonly string[];
  readonly sourceId?: string | readonly string[];
  readonly resolve?: (
    detection: Detection,
    context: RegionRendererTargetContext,
  ) => boolean;
}

/** A browser-loadable image or animated GIF. Backend asset types stay private. */
export interface RegionRendererAssetReference {
  readonly src: string;
}

export interface RegionRendererAssetSource {
  readonly kind: typeof RegionRendererSourceKind.Asset;
  readonly asset: RegionRendererAssetReference;
}

/**
 * Reuses pixels from the renderer-owned media frame.
 *
 * The source region is resolved from the same semantic detection as the
 * destination region. Browser backends crop the already-presented media
 * texture; they must not create another decoder or expose that texture.
 */
export interface RegionRendererMediaSource {
  readonly kind: typeof RegionRendererSourceKind.Media;
  readonly region: RegionRendererRegion;
  /** Optional semantic coverage that removes pixels outside the source shape. */
  readonly coverage?:
    RegionRendererMaskCoverage | RegionRendererPolygonCoverage;
  /**
   * Optional bounded effect applied before the media crop is composited.
   *
   * The browser backend samples the renderer-owned media texture and keeps its
   * filters, render targets, and coverage artifacts private. An effect never
   * creates a second decoder or copies the composited canvas through the CPU.
   */
  readonly effect?: RegionRendererMediaEffect;
}

/** Clips a media crop to the detection's exact semantic mask. */
export interface RegionRendererMaskCoverage {
  readonly kind: typeof RegionRendererCoverageKind.Mask;
}

/** Clips a media crop to the detection's closed polygon. */
export interface RegionRendererPolygonCoverage {
  readonly kind: typeof RegionRendererCoverageKind.Polygon;
}

/** Softens pixels in the selected media region. */
export interface RegionRendererBlurEffect {
  readonly kind: typeof RegionRendererMediaEffectKind.Blur;
  /** Blur radius in media pixels. Defaults to `8`. */
  readonly strength?: number;
}

/** Reduces the selected media region to square pixel blocks. */
export interface RegionRendererPixelateEffect {
  readonly kind: typeof RegionRendererMediaEffectKind.Pixelate;
  /** Pixel-block size in media pixels. Defaults to `12`. */
  readonly size?: number;
}

export type RegionRendererMediaEffect =
  RegionRendererBlurEffect | RegionRendererPixelateEffect;

export type RegionRendererSource =
  RegionRendererAssetSource | RegionRendererMediaSource;

export interface RegionRendererBoundsRegion {
  readonly kind: typeof RegionRendererRegionKind.Bounds;
}

/**
 * Resolves one point-sized region from semantic keypoints.
 *
 * A numeric anchor addresses one keypoint index. `"head"` resolves the visible
 * COCO face keypoints (indices 0 through 4) and falls back to the top of the
 * detection bounds when those points are unavailable.
 */
export interface RegionRendererKeypointAnchorRegion {
  readonly kind: typeof RegionRendererRegionKind.KeypointAnchor;
  readonly anchor: number | "head";
}

export type RegionRendererRegion =
  RegionRendererBoundsRegion | RegionRendererKeypointAnchorRegion;

interface RegionRendererTransformBase {
  /** Region-relative translation. `{ x: 1, y: 1 }` moves one region size. */
  readonly offset?: { readonly x: number; readonly y: number };
  /** Clockwise rotation in radians. Defaults to 0. */
  readonly rotation?: number;
  /** Sprite opacity from 0 through 1. Defaults to 1. */
  readonly opacity?: number;
  /** Mirrors the rendered region around its destination anchor. */
  readonly flip?: {
    readonly horizontal?: boolean;
    readonly vertical?: boolean;
  };
}

/** Keeps an asset at one explicit size instead of deriving it from a detection. */
export interface RegionRendererSize {
  /** Rendered width in the declared size space. */
  readonly width: number;
  /** Rendered height. Omit it to preserve the source aspect ratio. */
  readonly height?: number;
  /** Defaults to media space. Screen space stays constant while zooming. */
  readonly space?: RegionRendererSizeSpace;
}

export interface RegionRendererRelativeTransform extends RegionRendererTransformBase {
  /** Uniform scale relative to the resolved region. Defaults to 1. */
  readonly scale?: number;
  readonly size?: never;
}

export interface RegionRendererSizedTransform extends RegionRendererTransformBase {
  readonly scale?: never;
  readonly size: RegionRendererSize;
}

/** Transform applied after a target region is resolved. */
export type RegionRendererTransform =
  RegionRendererRelativeTransform | RegionRendererSizedTransform;

export interface RegionRendererCompose {
  readonly mode: typeof RegionRendererComposeMode.Over;
  /** Stable ordering among region renderers. Defaults to 0. */
  readonly zIndex?: number;
}

/**
 * Places an asset or a crop of the current media frame over a
 * detection-owned region.
 *
 * This descriptor is intentionally semantic and backend-neutral. Asset
 * loading, media texture reuse, sprites, and teardown remain backend details.
 */
export interface RegionAnnotationRenderer extends BaseAnnotationRenderer {
  readonly kind: "region";
  readonly target: RegionRendererTarget;
  readonly source: RegionRendererSource;
  readonly region: RegionRendererRegion;
  readonly transform?: RegionRendererTransform;
  readonly compose?: RegionRendererCompose;
}

/** Creates the descriptor for every supported renderer kind. */
export type AnnotationRendererFactory = {
  readonly box: (
    options?: AnnotationRendererStyleOptions<"box">,
  ) => BoxAnnotationRenderer;
  readonly boxCorners: (
    options?: AnnotationRendererStyleOptions<"box-corners">,
  ) => BoxCornerAnnotationRenderer;
  readonly depth: (
    options?: Omit<DepthAnnotationRenderer, "kind" | "id"> & {
      readonly id?: string;
    },
  ) => DepthAnnotationRenderer;
  readonly ellipse: (
    options?: AnnotationRendererStyleOptions<"ellipse">,
  ) => EllipseAnnotationRenderer;
  readonly heatmap: (
    options?: Omit<HeatmapAnnotationRenderer, "kind" | "id"> & {
      readonly id?: string;
    },
  ) => HeatmapAnnotationRenderer;
  readonly keypoints: (
    options?: AnnotationRendererStyleOptions<"keypoints">,
  ) => KeypointAnnotationRenderer;
  readonly label: (
    options?: AnnotationRendererStyleOptions<"label">,
  ) => LabelAnnotationRenderer;
  readonly mask: (
    options?: AnnotationRendererStyleOptions<"mask">,
  ) => MaskAnnotationRenderer;
  readonly maskHalo: (
    options?: AnnotationRendererStyleOptions<"maskHalo">,
  ) => MaskHaloAnnotationRenderer;
  readonly marker: (
    options?: AnnotationRendererStyleOptions<"marker">,
  ) => MarkerAnnotationRenderer;
  readonly orientedBox: (
    options?: AnnotationRendererStyleOptions<"orientedBox">,
  ) => OrientedBoxAnnotationRenderer;
  readonly percentageBar: (
    options?: AnnotationRendererStyleOptions<"percentageBar">,
  ) => PercentageBarAnnotationRenderer;
  readonly vertexLabel: (
    options?: AnnotationRendererStyleOptions<"vertexLabel">,
  ) => VertexLabelAnnotationRenderer;
  readonly polygon: (
    options?: AnnotationRendererStyleOptions<"polygon">,
  ) => PolygonAnnotationRenderer;
  readonly polyline: (
    options?: AnnotationRendererStyleOptions<"polyline">,
  ) => PolylineAnnotationRenderer;
  readonly region: (
    options: Omit<RegionAnnotationRenderer, "kind">,
  ) => RegionAnnotationRenderer;
};

type AnnotationRendererStyleOptions<
  TKind extends Exclude<AnnotationRendererKind, "region" | "heatmap" | "depth">,
> = Pick<AnnotationRendererOfKind<TKind>, "style">;

/**
 * Creates built-in annotation renderer descriptors for
 * `MediaRendererPresentation.renderers`.
 *
 * The currently supported renderers retain their established scene ordering:
 * masks, polygons, vectors, labels. A later renderer kind may add a new
 * composition capability without changing that ordering for existing scenes.
 */
export const annotationRenderers: AnnotationRendererFactory = {
  box: (options) => createAnnotationRenderer("box", options),
  boxCorners: (options) => createAnnotationRenderer("box-corners", options),
  depth: (options) => ({
    ...options,
    id: options?.id ?? "depth",
    kind: "depth",
  }),
  ellipse: (options) => createAnnotationRenderer("ellipse", options),
  heatmap: (options) => ({
    ...options,
    id: options?.id ?? "heatmap",
    kind: "heatmap",
  }),
  keypoints: (options) => createAnnotationRenderer("keypoints", options),
  label: (options) => createAnnotationRenderer("label", options),
  mask: (options) => createAnnotationRenderer("mask", options),
  maskHalo: (options) => createAnnotationRenderer("maskHalo", options),
  marker: (options) => createAnnotationRenderer("marker", options),
  orientedBox: (options) => createAnnotationRenderer("orientedBox", options),
  percentageBar: (options) =>
    createAnnotationRenderer("percentageBar", options),
  vertexLabel: (options) => createAnnotationRenderer("vertexLabel", options),
  polygon: (options) => createAnnotationRenderer("polygon", options),
  polyline: (options) => createAnnotationRenderer("polyline", options),
  region: (options) => ({ kind: "region", ...options }),
};

function createAnnotationRenderer<
  TKind extends Exclude<AnnotationRendererKind, "region" | "heatmap" | "depth">,
>(
  kind: TKind,
  options: AnnotationRendererStyleOptions<TKind> | undefined,
): AnnotationRendererOfKind<TKind> {
  // Every built-in renderer keeps its kind as its stable id. TypeScript cannot
  // narrow the descriptor union through the generic kind parameter, so the
  // descriptor shape is asserted here and covered by a focused test.
  return { id: kind, kind, ...options } as AnnotationRendererOfKind<TKind>;
}
