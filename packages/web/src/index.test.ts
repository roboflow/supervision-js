import { beforeAll, describe, expect, it, vi } from "vitest";

import {
  AnnotationGestureStateKind,
  BoxShape,
  annotationRenderers,
  type AnnotationEditingEngine,
  type AnnotationEditingState,
  type BoxStyle,
} from "supervision-js-core";
import type { BufferedDetectionTimeline } from "supervision-js-core";
import type { Detection } from "supervision-js-core";
import type { MaskStyle } from "supervision-js-core";

import {
  createDeferred,
  createMockSample,
  createRenderer,
  domMock,
  flushAnimationFrame,
  mediaMock,
  type MockVideoSample,
  pixiMock,
  resetMocks,
} from "../../../test/media-renderer-harness";

type PackageEntrypoint = typeof import("./index");

let BaseBoxStyle: PackageEntrypoint["BaseBoxStyle"];
let BaseMaskStyle: PackageEntrypoint["BaseMaskStyle"];
let DetectionBufferStatus: PackageEntrypoint["DetectionBufferStatus"];
let DetectionFrameSelectionMode: PackageEntrypoint["DetectionFrameSelectionMode"];
let DetectionMaskEncoding: PackageEntrypoint["DetectionMaskEncoding"];
let MediaRendererPlaybackState: PackageEntrypoint["MediaRendererPlaybackState"];
let MediaSourceStatus: PackageEntrypoint["MediaSourceStatus"];

describe("package entrypoint", () => {
  beforeAll(async () => {
    const entrypoint = await import("./index");

    BaseBoxStyle = entrypoint.BaseBoxStyle;
    BaseMaskStyle = entrypoint.BaseMaskStyle;
    DetectionBufferStatus = entrypoint.DetectionBufferStatus;
    DetectionFrameSelectionMode = entrypoint.DetectionFrameSelectionMode;
    DetectionMaskEncoding = entrypoint.DetectionMaskEncoding;
    MediaRendererPlaybackState = entrypoint.MediaRendererPlaybackState;
    MediaSourceStatus = entrypoint.MediaSourceStatus;
  });

  it("exposes the media renderer and public renderer enums", async () => {
    const entrypoint = await import("./index");

    expect(Object.keys(entrypoint).sort()).toEqual([
      "BaseBoxCornerStyle",
      "BaseBoxStyle",
      "BaseFocusStyle",
      "BaseInteractionStyle",
      "BaseKeypointStyle",
      "BaseLabelStyle",
      "BaseMarkerStyle",
      "BaseMaskStyle",
      "BaseOrientedBoxStyle",
      "BasePercentageBarStyle",
      "BasePolygonStyle",
      "BasePolylineStyle",
      "BaseVertexLabelStyle",
      "BoxShape",
      "BoxStrokeAlignment",
      "DEFAULT_DETECTION_CLASS_STYLES",
      "DEFAULT_DETECTION_COLOR_SEQUENCE",
      "DEFAULT_NORMALIZATION_FRAME_RATE",
      "DepthColormap",
      "DepthMapKind",
      "DepthPreviewLevels",
      "DepthQuantity",
      "DepthSampling",
      "DetectionBufferStatus",
      "DetectionFrameRetentionMode",
      "DetectionFrameSelectionMode",
      "DetectionInteractionState",
      "DetectionMaskEncoding",
      "DetectionPickTarget",
      "DetectionPostProcessingMode",
      "DetectionTimelineOrigin",
      "FocusTargetMode",
      "KeypointMarkerShape",
      "KeypointVisibility",
      "LabelPlacement",
      "LabelVisibilityMode",
      "MarkerShape",
      "MarkerSizeSpace",
      "MaskRenderMode",
      "MediaErrorKind",
      "MediaInteractionMode",
      "MediaNormalizationAudioCodec",
      "MediaNormalizationContainer",
      "MediaNormalizationFit",
      "MediaNormalizationVideoCodec",
      "MediaPreparationError",
      "MediaProbeIssueCode",
      "MediaProbeStatus",
      "MediaRendererFit",
      "MediaRendererPlaybackState",
      "MediaSessionActivityKind",
      "MediaSessionActivityStatus",
      "MediaSessionMediaBranch",
      "MediaSessionMode",
      "MediaSessionStatus",
      "MediaSourceError",
      "MediaSourceStatus",
      "PercentageBarPlacement",
      "PlaybackGateReach",
      "RegionRendererComposeMode",
      "RegionRendererCoverageKind",
      "RegionRendererMediaEffectKind",
      "RegionRendererRegionKind",
      "RegionRendererSizeSpace",
      "RegionRendererSourceKind",
      "RenderPreparationArtifactFrameStatus",
      "RenderPreparationArtifactKind",
      "RenderPreparationExecutionMode",
      "RenderPreparationMode",
      "RenderPreparationWorkerStatus",
      "SUPERVISION_ROBOFLOW_COLOR",
      "StrokeAlignment",
      "TrackingGeometry",
      "annotationRendererKinds",
      "annotationRenderers",
      "computeDepthPercentileRange",
      "createArrayDetectionFrameSource",
      "createBrowserColdDetectionFrameStore",
      "createBufferedDetectionTimeline",
      "createByteTrackTracker",
      "createCBIoUTracker",
      "createChunkedDetectionFrameSource",
      "createColdDetectionFrameSource",
      "createCompositeDetectionFrameSource",
      "createDefaultAnnotationPresentation",
      "createDefaultDetectionPostProcessingWorkerFactory",
      "createDetectionPostProcessingPipeline",
      "createImageUrlMediaSource",
      "createMediaRenderer",
      "createMediaSession",
      "createMediaStreamRendererSource",
      "createMemoryColdDetectionFrameStore",
      "createOCSortTracker",
      "createProjectedDetectionFrameSource",
      "createSortTracker",
      "createStaticImageMediaSource",
      "createWebVideoEngineMediaRendererSource",
      "createWritableDetectionFrameSource",
      "depthColormapColors",
      "detectionPostProcessors",
      "getMediaErrorKind",
      "isMediaSourceError",
      "normalizeDetectionClassName",
      "normalizeMedia",
      "normalizeMediaProgressively",
      "openWebVideoEngineMediaSource",
      "parseDepthManifest",
      "pickDetectionAtPoint",
      "prepareMedia",
      "prepareMediaProgressively",
      "probeMedia",
      "projectDetectionFrame",
      "projectDetectionFrameForTracking",
      "projectDetectionFrames",
      "readDepthAt",
      "resolveDetectionClassColorStyle",
      "resolveMediaSessionDefaults",
      "toMediaSourceError",
    ]);
    expect(entrypoint.createMediaRenderer).toEqual(expect.any(Function));
    expect(entrypoint.annotationRenderers).toEqual({
      box: expect.any(Function),
      boxCorners: expect.any(Function),
      depth: expect.any(Function),
      ellipse: expect.any(Function),
      heatmap: expect.any(Function),
      keypoints: expect.any(Function),
      label: expect.any(Function),
      marker: expect.any(Function),
      mask: expect.any(Function),
      maskHalo: expect.any(Function),
      orientedBox: expect.any(Function),
      percentageBar: expect.any(Function),
      polygon: expect.any(Function),
      polyline: expect.any(Function),
      region: expect.any(Function),
      vertexLabel: expect.any(Function),
    });
    expect(entrypoint.createMediaStreamRendererSource).toEqual(
      expect.any(Function),
    );
    expect(entrypoint.createMediaSession).toEqual(expect.any(Function));
    expect(entrypoint.createWritableDetectionFrameSource).toEqual(
      expect.any(Function),
    );
    expect(entrypoint.createDetectionPostProcessingPipeline).toEqual(
      expect.any(Function),
    );
    expect(entrypoint.detectionPostProcessors.tracking).toEqual(
      expect.any(Function),
    );
    expect(entrypoint.normalizeMedia).toEqual(expect.any(Function));
    expect(entrypoint.normalizeMediaProgressively).toEqual(
      expect.any(Function),
    );
    expect(entrypoint.prepareMedia).toEqual(expect.any(Function));
    expect(entrypoint.prepareMediaProgressively).toEqual(expect.any(Function));
    expect(entrypoint.MediaPreparationError).toEqual(expect.any(Function));
    expect(entrypoint.probeMedia).toEqual(expect.any(Function));
    expect(entrypoint.DEFAULT_NORMALIZATION_FRAME_RATE).toBe(30);
    expect(entrypoint.BaseBoxStyle).toEqual(expect.any(Function));
    expect(entrypoint.BaseBoxCornerStyle).toEqual(expect.any(Function));
    expect(entrypoint.BaseFocusStyle).toEqual(expect.any(Function));
    expect(entrypoint.BaseInteractionStyle).toEqual(expect.any(Function));
    expect(entrypoint.BaseLabelStyle).toEqual(expect.any(Function));
    expect(entrypoint.BaseMaskStyle).toEqual(expect.any(Function));
    expect(entrypoint.BaseMarkerStyle).toEqual(expect.any(Function));
    expect(entrypoint.createDefaultAnnotationPresentation).toEqual(
      expect.any(Function),
    );
    expect(entrypoint.BoxShape).toEqual({
      Rect: "rect",
      RoundedRect: "roundedRect",
    });
    expect(entrypoint.BoxStrokeAlignment).toEqual({
      Center: "center",
      Inside: "inside",
      Outside: "outside",
    });
    expect(entrypoint.StrokeAlignment).toEqual({
      Center: "center",
      Inside: "inside",
      Outside: "outside",
    });
    expect(entrypoint.LabelPlacement).toEqual({
      Bottom: "bottom",
      Center: "center",
      InsideBottom: "insideBottom",
      InsideTop: "insideTop",
      Top: "top",
    });
    expect(entrypoint.MaskRenderMode).toEqual({
      FillAndStroke: "fillAndStroke",
      FillOnly: "fillOnly",
      StrokeOnly: "strokeOnly",
    });
    expect(entrypoint.MediaRendererFit).toEqual({
      Contain: "contain",
      Cover: "cover",
    });
    expect(entrypoint.DetectionPickTarget).toEqual({
      Box: "box",
      Edge: "edge",
      Keypoint: "keypoint",
      Label: "label",
      Mask: "mask",
      OrientedBox: "orientedBox",
      Polygon: "polygon",
      Polyline: "polyline",
    });
    expect(entrypoint.MediaInteractionMode).toEqual({
      Always: "always",
      Disabled: "disabled",
      PausedOnly: "pausedOnly",
    });
    expect(entrypoint.DetectionInteractionState).toEqual({
      Hovered: "hovered",
      Selected: "selected",
    });
    expect(entrypoint.FocusTargetMode).toEqual({
      Ambient: "ambient",
      Hovered: "hovered",
      HoveredAndSelected: "hoveredAndSelected",
      Selected: "selected",
    });
    expect(entrypoint.RegionRendererMediaEffectKind).toEqual({
      Blur: "blur",
      Pixelate: "pixelate",
    });
    expect(entrypoint.MediaRendererPlaybackState).toEqual({
      Buffering: "buffering",
      Destroyed: "destroyed",
      Error: "error",
      Loading: "loading",
      Paused: "paused",
      Playing: "playing",
      Ready: "ready",
    });
    expect(entrypoint.MediaSourceStatus).toEqual({
      Destroyed: "destroyed",
      Error: "error",
      Loading: "loading",
      Ready: "ready",
    });
    expect(entrypoint.MediaSessionStatus).toEqual({
      Buffering: "buffering",
      Destroyed: "destroyed",
      Error: "error",
      Loading: "loading",
      Paused: "paused",
      Playing: "playing",
      Processing: "processing",
      Ready: "ready",
    });
    expect(entrypoint.MediaSessionActivityKind).toEqual({
      DetectionsAwaitingCoverage: "detectionsAwaitingCoverage",
      DetectionsBuffering: "detectionsBuffering",
      DetectionsLoading: "detectionsLoading",
      Error: "error",
      MediaNormalizing: "mediaNormalizing",
      MediaOpening: "mediaOpening",
      MediaSourceReading: "mediaSourceReading",
      PlaybackBuffering: "playbackBuffering",
      RenderPreparationAbandoned: "renderPreparationAbandoned",
      RenderPreparing: "renderPreparing",
    });
    expect(entrypoint.MediaSessionActivityStatus).toEqual({
      Error: "error",
      Running: "running",
      Waiting: "waiting",
    });
    expect(entrypoint.RenderPreparationArtifactFrameStatus).toEqual({
      Disabled: "disabled",
      Empty: "empty",
      Pending: "pending",
      Prepared: "prepared",
    });
    expect(entrypoint.DetectionBufferStatus).toEqual({
      AwaitingCoverage: "awaitingCoverage",
      Destroyed: "destroyed",
      Error: "error",
      Idle: "idle",
      Loading: "loading",
      Ready: "ready",
    });
    expect(entrypoint.DetectionFrameRetentionMode).toEqual({
      MemoryOnly: "memoryOnly",
      PersistAll: "persistAll",
      PersistWindow: "persistWindow",
    });
    expect(DetectionFrameSelectionMode).toEqual({
      Interval: "interval",
      NearestFrameIndex: "nearestFrameIndex",
    });
    expect(entrypoint.MediaSessionMode).toEqual({
      File: "file",
      Stream: "stream",
    });
    expect(entrypoint.DetectionMaskEncoding).toEqual({
      CompressedRle: "compressedRle",
    });
    expect(entrypoint.MediaNormalizationContainer).toEqual({
      Mp4: "mp4",
      WebM: "webm",
    });
    expect(entrypoint.MediaNormalizationVideoCodec).toEqual({
      Av1: "av1",
      Avc: "avc",
      Vp8: "vp8",
      Vp9: "vp9",
    });
    expect(entrypoint.MediaNormalizationAudioCodec).toEqual({
      Aac: "aac",
      Opus: "opus",
    });
    expect(entrypoint.MediaNormalizationFit).toEqual({
      Contain: "contain",
      Cover: "cover",
      Fill: "fill",
    });
    expect(entrypoint.MediaProbeStatus).toEqual({
      Supported: "supported",
      Unsupported: "unsupported",
    });
    expect(entrypoint.MediaProbeIssueCode).toEqual({
      InputCannotRead: "inputCannotRead",
      PrimaryVideoCannotDecode: "primaryVideoCannotDecode",
      PrimaryVideoMissing: "primaryVideoMissing",
      TargetVideoCannotEncode: "targetVideoCannotEncode",
    });
    expect(entrypoint.RenderPreparationArtifactKind).toEqual({
      DepthFrame: "depthFrame",
      ExactDepthFrame: "exactDepthFrame",
      MaskFrame: "maskFrame",
      PolygonFrame: "polygonFrame",
    });
  });

  it("exposes editing through the dedicated subpath", async () => {
    const editing = await import("./editing");

    expect(editing.createAnnotationEditingEngine).toEqual(expect.any(Function));
    expect(editing.createEditableAnnotationFrameSession).toEqual(
      expect.any(Function),
    );
    expect(editing.createMaskBrushEditor).toEqual(expect.any(Function));
  });

  it("keeps renderer orchestration provider-agnostic behind default adapters", async () => {
    const fsModuleName = "node:fs/promises";
    const { readFile } = (await import(fsModuleName)) as {
      readFile(path: URL, encoding: "utf8"): Promise<string>;
    };
    const defaultFactorySource = await readFile(
      new URL("./renderers/media-renderer.ts", import.meta.url),
      "utf8",
    );
    const coreSource = await readFile(
      new URL("./renderers/media-renderer-core.ts", import.meta.url),
      "utf8",
    );

    expect(defaultFactorySource).toContain("openMediabunnyMediaSource");
    expect(defaultFactorySource).toContain("createPixiMediaScene");
    expect(defaultFactorySource).toContain("createMediaRendererCore");
    expect(coreSource).toContain("createMediaPlaybackController");
    expect(coreSource).not.toContain("openMediabunnyMediaSource");
    expect(coreSource).not.toContain("createPixiMediaScene");
    expect(coreSource).not.toContain('"pixi.js"');
    expect(coreSource).not.toContain('"mediabunny"');
  });

  it("resolves BaseMaskStyle defaults only for detections with masks", () => {
    const style = new BaseMaskStyle();
    const mask = {
      counts: "021",
      encoding: DetectionMaskEncoding.CompressedRle,
      height: 2,
      width: 2,
    };
    const context = {
      detectionIndex: 0,
      frame: { detections: [], mediaTime: 0 },
      mediaTime: 0,
    };

    expect(style.resolve({ mask }, context)).toEqual({
      alpha: 1,
      color: 0x00ff66,
      mask,
    });
    expect(style.opacity).toBe(0.35);
    expect(style.resolve({}, context)).toBeUndefined();
  });

  it("uses Mediabunny and does not create a video element", async () => {
    resetMocks();

    const renderer = await createRenderer(false, false);

    expect(domMock.createElement).toHaveBeenCalledWith("canvas");
    expect(
      domMock.createElement.mock.calls.some(([tagName]) => tagName === "video"),
    ).toBe(false);
    expect(mediaMock.urlSourceConstructor).toHaveBeenCalledWith("sample.mp4");
    expect(mediaMock.inputConstructor).toHaveBeenCalledWith({
      formats: [
        { name: "MP4" },
        { name: "QuickTime" },
        { name: "WebM" },
        { name: "Matroska" },
      ],
      source: expect.any(Object),
    });
    expect(mediaMock.videoSampleSinkConstructor).toHaveBeenCalledWith(
      mediaMock.primaryVideoTrack,
    );

    renderer.destroy();
  });

  it("keeps plain viewer canvases out of the keyboard tab order", async () => {
    resetMocks();

    const renderer = await createRenderer(false, false);

    expect(pixiMock.canvasInstances[0]?.tabIndex).toBeUndefined();
    expect(pixiMock.canvasAddEventListener).not.toHaveBeenCalledWith(
      "keydown",
      expect.any(Function),
    );

    renderer.destroy();
  });

  it("does not clamp the base media fit for very large media", async () => {
    resetMocks();
    mediaMock.getDisplayWidth.mockResolvedValue(7680);
    mediaMock.getDisplayHeight.mockResolvedValue(4320);

    const renderer = await createRenderer(false, false);

    expect(pixiMock.containerInstances[0]?.scale.set).toHaveBeenLastCalledWith(
      640 / 7680,
    );
    expect(renderer.getViewportTransform().scale).toBeCloseTo(640 / 7680);

    renderer.destroy();
  });

  it("draws the first decoded sample during create without starting playback", async () => {
    resetMocks();

    const renderer = await createRenderer(false, false);

    expect(mediaMock.samplesCallStarts).toEqual([0]);
    expect(mediaMock.iteratorReturn).toHaveBeenCalledOnce();
    expect(mediaMock.getSample).not.toHaveBeenCalled();
    expect(mediaMock.samples[0].draw).toHaveBeenCalledOnce();
    expect(mediaMock.samples[0].close).toHaveBeenCalledOnce();
    expect(pixiMock.canvasSourceUpdate).toHaveBeenCalledOnce();
    expect(domMock.requestAnimationFrame).not.toHaveBeenCalled();
    expect(renderer.getState()).toMatchObject({
      currentTime: 0,
      detectionBuffer: {
        bufferEndTime: 10,
        bufferStartTime: 0,
        detectionCount: 0,
        frameCount: 0,
        status: DetectionBufferStatus.Ready,
      },
      mediaHeight: 720,
      mediaWidth: 1280,
      playbackState: MediaRendererPlaybackState.Ready,
      presentedFrames: 1,
    });

    renderer.destroy();
  });

  it("play reads sequential samples and draws the due sample", async () => {
    resetMocks();
    mediaMock.samples = [createMockSample(0, 0), createMockSample(0.04, 0)];

    const renderer = await createRenderer(false, false);
    mediaMock.getSample.mockClear();
    mediaMock.samplesCallStarts.length = 0;
    mediaMock.samplesCallEnds.length = 0;
    mediaMock.samplesCallOptions.length = 0;
    await renderer.play();
    await vi.waitFor(() => {
      expect(domMock.requestAnimationFrame).toHaveBeenCalledOnce();
      expect(mediaMock.samplesCallStarts).toEqual([0]);
    });

    flushAnimationFrame(40);
    await vi.waitFor(() => {
      expect(mediaMock.samples[1].draw).toHaveBeenCalledOnce();
    });

    expect(mediaMock.getSample).not.toHaveBeenCalled();
    expect(mediaMock.samplesCallStarts).toEqual([0]);
    expect(mediaMock.samplesCallEnds).toEqual([undefined]);
    expect(mediaMock.samplesCallOptions).toEqual([{ skipLiveWait: true }]);
    expect(renderer.getState()).toMatchObject({
      currentTime: 0.04,
      presentedFrames: 2,
    });
    expect(renderer.getState().playbackState).toBe(
      MediaRendererPlaybackState.Playing,
    );

    renderer.destroy();
  });

  it("buffers playback until prediction coverage reaches the required lookahead", async () => {
    resetMocks();
    mediaMock.samples = [
      createMockSample(0, 0),
      createMockSample(0.04, 0),
      createMockSample(0.08, 0),
    ];
    const predictionCoverage = createDeferred<void>();
    const detectionSource = {
      loadFrames: vi.fn(async () => []),
      waitForRange: vi.fn(
        (range: { readonly endTime: number; readonly startTime: number }) =>
          range.endTime > 0.04 ? predictionCoverage.promise : Promise.resolve(),
      ),
    };
    const onState = vi.fn();

    const renderer = await createRenderer(false, false, {
      detectionBuffer: {
        playbackGate: {
          enabled: true,
          requiredAheadSeconds: 0.08,
        },
      },
      detectionSource,
      onState,
    });

    mediaMock.getSample.mockClear();
    mediaMock.samplesCallStarts.length = 0;
    await renderer.play();
    await vi.waitFor(() => {
      expect(mediaMock.samplesCallStarts).toEqual([0]);
      expect(mediaMock.sampleNextCalls.length).toBeGreaterThanOrEqual(3);
    });

    flushAnimationFrame(40);
    await vi.waitFor(() => {
      expect(detectionSource.waitForRange).toHaveBeenCalledWith({
        endTime: 0.12,
        startTime: 0.04,
      });
    });

    expect(mediaMock.samples[1].draw).not.toHaveBeenCalled();
    expect(renderer.getState().playbackState).toBe(
      MediaRendererPlaybackState.Buffering,
    );
    expect(onState).toHaveBeenCalledWith(
      expect.objectContaining({
        playbackState: MediaRendererPlaybackState.Buffering,
      }),
    );

    predictionCoverage.resolve();
    await vi.waitFor(() => {
      expect(mediaMock.samples[1].draw).toHaveBeenCalledOnce();
    });

    expect(renderer.getState()).toMatchObject({
      currentTime: 0.04,
      playbackState: MediaRendererPlaybackState.Playing,
    });

    renderer.destroy();
  });

  it("plays without waiting on prediction coverage when no gate is configured", async () => {
    resetMocks();
    mediaMock.samples = [
      createMockSample(0, 0),
      createMockSample(0.04, 0),
      createMockSample(0.08, 0),
    ];
    const detectionSource = {
      loadFrames: vi.fn(async () => []),
      // A wait that never settles, so a gate that turned itself on would stall
      // the draw below rather than pass quietly.
      waitForRange: vi.fn(() => new Promise<void>(() => undefined)),
    };
    const onState = vi.fn();

    const renderer = await createRenderer(false, false, {
      detectionSource,
      onState,
    });

    mediaMock.getSample.mockClear();
    mediaMock.samplesCallStarts.length = 0;
    await renderer.play();
    await vi.waitFor(() => {
      expect(mediaMock.samplesCallStarts).toEqual([0]);
      expect(mediaMock.sampleNextCalls.length).toBeGreaterThanOrEqual(3);
    });

    flushAnimationFrame(40);
    await vi.waitFor(() => {
      expect(mediaMock.samples[1].draw).toHaveBeenCalledOnce();
    });

    expect(detectionSource.waitForRange).not.toHaveBeenCalled();
    expect(renderer.getState()).toMatchObject({
      currentTime: 0.04,
      playbackState: MediaRendererPlaybackState.Playing,
    });
    expect(onState).not.toHaveBeenCalledWith(
      expect.objectContaining({
        playbackState: MediaRendererPlaybackState.Buffering,
      }),
    );

    renderer.destroy();
  });

  it("keeps prediction-gated playback inside exact appended coverage", async () => {
    resetMocks();
    mediaMock.samples = [
      createMockSample(0, 0),
      createMockSample(0.04, 0),
      createMockSample(0.08, 0),
    ];
    const {
      createMemoryColdDetectionFrameStore,
      createWritableDetectionFrameSource,
    } = await import("./index");
    const detectionSource = createWritableDetectionFrameSource({
      datasetId: "sparse-predictions",
      store: createMemoryColdDetectionFrameStore(),
    });

    await detectionSource.appendFrames([
      { detections: [], endTime: 0.04, frameIndex: 0, mediaTime: 0 },
      { detections: [], endTime: 0.12, frameIndex: 2, mediaTime: 0.08 },
    ]);

    const renderer = await createRenderer(false, false, {
      detectionBuffer: {
        playbackGate: {
          enabled: true,
          requiredAheadSeconds: 0.08,
        },
      },
      detectionSource,
    });

    mediaMock.getSample.mockClear();
    mediaMock.samplesCallStarts.length = 0;
    await renderer.play();
    await vi.waitFor(() => {
      expect(mediaMock.samplesCallStarts).toEqual([0]);
      expect(mediaMock.sampleNextCalls.length).toBeGreaterThanOrEqual(3);
    });

    flushAnimationFrame(40);
    await vi.waitFor(() => {
      expect(renderer.getState().playbackState).toBe(
        MediaRendererPlaybackState.Buffering,
      );
    });

    expect(mediaMock.samples[1].draw).not.toHaveBeenCalled();

    await detectionSource.appendFrames([
      {
        detections: [],
        endTime: 0.08,
        frameIndex: 1,
        mediaTime: 0.04,
      },
    ]);
    await vi.waitFor(() => {
      expect(mediaMock.samples[1].draw).toHaveBeenCalledOnce();
    });

    expect(renderer.getState()).toMatchObject({
      currentTime: 0.04,
      playbackState: MediaRendererPlaybackState.Playing,
    });

    renderer.destroy();
    detectionSource.destroy?.();
  });

  it("plays a frame whose predictions were never appended", async () => {
    resetMocks();
    mediaMock.samples = [
      createMockSample(0, 0),
      createMockSample(0.04, 0),
      createMockSample(0.08, 0),
    ];
    const {
      createMemoryColdDetectionFrameStore,
      createWritableDetectionFrameSource,
    } = await import("./index");
    const detectionSource = createWritableDetectionFrameSource({
      datasetId: "sparse-predictions",
      store: createMemoryColdDetectionFrameStore(),
    });

    await detectionSource.appendFrames([
      { detections: [], endTime: 0.04, frameIndex: 0, mediaTime: 0 },
      { detections: [], endTime: 0.12, frameIndex: 2, mediaTime: 0.08 },
    ]);

    const renderer = await createRenderer(false, false, {
      detectionSource,
    });

    mediaMock.getSample.mockClear();
    mediaMock.samplesCallStarts.length = 0;
    await renderer.play();
    await vi.waitFor(() => {
      expect(mediaMock.samplesCallStarts).toEqual([0]);
      expect(mediaMock.sampleNextCalls.length).toBeGreaterThanOrEqual(3);
    });

    flushAnimationFrame(40);
    await vi.waitFor(() => {
      expect(mediaMock.samples[1].draw).toHaveBeenCalledOnce();
    });

    expect(renderer.getState()).toMatchObject({
      currentTime: 0.04,
      playbackState: MediaRendererPlaybackState.Playing,
    });

    renderer.destroy();
    detectionSource.destroy?.();
  });

  it("seek uses random sample lookup and updates detections and buffer state", async () => {
    resetMocks();
    mediaMock.samples = [
      createMockSample(0, 0),
      createMockSample(0.04, 0),
      createMockSample(0.08, 0),
    ];

    const renderer = await createRenderer(false, false, {
      detectionFrames: [
        {
          detections: [{ rect: { height: 20, width: 10, x: 9, y: 15 } }],
          frameIndex: 0,
          mediaTime: 0,
        },
        {
          detections: [{ rect: { height: 40, width: 30, x: 35, y: 30 } }],
          frameIndex: 2,
          mediaTime: 0.08,
        },
      ],
    });
    const boxGraphics = pixiMock.graphicsInstances[0];

    mediaMock.getSample.mockClear();
    mediaMock.samplesCallStarts.length = 0;

    await renderer.seek(0.08);

    expect(mediaMock.getSample).toHaveBeenCalledOnce();
    expect(mediaMock.getSample).toHaveBeenLastCalledWith(0.08, {
      skipLiveWait: true,
    });
    expect(mediaMock.samplesCallStarts).toEqual([]);
    expect(mediaMock.samples[2].draw).toHaveBeenCalledOnce();
    expect(boxGraphics.rect).toHaveBeenLastCalledWith(20, 10, 30, 40);
    expect(renderer.getState()).toMatchObject({
      activeDetectionCount: 1,
      activeDetectionFrameIndex: 2,
      activeDetectionFrameTime: 0.08,
      currentTime: 0.08,
      detectionBuffer: {
        bufferStartTime: 0,
        detectionCount: 2,
        frameCount: 2,
        status: DetectionBufferStatus.Ready,
      },
      presentedFrames: 2,
    });

    renderer.destroy();
  });

  it("seek preserves playing state and restarts sequential playback at the new time", async () => {
    resetMocks();
    mediaMock.samples = [
      createMockSample(0, 0),
      createMockSample(0.04, 0),
      createMockSample(0.08, 0),
    ];

    const renderer = await createRenderer(false, false);

    mediaMock.getSample.mockClear();
    mediaMock.samplesCallStarts.length = 0;
    await renderer.play();
    await vi.waitFor(() => {
      expect(mediaMock.samplesCallStarts).toEqual([0]);
    });

    await renderer.seek(0.08);

    expect(mediaMock.getSample).toHaveBeenCalledOnce();
    expect(mediaMock.samplesCallStarts).toEqual([0, 0.08]);
    expect(renderer.getState()).toMatchObject({
      currentTime: 0.08,
      playbackState: MediaRendererPlaybackState.Playing,
    });

    renderer.destroy();
  });

  it("closes duplicate samples without counting them as presented", async () => {
    resetMocks();
    mediaMock.samples = [createMockSample(0, 0), createMockSample(0, 0)];

    const renderer = await createRenderer(false, false);
    mediaMock.getSample.mockClear();
    await renderer.play();
    flushAnimationFrame(40);
    await vi.waitFor(() => {
      expect(mediaMock.samples[0].close).toHaveBeenCalledTimes(2);
      expect(mediaMock.samples[1].close).toHaveBeenCalledOnce();
    });

    expect(mediaMock.getSample).not.toHaveBeenCalled();
    expect(renderer.getState()).toMatchObject({
      currentTime: 0,
      presentedFrames: 1,
    });
    expect(mediaMock.samples[0].draw).toHaveBeenCalledOnce();
    expect(mediaMock.samples[1].draw).not.toHaveBeenCalled();

    renderer.destroy();
  });

  it("skips stale queued samples to catch up to the playback clock", async () => {
    resetMocks();
    mediaMock.samples = [
      createMockSample(0, 0),
      createMockSample(0.04, 0),
      createMockSample(0.08, 0),
      createMockSample(0.12, 0),
    ];

    const renderer = await createRenderer(false, false);
    mediaMock.getSample.mockClear();

    await renderer.play();
    await vi.waitFor(() => {
      expect(mediaMock.sampleNextCalls.length).toBeGreaterThanOrEqual(5);
    });
    flushAnimationFrame(120);
    await vi.waitFor(() => {
      expect(mediaMock.samples[3].draw).toHaveBeenCalledOnce();
    });

    expect(mediaMock.getSample).not.toHaveBeenCalled();
    expect(mediaMock.samples[1].draw).not.toHaveBeenCalled();
    expect(mediaMock.samples[2].draw).not.toHaveBeenCalled();
    expect(mediaMock.samples[1].close).toHaveBeenCalledOnce();
    expect(mediaMock.samples[2].close).toHaveBeenCalledOnce();
    expect(renderer.getState()).toMatchObject({
      currentTime: 0.12,
      presentedFrames: 2,
    });

    renderer.destroy();
  });

  it("selects detection frames from decoded sample timestamps", async () => {
    resetMocks();
    mediaMock.samples = [
      createMockSample(0, 0),
      createMockSample(0.04, 0),
      createMockSample(0.08, 0),
    ];

    const onFrame = vi.fn();
    const renderer = await createRenderer(false, false, {
      boxStyle: new BaseBoxStyle({
        stroke: {
          alpha: 0.5,
          color: 0x38bdf8,
          width: 4,
        },
      }),
      detectionFrames: [
        {
          detections: [
            {
              rect: {
                height: 40,
                width: 30,
                x: 35,
                y: 30,
              },
            },
          ],
          mediaTime: 0.07,
        },
        {
          detections: [
            {
              rect: {
                height: 20,
                width: 10,
                x: 9,
                y: 15,
              },
            },
          ],
          mediaTime: 0.04,
        },
      ],
      onFrame,
    });
    const boxGraphics = pixiMock.graphicsInstances[0];

    expect(boxGraphics.rect).not.toHaveBeenCalled();
    expect(onFrame).toHaveBeenLastCalledWith(
      expect.objectContaining({
        activeDetectionCount: 0,
        activeDetectionFrameTime: null,
        detectionBuffer: expect.objectContaining({
          detectionCount: 2,
          frameCount: 2,
          status: DetectionBufferStatus.Ready,
        }),
        mediaTime: 0,
      }),
    );

    mediaMock.getSample.mockClear();
    mediaMock.samplesCallStarts.length = 0;
    await renderer.play();
    flushAnimationFrame(70);
    await vi.waitFor(() => {
      expect(mediaMock.samples[1].draw).toHaveBeenCalledOnce();
    });

    expect(mediaMock.getSample).not.toHaveBeenCalled();
    expect(mediaMock.samplesCallStarts).toEqual([0]);
    expect(boxGraphics.clear).toHaveBeenCalledTimes(2);
    expect(boxGraphics.rect).toHaveBeenLastCalledWith(4, 5, 10, 20);
    expect(boxGraphics.stroke).toHaveBeenLastCalledWith({
      alpha: 0.5,
      color: 0x38bdf8,
      width: 8,
    });
    expect(renderer.getState()).toMatchObject({
      activeDetectionCount: 1,
      activeDetectionFrameTime: 0.04,
      detectionBuffer: {
        bufferEndTime: 10,
        bufferStartTime: 0,
        detectionCount: 2,
        errorMessage: null,
        frameCount: 2,
        requestedEndTime: 10,
        requestedStartTime: 0,
        status: DetectionBufferStatus.Ready,
      },
    });

    flushAnimationFrame(80);
    await vi.waitFor(() => {
      expect(mediaMock.samples[2].draw).toHaveBeenCalledOnce();
    });

    expect(boxGraphics.rect).toHaveBeenLastCalledWith(20, 10, 30, 40);
    expect(boxGraphics.stroke).toHaveBeenLastCalledWith({
      alpha: 0.5,
      color: 0x38bdf8,
      width: 8,
    });
    expect(onFrame).toHaveBeenLastCalledWith(
      expect.objectContaining({
        activeDetectionCount: 1,
        activeDetectionFrameTime: 0.07,
        detectionBuffer: expect.objectContaining({
          detectionCount: 2,
          frameCount: 2,
          status: DetectionBufferStatus.Ready,
        }),
        mediaTime: 0.08,
      }),
    );

    renderer.destroy();
  });

  it("draws BaseBoxStyle defaults and skips detections without rects", async () => {
    resetMocks();

    const renderer = await createRenderer(false, false, {
      detectionFrames: [
        {
          detections: [
            { className: "missing-rect" },
            {
              rect: {
                height: 20,
                width: 10,
                x: 9,
                y: 15,
              },
            },
          ],
          mediaTime: 0,
        },
      ],
    });
    const boxGraphics = pixiMock.graphicsInstances[0];

    expect(boxGraphics.clear).toHaveBeenCalledOnce();
    expect(boxGraphics.rect).toHaveBeenCalledOnce();
    expect(boxGraphics.rect).toHaveBeenLastCalledWith(4, 5, 10, 20);
    expect(boxGraphics.stroke).toHaveBeenLastCalledWith({
      alpha: 1,
      color: 0x00ff66,
      width: 4,
    });
    expect(renderer.getState()).toMatchObject({
      activeDetectionCount: 1,
      activeDetectionFrameTime: 0,
    });

    renderer.destroy();
  });

  it("updates paused renderer state when a deferred region asset becomes visible", async () => {
    resetMocks();
    const asset = { height: 16, width: 16 };
    const deferred = createDeferred<typeof asset>();
    pixiMock.assetLoad.mockReturnValue(deferred.promise);
    const onState = vi.fn();
    const renderer = await createRenderer(false, false, {
      detectionFrames: [
        {
          detections: [
            {
              className: "player",
              id: "player-7",
              rect: { height: 100, width: 50, x: 100, y: 90 },
            },
          ],
          frameIndex: 0,
          mediaTime: 0,
        },
      ],
      onState,
      renderers: [
        annotationRenderers.region({
          id: "deferred-badge",
          region: { kind: "bounds" },
          source: { asset: { src: "/deferred-badge.png" }, kind: "asset" },
          target: { id: "player-7" },
        }),
      ],
    });

    expect(renderer.getState()).toMatchObject({
      activeDetectionCount: 0,
      presentedFrames: 1,
    });

    deferred.resolve(asset);
    await vi.waitFor(() => {
      expect(renderer.getState()).toMatchObject({
        activeDetectionCount: 1,
        activeDetectionFrameIndex: 0,
        activeDetectionFrameTime: 0,
        presentedFrames: 1,
      });
    });
    expect(onState).toHaveBeenLastCalledWith(
      expect.objectContaining({
        activeDetectionCount: 1,
        presentedFrames: 1,
      }),
    );

    renderer.destroy();
  });

  it("switches source sampling at the natural-pixel inspection threshold", async () => {
    resetMocks();
    const renderer = await createRenderer(false, false, {
      pixelInspection: { minScale: 3 },
    });
    const media = pixiMock.spriteInstances[0]!;
    const source = (
      media.texture as {
        source: {
          scaleMode: string;
          style: { update: ReturnType<typeof vi.fn> };
        };
      }
    ).source;
    renderer.setViewportTransform({ scale: 2.99 });
    expect(source.scaleMode).toBe("linear");
    renderer.setViewportTransform({ scale: 3 });
    expect(source.scaleMode).toBe("nearest");
    expect(source.style.update).toHaveBeenCalledTimes(1);
    renderer.setRenderQuality({ maxDevicePixelRatio: 1 });
    expect(source.scaleMode).toBe("nearest");
    expect(source.style.update).toHaveBeenCalledTimes(1);
    renderer.setViewportTransform({ scale: 1 });
    expect(source.scaleMode).toBe("linear");
    expect(source.style.update).toHaveBeenCalledTimes(2);
    renderer.destroy();
  });

  it("keeps a fractional restored viewport exact under locked gestures", async () => {
    resetMocks();
    const renderer = await createRenderer(false, false);
    renderer.setViewportTransform({ scale: 30, x: 12.25, y: -7.75 });
    renderer.setViewportLocked(true);
    const before = renderer.getViewportTransform();
    renderer.panViewportBy(4, 6);
    renderer.zoomViewportAt({ x: 100, y: 100 }, 2);
    renderer.zoomViewportFromWheel({ x: 100, y: 100 }, -50);
    expect(renderer.getViewportTransform()).toEqual(before);
    renderer.setViewportTransform({ scale: 0.025, x: 4.5, y: 6.25 });
    expect(renderer.getViewportTransform()).toMatchObject({
      scale: 0.025,
      x: 4.5,
      y: 6.25,
      locked: true,
    });
    renderer.destroy();
  });

  it("keeps smooth media sampling by default at high zoom", async () => {
    resetMocks();
    const renderer = await createRenderer(false, false);
    const media = pixiMock.spriteInstances[0]!;
    const source = (
      media.texture as {
        source: {
          scaleMode: string;
          style: { update: ReturnType<typeof vi.fn> };
        };
      }
    ).source;
    renderer.setViewportTransform({ scale: 9 });
    expect(source.scaleMode).toBe("linear");
    renderer.destroy();
  });

  it.each([0, -1, Infinity, NaN])(
    "rejects an invalid pixel inspection scale %s",
    async (minScale) => {
      resetMocks();
      await expect(
        createRenderer(false, false, { pixelInspection: { minScale } }),
      ).rejects.toThrow("pixelInspection.minScale");
    },
  );

  it("keeps screen-sized region assets stable across paused viewport zoom", async () => {
    resetMocks();
    const asset = { height: 20, width: 40 };
    pixiMock.assetLoad.mockResolvedValue(asset);
    const renderer = await createRenderer(false, false, {
      detectionFrames: [
        {
          detections: [
            {
              id: "player-7",
              rect: { height: 100, width: 50, x: 100, y: 90 },
            },
          ],
          frameIndex: 0,
          mediaTime: 0,
        },
      ],
      renderers: [
        annotationRenderers.region({
          id: "fixed-badge",
          region: { kind: "bounds" },
          source: { asset: { src: "/fixed-badge.png" }, kind: "asset" },
          target: { id: "player-7" },
          transform: { size: { space: "screen", width: 48 } },
        }),
      ],
    });

    await vi.waitFor(() => {
      expect(renderer.getState().activeDetectionCount).toBe(1);
    });
    const display = pixiMock.spriteInstances.find(
      (sprite) => (sprite.options as { texture?: unknown }).texture === asset,
    );
    const initialWidth = display!.width;
    const initialScale = renderer.getViewportTransform().scale;

    renderer.setViewportTransform({ scale: 2, x: 0, y: 0 });

    expect(display!.width * renderer.getViewportTransform().scale).toBeCloseTo(
      initialWidth * initialScale,
    );
    renderer.destroy();
  });

  it("keeps region displays synchronized with fast editing translation", async () => {
    resetMocks();
    const asset = { height: 16, width: 16 };
    pixiMock.assetLoad.mockResolvedValue(asset);
    const editing = createEditingEngineHarness();
    const renderer = await createRenderer(false, false, {
      detectionFrames: [
        {
          detections: [
            {
              className: "player",
              id: "player-7",
              rect: { height: 100, width: 50, x: 100, y: 90 },
            },
          ],
          frameIndex: 0,
          mediaTime: 0,
        },
      ],
      editingEngine: editing.engine,
      renderers: [
        annotationRenderers.region({
          id: "editable-badge",
          region: { kind: "bounds" },
          source: { asset: { src: "/editable-badge.png" }, kind: "asset" },
          target: { id: "player-7" },
        }),
      ],
    });

    await vi.waitFor(() => {
      expect(renderer.getState().activeDetectionCount).toBe(1);
    });
    const display = pixiMock.spriteInstances.find(
      (sprite) => (sprite.options as { texture?: unknown }).texture === asset,
    );
    expect(display).toBeDefined();

    editing.fastTranslate?.("player-7", 7, -3);
    expect(display?.position.set).toHaveBeenLastCalledWith(107, 87);

    editing.emitState(createIdleEditingState());
    expect(display?.position.set).toHaveBeenLastCalledWith(100, 90);

    renderer.destroy();
  });

  it("keeps a label drawn and moving while its detection is edited", async () => {
    resetMocks();
    const editing = createEditingEngineHarness();
    const detection = {
      className: "player",
      id: "player-7",
      rect: { height: 100, width: 50, x: 100, y: 90 },
    };
    const renderer = await createRenderer(false, false, {
      detectionFrames: [
        { detections: [detection], frameIndex: 0, mediaTime: 0 },
      ],
      editingEngine: editing.engine,
      labelStyle: {
        resolve: (candidate: Detection) => ({
          background: { alpha: 0.7, color: 0x111827 },
          rect: candidate.rect,
          text: candidate.className ?? "",
          textStyle: { alpha: 1, color: 0xffffff, fontSize: 14 },
        }),
      },
    });

    const label = pixiMock.textInstances[0];
    expect(label).toMatchObject({ text: "player", visible: true });
    const baseX = label!.x;
    const baseY = label!.y;

    // The base layers hide the detection under a gesture and the overlay
    // preview draws no label, so the label layer must stay out of that hide.
    editing.emitState({
      activeDetectionId: "player-7",
      activeHandleId: null,
      kind: AnnotationGestureStateKind.Moving,
      pointerId: 1,
      preview: { ...detection, rect: { ...detection.rect, x: 107, y: 87 } },
    });
    expect(label).toMatchObject({ visible: true });

    editing.fastTranslate?.("player-7", 7, -3);
    expect(label!.x).toBe(baseX + 7);
    expect(label!.y).toBe(baseY - 3);

    editing.emitState(createIdleEditingState());
    expect(label!.x).toBe(baseX);
    expect(label!.y).toBe(baseY);

    renderer.destroy();
  });

  it("draws rounded BaseBoxStyle boxes with fill and stroke", async () => {
    resetMocks();

    const renderer = await createRenderer(false, false, {
      boxStyle: new BaseBoxStyle({
        cornerRadius: 8,
        fill: {
          alpha: 0.25,
          color: 0x112233,
        },
        shape: BoxShape.RoundedRect,
        stroke: {
          alpha: 0.75,
          color: 0xabcdef,
          width: 3,
        },
      }),
      detectionFrames: [
        {
          detections: [
            {
              rect: {
                height: 20,
                width: 10,
                x: 9,
                y: 15,
              },
            },
          ],
          mediaTime: 0,
        },
      ],
    });
    const boxGraphics = pixiMock.graphicsInstances[0];

    expect(boxGraphics.roundRect).toHaveBeenCalledOnce();
    expect(boxGraphics.roundRect).toHaveBeenLastCalledWith(4, 5, 10, 20, 8);
    expect(boxGraphics.fill).toHaveBeenLastCalledWith({
      alpha: 0.25,
      color: 0x112233,
    });
    expect(boxGraphics.stroke).toHaveBeenLastCalledWith({
      alpha: 0.75,
      color: 0xabcdef,
      width: 6,
    });

    renderer.destroy();
  });

  it("draws labels for the active detection frame", async () => {
    resetMocks();

    const resolve = vi.fn((detection: Detection) =>
      detection.rect
        ? {
            background: {
              alpha: 0.7,
              color: 0x111827,
              cornerRadius: 4,
              paddingX: 6,
              paddingY: 3,
            },
            rect: detection.rect,
            text: `${detection.className} ${Math.round(
              (detection.confidence ?? 0) * 100,
            )}%`,
            textStyle: {
              alpha: 1,
              color: 0xffffff,
              fontFamily: "Inter, sans-serif",
              fontSize: 14,
              fontWeight: "600",
            },
          }
        : undefined,
    );
    const renderer = await createRenderer(false, false, {
      detectionFrames: [
        {
          detections: [
            {
              className: "player",
              confidence: 0.84,
              rect: {
                height: 20,
                width: 10,
                x: 9,
                y: 30,
              },
            },
          ],
          mediaTime: 0,
        },
      ],
      labelStyle: { resolve },
    });

    expect(resolve).toHaveBeenCalledWith(
      expect.objectContaining({ className: "player" }),
      expect.objectContaining({
        detectionIndex: 0,
        mediaTime: 0,
      }),
    );
    expect(pixiMock.textInstances[0]).toMatchObject({
      scale: { x: 2, y: 2 },
      style: expect.objectContaining({
        fill: 0xffffff,
        fontFamily: "Inter, sans-serif",
        fontSize: 14,
        fontWeight: "600",
      }),
      text: "player 84%",
      visible: true,
      x: 16,
      y: 6,
    });
    expect(pixiMock.graphicsInstances[1]?.roundRect).toHaveBeenLastCalledWith(
      0,
      0,
      104,
      28,
      8,
    );
    expect(pixiMock.graphicsInstances[1]).toMatchObject({
      x: 4,
      y: 0,
    });
    expect(pixiMock.graphicsInstances[1]?.fill).toHaveBeenLastCalledWith({
      alpha: 0.7,
      color: 0x111827,
    });

    renderer.destroy();
  });

  it("keeps selected-label text sharp and its background smooth in scene order", async () => {
    resetMocks();
    const { BaseInteractionStyle, BaseLabelStyle, MediaInteractionMode } =
      await import("./index");
    const renderer = await createRenderer(false, false, {
      annotationAntialiasing: true,
      detectionFrames: [
        {
          detections: [
            {
              className: "player",
              id: "player-7",
              rect: { height: 100, width: 50, x: 100, y: 90 },
            },
          ],
          frameIndex: 0,
          mediaTime: 0,
        },
      ],
      editingEngine: createEditingEngineHarness().engine,
      interaction: { mode: MediaInteractionMode.Always },
      interactionStyle: new BaseInteractionStyle({
        selected: {
          labelStyle: new BaseLabelStyle({
            background: { alpha: 0.7, color: 0x112233 },
            text: "selected player",
          }),
        },
      }),
      labelStyle: new BaseLabelStyle(),
    });

    try {
      expect(
        renderer.setSelectedDetection({ detectionId: "player-7" }),
      ).not.toBeNull();
      const selectedText = pixiMock.textInstances.find(
        (label) => label.text === "selected player",
      );
      const mainText = pixiMock.textInstances.find(
        (label) => label.text === "player",
      );
      const background = pixiMock.graphicsInstances.find(
        (graphics) => graphics.fill.mock.lastCall?.[0]?.color === 0x112233,
      );
      const handles = pixiMock.graphicsInstances.find(
        (graphics) => graphics.circle.mock.calls.length > 0,
      );
      const scene = pixiMock.stageAddChild.mock.calls[0]![0] as {
        children: unknown[];
      };
      type Display = {
        children?: unknown[];
        filters?: unknown[] | null;
      };
      const pathTo = (
        target: unknown,
        display: Display = scene,
      ): Display[] | undefined => {
        if (display === target) return [display];
        for (const child of display.children ?? []) {
          const path = pathTo(target, child as Display);
          if (path) return [display, ...path];
        }
        return undefined;
      };
      const textPath = pathTo(selectedText);
      const backgroundPath = pathTo(background);
      const handlesPath = pathTo(handles);
      const mainTextPath = pathTo(mainText);

      expect(selectedText).toMatchObject({ visible: true });
      expect(background).toMatchObject({ visible: true });
      expect(textPath).toBeDefined();
      expect(textPath!.every((display) => !display.filters?.length)).toBe(true);
      const backgroundFilters = backgroundPath?.find(
        (display) => display.filters?.length,
      )?.filters;
      const handleFilters = handlesPath?.find(
        (display) => display.filters?.length,
      )?.filters;
      expect(backgroundFilters).toHaveLength(1);
      expect(backgroundFilters![0]).toBe(handleFilters?.[0]);
      expect(scene.children.indexOf(textPath![1])).toBeLessThan(
        scene.children.indexOf(handlesPath![1]),
      );
      expect(scene.children.indexOf(handlesPath![1])).toBeLessThan(
        scene.children.indexOf(mainTextPath![1]),
      );
    } finally {
      renderer.destroy();
    }
  });

  it("does not create mask textures unless a mask style is supplied", async () => {
    resetMocks();

    const renderer = await createRenderer(false, false, {
      detectionFrames: [
        {
          detections: [
            {
              mask: {
                counts: "021",
                encoding: DetectionMaskEncoding.CompressedRle,
                height: 2,
                width: 2,
              },
              rect: {
                height: 20,
                width: 10,
                x: 9,
                y: 15,
              },
            },
          ],
          mediaTime: 0,
        },
      ],
    });

    expect(pixiMock.canvasSourceOptions).toHaveLength(1);
    expect(pixiMock.textureOptions).toHaveLength(1);
    expect(pixiMock.spriteInstances).toHaveLength(1);

    renderer.destroy();
  });

  it("uses the current zoom when masks are enabled after opening", async () => {
    resetMocks();
    const windows = await import("#render-preparation/prepared-render-window");
    const createWindow = vi.spyOn(windows, "createPreparedRenderWindow");
    const renderer = await createRenderer(false, false);
    try {
      renderer.zoomViewportAt({ x: 320, y: 180 }, 2);
      renderer.setPresentation({
        maskStyle: new BaseMaskStyle(),
        polygonStyle: null,
      });
      const maskWindow = createWindow.mock.calls.find(
        ([options]) => options.resolveMaskDisplayWidth,
      )?.[0];
      expect(maskWindow?.resolveMaskDisplayWidth?.()).toBe(1280);
    } finally {
      renderer.destroy();
      createWindow.mockRestore();
    }
  });

  it("cancels scheduled mask preparation when destroyed before it runs", async () => {
    vi.useFakeTimers();
    resetMocks();

    try {
      const renderer = await createRenderer(false, false, {
        detectionFrames: [
          {
            detections: [
              {
                mask: {
                  counts: "021",
                  encoding: DetectionMaskEncoding.CompressedRle,
                  height: 2,
                  width: 2,
                },
              },
            ],
            mediaTime: 0,
          },
        ],
        maskStyle: new BaseMaskStyle(),
      });

      expect(pixiMock.canvasSourceOptions).toHaveLength(1);
      expect(pixiMock.textureOptions).toHaveLength(1);

      renderer.destroy();
      await vi.runAllTimersAsync();

      expect(pixiMock.canvasSourceOptions).toHaveLength(1);
      expect(pixiMock.textureOptions).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("renders halo passes for a halo-only renderer list", async () => {
    resetMocks();

    const haloResolve = vi.fn(() => ({
      alpha: 0.6,
      color: 0x8b5cf6,
      spread: 12,
    }));
    const renderer = await createRenderer(false, false, {
      detectionFrames: [
        {
          detections: [
            {
              className: "player",
              mask: {
                counts: "021",
                encoding: DetectionMaskEncoding.CompressedRle,
                height: 2,
                width: 2,
              },
              rect: { height: 20, width: 10, x: 9, y: 15 },
            },
          ],
          mediaTime: 0,
        },
      ],
      renderers: [
        annotationRenderers.maskHalo({ style: { resolve: haloResolve } }),
      ],
    });

    // No mask renderer is listed, so the coverage the glow reads exists only
    // if the scene prepared it from the halo style.
    await vi.waitFor(() => {
      expect(haloResolve).toHaveBeenCalled();
    });

    await vi.waitFor(() => {
      const haloPass = pixiMock.meshInstances.find(
        (mesh) => mesh.filters !== undefined,
      );

      expect(haloPass).toMatchObject({ visible: true });
      expect(haloPass?.filters).toEqual([
        expect.objectContaining({ strength: 12 }),
      ]);
    });

    const fillMesh = pixiMock.meshInstances.find(
      (mesh) => mesh.filters === undefined,
    );

    expect(fillMesh?.visible).toBe(false);

    renderer.destroy();
  });

  it("prepares an ID-mask texture without breaking box drawing", async () => {
    resetMocks();

    const resolve = vi.fn((detection: Detection) =>
      detection.mask
        ? {
            alpha: 0.5,
            color: 0xff0000,
            mask: detection.mask,
          }
        : undefined,
    );
    const renderer = await createRenderer(false, false, {
      boxStyle: new BaseBoxStyle({
        stroke: {
          alpha: 0.5,
          color: 0x38bdf8,
          width: 4,
        },
      }),
      detectionFrames: [
        {
          detections: [
            {
              mask: {
                counts: "021",
                encoding: DetectionMaskEncoding.CompressedRle,
                height: 2,
                width: 2,
              },
              rect: {
                height: 20,
                width: 10,
                x: 9,
                y: 15,
              },
            },
          ],
          mediaTime: 0,
        },
      ],
      maskStyle: { resolve },
    });
    const scene = pixiMock.containerInstances[0];
    const boxGraphics = pixiMock.graphicsInstances[0];

    await vi.waitFor(() => {
      expect(pixiMock.canvasSourceOptions).toHaveLength(1);
      expect(pixiMock.bufferImageSourceOptions).toHaveLength(1);
      expect(pixiMock.textureOptions).toHaveLength(2);
    });

    expect(resolve).toHaveBeenCalledWith(
      expect.objectContaining({ mask: expect.any(Object) }),
      expect.objectContaining({
        detectionIndex: 0,
        mediaTime: 0,
      }),
    );
    const maskContainer = pixiMock.containerInstances.find((container) =>
      container.children.includes(pixiMock.spriteInstances[1]),
    );

    expect(scene?.children[0]).toBe(pixiMock.spriteInstances[0]);
    expect(scene?.children[1]).toBe(maskContainer);
    expect(scene?.children[2]).toBe(boxGraphics);
    // Halo pass container first so the glow draws beneath the mask sprite and
    // the id mesh.
    expect(maskContainer?.children).toHaveLength(3);
    expect(pixiMock.containerInstances).toContain(maskContainer?.children[0]);
    expect(maskContainer?.children[1]).toBe(pixiMock.spriteInstances[1]);
    expect(maskContainer?.children[2]).toBe(pixiMock.meshInstances[0]);
    expect(pixiMock.spriteInstances[1]?.visible).toBe(false);
    expect(pixiMock.meshInstances[0]?.visible).toBe(true);
    expect(pixiMock.bufferImageSourceOptions[0]).toMatchObject({
      format: "rgba8unorm",
      height: 2,
      scaleMode: "nearest",
      width: 2,
    });
    expect(boxGraphics.rect).toHaveBeenLastCalledWith(4, 5, 10, 20);
    expect(boxGraphics.stroke).toHaveBeenLastCalledWith({
      alpha: 0.5,
      color: 0x38bdf8,
      width: 8,
    });

    renderer.destroy();

    expect(pixiMock.textureDestroy).toHaveBeenCalledWith(true);
  });

  it("does not rescan the mask warm window for every active frame change", async () => {
    resetMocks();

    const { createPixiMaskLayer } = await import("./renderers/pixi-mask-layer");
    const { ImageSource, Sprite, Texture } = await import("pixi.js");
    const detectionFrames = [
      {
        detections: [
          {
            mask: {
              counts: "021",
              encoding: DetectionMaskEncoding.CompressedRle,
              height: 2,
              width: 2,
            },
          },
        ],
        mediaTime: 0,
      },
      {
        detections: [
          {
            mask: {
              counts: "021",
              encoding: DetectionMaskEncoding.CompressedRle,
              height: 2,
              width: 2,
            },
          },
        ],
        mediaTime: 0.04,
      },
      {
        detections: [
          {
            mask: {
              counts: "021",
              encoding: DetectionMaskEncoding.CompressedRle,
              height: 2,
              width: 2,
            },
          },
        ],
        mediaTime: 0.08,
      },
    ];
    const detectionTimeline = {
      destroy: vi.fn(),
      getBufferedFrames: vi.fn(() => detectionFrames),
      getState: vi.fn(() => ({
        bufferEndTime: 5,
        bufferStartTime: 0,
        detectionCount: 3,
        errorMessage: null,
        frameCount: 3,
        requestedEndTime: 5,
        requestedStartTime: 0,
        status: DetectionBufferStatus.Ready,
      })),
      prepare: vi.fn(),
      prefetch: vi.fn(),
      selectFrame: vi.fn((mediaTime: number) =>
        detectionFrames.find((frame) => frame.mediaTime === mediaTime),
      ),
    } satisfies BufferedDetectionTimeline;

    const layer = createPixiMaskLayer({
      detectionTimeline,
      ImageSource,
      maskStyle: new BaseMaskStyle(),
      Sprite,
      Texture,
    });

    layer.createSprite({ height: 720, width: 1280 });
    layer.drawFrame(0);
    layer.drawFrame(0.04);
    layer.drawFrame(0.08);

    expect(detectionTimeline.getBufferedFrames).toHaveBeenCalledOnce();

    layer.destroy();
  });

  it("does not keep a stale mask visible while the active frame mask is still pending", async () => {
    vi.useFakeTimers();
    resetMocks();

    try {
      const { createPixiMaskLayer } =
        await import("./renderers/pixi-mask-layer");
      const { BufferImageSource, ImageSource, Sprite, Texture } =
        await import("pixi.js");
      const detectionFrames = Array.from({ length: 14 }, (_, index) => ({
        detections: [
          {
            mask: {
              counts: "021",
              encoding: DetectionMaskEncoding.CompressedRle,
              height: 2,
              width: 2,
            },
          },
        ],
        mediaTime: index * 0.04,
      }));
      const detectionTimeline = {
        destroy: vi.fn(),
        getBufferedFrames: vi.fn(() => detectionFrames),
        getState: vi.fn(() => ({
          bufferEndTime: 5,
          bufferStartTime: 0,
          detectionCount: detectionFrames.length,
          errorMessage: null,
          frameCount: detectionFrames.length,
          requestedEndTime: 5,
          requestedStartTime: 0,
          status: DetectionBufferStatus.Ready,
        })),
        prepare: vi.fn(),
        prefetch: vi.fn(),
        selectFrame: vi.fn((mediaTime: number) =>
          detectionFrames.find((frame) => frame.mediaTime === mediaTime),
        ),
      } satisfies BufferedDetectionTimeline;

      const layer = createPixiMaskLayer({
        BufferImageSource,
        detectionTimeline,
        ImageSource,
        maskStyle: new BaseMaskStyle(),
        Sprite,
        Texture,
      });

      const sprite = layer.createSprite({ height: 720, width: 1280 });
      layer.drawFrame(0);
      await vi.runOnlyPendingTimersAsync();
      layer.drawFrame(0);

      expect(sprite.visible).toBe(true);

      layer.drawFrame(0.04);

      expect(sprite.visible).toBe(false);

      layer.destroy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("updates artifact-stable mask opacity without rebuilding the mask texture", async () => {
    vi.useFakeTimers();
    resetMocks();

    try {
      const { createPixiMaskLayer } =
        await import("./renderers/pixi-mask-layer");
      const { BufferImageSource, ImageSource, Sprite, Texture } =
        await import("pixi.js");
      const detectionFrames = [
        {
          detections: [
            {
              mask: {
                counts: "021",
                encoding: DetectionMaskEncoding.CompressedRle,
                height: 2,
                width: 2,
              },
            },
          ],
          mediaTime: 0,
        },
      ];
      const detectionTimeline = {
        destroy: vi.fn(),
        getBufferedFrames: vi.fn(() => detectionFrames),
        getState: vi.fn(() => ({
          bufferEndTime: 5,
          bufferStartTime: 0,
          detectionCount: detectionFrames.length,
          errorMessage: null,
          frameCount: detectionFrames.length,
          requestedEndTime: 5,
          requestedStartTime: 0,
          status: DetectionBufferStatus.Ready,
        })),
        prepare: vi.fn(),
        prefetch: vi.fn(),
        selectFrame: vi.fn((mediaTime: number) =>
          detectionFrames.find((frame) => frame.mediaTime === mediaTime),
        ),
      } satisfies BufferedDetectionTimeline;

      const layer = createPixiMaskLayer({
        BufferImageSource,
        detectionTimeline,
        ImageSource,
        maskStyle: createArtifactStableMaskStyle(0.2),
        Sprite,
        Texture,
      });

      const sprite = layer.createSprite({ height: 720, width: 1280 });
      layer.drawFrame(0);
      await vi.runOnlyPendingTimersAsync();
      layer.drawFrame(0);

      expect(sprite.visible).toBe(true);
      expect(sprite.alpha).toBe(0.2);
      expect(pixiMock.textureOptions).toHaveLength(1);

      layer.setMaskStyle(createArtifactStableMaskStyle(0.8));

      expect(sprite.alpha).toBe(0.8);
      expect(sprite.visible).toBe(true);
      expect(pixiMock.textureOptions).toHaveLength(1);
      expect(pixiMock.textureDestroy).not.toHaveBeenCalled();

      layer.destroy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("renders ID-mask artifacts through the Pixi shader path", async () => {
    vi.useFakeTimers();
    resetMocks();

    try {
      const { createPixiMaskLayer } =
        await import("./renderers/pixi-mask-layer");
      const {
        BufferImageSource,
        Container,
        ImageSource,
        Mesh,
        MeshGeometry,
        Shader,
        Sprite,
        Texture,
        UniformGroup,
      } = await import("pixi.js");
      const detectionFrames = [
        {
          detections: [
            {
              mask: {
                counts: "021",
                encoding: DetectionMaskEncoding.CompressedRle,
                height: 2,
                width: 2,
              },
            },
          ],
          mediaTime: 0,
        },
      ];
      const detectionTimeline = {
        destroy: vi.fn(),
        getBufferedFrames: vi.fn(() => detectionFrames),
        getState: vi.fn(() => ({
          bufferEndTime: 5,
          bufferStartTime: 0,
          detectionCount: detectionFrames.length,
          errorMessage: null,
          frameCount: detectionFrames.length,
          requestedEndTime: 5,
          requestedStartTime: 0,
          status: DetectionBufferStatus.Ready,
        })),
        prepare: vi.fn(),
        prefetch: vi.fn(),
        selectFrame: vi.fn((mediaTime: number) =>
          detectionFrames.find((frame) => frame.mediaTime === mediaTime),
        ),
      } satisfies BufferedDetectionTimeline;

      const layer = createPixiMaskLayer({
        BufferImageSource,
        Container,
        detectionTimeline,
        ImageSource,
        maskStyle: new BaseMaskStyle(),
        Mesh,
        MeshGeometry,
        Shader,
        Sprite,
        Texture,
        UniformGroup,
      });

      layer.createSprite({ height: 720, width: 1280 });
      layer.drawFrame(0);
      await vi.runOnlyPendingTimersAsync();
      await vi.waitFor(() => {
        layer.drawFrame(0);
        expect(pixiMock.bufferImageSourceOptions).not.toHaveLength(0);
      });

      expect(pixiMock.shaderFrom).toHaveBeenCalledOnce();
      expect(
        (
          pixiMock.shaderFrom.mock.calls[0]?.[0] as
            { resources?: Record<string, unknown> } | undefined
        )?.resources?.uTexture,
      ).not.toBe(Texture.EMPTY.source);
      await vi.waitFor(() => {
        expect(pixiMock.meshInstances[0]?.visible).toBe(true);
      });
      expect(pixiMock.bufferImageSourceOptions).toContainEqual(
        expect.objectContaining({
          autoGenerateMipmaps: false,
          scaleMode: "nearest",
        }),
      );
      expect(pixiMock.spriteInstances[0]?.visible).toBe(false);

      const selectionCount = detectionTimeline.selectFrame.mock.calls.length;
      const activeIdMaskFrameTexture = layer.getActiveIdMaskFrameTexture(0);

      expect(activeIdMaskFrameTexture?.frame.key).toBe("time:0");
      expect(detectionTimeline.selectFrame).toHaveBeenCalledTimes(
        selectionCount,
      );

      pixiMock.shaderInstances[0]!.resources =
        null as unknown as (typeof pixiMock.shaderInstances)[number]["resources"];

      expect(() => layer.drawFrame(0)).not.toThrow();
      expect(pixiMock.shaderFrom).toHaveBeenCalledTimes(2);
      expect(pixiMock.meshInstances[0]?.visible).toBe(true);

      layer.destroy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("premultiplies ID-mask shader colors for Pixi blending", async () => {
    const fsModuleName = "node:fs/promises";
    const { readFile } = (await import(fsModuleName)) as {
      readFile(path: URL, encoding: "utf8"): Promise<string>;
    };
    const shaderSource = await readFile(
      new URL("./renderers/pixi-id-mask-shader.ts", import.meta.url),
      "utf8",
    );

    expect(shaderSource).toContain("vec4 premultiplyAlpha(vec4 color)");
    expect(shaderSource).toContain(
      "finalColor = premultiplyAlpha(readFill(centerId) * vColor);",
    );
    expect(shaderSource).toContain(
      "finalColor = premultiplyAlpha(readStroke(centerId) * vColor);",
    );
  });

  it("defaults partial box fill values", async () => {
    resetMocks();

    const renderer = await createRenderer(false, false, {
      boxStyle: new BaseBoxStyle({
        fill: {},
      }),
      detectionFrames: [
        {
          detections: [
            {
              rect: {
                height: 20,
                width: 10,
                x: 9,
                y: 15,
              },
            },
          ],
          mediaTime: 0,
        },
      ],
    });
    const boxGraphics = pixiMock.graphicsInstances[0];

    expect(boxGraphics.fill).toHaveBeenLastCalledWith({
      alpha: 1,
      color: 0x00ff66,
    });

    renderer.destroy();
  });

  it("passes detection indexes to box styles", async () => {
    resetMocks();

    const resolve = vi.fn<BoxStyle["resolve"]>(() => undefined);
    const detectionFrame = {
      detections: [
        { rect: { height: 20, width: 10, x: 9, y: 15 } },
        { rect: { height: 40, width: 30, x: 35, y: 30 } },
      ],
      mediaTime: 0,
    };

    const renderer = await createRenderer(false, false, {
      boxStyle: { resolve },
      detectionFrames: [detectionFrame],
    });

    expect(resolve).toHaveBeenCalledTimes(2);
    expect(resolve.mock.calls[0]?.[1]).toMatchObject({
      detectionIndex: 0,
      frame: {
        detections: expect.arrayContaining([
          expect.objectContaining(detectionFrame.detections[0]),
          expect.objectContaining(detectionFrame.detections[1]),
        ]),
        mediaTime: 0,
      },
      mediaTime: 0,
    });
    expect(resolve.mock.calls[1]?.[1]).toMatchObject({
      detectionIndex: 1,
      frame: {
        detections: expect.arrayContaining([
          expect.objectContaining(detectionFrame.detections[0]),
          expect.objectContaining(detectionFrame.detections[1]),
        ]),
        mediaTime: 0,
      },
      mediaTime: 0,
    });

    renderer.destroy();
  });

  it("presents the first sample and first detection frame again at a loop boundary", async () => {
    resetMocks();
    mediaMock.getDurationFromMetadata.mockResolvedValue(0.08);
    mediaMock.samples = [createMockSample(0, 0), createMockSample(0.04, 0)];

    const renderer = await createRenderer(false, true, {
      detectionFrames: [
        {
          detections: [{ rect: { height: 20, width: 10, x: 9, y: 15 } }],
          mediaTime: 0,
        },
        {
          detections: [{ rect: { height: 40, width: 30, x: 35, y: 30 } }],
          mediaTime: 0.04,
        },
      ],
    });

    mediaMock.getSample.mockClear();
    mediaMock.samplesCallStarts.length = 0;
    mediaMock.samplesCallOptions.length = 0;
    await renderer.play();
    flushAnimationFrame(40);
    await vi.waitFor(() => {
      expect(mediaMock.samples[1].draw).toHaveBeenCalledOnce();
    });
    expect(renderer.getState()).toMatchObject({
      activeDetectionCount: 1,
      activeDetectionFrameTime: 0.04,
      currentTime: 0.04,
      presentedFrames: 2,
    });

    flushAnimationFrame(80);
    await vi.waitFor(() => {
      expect(mediaMock.samples[0].draw).toHaveBeenCalledTimes(2);
    });

    expect(mediaMock.getSample).not.toHaveBeenCalled();
    expect(mediaMock.samplesCallStarts).toEqual([0, 0]);
    expect(mediaMock.samplesCallOptions).toEqual([
      { skipLiveWait: true },
      { skipLiveWait: true },
    ]);
    expect(renderer.getState()).toMatchObject({
      activeDetectionCount: 1,
      activeDetectionFrameTime: 0,
      currentTime: 0,
      presentedFrames: 3,
    });

    renderer.destroy();
  });

  it("does not redraw boxes or update detection diagnostics for duplicate samples", async () => {
    resetMocks();
    mediaMock.samples = [createMockSample(0, 0), createMockSample(0, 0)];

    const renderer = await createRenderer(false, false, {
      detectionFrames: [
        {
          detections: [{ rect: { height: 20, width: 10, x: 9, y: 15 } }],
          mediaTime: 0,
        },
        {
          detections: [{ rect: { height: 40, width: 30, x: 35, y: 30 } }],
          mediaTime: 0.04,
        },
      ],
    });
    const boxGraphics = pixiMock.graphicsInstances[0];
    const initialBoxRectCalls = boxGraphics.rect.mock.calls.length;
    const initialBoxClearCalls = boxGraphics.clear.mock.calls.length;

    mediaMock.getSample.mockClear();
    await renderer.play();
    flushAnimationFrame(40);
    await vi.waitFor(() => {
      expect(mediaMock.samples[0].close).toHaveBeenCalledTimes(2);
      expect(mediaMock.samples[1].close).toHaveBeenCalledOnce();
    });

    expect(mediaMock.getSample).not.toHaveBeenCalled();
    expect(boxGraphics.rect).toHaveBeenCalledTimes(initialBoxRectCalls);
    expect(boxGraphics.clear).toHaveBeenCalledTimes(initialBoxClearCalls);
    expect(renderer.getState()).toMatchObject({
      activeDetectionCount: 1,
      activeDetectionFrameTime: 0,
      currentTime: 0,
      presentedFrames: 1,
    });

    renderer.destroy();
  });

  it("does not redraw boxes when presented samples stay within the same active detection frame", async () => {
    resetMocks();
    mediaMock.samples = [
      createMockSample(0, 0),
      createMockSample(0.02, 0),
      createMockSample(0.04, 0),
      createMockSample(0.08, 0),
    ];

    const renderer = await createRenderer(false, false, {
      detectionFrames: [
        {
          detections: [{ rect: { height: 20, width: 10, x: 9, y: 15 } }],
          mediaTime: 0,
        },
        {
          detections: [{ rect: { height: 40, width: 30, x: 35, y: 30 } }],
          mediaTime: 0.08,
        },
      ],
    });
    const boxGraphics = pixiMock.graphicsInstances[0];

    expect(boxGraphics.clear).toHaveBeenCalledOnce();
    expect(boxGraphics.rect).toHaveBeenCalledOnce();
    expect(boxGraphics.stroke).toHaveBeenCalledOnce();

    await renderer.play();
    flushAnimationFrame(20);
    await vi.waitFor(() => {
      expect(mediaMock.samples[1].draw).toHaveBeenCalledOnce();
    });

    expect(boxGraphics.clear).toHaveBeenCalledOnce();
    expect(boxGraphics.rect).toHaveBeenCalledOnce();
    expect(boxGraphics.stroke).toHaveBeenCalledOnce();
    expect(renderer.getState()).toMatchObject({
      activeDetectionCount: 1,
      activeDetectionFrameTime: 0,
      currentTime: 0.02,
      presentedFrames: 2,
    });

    flushAnimationFrame(40);
    await vi.waitFor(() => {
      expect(mediaMock.samples[2].draw).toHaveBeenCalledOnce();
    });

    expect(boxGraphics.clear).toHaveBeenCalledOnce();
    expect(boxGraphics.rect).toHaveBeenCalledOnce();
    expect(boxGraphics.stroke).toHaveBeenCalledOnce();
    expect(renderer.getState()).toMatchObject({
      activeDetectionCount: 1,
      activeDetectionFrameTime: 0,
      currentTime: 0.04,
      presentedFrames: 3,
    });

    flushAnimationFrame(80);
    await vi.waitFor(() => {
      expect(mediaMock.samples[3].draw).toHaveBeenCalledOnce();
    });

    expect(boxGraphics.clear).toHaveBeenCalledTimes(2);
    expect(boxGraphics.rect).toHaveBeenCalledTimes(2);
    expect(boxGraphics.stroke).toHaveBeenCalledTimes(2);
    expect(boxGraphics.rect).toHaveBeenLastCalledWith(20, 10, 30, 40);
    expect(renderer.getState()).toMatchObject({
      activeDetectionCount: 1,
      activeDetectionFrameTime: 0.08,
      currentTime: 0.08,
      presentedFrames: 4,
    });

    renderer.destroy();
  });

  it("redraws boxes when a versioned source replaces a frame at the same timeline position", async () => {
    resetMocks();
    mediaMock.samples = [createMockSample(0, 0)];
    let version = 1;
    let activeFrame = {
      detections: [{ rect: { height: 20, width: 10, x: 9, y: 15 } }],
      mediaTime: 0,
    };
    const detectionSource = {
      getVersion: () => version,
      loadFrames: vi.fn(async () => [activeFrame]),
    };
    const renderer = await createRenderer(false, false, { detectionSource });
    const boxGraphics = pixiMock.graphicsInstances[0];

    expect(boxGraphics.rect).toHaveBeenCalledOnce();
    expect(boxGraphics.rect).toHaveBeenLastCalledWith(4, 5, 10, 20);

    activeFrame = {
      detections: [{ rect: { height: 40, width: 30, x: 35, y: 30 } }],
      mediaTime: 0,
    };
    version += 1;
    await renderer.seek(0);

    expect(detectionSource.loadFrames).toHaveBeenCalledTimes(2);
    expect(boxGraphics.clear).toHaveBeenCalledTimes(2);
    expect(boxGraphics.rect).toHaveBeenCalledTimes(2);
    expect(boxGraphics.rect).toHaveBeenLastCalledWith(20, 10, 30, 40);

    renderer.destroy();
  });

  it("updates box style at runtime and redraws the same active detection frame", async () => {
    resetMocks();
    mediaMock.samples = [createMockSample(0, 0), createMockSample(0.02, 0)];

    const renderer = await createRenderer(false, false, {
      boxStyle: new BaseBoxStyle({
        stroke: {
          alpha: 0.5,
          color: 0x38bdf8,
          width: 4,
        },
      }),
      detectionFrames: [
        {
          detections: [{ rect: { height: 20, width: 10, x: 9, y: 15 } }],
          mediaTime: 0,
        },
      ],
    });
    const boxGraphics = pixiMock.graphicsInstances[0];

    expect(boxGraphics.stroke).toHaveBeenLastCalledWith({
      alpha: 0.5,
      color: 0x38bdf8,
      width: 8,
    });

    renderer.setPresentation({
      boxStyle: new BaseBoxStyle({
        stroke: {
          alpha: 0.8,
          color: 0xff00ff,
          width: 7,
        },
      }),
    });

    expect(mediaMock.samples[1].draw).not.toHaveBeenCalled();
    expect(boxGraphics.clear).toHaveBeenCalledTimes(2);
    expect(boxGraphics.rect).toHaveBeenCalledTimes(2);
    expect(boxGraphics.stroke).toHaveBeenLastCalledWith({
      alpha: 0.8,
      color: 0xff00ff,
      width: 14,
    });
    expect(renderer.getState()).toMatchObject({
      activeDetectionCount: 1,
      activeDetectionFrameTime: 0,
      currentTime: 0,
      presentedFrames: 1,
    });

    await renderer.play();
    flushAnimationFrame(20);
    await vi.waitFor(() => {
      expect(mediaMock.samples[1].draw).toHaveBeenCalledOnce();
    });

    expect(boxGraphics.clear).toHaveBeenCalledTimes(2);
    expect(boxGraphics.rect).toHaveBeenCalledTimes(2);
    expect(boxGraphics.stroke).toHaveBeenLastCalledWith({
      alpha: 0.8,
      color: 0xff00ff,
      width: 14,
    });
    expect(renderer.getState()).toMatchObject({
      activeDetectionCount: 1,
      activeDetectionFrameTime: 0,
      currentTime: 0.02,
      presentedFrames: 2,
    });

    renderer.destroy();
  });

  it("disables boxes at runtime and reports no presented detections", async () => {
    resetMocks();
    mediaMock.samples = [createMockSample(0, 0), createMockSample(0.02, 0)];

    const renderer = await createRenderer(false, false, {
      detectionFrames: [
        {
          detections: [{ rect: { height: 20, width: 10, x: 9, y: 15 } }],
          mediaTime: 0,
        },
      ],
    });
    const boxGraphics = pixiMock.graphicsInstances[0];

    expect(boxGraphics.rect).toHaveBeenCalledOnce();

    renderer.setPresentation({ boxStyle: null });

    expect(mediaMock.samples[1].draw).not.toHaveBeenCalled();
    expect(boxGraphics.clear).toHaveBeenCalledTimes(2);
    expect(boxGraphics.rect).toHaveBeenCalledOnce();
    expect(boxGraphics.stroke).toHaveBeenCalledOnce();
    expect(renderer.getState()).toMatchObject({
      activeDetectionCount: 0,
      activeDetectionFrameTime: 0,
      currentTime: 0,
      presentedFrames: 1,
    });

    await renderer.play();
    flushAnimationFrame(20);
    await vi.waitFor(() => {
      expect(mediaMock.samples[1].draw).toHaveBeenCalledOnce();
    });

    expect(boxGraphics.clear).toHaveBeenCalledTimes(2);
    expect(boxGraphics.rect).toHaveBeenCalledOnce();
    expect(boxGraphics.stroke).toHaveBeenCalledOnce();
    expect(renderer.getState()).toMatchObject({
      activeDetectionCount: 0,
      activeDetectionFrameTime: 0,
      currentTime: 0.02,
      presentedFrames: 2,
    });

    renderer.destroy();
  });

  it("updates render quality at runtime without rebuilding the Pixi app", async () => {
    resetMocks();
    mediaMock.samples = [createMockSample(0, 0)];

    const renderer = await createRenderer(false, false);

    expect(pixiMock.appInit).toHaveBeenCalledOnce();
    pixiMock.rendererResize.mockClear();

    renderer.setRenderQuality({ maxDevicePixelRatio: 0.5 });

    expect(pixiMock.appInit).toHaveBeenCalledOnce();
    expect(pixiMock.rendererResize).toHaveBeenCalledWith(640, 360, 0.5);

    renderer.destroy();
  });

  it("stops the canvas at the picture so the letterbox margin is not in it", async () => {
    resetMocks();
    mediaMock.samples = [createMockSample(0, 0)];

    const renderer = await createRenderer(false, false, {
      container: {
        appendChild: vi.fn(),
        clientHeight: 480,
        clientWidth: 640,
      } as unknown as HTMLElement,
    });

    // 1280x720 contained in 640x480 leaves a 60px band above and below.
    expect(pixiMock.rendererResize).toHaveBeenLastCalledWith(640, 360, 1);
    expect(pixiMock.canvasInstances.at(-1)?.style).toMatchObject({
      left: "0px",
      top: "60px",
    });

    renderer.destroy();
  });

  it("keeps the canvas on the picture when the viewport is zoomed", async () => {
    resetMocks();
    mediaMock.samples = [createMockSample(0, 0)];

    const renderer = await createRenderer(false, false, {
      container: {
        appendChild: vi.fn(),
        clientHeight: 480,
        clientWidth: 640,
      } as unknown as HTMLElement,
    });

    // A pan moves the picture without filling the container, so the letterbox
    // band it leaves must stay outside the canvas.
    renderer.setViewportTransform({ scale: 1, x: 0, y: 40 });

    const [, pannedHeight] = pixiMock.rendererResize.mock.lastCall ?? [];
    expect(pannedHeight).toBeLessThan(480);

    renderer.destroy();
  });

  it("updates mask style at runtime and invalidates cached mask textures", async () => {
    resetMocks();
    mediaMock.samples = [createMockSample(0, 0), createMockSample(0.02, 0)];

    const firstResolve = vi.fn<MaskStyle["resolve"]>((detection) =>
      detection.mask
        ? {
            alpha: 0.25,
            color: 0xff0000,
            mask: detection.mask,
          }
        : undefined,
    );
    const secondResolve = vi.fn<MaskStyle["resolve"]>((detection) =>
      detection.mask
        ? {
            alpha: 0.75,
            color: 0x0000ff,
            mask: detection.mask,
          }
        : undefined,
    );
    const renderer = await createRenderer(false, false, {
      detectionFrames: [
        {
          detections: [
            {
              mask: {
                counts: "021",
                encoding: DetectionMaskEncoding.CompressedRle,
                height: 2,
                width: 2,
              },
            },
          ],
          mediaTime: 0,
        },
      ],
      maskStyle: { resolve: firstResolve },
    });

    await vi.waitFor(() => {
      expect(pixiMock.textureOptions).toHaveLength(2);
    });

    const { annotationRenderers } = await import("./index");

    renderer.setPresentation({
      renderers: [
        annotationRenderers.mask({ style: { resolve: secondResolve } }),
      ],
    });

    expect(pixiMock.textureDestroy).toHaveBeenCalledWith(true);
    await vi.waitFor(() => {
      expect(pixiMock.textureOptions).toHaveLength(3);
    });
    expect(secondResolve).toHaveBeenCalledWith(
      expect.objectContaining({ mask: expect.any(Object) }),
      expect.objectContaining({
        detectionIndex: 0,
        mediaTime: 0,
      }),
    );

    await renderer.play();
    flushAnimationFrame(20);
    await vi.waitFor(() => {
      expect(mediaMock.samples[1].draw).toHaveBeenCalledOnce();
      expect(pixiMock.textureOptions).toHaveLength(3);
    });

    expect(firstResolve).toHaveBeenCalled();
    expect(pixiMock.spriteInstances[1]?.visible).toBe(false);
    expect(pixiMock.meshInstances[0]?.visible).toBe(true);

    renderer.destroy();
  });

  it("disables masks at runtime and clears cached mask textures", async () => {
    resetMocks();
    mediaMock.samples = [createMockSample(0, 0), createMockSample(0.02, 0)];

    const renderer = await createRenderer(false, false, {
      detectionFrames: [
        {
          detections: [
            {
              mask: {
                counts: "021",
                encoding: DetectionMaskEncoding.CompressedRle,
                height: 2,
                width: 2,
              },
            },
          ],
          mediaTime: 0,
        },
      ],
      maskStyle: new BaseMaskStyle(),
    });

    await vi.waitFor(() => {
      expect(pixiMock.textureOptions).toHaveLength(2);
      expect(pixiMock.meshInstances[0]?.visible).toBe(true);
    });

    renderer.setPresentation({ maskStyle: null });

    expect(mediaMock.samples[1].draw).not.toHaveBeenCalled();
    expect(pixiMock.textureDestroy).toHaveBeenCalledWith(true);
    expect(pixiMock.textureOptions).toHaveLength(2);
    expect(pixiMock.spriteInstances[1]?.visible).toBe(false);
    expect(pixiMock.meshInstances[0]?.visible).toBe(false);

    await renderer.play();
    flushAnimationFrame(20);
    await vi.waitFor(() => {
      expect(mediaMock.samples[1].draw).toHaveBeenCalledOnce();
    });

    expect(pixiMock.textureDestroy).toHaveBeenCalledWith(true);
    expect(pixiMock.textureOptions).toHaveLength(2);
    expect(pixiMock.spriteInstances[1]?.visible).toBe(false);
    expect(pixiMock.meshInstances[0]?.visible).toBe(false);

    renderer.destroy();
  });

  it("enables masks at runtime without recreating the Pixi scene", async () => {
    resetMocks();
    mediaMock.samples = [createMockSample(0, 0), createMockSample(0.02, 0)];

    const renderer = await createRenderer(false, false, {
      detectionFrames: [
        {
          detections: [
            {
              mask: {
                counts: "021",
                encoding: DetectionMaskEncoding.CompressedRle,
                height: 2,
                width: 2,
              },
            },
          ],
          mediaTime: 0,
        },
      ],
      maskStyle: null,
    });
    const scene = pixiMock.containerInstances[0];
    const boxGraphics = pixiMock.graphicsInstances[0];

    expect(pixiMock.spriteInstances).toHaveLength(1);
    expect(scene?.children).toEqual(
      expect.arrayContaining([pixiMock.spriteInstances[0], boxGraphics]),
    );
    const initialSpriteCount = pixiMock.spriteInstances.length;

    renderer.setPresentation({ maskStyle: new BaseMaskStyle() });

    const maskContainer = pixiMock.containerInstances.find((container) =>
      container.children.some((child) =>
        pixiMock.spriteInstances
          .slice(initialSpriteCount)
          .includes(child as (typeof pixiMock.spriteInstances)[number]),
      ),
    );

    expect(pixiMock.spriteInstances.length).toBeGreaterThan(initialSpriteCount);
    expect(maskContainer?.children).toContain(pixiMock.meshInstances[0]);
    expect(pixiMock.appInit).toHaveBeenCalledOnce();

    await vi.waitFor(() => {
      expect(pixiMock.textureOptions).toHaveLength(2);
    });

    const mediaSprite = pixiMock.spriteInstances.find(
      (sprite) => sprite.texture !== undefined,
    );

    expect(mediaMock.samples[1].draw).not.toHaveBeenCalled();
    expect(mediaSprite).toMatchObject({
      height: 720,
      texture: expect.any(Object),
      visible: true,
      width: 1280,
    });

    await renderer.play();
    flushAnimationFrame(20);
    await vi.waitFor(() => {
      expect(mediaMock.samples[1].draw).toHaveBeenCalledOnce();
      expect(pixiMock.textureOptions).toHaveLength(2);
    });

    expect(mediaSprite).toMatchObject({
      height: 720,
      texture: expect.any(Object),
      visible: true,
      width: 1280,
    });

    renderer.destroy();
  });

  it("ignores presentation updates after destroy", async () => {
    resetMocks();

    const renderer = await createRenderer(false, false);

    renderer.destroy();

    expect(() =>
      renderer.setPresentation({
        boxStyle: null,
        maskStyle: new BaseMaskStyle(),
      }),
    ).not.toThrow();
    expect(pixiMock.appInit).toHaveBeenCalledOnce();
  });

  it("does not overlap prefetch reads while a sample iterator read is in flight", async () => {
    resetMocks();

    const renderer = await createRenderer(false, false);
    const deferred = createDeferred<MockVideoSample>();
    let iteratorNextCount = 0;
    let pendingReadCount = 0;

    mediaMock.getSample.mockClear();
    mediaMock.samplesImplementation = () =>
      ({
        async next() {
          pendingReadCount += 1;
          iteratorNextCount += 1;

          if (iteratorNextCount > 1) {
            return { done: true as const, value: undefined };
          }

          const value = await deferred.promise;

          return { done: false as const, value };
        },
        async return() {
          await mediaMock.iteratorReturn();
          return { done: true as const, value: undefined };
        },
        async throw(error?: unknown) {
          throw error;
        },
        [Symbol.asyncIterator]() {
          return this;
        },
      }) as AsyncGenerator<MockVideoSample, void, unknown>;

    await renderer.play();
    await vi.waitFor(() => {
      expect(pendingReadCount).toBe(1);
    });
    flushAnimationFrame(40);

    expect(mediaMock.getSample).not.toHaveBeenCalled();
    expect(pendingReadCount).toBe(1);
    expect(domMock.rafCallbacks).toHaveLength(0);

    deferred.resolve(mediaMock.samples[1]);
    await vi.waitFor(() => {
      expect(mediaMock.samples[1].draw).toHaveBeenCalledOnce();
      expect(domMock.rafCallbacks).toHaveLength(1);
    });

    renderer.destroy();
  });

  it("pause prevents late async samples from drawing", async () => {
    resetMocks();

    const renderer = await createRenderer(false, false);
    const deferred = createDeferred<MockVideoSample>();
    let iteratorNextCount = 0;
    let pendingReadCount = 0;

    mediaMock.getSample.mockClear();
    mediaMock.samplesImplementation = () =>
      ({
        async next() {
          pendingReadCount += 1;
          iteratorNextCount += 1;

          if (iteratorNextCount > 1) {
            return { done: true as const, value: undefined };
          }

          const value = await deferred.promise;

          return { done: false as const, value };
        },
        async return() {
          await mediaMock.iteratorReturn();
          return { done: true as const, value: undefined };
        },
        async throw(error?: unknown) {
          throw error;
        },
        [Symbol.asyncIterator]() {
          return this;
        },
      }) as AsyncGenerator<MockVideoSample, void, unknown>;

    await renderer.play();
    await vi.waitFor(() => {
      expect(pendingReadCount).toBe(1);
    });
    renderer.pause();
    deferred.resolve(mediaMock.samples[1]);

    await vi.waitFor(() => {
      expect(mediaMock.samples[1].close).toHaveBeenCalledOnce();
    });
    expect(mediaMock.getSample).not.toHaveBeenCalled();
    expect(mediaMock.samples[1].draw).not.toHaveBeenCalled();
    expect(renderer.getState().playbackState).toBe(
      MediaRendererPlaybackState.Paused,
    );

    renderer.destroy();
  });

  it("destroy prevents late async samples from drawing", async () => {
    resetMocks();

    const renderer = await createRenderer(false, false);
    const deferred = createDeferred<MockVideoSample>();
    let iteratorNextCount = 0;
    let pendingReadCount = 0;

    mediaMock.getSample.mockClear();
    mediaMock.samplesImplementation = () =>
      ({
        async next() {
          pendingReadCount += 1;
          iteratorNextCount += 1;

          if (iteratorNextCount > 1) {
            return { done: true as const, value: undefined };
          }

          const value = await deferred.promise;

          return { done: false as const, value };
        },
        async return() {
          await mediaMock.iteratorReturn();
          return { done: true as const, value: undefined };
        },
        async throw(error?: unknown) {
          throw error;
        },
        [Symbol.asyncIterator]() {
          return this;
        },
      }) as AsyncGenerator<MockVideoSample, void, unknown>;

    await renderer.play();
    await vi.waitFor(() => {
      expect(pendingReadCount).toBe(1);
    });
    renderer.destroy();
    deferred.resolve(mediaMock.samples[1]);

    await vi.waitFor(() => {
      expect(mediaMock.samples[1].close).toHaveBeenCalledOnce();
    });
    expect(mediaMock.getSample).not.toHaveBeenCalled();
    expect(mediaMock.samples[1].draw).not.toHaveBeenCalled();
    expect(renderer.getState().playbackState).toBe(
      MediaRendererPlaybackState.Destroyed,
    );
  });

  it("cleans up scheduled frames, media input, and Pixi on destroy", async () => {
    resetMocks();

    const renderer = await createRenderer(false);
    await renderer.play();
    renderer.destroy();

    expect(domMock.cancelAnimationFrame).toHaveBeenCalled();
    expect(mediaMock.dispose).toHaveBeenCalledOnce();
    expect(pixiMock.appDestroy).toHaveBeenCalledOnce();
    expect(renderer.getState().playbackState).toBe(
      MediaRendererPlaybackState.Destroyed,
    );
  });

  it("puts the renderer in error state when Mediabunny decode setup fails", async () => {
    resetMocks();
    mediaMock.getPrimaryVideoTrack.mockRejectedValue(
      new Error("decode failed"),
    );

    const renderer = await createRenderer(false);

    expect(renderer.getState().playbackState).toBe(
      MediaRendererPlaybackState.Error,
    );
    expect(renderer.getState().source).toMatchObject({
      errorMessage: "decode failed",
      status: MediaSourceStatus.Error,
    });
    expect(pixiMock.stageAddChild).not.toHaveBeenCalled();

    renderer.destroy();
  });

  it("reports a helpful error when both detectionFrames and detectionSource are supplied", async () => {
    resetMocks();

    const renderer = await createRenderer(false, false, {
      detectionFrames: [],
      detectionSource: {
        loadFrames: vi.fn(async () => []),
      },
    });

    expect(renderer.getState().playbackState).toBe(
      MediaRendererPlaybackState.Error,
    );
    expect(renderer.getState().source).toMatchObject({
      errorMessage:
        "Provide either detectionFrames or detectionSource, not both.",
      status: MediaSourceStatus.Error,
    });
    expect(pixiMock.stageAddChild).not.toHaveBeenCalled();

    renderer.destroy();
  });
});

function createIdleEditingState(): AnnotationEditingState {
  return {
    activeDetectionId: null,
    activeHandleId: null,
    kind: AnnotationGestureStateKind.Idle,
    pointerId: null,
    preview: null,
  };
}

function createEditingEngineHarness() {
  let fastTranslate:
    ((id: string | number, dx: number, dy: number) => void) | undefined;
  let stateListener: ((state: AnnotationEditingState) => void) | undefined;
  const engine: AnnotationEditingEngine = {
    beginHandleDrag: vi.fn(),
    cancel: vi.fn(),
    deleteVertex: vi.fn(() => null),
    getState: createIdleEditingState,
    hasCreationTool: vi.fn(() => false),
    keyDown: vi.fn(),
    pointerDown: vi.fn(),
    pointerMove: vi.fn(),
    pointerUp: vi.fn(),
    setCreationTool: vi.fn(),
    subscribe: vi.fn((listener) => {
      stateListener = listener;
      return () => undefined;
    }),
    subscribeFastTranslate: vi.fn((listener) => {
      fastTranslate = listener;
      return () => undefined;
    }),
  };

  return {
    emitState(state: AnnotationEditingState) {
      stateListener?.(state);
    },
    engine,
    get fastTranslate() {
      return fastTranslate;
    },
  };
}

function createArtifactStableMaskStyle(
  opacity: number,
): MaskStyle & { readonly artifactKey: string; readonly opacity: number } {
  return {
    artifactKey: "stable-mask-artifact",
    opacity,
    resolve(detection) {
      if (!detection.mask) {
        return undefined;
      }

      return {
        alpha: 1,
        color: 0x00ff66,
        mask: detection.mask,
      };
    },
  };
}
