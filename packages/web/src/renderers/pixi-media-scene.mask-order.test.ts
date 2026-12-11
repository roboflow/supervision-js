import { describe, expect, it, vi } from "vitest";
import {
  BaseBoxStyle,
  BasePolygonStyle,
  encodeBinaryMask,
  createAnnotationEditingEngine,
  DetectionPickTarget,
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
  it("keeps default masks below vectors with an editing engine", async () => {
    resetMocks();
    const renderer = await createRenderer(false, false, {
      editingEngine: createAnnotationEditingEngine(),
      labelStyle: null,
      maskStyle: style(1),
      boxStyle: new BaseBoxStyle({ fill: { color: 0x0000ff, alpha: 1 } }),
      detectionFrames: [
        {
          mediaTime: 0,
          detections: [
            {
              id: "box",
              zIndex: 0,
              rect: { x: 32, y: 32, width: 64, height: 64 },
            },
            { id: "red", zIndex: 1, mask },
          ],
        },
      ],
      renderPreparation: { mode: RenderPreparationMode.MainThread },
    });
    try {
      await vi.waitFor(() => expect(liveMaskPaints()).toHaveLength(1));
      expect(visiblePaints().at(-1)).toBe(0x0000ff);
    } finally {
      renderer.destroy();
    }
  });

  it.each([
    ["detection", "cancel", "visibility"],
    [undefined, "cancel", "visibility"],
    ["detection", "commit", "visibility"],
    [undefined, "commit", "visibility"],
    ["detection", "cancel", "style"],
    [undefined, "commit", "style"],
    ["detection", "cancel", "mask-layer"],
    [undefined, "commit", "mask-layer"],
  ] as const)(
    "keeps mask geometry through redraws and rebuilds (%s, %s, %s)",
    async (maskOrder, finish, rebuild) => {
      resetMocks();
      const pixels = new Uint8Array(64 * 64);
      pixels[10 * 64 + 10] = 1;
      const movingMask = encodeBinaryMask(pixels, 64, 64);
      const detection = {
        id: "red",
        mask: movingMask,
        rect: { x: 10.5, y: 10.5, width: 1, height: 1 },
        polygon: {
          points: [
            { x: 10, y: 10 },
            { x: 20, y: 10 },
            { x: 10, y: 20 },
          ],
        },
      };
      let frame: DetectionFrame = {
        mediaTime: 0,
        detections: [detection, { id: "green", mask: movingMask }],
      };
      let version = 0;
      const engine = createAnnotationEditingEngine({
        onCommit: (moved) => {
          frame = { ...frame, detections: [moved, frame.detections[1]!] };
          version++;
        },
      });
      const presentation = {
        labelStyle: null,
        maskStyle: style(1),
        boxStyle: new BaseBoxStyle({
          fill: { color: 0x123456, alpha: 1 },
          shouldRender: (entry) => entry.id === "red",
        }),
        polygonStyle: new BasePolygonStyle({
          fill: { color: 0xabcdef, alpha: 1 },
        }),
      };
      const renderer = await createRenderer(false, false, {
        editingEngine: engine,
        maskOrder,
        ...presentation,
        detectionSource: {
          getVersion: () => version,
          loadFrames: async () => [frame],
        },
        renderPreparation: { mode: RenderPreparationMode.MainThread },
      });
      const updatePresentation = (
        next: Parameters<typeof renderer.setPresentation>[0],
      ) => {
        renderer.setPresentation({ ...presentation, ...next });
      };
      try {
        await vi.waitFor(() => expect(liveMaskPaints()).toHaveLength(2));
        type MovingMaskDisplay = Display & {
          position: { set: ReturnType<typeof vi.fn> };
        };
        const visibleMeshes = () =>
          pixiMock.meshInstances
            .map((mesh) => mesh as unknown as MovingMaskDisplay)
            .filter(
              (mesh) =>
                mesh.visible &&
                mesh.shader?.resources.maskUniforms?.uniforms.uFillPalette[7],
            );
        let meshes = visibleMeshes();
        const initial = meshes.map(
          (mesh) => mesh.position.set.mock.lastCall as [number, number],
        );
        const box = pixiMock.graphicsInstances.find((graphics) =>
          graphics.fill.mock.calls.some(([fill]) => fill.color === 0x123456),
        )!;
        const polygon = pixiMock.graphicsInstances.find((graphics) =>
          graphics.fill.mock.calls.some(([fill]) => fill.color === 0xabcdef),
        )!;
        expect(polygon.visible).toBe(true);
        expect(box.visible).toBe(true);
        const point = { x: 10, y: 10 };
        engine.pointerDown(
          { point, timestamp: 0 },
          {
            detection,
            detectionIndex: 0,
            frame,
            mediaTime: 0,
            point,
            target: DetectionPickTarget.Mask,
          },
        );
        engine.pointerMove({ point: { x: 20, y: 25 }, timestamp: 16 });
        expect(meshes[0]!.position.set).toHaveBeenLastCalledWith(
          initial[0]![0] + 10,
          initial[0]![1] + 15,
        );
        expect(meshes[1]!.position.set).toHaveBeenLastCalledWith(
          ...initial[1]!,
        );
        expect(box.visible).toBe(true);
        expect([box.x, box.y]).toEqual([10, 15]);
        expect(polygon.visible).toBe(true);
        expect([polygon.x, polygon.y]).toEqual([10, 15]);
        for (const deltaY of [-100, 50]) {
          renderer.zoomViewportFromWheel({ x: 32, y: 32 }, deltaY);
          expect(engine.getState().kind).toBe("moving");
          expect([box.x, box.y]).toEqual([10, 15]);
          expect([polygon.x, polygon.y]).toEqual([10, 15]);
          expect(meshes[0]!.position.set).toHaveBeenLastCalledWith(
            initial[0]![0] + 10,
            initial[0]![1] + 15,
          );
        }
        renderer.setViewportTransform({
          scale: renderer.getViewportTransform().scale * 1.25,
        });
        await renderer.refresh();
        expect([box.x, box.y]).toEqual([10, 15]);
        expect([polygon.x, polygon.y]).toEqual([10, 15]);
        if (rebuild === "visibility") {
          updatePresentation({ visibility: { annotationsHidden: true } });
          await vi.waitFor(() => expect(visibleMeshes()).toHaveLength(0));
          updatePresentation({
            visibility: { annotationsHidden: false },
          });
        } else {
          if (rebuild === "mask-layer") {
            updatePresentation({ maskStyle: null });
            await vi.waitFor(() => expect(visibleMeshes()).toHaveLength(0));
          }
          updatePresentation({
            maskStyle: { ...style(1), artifactKey: `rebuilt:${rebuild}` },
          });
        }
        await vi.waitFor(() => expect(visibleMeshes()).toHaveLength(2));
        meshes = visibleMeshes();
        expect(engine.getState().kind).toBe("moving");
        expect(meshes[0]!.position.set).toHaveBeenLastCalledWith(
          initial[0]![0] + 10,
          initial[0]![1] + 15,
        );
        expect(meshes[1]!.position.set).toHaveBeenLastCalledWith(
          ...initial[1]!,
        );
        expect([box.x, box.y]).toEqual([10, 15]);
        expect([polygon.x, polygon.y]).toEqual([10, 15]);
        if (finish === "cancel") {
          updatePresentation({ visibility: { annotationsHidden: true } });
          await vi.waitFor(() => expect(visibleMeshes()).toHaveLength(0));
          engine.cancel();
          updatePresentation({
            visibility: { annotationsHidden: false },
          });
          await vi.waitFor(() => expect(visibleMeshes()).toHaveLength(2));
          meshes = visibleMeshes();
          renderer.zoomViewportFromWheel({ x: 32, y: 32 }, -100);
          expect(box.visible).toBe(true);
          expect([box.x, box.y]).toEqual([0, 0]);
          expect([polygon.x, polygon.y]).toEqual([0, 0]);
          expect(meshes[0]!.position.set).toHaveBeenLastCalledWith(
            ...initial[0]!,
          );
        } else {
          engine.pointerUp({ point: { x: 20, y: 25 }, timestamp: 32 });
          await renderer.refresh();
          await vi.waitFor(() =>
            expect(polygon.poly).toHaveBeenLastCalledWith(
              [20, 25, 30, 25, 20, 35],
              true,
            ),
          );
          expect([polygon.x, polygon.y]).toEqual([0, 0]);
          renderer.zoomViewportFromWheel({ x: 32, y: 32 }, -100);
          expect([box.x, box.y]).toEqual([0, 0]);
          expect([polygon.x, polygon.y]).toEqual([0, 0]);
          expect(frame.detections[0]!.polygon!.points).toEqual([
            { x: 20, y: 25 },
            { x: 30, y: 25 },
            { x: 20, y: 35 },
          ]);
        }
      } finally {
        renderer.destroy();
      }
    },
  );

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

  /** Masks on screen: mask meshes in the stage tree whose ancestors are all visible. */
  function drawnMasks() {
    let count = 0;
    const walk = (display: Display) => {
      if (display.visible === false) return;
      if (
        (display.shader?.resources.maskUniforms?.uniforms.uFillPalette[7] ??
          0) > 0
      )
        count += 1;
      (display.children ?? []).forEach(walk);
    };
    const root = pixiMock.stageAddChild.mock.calls.at(-1)?.[0] as
      Display | undefined;
    if (root) walk(root);
    return count;
  }

  async function scene(
    options: {
      readonly maskOrder?: "detection";
      readonly filter?: (detection: { id?: unknown }) => boolean;
    } = { maskOrder: "detection" },
  ) {
    resetMocks();
    let version = 0;
    let frame = frameAt(0);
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
    const prepared = async (masks = 2) => {
      await vi.waitFor(() => {
        expect(status()).toBe(RenderPreparationArtifactFrameStatus.Prepared);
        if (ordered) expect(drawnMasks()).toBe(masks);
      });
    };
    await prepared();
    return {
      renderer,
      prepared,
      expectPending() {
        expect(status()).toBe(RenderPreparationArtifactFrameStatus.Pending);
        if (ordered) expect(drawnMasks()).toBe(0);
      },
      press(point: { x: number; y: number }, button = 0) {
        send("pointerdown", point, button);
        send("pointerup", point, button);
        return presses.at(-1) ?? null;
      },
      hover(point: { x: number; y: number }) {
        send("pointermove", point);
        return hovers.at(-1) ?? null;
      },
      async moveUnder() {
        version += 1;
        frame = frameAt(version);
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
      s.expectPending();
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
      s.expectPending();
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
      s.expectPending();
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
      s.expectPending();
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
  shader?: { resources: { maskUniforms?: { uniforms: Paint } } };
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
