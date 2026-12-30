// Detection sources and storage.
export { createArrayDetectionFrameSource } from "#detections/array-detection-frame-source";
export {
  createBufferedDetectionTimeline,
  createIdleDetectionBufferState,
  getBufferedDetectionTimelineFrameSnapshot,
} from "#detections/buffered-detection-timeline";
export { createColdDetectionFrameSource } from "#detections/cold-detection-frame-source";
export { createCompositeDetectionFrameSource } from "#detections/composite-detection-frame-source";
export {
  AnnotationFrameMutationKind,
  createEditableAnnotationFrameSession,
  type AnnotationFrameMutation,
  type AnnotationFrameMutationListener,
  type DetectionId,
  type EditableDetection,
  type EditableAnnotationFrameSession,
} from "#detections/editable-annotation-frame-session";
export { createMemoryColdDetectionFrameStore } from "#detections/memory-cold-detection-frame-store";
export { createProjectedDetectionFrameSource } from "#detections/projected-detection-frame-source";
export { createWritableDetectionFrameSource } from "#detections/writable-detection-frame-source";

// Semantic post-processing.
export { createSortTracker } from "#post-processing/sort-tracker";
export { createByteTrackTracker } from "#post-processing/byte-track-tracker";
export { createCBIoUTracker } from "#post-processing/cbiou-tracker";
export { createOCSortTracker } from "#post-processing/oc-sort-tracker";
export {
  detectionPostProcessors,
  projectDetectionFrameForTracking,
} from "#post-processing/tracking";
export {
  TrackingGeometry,
  type ByteTrackTracker,
  type ByteTrackTrackerUpdate,
  type ByteTrackTrackingDetectionPostProcessor,
  type ByteTrackTrackingOptions,
  type CBIoUTracker,
  type CBIoUTrackerUpdate,
  type CBIoUTrackingDetectionPostProcessor,
  type CBIoUTrackingOptions,
  type DetectionPostProcessor,
  type DetectionPostProcessorFactory,
  type SortTracker,
  type SortTrackerUpdate,
  type SortTrackingOptions,
  type OCSortTracker,
  type OCSortTrackerUpdate,
  type OCSortTrackingDetectionPostProcessor,
  type OCSortTrackingOptions,
  type TrackingAssignment,
  type TrackingDetectionPostProcessor,
  type TrackingProjection,
  type TrackingTracker,
} from "#types/post-processing";

// Interaction and picking.
export {
  createDetectionPickKey,
  followDetectionPickAcrossFrames,
  haveSameDetectionPickIdentities,
  pickDetectionAtPoint,
  pickDetectionByMaskId,
  rebaseDetectionPickToFrame,
} from "#interactions/detection-picker";
export {
  createViewportController,
  mediaToScreen,
  screenToMedia,
} from "#interactions/viewport-controller";
export { createAnnotationEditingEngine } from "#interactions/annotation-editing-engine";
export {
  applyAnnotationHandleDrag,
  deleteAnnotationVertex,
  findClosestAnnotationSegment,
  getAnnotationHandles,
  offsetDetection,
  pickAnnotationHandle,
} from "#interactions/annotation-handles";

// Presentation styles.
export { BaseBoxStyle } from "#styles/box-style";
export type { BaseBoxStyleOptions } from "#styles/box-style";
export { BaseBoxCornerStyle } from "#styles/box-corner-style";
export type { BaseBoxCornerStyleOptions } from "#types/box-corner-style";
export { BaseFocusStyle } from "#styles/focus-style";
export type { BaseFocusStyleOptions } from "#styles/focus-style";
export { BaseInteractionStyle } from "#styles/interaction-style";
export type { BaseInteractionStyleOptions } from "#styles/interaction-style";
export { BaseLabelStyle } from "#styles/label-style";
export type { BaseLabelStyleOptions } from "#styles/label-style";
export { BaseMaskStyle } from "#styles/mask-style";
export type { BaseMaskStyleOptions } from "#styles/mask-style";
export { BaseMarkerStyle } from "#styles/marker-style";
export type { BaseMarkerStyleOptions } from "#types/marker-style";
export { BaseOrientedBoxStyle } from "#styles/oriented-box-style";
export type { BaseOrientedBoxStyleOptions } from "#styles/oriented-box-style";
export { BasePercentageBarStyle } from "#styles/percentage-bar-style";
export type { BasePercentageBarStyleOptions } from "#types/percentage-bar-style";
export { BaseVertexLabelStyle } from "#styles/vertex-label-style";
export type { BaseVertexLabelStyleOptions } from "#styles/vertex-label-style";
export { BasePolygonStyle } from "#styles/polygon-style";
export type { BasePolygonStyleOptions } from "#styles/polygon-style";
export { BasePolylineStyle } from "#styles/polyline-style";
export type { BasePolylineStyleOptions } from "#styles/polyline-style";
export { BaseKeypointStyle } from "#styles/keypoint-style";
export type { BaseKeypointStyleOptions } from "#styles/keypoint-style";
export {
  createDefaultAnnotationPresentation,
  type DefaultAnnotationPresentationOptions,
} from "#styles/default-annotation-presentation";
export {
  annotationRendererKinds,
  annotationRenderers,
  type AnnotationRenderer,
  type AnnotationRendererFactory,
  type AnnotationRendererKind,
  type BoxAnnotationRenderer,
  type BoxCornerAnnotationRenderer,
  type DepthAnnotationRenderer,
  type EllipseAnnotationRenderer,
  type HeatmapAnnotationRenderer,
  type HeatmapColorStop,
  type KeypointAnnotationRenderer,
  type LabelAnnotationRenderer,
  type MaskAnnotationRenderer,
  type MaskHaloAnnotationRenderer,
  type MarkerAnnotationRenderer,
  type OrientedBoxAnnotationRenderer,
  type PercentageBarAnnotationRenderer,
  type VertexLabelAnnotationRenderer,
  type PolygonAnnotationRenderer,
  type PolylineAnnotationRenderer,
  RegionRendererComposeMode,
  RegionRendererCoverageKind,
  RegionRendererMediaEffectKind,
  RegionRendererRegionKind,
  RegionRendererSizeSpace,
  RegionRendererSourceKind,
  type RegionAnnotationRenderer,
  type RegionRendererAssetReference,
  type RegionRendererAssetSource,
  type RegionRendererBoundsRegion,
  type RegionRendererCompose,
  type RegionRendererMaskCoverage,
  type RegionRendererBlurEffect,
  type RegionRendererMediaEffect,
  type RegionRendererPixelateEffect,
  type RegionRendererPolygonCoverage,
  type RegionRendererKeypointAnchorRegion,
  type RegionRendererMediaSource,
  type RegionRendererRegion,
  type RegionRendererRelativeTransform,
  type RegionRendererSize,
  type RegionRendererSizedTransform,
  type RegionRendererSource,
  type RegionRendererTarget,
  type RegionRendererTargetContext,
  type RegionRendererTargetValue,
  type RegionRendererTransform,
} from "#types/annotation-renderer";
export {
  type ClosedMarkerDrawInstruction,
  type CrossMarkerDrawInstruction,
  type MarkerDrawInstruction,
  type MarkerStyle,
  type MarkerStyleContext,
} from "#types/marker-style";
export { resolveAnnotationRendererPresentation } from "#styles/annotation-renderer-presentation";
export {
  resolveAnnotationRendererStyleFields,
  type AnnotationRendererStyleField,
} from "#styles/annotation-renderer-registry";
export {
  createSourceAwarePresentation,
  type PresentationStyleSet,
  type SourceAwarePresentationOptions,
  type SourcePresentation,
  type SourcePresentationEntry,
} from "#styles/source-presentation";
export { resolveStyleValue } from "#styles/style-value";

// Pure utilities used by platform packages.
export {
  copySortedDetectionFrames,
  sortedDetectionFrames,
  decodeCompressedRleMask,
  decodeCompressedRleCounts,
  detectionFrameOverlapsRange,
  encodeCompressedRleCounts,
  filterDetectionFramesForRange,
  PLAYHEAD_QUANTIZATION_TOLERANCE_SECONDS,
  selectDetectionFrame,
  validateDetectionFrames,
  type DecodedDetectionMask,
} from "#utils/detection-frames";
export {
  convertDetectionBoxToMask,
  convertDetectionBoxToPolygon,
  convertDetectionMaskToBox,
  convertDetectionMaskToPolygon,
  convertDetectionPolygonToBox,
  convertDetectionPolygonToMask,
  mergeDetectionMasks,
  mergeDetectionPolygonsByClass,
  polygonToRect,
  rasterizePolygonToMask,
  rasterizeRectToMask,
  rectToPolygon,
  type MediaDimensions,
} from "#utils/detection-conversions";
export {
  DetectionMaskPayloadFormat,
  computeDetectionMaskRect,
  computeMaskBounds,
  decodeDetectionMaskPayload,
  detectMaskBorders,
  encodeBinaryMask,
  encodeBinaryMaskWithBounds,
  encodeDetectionMaskPayload,
  extractDetectionMaskRectRuns,
  extractMaskContour,
  extractMaskRectRuns,
  isDeflatedBase64DetectionMaskPayload,
  type DetectionMaskCompressionCodec,
  type EncodedBinaryMask,
  type MaskRectRun,
} from "#utils/detection-masks";
export {
  projectDetectionFrame,
  projectDetectionFrames,
} from "#utils/detection-projection";
export {
  centerRectToTopLeftRect,
  containsPoint,
  distanceToSegment,
  getDetectionRect,
  getPointsRect,
  pointInPolygon,
  polygonArea,
  rectArea,
  topLeftRectToCenterRect,
} from "#utils/geometry";
export {
  canReuseMaskStyleArtifacts,
  resolveMaskStyleOpacity,
} from "#utils/mask-style";
export {
  DEFAULT_DETECTION_CLASS_STYLES,
  DEFAULT_DETECTION_COLOR_SEQUENCE,
  SUPERVISION_ROBOFLOW_COLOR,
  normalizeDetectionClassName,
  resolveDetectionClassColorStyle,
  type DetectionClassColorStyle,
} from "#utils/color-palette";
export {
  MAX_ID_MASK_PALETTE_ENTRIES,
  MAX_ID_MASK_STROKE_WIDTH,
  createIdMaskFrame,
  resolveIdMaskPaletteId,
  resolveIdMaskStrokeTexels,
  writeIdMaskPaletteEntry,
  type IdMaskFrame,
  type IdMaskInstruction,
  type IdPolygonInstruction,
} from "#utils/id-mask-frame";
export {
  resolveEllipseSegmentCount,
  resolveMarkerGeometry,
  sampleEllipseArc,
} from "#utils/shape-geometry";
export type {
  BoxCornerDrawInstruction,
  BoxCornerStyle,
  BoxCornerStyleContext,
} from "#types/box-corner-style";
export { PercentageBarPlacement } from "#types/percentage-bar-style";
export type {
  PercentageBarDrawInstruction,
  PercentageBarStyle,
  PercentageBarStyleContext,
} from "#types/percentage-bar-style";
export type {
  VertexLabelContext,
  VertexLabelStyle,
  VertexLabelStyleContext,
} from "#types/vertex-label-style";
export type {
  EllipseGeometry,
  MarkerGeometry,
  MarkerGeometryInput,
  SampledShapePath,
} from "#utils/shape-geometry";
export { includeDefined } from "#utils/object";
export { lightenColor, resolveContrastTextColor } from "#utils/color";
export { resolveAnnotationStyleState } from "#utils/annotation-visibility";

export { BoxShape, BoxStrokeAlignment } from "#types/box-style";
export { StrokeAlignment } from "#types/paint-style";
export type { ViewportController, ViewportTransform } from "#types/viewport";
export {
  AnnotationGeometryKind,
  AnnotationGestureStateKind,
  AnnotationHandleKind,
  type AnnotationCreationTool,
  type AnnotationEditingEngine,
  type AnnotationEditingEngineOptions,
  type AnnotationEditingPreviewStyleContext,
  type AnnotationEditingState,
  type AnnotationGuideContext,
  type AnnotationGuideExtent,
  type AnnotationGroupCommit,
  type AnnotationHandleDefinition,
  type AnnotationHandleOptions,
  type AnnotationModifierKeys,
  type AnnotationRotationContext,
  type AnnotationRotationHandleOptions,
  type AnnotationOverlayStyle,
  type AnnotationPointerInput,
  type BuiltInAnnotationEditingEngine,
  type ConfiguredAnnotationEditingEngine,
  type DraftUndoAnnotationEditingEngine,
  type PreviewOverlayData,
  type PreviewOverlayPoint,
} from "#types/editing";
export type {
  BoxDrawInstruction,
  BoxFillStyle,
  BoxStrokeStyle,
  BoxStyle,
  BoxStyleContext,
} from "#types/box-style";
export type {
  FillStyle,
  OpenStrokeStyle,
  StrokeCap,
  StrokeJoin,
  StrokeStyle,
} from "#types/paint-style";
export {
  DetectionBufferStatus,
  DetectionFrameRetentionMode,
  DetectionFrameSelectionMode,
  type BufferedDetectionTimeline,
  type ColdDetectionFrameStore,
  type ColdDetectionFrameStoreLoadOptions,
  type ColdDetectionFrameStorePruneOptions,
  type ColdDetectionFrameStoreWriteOptions,
  type ColdDetectionFrameStoreWriteSummary,
  type ChunkedDetectionFrameSourceOptions,
  type CompositeDetectionFrameSourceEntry,
  type CompositeDetectionFrameSourceOptions,
  type DetectionBufferOptions,
  type DetectionBufferPrepareOptions,
  type DetectionBufferState,
  type DetectionFrameChunk,
  type DetectionFrameChunkDescriptor,
  type DetectionFrameChunkFetch,
  type DetectionFrameChunkManifest,
  type DetectionFrameLoadOptions,
  type DetectionFrameLiveOptions,
  type DetectionFrameRetentionOptions,
  type DetectionFrameSelectionOptions,
  type DetectionFrameSource,
  type DetectionFrameSourceChanges,
  type DetectionFrameSourceVersionRange,
  type DetectionPlaybackGateOptions,
  type DetectionTimelineContext,
  type LiveWritableDetectionFrameSource,
  type WritableDetectionFrameSource,
  type WritableDetectionFrameSourceOptions,
} from "#types/detection-timeline";
export {
  DetectionMaskEncoding,
  KeypointVisibility,
  type CompressedRleDetectionMask,
  type Detection,
  type DetectionHeatmap,
  type DetectionCoordinateSpace,
  type DetectionFrame,
  type DetectionMask,
  type KeypointEdge,
  type KeypointGeometry,
  type OrientedBoxGeometry,
  type Point,
  type PolygonGeometry,
  type PolylineGeometry,
  type Rect,
  type SkeletonDefinition,
  type SkeletonDefinitions,
  type SkeletonEdgeDefinition,
  type SkeletonVertexDefinition,
  type TopLeftRect,
} from "#types/detections";
export {
  DepthColormap,
  DepthMapKind,
  DepthPreviewLevels,
  DepthQuantity,
  DepthSampling,
  type DepthCamera,
  type DepthClipFrames,
  type DepthImageEntry,
  type DepthManifest,
  type DepthMap,
  type DepthPreviewTrack,
  type DepthRange,
  type DepthReadout,
  type PreviewDepthSamples,
  type ScaledDepthSamples,
} from "#types/depth-map";
export {
  depthPreviewTopCode,
  parseDepthManifest,
  resolveDepthFrameFile,
  validateDepthMap,
} from "#utils/depth-manifest";
export { readDepthAt } from "#utils/depth-readout";
export {
  computeDepthPercentileRange,
  resolveDepthColorMapping,
  resolveDepthQuantity,
  type DepthColorMapping,
  type DepthColorMappingOptions,
  type DepthPercentileRangeOptions,
} from "#utils/depth-color-mapping";
export {
  createDepthColormapLut,
  depthColormapColors,
  isDepthColormap,
} from "#utils/depth-colormaps";
export type {
  MediaFrameMetadata,
  MediaTimelineMetadata,
  PlatformMediaFrame,
  PlatformMediaFrameSource,
} from "#types/media";
export {
  MediaErrorKind,
  MediaRendererFit,
  MediaRendererPlaybackState,
  PlaybackGateReach,
  MediaSourceStatus,
} from "#types/media-rendering";
export type {
  AnnotationAntialiasing,
  MediaFrameDiagnostics,
  MediaFrameRenderTimings,
  MediaRendererDiagnosticsOptions,
  MediaRendererAssetError,
  MediaRendererPresentation,
  AnnotationVisibility,
  MediaDisplayAdjustments,
  MediaRendererQuality,
  MediaRendererState,
  MediaRendererStateController,
  MediaSourceState,
} from "#types/media-rendering";
export {
  MediaSessionActivityKind,
  MediaSessionActivityStatus,
  MediaSessionMode,
  MediaSessionStatus,
} from "#types/session-lifecycle";
export type {
  MediaSessionActivity,
  MediaSessionLifecycleState,
  MediaSessionStateListener,
  MediaSessionStateUnsubscribe,
} from "#types/session-lifecycle";
export type {
  FocusDrawInstruction,
  FocusFallbackStyle,
  FocusFillStyle,
  FocusStyle,
  FocusStyleContext,
  FocusStyleValue,
} from "#types/focus-style";
export { FocusTargetMode } from "#types/focus-style";
export {
  DetectionPickTarget,
  MediaInteractionMode,
  type DetectionPickOptions,
  type DetectionPickPoint,
  type DetectionPickResult,
  type DetectionSelectionOptions,
  type MediaInteractionOptions,
} from "#types/interaction";
export {
  DetectionInteractionState,
  type InteractionPresentation,
  type InteractionStyle,
  type InteractionStyleContext,
} from "#types/interaction-style";
export type {
  LabelBackgroundStyle,
  LabelBoundary,
  LabelDrawInstruction,
  LabelOffsetStyle,
  LabelStyle,
  LabelStyleContext,
  LabelTextStyle,
} from "#types/label-style";
export { LabelPlacement, LabelVisibilityMode } from "#types/label-style";
export type {
  MaskDrawInstruction,
  MaskStrokeStyle,
  MaskStrokeStyleOptions,
  MaskStyle,
  MaskStyleContext,
} from "#types/mask-style";
export type {
  MaskHaloDrawInstruction,
  MaskHaloStyle,
  MaskHaloStyleContext,
} from "#types/mask-halo-style";
export { MaskRenderMode } from "#types/mask-style";
export type {
  OrientedBoxDrawInstruction,
  OrientedBoxStyle,
  OrientedBoxStyleContext,
} from "#types/oriented-box-style";
export type {
  PolygonDrawInstruction,
  PolygonStyle,
  PolygonStyleContext,
} from "#types/polygon-style";
export type {
  PolylineDrawInstruction,
  PolylineStyle,
  PolylineStyleContext,
} from "#types/polyline-style";
export {
  MarkerShape,
  MarkerSizeSpace,
  ShapeInstructionKind,
} from "#types/shape-style";
export type {
  ClosedEllipseShapeInstruction,
  ClosedMarkerShapeInstruction,
  ClosedPathShapeInstruction,
  CrossMarkerShapeInstruction,
  EllipseArcShapeInstruction,
  EllipseShapeInstruction,
  MarkerShapeInstruction,
  OpenPathShapeInstruction,
  PathShapeInstruction,
  ShapeDrawInstruction,
  ShapeStyle,
  ShapeStyleContext,
} from "#types/shape-style";
export type {
  ClosedEllipseDrawInstruction,
  EllipseDrawInstruction,
  EllipseArcDrawInstruction,
  EllipseStyle,
  EllipseStyleContext,
} from "#types/ellipse-style";
export { KeypointMarkerShape } from "#types/keypoint-style";
export type {
  KeypointDrawInstruction,
  KeypointEdgeDrawInstruction,
  KeypointMarkerDrawInstruction,
  KeypointStyle,
  KeypointStyleContext,
} from "#types/keypoint-style";
export type {
  AnnotationStyleContext,
  DetectionStylePredicate,
  DetectionStyleValue,
} from "#types/style";

export {
  createOrientedBoxGeometry,
  getOrientedRectangleGeometry,
  type OrientedRectangleGeometry,
} from "#utils/oriented-rectangle";
