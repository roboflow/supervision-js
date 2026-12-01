import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  BaseFocusStyle,
  FocusTargetMode,
  AnnotationGestureStateKind,
  createAnnotationEditingEngine,
  type AnnotationEditingEngine,
  type AnnotationEditingState,
  type AnnotationGuideContext,
  type LabelBoundary,
  type LabelStyle,
  type PreviewOverlayData,
} from "supervision-js-core";

import {
  createRenderer,
  domMock,
  flushPixiTicker,
  pixiMock,
  resetMocks,
} from "../../../../test/media-renderer-harness";

beforeEach(() => {
  resetMocks();
});

describe("media renderer on a still image", () => {
  it.each([0, 150, NaN, Infinity, -Infinity])(
    "runs an opted-in %sms focus transition and stops when settled",
    async (duration) => {
      const animates = Number.isFinite(duration) && duration > 0;
      let visible = true;
      const style = () =>
        new BaseFocusStyle({
          targetMode: FocusTargetMode.Ambient,
          fill: { alpha: 0.5, color: 0x000000 },
          shouldRender: () => visible,
          transitionDurationMs: duration,
        });
      const renderer = await createStillRenderer({
        detectionFrames: [
          {
            detections: [
              { id: "subject", rect: { x: 50, y: 50, width: 20, height: 20 } },
            ],
            mediaTime: 0,
          },
        ],
        focusStyle: style(),
      });
      const findFocus = () =>
        pixiMock.graphicsInstances.find((graphics) =>
          graphics.fill.mock.calls.some(
            ([fill]) => fill?.alpha === 0.5 && fill?.color === 0x000000,
          ),
        );
      await vi.waitFor(() => expect(findFocus()).toBeDefined());
      const focus = findFocus();
      if (!focus) throw new Error("Expected the drawn focus layer");
      const tick = (time: number) => {
        const renders = renderer.getRenderCount() ?? 0;
        flushPixiTicker(time);
        expect(renderer.getRenderCount()).toBe(renders + 1);
        expect(pixiMock.render).toHaveBeenCalledTimes(renders + 1);
      };

      expect(focus.alpha).toBe(1);
      expect(pixiMock.tickerStart).not.toHaveBeenCalled();

      for (const [index, nextVisible] of [false, true].entries()) {
        visible = nextVisible;
        renderer.setPresentation({ focusStyle: style() });
        if (animates) {
          await vi.waitFor(() =>
            expect(pixiMock.tickerStart).toHaveBeenCalledTimes(index + 1),
          );
          expect(focus.alpha).toBe(nextVisible ? 0 : 1);
          tick(duration * index + duration / 2);
          expect(focus.alpha).toBeGreaterThan(0);
          expect(focus.alpha).toBeLessThan(1);
          tick(duration * (index + 1));
          expect(pixiMock.tickerStop).toHaveBeenCalledTimes(index + 1);
        } else {
          expect(pixiMock.tickerStart).not.toHaveBeenCalled();
        }
        await vi.waitFor(() => expect(focus.alpha).toBe(nextVisible ? 1 : 0));
        expect(focus.visible).toBe(nextVisible);
      }
      if (animates) {
        visible = false;
        renderer.setPresentation({ focusStyle: style() });
        await vi.waitFor(() =>
          expect(pixiMock.tickerStart).toHaveBeenCalledTimes(3),
        );
        const callback = pixiMock.tickerAdd.mock.calls.at(-1)?.[0];
        renderer.setPresentation({ focusStyle: null });
        expect(pixiMock.tickerStop).toHaveBeenCalledTimes(3);
        expect(pixiMock.tickerRemove).toHaveBeenCalledWith(callback);
      }
      await renderer.refresh();
      const settled = renderer.getRenderCount();
      await renderer.refresh();
      expect(renderer.getRenderCount()).toBe(settled);
      if (animates) {
        visible = true;
        renderer.setPresentation({ focusStyle: style() });
        await vi.waitFor(() =>
          expect(pixiMock.tickerStart).toHaveBeenCalledTimes(4),
        );
        const callback = pixiMock.tickerAdd.mock.calls.at(-1)?.[0];
        renderer.destroy();
        expect(pixiMock.tickerRemove).toHaveBeenCalledWith(callback);
        expect(pixiMock.appDestroy).toHaveBeenCalledOnce();
      } else {
        renderer.destroy();
      }
    },
  );

  it("applies ambient focus on the first rendered image without another display change", async () => {
    const renderer = await createStillRenderer({
      detectionFrames: [
        {
          detections: [
            { id: "subject", rect: { x: 50, y: 50, width: 20, height: 20 } },
          ],
          mediaTime: 0,
        },
      ],
      focusStyle: new BaseFocusStyle({
        targetMode: FocusTargetMode.Ambient,
        fill: { alpha: 0.5, color: 0x000000 },
      }),
    });
    const drawnFocus = () =>
      pixiMock.graphicsInstances.find((graphics) =>
        graphics.fill.mock.calls.some(
          ([fill]) => fill?.alpha === 0.5 && fill?.color === 0x000000,
        ),
      );
    await vi.waitFor(() => expect(drawnFocus()).toBeDefined());
    const focus = drawnFocus();
    expect(focus).toBeDefined();
    expect(focus).toHaveProperty("alpha", 1);
    expect(pixiMock.tickerStart).not.toHaveBeenCalled();
    renderer.destroy();
  });

  it("renders the image once and leaves Pixi's ticker stopped", async () => {
    const renderer = await createStillRenderer();

    expect(pixiMock.appInit).toHaveBeenCalledWith(
      expect.objectContaining({ autoStart: false }),
    );
    expect(pixiMock.tickerAdd).not.toHaveBeenCalled();
    expect(pixiMock.tickerStart).not.toHaveBeenCalled();
    expect(renderer.getRenderCount()).toBeGreaterThan(0);
    expect(pixiMock.render).toHaveBeenCalledTimes(
      renderer.getRenderCount() ?? -1,
    );

    renderer.destroy();
  });

  it("renders nothing for a refresh that changes nothing on screen", async () => {
    const renderer = await createStillRenderer();
    const settled = renderer.getRenderCount();
    expect(settled).not.toBeNull();

    await renderer.refresh();
    await renderer.refresh();

    expect(renderer.getRenderCount()).toBe(settled);

    renderer.destroy();
  });

  it("runs the ticker only while a loading spinner is on the image", async () => {
    const renderer = await createStillRenderer();

    renderer.setPresentation({ visibility: { loadingDetectionIds: ["a"] } });

    expect(pixiMock.tickerStart).toHaveBeenCalledTimes(1);
    expect(pixiMock.tickerAdd).toHaveBeenCalledTimes(1);
    expect(pixiMock.tickerStop).not.toHaveBeenCalled();

    renderer.setPresentation({ visibility: { loadingDetectionIds: [] } });

    expect(pixiMock.tickerStop).toHaveBeenCalledTimes(1);
    expect(pixiMock.tickerRemove).toHaveBeenCalledWith(
      pixiMock.tickerAdd.mock.calls[0]?.[0],
    );
    expect(pixiMock.tickerStart).toHaveBeenCalledTimes(1);

    renderer.destroy();
  });

  it("repaints an edit the host drives without a pointer", async () => {
    const editing = createEditingEngineStub();
    const renderer = await createStillRenderer({
      editingEngine: editing.engine,
    });
    const settled = renderer.getRenderCount() ?? 0;

    editing.emitState({
      activeDetectionId: null,
      activeHandleId: null,
      kind: AnnotationGestureStateKind.Creating,
      pointerId: null,
      preview: { id: "draft", rect: { height: 20, width: 20, x: 10, y: 10 } },
    });
    await Promise.resolve();

    expect(renderer.getRenderCount()).toBe(settled + 1);

    editing.emitState({
      activeDetectionId: null,
      activeHandleId: null,
      kind: AnnotationGestureStateKind.Idle,
      pointerId: null,
      preview: null,
    });
    await Promise.resolve();

    expect(renderer.getRenderCount()).toBe(settled + 2);

    renderer.destroy();
  });

  it("leaves nothing drawn after the last render when a move is canceled", async () => {
    const editing = createEditingEngineStub();
    const subject = {
      id: "player-7",
      rect: { height: 100, width: 50, x: 100, y: 90 },
    };
    const renderer = await createStillRenderer({
      detectionFrames: [{ detections: [subject], frameIndex: 0, mediaTime: 0 }],
      editingEngine: editing.engine,
    });
    const log = recordDrawsAndRenders();

    editing.emitState({
      activeDetectionId: subject.id,
      activeHandleId: null,
      kind: AnnotationGestureStateKind.Moving,
      pointerId: 1,
      preview: { ...subject, rect: { ...subject.rect, x: 140, y: 60 } },
    });
    await Promise.resolve();
    expect(log.at(-1)).toBe("render");

    log.length = 0;
    editing.emitState({
      activeDetectionId: null,
      activeHandleId: null,
      kind: AnnotationGestureStateKind.Idle,
      pointerId: null,
      preview: null,
    });
    await Promise.resolve();

    expect(log).toContain("draw");
    expect(log.at(-1)).toBe("render");

    renderer.destroy();
  });

  it("repaints a preview the host edited in place once it refreshes", async () => {
    const hover = [
      { x: 1, y: 1 },
      { x: 9, y: 1 },
      { x: 9, y: 9 },
    ];
    const overlay: PreviewOverlayData = { hoverPolygons: [hover] };
    const renderer = await createStillRenderer({
      previewOverlay: () => overlay,
    });
    const settled = renderer.getRenderCount() ?? 0;

    hover[1] = { x: 12, y: 1 };
    await renderer.refresh();

    expect(renderer.getRenderCount()).toBe(settled + 1);

    hover.push({ x: 1, y: 9 });
    await renderer.refresh();

    expect(renderer.getRenderCount()).toBe(settled + 2);

    renderer.destroy();
  });

  it("repaints a preview overlay the host changed once it refreshes", async () => {
    let overlay: PreviewOverlayData | null = null;
    const renderer = await createStillRenderer({
      previewOverlay: () => overlay,
    });
    const settled = renderer.getRenderCount() ?? 0;

    overlay = { hoverPolygons: [[{ x: 1, y: 1 }]] };
    await renderer.refresh();

    expect(renderer.getRenderCount()).toBe(settled + 1);

    await renderer.refresh();

    expect(renderer.getRenderCount()).toBe(settled + 1);

    renderer.destroy();
  });
});

/**
 * Logs every Graphics redraw and every render in order. A redraw logged after
 * the last render is a change the screen never received.
 */
function recordDrawsAndRenders() {
  const log: Array<"draw" | "render"> = [];
  for (const graphics of pixiMock.graphicsInstances) {
    graphics.clear.mockImplementation(() => {
      log.push("draw");
      return graphics;
    });
  }
  pixiMock.render.mockImplementation(() => {
    log.push("render");
  });
  return log;
}

describe("viewport overlays on a still image", () => {
  // 1280x720 media contained in 640x480: half scale, 60px margins above and
  // below the picture.
  const createContainer = () => ({
    appendChild: domMock.appendChild,
    clientHeight: 480,
    clientWidth: 640,
  });
  const guideStroke = { alpha: 1, color: 0xabcdef, width: 1 };

  /** Gives the scene's backdrop the DOM it reads the pointer through. */
  function installBackdropDom() {
    const listeners = new Map<string, (event: unknown) => void>();
    const createElement = domMock.createElement.getMockImplementation()!;
    domMock.createElement.mockImplementation((tag: string) => {
      const element = createElement(tag);
      if (tag !== "div") return element;
      return Object.assign(element, {
        addEventListener: vi.fn((name: string, listener: () => void) =>
          listeners.set(name, listener),
        ),
        contains: () => true,
        getBoundingClientRect: () => ({
          height: 480,
          left: 0,
          top: 0,
          width: 640,
        }),
        removeEventListener: vi.fn(),
      });
    });
    return listeners;
  }

  /** Lines the overlay drew with the guide stroke since the last clear. */
  function guideLines() {
    const overlay = pixiMock.graphicsInstances.find((graphics) =>
      graphics.stroke.mock.calls.some(([stroke]) => stroke?.color === 0xabcdef),
    );
    if (!overlay) return [];
    return overlay.moveTo.mock.calls.map(([x, y], index) => [
      x,
      y,
      ...overlay.lineTo.mock.calls[index]!,
    ]);
  }

  function clearGuideLines() {
    for (const graphics of pixiMock.graphicsInstances) {
      graphics.moveTo.mockClear();
      graphics.lineTo.mockClear();
      graphics.stroke.mockClear();
    }
  }

  it("draws guides across the margin around the media and keeps the canvas allocated", async () => {
    const backdropListeners = installBackdropDom();
    const visible = vi.fn(
      (context: AnnotationGuideContext) =>
        context.gestureKind === AnnotationGestureStateKind.Idle,
    );
    const renderer = await createStillRenderer({
      annotationOverlayStyle: {
        guide: {
          extent: "viewport",
          shadowStroke: guideStroke,
          stroke: guideStroke,
          visible,
        },
      },
      container: createContainer(),
      editingEngine: createAnnotationEditingEngine(),
    });
    const canvas = pixiMock.canvasInstances[0]!;
    const trackPointer = domMock.windowAddEventListener.mock.calls.find(
      ([name, , capture]) => name === "pointermove" && capture === true,
    )?.[1] as (event: unknown) => void;
    expect(trackPointer).toBeTypeOf("function");
    const move = (clientX: number, clientY: number) => {
      const event = { clientX, clientY, target: canvas };
      trackPointer(event);
      backdropListeners.get("pointermove")!(event);
    };

    // The surface is host-sized from the start; only its crop follows guides.
    expect(pixiMock.rendererResize).toHaveBeenLastCalledWith(640, 480, 1);
    expect(canvas.style).toMatchObject({
      clipPath: "inset(0px 0px 120px 0px)",
      top: "60px",
    });
    pixiMock.rendererResize.mockClear();
    clearGuideLines();
    const renders = renderer.getRenderCount() ?? 0;

    // Above the picture, where the media's hit area never sees the pointer.
    move(100, 20);
    expect(guideLines()).toEqual([
      [0, -80, 1280, -80],
      [200, -120, 200, 840],
      [0, -80, 1280, -80],
      [200, -120, 200, 840],
    ]);
    expect(visible).toHaveBeenLastCalledWith({
      creationTool: false,
      gestureKind: AnnotationGestureStateKind.Idle,
      hoveredPick: null,
      overMedia: false,
      point: { x: 200, y: -80 },
    });
    expect(canvas.style).toMatchObject({
      clipPath: "inset(0px 0px 0px 0px)",
      left: "0px",
      top: "0px",
    });
    expect(renderer.getRenderCount()).toBe(renders + 1);

    // A pan moves the media under a pointer that stays put.
    clearGuideLines();
    renderer.panViewportBy(0, 10);
    expect(guideLines().slice(0, 2)).toEqual([
      [0, -100, 1280, -100],
      [200, -140, 200, 820],
    ]);

    clearGuideLines();
    backdropListeners.get("pointerleave")!({});
    expect(guideLines()).toEqual([]);
    expect(canvas.style).toMatchObject({
      clipPath: "inset(0px 0px 120px 0px)",
      top: "70px",
    });
    expect(pixiMock.rendererResize).not.toHaveBeenCalled();

    renderer.destroy();
    expect(domMock.windowRemoveEventListener).toHaveBeenCalledWith(
      "pointermove",
      trackPointer,
      true,
    );
  });

  it.each<[LabelBoundary | undefined, string, number]>([
    [undefined, "60px", 360],
    ["media", "60px", 360],
    ["viewport", "52px", 368],
  ])(
    "lets a label kept within %s draw over the margin it needs",
    async (keepWithin, top, height) => {
      const renderer = await createStillRenderer({
        container: createContainer(),
        detectionFrames: [
          {
            detections: [
              // Its top edge is the picture's top edge.
              { id: "edge", rect: { height: 20, width: 50, x: 100, y: 10 } },
            ],
            mediaTime: 0,
          },
        ],
        labelStyle: {
          resolve: (detection) => ({
            keepWithin,
            rect: detection.rect!,
            text: "player",
          }),
        } satisfies LabelStyle,
      });
      await renderer.refresh();
      const canvas = pixiMock.canvasInstances[0]!;
      const label = pixiMock.textInstances.find(
        (text) => text.text === "player",
      )!;

      // Requested above the box; the media keeps it below, the viewport
      // keeps it above, over the margin.
      expect(label.y).toBe(
        keepWithin === "media" ? 20 : keepWithin === "viewport" ? -16 : 0,
      );
      expect(canvas.style.top).toBe(top);
      expect(pixiMock.rendererResize).toHaveBeenLastCalledWith(640, height, 1);

      renderer.destroy();
    },
  );
});

function createEditingEngineStub() {
  let currentState: AnnotationEditingState = {
    activeDetectionId: null,
    activeHandleId: null,
    kind: AnnotationGestureStateKind.Idle,
    pointerId: null,
    preview: null,
  };
  let stateListener: ((state: AnnotationEditingState) => void) | undefined;
  const engine: AnnotationEditingEngine = {
    beginHandleDrag: vi.fn(),
    cancel: vi.fn(),
    deleteVertex: vi.fn(() => null),
    getState: () => currentState,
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
    subscribeFastTranslate: vi.fn(() => () => undefined),
  };

  return {
    emitState(state: AnnotationEditingState) {
      currentState = state;
      stateListener?.(state);
    },
    engine,
  };
}

async function createStillRenderer(overrides: Record<string, unknown> = {}) {
  const { createStaticImageMediaSource } =
    await import("#media/static-image-media-source");

  return createRenderer(false, false, {
    source: createStaticImageMediaSource({
      draw: vi.fn(),
      height: 720,
      width: 1280,
    }),
    src: undefined,
    ...overrides,
  });
}
