import { describe, expect, it, vi } from "vitest";
import {
  BaseBoxStyle,
  BaseFocusStyle,
  BaseMaskStyle,
  BasePolygonStyle,
  encodeBinaryMask,
  FocusTargetMode,
  StrokeAlignment,
  type DetectionFrame,
  type DetectionMask,
  type MaskStyle,
} from "supervision-js-core";
import {
  createContainer,
  createRenderer,
  pixiMock,
  resetMocks,
} from "../../../../test/media-renderer-harness";
import {
  RenderPreparationArtifactFrameStatus,
  RenderPreparationArtifactKind,
  RenderPreparationMode,
  type RenderPreparationDiagnostics,
} from "#types/render-preparation";
import { createStaticImageMediaSource } from "#media/static-image-media-source";
import { createIdMaskRasterFrame } from "#render-preparation/mask-frame-compositor";
import { createPackedMaskCoverageEntries } from "#render-preparation/packed-mask-coverage";
import type { SerializableMaskInstruction } from "#render-preparation/mask-preparation-worker-protocol";

const mask = encodeBinaryMask(new Uint8Array(64 * 64).fill(1), 64, 64);
const initialFrame: DetectionFrame = {
  mediaTime: 0,
  detections: [
    { id: "red", zIndex: 0, mask },
    { id: "box", zIndex: 1, rect: { x: 32, y: 32, width: 64, height: 64 } },
    {
      id: "polygon",
      zIndex: 2,
      polygon: {
        points: [
          { x: 0, y: 0 },
          { x: 64, y: 0 },
          { x: 64, y: 64 },
          { x: 0, y: 64 },
        ],
      },
    },
    { id: "green", zIndex: 3, mask },
  ],
};
function style(opacity: number): MaskStyle {
  return {
    artifactKey: "independent-paint",
    opacity,
    resolve: (detection, context) =>
      detection.mask
        ? {
            mask: detection.mask,
            alpha: context.selected ? 0.75 : 0.5,
            color: detection.id === "red" ? 0xff0000 : 0x00ff00,
            stroke: {
              alpha: 1,
              color: 0,
              width: 4,
              widthUnit: "screen",
              alignment: StrokeAlignment.Outside,
            },
          }
        : undefined,
  };
}

describe("mask order through the media renderer", () => {
  it("updates still-image outlines on display-density changes without another frame or zoom", async () => {
    resetMocks();
    const previousPixelRatio = window.devicePixelRatio;
    const previousResizeObserver = globalThis.ResizeObserver;
    let resize!: () => void;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          resize = callback;
        }
        observe() {}
        disconnect() {}
      },
    );
    window.devicePixelRatio = 1;
    const container = createContainer();
    const maskStyle = style(1);
    const resolve = vi.fn(maskStyle.resolve);
    const renderer = await createRenderer(false, false, {
      container,
      source: createStaticImageMediaSource({
        width: 64,
        height: 64,
        draw() {},
      }),
      src: undefined,
      maskOrder: "detection",
      labelStyle: null,
      maskStyle: { ...maskStyle, resolve },
      detectionFrames: [{ mediaTime: 0, detections: [{ id: "red", mask }] }],
      renderPreparation: { mode: RenderPreparationMode.MainThread },
    });
    try {
      await vi.waitFor(() => expect(liveMaskPaints()).toHaveLength(1));
      const paint = liveMaskPaints()[0]!;
      const sources = pixiMock.bufferImageSourceOptions.length;
      const meshes = pixiMock.meshInstances.length;
      expect(paint.uStrokePixelRatio).toBe(1);

      const resolutions = resolve.mock.calls.length;
      renderer.setViewportTransform({ x: 200, y: 20 });
      expect(resolve.mock.calls.length - resolutions).toBeLessThanOrEqual(1);
      const afterPan = resolve.mock.calls.length;
      Object.defineProperty(container, "clientWidth", { value: 720 });
      resize();
      expect(resolve).toHaveBeenCalledTimes(afterPan);

      // A wider letterbox leaves the image scale unchanged while DPR doubles.
      Object.defineProperty(container, "clientWidth", { value: 800 });
      window.devicePixelRatio = 2;
      resize();
      expect(paint.uStrokePixelRatio).toBe(2);

      renderer.setRenderQuality({ maxDevicePixelRatio: 1 });
      expect(paint.uStrokePixelRatio).toBe(1);
      renderer.setRenderQuality({ maxDevicePixelRatio: 2 });
      expect(paint.uStrokePixelRatio).toBe(2);
      expect(liveMaskPaints()[0]).toBe(paint);
      expect(pixiMock.bufferImageSourceOptions).toHaveLength(sources);
      expect(pixiMock.meshInstances).toHaveLength(meshes);
    } finally {
      renderer.destroy();
      window.devicePixelRatio = previousPixelRatio;
      vi.stubGlobal("ResizeObserver", previousResizeObserver);
    }
  });

  it("keeps duplicate and mixed-type IDs as distinct frame detections", async () => {
    resetMocks();
    const polygon = initialFrame.detections[2]!.polygon!;
    const detections = [
      { id: 7, mask },
      { id: 7, mask },
      ...[1, "1", 3, 3].map((id) => ({
        id,
        rect: { x: 32, y: 32, width: 64, height: 64 },
      })),
      ...[2, "2", 4, 4].map((id) => ({ id, polygon })),
    ];
    const renderer = await createRenderer(false, false, {
      maskOrder: "detection",
      labelStyle: null,
      maskStyle: {
        resolve: (detection, context) =>
          detection.mask
            ? {
                mask: detection.mask,
                color: context.detectionIndex === 0 ? 0xff0000 : 0x00ff00,
                alpha: 1,
              }
            : undefined,
      } satisfies MaskStyle,
      boxStyle: new BaseBoxStyle({
        fill: { alpha: 1, color: 0x0000ff },
        shouldRender: (detection) => Boolean(detection.rect),
      }),
      polygonStyle: new BasePolygonStyle({
        fill: { alpha: 1, color: 0xffff00 },
      }),
      detectionFrames: [{ mediaTime: 0, detections }],
      renderPreparation: { mode: RenderPreparationMode.MainThread },
    });
    try {
      await vi.waitFor(() =>
        expect(visiblePaints()).toEqual([
          0xff0000,
          0x00ff00,
          ...Array<number>(4).fill(0x0000ff),
          ...Array<number>(4).fill(0xffff00),
        ]),
      );
    } finally {
      renderer.destroy();
    }
  });

  it("keeps 100 fully overlapping masks and alternating boxes in one active display set", async () => {
    resetMocks();
    const detections = Array.from({ length: 100 }, (_, index) => [
      { id: `mask-${index}`, mask },
      { id: `box-${index}`, rect: { x: 32, y: 32, width: 64, height: 64 } },
    ]).flat();
    const renderer = await createRenderer(false, false, {
      maskOrder: "detection",
      labelStyle: null,
      polygonStyle: null,
      maskStyle: style(0.5),
      boxStyle: new BaseBoxStyle({
        fill: { alpha: 1, color: 0x0000ff },
        shouldRender: (detection) =>
          detection.id?.toString().startsWith("box-") === true,
      }),
      detectionFrames: [{ mediaTime: 0, detections }],
      renderPreparation: { mode: RenderPreparationMode.MainThread },
    });
    try {
      await vi.waitFor(() =>
        expect(visiblePaints()).toEqual(
          Array.from({ length: 100 }, () => [0x00ff00, 0x0000ff]).flat(),
        ),
      );
      const sources = pixiMock.bufferImageSourceOptions.length;
      const meshes = pixiMock.meshInstances.length;
      const palettes = liveMaskPaints().map((paint) => paint.uFillPalette);
      expect(palettes).toHaveLength(100);
      for (let i = 0; i < 10; i += 1)
        renderer.setViewportTransform({ scale: 0.25 + i / 10 });
      expect(pixiMock.bufferImageSourceOptions).toHaveLength(sources);
      expect(pixiMock.meshInstances).toHaveLength(meshes);
      expect(liveMaskPaints().map((paint) => paint.uFillPalette)).toEqual(
        palettes,
      );
      const packedSources = pixiMock.bufferImageSourceOptions.filter(
        (value) => {
          const source = value as {
            width: number;
            height: number;
            resource: Uint8Array;
          };
          return source.width === 8 && source.height === 64;
        },
      ) as { resource: Uint8Array }[];
      expect(packedSources).toHaveLength(100);
      expect(
        packedSources.reduce(
          (total, source) => total + source.resource.byteLength,
          0,
        ),
      ).toBe(51200);
    } finally {
      renderer.destroy();
    }
    expect(
      pixiMock.meshInstances.every(
        (mesh) => mesh.destroy.mock.calls.length === 1,
      ),
    ).toBe(true);
  });

  it("interleaves masks, boxes and polygons and updates live paint without uploading coverage", async () => {
    resetMocks();
    let frame = initialFrame;
    let version = 0;
    const boxStyle = new BaseBoxStyle({
      fill: { alpha: 1, color: 0x0000ff },
      shouldRender: (detection) => detection.id === "box",
    });
    const polygonStyle = new BasePolygonStyle({
      fill: { alpha: 1, color: 0xffff00 },
    });
    const renderer = await createRenderer(false, false, {
      maskOrder: "detection",
      labelStyle: null,
      maskStyle: style(0.5),
      boxStyle: new BaseBoxStyle({
        fill: { alpha: 1, color: 0x0000ff },
        shouldRender: (detection) => detection.id === "box",
      }),
      polygonStyle: new BasePolygonStyle({
        fill: { alpha: 1, color: 0xffff00 },
      }),
      detectionSource: {
        getVersion: () => version,
        loadFrames: async () => [frame],
      },
      renderPreparation: { mode: RenderPreparationMode.MainThread },
    });
    try {
      await vi.waitFor(() =>
        expect(visiblePaints()).toEqual([
          0xff0000, 0x0000ff, 0xffff00, 0x00ff00,
        ]),
      );
      const sources = pixiMock.bufferImageSourceOptions.length;
      const shaders = pixiMock.shaderInstances.length;
      const paints = liveMaskPaints();
      expect(paints).toHaveLength(2);
      expect(paints[0]!.uFillPalette[7]).toBe(0.25);
      expect(paints[0]!.uStrokePalette[7]).toBe(0.5);
      const palette = paints[0]!.uFillPalette;
      renderer.setPresentation({
        maskStyle: style(0.25),
        boxStyle,
        polygonStyle,
        labelStyle: null,
      });
      renderer.setViewportTransform({ scale: 0.25 });
      expect(pixiMock.bufferImageSourceOptions).toHaveLength(sources);
      expect(pixiMock.shaderInstances).toHaveLength(shaders);
      expect(liveMaskPaints()[0]!.uFillPalette).toBe(palette);
      expect(palette[7]).toBe(0.125);
      expect(liveMaskPaints()[0]!.uStrokePalette[7]).toBe(0.25);
      frame = {
        ...initialFrame,
        detections: initialFrame.detections.map((detection) => ({
          ...detection,
          zIndex: 3 - detection.zIndex!,
        })),
      };
      version += 1;
      await renderer.refresh();
      await vi.waitFor(() =>
        expect(visiblePaints()).toEqual([
          0x00ff00, 0xffff00, 0x0000ff, 0xff0000,
        ]),
      );
    } finally {
      renderer.destroy();
    }
    expect(
      pixiMock.meshInstances.every(
        (mesh) => mesh.destroy.mock.calls.length > 0,
      ),
    ).toBe(true);
  });
});

describe("mask picks while masks are prepared again", () => {
  /** A square of a 64x64 image, with an optional square hole in its middle. */
  function square(left: number, top: number, size: number, hole = 0) {
    const data = new Uint8Array(64 * 64);
    const holeStart = (size - hole) / 2;
    for (let y = 0; y < size; y += 1)
      for (let x = 0; x < size; x += 1) {
        const inHole =
          hole > 0 &&
          x >= holeStart &&
          x < holeStart + hole &&
          y >= holeStart &&
          y < holeStart + hole;
        if (!inHole) data[(top + y) * 64 + left + x] = 1;
      }
    return encodeBinaryMask(data, 64, 64);
  }
  // Version 0: "under" at the top left, "over" overlapping it with a hole.
  // Version 1: "under" moves down and changes class; every object is new.
  const UNDER_0 = square(0, 0, 40);
  const UNDER_1 = square(0, 24, 40);
  const OVER = square(20, 20, 40, 10);
  function frameAt(version: number): DetectionFrame {
    return {
      mediaTime: 0,
      detections: [
        {
          id: "under",
          className: `v${version}`,
          mask: { ...(version === 0 ? UNDER_0 : UNDER_1) },
        },
        { id: "over", className: "over", mask: { ...OVER } },
      ],
    };
  }
  const AT = {
    oldUnder: { x: 10, y: 10 },
    newUnder: { x: 10, y: 50 },
    overlap: { x: 30, y: 30 },
    hole: { x: 38, y: 38 },
    empty: { x: 62, y: 2 },
  };
  const VERSION_1_PICKS = {
    oldUnder: null,
    newUnder: "under",
    overlap: "over",
    hole: "under",
    empty: null,
  };
  /** No artifactKey: every new style is a new artifact. */
  function plainStyle(color: number): MaskStyle {
    return {
      resolve: (detection) =>
        detection.mask
          ? { alpha: 0.5, color, mask: detection.mask }
          : undefined,
    };
  }

  type Pick = {
    detection: { id: string; className?: string; mask?: DetectionMask };
  } | null;

  function send(
    type: "pointerdown" | "pointerup" | "pointermove",
    point: { x: number; y: number },
    button = 0,
  ) {
    const handler = pixiMock.containerInstances
      .flatMap((container) => container.on.mock.calls)
      .find(([name]) => name === type)?.[1];
    expect(handler).toBeTypeOf("function");
    handler({
      button,
      buttons: type === "pointerdown" ? 1 << button : 0,
      getLocalPosition: () => point,
      pointerId: 1,
      timeStamp: 0,
    });
  }

  /**
   * Masks on screen, in drawing order: mask meshes in the stage tree whose
   * ancestors are all visible.
   */
  function drawnMasks() {
    const masks: Display[] = [];
    const walk = (display: Display) => {
      if (display.visible === false) return;
      if (
        (display.shader?.resources.maskUniforms?.uniforms.uFillPalette[7] ??
          0) > 0
      )
        masks.push(display);
      (display.children ?? []).forEach(walk);
    };
    const root = pixiMock.stageAddChild.mock.calls.at(-1)?.[0] as
      Display | undefined;
    if (root) walk(root);
    return masks.sort((left, right) => left.zIndex! - right.zIndex!);
  }

  /** The first point of a drawn mask that no mask drawn above it covers. */
  function topPointOf(mask: Display, drawn: readonly Display[]) {
    const covers = (display: Display, x: number, y: number) => {
      const [left, top] = display.position!.set.mock.lastCall!;
      const { height, resource, width } = display.shader!.resources.uTexture!
        .options as { height: number; resource: Uint8Array; width: number };
      const column = Math.floor(x - left);
      const row = Math.floor(y - top);
      return (
        column >= 0 &&
        row >= 0 &&
        column < width * 8 &&
        row < height &&
        (resource[row * width + (column >> 3)]! & (1 << (column & 7))) !== 0
      );
    };
    const above = drawn.slice(drawn.indexOf(mask) + 1);
    for (let y = 0.5; y < 64; y += 1)
      for (let x = 0.5; x < 64; x += 1)
        if (covers(mask, x, y) && !above.some((other) => covers(other, x, y)))
          return { x, y };
    throw new Error("The mask is drawn nowhere on top.");
  }

  async function scene(
    options: {
      readonly maskOrder?: "detection";
      readonly filter?: (detection: { id?: unknown }) => boolean;
      readonly first?: DetectionFrame;
    } = { maskOrder: "detection" },
  ) {
    resetMocks();
    let version = 0;
    let frame = options.first ?? frameAt(0);
    let diagnostics: RenderPreparationDiagnostics | undefined;
    const presses: Pick[] = [];
    const hovers: Pick[] = [];
    const renderer = await createRenderer(false, false, {
      source: createStaticImageMediaSource({
        draw() {},
        height: 64,
        width: 64,
      }),
      src: undefined,
      maskOrder: options.maskOrder,
      labelStyle: null,
      boxStyle: null,
      maskStyle: plainStyle(0xff0000),
      detectionSource: {
        getVersion: () => version,
        loadFrames: async () => [frame],
      },
      renderPreparation: {
        mode: RenderPreparationMode.MainThread,
        onDiagnostics: (next: RenderPreparationDiagnostics) => {
          diagnostics = next;
        },
      },
      interaction: {
        filter: options.filter,
        onPointerPress: ({ pick }: { pick: Pick }) => {
          presses.push(pick);
          return "handled" as const;
        },
        onHover: (pick: Pick) => {
          hovers.push(pick);
        },
      },
    });
    /** The status of the mask artifact on screen, from preparation diagnostics. */
    const status = () =>
      diagnostics?.artifacts.find(
        (artifact) => artifact.kind === RenderPreparationArtifactKind.MaskFrame,
      )?.activeFrame?.status;
    const ordered = options.maskOrder === "detection";
    const prepared = async (masks = frame.detections.length) => {
      await vi.waitFor(() => {
        expect(status()).toBe(RenderPreparationArtifactFrameStatus.Prepared);
        if (ordered) expect(drawnMasks()).toHaveLength(masks);
      });
    };
    const press = (point: { x: number; y: number }, button = 0) => {
      send("pointerdown", point, button);
      send("pointerup", point, button);
      return presses.at(-1) ?? null;
    };
    await prepared();
    return {
      renderer,
      prepared,
      /**
       * The frame is pending, and in detection order its masks are drawn,
       * bottom to top, where a press on each one picks `picks`: a mask kept
       * on screen is the mask a press there picks, unless
       * `interaction.filter` leaves it out.
       */
      expectPending(picks: readonly (string | null)[] = []) {
        expect(status()).toBe(RenderPreparationArtifactFrameStatus.Pending);
        if (!ordered) return;
        const drawn = drawnMasks();
        expect(
          drawn.map(
            (mask) => press(topPointOf(mask, drawn))?.detection.id ?? null,
          ),
        ).toEqual(picks);
      },
      press,
      hover(point: { x: number; y: number }) {
        send("pointermove", point);
        return hovers.at(-1) ?? null;
      },
      async moveUnder() {
        version += 1;
        frame = frameAt(version);
        await renderer.refresh();
      },
      async replace(next: DetectionFrame) {
        version += 1;
        frame = next;
        await renderer.refresh();
      },
    };
  }
  type Scene = Awaited<ReturnType<typeof scene>>;
  const ids = (picks: readonly Pick[]) =>
    picks.map((pick) => pick?.detection.id ?? null);
  const pressEverywhere = (s: Scene) =>
    Object.fromEntries(
      Object.entries(AT).map(([name, point]) => [name, s.press(point)]),
    );

  it("picks a moved mask while it is prepared, as it does once prepared", async () => {
    const s = await scene();
    try {
      expect(ids([s.press(AT.oldUnder), s.press(AT.overlap)])).toEqual([
        "under",
        "over",
      ]);
      await s.moveUnder();
      s.expectPending(["over"]);
      const pending = pressEverywhere(s);
      await s.prepared();
      const ready = pressEverywhere(s);
      for (const picks of [pending, ready]) {
        expect(
          Object.fromEntries(
            Object.entries(picks).map(([name, pick]) => [
              name,
              pick?.detection.id ?? null,
            ]),
          ),
        ).toEqual(VERSION_1_PICKS);
        expect(picks.newUnder?.detection).toMatchObject({
          className: "v1",
          mask: { counts: UNDER_1.counts },
        });
      }
    } finally {
      s.renderer.destroy();
    }
  });

  it("answers a right-click and hovers right after a style change", async () => {
    const s = await scene();
    try {
      await s.moveUnder();
      await s.prepared();
      s.renderer.setPresentation({ maskStyle: plainStyle(0x00ff00) });
      s.hover(AT.empty);
      s.expectPending(["under", "over"]);
      const gestures = () => [
        s.press(AT.newUnder, 2),
        s.hover(AT.hole),
        s.hover(AT.empty),
        s.hover(AT.overlap),
      ];
      expect(ids(gestures())).toEqual(["under", "under", null, "over"]);
      await s.prepared();
      s.hover(AT.empty);
      expect(ids(gestures())).toEqual(["under", "under", null, "over"]);
    } finally {
      s.renderer.destroy();
    }
  });

  it("picks the mask beneath a hidden one while prepared and once prepared", async () => {
    const s = await scene();
    try {
      s.renderer.setPresentation({
        visibility: { hiddenDetectionIds: ["over"] },
      });
      s.expectPending(["under"]);
      expect(s.press(AT.overlap)?.detection.id).toBe("under");
      await s.prepared(1);
      expect(s.press(AT.overlap)?.detection.id).toBe("under");
    } finally {
      s.renderer.destroy();
    }
  });

  it("applies interaction.filter while prepared and once prepared", async () => {
    const s = await scene({
      maskOrder: "detection",
      filter: (detection) => detection.id !== "over",
    });
    try {
      await s.moveUnder();
      // The filtered mask stays drawn and unpicked, as it is once prepared.
      s.expectPending([null]);
      expect(ids([s.press(AT.overlap), s.press(AT.hole)])).toEqual([
        "under",
        "under",
      ]);
      await s.prepared();
      expect(ids([s.press(AT.overlap), s.press(AT.hole)])).toEqual([
        "under",
        "under",
      ]);
    } finally {
      s.renderer.destroy();
    }
  });

  const threeMasks = (): DetectionFrame => ({
    mediaTime: 0,
    detections: [
      { id: "a", mask: square(2, 2, 12) },
      { id: "b", mask: square(22, 2, 12) },
      { id: "c", mask: square(42, 2, 12) },
    ],
  });
  const CENTRE = { a: { x: 8, y: 8 }, b: { x: 28, y: 8 }, c: { x: 48, y: 8 } };

  it("takes a deleted mask off at once and keeps the others", async () => {
    const s = await scene({ maskOrder: "detection", first: threeMasks() });
    try {
      const [a, , c] = threeMasks().detections;
      await s.replace({ mediaTime: 0, detections: [{ ...a! }, { ...c! }] });
      s.expectPending(["a", "c"]);
      expect(s.press(CENTRE.b)).toBeNull();
      await s.prepared();
    } finally {
      s.renderer.destroy();
    }
  });

  it("keeps every mask in the new paint after a style change", async () => {
    const s = await scene({ maskOrder: "detection", first: threeMasks() });
    try {
      s.renderer.setPresentation({ maskStyle: plainStyle(0x00ff00) });
      s.expectPending(["a", "b", "c"]);
      expect(visiblePaints()).toEqual([0x00ff00, 0x00ff00, 0x00ff00]);
    } finally {
      s.renderer.destroy();
    }
  });

  it("draws a reshaped or new mask once prepared, and picks it before", async () => {
    const s = await scene({ maskOrder: "detection", first: threeMasks() });
    try {
      const [, b, c] = threeMasks().detections;
      await s.replace({
        mediaTime: 0,
        detections: [
          { id: "a", mask: square(2, 2, 16) },
          { ...b! },
          { ...c! },
          { id: "d", mask: square(2, 40, 12) },
        ],
      });
      s.expectPending(["b", "c"]);
      expect(
        ids([
          s.press(CENTRE.a),
          s.press({ x: 16, y: 16 }),
          s.press({ x: 8, y: 46 }),
        ]),
      ).toEqual(["a", "a", "d"]);
      await s.prepared();
    } finally {
      s.renderer.destroy();
    }
  });

  it("keeps the unchanged masks through a style change and then an edit", async () => {
    const s = await scene({ maskOrder: "detection", first: threeMasks() });
    try {
      s.renderer.setPresentation({ maskStyle: plainStyle(0x00ff00) });
      const [, b, c] = threeMasks().detections;
      await s.replace({
        mediaTime: 0,
        detections: [{ id: "a", mask: square(2, 2, 16) }, { ...b! }, { ...c! }],
      });
      s.expectPending(["b", "c"]);
      expect(visiblePaints()).toEqual([0x00ff00, 0x00ff00]);
    } finally {
      s.renderer.destroy();
    }
  });

  it("keeps the default mask order picking nothing while prepared", async () => {
    const s = await scene({});
    try {
      expect(s.press(AT.overlap)?.detection.id).toBe("over");
      await s.moveUnder();
      s.expectPending();
      expect(s.press(AT.overlap)).toBeNull();
      await s.prepared();
      expect(s.press(AT.overlap)?.detection.id).toBe("over");
    } finally {
      s.renderer.destroy();
    }
  });
});

describe("masks kept on screen while prepared again", () => {
  const size = 128;
  const corner = encodeBinaryMask(
    Uint8Array.from(
      { length: size * size },
      (_, pixel) => +(pixel % size < 3 && pixel < size * 3),
    ),
    size,
    size,
  );
  const whole = encodeBinaryMask(
    new Uint8Array(size * size).fill(1),
    size,
    size,
  );
  const red = new BaseMaskStyle({ color: () => 0xff0000 });
  const common = {
    boxStyle: null,
    labelStyle: null,
    maskStyle: red,
    renderPreparation: { mode: RenderPreparationMode.MainThread },
  };
  type Shown = Display & {
    shader: { resources: Record<string, { [key: string]: unknown }> };
  };
  /** The visible mesh whose shader binds this resource. */
  function shown(resource: string) {
    return (pixiMock.meshInstances as Display[]).find(
      (mesh) =>
        mesh.visible &&
        (mesh.shader?.resources as Record<string, unknown> | undefined)?.[
          resource
        ],
    ) as Shown | undefined;
  }
  function editableSource(first: DetectionFrame) {
    let version = 0;
    let frame = first;
    return {
      detectionSource: {
        getVersion: () => version,
        loadFrames: async () => [frame],
      },
      replace(next: DetectionFrame) {
        version += 1;
        frame = next;
      },
    };
  }

  it("binds the replacement's own coverage after a style swaps the mask", async () => {
    resetMocks();
    const drawing = (mask: DetectionMask): MaskStyle => ({
      resolve: () => ({ alpha: 1, color: 0xff0000, mask }),
    });
    const textureHeight = () =>
      (
        shown("maskUniforms")?.shader.resources.maskUniforms!
          .uniforms as Paint & {
          uTextureSize: Float32Array;
        }
      )?.uTextureSize[1];
    const renderer = await createRenderer(false, false, {
      ...common,
      maskOrder: "detection",
      maskStyle: drawing(corner),
      detectionFrames: [
        { mediaTime: 0, detections: [{ id: "a", mask: corner }] },
      ],
    });
    try {
      await vi.waitFor(() => expect(textureHeight()).toBeLessThan(size));
      renderer.setPresentation({ maskStyle: drawing(whole) });
      await vi.waitFor(() => expect(textureHeight()).toBe(size));
      expect(
        shown("maskUniforms")?.shader.resources.uTexture!.options,
      ).toMatchObject({ height: size, width: 16 });
    } finally {
      renderer.destroy();
    }
  });

  for (const maskOrder of [undefined, "detection"] as const) {
    const order = maskOrder ?? "dense";

    it(`never draws a halo from the old ids after a reorder (${order} order)`, async () => {
      resetMocks();
      const halo = {
        resolve: (detection: { id?: unknown }) =>
          detection.id === "a"
            ? { alpha: 1, color: 0xff0000, spread: 4 }
            : undefined,
      };
      const first = {
        mediaTime: 0,
        detections: [
          { id: "a", mask: corner },
          { id: "b", mask: whole },
        ],
      };
      const source = editableSource(first);
      const renderer = await createRenderer(false, false, {
        ...common,
        maskOrder,
        maskHaloStyle: halo,
        detectionSource: source.detectionSource,
      });
      const haloPalette = () =>
        (
          shown("haloUniforms")?.shader.resources.haloUniforms as
            { uniforms: { uHaloPalette: Float32Array } } | undefined
        )?.uniforms.uHaloPalette;
      try {
        await vi.waitFor(() => expect(haloPalette()?.[7]).toBe(1));
        const oldIds = shown("haloUniforms")!.shader.resources.uTexture;
        source.replace({
          ...first,
          detections: [...first.detections].reverse(),
        });
        await renderer.refresh();
        renderer.setPresentation({
          maskStyle: red,
          maskHaloStyle: { ...halo },
        });
        // The old raster names "a" with id 1; after the reorder "a" is id 2.
        expect(
          shown("haloUniforms")?.shader.resources.uTexture === oldIds &&
            haloPalette()?.[11] === 1,
        ).toBe(false);
      } finally {
        renderer.destroy();
      }
    });

    it(`takes a deleted mask's focus cutout off at once (${order} order)`, async () => {
      resetMocks();
      const source = editableSource({
        mediaTime: 0,
        detections: [
          { id: "a", mask: corner },
          { id: "b", mask: whole },
        ],
      });
      const renderer = await createRenderer(false, false, {
        ...common,
        maskOrder,
        focusStyle: new BaseFocusStyle({
          targetMode: FocusTargetMode.Ambient,
        }),
        detectionSource: source.detectionSource,
      });
      const focusIds = () => shown("focusUniforms")?.shader.resources.uTexture;
      try {
        await vi.waitFor(() =>
          expect(
            (
              shown("focusUniforms")?.shader.resources.focusUniforms as
                { uniforms: { uAmbient: number } } | undefined
            )?.uniforms.uAmbient,
          ).toBe(1),
        );
        const oldIds = focusIds();
        source.replace({
          mediaTime: 0,
          detections: [{ id: "a", mask: corner }],
        });
        await renderer.refresh();
        expect(focusIds()).not.toBe(oldIds);
      } finally {
        renderer.destroy();
      }
    });

    it(`clears the masks at once when every annotation is hidden (${order} order)`, async () => {
      resetMocks();
      const renderer = await createRenderer(false, false, {
        ...common,
        maskOrder,
        detectionFrames: [
          { mediaTime: 0, detections: [{ id: "a", mask: corner }] },
        ],
      });
      try {
        await vi.waitFor(() =>
          expect(renderer.getState().drawnMaskFrameTime).toBe(0),
        );
        renderer.setPresentation({ visibility: { annotationsHidden: true } });
        expect(shown("maskUniforms")).toBeUndefined();
        expect(renderer.getState().drawnMaskFrameTime).toBeNull();
      } finally {
        renderer.destroy();
      }
    });
  }

  it("drops the old ids when only the drawing order changes", async () => {
    resetMocks();
    const halo = {
      resolve: (detection: { id?: unknown }) =>
        detection.id === "a"
          ? { alpha: 1, color: 0xff0000, spread: 4 }
          : undefined,
    };
    const first = {
      mediaTime: 0,
      detections: [
        { id: "a", mask: corner, zIndex: 0 },
        { id: "b", mask: whole, zIndex: 1 },
      ],
    };
    const source = editableSource(first);
    const renderer = await createRenderer(false, false, {
      ...common,
      maskOrder: "detection",
      maskHaloStyle: halo,
      detectionSource: source.detectionSource,
    });
    const haloIds = () =>
      shown("haloUniforms")?.shader.resources.uTexture as
        { options: { resource: Uint8Array } } | undefined;
    try {
      // "b" covers "a" and is drawn above it, so the ids give the corner to it.
      await vi.waitFor(() => expect(haloIds()?.options.resource[0]).toBe(2));
      const oldIds = haloIds();
      source.replace({
        ...first,
        detections: [
          { ...first.detections[0]!, zIndex: 2 },
          first.detections[1]!,
        ],
      });
      await renderer.refresh();
      expect(haloIds()).not.toBe(oldIds);
      await vi.waitFor(() => expect(haloIds()?.options.resource[0]).toBe(1));
    } finally {
      renderer.destroy();
    }
  });

  it("takes a solid polygon's raster off when it becomes a dashed outline", async () => {
    resetMocks();
    const points = [
      { x: 1, y: 1 },
      { x: 20, y: 1 },
      { x: 20, y: 20 },
    ];
    const renderer = await createRenderer(false, false, {
      ...common,
      maskStyle: null,
      polygonStyle: {
        resolve: () => ({ fill: { alpha: 1, color: 0xff0000 }, points }),
      },
      detectionFrames: [
        { mediaTime: 0, detections: [{ polygon: { points } }] },
      ],
    });
    try {
      await vi.waitFor(() => expect(shown("maskUniforms")).toBeDefined());
      renderer.setPresentation({
        polygonStyle: {
          resolve: () => ({
            points,
            stroke: { alpha: 1, color: 0xffffff, dash: [4, 2], width: 1 },
          }),
        },
      });
      expect(shown("maskUniforms")).toBeUndefined();
    } finally {
      renderer.destroy();
    }
  });

  it("takes held masks off and renders when the worker fails for good", async () => {
    resetMocks();
    let failing = false;
    let diagnostics: RenderPreparationDiagnostics | undefined;
    let picked: unknown = "no press";
    const listeners: ((event: { data: unknown }) => void)[] = [];
    const worker = {
      addEventListener(type: string, listener: (typeof listeners)[number]) {
        if (type === "message") listeners.push(listener);
      },
      removeEventListener() {},
      terminate() {},
      postMessage({
        job,
        requestId,
      }: {
        job: {
          instructions: SerializableMaskInstruction[];
          key: string;
          maxRasterWidth?: number;
        };
        requestId: number;
      }) {
        queueMicrotask(() => {
          const frame = createIdMaskRasterFrame(
            job.instructions,
            job.maxRasterWidth,
          )!;
          const result = failing
            ? { error: "worker crashed", type: "error" }
            : {
                ...frame,
                artifactKind: "idMask",
                packedMaskCoverage: createPackedMaskCoverageEntries(
                  job.instructions,
                ),
                raster: frame.data,
                type: "complete",
              };
          for (const listener of listeners)
            listener({ data: { ...result, key: job.key, requestId } });
        });
      },
    };
    const renderer = await createRenderer(false, false, {
      ...common,
      source: createStaticImageMediaSource({
        draw() {},
        height: size,
        width: size,
      }),
      src: undefined,
      maskOrder: "detection",
      detectionFrames: [
        { mediaTime: 0, detections: [{ id: "a", mask: whole }] },
      ],
      interaction: {
        onPointerPress: ({ pick }: { pick: unknown }) => {
          picked = pick;
          return "handled" as const;
        },
      },
      renderPreparation: {
        maskFrame: { workerCount: 1 },
        mode: RenderPreparationMode.Worker,
        onDiagnostics: (next: RenderPreparationDiagnostics) => {
          diagnostics = next;
        },
        workerFactory: { createWorker: () => worker },
      },
    });
    const renders: boolean[] = [];
    pixiMock.render.mockImplementation(() => {
      renders.push(shown("maskUniforms") !== undefined);
    });
    try {
      await vi.waitFor(() => expect(shown("maskUniforms")).toBeDefined());
      failing = true;
      renderer.setPresentation({
        maskStyle: new BaseMaskStyle({ color: () => 0x00ff00 }),
      });
      expect(renders.at(-1)).toBe(true);
      await vi.waitFor(() =>
        expect(diagnostics?.message).toBe("worker crashed"),
      );
      // No draw was asked for: the notification of the failure took the
      // held mask off and rendered the scene without it.
      expect(shown("maskUniforms")).toBeUndefined();
      expect(renders.at(-1)).toBe(false);
      for (const type of ["pointerdown", "pointerup"] as const)
        pixiMock.containerInstances
          .flatMap((container) => container.on.mock.calls)
          .find(([name]) => name === type)?.[1]({
            button: 0,
            buttons: type === "pointerdown" ? 1 : 0,
            getLocalPosition: () => ({ x: 10, y: 10 }),
            pointerId: 1,
            timeStamp: 0,
          });
      expect(picked).toBeNull();
    } finally {
      pixiMock.render.mockReset();
      renderer.destroy();
    }
  });
});

type Paint = {
  uFillPalette: Float32Array;
  uStrokePalette: Float32Array;
  uStrokePixelRatio: number;
};
type Display = {
  children?: Display[];
  sortableChildren?: boolean;
  zIndex?: number;
  visible?: boolean;
  fill?: ReturnType<typeof vi.fn>;
  position?: { set: ReturnType<typeof vi.fn> };
  shader?: {
    resources: {
      maskUniforms?: { uniforms: Paint };
      uTexture?: { options: unknown };
    };
  };
};
function liveMaskPaints(): Paint[] {
  return pixiMock.meshInstances.flatMap((mesh) => {
    const display = mesh as Display;
    const paint = display.shader?.resources.maskUniforms?.uniforms;
    return display.visible && paint?.uFillPalette[7] ? [paint] : [];
  });
}
function visiblePaints() {
  const colors: number[] = [];
  function collect(display: Display) {
    if (display.visible === false) return;
    const paint = display.shader?.resources.maskUniforms?.uniforms;
    if (paint?.uFillPalette[7])
      colors.push(
        Math.round(paint.uFillPalette[4]! * 255) * 65536 +
          Math.round(paint.uFillPalette[5]! * 255) * 256 +
          Math.round(paint.uFillPalette[6]! * 255),
      );
    const fill = display.fill?.mock.calls.at(-1)?.[0];
    if (fill?.alpha === 1) colors.push(fill.color);
    const children = [...(display.children ?? [])];
    if (display.sortableChildren)
      children.sort((left, right) => (left.zIndex ?? 0) - (right.zIndex ?? 0));
    children.forEach(collect);
  }
  const root = pixiMock.stageAddChild.mock.calls.at(-1)?.[0];
  if (root) collect(root);
  return colors;
}
