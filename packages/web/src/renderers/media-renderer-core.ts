import {
  PlaybackGateReach,
  createArrayDetectionFrameSource,
  createDefaultAnnotationPresentation,
  createProjectedDetectionFrameSource,
  resolveAnnotationRendererPresentation,
  type DepthAnnotationRenderer,
} from "supervision-js-core";
import {
  createBufferedDetectionTimeline,
  createIdleDetectionBufferState,
} from "supervision-js-core";
import type { BufferedDetectionTimeline } from "supervision-js-core";
import {
  readFirstDecodedVideoSample,
  type DecodedVideoSampleIterator,
} from "#media/decoded-video-sample-reader";
import type {
  DecodedMediaSource,
  DecodedVideoSample,
  DecodedVideoSampleSink,
  DisposableMediaInput,
} from "#media/media-source";
import {
  createMediaPlaybackController,
  type MediaPlaybackController,
} from "#playback/media-playback-controller";
import {
  DEFAULT_RENDER_PREPARATION_GATE_MAX_WAIT_SECONDS,
  DEFAULT_RENDER_PREPARATION_GATE_RESUME_MARGIN_WALL_SECONDS,
  DEFAULT_RENDER_PREPARATION_GATE_STOP_BELOW_WALL_SECONDS,
} from "#constants/media-renderer";
import {
  DetectionTimelineOrigin,
  MediaRendererFit,
  MediaRendererPlaybackState,
  type MediaRenderer,
  type MediaRendererOptions,
  type MediaRendererPresentation,
} from "#types/media-renderer";
import { MediaInteractionMode } from "supervision-js-core";
import {
  RenderPreparationExecutionMode,
  RenderPreparationMode,
  RenderPreparationWorkerStatus,
  type RenderPreparationDiagnostics,
  type ResolvedRenderPreparationGateThresholds,
} from "#types/render-preparation";
import { createOffsetDetectionFrameSource } from "#detections/offset-detection-frame-source";
import {
  openDepthSource,
  validateDepthInput,
  type DepthFrameProvider,
} from "#render-preparation/depth/source";
import {
  createDepthFramePreparer,
  type DepthFramePreparer,
} from "#render-preparation/depth/frame-preparer";
import {
  createDepthPreviewLumaCopier,
  type DepthPreviewLumaCopier,
} from "#render-preparation/depth/preview-luma-copier";
import type { MediaRendererDepthInput } from "#types/media-depth";
import { createRenderPreparationReport } from "./render-preparation-report";

import { createMediaRendererRuntimeState } from "./media-renderer-state";
import { createMediaFrameNavigation } from "./media-frame-navigation";
import {
  createMediaRendererTransport,
  type MediaRendererTransport,
} from "./media-renderer-transport";
import {
  createProtectedPresentedFrameSource,
  resolvePresentedFrameChannel,
  type ProtectedPresentedFrameSource,
} from "./presented-frame-channel";
import type {
  MediaRendererScene,
  MediaRendererSceneOptions,
} from "./media-renderer-scene";
import type { MediaRendererDisplay } from "#types/media-renderer-display";

const DEPTH_DIAGNOSTICS_FAMILY = "depth";

const MILLISECONDS_PER_SECOND = 1000;

/**
 * Two seconds of frozen picture for masks that have not been cooked.
 *
 * Preparation is local work, so a lead it cannot rebuild in this long is one it
 * is losing rather than one that is late, and every further second is spent on
 * a picture that has stopped. The detection gate waits five times as long
 * because what it waits on is a model somewhere else.
 */
export function resolveRenderPreparationMaxWaitSeconds(
  value: number | undefined,
): number {
  if (value === undefined) {
    return DEFAULT_RENDER_PREPARATION_GATE_MAX_WAIT_SECONDS;
  }
  if (value === Number.POSITIVE_INFINITY) return value;
  if (Number.isNaN(value)) {
    return DEFAULT_RENDER_PREPARATION_GATE_MAX_WAIT_SECONDS;
  }
  return Math.max(0, value);
}

/**
 * A tenth of a second of runway left, and a fifth of a second more banked
 * before the picture moves again.
 *
 * A viewer counts a stop in their own seconds rather than seconds of timeline,
 * so both are wall-clock and the playback rate converts them. The resume is
 * the stop plus a margin, which fixes the length of a stop at that margin: how
 * deep a bank preparation aims for is then a question about memory and cooks
 * alone.
 */
/**
 * Ceiling on a stop threshold as a share of the lead that ends the stop.
 *
 * A requirement too small to fund the margin caps the resume lead below the
 * stop threshold the wall clock asks for, and a gate that stops and resumes at
 * one lead stops again on the frame it just released. Half the resume lead is
 * the widest stop threshold that still leaves a stop something to wait for.
 */
const RENDER_PREPARATION_GATE_MAX_STOP_SHARE_OF_RESUME = 0.5;

export interface MediaRendererCoreProviders {
  openMediaSource(src: string | URL | Request): Promise<DecodedMediaSource>;
  createScene(options: MediaRendererSceneOptions): Promise<MediaRendererScene>;
}

export async function createMediaRendererCore(
  options: MediaRendererOptions,
  providers: MediaRendererCoreProviders,
): Promise<MediaRenderer> {
  const pixelInspectionScale = options.pixelInspection?.minScale;
  if (
    pixelInspectionScale !== undefined &&
    (!Number.isFinite(pixelInspectionScale) || pixelInspectionScale <= 0)
  ) {
    throw new RangeError(
      "pixelInspection.minScale must be a finite number greater than zero.",
    );
  }
  const fit = options.fit ?? MediaRendererFit.Contain;
  const initialPlaybackRate = options.playbackRate ?? 1;
  if (!Number.isFinite(initialPlaybackRate) || initialPlaybackRate <= 0) {
    throw new RangeError(
      "playbackRate must be a finite number greater than zero.",
    );
  }
  if (options.depth) {
    validateDepthInput(options.depth);
  }
  const defaultPresentation = createDefaultAnnotationPresentation();
  const resolvePresentation = (
    presentation: MediaRendererPresentation,
  ): MediaRendererPresentation =>
    resolveAnnotationRendererPresentation({
      ...defaultPresentation,
      ...presentation,
    });
  let currentPresentation = resolvePresentation({
    annotationAntialiasing: options.annotationAntialiasing,
    annotationOverlayStyle: options.annotationOverlayStyle,
    backgroundColor: options.backgroundColor,
    boxStyle: options.boxStyle,
    boxCornerStyle: options.boxCornerStyle,
    ellipseStyle: options.ellipseStyle,
    focusStyle: options.focusStyle,
    interactionStyle: options.interactionStyle,
    keypointStyle: options.keypointStyle,
    labelStyle: options.labelStyle,
    maskHaloStyle: options.maskHaloStyle,
    maskStyle: options.maskStyle,
    markerStyle: options.markerStyle,
    orientedBoxStyle: options.orientedBoxStyle,
    percentageBarStyle: options.percentageBarStyle,
    vertexLabelStyle: options.vertexLabelStyle,
    polygonStyle: options.polygonStyle,
    polylineStyle: options.polylineStyle,
    renderers: options.renderers,
    visibility: options.visibility,
  });
  let detectionTimeline: BufferedDetectionTimeline | undefined;
  let mediaScene: MediaRendererScene | undefined;
  let presentationDisplay: MediaRendererDisplay | undefined;
  let mediaSize = { height: 0, width: 0 };
  let depthSource: DepthFrameProvider | null = null;
  let depthPreparer: DepthFramePreparer | undefined;
  let depthLumaCopier: DepthPreviewLumaCopier | undefined;
  let depthGeneration = 0;
  let depthLoad: AbortController | undefined;
  /** A later call supersedes one still loading, whose result is dropped. */
  const applyDepth = async (input: MediaRendererDepthInput | null) => {
    if (!mediaScene?.setDepthSource) {
      throw new Error("Media renderer is not ready.");
    }

    const generation = ++depthGeneration;

    depthLoad?.abort();
    depthLoad = undefined;

    let next: DepthFrameProvider | null = null;

    if (input !== null) {
      const load = new AbortController();

      depthLoad = load;
      try {
        next = await openDepthSource(input, {
          depth: options.renderPreparation?.depth,
          display: options.renderPreparation?.maskFrame?.display,
          scheduleBatchSize:
            options.renderPreparation?.maskFrame?.scheduleBatchSize,
          frameClock,
          frameClockUnavailableReason,
          readFrameClock,
          media: mediaSize,
          onDiagnostics: handleDepthDiagnostics,
          padRowsForWebGl: mediaScene.rendererBackend !== "webgpu",
          preparer: () =>
            (depthPreparer ??= createDepthFramePreparer(
              options.renderPreparation,
            )),
          previewLumaCopier: () =>
            (depthLumaCopier ??= createDepthPreviewLumaCopier(
              options.renderPreparation,
            )),
          signal: load.signal,
        });
      } catch (error) {
        // Superseded or torn down: not an error.
        if (generation !== depthGeneration || runtimeState.isDestroyed()) {
          return;
        }
        throw error;
      } finally {
        if (depthLoad === load) depthLoad = undefined;
      }
    }

    if (generation !== depthGeneration || runtimeState.isDestroyed()) {
      next?.destroy();
      return;
    }

    mediaScene?.setDepthSource?.(next);
    depthSource?.destroy();
    depthSource = next;

    // So the report of depth that is gone does not stand for what replaced
    // it, which a still map never reports and a clip reports for itself.
    const report = renderPreparationReport.remove(DEPTH_DIAGNOSTICS_FAMILY);

    if (report) options.renderPreparation?.onDiagnostics?.(report);
  };
  /**
   * A depth manifest given at creation loads once the first frame is up: the
   * picture never waits on depth files, which can take minutes on a slow link.
   */
  const loadCreationDepthManifest = () => {
    const depth = options.depth;

    if (!depth || !("manifest" in depth) || depth.manifest === undefined) {
      return;
    }
    applyDepth(depth).catch((error: unknown) => {
      if (runtimeState.isDestroyed()) return;

      const message = `Depth did not load, so the media plays without it: ${String(error)}`;

      console.warn(message);
      handleDepthDiagnostics({
        artifacts: [],
        executionMode: RenderPreparationExecutionMode.MainThread,
        message,
        workerStatus: RenderPreparationWorkerStatus.Disabled,
      });
    });
  };
  // A drag is a run of scrubs closed by the seek that lands it, the pairing the
  // transport already keeps for the producer.
  let isSeekGestureInFlight = false;
  const publishPlaybackActivity = () => {
    mediaScene?.setPlaybackActive?.(
      runtimeState.isPlaybackActive() || isSeekGestureInFlight,
    );
    mediaScene?.setScrubbing?.(isSeekGestureInFlight);
  };
  const endSeekGesture = () => {
    cancelPullScrubPreview();
    isSeekGestureInFlight = false;
    publishPlaybackActivity();
  };
  /**
   * A hold reads the rate once, so the thresholds it is waiting on are the
   * ones the old rate implied. Ending the hold hands the next frame back to
   * the gate, which asks again at the rate now in force.
   */
  let renderPreparationRateEpoch = new AbortController();
  const adoptPlaybackRate = (playbackRate: number) => {
    if (playbackRate === runtimeState.playbackRate()) {
      return;
    }

    runtimeState.setPlaybackRate(playbackRate);

    const supersededHolds = renderPreparationRateEpoch;

    renderPreparationRateEpoch = new AbortController();
    supersededHolds.abort();
  };
  const runtimeState = createMediaRendererRuntimeState({
    fit,
    playbackRate: initialPlaybackRate,
    getPlaybackGateReach: () =>
      shouldGatePlayback ? PlaybackGateReach.EveryFrame : PlaybackGateReach.Off,
    getDetectionBufferState: () =>
      detectionTimeline?.getState() ?? createIdleDetectionBufferState(),
    onFrame: options.onFrame,
    onSource: options.onSource,
    onState(state) {
      publishPlaybackActivity();
      options.onState?.(state);
    },
  });
  let frameClock: MediaRenderer["frameClock"] = null;
  let readFrameClock: DecodedMediaSource["readFrameClock"];
  let frameClockUnavailableReason: string | undefined;
  let frameNavigation:
    ReturnType<typeof createMediaFrameNavigation> | undefined;
  let activeSampleIterator: DecodedVideoSampleIterator | undefined;
  let mediaInput: DisposableMediaInput | undefined;
  let playbackController: MediaPlaybackController | undefined;
  let transport: MediaRendererTransport | undefined;
  let protectedPresentedFrames: ProtectedPresentedFrameSource | undefined;
  let pushPresentationReady = false;
  let sampleSink: DecodedVideoSampleSink | undefined;
  let firstTimestamp = 0;
  let sampleTimeResolution: number | null = null;
  let navigationVersion = 0;
  let outstandingSourceReads = 0;
  let pendingPullScrubTime: number | null = null;
  let pullScrubEpoch = 0;
  let pullScrubReadInFlight = false;
  let pullScrubScheduled = false;

  const cancelPullScrubPreview = () => {
    pendingPullScrubTime = null;
    pullScrubEpoch += 1;

    if (pullScrubReadInFlight) {
      navigationVersion += 1;
    }
  };

  const beginSourceRead = () => {
    outstandingSourceReads += 1;

    if (outstandingSourceReads === 1) {
      runtimeState.setSourceAwaitingRead(true);
    }
  };

  const endSourceRead = () => {
    outstandingSourceReads -= 1;

    if (outstandingSourceReads === 0) {
      runtimeState.setSourceAwaitingRead(false);
    }
  };

  const trackSourceRead = async <TRead>(read: Promise<TRead>) => {
    beginSourceRead();

    try {
      return await read;
    } finally {
      endSourceRead();
    }
  };

  const adoptTransportPlaybackState = (state: MediaRendererPlaybackState) => {
    // Not gated on isError: the producer owns playback truth here, so a
    // recovery after a transient error must be adopted, not ignored forever.
    if (runtimeState.isDestroyed()) {
      return;
    }

    switch (state) {
      case MediaRendererPlaybackState.Playing:
        runtimeState.setPlaying();
        break;
      case MediaRendererPlaybackState.Buffering:
        runtimeState.setBuffering();
        break;
      case MediaRendererPlaybackState.Paused:
        runtimeState.setPaused();
        break;
      case MediaRendererPlaybackState.Ready:
        if (pushPresentationReady) runtimeState.setReady();
        break;
      case MediaRendererPlaybackState.Loading:
        runtimeState.setLoading();
        break;
      case MediaRendererPlaybackState.Error:
        frameNavigation?.cancel();
        runtimeState.setRenderError(new Error("Media playback failed."));
        break;
      default:
        break;
    }
  };

  const renderPreparationReport = createRenderPreparationReport();
  const reportRenderPreparation = (
    family: string,
    diagnostics: RenderPreparationDiagnostics,
  ) => {
    if (
      options.renderPreparation?.mode === RenderPreparationMode.Worker &&
      diagnostics.workerStatus === RenderPreparationWorkerStatus.Error &&
      !runtimeState.isDestroyed() &&
      !runtimeState.isError()
    ) {
      playbackController?.pause();
      runtimeState.setRenderError(
        new Error(diagnostics.message ?? "Render preparation worker failed."),
      );
    }

    options.renderPreparation?.onDiagnostics?.(
      renderPreparationReport.update(family, diagnostics),
    );
  };
  const handleRenderPreparationDiagnostics = (
    diagnostics: RenderPreparationDiagnostics,
  ) =>
    reportRenderPreparation(
      diagnostics.artifacts[0]?.kind ?? "scene",
      diagnostics,
    );
  const handleDepthDiagnostics = (diagnostics: RenderPreparationDiagnostics) =>
    reportRenderPreparation(DEPTH_DIAGNOSTICS_FAMILY, diagnostics);

  const detectionPlaybackGate = options.detectionBuffer?.playbackGate;
  const renderPreparationPlaybackGate = options.renderPreparation?.playbackGate;
  const shouldGateDetectionPlayback = detectionPlaybackGate?.enabled === true;
  const shouldGateRenderPreparationPlayback =
    renderPreparationPlaybackGate?.enabled === true;
  const shouldGatePlayback =
    shouldGateDetectionPlayback || shouldGateRenderPreparationPlayback;
  const renderPreparationGateMaxWaitSeconds =
    resolveRenderPreparationMaxWaitSeconds(
      renderPreparationPlaybackGate?.maxWaitSeconds,
    );
  /**
   * The gate's wall-clock thresholds in seconds of timeline, which is the unit
   * a prepared lead is measured in. A rate is how many seconds of timeline a
   * second of runway is worth, so at 8x a tenth of a second of picture is
   * eight tenths of a second of frames.
   *
   * `requiredAheadSeconds` is a ceiling on the resume lead, and the stop
   * threshold is held under that lead: a requirement of a single frame still
   * buys a stop that ends higher than it began, at the price of a band
   * narrower than the wall clock asked for. Zero on both sides is the one pair
   * that meets, and there the lead gate is off and only an unprepared frame
   * under the playhead stops the picture.
   */
  const resolveRenderPreparationGateThresholds =
    (): ResolvedRenderPreparationGateThresholds => {
      const playbackRate = runtimeState.playbackRate();
      const bankSeconds = Math.max(
        renderPreparationPlaybackGate?.requiredAheadSeconds ?? 0,
        0,
      );
      const stopBelowWallSeconds = Math.max(
        renderPreparationPlaybackGate?.stopBelowWallSeconds ??
          DEFAULT_RENDER_PREPARATION_GATE_STOP_BELOW_WALL_SECONDS,
        0,
      );
      const resumeMarginWallSeconds = Math.max(
        renderPreparationPlaybackGate?.resumeMarginWallSeconds ??
          DEFAULT_RENDER_PREPARATION_GATE_RESUME_MARGIN_WALL_SECONDS,
        0,
      );
      const resumeAtSeconds = Math.min(
        bankSeconds,
        (stopBelowWallSeconds + resumeMarginWallSeconds) * playbackRate,
      );

      return {
        enabled: renderPreparationPlaybackGate?.enabled,
        resumeAtSeconds,
        stopBelowSeconds: Math.min(
          stopBelowWallSeconds * playbackRate,
          resumeAtSeconds * RENDER_PREPARATION_GATE_MAX_STOP_SHARE_OF_RESUME,
        ),
      };
    };
  /**
   * Where preparation stood when the hold that last gave up opened, or null
   * while the gate is armed. Preparation that has finished a frame since is
   * preparation that is running, however far behind the playhead it still is,
   * and the gate is worth spending again on it. The frame that says so lands
   * during the hold on a machine where cooking and decoding contend for one
   * core, which is why the mark is the hold's start and not its end.
   */
  let abandonedGateProgress: number | null = null;

  const readRenderPreparationProgress = () =>
    mediaScene?.getRenderPreparationProgress?.() ?? 0;

  const hasAbandonedRenderPreparationGate = () =>
    abandonedGateProgress !== null &&
    readRenderPreparationProgress() <= abandonedGateProgress;

  const armRenderPreparationGate = () => {
    abandonedGateProgress = null;
    runtimeState.setRenderPreparationGateAbandoned(false);
  };

  const abandonRenderPreparationGate = (progressAtHoldStart: number) => {
    abandonedGateProgress = progressAtHoldStart;
    runtimeState.setRenderPreparationGateAbandoned(true);
  };

  /**
   * Holds the picture for prepared artifacts, under the gate's bound.
   *
   * Preparation that has fallen behind is indistinguishable from a cook still
   * on its way, and the bound is the way back out of a hold on one that will
   * never answer. Giving up lasts only until preparation finishes another
   * frame: a preparer that is merely losing to the playhead is still a
   * preparer, and the picture it feeds is worth stopping for again. One that
   * has finished nothing since is stuck, and the gate stays out of its way
   * rather than spending the bound once a frame on it.
   */
  const waitForRenderPreparationWithin = async (
    mediaTime: number,
    signal: AbortSignal,
  ) => {
    const bound = new AbortController();
    const abortBound = () => bound.abort();
    const rateEpoch = renderPreparationRateEpoch.signal;
    const progressAtHoldStart = readRenderPreparationProgress();
    const expiry = Number.isFinite(renderPreparationGateMaxWaitSeconds)
      ? setTimeout(() => {
          abandonRenderPreparationGate(progressAtHoldStart);
          bound.abort();
        }, renderPreparationGateMaxWaitSeconds * MILLISECONDS_PER_SECOND)
      : undefined;

    signal.addEventListener("abort", abortBound);
    rateEpoch.addEventListener("abort", abortBound);

    try {
      await mediaScene?.waitForRenderPreparation?.(
        mediaTime,
        resolveRenderPreparationGateThresholds(),
        bound.signal,
      );
    } finally {
      clearTimeout(expiry);
      signal.removeEventListener("abort", abortBound);
      rateEpoch.removeEventListener("abort", abortBound);
    }
  };

  const waitForDetectionCoverage = (mediaTime: number) =>
    detectionTimeline?.prepare(mediaTime, {
      duration: runtimeState.duration(),
      firstTimestamp,
      gatePlayback: true,
    });

  /**
   * The wait a play makes before the picture starts moving. A play is a fresh
   * intent, so it arms a gate an earlier run gave up on: the frame the viewer
   * is about to be shown is the one they asked to see annotated.
   */
  const waitForPlaybackReadiness = async (
    mediaTime: number,
    signal: AbortSignal,
  ) => {
    if (shouldGateDetectionPlayback) {
      await waitForDetectionCoverage(mediaTime);
    }

    if (shouldGateRenderPreparationPlayback) {
      armRenderPreparationGate();
      await waitForRenderPreparationWithin(mediaTime, signal);
    }
  };

  /**
   * A gate that gave up comes back on preparation finishing another frame, and
   * on the playhead reaching frames preparation finished already: a loop or a
   * seek back lands inside a window that is covered, and coverage cooked before
   * the hold moves no progress count.
   */
  const holdForSampleReadiness = async (
    mediaTime: number,
    signal: AbortSignal,
  ) => {
    if (shouldGateDetectionPlayback) {
      await waitForDetectionCoverage(mediaTime);
    }

    if (!shouldGateRenderPreparationPlayback) {
      return;
    }

    const isRenderPreparationCovered =
      mediaScene?.needsRenderPreparationWait?.(
        mediaTime,
        resolveRenderPreparationGateThresholds(),
      ) === false;

    if (!isRenderPreparationCovered && hasAbandonedRenderPreparationGate()) {
      return;
    }

    armRenderPreparationGate();
    await waitForRenderPreparationWithin(mediaTime, signal);
  };

  const holdForDetectionCoverage = (mediaTime: number) => {
    if (
      !detectionTimeline ||
      (detectionTimeline.needsBufferPrepare?.(mediaTime) !== true &&
        detectionTimeline.needsPlaybackGateWait?.(mediaTime, {
          duration: runtimeState.duration(),
          firstTimestamp,
          gatePlayback: true,
        }) !== true)
    ) {
      return null;
    }

    return detectionTimeline.prepare(mediaTime, {
      duration: runtimeState.duration(),
      firstTimestamp,
      gatePlayback: true,
    });
  };

  const holdForRenderPreparation = (mediaTime: number, signal: AbortSignal) => {
    if (
      mediaScene?.needsRenderPreparationWait?.(
        mediaTime,
        resolveRenderPreparationGateThresholds(),
      ) !== true
    ) {
      armRenderPreparationGate();
      return null;
    }

    if (hasAbandonedRenderPreparationGate()) return null;

    armRenderPreparationGate();
    return waitForRenderPreparationWithin(mediaTime, signal);
  };

  /** Detaches a readiness source that does not implement cancellation itself.
   * Its eventual rejection remains owned while a superseding frame can start
   * its own guard immediately. */
  const abortableReadiness = (
    wait: Promise<unknown>,
    signal: AbortSignal,
  ): Promise<void> => {
    if (signal.aborted) {
      void wait.catch(() => undefined);
      return Promise.resolve();
    }
    let onAbort = () => {};
    const aborted = new Promise<void>((resolve) => {
      onAbort = resolve;
      signal.addEventListener("abort", onAbort, { once: true });
    });
    void wait.catch(() => undefined);
    return Promise.race([wait.then(() => undefined), aborted]).finally(() => {
      signal.removeEventListener("abort", onAbort);
    });
  };

  const holdForPresentationReadiness = (
    mediaTime: number,
    signal: AbortSignal,
  ): Promise<void> | null => {
    const combined = new AbortController();
    const abortCombined = () => combined.abort();
    if (signal.aborted) abortCombined();
    else signal.addEventListener("abort", abortCombined, { once: true });

    const holds: Promise<void>[] = [];
    const detection = shouldGateDetectionPlayback
      ? holdForDetectionCoverage(mediaTime)
      : null;
    const preparation = shouldGateRenderPreparationPlayback
      ? holdForRenderPreparation(mediaTime, combined.signal)
      : null;
    if (detection) holds.push(abortableReadiness(detection, combined.signal));
    if (preparation)
      holds.push(abortableReadiness(preparation, combined.signal));

    if (holds.length === 0) {
      signal.removeEventListener("abort", abortCombined);
      return null;
    }

    return Promise.all(holds)
      .then(() => undefined)
      .finally(() => {
        signal.removeEventListener("abort", abortCombined);
        combined.abort();
      });
  };

  const presentSample = (sample: DecodedVideoSample) => {
    if (!mediaScene) {
      throw new Error("Media renderer scene is not ready.");
    }

    const presentedSample = mediaScene.presentSample(sample);
    runtimeState.recordPresentedSample(presentedSample);
    detectionTimeline?.prefetch(presentedSample.mediaTime);
    // During a drag, depth decoding follows the hand's position, not the
    // frames drawn.
    if (!isSeekGestureInFlight) {
      mediaScene.prefetchDepth?.(presentedSample.mediaTime);
    }
  };

  const stopActiveIterator = () => {
    void activeSampleIterator?.return?.();
    activeSampleIterator = undefined;
  };

  const destroyMediaInput = () => {
    mediaInput?.dispose();
    mediaInput = undefined;
  };

  const prepareAndPresentSample = async (
    sample: DecodedVideoSample,
    isCurrent: () => boolean = () => true,
  ) => {
    let shouldCloseSample = true;

    try {
      await detectionTimeline?.prepare(sample.timestamp, {
        duration: runtimeState.duration(),
        firstTimestamp,
      });

      if (!isCurrent()) {
        return;
      }

      presentSample(sample);
      shouldCloseSample = false;
    } finally {
      if (shouldCloseSample) {
        sample.close();
      }
    }
  };

  const seekPullSample = async (targetTime: number) => {
    if (!playbackController || !sampleSink) {
      throw new Error("Media renderer is not ready.");
    }

    // A seek taken while buffering should resume playback, not strand it:
    // buffering means playback was requested and is waiting for data.
    const wasPlaying = runtimeState.isPlaybackActive();
    const requestVersion = ++navigationVersion;

    playbackController.pause();

    try {
      const sample = await trackSourceRead(
        sampleSink.getSample(targetTime, { skipLiveWait: true }),
      );

      if (!sample) {
        throw new Error("No decoded video sample was found for seek.");
      }
      if (requestVersion !== navigationVersion || runtimeState.isDestroyed()) {
        sample.close();
        return;
      }

      await prepareAndPresentSample(
        sample,
        () =>
          requestVersion === navigationVersion && !runtimeState.isDestroyed(),
      );

      if (requestVersion !== navigationVersion || runtimeState.isDestroyed()) {
        return;
      }

      playbackController.seek(runtimeState.currentTime());

      if (wasPlaying) {
        runtimeState.setPlaying();
        playbackController.play();
      } else if (runtimeState.isBuffering()) {
        // Seeking always leaves the controller paused. Settle the reported
        // state so the session is paused rather than perpetually buffering.
        runtimeState.setPaused();
      }
    } catch (error) {
      if (requestVersion !== navigationVersion || runtimeState.isDestroyed()) {
        return;
      }
      runtimeState.setRenderError(error);
      throw error;
    }
  };

  const schedulePullScrubPreview = () => {
    if (
      pullScrubScheduled ||
      pullScrubReadInFlight ||
      pendingPullScrubTime === null
    ) {
      return;
    }

    pullScrubScheduled = true;
    const scheduledEpoch = pullScrubEpoch;

    queueMicrotask(() => {
      pullScrubScheduled = false;

      if (
        scheduledEpoch !== pullScrubEpoch ||
        pendingPullScrubTime === null ||
        runtimeState.isDestroyed()
      ) {
        schedulePullScrubPreview();
        return;
      }

      const targetTime = pendingPullScrubTime;
      pendingPullScrubTime = null;
      pullScrubReadInFlight = true;

      void seekPullSample(targetTime)
        .catch(() => undefined)
        .finally(() => {
          pullScrubReadInFlight = false;
          schedulePullScrubPreview();
        });
    });
  };

  const seekMediaTime = async (mediaTime: number) => {
    if (runtimeState.isDestroyed()) {
      throw new Error("Media renderer has been destroyed.");
    }
    if (runtimeState.isError()) {
      throw new Error(
        runtimeState.errorMessage() ?? "Media renderer is in error state.",
      );
    }
    const targetTime = clampSeekTime({
      duration: runtimeState.duration(),
      firstTimestamp,
      mediaTime,
    });
    endSeekGesture();
    if (transport) {
      await transport.commit(targetTime);
      return;
    }
    await seekPullSample(targetTime);
  };

  const scrubMediaTime = (mediaTime: number) => {
    if (runtimeState.isDestroyed() || runtimeState.isError()) return;
    const targetTime = clampSeekTime({
      duration: runtimeState.duration(),
      firstTimestamp,
      mediaTime,
    });
    isSeekGestureInFlight = true;
    publishPlaybackActivity();
    if (transport) {
      transport.scrub(targetTime);
      mediaScene?.prefetchDepth?.(targetTime);
      return;
    }
    pendingPullScrubTime = targetTime;
    mediaScene?.prefetchDepth?.(targetTime);
    if (pullScrubReadInFlight) navigationVersion += 1;
    schedulePullScrubPreview();
  };

  const renderer: MediaRenderer = {
    get frameClock() {
      return frameClock;
    },
    get frameNavigation() {
      return frameNavigation?.api ?? null;
    },
    async play() {
      frameNavigation?.cancel();
      if (runtimeState.isDestroyed()) {
        throw new Error("Media renderer has been destroyed.");
      }

      if (runtimeState.isError()) {
        throw new Error(
          runtimeState.errorMessage() ?? "Media renderer is in error state.",
        );
      }

      endSeekGesture();

      if (transport) {
        await transport.play();
        return;
      }

      if (!playbackController) {
        throw new Error("Media renderer is not ready.");
      }

      // Buffering is a stalled form of playing, not a settled one: the
      // controller may already have been stopped by a seek taken while the
      // gate was open. Only a run that is genuinely playing can no-op here.
      if (runtimeState.isPlaying()) {
        return;
      }

      // A source the renderer pulls samples from has no readiness wait of its
      // own: its start of playback is the first per-sample hold, so the fresh
      // intent arms the gate here.
      armRenderPreparationGate();
      runtimeState.setPlaying();
      playbackController.play();
    },

    pause() {
      frameNavigation?.cancel();
      if (runtimeState.isDestroyed()) {
        return;
      }

      endSeekGesture();

      if (transport) {
        transport.pause();
        return;
      }

      if (!runtimeState.isPlaybackActive()) {
        return;
      }

      runtimeState.setPaused();
      playbackController?.pause();
    },

    async togglePlayback() {
      frameNavigation?.cancel();
      if (runtimeState.isDestroyed()) {
        return;
      }

      endSeekGesture();

      if (transport) {
        await transport.togglePlayback();
        return;
      }

      if (runtimeState.isPlaybackActive()) {
        renderer.pause();
        return;
      }

      await renderer.play();
    },

    async seek(mediaTime) {
      frameNavigation?.cancel();
      await seekMediaTime(mediaTime);
    },

    scrub(mediaTime) {
      frameNavigation?.cancel();
      scrubMediaTime(mediaTime);
    },

    async stepForward() {
      frameNavigation?.cancel();
      await stepToAdjacentSample("forward");
    },

    async stepBackward() {
      frameNavigation?.cancel();
      await stepToAdjacentSample("backward");
    },

    setPlaybackRate(playbackRate) {
      if (runtimeState.isDestroyed()) {
        return;
      }
      if (!Number.isFinite(playbackRate) || playbackRate <= 0) {
        throw new RangeError(
          "playbackRate must be a finite number greater than zero.",
        );
      }

      // Nothing paces the picture until one of the two paths is up, so a
      // non-unit rate would only falsify the state readout.
      if (!transport && !playbackController && playbackRate !== 1) {
        throw new Error("Media renderer is not ready.");
      }

      if (transport) {
        // The producer owns the rate as it owns the playhead, and answers on
        // the rate signal; adopting it there keeps one reading of the truth.
        transport.setPlaybackRate(playbackRate);
        return;
      }

      playbackController?.setPlaybackRate(playbackRate);
      adoptPlaybackRate(playbackRate);
    },

    async refresh() {
      if (runtimeState.isDestroyed()) {
        return;
      }
      if (!mediaScene) {
        throw new Error("Media renderer is not ready.");
      }

      const mediaTime =
        runtimeState.presentedTime() ?? runtimeState.currentTime();
      const requestVersion = navigationVersion;
      await detectionTimeline?.prepare(mediaTime, {
        duration: runtimeState.duration(),
        firstTimestamp,
      });
      if (requestVersion !== navigationVersion || runtimeState.isDestroyed()) {
        return;
      }
      const presentedSample = mediaScene.setPresentation(
        currentPresentation,
        runtimeState.presentedTime() ?? runtimeState.currentTime(),
      );
      if (presentedSample) {
        runtimeState.recordPresentationUpdate(presentedSample);
      }
    },

    async captureFrame(captureOptions) {
      if (runtimeState.isDestroyed()) {
        throw new Error("Media renderer has been destroyed.");
      }

      if (!mediaScene?.captureFrame) {
        throw new Error("Media renderer is not ready.");
      }

      return mediaScene.captureFrame(captureOptions);
    },

    getRenderCount() {
      return mediaScene?.getRenderCount?.() ?? null;
    },

    getPreparedAnnotationWindow() {
      return mediaScene?.getPreparedAnnotationWindow?.() ?? null;
    },

    getState() {
      return runtimeState.snapshot();
    },

    getActiveDetectionFrame() {
      return detectionTimeline?.selectFrame(runtimeState.currentTime()) ?? null;
    },

    async setDepth(depth) {
      if (runtimeState.isDestroyed()) {
        throw new Error("Media renderer has been destroyed.");
      }

      await applyDepth(depth);
    },

    getActiveDepth() {
      return mediaScene?.getActiveDepth?.() ?? null;
    },

    setSelectedDetection(selection) {
      if (runtimeState.isDestroyed()) {
        return null;
      }

      return (
        mediaScene?.setSelectedDetection?.(
          selection,
          runtimeState.currentTime(),
        ) ?? null
      );
    },

    setPresentation(presentation) {
      if (runtimeState.isDestroyed()) {
        return;
      }

      currentPresentation = resolvePresentation(presentation);
      const mediaTime =
        runtimeState.presentedTime() ?? runtimeState.currentTime();
      const presentedSample = mediaScene?.setPresentation(
        currentPresentation,
        mediaTime,
      );

      if (presentedSample) {
        runtimeState.recordPresentationUpdate(presentedSample);
      }
    },

    setRenderQuality(quality) {
      if (runtimeState.isDestroyed()) {
        return;
      }

      mediaScene?.setRenderQuality(quality.maxDevicePixelRatio);
    },

    setDisplayAdjustments(adjustments) {
      if (!runtimeState.isDestroyed()) {
        mediaScene?.setDisplayAdjustments?.(adjustments);
      }
    },

    getViewportTransform() {
      return (
        mediaScene?.getViewportTransform?.() ?? {
          locked: false,
          scale: 1,
          x: 0,
          y: 0,
        }
      );
    },
    setViewportTransform(transform) {
      mediaScene?.setViewportTransform?.(transform);
    },
    setViewportLocked(locked) {
      mediaScene?.setViewportLocked?.(locked);
    },
    screenToMedia(point) {
      return mediaScene?.screenToMedia?.(point) ?? point;
    },
    mediaToScreen(point) {
      return mediaScene?.mediaToScreen?.(point) ?? point;
    },
    getDetectionLabelBounds(detectionId) {
      return mediaScene?.getDetectionLabelBounds?.(detectionId) ?? null;
    },
    panViewportBy(dx, dy) {
      mediaScene?.panViewportBy?.(dx, dy);
    },
    zoomViewportAt(point, factor) {
      mediaScene?.zoomViewportAt?.(point, factor);
    },
    zoomViewportFromWheel(point, deltaY) {
      mediaScene?.zoomViewportFromWheel?.(point, deltaY);
    },

    destroy() {
      if (runtimeState.isDestroyed()) {
        return;
      }

      cancelPullScrubPreview();
      frameNavigation?.destroy();
      runtimeState.markDestroyed();
      protectedPresentedFrames?.destroy();
      transport?.destroy();
      playbackController?.destroy();
      stopActiveIterator();
      destroyMediaInput();
      runtimeState.setSourceDestroyed();
      mediaScene?.destroy();
      depthLoad?.abort();
      depthSource?.destroy();
      depthSource = null;
      depthPreparer?.destroy();
      depthLumaCopier?.destroy();
      detectionTimeline?.destroy();
    },
  };

  runtimeState.emitSourceState();

  try {
    if (
      options.detectionFrames !== undefined &&
      options.detectionSource !== undefined
    ) {
      throw new Error(
        "Provide either detectionFrames or detectionSource, not both.",
      );
    }

    const mediaSource = await openRendererMediaSource(options, providers);
    frameClock = mediaSource.frameClock ?? null;
    readFrameClock = mediaSource.readFrameClock;
    frameClockUnavailableReason = mediaSource.frameClockUnavailableReason;
    mediaInput = mediaSource.input;
    sampleSink = mediaSource.sampleSink;

    if (runtimeState.isDestroyed()) {
      destroyMediaInput();
      return renderer;
    }

    const { metadata } = mediaSource;

    firstTimestamp = metadata.firstTimestamp;
    sampleTimeResolution =
      metadata.timeResolution !== undefined &&
      Number.isFinite(metadata.timeResolution) &&
      metadata.timeResolution > 0
        ? metadata.timeResolution
        : null;
    // One central projection step for every detection input this renderer can
    // receive: static frames, a caller-owned source, or a composite source.
    // Media dimensions are known here, so a producer can declare its own
    // coordinate space and have vector geometry projected exactly once.
    const detectionSource = createProjectedDetectionFrameSource(
      options.detectionSource ??
        createArrayDetectionFrameSource(options.detectionFrames),
      () =>
        metadata.primaryVideoWidth > 0 && metadata.primaryVideoHeight > 0
          ? {
              height: metadata.primaryVideoHeight,
              width: metadata.primaryVideoWidth,
            }
          : null,
    );
    detectionTimeline = createBufferedDetectionTimeline({
      source:
        options.detectionTimelineOrigin ===
          DetectionTimelineOrigin.MediaStart && metadata.firstTimestamp !== 0
          ? createOffsetDetectionFrameSource(
              detectionSource,
              metadata.firstTimestamp,
            )
          : detectionSource,
      ...options.detectionBuffer,
    });
    const presentedFrameChannel = resolvePresentedFrameChannel(mediaSource);
    protectedPresentedFrames = presentedFrameChannel
      ? createProtectedPresentedFrameSource(
          presentedFrameChannel,
          (error) => {
            // A scene that can no longer accept pixels cannot recover because
            // the producer keeps running. Cut off future frames and state
            // signals before publishing the rendering failure.
            protectedPresentedFrames?.destroy();
            frameNavigation?.destroy(error);
            transport?.destroy();
            presentedFrameChannel.pause();
            if (!runtimeState.isDestroyed()) runtimeState.setRenderError(error);
          },
          (id, mediaTime) =>
            frameNavigation?.presented({ index: id.index, mediaTime }),
          () => transport?.didPresentFrame(),
        )
      : undefined;

    const mediaDimensions = runtimeState.recordMediaMetadata(metadata);
    mediaSize = mediaDimensions;
    mediaScene = await providers.createScene({
      annotationAntialiasing: currentPresentation.annotationAntialiasing,
      annotationOverlayStyle: currentPresentation.annotationOverlayStyle,
      backgroundColor: currentPresentation.backgroundColor,
      boxStyle: currentPresentation.boxStyle,
      boxCornerStyle: currentPresentation.boxCornerStyle,
      ellipseStyle: currentPresentation.ellipseStyle,
      canInteract: () => canInteract(options, runtimeState.isPlaybackActive()),
      container: options.container,
      detectionTimeline,
      diagnostics: options.diagnostics,
      editingEngine: options.editingEngine,
      fit,
      focusStyle: currentPresentation.focusStyle,
      interaction: options.interaction,
      interactionStyle: currentPresentation.interactionStyle,
      keypointStyle: currentPresentation.keypointStyle,
      labelStyle: currentPresentation.labelStyle,
      maskBrush:
        options.createMaskBrush?.(mediaDimensions) ?? options.maskBrush,
      maskHaloStyle: currentPresentation.maskHaloStyle,
      maskStyle: currentPresentation.maskStyle,
      maskOrder: options.maskOrder,
      markerStyle: currentPresentation.markerStyle,
      percentageBarStyle: currentPresentation.percentageBarStyle,
      vertexLabelStyle: currentPresentation.vertexLabelStyle,
      maxDevicePixelRatio: options.maxDevicePixelRatio,
      pixelInspection: options.pixelInspection,
      orientedBoxStyle: currentPresentation.orientedBoxStyle,
      onPresentationUpdate(presentedSample) {
        if (!runtimeState.isDestroyed()) {
          runtimeState.recordPresentationUpdate(presentedSample);
        }
      },
      onDisplayChange(display) {
        presentationDisplay = display;
        if (pushPresentationReady && renderer.setDisplay) {
          void renderer.setDisplay(display).catch((error: unknown) => {
            if (
              !runtimeState.isDestroyed() &&
              !(error instanceof Error && error.name === "AbortError")
            ) {
              console.warn("Video display resize failed:", error);
            }
          });
        }
      },
      polygonStyle: currentPresentation.polygonStyle,
      polylineStyle: currentPresentation.polylineStyle,
      presentedFrames: protectedPresentedFrames?.source,
      // A source with no duration, such as a still image, has one frame to
      // show and nothing to play.
      stillFrame: metadata.duration === 0,
      regionRenderers: resolveRegionRenderers(currentPresentation),
      heatmapRenderers: resolveHeatmapRenderers(currentPresentation),
      depthRenderers: resolveDepthRenderers(currentPresentation),
      previewOverlay: options.previewOverlay,
      renderPreparation: options.renderPreparation
        ? {
            ...options.renderPreparation,
            onDiagnostics: handleRenderPreparationDiagnostics,
          }
        : undefined,
      visibility: currentPresentation.visibility,
    });
    publishPlaybackActivity();
    runtimeState.setRendererBackend(mediaScene.rendererBackend);
    const timelineContext = {
      duration: metadata.duration,
      firstTimestamp: metadata.firstTimestamp,
      loop: options.loop !== false,
    };
    detectionTimeline.setTimelineContext?.(timelineContext);
    mediaScene.setTimelineContext?.(timelineContext);
    mediaScene.initializeMedia(mediaDimensions);
    if (options.depth && "map" in options.depth && options.depth.map) {
      // A map in hand is checked at once and drawn under the first frame.
      await applyDepth(options.depth);
      if (runtimeState.isDestroyed()) return renderer;
    }
    runtimeState.setSourceReady(metadata);

    if (presentedFrameChannel) {
      // The producer holds the playhead: it decides which frame is on screen
      // and announces it. Pulling samples here would present a second opinion.
      // The producer's playhead is also what keeps the detection buffer hot,
      // through the same coalescing pump the pull path feeds per presented
      // sample. Fire-and-forget by design: awaiting a load anywhere near a draw
      // would gate presentation on it, and a landing for the frame on screen
      // renders through the prepared window's own term. A failed chunk load is
      // retried by the next playhead move.
      transport = createMediaRendererTransport({
        channel: presentedFrameChannel,
        loop: options.loop !== false,
        onPlaybackRate: adoptPlaybackRate,
        onPlaybackState: adoptTransportPlaybackState,
        onScrubbing: (scrubbing) => runtimeState.setScrubbing(scrubbing),
        onSeeking: (seeking) => runtimeState.setSeeking(seeking),
        onPlayheadTime: (currentTime) => {
          runtimeState.recordPlayheadTime(currentTime);
          detectionTimeline?.prefetch(currentTime);
          // A drag reports the frames it lands on, which trail the hand;
          // depth follows the hand's position.
          if (!isSeekGestureInFlight) mediaScene?.prefetchDepth?.(currentTime);
        },
        waitForReadiness: shouldGatePlayback
          ? waitForPlaybackReadiness
          : undefined,
        waitForPresentationReadiness: shouldGatePlayback
          ? holdForPresentationReadiness
          : undefined,
        invalidatePresentedFrame: () => protectedPresentedFrames?.invalidate(),
        beginPresentedFrameNavigation: (preserveCurrent) =>
          protectedPresentedFrames!.beginNavigation(preserveCurrent),
      });
      const setDisplay = mediaSource.setDisplay;
      if (setDisplay) {
        renderer.setDisplay = async (display) => {
          if (runtimeState.isDestroyed())
            throw new Error("Media renderer has been destroyed.");
          await transport!.resizeOutput(() => setDisplay(display));
        };
      }
      if (frameClock) {
        frameNavigation = createMediaFrameNavigation({
          clock: frameClock,
          seek: seekMediaTime,
          scrub(mediaTime) {
            if (runtimeState.isDestroyed()) {
              throw new Error("Media renderer has been destroyed.");
            }
            if (runtimeState.isError()) {
              throw new Error(
                runtimeState.errorMessage() ??
                  "Media renderer is in error state.",
              );
            }
            scrubMediaTime(mediaTime);
          },
        });
      }
      protectedPresentedFrames?.activate((presented, signal) =>
        pushPresentationReady
          ? transport!.protectPresentation(presented.mediaTimeS, signal)
          : null,
      );
      if (initialPlaybackRate !== 1) {
        transport.setPlaybackRate(initialPlaybackRate);
      }
      detectionTimeline?.prefetch(metadata.firstTimestamp);
      mediaScene.prefetchDepth?.(metadata.firstTimestamp);
      // Loading is not complete until the scene has accepted real media
      // pixels. A paused, non-autoplay source otherwise reports Ready over a
      // blank compositor because the producer's load settled before a frame
      // consumer existed.
      await presentedFrameChannel.commit(
        metadata.firstTimestamp * MILLISECONDS_PER_SECOND,
      );
      await protectedPresentedFrames?.waitForFirstPresentation();
      // The first accepted frame does not prove the presentation path stayed
      // healthy until initialization finished. A producer may emit a newer
      // replacement before commit() resolves, and that handoff can fail after
      // the first-presentation latch has already opened. Preserve that fatal
      // state instead of publishing Ready over it or starting autoplay on a
      // producer the error path just stopped.
      if (runtimeState.isDestroyed() || runtimeState.isError()) return renderer;
      pushPresentationReady = true;
      runtimeState.setReady();
      if (presentationDisplay && renderer.setDisplay) {
        await renderer
          .setDisplay(presentationDisplay)
          .catch((error: unknown) => {
            if (!(error instanceof Error && error.name === "AbortError")) {
              throw error;
            }
          });
      }
      loadCreationDepthManifest();

      if (options.autoPlay ?? true) {
        // Opening exposes the writer even when autoplay awaits future detections.
        void renderer.play().catch((error) => {
          if (!runtimeState.isDestroyed()) runtimeState.setRenderError(error);
        });
      }

      return renderer;
    }

    const firstSample = await readFirstDecodedVideoSample({
      sampleSink: mediaSource.sampleSink,
      setActiveIterator(iterator) {
        activeSampleIterator = iterator;
      },
      startTimestamp: metadata.firstTimestamp,
    });

    await prepareAndPresentSample(firstSample);
    runtimeState.setReady();
    loadCreationDepthManifest();
    const waitForSample = shouldGatePlayback
      ? (sample: DecodedVideoSample, signal: AbortSignal) =>
          holdForSampleReadiness(sample.timestamp, signal)
      : undefined;

    playbackController = createMediaPlaybackController({
      duration: runtimeState.duration(),
      firstTimestamp: metadata.firstTimestamp,
      initialMediaTime: runtimeState.currentTime(),
      loop: options.loop !== false,
      playbackRate: initialPlaybackRate,
      onCurrentTimeChange(nextCurrentTime) {
        runtimeState.recordPlayheadTime(nextCurrentTime);
      },
      onEnded() {
        runtimeState.setPaused();
      },
      onError: runtimeState.setRenderError,
      onResume() {
        if (runtimeState.isBuffering()) {
          runtimeState.setPlaying();
        }
      },
      onSourceWait(waiting) {
        if (waiting) {
          beginSourceRead();
        } else {
          endSourceRead();
        }
      },
      onWaiting() {
        if (runtimeState.isPlaybackActive()) {
          runtimeState.setBuffering();
        }
      },
      presentSample,
      sampleSink: mediaSource.sampleSink,
      waitForSample,
    });

    if (options.autoPlay ?? true) {
      await renderer.play();
    }
  } catch (error) {
    if (!runtimeState.isDestroyed()) {
      runtimeState.setRenderError(error);
    }
  }

  return renderer;

  async function stepToAdjacentSample(direction: "forward" | "backward") {
    if (runtimeState.isDestroyed()) {
      throw new Error("Media renderer has been destroyed.");
    }
    if (runtimeState.isError()) {
      throw new Error(
        runtimeState.errorMessage() ?? "Media renderer is in error state.",
      );
    }

    // A step lands on a frame, so it closes any drag still open the way a
    // commit does. Left open, the playhead reads as moving while it rests.
    endSeekGesture();

    if (transport) {
      await transport.step(direction === "forward" ? 1 : -1);
      return;
    }

    if (!playbackController || !sampleSink) {
      throw new Error("Media renderer is not ready.");
    }

    const requestVersion = ++navigationVersion;
    playbackController.pause();
    runtimeState.setPaused();
    const currentTime = runtimeState.currentTime();
    let sample: DecodedVideoSample | null = null;

    try {
      if (direction === "backward") {
        if (currentTime <= firstTimestamp) {
          return;
        }
        const stepSeconds =
          sampleTimeResolution === null ? 1e-6 : 1 / sampleTimeResolution;
        sample = await trackSourceRead(
          sampleSink.getSample(
            Math.max(firstTimestamp, currentTime - stepSeconds),
            {
              skipLiveWait: true,
            },
          ),
        );
      } else {
        const iterator = sampleSink.samples(currentTime, undefined, {
          skipLiveWait: true,
        });
        try {
          while (true) {
            const result = await trackSourceRead(iterator.next());
            if (result.done) {
              break;
            }
            if (
              requestVersion !== navigationVersion ||
              runtimeState.isDestroyed()
            ) {
              result.value.close();
              return;
            }
            if (result.value.timestamp > currentTime) {
              sample = result.value;
              break;
            }
            result.value.close();
          }
        } finally {
          await iterator.return?.();
        }
      }

      if (!sample) {
        return;
      }
      if (requestVersion !== navigationVersion || runtimeState.isDestroyed()) {
        sample.close();
        sample = null;
        return;
      }

      const sampleToPresent = sample;
      sample = null;
      await prepareAndPresentSample(
        sampleToPresent,
        () =>
          requestVersion === navigationVersion && !runtimeState.isDestroyed(),
      );

      if (requestVersion !== navigationVersion || runtimeState.isDestroyed()) {
        return;
      }

      playbackController.seek(runtimeState.currentTime());
    } catch (error) {
      sample?.close();
      if (requestVersion !== navigationVersion || runtimeState.isDestroyed()) {
        return;
      }
      runtimeState.setRenderError(error);
      throw error;
    }
  }
}

function resolveRegionRenderers(presentation: MediaRendererPresentation) {
  return (
    presentation.renderers?.filter((renderer) => renderer.kind === "region") ??
    []
  );
}

function resolveHeatmapRenderers(presentation: MediaRendererPresentation) {
  return (
    presentation.renderers?.filter((renderer) => renderer.kind === "heatmap") ??
    []
  );
}

function resolveDepthRenderers(presentation: MediaRendererPresentation) {
  return (
    presentation.renderers?.filter(
      (renderer): renderer is DepthAnnotationRenderer =>
        renderer.kind === "depth",
    ) ?? []
  );
}

async function openRendererMediaSource(
  options: MediaRendererOptions,
  providers: MediaRendererCoreProviders,
) {
  if (options.src !== undefined && options.source !== undefined) {
    throw new Error("Provide either src or source, not both.");
  }

  if (options.source) {
    return options.source.open();
  }

  if (options.src === undefined) {
    throw new Error("Provide either src or source.");
  }

  return providers.openMediaSource(options.src);
}

function canInteract(options: MediaRendererOptions, isPlaybackActive: boolean) {
  if (!options.interaction) {
    return false;
  }

  const mode = options.interaction.mode ?? MediaInteractionMode.PausedOnly;

  if (mode === MediaInteractionMode.Disabled) {
    return false;
  }

  if (mode === MediaInteractionMode.Always) {
    return true;
  }

  return !isPlaybackActive;
}

function clampSeekTime(options: {
  readonly mediaTime: number;
  readonly firstTimestamp: number;
  readonly duration: number | null;
}) {
  const mediaTime = Number.isFinite(options.mediaTime)
    ? options.mediaTime
    : options.firstTimestamp;
  const startTime = options.firstTimestamp;
  const endTime =
    options.duration === null
      ? null
      : Math.max(options.firstTimestamp, options.duration);

  return Math.min(Math.max(mediaTime, startTime), endTime ?? mediaTime);
}
