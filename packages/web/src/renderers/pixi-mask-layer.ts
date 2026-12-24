import {
  createPixiOrderedMaskUnits,
  PACKED_MASK_UNIT_BACKING_BYTES,
} from "./pixi-ordered-mask-units";
import {
  pickEncodedMaskAtPoint,
  pickPackedMaskAtPoint,
} from "./packed-mask-picker";
import { createPixiMaskScreenStrokeRenderer } from "#renderers/pixi-mask-screen-stroke";
import { resolveDisplayPixelRatio } from "#media/display-pixel-ratio";
import {
  pickDetectionByMaskId,
  pickDetectionAtPoint as pickDetectionAtPointCpu,
} from "supervision-js-core";
import {
  createPreparedRenderWindow,
  PreparedRenderFrameMaskStatus,
  type PreparedMaskFrame,
  type PreparedRenderTimelineContext,
} from "#render-preparation/prepared-render-window";
import {
  IdMaskTextureFormat,
  PreparedMaskFrameKind,
  readIdMaskRasterValue,
  type PreparedIdMaskFrame,
  type PreparedRegionMaskCoverageEntry,
  type PreparedRegionMaskCoverageFrame,
  type PreparedRgbaMaskFrame,
} from "#render-preparation/mask-frame-artifact";
import type { BufferedDetectionTimeline } from "supervision-js-core";
import type {
  DetectionPickOptions,
  DetectionFrame,
  DetectionPickPoint,
  DetectionPickResult,
} from "supervision-js-core";
import type { MaskHaloStyle, MaskStyle } from "supervision-js-core";
import { RenderPreparationArtifactKind } from "#types/render-preparation";
import type {
  RenderPreparationMaskFrameOptions,
  RenderPreparationOptions,
  ResolvedRenderPreparationGateThresholds,
} from "#types/render-preparation";
import type {
  InjectedMeshConstructor,
  InjectedMeshGeometryConstructor,
  InjectedShaderFactory,
} from "#renderers/injected-pixi";
import type { PresentedFrameId } from "./presented-frame-channel";
import type { SerializableMaskInstruction } from "#render-preparation/mask-preparation-worker-protocol";
import { resolveMaskStyleOpacity } from "supervision-js-core";
import { createPixiIdMaskShaderRenderer } from "./pixi-id-mask-shader";
import {
  buildMaskHaloPalette,
  createPixiMaskHaloRenderer,
  resolvePaintedMaskHalo,
} from "./pixi-mask-halo";
import type { MaskHaloPassGroup, PixiMaskHaloRenderer } from "./pixi-mask-halo";
import type {
  BufferImageSource as PixiBufferImageSource,
  Container as PixiContainer,
  Graphics as PixiGraphics,
  ImageSource as PixiImageSource,
  Mesh as PixiMesh,
  Sprite as PixiSprite,
  Texture as PixiTexture,
  UniformGroup as PixiUniformGroup,
} from "pixi.js";

const TEXTURE_ROW_ALIGNMENT_BYTES = 4;

type ImageSourceConstructor = new (options: {
  autoGenerateMipmaps?: boolean;
  dynamic: boolean;
  height: number;
  resource: HTMLCanvasElement | ImageBitmap;
  scaleMode?: "linear" | "nearest";
  width: number;
}) => PixiImageSource;

export type BufferImageSourceConstructor = new (options: {
  autoGenerateMipmaps?: boolean;
  dynamic: boolean;
  format: IdMaskTextureFormat;
  height: number;
  resource: Uint8Array;
  scaleMode?: "linear" | "nearest";
  width: number;
}) => PixiBufferImageSource;

type TextureConstructor = new (options: {
  dynamic: boolean;
  source: PixiImageSource | PixiBufferImageSource;
}) => PixiTexture;
type TextureConstructorWithEmpty = TextureConstructor & {
  readonly EMPTY: PixiTexture;
};

type SpriteConstructor = new (options?: {
  texture?: PixiTexture;
}) => PixiSprite;

type ContainerConstructor = new () => PixiContainer;

type UniformGroupConstructor = new (
  uniforms: Record<
    string,
    | { type: "f32"; value: number }
    | { size?: number; type: "f32"; value: Float32Array }
    | { size?: number; type: "vec2<f32>" | "vec4<f32>"; value: Float32Array }
  >,
) => PixiUniformGroup;

/**
 * Whether the frame on screen can answer for detection ids. Hover, selection
 * and focus highlighting all cut their shapes out of the id raster, so a frame
 * that reaches the screen without one draws its whole picture while those three
 * have nothing to cut from.
 */
export enum PixiMaskLayerIdMaskStatus {
  /** A mask frame is on screen and carries no id raster. */
  Absent = "absent",
  /** No mask frame is on screen. */
  None = "none",
  /** The id raster is on screen. */
  Present = "present",
}

/**
 * What the mask layer has on screen after its last draw.
 *
 * `drawnFrameTime` is the detection frame the visible raster belongs to, and it
 * is the frame the rest of the present drew or the layer draws nothing.
 * `drawnFrameId` names the producer frame that raster was accepted for, and is
 * null on a draw the producer did not drive: a pull-path sample and a redraw at
 * a resting playhead both carry a media time and no frame identity.
 */
export interface PixiMaskLayerState {
  readonly drawnFrameTime: number | null;
  readonly drawnFrameKey: string | null;
  readonly drawnFrameId: PresentedFrameId | null;
  readonly idMaskStatus: PixiMaskLayerIdMaskStatus;
}

export interface PixiMaskLayer {
  createSprite(dimensions: {
    width: number;
    height: number;
  }): PixiContainer | PixiSprite;
  drawFrame(
    mediaTime: number,
    presentedFrameId?: PresentedFrameId | null,
    viewportScale?: number,
  ): void;
  redrawViewportStyles(viewportScale: number): void;
  /** The state the last drawFrame or clearFrame left on screen. */
  getDrawnState(): PixiMaskLayerState;
  /** Puts the media time in front of the cook without drawing it. */
  prepareFrame(mediaTime: number): void;
  clearFrame(): void;
  isArtifactPrepared(mediaTime: number): boolean;
  getArtifactRevision(mediaTime: number): number;
  /** Frames this layer's preparation has finished, counted up over its life. */
  getPreparationProgress(): number;
  /** Whether `waitForRenderPreparation` would wait, scheduling nothing. */
  needsRenderPreparationWait(
    mediaTime: number,
    options: ResolvedRenderPreparationGateThresholds,
  ): boolean;
  waitForRenderPreparation(
    mediaTime: number,
    options: ResolvedRenderPreparationGateThresholds,
    signal?: AbortSignal,
  ): Promise<void>;
  pickDetectionAtPoint(
    point: DetectionPickPoint,
    mediaTime: number,
    options?: DetectionPickOptions,
  ): DetectionPickResult | null;
  /**
   * The raster on screen, for a caller drawing the same detection frame it
   * belongs to. Both of these are read by layers that pair the raster to
   * detections by position, so a raster from any other frame pairs one frame's
   * silhouettes to another frame's detections.
   */
  getActiveIdMaskFrameTexture(
    detectionFrameTime: number | null,
  ): PixiActiveIdMaskFrameTexture | null;
  getActiveRegionMaskCoverage(
    detectionFrameTime: number | null,
  ): PixiActiveRegionMaskCoverage | null;
  setPlaybackActive(active: boolean): void;
  setTimelineContext(context: PreparedRenderTimelineContext): void;
  setRasterDisplay(display: IdMaskDisplayBox, resolutionScale?: number): void;
  setViewportScale(scale: number): void;
  setMaskStyle(maskStyle: MaskStyle | null | undefined): void;
  setMaskHaloStyle(maskHaloStyle: MaskHaloStyle | null | undefined): void;
  /**
   * Whether the mask fill reaches the screen. Preparation runs either way, so
   * consumers of the id raster still get an artifact while the fill is off.
   */
  setFillVisible(visible: boolean): void;
  destroy(): void;
}

/**
 * Cook-only style for consumers that read detection ids out of the raster
 * instead of drawing the fill. Ids come from the detection index, so the colour
 * and alpha here never reach the screen.
 */
export const ID_MASK_PREPARATION_STYLE: MaskStyle = {
  artifactKey: "id-mask-preparation",
  resolve: (detection) =>
    detection.mask
      ? { alpha: 1, color: 0xffffff, mask: detection.mask }
      : undefined,
};

export type IdMaskDisplayBox = NonNullable<
  RenderPreparationMaskFrameOptions["display"]
>;

export interface PixiActiveIdMaskFrameTexture {
  readonly frame: PreparedIdMaskFrame;
  readonly texture: PixiTexture;
}

export interface PixiActiveRegionMaskCoverage {
  readonly frame: PreparedRegionMaskCoverageFrame;
  getTexture(entry: PreparedRegionMaskCoverageEntry): PixiTexture | undefined;
}

export function createPixiMaskLayer(options: {
  readonly artifactKind?: RenderPreparationArtifactKind;
  readonly orderedContainer?: PixiContainer;
  readonly BufferImageSource?: BufferImageSourceConstructor;
  readonly Container?: ContainerConstructor;
  readonly Graphics?: new () => PixiGraphics;
  readonly ImageSource: ImageSourceConstructor;
  readonly Mesh?: InjectedMeshConstructor<PixiMesh>;
  readonly MeshGeometry?: InjectedMeshGeometryConstructor;
  readonly Shader?: InjectedShaderFactory;
  readonly Sprite: SpriteConstructor;
  readonly Texture: TextureConstructorWithEmpty;
  readonly UniformGroup?: UniformGroupConstructor;
  readonly Rectangle?: new (
    x: number,
    y: number,
    width: number,
    height: number,
  ) => unknown;
  readonly BlurFilter?: new (options: {
    strength: number;
    quality?: number;
  }) => { strength: number };
  readonly detectionTimeline: BufferedDetectionTimeline;
  readonly maskHaloStyle?: MaskHaloStyle | null;
  readonly maskStyle: MaskStyle;
  /**
   * Fires whenever what the window covers may have changed. `masksLeft` says
   * the layer took masks off the screen outside a draw, so the screen needs
   * a new render even though what the window covers did not move.
   */
  readonly onPreparedWindowChange?: (masksLeft?: boolean) => void;
  /** Detaches other layers borrowing a mask texture before its owner releases it. */
  readonly onTextureEvicted?: (texture: PixiTexture) => void;
  /**
   * Whether the renderer takes a single-channel upload whose rows are not on a
   * four-byte boundary. Answered when the first raster is uploaded, since the
   * renderer this scene ends up with is not known when the layer is built.
   */
  readonly acceptsUnalignedTextureRows?: () => boolean;
  readonly renderPreparation?: RenderPreparationOptions;
  /**
   * Keeps ordered masks on screen while the frame they belong to is prepared
   * again, instead of taking them all off until it is. Only for a scene that
   * draws on demand: a scene that presents producer frames clears them.
   */
  readonly keepFrameWhilePrepared?: boolean;
  readonly resolveInstructions?: (options: {
    readonly frame: import("supervision-js-core").DetectionFrame;
    readonly maskStyle: MaskStyle;
    readonly mediaTime: number;
  }) => readonly SerializableMaskInstruction[];
}): PixiMaskLayer {
  let currentMaskStyle = options.maskStyle;
  let orderedUnits: ReturnType<typeof createPixiOrderedMaskUnits> | undefined;
  let activeDetectionFrame: DetectionFrame | undefined;
  let activeViewportScale = 1;
  let mediaHeight = 0;
  let mediaWidth = 0;
  let idMaskRenderer:
    ReturnType<typeof createPixiIdMaskShaderRenderer> | undefined;
  let haloRenderer: PixiMaskHaloRenderer | undefined;
  let currentMaskHaloStyle: MaskHaloStyle | null =
    options.maskHaloStyle ?? null;
  let maskSprite: PixiSprite | undefined;
  let maskContainer: PixiContainer | undefined;
  let screenStrokeRenderer:
    ReturnType<typeof createPixiMaskScreenStrokeRenderer> | undefined;
  let visibleMaskFrameKey: string | null = null;
  let activeIdMaskFrame: PreparedIdMaskFrame | null = null;
  let activeRgbaMaskFrame: PreparedRgbaMaskFrame | null = null;
  let maskOpacity = resolveMaskStyleOpacity(options.maskStyle);
  let isFillVisible = true;
  let visibleMaskMediaTime: number | null = null;
  let visibleMaskFrameId: PresentedFrameId | null = null;
  /** The frame on screen, kept there while the window prepares it again. */
  let heldFrameKey: string | null = null;
  let isDestroyed = false;
  const maskTextures = new Map<string, PixiTexture>();
  const haloTextures = new Map<string, PixiTexture>();
  const regionMaskTextures = new Map<string, Map<number, PixiTexture>>();
  const maskFrameOptions = options.renderPreparation?.maskFrame;
  const capsRasterToDisplay = maskFrameOptions?.display !== undefined;
  let rasterDisplay = maskFrameOptions?.display;
  let rasterResolutionScale = 1;
  let strokeViewportScale: number | undefined;
  const preparedRenderWindow = createPreparedRenderWindow({
    artifactKind: options.artifactKind,
    independentMasks: options.orderedContainer !== undefined,
    detectionTimeline: options.detectionTimeline,
    maskStyle: options.maskStyle,
    onMaskFrameEvicted(key) {
      if (holdVisibleFrame(key)) return;
      orderedUnits?.releaseFrame(key);
      destroyTexture(key);

      if (key === visibleMaskFrameKey) {
        hideSprite();
      }
    },
    onPreparedWindowChange() {
      if (isDestroyed) return;
      // A cook that failed for good leaves nothing to draw the held masks
      // from, and nothing in what the window covers moves to draw them again.
      const masksLeft = heldFrameKey !== null && !getHeldFrameInstructions();
      if (masksLeft) hideSprite();
      options.onPreparedWindowChange?.(masksLeft);
    },
    onMaskFramesCleared() {
      if (holdVisibleFrame(visibleMaskFrameKey)) {
        destroyTextures(heldFrameKey);
        return;
      }
      orderedUnits?.clear();
      destroyTextures();
      hideSprite();
    },
    renderPreparation: options.renderPreparation,
    resolveInstructions: options.resolveInstructions,
    resolveMaxRasterWidth,
    resolveMaskFrameBackingBytes,
    resolveMaskDisplayWidth,
  });

  return {
    createSprite({ width, height }) {
      mediaWidth = width;
      mediaHeight = height;
      maskSprite = new options.Sprite();
      maskSprite.alpha = maskOpacity;
      maskSprite.visible = false;
      maskSprite.width = mediaWidth;
      maskSprite.height = mediaHeight;

      if (
        options.orderedContainer &&
        options.BufferImageSource &&
        options.Mesh &&
        options.MeshGeometry &&
        options.Shader &&
        options.UniformGroup
      ) {
        orderedUnits = createPixiOrderedMaskUnits({
          ...options,
          BufferImageSource: options.BufferImageSource,
          Mesh: options.Mesh,
          MeshGeometry: options.MeshGeometry,
          Shader: options.Shader,
          UniformGroup: options.UniformGroup,
          container: options.orderedContainer,
          mediaHeight,
          mediaWidth,
        });
      }
      idMaskRenderer = createIdMaskRenderer();
      idMaskRenderer?.setOpacity(maskOpacity);
      haloRenderer = createHaloRenderer();
      // Halo alpha is resolved from MaskHaloStyle per detection. It must not
      // inherit the independent mask renderer's global opacity.
      haloRenderer?.setOpacity(1);

      if (!idMaskRenderer || !options.Container) {
        return maskSprite;
      }

      maskContainer = new options.Container();

      // The halo draws beneath the mask so the glow bleeds outward from the
      // silhouette while fills and borders stay crisp on top.
      if (haloRenderer) {
        maskContainer.addChild(haloRenderer.display);
      }

      maskContainer.addChild(maskSprite, idMaskRenderer.mesh);

      return maskContainer;
    },

    drawFrame(mediaTime, presentedFrameId = null, viewportScale = 1) {
      const preparedFrame = preparedRenderWindow.getFrame(mediaTime);

      if (preparedFrame?.maskFrame) {
        releaseHeldFrame();
        activeDetectionFrame = preparedFrame.detectionFrame;
        activeViewportScale = viewportScale;
        showMaskFrame(
          preparedFrame.maskFrame,
          preparedFrame.detectionFrame.mediaTime,
          presentedFrameId,
          viewportScale,
        );
        return;
      }

      if (
        preparedFrame?.key === heldFrameKey &&
        preparedFrame.maskStatus === PreparedRenderFrameMaskStatus.Pending &&
        repaintHeldFrame(viewportScale)
      ) {
        return;
      }

      hideSprite();
    },

    redrawViewportStyles(viewportScale) {
      if (!isFillVisible) return;
      if (heldFrameKey !== null) {
        if (!repaintHeldFrame(viewportScale)) hideSprite();
        return;
      }
      const frame = activeIdMaskFrame ?? activeRgbaMaskFrame;
      if (frame) {
        if (orderedUnits) {
          activeViewportScale = viewportScale;
          renderOrderedMasks(frame, viewportScale);
        } else screenStrokeRenderer?.render(frame, viewportScale);
      }
    },

    getDrawnState() {
      return {
        drawnFrameTime: visibleMaskMediaTime,
        drawnFrameKey: visibleMaskFrameKey,
        drawnFrameId: visibleMaskFrameId,
        idMaskStatus: resolveIdMaskStatus(),
      };
    },

    prepareFrame(mediaTime) {
      preparedRenderWindow.getFrame(mediaTime);
    },

    clearFrame() {
      hideSprite();
    },

    isArtifactPrepared(mediaTime) {
      return preparedRenderWindow.isArtifactPrepared(mediaTime);
    },

    getArtifactRevision(mediaTime) {
      return preparedRenderWindow.getArtifactRevision(mediaTime);
    },

    getPreparationProgress() {
      return preparedRenderWindow.getPreparationProgress();
    },

    needsRenderPreparationWait(mediaTime, gateOptions) {
      return preparedRenderWindow.needsPlaybackGateWait(mediaTime, gateOptions);
    },

    waitForRenderPreparation(mediaTime, gateOptions, signal) {
      return preparedRenderWindow.waitForReady(mediaTime, gateOptions, signal);
    },

    pickDetectionAtPoint(point, mediaTime, pickOptions = {}) {
      const preparedFrame = preparedRenderWindow.getFrame(mediaTime);
      const maskFrame = preparedFrame?.maskFrame;

      // A frame cooked again after a change still has its masks. Answer from
      // their runs what the packed coverage will answer once the cook lands,
      // with the instructions that cook works from.
      if (
        options.orderedContainer &&
        preparedFrame?.maskStatus === PreparedRenderFrameMaskStatus.Pending
      ) {
        const pending =
          preparedRenderWindow.getPendingMaskInstructions(mediaTime);
        return pending
          ? pickEncodedMaskAtPoint(
              pending.frame,
              pending.instructions,
              point,
              { height: mediaHeight, width: mediaWidth },
              pickOptions,
            )
          : null;
      }

      if (!preparedFrame || !maskFrame) {
        return null;
      }

      if (options.orderedContainer) {
        return pickPackedMaskAtPoint(
          preparedFrame.detectionFrame,
          maskFrame.packedMaskCoverage ?? [],
          point,
          { height: mediaHeight, width: mediaWidth },
          pickOptions,
        );
      }

      if (maskFrame.kind !== PreparedMaskFrameKind.IdMask) {
        return pickDetectionAtPointCpu(preparedFrame.detectionFrame, point, {
          filter: (detection) => detection.mask !== undefined,
          maskMediaDimensions: { height: mediaHeight, width: mediaWidth },
        });
      }

      if (mediaWidth <= 0 || mediaHeight <= 0) {
        return null;
      }

      const x = Math.floor((point.x / mediaWidth) * maskFrame.width);
      const y = Math.floor((point.y / mediaHeight) * maskFrame.height);

      if (x < 0 || y < 0 || x >= maskFrame.width || y >= maskFrame.height) {
        return null;
      }

      return pickDetectionByMaskId(
        preparedFrame.detectionFrame,
        readIdMaskRasterValue(maskFrame, x, y),
        point,
      );
    },

    getActiveIdMaskFrameTexture(detectionFrameTime) {
      if (!activeIdMaskFrame || detectionFrameTime !== visibleMaskMediaTime) {
        return null;
      }

      const texture = getTexture(activeIdMaskFrame);

      return texture ? { frame: activeIdMaskFrame, texture } : null;
    },

    getActiveRegionMaskCoverage(detectionFrameTime) {
      const coverage =
        activeIdMaskFrame?.regionMaskCoverage ??
        activeRgbaMaskFrame?.regionMaskCoverage;

      if (
        !coverage ||
        !visibleMaskFrameKey ||
        heldFrameKey !== null ||
        detectionFrameTime !== visibleMaskMediaTime
      ) {
        return null;
      }

      const frameKey = visibleMaskFrameKey;

      return {
        frame: coverage,
        getTexture: (entry) => getRegionMaskTexture(frameKey, entry),
      };
    },

    setPlaybackActive(active) {
      preparedRenderWindow.setPlaybackActive(active);
    },

    setRasterDisplay(display, resolutionScale = 1) {
      if (isDestroyed) return;
      const previousWidth = resolveMaxRasterWidth();
      const previousPixelRatio = resolveStrokePixelRatio();
      const pixelRatio = resolveDisplayPixelRatio(display) * resolutionScale;
      rasterDisplay = display;
      rasterResolutionScale = resolutionScale;
      idMaskRenderer?.setStrokePixelRatio(pixelRatio);
      if (pixelRatio !== previousPixelRatio) redrawOrderedMasks();
      const nextWidth = resolveMaxRasterWidth();
      if (mediaWidth > 0 && previousWidth !== nextWidth) {
        preparedRenderWindow.invalidateRasterSize();
      }
    },

    setViewportScale(scale) {
      if (isDestroyed || scale <= 0 || scale === strokeViewportScale) return;
      strokeViewportScale = scale;
      preparedRenderWindow.invalidateMaskDisplayWidth();
    },

    setTimelineContext(context) {
      preparedRenderWindow.setTimelineContext(context);
    },

    setMaskStyle(nextMaskStyle) {
      if (nextMaskStyle !== undefined) {
        if (nextMaskStyle) currentMaskStyle = nextMaskStyle;
        maskOpacity = resolveMaskStyleOpacity(nextMaskStyle);
        applyMaskOpacity();
      }

      preparedRenderWindow.setMaskStyle(nextMaskStyle);
      refreshHalo();
      redrawOrderedMasks();
    },

    setMaskHaloStyle(nextMaskHaloStyle) {
      if (nextMaskHaloStyle === undefined) {
        return;
      }

      currentMaskHaloStyle = nextMaskHaloStyle;
      refreshHalo();
    },

    setFillVisible(visible) {
      isFillVisible = visible;

      if (!visible) {
        hideFill();
      }
    },

    destroy() {
      if (isDestroyed) {
        return;
      }

      isDestroyed = true;
      releaseHeldFrame();
      preparedRenderWindow.destroy();
      destroyTextures();
      orderedUnits?.clear();
      idMaskRenderer?.destroy();
      screenStrokeRenderer?.destroy();
      haloRenderer?.destroy();
    },
  };

  function showMaskFrame(
    maskFrame: PreparedMaskFrame,
    mediaTime: number,
    presentedFrameId: PresentedFrameId | null,
    viewportScale: number,
  ) {
    visibleMaskMediaTime = mediaTime;
    visibleMaskFrameKey = maskFrame.key;
    visibleMaskFrameId = presentedFrameId;
    activeIdMaskFrame =
      maskFrame.kind === PreparedMaskFrameKind.IdMask ? maskFrame : null;
    activeRgbaMaskFrame =
      maskFrame.kind === PreparedMaskFrameKind.RgbaImage ? maskFrame : null;

    // A halo-only presentation turns the fill off and still draws a glow.
    refreshHalo();

    if (!isFillVisible) {
      hideFill();
      return;
    }

    if (orderedUnits) {
      // The ordered render paints every unit it keeps and destroys the rest.
      // Hiding them all first would toggle the visibility of every mask on
      // each draw, and Pixi would rebuild their render instructions each time.
      hideFill({ keepOrderedUnits: true });
      if (!renderOrderedMasks(maskFrame, viewportScale)) orderedUnits.hide();
      return;
    }

    if (
      !screenStrokeRenderer &&
      maskFrame.screenStrokes?.length &&
      options.Graphics
    ) {
      screenStrokeRenderer = createPixiMaskScreenStrokeRenderer({
        Graphics: options.Graphics,
        mediaWidth,
        mediaHeight,
      });
      screenStrokeRenderer.display.alpha = maskOpacity;
      maskContainer?.addChild(screenStrokeRenderer.display);
    }
    screenStrokeRenderer?.render(maskFrame, viewportScale);

    if (maskFrame.kind === PreparedMaskFrameKind.IdMask && idMaskRenderer) {
      showIdMaskFrame(maskFrame);
      return;
    }

    showRgbaMaskFrame(maskFrame);
  }

  /** Paints the frame's ordered units; false when there was nothing to paint them from. */
  function renderOrderedMasks(
    maskFrame: PreparedMaskFrame,
    viewportScale: number,
  ): boolean {
    if (!orderedUnits || !activeDetectionFrame || visibleMaskMediaTime === null)
      return false;
    const frame = activeDetectionFrame;
    orderedUnits.render(
      maskFrame.key,
      frame,
      maskFrame.packedMaskCoverage ?? [],
      (detectionIndex) => {
        const detection = frame.detections[detectionIndex];
        return detection
          ? currentMaskStyle.resolve(detection, {
              detectionIndex,
              frame,
              mediaTime: visibleMaskMediaTime!,
            })
          : undefined;
      },
      viewportScale,
      maskOpacity,
      resolveStrokePixelRatio(),
    );
    return true;
  }

  /** Paints the ordered masks on screen again after their paint changed. */
  function redrawOrderedMasks() {
    if (heldFrameKey !== null) {
      if (!repaintHeldFrame(activeViewportScale)) hideSprite();
      return;
    }
    const activeFrame = activeIdMaskFrame ?? activeRgbaMaskFrame;
    if (activeFrame && orderedUnits && isFillVisible)
      renderOrderedMasks(activeFrame, activeViewportScale);
  }

  /**
   * The window let go of the frame on screen to prepare it again. Its ordered
   * masks stay drawn until the replacement is, so an unchanged mask never
   * leaves the screen only to come back.
   */
  function holdVisibleFrame(key: string | null) {
    if (
      isDestroyed ||
      !options.keepFrameWhilePrepared ||
      !orderedUnits ||
      !isFillVisible ||
      key === null ||
      key !== visibleMaskFrameKey
    )
      return false;
    heldFrameKey = key;
    // Region coverage is cut from each detection's own mask, which the held
    // paint does not check, so it goes as it does when nothing is held.
    destroyRegionMaskTextures(key);
    return true;
  }

  /**
   * What a press picks from while the held frame is prepared again, and what
   * its cook will draw. Undefined once no cook is owed.
   */
  function getHeldFrameInstructions() {
    return visibleMaskMediaTime === null
      ? undefined
      : preparedRenderWindow.getPendingMaskInstructions(visibleMaskMediaTime);
  }

  /**
   * Draws the held masks from the instructions a press picks from, so a mask
   * stays on screen only where a press picks it. False when nothing is left to
   * draw. Once a held mask leaves or moves in the order, the id raster of its
   * cook no longer names the masks on screen. It is then dropped as it is
   * when nothing is held: halo, focus, hover and selection lose it.
   */
  function repaintHeldFrame(viewportScale: number) {
    const pending = getHeldFrameInstructions();
    if (!pending || !orderedUnits || !isFillVisible) return false;
    const { frame } = pending;
    const mediaTime = visibleMaskMediaTime!;
    activeViewportScale = viewportScale;
    const { drawn, idsHold } = orderedUnits.repaint(
      frame,
      pending.instructions,
      (detectionIndex) => {
        const detection = frame.detections[detectionIndex];
        return detection
          ? currentMaskStyle.resolve(detection, {
              detectionIndex,
              frame,
              mediaTime,
            })
          : undefined;
      },
      viewportScale,
      maskOpacity,
      resolveStrokePixelRatio(),
    );
    if (drawn === 0) return false;
    if (!idsHold && (activeIdMaskFrame || activeRgbaMaskFrame)) {
      activeIdMaskFrame = null;
      activeRgbaMaskFrame = null;
      destroyTexture(heldFrameKey!);
    }
    // The halo is resolved from the frame on screen, which may have changed.
    refreshHalo();
    return true;
  }

  /** Ends the hold: the held masks and the textures of their cook go. */
  function releaseHeldFrame() {
    if (heldFrameKey === null) return;
    const key = heldFrameKey;
    heldFrameKey = null;
    orderedUnits?.releaseFrame(key);
    destroyTexture(key);
  }

  function resolveStrokePixelRatio() {
    return rasterDisplay
      ? resolveDisplayPixelRatio(rasterDisplay) * rasterResolutionScale
      : 1;
  }

  function resolveIdMaskStatus() {
    if (activeIdMaskFrame) {
      return PixiMaskLayerIdMaskStatus.Present;
    }

    return activeRgbaMaskFrame || heldFrameKey !== null
      ? PixiMaskLayerIdMaskStatus.Absent
      : PixiMaskLayerIdMaskStatus.None;
  }

  function getTexture(maskFrame: PreparedMaskFrame) {
    const existingTexture = maskTextures.get(maskFrame.key);

    if (existingTexture) {
      return existingTexture;
    }

    const source = createTextureSource(maskFrame);

    if (!source) {
      return undefined;
    }

    const texture = new options.Texture({ dynamic: false, source });

    maskTextures.set(maskFrame.key, texture);

    return texture;
  }

  function resolveMaskDisplayWidth() {
    if (strokeViewportScale !== undefined && mediaWidth > 0) {
      return mediaWidth * strokeViewportScale;
    }
    const display = rasterDisplay;
    if (!display || mediaWidth <= 0 || mediaHeight <= 0) return undefined;
    const fit = Math.min(
      display.boxWidth / mediaWidth,
      display.boxHeight / mediaHeight,
    );
    return fit > 0 ? mediaWidth * fit : undefined;
  }

  /** Mask detail follows the annotation capture density. */
  function resolveMaxRasterWidth() {
    const display = rasterDisplay;
    const artifactKind =
      options.artifactKind ?? RenderPreparationArtifactKind.MaskFrame;

    if (
      !display ||
      !capsRasterToDisplay ||
      artifactKind !== RenderPreparationArtifactKind.MaskFrame ||
      mediaWidth <= 0 ||
      mediaHeight <= 0
    ) {
      return undefined;
    }

    const fit = Math.min(
      display.boxWidth / mediaWidth,
      display.boxHeight / mediaHeight,
    );
    const pixelRatio = resolveDisplayPixelRatio(display);

    return fit > 0 && pixelRatio > 0
      ? alignRasterWidth(
          Math.ceil(mediaWidth * fit * pixelRatio * rasterResolutionScale),
        )
      : undefined;
  }

  /**
   * An unaligned single-channel upload is paid for in four channels, so a width
   * off the boundary costs four times the raster.
   */
  function alignRasterWidth(rasterWidth: number) {
    if (options.acceptsUnalignedTextureRows?.() === true) {
      return rasterWidth;
    }

    return Math.max(
      TEXTURE_ROW_ALIGNMENT_BYTES,
      Math.floor(rasterWidth / TEXTURE_ROW_ALIGNMENT_BYTES) *
        TEXTURE_ROW_ALIGNMENT_BYTES,
    );
  }

  function needsFourChannelIds(width: number) {
    return (
      width % TEXTURE_ROW_ALIGNMENT_BYTES !== 0 &&
      options.acceptsUnalignedTextureRows?.() !== true
    );
  }

  function resolveMaskFrameBackingBytes(maskFrame: PreparedMaskFrame) {
    const pixels = maskFrame.width * maskFrame.height;
    // Reserve backing before upload: drawn frames keep these resources until eviction.
    let bytes =
      maskFrame.kind === PreparedMaskFrameKind.IdMask
        ? pixels * (needsFourChannelIds(maskFrame.width) ? 8 : 1)
        : pixels * 4;
    for (const entry of maskFrame.packedMaskCoverage ?? []) {
      bytes += entry.data.byteLength + PACKED_MASK_UNIT_BACKING_BYTES;
    }
    for (const entry of maskFrame.regionMaskCoverage?.entries ?? []) {
      bytes += entry.width * entry.height * 8;
    }
    if (
      maskFrame.kind === PreparedMaskFrameKind.RgbaImage &&
      maskFrame.idMaskPlane
    ) {
      bytes += maskFrame.idMaskPlane.width * maskFrame.idMaskPlane.height * 8;
    }
    return bytes;
  }

  function createTextureSource(maskFrame: PreparedMaskFrame) {
    if (maskFrame.kind !== PreparedMaskFrameKind.IdMask) {
      return new options.ImageSource({
        autoGenerateMipmaps: false,
        dynamic: false,
        height: maskFrame.height,
        resource: maskFrame.source,
        scaleMode: "linear",
        width: maskFrame.width,
      });
    }

    const BufferImageSource = options.BufferImageSource;

    if (!BufferImageSource) {
      return undefined;
    }

    const needsFourChannels = needsFourChannelIds(maskFrame.width);

    return new BufferImageSource({
      autoGenerateMipmaps: false,
      dynamic: false,
      format: needsFourChannels
        ? IdMaskTextureFormat.Rgba8
        : IdMaskTextureFormat.R8,
      height: maskFrame.height,
      resource: needsFourChannels
        ? expandIdsToRgba(maskFrame.raster)
        : maskFrame.raster,
      scaleMode: "nearest",
      width: maskFrame.width,
    });
  }

  function showRgbaMaskFrame(maskFrame: PreparedMaskFrame) {
    const texture = getTexture(maskFrame);

    if (!maskSprite || !texture) {
      return;
    }

    maskSprite.texture = texture;
    applyMaskOpacity();
    maskSprite.width = mediaWidth;
    maskSprite.height = mediaHeight;
    maskSprite.visible = true;
    idMaskRenderer?.hide();
  }

  function showIdMaskFrame(
    maskFrame: Extract<
      PreparedMaskFrame,
      { readonly kind: PreparedMaskFrameKind.IdMask }
    >,
  ) {
    const texture = getTexture(maskFrame);

    if (!idMaskRenderer || !maskSprite || !texture) {
      return;
    }

    maskSprite.visible = false;
    idMaskRenderer.render(maskFrame, texture, resolveStrokePixelRatio());
  }

  function hideFill(options: { readonly keepOrderedUnits?: boolean } = {}) {
    if (maskSprite) {
      maskSprite.visible = false;
    }

    idMaskRenderer?.hide();
    screenStrokeRenderer?.hide();
    if (!options.keepOrderedUnits) orderedUnits?.hide();
  }

  /**
   * Everything the layer hands other layers is a view of the raster on screen,
   * so a draw that puts none up has to drop them all in the same step.
   */
  function hideSprite() {
    releaseHeldFrame();
    visibleMaskMediaTime = null;
    visibleMaskFrameKey = null;
    visibleMaskFrameId = null;
    activeDetectionFrame = undefined;
    activeIdMaskFrame = null;
    activeRgbaMaskFrame = null;
    hideFill();
    haloRenderer?.hide();
  }

  function applyMaskOpacity() {
    if (maskSprite) {
      maskSprite.alpha = maskOpacity;
    }

    idMaskRenderer?.setOpacity(maskOpacity);
    if (screenStrokeRenderer) screenStrokeRenderer.display.alpha = maskOpacity;
  }

  function destroyTexture(key: string) {
    destroyHaloTexture(key);
    destroyRegionMaskTextures(key);

    const texture = maskTextures.get(key);

    if (!texture) {
      return;
    }

    releaseTextureBindings(key, texture);
    maskTextures.delete(key);
    texture.destroy(true);
  }

  function destroyHaloTexture(key: string) {
    const texture = haloTextures.get(key);

    if (!texture) {
      return;
    }

    haloTextures.delete(key);
    releaseTextureBindings(key, texture);
    texture.destroy(true);
  }

  function destroyRegionMaskTextures(key: string) {
    const textures = regionMaskTextures.get(key);

    if (!textures) {
      return;
    }

    regionMaskTextures.delete(key);

    for (const texture of textures.values()) {
      releaseTextureBindings(key, texture);
      texture.destroy(true);
    }
  }

  /** All textures, or all but those of the frame `keepKey` names. */
  function destroyTextures(keepKey: string | null = null) {
    if (keepKey !== null) {
      for (const key of new Set([
        ...maskTextures.keys(),
        ...haloTextures.keys(),
        ...regionMaskTextures.keys(),
      ]))
        if (key !== keepKey) destroyTexture(key);
      return;
    }

    releaseTextureBindings();

    for (const texture of maskTextures.values()) {
      releaseTextureBindings(undefined, texture);
      texture.destroy(true);
    }

    maskTextures.clear();

    for (const texture of haloTextures.values()) {
      releaseTextureBindings(undefined, texture);
      texture.destroy(true);
    }

    haloTextures.clear();

    for (const textures of regionMaskTextures.values()) {
      for (const texture of textures.values()) {
        releaseTextureBindings(undefined, texture);
        texture.destroy(true);
      }
    }

    regionMaskTextures.clear();
  }

  function releaseTextureBindings(key?: string, texture?: PixiTexture) {
    if (!texture || maskSprite?.texture === texture) {
      if (maskSprite) {
        maskSprite.texture = options.Texture.EMPTY;
      }
    }

    if (texture) {
      idMaskRenderer?.releaseTexture(texture.source);
      haloRenderer?.releaseTexture(texture.source);
      options.onTextureEvicted?.(texture);
    } else if (!key || visibleMaskFrameKey === key) {
      idMaskRenderer?.clearTexture();
    }
  }

  /**
   * The halo reads detection ids out of the red channel, which the id raster
   * already carries. Where preparation degraded to the RGBA composite the ids
   * ride along uncomposited, so they still need a texture built for them. The
   * halo mesh spans the media rect and samples this over 0..1, so the plane's
   * own capped size is what the texture is built at, not the composite's.
   */
  function getHaloTexture(maskFrame: PreparedRgbaMaskFrame) {
    const existingTexture = haloTextures.get(maskFrame.key);

    if (existingTexture) {
      return existingTexture;
    }

    const idMaskPlane = maskFrame.idMaskPlane;

    if (!idMaskPlane || typeof document === "undefined") {
      return undefined;
    }

    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");

    if (!context || typeof context.createImageData !== "function") {
      return undefined;
    }

    canvas.width = idMaskPlane.width;
    canvas.height = idMaskPlane.height;

    const imageData = context.createImageData(
      idMaskPlane.width,
      idMaskPlane.height,
    );

    for (let index = 0; index < idMaskPlane.data.length; index += 1) {
      const offset = index * 4;

      imageData.data[offset] = idMaskPlane.data[index]!;
      imageData.data[offset + 3] = 255;
    }

    context.putImageData(imageData, 0, 0);

    const texture = new options.Texture({
      dynamic: false,
      source: new options.ImageSource({
        autoGenerateMipmaps: false,
        dynamic: false,
        height: idMaskPlane.height,
        resource: canvas,
        scaleMode: "nearest",
        width: idMaskPlane.width,
      }),
    });

    haloTextures.set(maskFrame.key, texture);

    return texture;
  }

  function getRegionMaskTexture(
    frameKey: string,
    entry: PreparedRegionMaskCoverageEntry,
  ) {
    const textures = regionMaskTextures.get(frameKey) ?? new Map();
    const existingTexture = textures.get(entry.detectionIndex);

    if (existingTexture) {
      return existingTexture;
    }

    if (typeof document === "undefined") {
      return undefined;
    }

    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");

    if (!context) {
      return undefined;
    }

    canvas.width = entry.width;
    canvas.height = entry.height;

    const rgba = new Uint8ClampedArray(
      new ArrayBuffer(entry.width * entry.height * 4),
    );

    for (let index = 0; index < entry.data.length; index += 1) {
      const offset = index * 4;

      rgba[offset] = entry.data[index]!;
      rgba[offset + 3] = 255;
    }

    context.putImageData(new ImageData(rgba, entry.width, entry.height), 0, 0);

    const texture = new options.Texture({
      dynamic: false,
      source: new options.ImageSource({
        autoGenerateMipmaps: false,
        dynamic: false,
        height: entry.height,
        resource: canvas,
        scaleMode: "nearest",
        width: entry.width,
      }),
    });

    textures.set(entry.detectionIndex, texture);
    regionMaskTextures.set(frameKey, textures);

    return texture;
  }

  function renderHalo(
    maskFrame: { readonly height: number; readonly width: number },
    texture: PixiTexture,
  ) {
    if (!haloRenderer) {
      return;
    }

    const groups = resolveFrameHaloGroups();

    if (groups.length === 0) {
      haloRenderer.hide();
      return;
    }

    haloRenderer.render(maskFrame, texture, groups);
  }

  function refreshHalo() {
    if (activeIdMaskFrame) {
      const texture = getTexture(activeIdMaskFrame);

      if (texture) {
        renderHalo(activeIdMaskFrame, texture);
      }

      return;
    }

    if (activeRgbaMaskFrame) {
      const texture = getHaloTexture(activeRgbaMaskFrame);

      if (texture) {
        renderHalo(activeRgbaMaskFrame, texture);
        return;
      }
    }

    haloRenderer?.hide();
  }

  /**
   * Halo instructions resolve per frame from the live halo style rather than
   * being baked into the prepared artifact, so halo edits never invalidate
   * prepared mask pixels. Detections are grouped by their requested spread
   * and every group renders in its own blur pass, preserving each
   * detection's public spread contract.
   */
  function resolveFrameHaloGroups(): readonly MaskHaloPassGroup[] {
    if (visibleMaskMediaTime === null || !currentMaskHaloStyle) {
      return [];
    }

    const frame = options.detectionTimeline.selectFrame(visibleMaskMediaTime);

    if (!frame) {
      return [];
    }

    const bySpread = new Map<
      number,
      Map<number, { readonly alpha: number; readonly color: number }>
    >();

    for (const [detectionIndex, detection] of frame.detections.entries()) {
      const halo = resolvePaintedMaskHalo(currentMaskHaloStyle, detection, {
        detectionIndex,
        frame,
        mediaTime: visibleMaskMediaTime,
      });

      if (!halo) {
        continue;
      }

      let group = bySpread.get(halo.spread);

      if (!group) {
        group = new Map();
        bySpread.set(halo.spread, group);
      }

      group.set(detectionIndex + 1, { alpha: halo.alpha, color: halo.color });
    }

    return [...bySpread.entries()]
      .sort(([left], [right]) => left - right)
      .map(([spread, halos]) => ({
        palette: buildMaskHaloPalette(halos),
        spread,
      }));
  }

  function createHaloRenderer() {
    if (
      !options.BlurFilter ||
      !options.Container ||
      !options.Rectangle ||
      !options.Mesh ||
      !options.MeshGeometry ||
      !options.Shader ||
      !options.UniformGroup ||
      mediaWidth <= 0 ||
      mediaHeight <= 0
    ) {
      return undefined;
    }

    return createPixiMaskHaloRenderer({
      BlurFilter: options.BlurFilter,
      Container: options.Container,
      ImageSource: options.ImageSource,
      Mesh: options.Mesh,
      MeshGeometry: options.MeshGeometry,
      Rectangle: options.Rectangle,
      Shader: options.Shader,
      UniformGroup: options.UniformGroup,
      mediaHeight,
      mediaWidth,
    });
  }

  function createIdMaskRenderer() {
    if (
      !options.Mesh ||
      !options.MeshGeometry ||
      !options.Shader ||
      !options.UniformGroup
    ) {
      return undefined;
    }

    try {
      return createPixiIdMaskShaderRenderer({
        ImageSource: options.ImageSource,
        Mesh: options.Mesh,
        MeshGeometry: options.MeshGeometry,
        Shader: options.Shader,
        UniformGroup: options.UniformGroup,
        mediaHeight,
        mediaWidth,
      });
    } catch {
      return undefined;
    }
  }
}

/**
 * Ids in the red channel of four, for a renderer that will not take them one
 * byte per pixel. Four times the memory and a full pass over the raster, so it
 * runs only where the single-channel upload would be rejected.
 */
function expandIdsToRgba(ids: Uint8Array): Uint8Array<ArrayBuffer> {
  const rgba = new Uint8Array(new ArrayBuffer(ids.length * 4));

  for (let index = 0; index < ids.length; index += 1) {
    rgba[index * 4] = ids[index] ?? 0;
    rgba[index * 4 + 3] = 0xff;
  }

  return rgba;
}
