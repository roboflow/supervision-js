import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DetectionBufferStatus,
  DetectionMaskEncoding,
  DetectionPickTarget,
  selectDetectionFrame,
  type BufferedDetectionTimeline,
  type DetectionFrame,
  type MaskStyle,
} from "supervision-js-core";
import { resetMocks } from "../../../../test/media-renderer-harness";
import {
  RenderPreparationMode,
  type RenderPreparationMaskFrameOptions,
} from "#types/render-preparation";
import { createPixiMaskLayer } from "#renderers/pixi-mask-layer";

// A 2x2 mask that covers (0, 0) and (0, 1).
const mask = {
  counts: "021",
  encoding: DetectionMaskEncoding.CompressedRle,
  height: 2,
  width: 2,
};
// Each frame is held until the next one.
const heldFrame: DetectionFrame = {
  detections: [{ mask }],
  frameIndex: 0,
  mediaTime: 0,
};

/** Admits the mask only before 0.02: a style may read the time it resolves at. */
const earlyStyle: MaskStyle = {
  resolve: (detection, context) =>
    context.mediaTime < 0.02 && detection.mask
      ? { alpha: 1, color: 0xffffff, mask: detection.mask }
      : undefined,
};

function timeline(frames: () => DetectionFrame[]): BufferedDetectionTimeline {
  return {
    destroy: vi.fn(),
    getBufferedFrames: vi.fn(frames),
    getState: vi.fn(() => ({
      bufferEndTime: 5,
      bufferStartTime: 0,
      detectionCount: frames().length,
      errorMessage: null,
      frameCount: frames().length,
      requestedEndTime: 5,
      requestedStartTime: 0,
      status: DetectionBufferStatus.Ready,
    })),
    prepare: vi.fn(),
    prefetch: vi.fn(),
    selectFrame: vi.fn((mediaTime: number) =>
      selectDetectionFrame(frames(), mediaTime),
    ),
  };
}

class FakeSprite {
  alpha = 1;
  height = 0;
  texture: unknown;
  visible = true;
  width = 0;
}
class FakeTexture {
  static readonly EMPTY = new FakeTexture();
  destroy() {}
}

function orderedMaskLayer(
  maskStyle: MaskStyle,
  frames: () => DetectionFrame[] = () => [heldFrame],
  maskFrame?: RenderPreparationMaskFrameOptions,
) {
  const layer = createPixiMaskLayer({
    ImageSource: class {} as never,
    Sprite: FakeSprite as never,
    Texture: FakeTexture as never,
    orderedContainer: {} as never,
    detectionTimeline: timeline(frames),
    maskStyle,
    renderPreparation: { mode: RenderPreparationMode.MainThread, maskFrame },
  });
  layer.createSprite({ height: 2, width: 2 });
  return layer;
}

/** Lets queued cooks start and finish. */
async function finishCooks(rounds = 2) {
  for (let round = 0; round < rounds; round += 1) {
    await vi.runOnlyPendingTimersAsync();
    await Promise.resolve();
  }
}

afterEach(() => vi.useRealTimers());

describe("ordered mask picks while masks are prepared", () => {
  it("answers during a started cook with the instructions that cook started from", async () => {
    resetMocks();
    vi.useFakeTimers();
    const layer = orderedMaskLayer(earlyStyle);
    try {
      layer.prepareFrame(0);
      // The cook starts at 0 and does not finish.
      vi.advanceTimersByTime(0);
      expect(layer.isArtifactPrepared(0.03)).toBe(false);
      const pending = layer.pickDetectionAtPoint({ x: 0, y: 0 }, 0.03);
      expect(pending).toMatchObject({
        detectionIndex: 0,
        target: DetectionPickTarget.Mask,
      });
      expect(pending?.detection).toBe(heldFrame.detections[0]);

      await finishCooks();
      expect(layer.isArtifactPrepared(0.03)).toBe(true);
      expect(layer.pickDetectionAtPoint({ x: 0, y: 0 }, 0.03)).toMatchObject({
        detectionIndex: 0,
        target: DetectionPickTarget.Mask,
      });
    } finally {
      layer.destroy();
    }
  });

  it("answers for a queued cook at the media time that cook will use", async () => {
    resetMocks();
    vi.useFakeTimers();
    const layer = orderedMaskLayer(earlyStyle);
    try {
      layer.prepareFrame(0);
      expect(layer.isArtifactPrepared(0)).toBe(false);
      expect(layer.pickDetectionAtPoint({ x: 0, y: 0 }, 0)).toMatchObject({
        detectionIndex: 0,
      });
      expect(layer.pickDetectionAtPoint({ x: 1, y: 1 }, 0)).toBeNull();

      await finishCooks();
      expect(layer.isArtifactPrepared(0)).toBe(true);
      expect(layer.pickDetectionAtPoint({ x: 0, y: 0 }, 0)).toMatchObject({
        detectionIndex: 0,
      });
      expect(layer.pickDetectionAtPoint({ x: 1, y: 1 }, 0)).toBeNull();
    } finally {
      layer.destroy();
    }
  });

  it("keeps moving a queued cook to the time the press asks for", async () => {
    resetMocks();
    vi.useFakeTimers();
    const layer = orderedMaskLayer(earlyStyle);
    try {
      layer.prepareFrame(0);
      expect(layer.isArtifactPrepared(0.03)).toBe(false);
      // The press moves the queued cook to 0.03, where the style admits nothing.
      expect(layer.pickDetectionAtPoint({ x: 0, y: 0 }, 0.03)).toBeNull();

      await finishCooks();
      expect(layer.isArtifactPrepared(0.03)).toBe(true);
      expect(layer.pickDetectionAtPoint({ x: 0, y: 0 }, 0.03)).toBeNull();
    } finally {
      layer.destroy();
    }
  });

  it("answers for the frame on screen while a full queue keeps its cook out", async () => {
    resetMocks();
    vi.useFakeTimers();
    let frames: DetectionFrame[] = [
      heldFrame,
      { ...heldFrame, frameIndex: 1, mediaTime: 1 },
    ];
    const resolve = vi.fn<MaskStyle["resolve"]>((detection) =>
      detection.mask
        ? { alpha: 1, color: 0xffffff, mask: detection.mask }
        : undefined,
    );
    const layer = orderedMaskLayer({ resolve }, () => frames, {
      maxPendingFrameCount: 1,
      prefetchFrameCount: 2,
      scheduleBatchSize: 2,
    });
    try {
      layer.prepareFrame(0);
      await vi.runOnlyPendingTimersAsync();
      expect(layer.isArtifactPrepared(0)).toBe(true);
      // The next frame's cook takes the only slot and does not finish.
      vi.advanceTimersByTime(1);
      expect(resolve.mock.lastCall?.[1].mediaTime).toBe(1);
      expect(layer.isArtifactPrepared(1)).toBe(false);

      // The frame on screen changes; its new cook finds no free slot.
      frames = [
        { ...heldFrame, detections: [{ className: "new", mask }] },
        frames[1]!,
      ];
      layer.prepareFrame(0);
      expect(layer.isArtifactPrepared(0)).toBe(false);
      expect(layer.pickDetectionAtPoint({ x: 0, y: 0 }, 0)).toMatchObject({
        detection: { className: "new" },
        detectionIndex: 0,
      });
      expect(layer.pickDetectionAtPoint({ x: 1, y: 1 }, 0)).toBeNull();

      await finishCooks(4);
      expect(layer.isArtifactPrepared(0)).toBe(true);
      expect(layer.pickDetectionAtPoint({ x: 0, y: 0 }, 0)).toMatchObject({
        detection: { className: "new" },
        detectionIndex: 0,
      });
    } finally {
      layer.destroy();
    }
  });
});
