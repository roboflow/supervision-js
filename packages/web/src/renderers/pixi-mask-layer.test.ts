import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  IdMaskTextureFormat,
  PreparedMaskFrameKind,
} from "#render-preparation/mask-frame-artifact";
import { createPackedMaskCoverageEntries } from "#render-preparation/packed-mask-coverage";
import { RenderPreparationArtifactKind } from "#types/render-preparation";
import type { RenderPreparationMaskFrameOptions } from "#types/render-preparation";
import {
  BaseMaskStyle,
  encodeBinaryMask,
  type Detection,
  type MaskHaloStyle,
} from "supervision-js-core";

const preparedWindow = vi.hoisted(() => ({
  invalidateRasterSize: vi.fn(),
  invalidateMaskDisplayWidth: vi.fn(),
  frame: undefined as
    | {
        detectionFrame: { detections: Detection[]; mediaTime: number };
        key: string;
        maskFrame?: unknown;
        maskStatus: string;
      }
    | undefined,
  pending: undefined as unknown,
  options: undefined as
    | {
        onMaskFrameEvicted?: (key: string) => void;
        onMaskFramesCleared?: () => void;
        onPreparedWindowChange?: () => void;
        resolveMaxRasterWidth?: () => number | undefined;
        resolveMaskDisplayWidth?: () => number | undefined;
      }
    | undefined,
}));

vi.mock("#render-preparation/prepared-render-window", () => ({
  PreparedRenderFrameMaskStatus: {
    Disabled: "disabled",
    Empty: "empty",
    Pending: "pending",
    Prepared: "prepared",
  },
  createPreparedRenderWindow: vi.fn((options) => {
    preparedWindow.options = options;
    return {
      destroy: vi.fn(),
      getArtifactRevision: vi.fn(() => 0),
      getFrame: vi.fn(() => preparedWindow.frame),
      getPendingMaskInstructions: vi.fn(() => preparedWindow.pending),
      invalidateRasterSize: preparedWindow.invalidateRasterSize,
      invalidateMaskDisplayWidth: preparedWindow.invalidateMaskDisplayWidth,
      isArtifactPrepared: vi.fn(
        () => preparedWindow.frame?.maskStatus === "prepared",
      ),
      setMaskStyle: vi.fn(),
      setPlaybackActive: vi.fn(),
      setTimelineContext: vi.fn(),
      waitForReady: vi.fn(() => Promise.resolve()),
    };
  }),
}));

import {
  createPixiMaskLayer,
  PixiMaskLayerIdMaskStatus,
} from "#renderers/pixi-mask-layer";
import type { IdMaskDisplayBox } from "#renderers/pixi-mask-layer";

beforeEach(() => {
  preparedWindow.invalidateRasterSize.mockClear();
  preparedWindow.invalidateMaskDisplayWidth.mockClear();
  preparedWindow.frame = undefined;
  preparedWindow.pending = undefined;
  preparedWindow.options = undefined;
});

describe("pixi mask layer", () => {
  it("updates fallback CSS width during zoom without invalidating the ID raster", () => {
    const layer = createPixiMaskLayer({
      BufferImageSource: FakeBufferImageSource as never,
      ImageSource: FakeImageSource as never,
      Sprite: FakeSprite as never,
      Texture: FakeTexture as never,
      detectionTimeline: {} as never,
      maskStyle: new BaseMaskStyle(),
    });
    layer.createSprite({ height: 80, width: 120 });
    layer.setRasterDisplay({
      boxWidth: 60,
      boxHeight: 40,
      devicePixelRatio: 2,
    });
    expect(preparedWindow.options?.resolveMaskDisplayWidth?.()).toBe(60);
    layer.setViewportScale(0.5);
    layer.setViewportScale(1);
    layer.setViewportScale(1);
    expect(preparedWindow.options?.resolveMaskDisplayWidth?.()).toBe(120);
    expect(preparedWindow.invalidateMaskDisplayWidth).toHaveBeenCalledTimes(2);
    expect(preparedWindow.invalidateRasterSize).not.toHaveBeenCalled();
  });

  it("leaves the drawn frame alone when a cook lands, and draws it on the redraw", () => {
    const onPreparedWindowChange = vi.fn();
    const layer = createPixiMaskLayer({
      BufferImageSource: FakeBufferImageSource as never,
      ImageSource: FakeImageSource as never,
      Sprite: FakeSprite as never,
      Texture: FakeTexture as never,
      detectionTimeline: {} as never,
      maskStyle: new BaseMaskStyle(),
      onPreparedWindowChange,
    });

    layer.createSprite({ height: 80, width: 120 });
    preparedWindow.frame = {
      detectionFrame: { detections: [], mediaTime: 0.1 },
      key: "mask-frame",
      maskStatus: "pending",
    };
    layer.drawFrame(0.1);

    preparedWindow.frame = {
      ...preparedWindow.frame,
      maskFrame: idMaskFrame(),
      maskStatus: "prepared",
    };
    preparedWindow.options?.onPreparedWindowChange?.();

    expect(onPreparedWindowChange).toHaveBeenCalledOnce();
    expect(layer.getActiveIdMaskFrameTexture(0.1)).toBeNull();

    layer.drawFrame(0.1);

    expect(layer.getActiveIdMaskFrameTexture(0.1)?.frame.key).toBe(
      "mask-frame",
    );
  });

  it("takes a shown frame off screen when asked to clear", () => {
    const layer = createPixiMaskLayer({
      BufferImageSource: FakeBufferImageSource as never,
      ImageSource: FakeImageSource as never,
      Sprite: FakeSprite as never,
      Texture: FakeTexture as never,
      detectionTimeline: {} as never,
      maskStyle: new BaseMaskStyle(),
    });
    const sprite = layer.createSprite({ height: 80, width: 120 }) as FakeSprite;

    preparedWindow.frame = {
      detectionFrame: { detections: [], mediaTime: 0.1 },
      key: "mask-frame",
      maskFrame: idMaskFrame(),
      maskStatus: "prepared",
    };
    layer.drawFrame(0.1);

    expect(sprite.visible).toBe(true);

    layer.clearFrame();

    expect(sprite.visible).toBe(false);
    expect(layer.getActiveIdMaskFrameTexture(0.1)).toBeNull();
  });

  it.each([true, false])(
    "takes the previous mask off a pending frame while playback active is %s",
    (playbackActive) => {
      const layer = createPixiMaskLayer({
        BufferImageSource: FakeBufferImageSource as never,
        ImageSource: FakeImageSource as never,
        Sprite: FakeSprite as never,
        Texture: FakeTexture as never,
        detectionTimeline: detectionTimelineAt([0.1, 0.1333]),
        maskStyle: new BaseMaskStyle(),
      });
      const sprite = layer.createSprite({
        height: 80,
        width: 120,
      }) as FakeSprite;

      layer.setPlaybackActive(playbackActive);
      preparedWindow.frame = {
        detectionFrame: { detections: [], mediaTime: 0.1 },
        key: "mask-frame",
        maskFrame: idMaskFrame(),
        maskStatus: "prepared",
      };
      layer.drawFrame(0.1);

      preparedWindow.frame = {
        detectionFrame: { detections: [], mediaTime: 0.1333 },
        key: "owed-frame",
        maskStatus: "pending",
      };
      layer.drawFrame(0.1333);

      expect(sprite.visible).toBe(false);
      expect(layer.getDrawnState().drawnFrameTime).toBeNull();
      expect(layer.getActiveIdMaskFrameTexture(0.1)).toBeNull();
      expect(layer.getActiveRegionMaskCoverage(0.1)).toBeNull();
    },
  );

  it("draws no mask for a frame that has none, next to one that does", () => {
    const layer = createPixiMaskLayer({
      BufferImageSource: FakeBufferImageSource as never,
      ImageSource: FakeImageSource as never,
      Sprite: FakeSprite as never,
      Texture: FakeTexture as never,
      detectionTimeline: detectionTimelineAt([0.1, 0.1333]),
      maskStyle: new BaseMaskStyle(),
    });
    const sprite = layer.createSprite({ height: 80, width: 120 }) as FakeSprite;

    preparedWindow.frame = {
      detectionFrame: { detections: [], mediaTime: 0.1 },
      key: "mask-frame",
      maskFrame: idMaskFrame(),
      maskStatus: "prepared",
    };
    layer.drawFrame(0.1);

    preparedWindow.frame = {
      detectionFrame: { detections: [], mediaTime: 0.1333 },
      key: "empty-frame",
      maskStatus: "empty",
    };
    layer.drawFrame(0.1333);

    expect(sprite.visible).toBe(false);
  });

  it("names the producer frame the raster on screen was accepted for", () => {
    const layer = createPixiMaskLayer({
      BufferImageSource: FakeBufferImageSource as never,
      ImageSource: FakeImageSource as never,
      Sprite: FakeSprite as never,
      Texture: FakeTexture as never,
      detectionTimeline: detectionTimelineAt([0.1, 0.1333, 0.1667]),
      maskStyle: new BaseMaskStyle(),
    });

    layer.createSprite({ height: 80, width: 120 });
    preparedWindow.frame = {
      detectionFrame: { detections: [], mediaTime: 0.1 },
      key: "mask-frame",
      maskFrame: idMaskFrame(),
      maskStatus: "prepared",
    };
    layer.drawFrame(0.1, { index: 3, ticks: 3003 });

    expect(layer.getDrawnState()).toEqual({
      drawnFrameId: { index: 3, ticks: 3003 },
      drawnFrameKey: "mask-frame",
      drawnFrameTime: 0.1,
      idMaskStatus: PixiMaskLayerIdMaskStatus.Present,
    });

    // A redraw at a resting playhead draws the same frame and knows only its
    // time, so the raster stops naming a producer frame rather than naming the
    // wrong one.
    layer.drawFrame(0.1);

    expect(layer.getDrawnState()).toEqual({
      drawnFrameId: null,
      drawnFrameKey: "mask-frame",
      drawnFrameTime: 0.1,
      idMaskStatus: PixiMaskLayerIdMaskStatus.Present,
    });

    preparedWindow.frame = {
      detectionFrame: { detections: [], mediaTime: 0.1667 },
      key: "owed-frame",
      maskStatus: "pending",
    };
    layer.drawFrame(0.1667, { index: 4, ticks: 4004 });

    expect(layer.getDrawnState()).toEqual({
      drawnFrameId: null,
      drawnFrameKey: null,
      drawnFrameTime: null,
      idMaskStatus: PixiMaskLayerIdMaskStatus.None,
    });
  });

  it("refuses the raster to a layer drawing a different detection frame", () => {
    const layer = createPixiMaskLayer({
      BufferImageSource: FakeBufferImageSource as never,
      ImageSource: FakeImageSource as never,
      Sprite: FakeSprite as never,
      Texture: FakeTexture as never,
      detectionTimeline: {} as never,
      maskStyle: new BaseMaskStyle(),
    });
    const coverage = regionMaskCoverage();

    layer.createSprite({ height: 80, width: 120 });
    preparedWindow.frame = {
      detectionFrame: { detections: [], mediaTime: 0.1 },
      key: "mask-frame",
      maskFrame: { ...idMaskFrame(), regionMaskCoverage: coverage },
      maskStatus: "prepared",
    };
    layer.drawFrame(0.1);

    expect(layer.getActiveIdMaskFrameTexture(0.1)?.frame.key).toBe(
      "mask-frame",
    );
    expect(layer.getActiveRegionMaskCoverage(0.1)?.frame).toBe(coverage);

    // The focus, interaction and region layers all pair this raster to
    // detections by position, so one drawn for another frame pairs one frame's
    // silhouettes to another frame's detections.
    expect(layer.getActiveIdMaskFrameTexture(0.1333)).toBeNull();
    expect(layer.getActiveRegionMaskCoverage(0.1333)).toBeNull();
    expect(layer.getActiveIdMaskFrameTexture(null)).toBeNull();
    expect(layer.getActiveRegionMaskCoverage(null)).toBeNull();
  });

  it("drops the region coverage with the raster it belongs to", () => {
    const layer = createPixiMaskLayer({
      BufferImageSource: FakeBufferImageSource as never,
      ImageSource: FakeImageSource as never,
      Sprite: FakeSprite as never,
      Texture: FakeTexture as never,
      detectionTimeline: detectionTimelineAt([0.1, 0.1333, 0.1667]),
      maskStyle: new BaseMaskStyle(),
    });
    const coverage = regionMaskCoverage();

    layer.createSprite({ height: 80, width: 120 });
    preparedWindow.frame = {
      detectionFrame: { detections: [], mediaTime: 0.1 },
      key: "mask-frame",
      maskFrame: { ...idMaskFrame(), regionMaskCoverage: coverage },
      maskStatus: "prepared",
    };
    layer.drawFrame(0.1);

    preparedWindow.frame = {
      detectionFrame: { detections: [], mediaTime: 0.1667 },
      key: "owed-frame",
      maskStatus: "pending",
    };
    layer.drawFrame(0.1667);

    expect(layer.getActiveRegionMaskCoverage(0.1)).toBeNull();
    expect(layer.getActiveRegionMaskCoverage(0.1667)).toBeNull();
  });

  it("leaves the frame on screen whole while a later frame is prefetched", () => {
    const layer = createPixiMaskLayer({
      BufferImageSource: FakeBufferImageSource as never,
      ImageSource: FakeImageSource as never,
      Sprite: FakeSprite as never,
      Texture: FakeTexture as never,
      detectionTimeline: {} as never,
      maskStyle: new BaseMaskStyle(),
    });
    const coverage = regionMaskCoverage();
    const sprite = layer.createSprite({ height: 80, width: 120 }) as FakeSprite;

    preparedWindow.frame = {
      detectionFrame: { detections: [], mediaTime: 0.1 },
      key: "mask-frame",
      maskFrame: { ...idMaskFrame(), regionMaskCoverage: coverage },
      maskStatus: "prepared",
    };
    layer.drawFrame(0.1);

    preparedWindow.frame = {
      detectionFrame: { detections: [], mediaTime: 0.5 },
      key: "prefetched-frame",
      maskStatus: "pending",
    };
    layer.prepareFrame(0.5);

    expect(sprite.visible).toBe(true);
    expect(layer.getActiveIdMaskFrameTexture(0.1)?.frame.key).toBe(
      "mask-frame",
    );
    expect(layer.getActiveRegionMaskCoverage(0.1)?.frame).toBe(coverage);
  });

  it("takes the frame on screen off it when its cook is evicted", () => {
    const layer = createPixiMaskLayer({
      BufferImageSource: FakeBufferImageSource as never,
      ImageSource: FakeImageSource as never,
      Sprite: FakeSprite as never,
      Texture: FakeTexture as never,
      detectionTimeline: {} as never,
      maskStyle: new BaseMaskStyle(),
    });
    const sprite = layer.createSprite({ height: 80, width: 120 }) as FakeSprite;

    preparedWindow.frame = {
      detectionFrame: { detections: [], mediaTime: 0.1 },
      key: "mask-frame",
      maskFrame: idMaskFrame(),
      maskStatus: "prepared",
    };
    layer.drawFrame(0.1);

    expect(sprite.visible).toBe(true);

    preparedWindow.options?.onMaskFrameEvicted?.("mask-frame");

    expect(sprite.visible).toBe(false);
    expect(layer.getActiveIdMaskFrameTexture(0.1)).toBeNull();
  });

  it("uploads an odd-width id raster one byte per pixel on a renderer that takes it", () => {
    const upload = uploadIdMask(121, () => true);

    expect(upload.format).toBe(IdMaskTextureFormat.R8);
    expect(upload.resource.length).toBe(121 * 80);
    expect(upload.resource[121]).toBe(7);
  });

  it("pays four channels for an odd-width id raster the renderer would reject", () => {
    const upload = uploadIdMask(121, () => false);

    expect(upload.format).toBe(IdMaskTextureFormat.Rgba8);
    expect(upload.resource.length).toBe(121 * 80 * 4);
    expect([...upload.resource.slice(121 * 4, 121 * 4 + 4)]).toEqual([
      7, 0, 0, 255,
    ]);
  });

  it("uploads an aligned id raster one byte per pixel whatever the renderer takes", () => {
    for (const acceptsUnaligned of [true, false, undefined]) {
      const upload = uploadIdMask(
        120,
        acceptsUnaligned === undefined ? undefined : () => acceptsUnaligned,
      );

      expect(upload.format).toBe(IdMaskTextureFormat.R8);
      expect(upload.resource.length).toBe(120 * 80);
    }
  });

  it("cooks id rasters no wider than the declared display box shows", () => {
    const layer = maskLayerWithDisplayBox({
      acceptsUnalignedTextureRows: true,
    });

    layer.createSprite({ height: 2016, width: 1504 });

    // 767 / 2016 is the tighter fit of the two axes.
    expect(preparedWindow.options?.resolveMaxRasterWidth?.()).toBe(573);
  });

  it("keeps a cooked raster on the four-byte boundary the renderer needs", () => {
    const layer = maskLayerWithDisplayBox({
      acceptsUnalignedTextureRows: false,
    });

    layer.createSprite({ height: 2016, width: 1504 });

    expect(preparedWindow.options?.resolveMaxRasterWidth?.()).toBe(572);
  });

  it("holds a box that states no ceiling to the ratio the decode uses", () => {
    const layer = maskLayerWithDisplayBox({
      acceptsUnalignedTextureRows: true,
      display: { devicePixelRatio: 3, maxDevicePixelRatio: undefined },
    });

    layer.createSprite({ height: 2016, width: 1504 });

    // 2x of the fitted 572.2, not the 1717 a 3x display would ask for.
    expect(preparedWindow.options?.resolveMaxRasterWidth?.()).toBe(1145);
  });

  it("asks for no width of its own before a sprite gives it media dimensions", () => {
    maskLayerWithDisplayBox({ acceptsUnalignedTextureRows: true });

    expect(preparedWindow.options?.resolveMaxRasterWidth?.()).toBeUndefined();
  });

  it("rebuilds the raster at the latest cap after rapid 1 to 2 to 1 changes", () => {
    const display = {
      boxWidth: 640,
      boxHeight: 360,
      devicePixelRatio: 2,
      maxDevicePixelRatio: 1,
    };
    const layer = maskLayerWithDisplayBox({
      acceptsUnalignedTextureRows: true,
      display,
    });
    layer.createSprite({ width: 1920, height: 1080 });

    layer.setRasterDisplay({ ...display, maxDevicePixelRatio: 2 });
    expect(preparedWindow.options?.resolveMaxRasterWidth?.()).toBe(1280);
    layer.setRasterDisplay(display);

    expect(preparedWindow.options?.resolveMaxRasterWidth?.()).toBe(640);
    expect(preparedWindow.invalidateRasterSize).toHaveBeenCalledTimes(2);
  });

  it("recooks denser AA masks and restores the display raster without changing display DPR", () => {
    const display = {
      boxWidth: 640,
      boxHeight: 360,
      devicePixelRatio: 1,
      maxDevicePixelRatio: 1,
    };
    const layer = maskLayerWithDisplayBox({
      acceptsUnalignedTextureRows: true,
      display,
    });
    layer.createSprite({ width: 1920, height: 1080 });

    layer.setRasterDisplay(display, 2);
    expect(preparedWindow.options?.resolveMaxRasterWidth?.()).toBe(1280);
    layer.setRasterDisplay(display, 4);
    expect(preparedWindow.options?.resolveMaxRasterWidth?.()).toBe(2560);
    layer.setRasterDisplay(display);
    expect(preparedWindow.options?.resolveMaxRasterWidth?.()).toBe(640);
    expect(preparedWindow.invalidateRasterSize).toHaveBeenCalledTimes(3);
  });

  it("uses fractional caps and rebuilds only when the fitted pixel width changes", () => {
    const display = {
      boxWidth: 640,
      boxHeight: 360,
      devicePixelRatio: 2,
      maxDevicePixelRatio: 1.25,
    };
    const layer = maskLayerWithDisplayBox({
      acceptsUnalignedTextureRows: true,
      display,
    });
    layer.createSprite({ width: 1920, height: 1080 });

    layer.setRasterDisplay({ ...display, boxHeight: 400 });
    expect(preparedWindow.invalidateRasterSize).not.toHaveBeenCalled();
    layer.setRasterDisplay({ ...display, boxWidth: 320, boxHeight: 180 });

    expect(preparedWindow.options?.resolveMaxRasterWidth?.()).toBe(400);
    expect(preparedWindow.invalidateRasterSize).toHaveBeenCalledOnce();
  });

  it("forwards changed raster caps above the video width because mask grids can be larger", () => {
    const layer = maskLayerWithDisplayBox({
      acceptsUnalignedTextureRows: true,
      display: {
        boxWidth: 640,
        boxHeight: 360,
        devicePixelRatio: 4,
        maxDevicePixelRatio: 4,
      },
    });
    layer.createSprite({ width: 1920, height: 1080 });

    layer.setRasterDisplay({
      boxWidth: 800,
      boxHeight: 450,
      devicePixelRatio: 4,
      maxDevicePixelRatio: 4,
    });

    expect(preparedWindow.options?.resolveMaxRasterWidth?.()).toBe(3200);
    expect(preparedWindow.invalidateRasterSize).toHaveBeenCalledOnce();
  });

  it("leaves a layer with no display box at the detections' own resolution", () => {
    const layer = createPixiMaskLayer({
      BufferImageSource: FakeBufferImageSource as never,
      ImageSource: FakeImageSource as never,
      Sprite: FakeSprite as never,
      Texture: FakeTexture as never,
      detectionTimeline: {} as never,
      maskStyle: new BaseMaskStyle(),
    });

    layer.createSprite({ height: 2016, width: 1504 });
    layer.setRasterDisplay({
      boxWidth: 100,
      boxHeight: 100,
      devicePixelRatio: 2,
      maxDevicePixelRatio: 1,
    });

    expect(preparedWindow.options?.resolveMaxRasterWidth?.()).toBeUndefined();
    expect(preparedWindow.invalidateRasterSize).not.toHaveBeenCalled();
  });

  it("updates a paused native-resolution mask's stroke density without recooking", () => {
    vi.stubGlobal("document", {
      createElement: () => ({ getContext: () => ({}), height: 0, width: 0 }),
    });
    const layer = createPixiMaskLayer({
      BufferImageSource: FakeBufferImageSource as never,
      Container: FakeContainer as never,
      ImageSource: FakeImageSource as never,
      Mesh: FakeMesh as never,
      MeshGeometry: FakeMeshGeometry as never,
      Shader: {
        from: ({ resources }: { resources: Record<string, unknown> }) => ({
          destroy() {},
          resources,
        }),
      } as never,
      Sprite: FakeSprite as never,
      Texture: FakeTexture as never,
      UniformGroup: FakeUniformGroup as never,
      detectionTimeline: {} as never,
      maskStyle: new BaseMaskStyle(),
    });
    const display = {
      boxHeight: 40,
      boxWidth: 60,
      devicePixelRatio: 2,
      maxDevicePixelRatio: 2,
    };
    const container = layer.createSprite({
      height: 80,
      width: 120,
    }) as unknown as FakeContainer;
    const mesh = container.children[1] as FakeMesh;
    const group = (mesh.shader as { resources: Record<string, unknown> })
      .resources.maskUniforms as FakeUniformGroup;
    const frame = { ...idMaskFrame(), hasStroke: true, maxStrokeWidth: 2 };
    preparedWindow.frame = {
      detectionFrame: { detections: [], mediaTime: 0.1 },
      key: frame.key,
      maskFrame: frame,
      maskStatus: "prepared",
    };
    layer.setPlaybackActive(false);
    layer.setRasterDisplay(display);
    layer.drawFrame(0.1);
    const texture = layer.getActiveIdMaskFrameTexture(0.1)?.texture;

    expect(group.uniforms.uStrokePixelRatio).toBe(2);
    layer.setRasterDisplay({ ...display, maxDevicePixelRatio: 1 });
    expect(group.uniforms.uStrokePixelRatio).toBe(1);
    layer.setRasterDisplay(display, 0.25);
    expect(group.uniforms.uStrokePixelRatio).toBe(0.5);
    expect(layer.getActiveIdMaskFrameTexture(0.1)).toEqual({ frame, texture });
    expect(group.uniforms.uMaxStrokeWidth).toBe(2);
    expect(preparedWindow.invalidateRasterSize).not.toHaveBeenCalled();
    expect(preparedWindow.invalidateMaskDisplayWidth).not.toHaveBeenCalled();
  });

  it("leaves a polygon frame at the size its geometry was rasterized to", () => {
    const layer = maskLayerWithDisplayBox({
      acceptsUnalignedTextureRows: true,
      artifactKind: RenderPreparationArtifactKind.PolygonFrame,
    });

    layer.createSprite({ height: 2016, width: 1504 });

    expect(preparedWindow.options?.resolveMaxRasterWidth?.()).toBeUndefined();
  });

  it("renders per-spread halo passes from the live halo style", () => {
    vi.stubGlobal("document", {
      createElement: vi.fn(() => ({
        getContext: () => ({
          createImageData: (width: number, height: number) => ({
            data: new Uint8ClampedArray(width * height * 4),
          }),
          putImageData: vi.fn(),
        }),
        height: 0,
        width: 0,
      })),
    });

    const detections = [
      {
        className: "horse",
        mask: { counts: "04", encoding: "compressedRle", height: 2, width: 2 },
        rect: { height: 10, width: 10, x: 5, y: 5 },
      },
      {
        className: "cow",
        mask: { counts: "04", encoding: "compressedRle", height: 2, width: 2 },
        rect: { height: 10, width: 10, x: 25, y: 5 },
      },
    ];
    const detectionFrame = { detections, mediaTime: 0.1 };
    const blurFilters: { strength: number }[] = [];
    const uniformGroups: FakeUniformGroup[] = [];
    const layer = createPixiMaskLayer({
      BlurFilter: class {
        strength: number;

        constructor(options: { strength: number }) {
          this.strength = options.strength;
          blurFilters.push(this);
        }
      },
      BufferImageSource: FakeBufferImageSource as never,
      Container: FakeContainer as never,
      ImageSource: FakeImageSource as never,
      Mesh: FakeMesh as never,
      MeshGeometry: FakeMeshGeometry as never,
      Rectangle: class {
        constructor(
          readonly x: number,
          readonly y: number,
          readonly width: number,
          readonly height: number,
        ) {}
      },
      Shader: { from: () => ({ destroy() {}, resources: {} }) } as never,
      Sprite: FakeSprite as never,
      Texture: FakeTexture as never,
      UniformGroup: class extends FakeUniformGroup {
        constructor(options: unknown) {
          super(options);
          uniformGroups.push(this);
        }
      } as never,
      detectionTimeline: {
        selectFrame: () => detectionFrame,
      } as never,
      maskHaloStyle: {
        resolve: (detection: { className?: string }) => ({
          alpha: 0.6,
          color: detection.className === "horse" ? 0x123456 : 0x654321,
          spread: detection.className === "horse" ? 4 : 24,
        }),
      },
      maskStyle: new BaseMaskStyle({ alpha: 0 }),
    });

    const display = layer.createSprite({
      height: 80,
      width: 120,
    }) as unknown as { children: Array<{ alpha?: number }> };

    preparedWindow.frame = {
      detectionFrame: detectionFrame as never,
      key: "mask-frame",
      maskFrame: idMaskFrame(),
      maskStatus: "prepared",
    };
    layer.drawFrame(0.1);

    // Mixed spreads render as separate blur passes so each detection's
    // requested spread is honored exactly.
    expect(
      blurFilters.map((filter) => filter.strength).sort((a, b) => a - b),
    ).toEqual([4, 24]);

    const haloGroups = uniformGroups.filter(
      (group) => group.uniforms.uHaloPalette !== undefined,
    );

    expect(haloGroups).toHaveLength(2);

    const narrowPalette = haloGroups[0]!.uniforms.uHaloPalette as Float32Array;
    const widePalette = haloGroups[1]!.uniforms.uHaloPalette as Float32Array;

    // Mask id 1 (horse, 4px) only in the narrow pass; id 2 (cow, 24px) only
    // in the wide pass.
    expect(narrowPalette[7]).toBeCloseTo(0.6);
    expect(narrowPalette[11]).toBe(0);
    expect(widePalette[7]).toBe(0);
    expect(widePalette[11]).toBeCloseTo(0.6);
    // The mask renderer can be transparent while the independently selected
    // halo renderer remains visible at its instruction alpha.
    expect(display.children[0]?.alpha).toBe(1);
  });

  it("keeps the halo visible when mask preparation falls back to RGBA", () => {
    vi.stubGlobal("document", {
      createElement: vi.fn(() => ({
        getContext: () => ({
          createImageData: (width: number, height: number) => ({
            data: new Uint8ClampedArray(width * height * 4),
          }),
          putImageData: vi.fn(),
        }),
        height: 0,
        width: 0,
      })),
    });

    const uniformGroups: FakeUniformGroup[] = [];
    const layer = createPixiMaskLayer({
      BlurFilter: class {
        strength: number;

        constructor(options: { strength: number }) {
          this.strength = options.strength;
        }
      },
      BufferImageSource: FakeBufferImageSource as never,
      Container: FakeContainer as never,
      ImageSource: FakeImageSource as never,
      Mesh: FakeMesh as never,
      MeshGeometry: FakeMeshGeometry as never,
      Rectangle: class {
        constructor(
          readonly x: number,
          readonly y: number,
          readonly width: number,
          readonly height: number,
        ) {}
      },
      Shader: { from: () => ({ destroy() {}, resources: {} }) } as never,
      Sprite: FakeSprite as never,
      Texture: FakeTexture as never,
      UniformGroup: class extends FakeUniformGroup {
        constructor(options: unknown) {
          super(options);
          uniformGroups.push(this);
        }
      } as never,
      detectionTimeline: {
        selectFrame: () => ({
          detections: [
            {
              mask: {
                counts: "04",
                encoding: "compressedRle",
                height: 2,
                width: 2,
              },
            },
          ],
          mediaTime: 0.1,
        }),
      } as never,
      maskHaloStyle: {
        resolve: () => ({ alpha: 0.6, color: 0x123456, spread: 8 }),
      },
      maskStyle: new BaseMaskStyle(),
    });

    layer.createSprite({ height: 2, width: 2 });
    preparedWindow.frame = {
      detectionFrame: { detections: [], mediaTime: 0.1 },
      key: "rgba-mask-frame",
      maskFrame: {
        close: vi.fn(),
        height: 2,
        idMaskPlane: {
          data: Uint8Array.from([1, 1, 1, 1]),
          height: 2,
          width: 2,
        },
        key: "rgba-mask-frame",
        kind: PreparedMaskFrameKind.RgbaImage,
        source: {},
        width: 2,
      },
      maskStatus: "prepared",
    };
    layer.drawFrame(0.1);

    expect(
      uniformGroups.some((group) => group.uniforms.uHaloPalette !== undefined),
    ).toBe(true);
  });

  it("builds the RGBA fallback halo texture at the ID plane's capped size", () => {
    const canvases: { height: number; width: number }[] = [];

    vi.stubGlobal("document", {
      createElement: vi.fn(() => {
        const canvas = {
          getContext: () => ({
            createImageData: (width: number, height: number) => ({
              data: new Uint8ClampedArray(width * height * 4),
            }),
            putImageData: vi.fn(),
          }),
          height: 0,
          width: 0,
        };

        canvases.push(canvas);

        return canvas;
      }),
    });

    const imageSources: unknown[] = [];
    const layer = createPixiMaskLayer({
      BlurFilter: class {
        strength: number;

        constructor(options: { strength: number }) {
          this.strength = options.strength;
        }
      },
      BufferImageSource: FakeBufferImageSource as never,
      Container: FakeContainer as never,
      ImageSource: class extends FakeImageSource {
        constructor(options: unknown) {
          super(options);
          imageSources.push(options);
        }
      } as never,
      Mesh: FakeMesh as never,
      MeshGeometry: FakeMeshGeometry as never,
      Rectangle: class {
        constructor(
          readonly x: number,
          readonly y: number,
          readonly width: number,
          readonly height: number,
        ) {}
      },
      Shader: { from: () => ({ destroy() {}, resources: {} }) } as never,
      Sprite: FakeSprite as never,
      Texture: FakeTexture as never,
      UniformGroup: FakeUniformGroup as never,
      detectionTimeline: {
        selectFrame: () => ({
          detections: [
            {
              mask: {
                counts: "04",
                encoding: "compressedRle",
                height: 4,
                width: 8,
              },
            },
          ],
          mediaTime: 0.1,
        }),
      } as never,
      maskHaloStyle: {
        resolve: () => ({ alpha: 0.6, color: 0x123456, spread: 8 }),
      },
      maskStyle: new BaseMaskStyle(),
    });

    layer.createSprite({ height: 4, width: 8 });
    preparedWindow.frame = {
      detectionFrame: { detections: [], mediaTime: 0.1 },
      key: "rgba-mask-frame",
      maskFrame: {
        close: vi.fn(),
        height: 4,
        idMaskPlane: {
          data: new Uint8Array(4 * 2).fill(1),
          height: 2,
          width: 4,
        },
        key: "rgba-mask-frame",
        kind: PreparedMaskFrameKind.RgbaImage,
        source: {},
        width: 8,
      },
      maskStatus: "prepared",
    };
    layer.drawFrame(0.1);

    expect(canvases).toContainEqual(
      expect.objectContaining({ height: 2, width: 4 }),
    );
    expect(imageSources).toContainEqual(
      expect.objectContaining({ height: 2, width: 4 }),
    );
  });

  it("says when the frame on screen cannot answer for detection ids", () => {
    const layer = createPixiMaskLayer({
      BufferImageSource: FakeBufferImageSource as never,
      ImageSource: FakeImageSource as never,
      Sprite: FakeSprite as never,
      Texture: FakeTexture as never,
      detectionTimeline: {} as never,
      maskStyle: new BaseMaskStyle(),
    });

    layer.createSprite({ height: 80, width: 120 });

    expect(layer.getDrawnState().idMaskStatus).toBe(
      PixiMaskLayerIdMaskStatus.None,
    );

    preparedWindow.frame = {
      detectionFrame: { detections: [], mediaTime: 0.1 },
      key: "mask-frame",
      maskFrame: idMaskFrame(),
      maskStatus: "prepared",
    };
    layer.drawFrame(0.1);

    expect(layer.getDrawnState().idMaskStatus).toBe(
      PixiMaskLayerIdMaskStatus.Present,
    );

    preparedWindow.frame = {
      detectionFrame: { detections: [], mediaTime: 0.2 },
      key: "rgba-mask-frame",
      maskFrame: {
        close: vi.fn(),
        height: 80,
        key: "rgba-mask-frame",
        kind: PreparedMaskFrameKind.RgbaImage,
        source: {},
        width: 120,
      },
      maskStatus: "prepared",
    };
    layer.drawFrame(0.2);

    expect(layer.getActiveIdMaskFrameTexture(0.2)).toBeNull();
    expect(layer.getDrawnState().idMaskStatus).toBe(
      PixiMaskLayerIdMaskStatus.Absent,
    );

    layer.clearFrame();

    expect(layer.getDrawnState().idMaskStatus).toBe(
      PixiMaskLayerIdMaskStatus.None,
    );
  });

  it("reports the window's readiness for a media time", () => {
    const layer = createPixiMaskLayer({
      BufferImageSource: FakeBufferImageSource as never,
      ImageSource: FakeImageSource as never,
      Sprite: FakeSprite as never,
      Texture: FakeTexture as never,
      detectionTimeline: {} as never,
      maskStyle: new BaseMaskStyle(),
    });

    preparedWindow.frame = {
      detectionFrame: { detections: [], mediaTime: 0.1 },
      key: "mask-frame",
      maskStatus: "pending",
    };

    expect(layer.isArtifactPrepared(0.1)).toBe(false);

    preparedWindow.frame = { ...preparedWindow.frame, maskStatus: "prepared" };

    expect(layer.isArtifactPrepared(0.1)).toBe(true);
  });
});

describe("pixi mask layer, ordered masks kept while their frame is prepared again", () => {
  /** A 4x4 square of a 16x16 image. */
  function square(left: number) {
    const data = new Uint8Array(16 * 16);
    for (let y = 4; y < 8; y += 1)
      data.fill(1, y * 16 + left, y * 16 + left + 4);
    return encodeBinaryMask(data, 16, 16);
  }
  const twoMasks = (): Detection[] => [
    { id: "a", mask: square(0) },
    { id: "b", mask: square(8) },
  ];
  const instructionsOf = (detections: readonly Detection[]) =>
    detections.map((detection, detectionIndex) => ({
      alpha: 1,
      color: 0xff0000,
      detectionIndex,
      mask: detection.mask!,
    }));

  function orderedLayer(maskHaloStyle?: MaskHaloStyle) {
    const container = new FakeContainer();
    const onPreparedWindowChange = vi.fn();
    const onTextureEvicted = vi.fn();
    const layer = createPixiMaskLayer({
      BlurFilter: class {
        strength = 0;
      },
      BufferImageSource: FakeBufferImageSource as never,
      Container: FakeContainer as never,
      ImageSource: FakeImageSource as never,
      Mesh: FakeMesh as never,
      MeshGeometry: FakeMeshGeometry as never,
      Shader: {
        from: ({ resources }: { resources: Record<string, unknown> }) => ({
          destroy() {},
          resources,
        }),
      } as never,
      Sprite: FakeSprite as never,
      Texture: FakeTexture as never,
      Rectangle: class {},
      UniformGroup: FakeUniformGroup as never,
      detectionTimeline: {
        selectFrame: () => preparedWindow.frame?.detectionFrame,
      } as never,
      keepFrameWhilePrepared: true,
      maskHaloStyle,
      maskStyle: new BaseMaskStyle(),
      onPreparedWindowChange,
      onTextureEvicted,
      orderedContainer: container as never,
    });
    const display = layer.createSprite({
      height: 16,
      width: 16,
    }) as unknown as FakeContainer;
    const drawn = () =>
      (container.children as FakeMesh[]).filter((mesh) => mesh.visible);

    return {
      drawn,
      halo: display.children[0] as { visible?: boolean },
      layer,
      onPreparedWindowChange,
      onTextureEvicted,
      /** The frame on screen is cooked again from these detections. */
      prepareAgain(detections: Detection[]) {
        const detectionFrame = { detections, mediaTime: 0.1 };
        preparedWindow.frame = {
          detectionFrame,
          key: "mask-frame",
          maskStatus: "pending",
        };
        preparedWindow.pending = {
          frame: detectionFrame,
          instructions: instructionsOf(detections),
        };
        preparedWindow.options?.onMaskFrameEvicted?.("mask-frame");
        layer.drawFrame(0.1);
      },
      show(detections: Detection[], regionCoverage?: unknown) {
        preparedWindow.frame = {
          detectionFrame: { detections, mediaTime: 0.1 },
          key: "mask-frame",
          maskFrame: {
            ...idMaskFrame(16),
            height: 16,
            packedMaskCoverage: createPackedMaskCoverageEntries(
              instructionsOf(detections),
            ),
            regionMaskCoverage: regionCoverage,
          },
          maskStatus: "prepared",
        };
        layer.drawFrame(0.1);
        return drawn();
      },
    };
  }

  it("keeps the masks drawn while their frame is prepared, then swaps in the replacement's", () => {
    const masks = orderedLayer();
    const held = masks.show(twoMasks());
    const heldIds = masks.layer.getActiveIdMaskFrameTexture(0.1)?.texture;

    masks.prepareAgain(twoMasks());

    expect(masks.drawn()).toEqual(held);
    expect(masks.layer.getDrawnState().drawnFrameTime).toBe(0.1);
    expect(masks.layer.getActiveIdMaskFrameTexture(0.1)?.texture).toBe(heldIds);
    expect(masks.onTextureEvicted).not.toHaveBeenCalled();

    const replacement = masks.show(twoMasks());

    expect(held.every((mesh) => mesh.destroy.mock.calls.length === 1)).toBe(
      true,
    );
    expect(replacement).toHaveLength(2);
    expect(replacement.some((mesh) => held.includes(mesh))).toBe(false);
    expect(masks.onTextureEvicted).toHaveBeenCalledWith(heldIds);
  });

  it("lets the id raster go once a held mask leaves or moves in the order", () => {
    for (const change of [
      (detections: Detection[]) => detections.slice(1),
      (detections: Detection[]) => [
        { ...detections[0]!, zIndex: 2 },
        detections[1]!,
      ],
    ]) {
      const masks = orderedLayer();
      masks.show(twoMasks());
      const heldIds = masks.layer.getActiveIdMaskFrameTexture(0.1)?.texture;

      masks.prepareAgain(change(twoMasks()));

      expect(masks.drawn()).not.toHaveLength(0);
      expect(masks.layer.getActiveIdMaskFrameTexture(0.1)).toBeNull();
      expect(masks.layer.getDrawnState()).toMatchObject({
        drawnFrameTime: 0.1,
        idMaskStatus: PixiMaskLayerIdMaskStatus.Absent,
      });
      expect(masks.onTextureEvicted).toHaveBeenCalledWith(heldIds);
    }
  });

  it.each([
    [
      "another frame is drawn",
      (masks: ReturnType<typeof orderedLayer>) => {
        preparedWindow.frame = { ...preparedWindow.frame!, key: "other" };
        masks.layer.drawFrame(0.1);
      },
    ],
    [
      "the frame turns out to have no masks",
      (masks: ReturnType<typeof orderedLayer>) => {
        preparedWindow.frame = {
          ...preparedWindow.frame!,
          maskStatus: "empty",
        };
        masks.layer.drawFrame(0.1);
      },
    ],
    [
      "the style is removed",
      (masks: ReturnType<typeof orderedLayer>) => {
        preparedWindow.pending = undefined;
        masks.layer.setMaskStyle(null);
      },
    ],
    [
      "the fill is turned off",
      (masks: ReturnType<typeof orderedLayer>) => {
        masks.layer.setFillVisible(false);
        masks.layer.drawFrame(0.1);
      },
    ],
    [
      "the change hides every mask",
      (masks: ReturnType<typeof orderedLayer>) => masks.prepareAgain([]),
    ],
    [
      "the frame is cleared",
      (masks: ReturnType<typeof orderedLayer>) => masks.layer.clearFrame(),
    ],
  ])("takes the held masks off when %s", (_, change) => {
    const masks = orderedLayer();
    const held = masks.show(twoMasks());
    masks.prepareAgain(twoMasks());

    change(masks);

    expect(held.every((mesh) => mesh.destroy.mock.calls.length === 1)).toBe(
      true,
    );
    expect(masks.layer.getDrawnState().drawnFrameTime).toBeNull();
  });

  it("paints the halo from the frame on screen while masks are held", () => {
    const masks = orderedLayer({
      resolve: (detection) =>
        detection.className === "old"
          ? { alpha: 1, color: 0xff0000, spread: 4 }
          : undefined,
    });
    const [a, b] = twoMasks();
    masks.show([{ ...a!, className: "old" }, b!]);
    expect(masks.halo.visible).toBe(true);

    masks.prepareAgain([{ ...a!, className: "new" }, b!]);

    expect(masks.drawn()).toHaveLength(2);
    expect(masks.halo.visible).toBe(false);
  });

  it("lets region coverage go while masks are held", () => {
    vi.stubGlobal("document", {
      createElement: () => ({
        getContext: () => ({ putImageData() {} }),
        height: 0,
        width: 0,
      }),
    });
    vi.stubGlobal("ImageData", FakeImageData);
    try {
      const masks = orderedLayer();
      masks.show(twoMasks(), regionMaskCoverage());
      const coverage = masks.layer.getActiveRegionMaskCoverage(0.1)!;
      const texture = coverage.getTexture(coverage.frame.entries[0]!);

      masks.prepareAgain(twoMasks());

      expect(masks.drawn()).toHaveLength(2);
      expect(masks.layer.getActiveIdMaskFrameTexture(0.1)).not.toBeNull();
      expect(masks.layer.getActiveRegionMaskCoverage(0.1)).toBeNull();
      expect(masks.onTextureEvicted).toHaveBeenCalledWith(texture);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("takes the held masks off and says so when no cook is owed any more", () => {
    const masks = orderedLayer();
    masks.show(twoMasks());
    masks.prepareAgain(twoMasks());
    preparedWindow.pending = undefined;

    preparedWindow.options?.onPreparedWindowChange?.();

    expect(masks.drawn()).toHaveLength(0);
    expect(masks.layer.getDrawnState().drawnFrameTime).toBeNull();
    expect(masks.onPreparedWindowChange).toHaveBeenLastCalledWith(true);
  });
});

/**
 * A detection timeline that answers with the frames it was given, which is what
 * decides whether two frames are next to each other.
 */
function detectionTimelineAt(mediaTimes: readonly number[]) {
  return {
    getBufferedFrames: () =>
      mediaTimes.map((mediaTime) => ({ detections: [], mediaTime })),
  } as never;
}

function maskLayerWithDisplayBox(options: {
  readonly acceptsUnalignedTextureRows: boolean;
  readonly artifactKind?: RenderPreparationArtifactKind;
  readonly display?: Partial<IdMaskDisplayBox>;
}) {
  const display: IdMaskDisplayBox = {
    boxHeight: 767,
    boxWidth: 574,
    devicePixelRatio: 2,
    maxDevicePixelRatio: 1,
    ...options.display,
  };
  const maskFrame: RenderPreparationMaskFrameOptions & {
    readonly display: IdMaskDisplayBox;
  } = { display };

  return createPixiMaskLayer({
    BufferImageSource: FakeBufferImageSource as never,
    ImageSource: FakeImageSource as never,
    Sprite: FakeSprite as never,
    Texture: FakeTexture as never,
    acceptsUnalignedTextureRows: () => options.acceptsUnalignedTextureRows,
    artifactKind: options.artifactKind,
    detectionTimeline: {} as never,
    maskStyle: new BaseMaskStyle(),
    renderPreparation: { maskFrame },
  });
}

function regionMaskCoverage() {
  return {
    entries: [
      {
        data: new Uint8Array(4),
        detectionIndex: 0,
        height: 2,
        width: 2,
        x: 0,
        y: 0,
      },
    ],
  };
}

function idMaskFrame(width = 120) {
  const raster = new Uint8Array(width * 80);

  raster[width] = 7;

  return {
    close: vi.fn(),
    fillPalette: new Float32Array(),
    hasStroke: false,
    height: 80,
    key: "mask-frame",
    kind: PreparedMaskFrameKind.IdMask,
    maxStrokeWidth: 0,
    raster,
    strokePalette: new Float32Array(),
    strokeWidths: new Float32Array(),
    width,
  };
}

function uploadIdMask(
  width: number,
  acceptsUnalignedTextureRows: (() => boolean) | undefined,
) {
  const layer = createPixiMaskLayer({
    BufferImageSource: FakeBufferImageSource as never,
    ImageSource: FakeImageSource as never,
    Sprite: FakeSprite as never,
    Texture: FakeTexture as never,
    acceptsUnalignedTextureRows,
    detectionTimeline: {} as never,
    maskStyle: new BaseMaskStyle(),
  });

  layer.createSprite({ height: 80, width });
  preparedWindow.frame = {
    detectionFrame: { detections: [], mediaTime: 0.1 },
    key: "mask-frame",
    maskFrame: idMaskFrame(width),
    maskStatus: "prepared",
  };
  layer.drawFrame(0.1);

  const texture = layer.getActiveIdMaskFrameTexture(0.1)
    ?.texture as unknown as {
    source: FakeBufferImageSource;
  };

  return texture.source._options as {
    format: IdMaskTextureFormat;
    resource: Uint8Array;
    width: number;
  };
}

class FakeContainer {
  alpha = 1;
  readonly children: unknown[] = [];

  addChild(...children: unknown[]) {
    this.children.push(...children);
  }
}

class FakeMesh {
  alpha = 1;
  destroy = vi.fn();
  position = { set: vi.fn() };
  scale = { set: vi.fn() };
  visible = true;
  zIndex = 0;
  readonly shader: unknown;

  constructor(options: unknown) {
    this.shader = (options as { shader?: unknown }).shader;
  }
}

class FakeMeshGeometry {
  constructor(readonly _options: unknown) {}

  destroy() {}
}

class FakeUniformGroup {
  readonly uniforms: Record<string, unknown>;

  constructor(readonly _options: unknown) {
    this.uniforms = { ...(_options as Record<string, unknown>) };
  }

  update() {}
}

class FakeImageSource {
  readonly style = {};

  constructor(readonly _options: unknown) {}

  destroy() {}
}

class FakeBufferImageSource {
  readonly style = {};

  constructor(readonly _options: unknown) {}
}

class FakeTexture {
  static readonly EMPTY = new FakeTexture({});
  readonly source: unknown;

  constructor(readonly _options: { source?: unknown }) {
    this.source = _options.source ?? {};
  }

  destroy() {}
}

class FakeImageData {
  constructor(
    readonly data: Uint8ClampedArray,
    readonly width: number,
    readonly height: number,
  ) {}
}

class FakeSprite {
  alpha = 1;
  height = 0;
  texture: unknown;
  visible = true;
  width = 0;
}
