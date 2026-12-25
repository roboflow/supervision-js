import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, URL } from "node:url";
import test from "node:test";

import {
  readStaticImportGraph,
  staticImportSpecifiers,
} from "./lib/static-import-graph.mjs";

const webDistDir = fileURLToPath(
  new URL("../packages/web/dist/", import.meta.url),
);

const expectedWebRuntimeExports = [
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
];

const expectedVideoEngineRuntimeExports = [
  "DIAGNOSTICS",
  "FrameTimeline",
  "PLAYBACK_RATE",
  "PlaybackStatus",
  "SourceKind",
  "TRACE_RING_BOUNDS",
  "WebVideoEngine",
  "WebVideoEngineError",
  "WebVideoEngineErrorCode",
  "cappedResolution",
  "createWebVideoEngineMediaRendererSource",
  "displayBoxResolution",
  "nativeResolution",
  "openWebVideoEngineMediaSource",
  "viewportResolution",
];

const expectedCoreRuntimeExports = [
  "BaseBoxStyle",
  "BaseBoxCornerStyle",
  "BaseFocusStyle",
  "BaseInteractionStyle",
  "BaseLabelStyle",
  "BaseMarkerStyle",
  "BaseMaskStyle",
  "BasePercentageBarStyle",
  "BaseVertexLabelStyle",
  "BoxShape",
  "BoxStrokeAlignment",
  "DEFAULT_DETECTION_CLASS_STYLES",
  "DEFAULT_DETECTION_COLOR_SEQUENCE",
  "DetectionBufferStatus",
  "DetectionFrameRetentionMode",
  "DetectionFrameSelectionMode",
  "DetectionInteractionState",
  "DetectionMaskEncoding",
  "DetectionPickTarget",
  "FocusTargetMode",
  "LabelPlacement",
  "MaskRenderMode",
  "MarkerShape",
  "MarkerSizeSpace",
  "MediaInteractionMode",
  "MediaRendererFit",
  "MediaRendererPlaybackState",
  "MediaSessionActivityKind",
  "MediaSessionActivityStatus",
  "MediaSessionMode",
  "MediaSessionStatus",
  "MediaSourceStatus",
  "PercentageBarPlacement",
  "PlaybackGateReach",
  "RegionRendererComposeMode",
  "RegionRendererCoverageKind",
  "RegionRendererRegionKind",
  "RegionRendererSizeSpace",
  "RegionRendererSourceKind",
  "SUPERVISION_ROBOFLOW_COLOR",
  "TrackingGeometry",
  "annotationRendererKinds",
  "annotationRenderers",
  "MAX_ID_MASK_PALETTE_ENTRIES",
  "MAX_ID_MASK_STROKE_WIDTH",
  "createArrayDetectionFrameSource",
  "createBufferedDetectionTimeline",
  "createByteTrackTracker",
  "createCBIoUTracker",
  "createColdDetectionFrameSource",
  "createCompositeDetectionFrameSource",
  "createDefaultAnnotationPresentation",
  "createIdMaskFrame",
  "createMemoryColdDetectionFrameStore",
  "createOCSortTracker",
  "createProjectedDetectionFrameSource",
  "createSortTracker",
  "createWritableDetectionFrameSource",
  "detectionPostProcessors",
  "normalizeDetectionClassName",
  "pickDetectionAtPoint",
  "projectDetectionFrameForTracking",
  "resolveDetectionClassColorStyle",
];

const expectedReactNativeRuntimeExports = [
  "BaseBoxStyle",
  "BaseKeypointStyle",
  "BaseLabelStyle",
  "BaseMaskStyle",
  "BasePolygonStyle",
  "BasePolylineStyle",
  "BoxShape",
  "BoxStrokeAlignment",
  "DEFAULT_DETECTION_CLASS_STYLES",
  "DEFAULT_DETECTION_COLOR_SEQUENCE",
  "DEFAULT_REACT_NATIVE_ID_MASK_EDGE_SMOOTHING",
  "DetectionMaskEncoding",
  "KeypointMarkerShape",
  "LabelPlacement",
  "MAX_ID_MASK_PALETTE_ENTRIES",
  "MAX_ID_MASK_STROKE_WIDTH",
  "MaskRenderMode",
  "MediaSessionActivityKind",
  "MediaSessionActivityStatus",
  "MediaSessionError",
  "MediaSessionMode",
  "MediaSessionStatus",
  "REACT_NATIVE_FILE_SESSION_DEFAULTS",
  "REACT_NATIVE_ID_MASK_SHADER_SOURCE",
  "REACT_NATIVE_LIVE_ID_MASK_DEFAULTS",
  "REACT_NATIVE_LIVE_ID_MASK_NATIVE_BUILDER_NAME",
  "REACT_NATIVE_LIVE_SESSION_DEFAULTS",
  "REACT_NATIVE_VIDEO_FRAME_SOURCE_NAME",
  "RegionRendererComposeMode",
  "RegionRendererRegionKind",
  "RegionRendererSourceKind",
  "SUPERVISION_ROBOFLOW_COLOR",
  "annotationRendererKinds",
  "annotationRenderers",
  "createEmptyReactNativeLiveIdMaskUniforms",
  "createReactNativeAnnotationGestureAdapter",
  "createReactNativeIdMaskFrame",
  "createReactNativeLiveIdMaskArtifact",
  "createReactNativeLiveIdMaskArtifactAuto",
  "createReactNativeLiveIdMaskArtifactWithNativeBuilder",
  "createReactNativePreparedFramePacket",
  "createReactNativeVideoFrameSource",
  "decodeCompressedRleMask",
  "getReactNativeVideoFilePlatformAvailability",
  "isReactNativeLiveIdMaskNativeBuilderAvailable",
  "loadReactNativeLiveIdMaskNativeBuilder",
  "normalizeDetectionClassName",
  "pickDetectionAtPoint",
  "pickReactNativeDetectionAtPoint",
  "resolveAnnotationRendererPresentation",
  "resolveDetectionClassColorStyle",
  "resolveReactNativeFrameLayout",
  "resolveReactNativeFramePresentation",
  "resolveReactNativeIdMaskUniforms",
  "resolveReactNativeLabelLayout",
  "resolveReactNativeLiveIdMaskArtifactSize",
  "resolveReactNativeLiveIdMaskUniforms",
];

test("browser package manifest is ready for public npm publishing", () => {
  const manifest = JSON.parse(
    readFileSync(
      new URL("../packages/web/package.json", import.meta.url),
      "utf8",
    ),
  );

  assert.equal(manifest.name, "supervision");
  assert.match(manifest.version, /^(?!0\.0\.0$)\d+\.\d+\.\d+(?:-.+)?$/);
  assert.notEqual(manifest.private, true);
  assert.equal(manifest.publishConfig?.access, "public");
  assert.equal(manifest.dependencies?.react, undefined);
  assert.equal(manifest.dependencies?.["react-dom"], undefined);
  assert.equal(manifest.peerDependencies?.react, undefined);
  assert.equal(manifest.peerDependencies?.["react-dom"], undefined);
});

test("built core package imports without browser APIs", async () => {
  const entrypoint = await import("../packages/core/dist/index.js");

  for (const exportName of expectedCoreRuntimeExports) {
    assert.ok(exportName in entrypoint, `Expected core export ${exportName}`);
  }

  assert.equal(
    typeof entrypoint.createMemoryColdDetectionFrameStore,
    "function",
  );
  assert.equal(typeof entrypoint.BaseBoxStyle, "function");
  assert.equal(typeof entrypoint.annotationRenderers.box, "function");
  assert.equal(typeof entrypoint.createIdMaskFrame, "function");
  assert.equal(entrypoint.MAX_ID_MASK_PALETTE_ENTRIES, 80);
  assert.equal(entrypoint.DetectionMaskEncoding.CompressedRle, "compressedRle");
  assert.equal(entrypoint.MediaInteractionMode.PausedOnly, "pausedOnly");
});

test("built package entrypoint exposes the public runtime API", async () => {
  const entrypoint = await import("../packages/web/dist/index.js");

  assert.deepEqual(Object.keys(entrypoint).sort(), expectedWebRuntimeExports);
  assert.equal(typeof entrypoint.createMediaSession, "function");
  assert.equal(typeof entrypoint.createMediaRenderer, "function");
  assert.equal(typeof entrypoint.createMediaStreamRendererSource, "function");
  assert.equal(typeof entrypoint.probeMedia, "function");
  assert.equal(typeof entrypoint.prepareMedia, "function");
  assert.equal(typeof entrypoint.prepareMediaProgressively, "function");
  assert.equal(typeof entrypoint.BaseBoxStyle, "function");
  assert.equal(typeof entrypoint.BaseFocusStyle, "function");
  assert.equal(typeof entrypoint.BaseInteractionStyle, "function");
  assert.equal(typeof entrypoint.BaseMaskStyle, "function");
  assert.equal(typeof entrypoint.BaseLabelStyle, "function");
  assert.equal(typeof entrypoint.annotationRenderers.mask, "function");
  assert.equal(entrypoint.MediaSessionStatus.Ready, "ready");
  assert.equal(entrypoint.MediaRendererFit.Contain, "contain");
  assert.equal(entrypoint.DetectionTimelineOrigin.MediaStart, "mediaStart");
});

test("built editing entrypoint exposes advanced host-owned editing APIs", async () => {
  const editing = await import("../packages/web/dist/editing.js");

  assert.equal(typeof editing.createAnnotationEditingEngine, "function");
  assert.equal(typeof editing.createEditableAnnotationFrameSession, "function");
  assert.equal(typeof editing.createMaskBrushEditor, "function");
  assert.equal(editing.AnnotationGeometryKind.OrientedBox, "orientedBox");
  assert.equal(editing.AnnotationHandleKind.Rotate, "rotate");
  const oriented = editing.createOrientedBoxGeometry(
    { x: 20, y: 30, width: 40, height: 10 },
    Math.PI,
  );
  const rectangle = editing.getOrientedRectangleGeometry(oriented);
  assert.ok(Math.abs(rectangle.rotation - Math.PI) < 1e-8);
  assert.equal(
    editing.getAnnotationHandles({ orientedBox: oriented }).length,
    9,
  );
});

test("built heatmap path retains Pixi prepare registration", () => {
  const entrypoint = readFileSync(
    new URL("../packages/web/dist/index.js", import.meta.url),
    "utf8",
  );

  assert.match(entrypoint, /extensions\.add\(PrepareSystem\)/);
  assert.match(entrypoint, /renderer\.prepare\.upload\(texture\)/);
});

test("the render-preparation worker decodes depth PNGs, embedded or deployed", () => {
  const worker = readFileSync(
    new URL("../packages/web/dist/mask-preparation.worker.js", import.meta.url),
    "utf8",
  );
  const entrypoint = readFileSync(
    new URL("../packages/web/dist/index.js", import.meta.url),
    "utf8",
  );

  assert.match(worker, /depth-decode/);
  assert.match(worker, /DecompressionStream/);
  // The Blob-worker default runs the copy embedded in the entry.
  assert.match(entrypoint, /depth-decode-complete/);
  // Decoded depth preview frames are copied in the same worker.
  assert.match(worker, /depth-preview-luma/);
  assert.match(entrypoint, /depth-preview-luma-complete/);
});

test("the depth preview decoder loads with Mediabunny only when a preview opens", () => {
  const entrypoint = readFileSync(
    new URL("../packages/web/dist/index.js", import.meta.url),
    "utf8",
  );
  const chunks = readdirSync(
    new URL("../packages/web/dist/", import.meta.url),
  ).filter((name) => /^depth-preview-(track|probe)-.+\.js$/.test(name));

  assert.ok(
    chunks.some((name) => name.startsWith("depth-preview-track-")),
    "the preview decoder is a chunk of its own",
  );
  assert.doesNotMatch(entrypoint, /^import[^;]*["']mediabunny["']/m);
  for (const chunk of chunks) {
    const code = readFileSync(
      new URL(`../packages/web/dist/${chunk}`, import.meta.url),
      "utf8",
    );

    assert.doesNotMatch(code, /^import[^;]*["']mediabunny["']/m, chunk);
    if (chunk.startsWith("depth-preview-track-")) {
      assert.match(code, /import\(["']mediabunny["']\)/, chunk);
    }
  }
});

test("the package that ships the depth colour tables carries their notices", () => {
  const core = readFileSync(
    new URL("../packages/core/dist/index.js", import.meta.url),
    "utf8",
  );

  // Turbo's first entry and Cividis's notice are in the shipped JavaScript.
  assert.match(core, /30123b/);
  assert.match(core, /Battelle Memorial Institute/);

  const manifest = JSON.parse(
    readFileSync(
      new URL("../packages/core/package.json", import.meta.url),
      "utf8",
    ),
  );
  const notices = readFileSync(
    new URL("../packages/core/THIRD_PARTY_NOTICES.md", import.meta.url),
    "utf8",
  );

  assert.ok(
    manifest.files.includes("THIRD_PARTY_NOTICES.md"),
    `${manifest.name} must publish THIRD_PARTY_NOTICES.md`,
  );
  assert.match(notices, /Copyright 2019 Google LLC/);
  assert.match(notices, /Apache License\s+Version 2\.0, January 2004/);
  assert.match(notices, /Copyright \(c\) 2017, Battelle Memorial Institute/);
});

test("public browser declarations do not leak Pixi implementation types", () => {
  for (const declaration of [
    "../packages/web/dist/index.d.ts",
    "../packages/web/dist/editing.d.ts",
  ]) {
    const contents = readFileSync(
      new URL(declaration, import.meta.url),
      "utf8",
    );

    assert.ok(!contents.includes("pixi.js"), `${declaration} imports Pixi`);
    assert.ok(!contents.includes("Pixi"), `${declaration} exposes Pixi types`);
  }
});

test("the video engine subpath exports the adapter that opens it", async () => {
  const barrel = await import("../packages/web/dist/web-video-engine/index.js");
  const entrypoint = await import("../packages/web/dist/index.js");

  assert.equal(
    typeof barrel.createWebVideoEngineMediaRendererSource,
    "function",
  );
  assert.equal(typeof barrel.openWebVideoEngineMediaSource, "function");
  // One adapter, not a copy per entry: a caller may hand `createMediaSession`
  // a source built from either specifier.
  assert.equal(
    barrel.createWebVideoEngineMediaRendererSource,
    entrypoint.createWebVideoEngineMediaRendererSource,
  );
  assert.equal(typeof barrel.WebVideoEngine, "function");
  assert.equal(typeof barrel.FrameTimeline, "function");
  assert.equal(barrel.WebVideoEngineErrorCode.NoVideoTrack, "NO_VIDEO_TRACK");

  const analysis =
    await import("../packages/web/dist/web-video-engine/analysis.js");

  assert.equal(typeof analysis.AnalysisSession, "function");
  assert.equal(typeof analysis.FrameWalker, "function");
  assert.ok(
    existsSync(
      new URL(
        "../packages/web/dist/web-video-engine/engine.worker.js",
        import.meta.url,
      ),
    ),
  );
});

test("built video engine subpath exposes the public runtime API", async () => {
  // The engine's own entry is wider: its modules export for one another. This
  // list is the part of it applications may reach.
  const barrel = await import("../packages/web/dist/web-video-engine/index.js");

  assert.deepEqual(
    Object.keys(barrel).sort(),
    expectedVideoEngineRuntimeExports,
  );
});

test("the published entries never load the video engine to reach the rest", async () => {
  // The engine embeds a 1.5 MB decode worker. A static import of it anywhere in
  // an entry's graph makes every consumer download that worker, whether or not
  // anything opens a video source, and the adapter that loads it sits a chunk
  // away from the entry file.
  for (const entry of ["index.js", "editing.js"]) {
    const graph = await readStaticImportGraph(path.join(webDistDir, entry));
    const failures = [];

    for (const [file, source] of graph) {
      for (const specifier of staticImportSpecifiers(source)) {
        if (specifier.includes("web-video-engine")) {
          failures.push(
            `dist/${webDistPath(file)} statically imports ${specifier}`,
          );
        }
      }
    }

    assert.deepEqual(failures, [], `dist/${entry} reaches the video engine`);
  }

  const rootGraph = await readStaticImportGraph(
    path.join(webDistDir, "index.js"),
  );

  assert.ok(
    [...rootGraph.values()].some((source) =>
      /import\(["'][^"'\n]*web-video-engine[^"'\n]*["']\)/.test(source),
    ),
    "dist/index.js must still reach the engine, through a dynamic import",
  );
});

test("the video engine subpath never evaluates the browser package's root entry", async () => {
  const graph = await readStaticImportGraph(
    path.join(webDistDir, "web-video-engine/index.js"),
  );
  const reached = new Set([...graph.keys()].map(webDistPath));

  // Naming the subpath evaluates everything it statically imports, so a path
  // back to a published entry runs the renderer graph an application that only
  // wants the engine never asked for.
  for (const entry of ["index.js", "editing.js"]) {
    assert.ok(
      !reached.has(entry),
      `dist/web-video-engine/index.js statically reaches dist/${entry} through ${[...reached].join(", ")}`,
    );
  }

  // An absence proves nothing unless the walk followed edges, and the barrel's
  // two exports leave its directory in opposite directions.
  assert.ok(reached.has("web-video-engine/engine.js"));
  assert.ok(reached.has("media/video-engine-media-source.js"));
});

test("built React Native package imports core without importing web", async () => {
  const entrypoint = await import("../packages/react-native/dist/index.js");

  assert.deepEqual(
    Object.keys(entrypoint).sort(),
    expectedReactNativeRuntimeExports,
  );
  assert.equal(
    typeof entrypoint.resolveReactNativeFramePresentation,
    "function",
  );
  assert.equal(typeof entrypoint.resolveReactNativeFrameLayout, "function");
  assert.equal(typeof entrypoint.resolveReactNativeLabelLayout, "function");
  assert.equal(typeof entrypoint.pickReactNativeDetectionAtPoint, "function");
  assert.equal(typeof entrypoint.createReactNativeIdMaskFrame, "function");
  assert.equal(
    typeof entrypoint.createReactNativePreparedFramePacket,
    "function",
  );
  assert.equal(
    typeof entrypoint.createReactNativeLiveIdMaskArtifact,
    "function",
  );
  assert.equal(typeof entrypoint.resolveReactNativeIdMaskUniforms, "function");
  assert.equal(typeof entrypoint.REACT_NATIVE_ID_MASK_SHADER_SOURCE, "string");

  // One central color logic: the RN barrel re-exports core's resolver itself.
  const core = await import("../packages/core/dist/index.js");

  assert.equal(
    entrypoint.resolveDetectionClassColorStyle,
    core.resolveDetectionClassColorStyle,
  );

  // Outside React Native the Nitro module is absent; loading must degrade to
  // a JS-fallback handle instead of throwing.
  const nativeBuilderHandle =
    entrypoint.loadReactNativeLiveIdMaskNativeBuilder();

  assert.equal(nativeBuilderHandle.boxed, null);
  assert.equal(typeof nativeBuilderHandle.fallbackReason, "string");
});

test("built style classes can be constructed by package consumers", async () => {
  const entrypoint = await import("../packages/web/dist/index.js");

  const boxStyle = new entrypoint.BaseBoxStyle({
    cornerRadius: 8,
    shape: entrypoint.BoxShape.RoundedRect,
    stroke: { alpha: 1, color: 0x38bdf8, width: 3 },
  });
  const focusStyle = new entrypoint.BaseFocusStyle({
    fill: { alpha: 0.4, color: 0x020617 },
    targetMode: entrypoint.FocusTargetMode.Selected,
  });
  const interactionStyle = new entrypoint.BaseInteractionStyle({
    hover: { alpha: 1, color: 0x38bdf8, width: 2 },
    selected: { alpha: 1, color: 0xfacc15, width: 3 },
  });
  const maskStyle = new entrypoint.BaseMaskStyle({
    alpha: 0.7,
    color: 0x22c55e,
  });
  const labelStyle = new entrypoint.BaseLabelStyle({
    includeConfidence: true,
  });

  assert.equal(typeof boxStyle.resolve, "function");
  assert.equal(typeof focusStyle.resolve, "function");
  assert.equal(typeof interactionStyle.resolve, "function");
  assert.equal(typeof maskStyle.resolve, "function");
  assert.equal(typeof labelStyle.resolve, "function");
});

test("built React Native subpath entries ship and resolve", async () => {
  const adapters =
    await import("../packages/react-native/dist/adapters/executorch.js");
  const liveInference =
    await import("../packages/react-native/dist/adapters/live-inference.js");
  const videoFile =
    await import("../packages/react-native/dist/adapters/video-file.js");
  const mediaSession =
    await import("../packages/react-native/dist/media-session.js");
  const reactEntry = readFileSync(
    new URL("../packages/react-native/dist/react.js", import.meta.url),
    "utf8",
  );
  const liveInferenceReactEntry = new URL(
    "../packages/react-native/dist/react/live-inference.js",
    import.meta.url,
  );

  assert.equal(typeof adapters.unrotateExecutorchUpBbox, "function");
  assert.deepEqual(Object.keys(adapters).sort(), [
    "EXECUTORCH_COCO_KEYPOINT_NAMES",
    "EXECUTORCH_COCO_SKELETON_EDGES",
    "createDetectionFrameFromExecutorchCocoPoses",
    "createExecutorchLivePoseProcessor",
    "createExecutorchLiveSegmentationProcessor",
    "createExecutorchPoseKeypointInstructions",
    "createExecutorchVideoFrameSerializer",
    "unrotateExecutorchUpBbox",
  ]);
  assert.deepEqual(
    adapters.unrotateExecutorchUpBbox({ x1: 1, y1: 2, x2: 3, y2: 4 }, 10),
    { x1: 2, y1: 7, x2: 4, y2: 9 },
  );
  assert.equal(typeof liveInference.evaluateInstantCvRules, "function");
  assert.equal(typeof mediaSession.createMediaSession, "function");
  assert.ok(existsSync(liveInferenceReactEntry));
  assert.ok(
    !reactEntry.includes("react-native-worklets"),
    "the generic React entry must not require the optional live-worklet peer",
  );
  assert.equal(typeof videoFile.createReactNativeVideoFileSource, "function");
  assert.deepEqual(Object.keys(mediaSession).sort(), [
    "MediaSessionActivityKind",
    "MediaSessionActivityStatus",
    "MediaSessionError",
    "MediaSessionMode",
    "MediaSessionStatus",
    "createMediaSession",
  ]);

  // The legacy Skia and sessions entries require optional native peers, so
  // they cannot be imported under Node; assert the built artifacts ship.
  assert.ok(
    existsSync(
      new URL("../packages/react-native/dist/skia.js", import.meta.url),
    ),
  );
  assert.ok(
    existsSync(
      new URL("../packages/react-native/dist/sessions.js", import.meta.url),
    ),
  );
});

function webDistPath(file) {
  return path.relative(webDistDir, file).split(path.sep).join("/");
}
