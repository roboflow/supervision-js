import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  BaseFocusStyle,
  FocusTargetMode,
  AnnotationGestureStateKind,
  AnnotationHandleKind,
  createAnnotationEditingEngine,
  type AnnotationEditingEngine,
  type AnnotationEditingState,
  type AnnotationGuideContext,
  type Detection,
  type LabelBoundary,
  type LabelStyle,
  type Point,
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

const SUBJECT: Detection = {
  className: "player",
  id: "player-7",
  rect: { height: 100, width: 50, x: 100, y: 90 },
};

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
    const dom = {
      backdrop: undefined as object | undefined,
      listeners: new Map<string, (event: unknown) => void>(),
    };
    const createElement = domMock.createElement.getMockImplementation()!;
    domMock.createElement.mockImplementation((tag: string) => {
      const element = createElement(tag);
      if (tag !== "div") return element;
      return Object.assign(element, {
        addEventListener: vi.fn((name: string, listener: () => void) => {
          dom.backdrop = element;
          dom.listeners.set(name, listener);
        }),
        contains: (node: unknown) =>
          node === element || node === pixiMock.canvasInstances[0],
        getBoundingClientRect: () => ({
          height: 480,
          left: 0,
          top: 0,
          width: 640,
        }),
        removeEventListener: vi.fn(),
      });
    });
    return dom;
  }

  function windowPointerTracker() {
    const trackPointer = domMock.windowAddEventListener.mock.calls.find(
      ([name, , capture]) => name === "pointermove" && capture === true,
    )?.[1] as (event: unknown) => void;
    expect(trackPointer).toBeTypeOf("function");
    return trackPointer;
  }

  function sendPixiPointer(type: "pointermove" | "pointerout", point: Point) {
    const handler = pixiMock.containerInstances
      .flatMap((container) => container.on.mock.calls)
      .find(([name]) => name === type)?.[1];
    expect(handler).toBeTypeOf("function");
    handler({ button: 0, getLocalPosition: () => point, pointerId: 1 });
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
    const dom = installBackdropDom();
    let guidesAllowed = true;
    const visible = vi.fn(
      (context: AnnotationGuideContext) =>
        guidesAllowed &&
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
    const trackPointer = windowPointerTracker();
    // The editor mounts the scene in a shadow root: a window listener sees
    // the shadow host as the target, and only the composed path names the
    // backdrop.
    const shadowHost = {};
    const move = (clientX: number, clientY: number, path?: unknown[]) => {
      const event = {
        clientX,
        clientY,
        composedPath: () => path ?? [canvas, dom.backdrop, shadowHost],
        target: shadowHost,
      };
      trackPointer(event);
      dom.listeners.get("pointermove")!(event);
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
      hoveredHandle: null,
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

    // Over host UI on top of the scene, the guides go.
    clearGuideLines();
    trackPointer({
      clientX: 100,
      clientY: 20,
      composedPath: () => [{}, shadowHost],
      target: shadowHost,
    });
    dom.listeners.get("pointerleave")!({});
    expect(guideLines()).toEqual([]);
    expect(canvas.style).toMatchObject({
      clipPath: "inset(0px 0px 120px 0px)",
      top: "70px",
    });

    // Moves the predicate hides the guides for render nothing.
    guidesAllowed = false;
    const hiddenRenders = renderer.getRenderCount();
    move(150, 30);
    move(160, 40);
    expect(guideLines()).toEqual([]);
    expect(renderer.getRenderCount()).toBe(hiddenRenders);
    guidesAllowed = true;

    move(100, 20);
    expect(guideLines()).not.toEqual([]);
    clearGuideLines();
    dom.listeners.get("pointerleave")!({});
    expect(guideLines()).toEqual([]);
    expect(pixiMock.rendererResize).not.toHaveBeenCalled();

    // Back to media guides, the canvas returns to the picture at once.
    renderer.setPresentation({
      annotationOverlayStyle: {
        guide: { shadowStroke: guideStroke, stroke: guideStroke },
      },
    });
    expect(domMock.windowRemoveEventListener).toHaveBeenCalledWith(
      "pointermove",
      trackPointer,
      true,
    );
    expect(pixiMock.rendererResize).toHaveBeenLastCalledWith(640, 360, 1);
    expect(canvas.style).toMatchObject({ clipPath: "", top: "70px" });

    renderer.destroy();
  });

  it("moves media guides a predicate shows on every pointer move", async () => {
    const dom = installBackdropDom();
    const renderer = await createStillRenderer({
      annotationOverlayStyle: {
        guide: {
          shadowStroke: guideStroke,
          stroke: guideStroke,
          visible: true,
        },
      },
      container: createContainer(),
      // Select mode: no creation tool, so Pixi redraws only on hover changes.
      editingEngine: createAnnotationEditingEngine(),
    });
    const canvas = pixiMock.canvasInstances[0]!;
    const trackPointer = windowPointerTracker();
    // Without a composed path, the target says the move crossed the scene.
    const move = (clientX: number, clientY: number) => {
      const event = { clientX, clientY, target: canvas };
      trackPointer(event);
      const point = { x: clientX * 2, y: (clientY - 60) * 2 };
      if (point.y >= 0 && point.y <= 720) sendPixiPointer("pointermove", point);
      else sendPixiPointer("pointerout", point);
      dom.listeners.get("pointermove")!(event);
    };
    clearGuideLines();
    const renders = renderer.getRenderCount() ?? 0;

    move(100, 100);
    expect(guideLines().slice(0, 2)).toEqual([
      [0, 80, 1280, 80],
      [200, 0, 200, 720],
    ]);
    clearGuideLines();
    move(300, 200);
    expect(guideLines().slice(0, 2)).toEqual([
      [0, 280, 1280, 280],
      [600, 0, 600, 720],
    ]);
    expect(renderer.getRenderCount()).toBe(renders + 2);

    // Into the margin: media guides follow the media's hit area only.
    clearGuideLines();
    move(100, 20);
    expect(guideLines()).toEqual([]);
    expect(renderer.getRenderCount()).toBe(renders + 3);

    renderer.destroy();
  });

  /** Sends one move through the window and the backdrop, as a browser does. */
  function createMover(dom: ReturnType<typeof installBackdropDom>) {
    const trackPointer = windowPointerTracker();
    return (clientX: number, clientY: number) => {
      const event = {
        clientX,
        clientY,
        composedPath: () => [pixiMock.canvasInstances[0], dom.backdrop],
        target: pixiMock.canvasInstances[0],
      };
      trackPointer(event);
      dom.listeners.get("pointermove")!(event);
    };
  }

  it("moves only the guides on a guide-only move", async () => {
    const dom = installBackdropDom();
    const previewOverlay = vi.fn(() => null);
    const renderer = await createStillRenderer({
      annotationOverlayStyle: {
        guide: {
          extent: "viewport",
          shadowStroke: guideStroke,
          stroke: guideStroke,
          visible: true,
        },
      },
      container: createContainer(),
      detectionFrames: [{ detections: [SUBJECT], mediaTime: 0 }],
      editingEngine: createAnnotationEditingEngine(),
      previewOverlay,
    });
    renderer.setSelectedDetection({ detectionId: SUBJECT.id! });
    const handles = pixiMock.graphicsInstances.find(
      (graphics) => graphics.circle.mock.calls.length > 0,
    )!;
    expect(handles).toBeDefined();
    handles.clear.mockClear();
    handles.circle.mockClear();
    previewOverlay.mockClear();
    clearGuideLines();
    const renders = renderer.getRenderCount() ?? 0;

    const move = createMover(dom);
    move(100, 20);
    move(120, 30);

    expect(guideLines().slice(-2)).toEqual([
      [0, -60, 1280, -60],
      [240, -120, 240, 840],
    ]);
    expect(renderer.getRenderCount()).toBe(renders + 2);
    expect(handles.clear).not.toHaveBeenCalled();
    expect(handles.circle).not.toHaveBeenCalled();
    expect(previewOverlay).not.toHaveBeenCalled();

    renderer.destroy();
  });

  it("keeps media guides under a still pointer through pans and zooms", async () => {
    const dom = installBackdropDom();
    const renderer = await createStillRenderer({
      annotationOverlayStyle: {
        guide: {
          shadowStroke: guideStroke,
          stroke: guideStroke,
          visible: true,
        },
      },
      container: createContainer(),
      editingEngine: createAnnotationEditingEngine(),
    });
    const move = createMover(dom);
    const expectGuidesUnder = (screen: Point) => {
      const { x, y } = renderer.screenToMedia(screen);
      expect(guideLines().slice(0, 2)).toEqual([
        [0, y, 1280, y],
        [x, 0, x, 720],
      ]);
      clearGuideLines();
    };

    clearGuideLines();
    move(100, 100);
    expectGuidesUnder({ x: 100, y: 100 });
    renderer.panViewportBy(0, 10);
    expectGuidesUnder({ x: 100, y: 100 });
    renderer.zoomViewportAt({ x: 320, y: 240 }, 2);
    expectGuidesUnder({ x: 100, y: 100 });

    renderer.destroy();
  });

  it("tells the predicate which selected handle the pointer is over", async () => {
    const dom = installBackdropDom();
    const visible = vi.fn(
      ({ creationTool, hoveredHandle, hoveredPick }: AnnotationGuideContext) =>
        creationTool || (hoveredPick === null && hoveredHandle === null),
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
      detectionFrames: [{ detections: [SUBJECT], mediaTime: 0 }],
      editingEngine: createAnnotationEditingEngine(),
    });
    renderer.setSelectedDetection({ detectionId: SUBJECT.id! });
    const move = createMover(dom);

    // The box's top-left corner handle, at media (75, 40).
    const corner = renderer.mediaToScreen({ x: 75, y: 40 });
    clearGuideLines();
    move(corner.x, corner.y);
    expect(visible).toHaveBeenLastCalledWith(
      expect.objectContaining({ hoveredHandle: AnnotationHandleKind.Resize }),
    );
    expect(guideLines()).toEqual([]);

    move(10, 10);
    expect(visible).toHaveBeenLastCalledWith(
      expect.objectContaining({ hoveredHandle: null }),
    );
    expect(guideLines()).not.toEqual([]);

    renderer.destroy();
  });

  it("tells the predicate no handle is hovered without an editing engine", async () => {
    const dom = installBackdropDom();
    const visible = vi.fn(
      ({ hoveredHandle, hoveredPick }: AnnotationGuideContext) =>
        hoveredPick === null && hoveredHandle === null,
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
      detectionFrames: [{ detections: [SUBJECT], mediaTime: 0 }],
      // Selection without an engine: nothing draws handles, and no press
      // grabs one.
      interaction: {},
    });
    renderer.setSelectedDetection({ detectionId: SUBJECT.id! });

    // Just outside the box's top-left corner, at media (74, 39): over no
    // detection, where an engine's corner handle would be.
    const corner = renderer.mediaToScreen({ x: 74, y: 39 });
    clearGuideLines();
    createMover(dom)(corner.x, corner.y);
    expect(visible).toHaveBeenLastCalledWith(
      expect.objectContaining({ hoveredHandle: null, hoveredPick: null }),
    );
    expect(guideLines()).not.toEqual([]);

    renderer.destroy();
  });

  it("renders a hover that moves between parts of one detection", async () => {
    const pose: Detection = {
      ...SUBJECT,
      keypoints: {
        edges: [[0, 1]],
        points: [
          { x: 90, y: 60 },
          { x: 110, y: 120 },
        ],
      },
    };
    const onHover = vi.fn();
    const renderer = await createStillRenderer({
      container: createContainer(),
      detectionFrames: [{ detections: [pose], mediaTime: 0 }],
      editingEngine: createAnnotationEditingEngine(),
      interaction: { onHover },
    });
    let renders = renderer.getRenderCount() ?? 0;
    // Whether the move rendered, and what it hovered.
    const hover = async (point: Point) => {
      sendPixiPointer("pointermove", point);
      await Promise.resolve();
      const next = renderer.getRenderCount() ?? 0;
      const rendered = next > renders;
      renders = next;
      const pick = onHover.mock.lastCall?.[0];
      return [rendered, pick?.target, pick?.geometryIndex];
    };

    expect(await hover({ x: 120, y: 60 })).toEqual([true, "box", undefined]);
    // An interaction style may name a hovered keypoint, so each part of the
    // same detection renders.
    expect(await hover({ x: 90, y: 60 })).toEqual([true, "keypoint", 0]);
    expect(await hover({ x: 110, y: 120 })).toEqual([true, "keypoint", 1]);
    // A move that stays on the same keypoint changes nothing on screen.
    expect(await hover({ x: 111, y: 121 })).toEqual([false, "keypoint", 1]);

    renderer.destroy();
  });

  it("draws guides a host enables without an editing engine", async () => {
    const dom = installBackdropDom();
    const renderer = await createStillRenderer({
      container: createContainer(),
    });
    // Nothing is tracked or drawn until the host asks for guides.
    expect(
      domMock.windowAddEventListener.mock.calls.some(
        ([name]) => name === "pointermove",
      ),
    ).toBe(false);

    renderer.setPresentation({
      annotationOverlayStyle: {
        guide: {
          shadowStroke: guideStroke,
          stroke: guideStroke,
          visible: true,
        },
      },
    });
    clearGuideLines();
    createMover(dom)(100, 100);
    expect(guideLines().slice(0, 2)).toEqual([
      [0, 80, 1280, 80],
      [200, 0, 200, 720],
    ]);

    renderer.destroy();
  });

  it("covers the margin for a kept label whose box pans into view unmoved", async () => {
    const renderer = await createStillRenderer({
      container: createContainer(),
      detectionFrames: [
        {
          detections: [
            // Its label, left-aligned at x = 1260, runs past the media's
            // right edge (1280).
            { id: "edge", rect: { height: 20, width: 20, x: 1270, y: 300 } },
          ],
          mediaTime: 0,
        },
      ],
      labelStyle: {
        resolve: (detection) => ({
          keepWithin: "viewport",
          rect: detection.rect!,
          text: "player",
        }),
      } satisfies LabelStyle,
    });
    await renderer.refresh();
    const canvas = pixiMock.canvasInstances[0]!;

    // Out of view, then back with 100px of margin right of the picture,
    // where the label fits exactly as requested.
    renderer.panViewportBy(-700, 0);
    renderer.panViewportBy(600, 0);
    const label = pixiMock.textInstances.find(
      (text) => text.text === "player",
    )!;
    expect(label.x).toBe(1260);
    // The crop reaches the label's right edge: 1308 media, 554 on screen.
    expect(canvas.style.clipPath).toBe("inset(0px 86px 120px 0px)");

    renderer.destroy();
  });

  it.each<[LabelBoundary | undefined, number, number, string]>([
    [undefined, 0, 60, ""],
    ["media", 20, 60, ""],
    ["viewport", -16, 52, "inset(0px 0px 112px 0px)"],
  ])(
    "lets a label kept within %s draw over the margin it needs",
    async (keepWithin, labelY, top, clipPath) => {
      let shown = true;
      const labelStyle = (): LabelStyle => ({
        resolve: (detection) =>
          shown
            ? { keepWithin, rect: detection.rect!, text: "player" }
            : undefined,
      });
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
        labelStyle: labelStyle(),
      });
      await renderer.refresh();
      const canvas = pixiMock.canvasInstances[0]!;
      const label = pixiMock.textInstances.find(
        (text) => text.text === "player",
      )!;

      // Requested above the box; the media keeps it below, the viewport
      // keeps it above, over the margin.
      expect(label.y).toBe(labelY);
      expect(canvas.style).toMatchObject({ clipPath, top: `${top}px` });
      expect(pixiMock.rendererResize).toHaveBeenLastCalledWith(
        640,
        keepWithin === "viewport" ? 480 : 360,
        1,
      );

      // A label that comes and goes over the margin, as a hover label does,
      // moves only the crop of a host-sized surface.
      pixiMock.rendererResize.mockClear();
      for (const next of [false, true]) {
        shown = next;
        renderer.setPresentation({ labelStyle: labelStyle() });
        expect(canvas.style.top).toBe(next ? `${top}px` : "60px");
      }
      expect(pixiMock.rendererResize).not.toHaveBeenCalled();

      renderer.destroy();
    },
  );
});

describe("name tags and interaction.filter on a still image", () => {
  /** Two detections whose name tags are drawn at the same place, boxes apart. */
  async function overlappingLabels(
    options: {
      readonly filter?: (detection: Detection) => boolean;
      readonly boxUnderLabels?: boolean;
    } = {},
  ) {
    const { createStaticImageMediaSource } =
      await import("#media/static-image-media-source");
    const presses: { id: string | null; target: string | null }[] = [];
    const renderer = await createRenderer(false, false, {
      source: createStaticImageMediaSource({
        draw: vi.fn(),
        height: 480,
        width: 640,
      }),
      src: undefined,
      detectionFrames: [
        {
          mediaTime: 0,
          detections: [
            ...(options.boxUnderLabels
              ? [
                  {
                    id: "box",
                    rect: { x: 110, y: 108, width: 100, height: 60 },
                  },
                ]
              : []),
            { id: "lower", rect: { x: 50, y: 300, width: 10, height: 10 } },
            { id: "upper", rect: { x: 300, y: 300, width: 10, height: 10 } },
          ],
        },
      ],
      maskStyle: null,
      boxStyle: null,
      labelStyle: {
        resolve: (detection) =>
          detection.id === "box"
            ? undefined
            : {
                rect: detection.rect!,
                text: "label",
                textStyle: { alpha: 1, color: 0xffffff, fontSize: 14 },
                layout: () => ({ x: 100, y: 100 }),
              },
      } satisfies LabelStyle,
      interaction: {
        filter: options.filter,
        onPointerPress: ({
          pick,
        }: {
          pick: { detection: Detection; target: string } | null;
        }) => {
          presses.push({
            id: (pick?.detection.id as string | undefined) ?? null,
            target: pick?.target ?? null,
          });
          return "handled" as const;
        },
      },
    });
    const lower = renderer.getDetectionLabelBounds("lower")!;
    expect(renderer.getDetectionLabelBounds("upper")).toEqual(lower);
    const point = renderer.screenToMedia({
      x: lower.x + lower.width / 2,
      y: lower.y + lower.height / 2,
    });
    const send = (type: "pointerdown" | "pointerup") => {
      const handler = pixiMock.containerInstances
        .flatMap((container) => container.on.mock.calls)
        .find(([name]) => name === type)?.[1];
      expect(handler).toBeTypeOf("function");
      handler({
        button: 0,
        buttons: type === "pointerdown" ? 1 : 0,
        getLocalPosition: () => point,
        pointerId: 1,
        timeStamp: 0,
      });
    };
    return {
      renderer,
      press() {
        send("pointerdown");
        send("pointerup");
        return presses.at(-1);
      },
    };
  }

  it("answers with the top name tag when no filter is set", async () => {
    const { renderer, press } = await overlappingLabels();
    try {
      expect(press()).toEqual({ id: "upper", target: "label" });
    } finally {
      renderer.destroy();
    }
  });

  it("lets the name tag beneath answer when the filter rejects the top one", async () => {
    let rejected: string[] = [];
    const { renderer, press } = await overlappingLabels({
      filter: (detection) => !rejected.includes(detection.id as string),
    });
    try {
      expect(press()).toEqual({ id: "upper", target: "label" });
      rejected = ["upper"];
      expect(press()).toEqual({ id: "lower", target: "label" });
      rejected = ["upper", "lower"];
      expect(press()).toEqual({ id: null, target: null });
    } finally {
      renderer.destroy();
    }
  });

  it("falls through rejected name tags to the box beneath", async () => {
    const { renderer, press } = await overlappingLabels({
      boxUnderLabels: true,
      filter: (detection) => detection.id === "box",
    });
    try {
      expect(press()).toEqual({ id: "box", target: "box" });
    } finally {
      renderer.destroy();
    }
  });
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
