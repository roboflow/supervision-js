import { describe, expect, it, vi } from "vitest";
import { Graphics, Polygon } from "pixi.js";

import {
  AnnotationGeometryKind,
  AnnotationGestureStateKind,
  AnnotationHandleKind,
  applyAnnotationHandleDrag,
  createAnnotationEditingEngine,
  getAnnotationHandles,
  KeypointMarkerShape,
  MarkerShape,
  MarkerSizeSpace,
  pickAnnotationHandle,
  ShapeInstructionKind,
  type Detection,
  type ShapeStyle,
} from "supervision-js-core";

import { createPixiAnnotationOverlayLayer } from "./pixi-annotation-overlay-layer";

function createGraphicsMock() {
  const graphics = {
    beginPath: vi.fn(),
    arc: vi.fn(),
    circle: vi.fn(),
    clear: vi.fn(),
    closePath: vi.fn(),
    fill: vi.fn(),
    lineTo: vi.fn(),
    moveTo: vi.fn(),
    poly: vi.fn(),
    rect: vi.fn(),
    roundRect: vi.fn(),
    stroke: vi.fn(),
  };
  for (const method of [
    graphics.circle,
    graphics.arc,
    graphics.fill,
    graphics.poly,
    graphics.rect,
    graphics.roundRect,
    graphics.stroke,
  ]) {
    method.mockReturnValue(graphics);
  }
  return graphics;
}

describe("Pixi annotation overlay presentation", () => {
  it.each([
    { now: 0, viewportScale: 1 },
    { now: 500, viewportScale: 2 },
  ])(
    "keeps loading arcs separate from other overlays at $viewportScale zoom",
    ({ now, viewportScale }) => {
      const graphics = new Graphics();
      const detections = [
        { id: "box-1", rect: { height: 20, width: 30, x: 40, y: 50 } },
        { id: "box-2", rect: { height: 20, width: 30, x: 80, y: 70 } },
      ];
      const layer = createPixiAnnotationOverlayLayer();
      layer.attachGraphics(graphics);
      layer.draw({
        frame: { detections, mediaTime: 0 },
        marquee: null,
        mediaHeight: 100,
        mediaWidth: 100,
        now,
        pointer: null,
        selectedDetectionIds: ["box-1"],
        viewportScale,
        visibility: { loadingDetectionIds: detections.map(({ id }) => id) },
      });

      const strokes = graphics.context.instructions
        .filter((instruction) => instruction.action === "stroke")
        .slice(-detections.length);
      expect(strokes).toHaveLength(detections.length);
      strokes.forEach((instruction, index) => {
        const primitives = instruction.data.path.shapePath.shapePrimitives;
        expect(primitives).toHaveLength(1);
        const shape = primitives[0]!.shape;
        expect(shape).toBeInstanceOf(Polygon);
        if (!(shape instanceof Polygon))
          throw new Error("Expected a loading arc");
        expect(shape.closePath).toBe(false);
        expect(shape.points.length).toBeGreaterThan(4);
        const { x, y } = detections[index]!.rect;
        for (let point = 0; point < shape.points.length; point += 2) {
          expect(
            Math.hypot(shape.points[point]! - x, shape.points[point + 1]! - y),
          ).toBeCloseTo(10 / viewportScale, 8);
        }
      });
      graphics.destroy();
    },
  );

  it("does not draw loading overlays for hidden detections", () => {
    const graphics = createGraphicsMock();
    const layer = createPixiAnnotationOverlayLayer();
    layer.attachGraphics(graphics as never);

    layer.draw({
      frame: {
        detections: [
          {
            className: "player",
            id: "player-1",
            rect: { height: 20, width: 30, x: 40, y: 50 },
          },
        ],
        mediaTime: 0,
      },
      marquee: null,
      mediaHeight: 100,
      mediaWidth: 100,
      now: 0,
      pointer: null,
      selectedDetectionIds: [],
      viewportScale: 1,
      visibility: {
        hiddenClasses: ["player"],
        loadingDetectionIds: ["player-1"],
      },
    });

    expect(graphics.arc).not.toHaveBeenCalled();
  });

  it("fills box creation previews with the configured class treatment", () => {
    const graphics = createGraphicsMock();
    const preview = {
      id: "draft-box",
      rect: { height: 20, width: 30, x: 40, y: 50 },
    };
    const engine = {
      getState: () => ({
        activeDetectionId: null,
        activeHandleId: null,
        kind: AnnotationGestureStateKind.Creating,
        pointerId: 1,
        preview,
      }),
      hasCreationTool: () => true,
    };
    const layer = createPixiAnnotationOverlayLayer(engine as never, {
      editingPreview: {
        boxFill: { alpha: 0.08, color: 0xff0056 },
        stroke: { alpha: 1, color: 0xff0056, width: 2 },
      },
    });

    layer.attachGraphics(graphics as never);
    const context = {
      frame: undefined,
      marquee: null,
      mediaHeight: 100,
      mediaWidth: 100,
      now: 0,
      pointer: null,
      selectedDetectionIds: [],
      viewportScale: 2,
    };
    layer.draw(context);

    expect(graphics.roundRect).toHaveBeenCalledWith(25, 40, 30, 20, 0.5);
    expect(graphics.fill).toHaveBeenCalledWith({
      alpha: 0.08,
      color: 0xff0056,
    });
    expect(graphics.stroke).toHaveBeenCalledWith({
      alpha: 1,
      color: 0xff0056,
      width: 1,
    });
    expect(layer.getRenderedEditingBox()).toEqual({
      detection: preview,
      rect: preview.rect,
    });
    layer.setStyle({
      editingPreview: {
        boxFill: { alpha: 0, color: 0xff0056 },
        stroke: { alpha: 0, color: 0xff0056, width: 2 },
      },
    });
    layer.draw(context);
    expect(layer.getRenderedEditingBox()).toBeUndefined();
  });

  it("resolves resize previews from the annotation being edited", () => {
    const graphics = createGraphicsMock();
    const preview = {
      className: "person",
      id: "person-1",
      rect: { height: 20, width: 30, x: 40, y: 50 },
    };
    const engine = {
      getState: () => ({
        activeDetectionId: "person-1",
        activeHandleId: "resize-right",
        kind: AnnotationGestureStateKind.Resizing,
        pointerId: 1,
        preview,
      }),
      hasCreationTool: () => false,
    };
    const resolveStroke = vi.fn((detection) => ({
      alpha: 1,
      color: detection.className === "person" ? 0xb6ff00 : 0x8b2cff,
      width: 2,
    }));
    const layer = createPixiAnnotationOverlayLayer(engine as never, {
      editingPreview: { stroke: resolveStroke },
    });

    layer.attachGraphics(graphics as never);
    layer.draw({
      frame: undefined,
      marquee: null,
      mediaHeight: 100,
      mediaWidth: 100,
      now: 0,
      pointer: null,
      selectedDetectionIds: [],
      viewportScale: 2,
    });

    expect(resolveStroke).toHaveBeenCalledWith(preview, {
      gestureKind: AnnotationGestureStateKind.Resizing,
      viewportScale: 2,
    });
    expect(graphics.stroke).toHaveBeenCalledWith({
      alpha: 1,
      color: 0xb6ff00,
      width: 1,
    });
  });

  it("renders keypoint editing previews with the configured keypoint style", () => {
    const graphics = createGraphicsMock();
    const preview = {
      className: "person",
      id: "person-1",
      keypoints: {
        edges: [[0, 1] as const],
        points: [
          { x: 10, y: 20 },
          { x: 30, y: 40 },
        ],
      },
      rect: { height: 20, width: 20, x: 20, y: 30 },
    };
    const engine = {
      getState: () => ({
        activeDetectionId: "person-1",
        activeHandleId: "kp-1",
        kind: AnnotationGestureStateKind.Resizing,
        pointerId: 1,
        preview,
      }),
      hasCreationTool: () => false,
    };
    const keypointStyle = {
      resolve: vi.fn(() => ({
        edges: [
          {
            from: preview.keypoints.points[0]!,
            stroke: { alpha: 1, color: 0x00ff66, width: 2 },
            to: preview.keypoints.points[1]!,
          },
        ],
        markers: preview.keypoints.points.map((point, index) => ({
          fill: { alpha: 1, color: 0x00ff66 },
          index,
          point,
          radius: 4,
          shape: KeypointMarkerShape.Circle,
        })),
      })),
    };
    const layer = createPixiAnnotationOverlayLayer(
      engine as never,
      undefined,
      keypointStyle,
    );

    layer.attachGraphics(graphics as never);
    layer.draw({
      frame: undefined,
      marquee: null,
      mediaHeight: 100,
      mediaWidth: 100,
      now: 0,
      pointer: null,
      selectedDetectionIds: [],
      viewportScale: 2,
    });

    expect(keypointStyle.resolve).toHaveBeenCalledWith(
      preview,
      expect.objectContaining({ selected: true, viewportScale: 2 }),
    );
    // The skeleton's box previews with its keypoints: while the source
    // detection is hidden for the reshape, the preview carries the box fill
    // and outline so the annotation keeps its look.
    expect(graphics.roundRect).toHaveBeenCalledWith(10, 20, 20, 20, 0.5);
    expect(graphics.moveTo).toHaveBeenCalledWith(10, 20);
    expect(graphics.circle).toHaveBeenCalledTimes(2);
    expect(graphics.stroke).toHaveBeenCalledWith({
      alpha: 1,
      color: 0x00ff66,
      width: 1,
    });
  });

  it.each([
    [AnnotationGestureStateKind.Moving, 1],
    [AnnotationGestureStateKind.Creating, 2],
  ] as const)(
    "resolves preview decorations with the frame position and visibility while %s",
    (kind, detectionIndex) => {
      const graphics = createGraphicsMock();
      const detection: Detection = {
        className: "person",
        id: "person-1",
        rect: { height: 20, width: 30, x: 40, y: 50 },
      };
      const other: Detection = { id: "other" };
      const frame = {
        detections: [other, detection],
        frameIndex: 4,
        mediaTime: 0.8,
      };
      const preview = {
        ...detection,
        id:
          kind === AnnotationGestureStateKind.Creating ? "draft" : detection.id,
        rect: { ...detection.rect!, x: 70, y: 80 },
      };
      const engine = {
        getState: () => ({
          activeDetectionId:
            kind === AnnotationGestureStateKind.Creating ? null : detection.id,
          kind,
          preview,
        }),
        hasCreationTool: () => kind === AnnotationGestureStateKind.Creating,
      };
      const shapeStyle: ShapeStyle = {
        resolve: vi.fn<ShapeStyle["resolve"]>((subject) => [
          {
            center: { x: subject.rect!.x, y: subject.rect!.y },
            fill: { alpha: 1, color: 0x123456 },
            kind: ShapeInstructionKind.Marker,
            shape: MarkerShape.Circle,
            size: 10,
            sizeSpace: MarkerSizeSpace.Screen,
          },
        ]),
      };
      const layer = createPixiAnnotationOverlayLayer(
        engine as never,
        undefined,
        undefined,
        shapeStyle,
      );
      layer.attachGraphics(graphics as never);
      const context = {
        frame,
        marquee: null,
        mediaHeight: 100,
        mediaWidth: 100,
        now: 0,
        pointer: null,
        selectedDetectionIds: [],
        viewportScale: 2,
        visibility: {
          ephemeralDetectionIds: [preview.id!],
          loadingDetectionIds: [preview.id!],
        },
      };
      layer.draw(context);

      const previewFrame = {
        ...frame,
        detections:
          kind === AnnotationGestureStateKind.Creating
            ? [other, detection, preview]
            : [other, preview],
      };
      expect(shapeStyle.resolve).toHaveBeenCalledWith(preview, {
        detectionIndex,
        ephemeral: true,
        frame: previewFrame,
        hidden: false,
        isCreating: kind === AnnotationGestureStateKind.Creating,
        loading: true,
        mediaTime: 0.8,
        selected: true,
        viewportScale: 2,
      });
      expect(frame.detections).toEqual([other, detection]);
      expect(graphics.circle).toHaveBeenCalledExactlyOnceWith(70, 80, 2.5);
      expect(graphics.fill).toHaveBeenCalledWith({ alpha: 1, color: 0x123456 });

      vi.mocked(shapeStyle.resolve).mockClear();
      graphics.circle.mockClear();
      layer.draw({
        ...context,
        visibility: { hiddenDetectionIds: [preview.id!] },
      });
      expect(shapeStyle.resolve).not.toHaveBeenCalled();
      expect(graphics.circle).not.toHaveBeenCalled();
    },
  );

  it("renders polygon creation as an open path without ancillary bounds", () => {
    const graphics = createGraphicsMock();
    const preview = {
      id: "draft-polygon",
      polygon: {
        points: [
          { x: 10, y: 10 },
          { x: 40, y: 10 },
          { x: 40, y: 40 },
          { x: 60, y: 60 },
        ],
      },
      rect: { height: 50, width: 50, x: 35, y: 35 },
    };
    const engine = {
      getState: () => ({
        activeDetectionId: null,
        activeHandleId: null,
        kind: AnnotationGestureStateKind.Creating,
        pointerId: 1,
        preview,
      }),
      hasCreationTool: () => true,
    };
    const layer = createPixiAnnotationOverlayLayer(engine as never, {
      editingPreview: {
        closeZoneStroke: { alpha: 1, color: 0x22c55e, width: 2 },
        stroke: { alpha: 1, color: 0xff0056, width: 2 },
      },
    });

    layer.attachGraphics(graphics as never);
    layer.draw({
      frame: undefined,
      marquee: null,
      mediaHeight: 100,
      mediaWidth: 100,
      now: 0,
      pointer: null,
      selectedDetectionIds: [],
      viewportScale: 1,
    });

    expect(graphics.roundRect).not.toHaveBeenCalled();
    expect(graphics.poly).not.toHaveBeenCalled();
    expect(graphics.circle).toHaveBeenCalledTimes(4);
    expect(graphics.fill).toHaveBeenCalledTimes(3);
    expect(graphics.fill).toHaveBeenCalledWith({
      alpha: 1,
      color: 0xff80ab,
    });
    expect(graphics.moveTo.mock.calls.length).toBeGreaterThan(4);
  });

  it.each([
    { distance: 7, closes: true },
    { distance: 8, closes: false },
  ])(
    "lights the close ring exactly where a press closes the draft ($distance screen px)",
    ({ distance, closes }) => {
      const onCommit = vi.fn();
      const engine = createAnnotationEditingEngine({
        onCommit,
        viewportScale: () => 2,
      });
      engine.setCreationTool({
        geometry: AnnotationGeometryKind.Polygon,
        createDetection: (points) => ({
          polygon: { points: points as { x: number; y: number }[] },
        }),
      });
      for (const [index, point] of [
        { x: 10, y: 10 },
        { x: 10, y: 60 },
        { x: 20, y: 60 },
      ].entries()) {
        engine.pointerDown({ point, timestamp: index * 1000 });
        engine.pointerUp({ point, timestamp: index * 1000 + 1 });
      }
      const pointer = { x: 10 + distance / 2, y: 10 };
      engine.pointerMove({ point: pointer, timestamp: 4000 });

      const graphics = createGraphicsMock();
      const layer = createPixiAnnotationOverlayLayer(engine, {
        editingPreview: {
          closeZoneStroke: { alpha: 1, color: 0x22c55e, width: 2 },
          stroke: { alpha: 1, color: 0xff0056, width: 2 },
        },
      });
      layer.attachGraphics(graphics as never);
      layer.draw({
        frame: undefined,
        marquee: null,
        mediaHeight: 100,
        mediaWidth: 100,
        now: 0,
        pointer: null,
        selectedDetectionIds: [],
        viewportScale: 2,
      });

      // The ring is 7 screen px, 3.5 media px at 2x; a lit ring is filled.
      expect(graphics.circle).toHaveBeenCalledWith(10, 10, 3.5);
      const lit = graphics.fill.mock.calls.some(([fill]) => fill.alpha === 0.2);
      expect(lit).toBe(closes);

      engine.pointerDown({ point: pointer, timestamp: 5000 });
      expect(onCommit).toHaveBeenCalledTimes(closes ? 1 : 0);
    },
  );

  it("styles a polygon draft's vertices and pointer segments from the overlay style", () => {
    const graphics = createGraphicsMock();
    const placed = [
      { x: 10, y: 10 },
      { x: 40, y: 10 },
      { x: 40, y: 40 },
    ];
    const cursor = { x: 60, y: 60 };
    const preview = {
      className: "road",
      id: "draft-polygon",
      polygon: { points: [...placed, cursor] },
      rect: { height: 50, width: 50, x: 35, y: 35 },
    };
    const engine = {
      getState: () => ({
        activeDetectionId: null,
        activeHandleId: null,
        kind: AnnotationGestureStateKind.Creating,
        pointerId: 1,
        preview,
      }),
      hasCreationTool: () => true,
    };
    const stroke = { alpha: 1, color: 0xff0056, width: 2 };
    const draftVertexStroke = vi.fn((detection: Detection) => ({
      alpha: 1,
      color: detection.className === "road" ? 0x111827 : 0x000000,
      width: 1,
    }));
    const layer = createPixiAnnotationOverlayLayer(engine as never, {
      editingPreview: {
        closeZoneStroke: { alpha: 1, color: 0x22c55e, width: 2 },
        draftClosingStroke: { ...stroke, alpha: 0 },
        draftCursorStroke: stroke,
        draftVertexFill: { alpha: 1, color: 0xffffff },
        draftVertexStroke,
        stroke,
      },
    });

    layer.attachGraphics(graphics as never);
    layer.draw({
      frame: undefined,
      marquee: null,
      mediaHeight: 100,
      mediaWidth: 100,
      now: 0,
      pointer: null,
      selectedDetectionIds: [],
      viewportScale: 2,
    });

    // Placed vertices: white with the configured dark outline.
    expect(graphics.circle).toHaveBeenCalledWith(10, 10, 3);
    expect(
      graphics.fill.mock.calls.filter(([fill]) => fill.color === 0xffffff),
    ).toHaveLength(placed.length);
    expect(draftVertexStroke).toHaveBeenCalledWith(
      preview,
      expect.objectContaining({ viewportScale: 2 }),
    );
    expect(graphics.stroke).toHaveBeenCalledWith({
      alpha: 1,
      color: 0x111827,
      width: 0.5,
    });
    // The pointer segment is drawn solid, like the placed edges.
    expect(graphics.moveTo).toHaveBeenCalledWith(40, 40);
    expect(graphics.lineTo).toHaveBeenCalledWith(60, 60);
    const classStrokes = graphics.stroke.mock.calls
      .map(([value]) => value)
      .filter((value) => value.color === 0xff0056);
    expect(classStrokes.filter((value) => value.alpha === 1)).toHaveLength(2);
    // A transparent closing stroke draws no segment back to the first vertex.
    expect(classStrokes.some((value) => value.alpha === 0)).toBe(false);
    expect(graphics.lineTo).not.toHaveBeenCalledWith(10, 10);
  });

  it("draws square path vertices while drawing and when selected", () => {
    const placed = [
      { x: 10, y: 10 },
      { x: 40, y: 10 },
      { x: 40, y: 40 },
    ];
    const draft = {
      id: "draft-polygon",
      polygon: { points: [...placed, { x: 60, y: 60 }] },
      rect: { height: 50, width: 50, x: 35, y: 35 },
    };
    const stroke = { alpha: 1, color: 0xff0056, width: 2 };
    const drawing = createGraphicsMock();
    const creating = createPixiAnnotationOverlayLayer(
      {
        getState: () => ({
          activeDetectionId: null,
          activeHandleId: null,
          kind: AnnotationGestureStateKind.Creating,
          pointerId: 1,
          preview: draft,
        }),
        hasCreationTool: () => true,
      } as never,
      {
        editingPreview: {
          closeZoneStroke: { alpha: 1, color: 0x22c55e, width: 2 },
          draftVertexFill: { alpha: 1, color: 0xffffff },
          draftVertexShape: "square",
          stroke,
        },
      },
    );
    creating.attachGraphics(drawing as never);
    creating.draw({
      frame: undefined,
      marquee: null,
      mediaHeight: 100,
      mediaWidth: 100,
      now: 0,
      pointer: null,
      selectedDetectionIds: [],
      viewportScale: 2,
    });

    // A 6 px radius at 2x zoom is a 6 media px square around each vertex.
    expect(drawing.rect).toHaveBeenCalledTimes(placed.length);
    expect(drawing.rect).toHaveBeenCalledWith(7, 7, 6, 6);
    expect(drawing.circle).not.toHaveBeenCalledWith(10, 10, 3);

    // A polyline: three vertices and two edge midpoints, so each paint's
    // count says which handles it went to.
    const path = {
      className: "road",
      id: "path-1",
      polyline: { points: placed },
      rect: { height: 30, width: 30, x: 25, y: 25 },
    };
    const selecting = createGraphicsMock();
    const selected = createPixiAnnotationOverlayLayer(undefined, {
      selectionHandle: {
        fill: { alpha: 1, color: 0xff7f7f },
        stroke: { alpha: 1, color: 0xff0000, width: 1.5 },
        vertexFill: { alpha: 1, color: 0xffffff },
        vertexShape: "square",
        vertexStroke: { alpha: 1, color: 0x111827, width: 1.5 },
      },
    });
    selected.attachGraphics(selecting as never);
    selected.draw({
      frame: { detections: [path], mediaTime: 0 },
      marquee: null,
      mediaHeight: 100,
      mediaWidth: 100,
      now: 0,
      pointer: null,
      selectedDetectionIds: ["path-1"],
      viewportScale: 1,
    });

    // Vertices: white squares with the dark outline.
    const vertexRadius = getAnnotationHandles(path, 1)[0]!.radius;
    expect(selecting.rect).toHaveBeenCalledTimes(placed.length);
    expect(selecting.rect).toHaveBeenCalledWith(
      10 - vertexRadius,
      10 - vertexRadius,
      vertexRadius * 2,
      vertexRadius * 2,
    );
    expect(
      selecting.fill.mock.calls.filter(([fill]) => fill.color === 0xffffff),
    ).toHaveLength(placed.length);
    expect(
      selecting.stroke.mock.calls.filter(([value]) => value.color === 0x111827),
    ).toHaveLength(placed.length);
    // The edge midpoints keep the handle fill and stay discs.
    expect(selecting.circle).toHaveBeenCalledTimes(placed.length - 1);
    expect(
      selecting.fill.mock.calls.filter(([fill]) => fill.color === 0xff7f7f),
    ).toHaveLength(placed.length - 1);
  });

  it("highlights the first polygon vertex when the cursor can close it", () => {
    const graphics = createGraphicsMock();
    const preview = {
      id: "draft-polygon",
      polygon: {
        points: [
          { x: 10, y: 10 },
          { x: 40, y: 10 },
          { x: 40, y: 40 },
          { x: 12, y: 12 },
        ],
      },
      rect: { height: 30, width: 30, x: 25, y: 25 },
    };
    const engine = {
      getState: () => ({
        activeDetectionId: null,
        activeHandleId: null,
        kind: AnnotationGestureStateKind.Creating,
        pointerId: 1,
        preview,
      }),
      hasCreationTool: () => true,
    };
    const layer = createPixiAnnotationOverlayLayer(engine as never, {
      editingPreview: {
        closeZoneStroke: { alpha: 1, color: 0x22c55e, width: 2 },
        stroke: { alpha: 1, color: 0xff0056, width: 2 },
      },
    });

    layer.attachGraphics(graphics as never);
    layer.draw({
      frame: undefined,
      marquee: null,
      mediaHeight: 100,
      mediaWidth: 100,
      now: 0,
      pointer: null,
      selectedDetectionIds: [],
      viewportScale: 1,
    });

    expect(graphics.fill).toHaveBeenCalledWith({
      alpha: 0.2,
      color: 0x22c55e,
    });
    expect(graphics.fill).toHaveBeenCalledWith({
      alpha: 1,
      color: 0x22c55e,
    });
    expect(graphics.circle).toHaveBeenCalledWith(10, 10, 6);

    // A square first vertex stays square inside the round close zone.
    const squares = createGraphicsMock();
    const square = createPixiAnnotationOverlayLayer(engine as never, {
      editingPreview: {
        closeZoneStroke: { alpha: 1, color: 0x22c55e, width: 2 },
        draftVertexShape: "square",
        stroke: { alpha: 1, color: 0xff0056, width: 2 },
      },
    });
    square.attachGraphics(squares as never);
    square.draw({
      frame: undefined,
      marquee: null,
      mediaHeight: 100,
      mediaWidth: 100,
      now: 0,
      pointer: null,
      selectedDetectionIds: [],
      viewportScale: 1,
    });
    expect(squares.rect).toHaveBeenCalledWith(4, 4, 12, 12);
    expect(squares.circle).toHaveBeenCalledWith(10, 10, 7);
    expect(squares.circle).not.toHaveBeenCalledWith(10, 10, 6);
  });

  it("draws a move preview in place of the hidden source and moves the handles with it", () => {
    const graphics = createGraphicsMock();
    const detection = {
      id: "box-1",
      rect: { height: 20, width: 20, x: 20, y: 20 },
    };
    const frame = { detections: [detection], mediaTime: 0 };
    const engine = {
      getState: () => ({
        activeDetectionId: "box-1",
        activeHandleId: null,
        kind: AnnotationGestureStateKind.Moving,
        pointerId: 1,
        preview: { ...detection, rect: { ...detection.rect, x: 50, y: 60 } },
      }),
      hasCreationTool: () => false,
    };
    const layer = createPixiAnnotationOverlayLayer(engine as never);

    layer.attachGraphics(graphics as never);
    layer.draw({
      frame,
      marquee: null,
      mediaHeight: 100,
      mediaWidth: 100,
      now: 0,
      pointer: null,
      selectedDetectionIds: ["box-1"],
      viewportScale: 1,
    });

    // The source is hidden while it moves: the overlay draws the preview box
    // (fill and outline) at the new spot and the handles follow it.
    expect(graphics.roundRect).toHaveBeenCalledWith(40, 50, 20, 20, 1);
    expect(graphics.moveTo).toHaveBeenCalledWith(40, 50);
    expect(graphics.circle).toHaveBeenCalledWith(40, 50, expect.any(Number));
    expect(graphics.circle).not.toHaveBeenCalledWith(
      10,
      10,
      expect.any(Number),
    );
  });

  it("keeps an oriented box visible as a rotated quadrilateral while dragging (OBB-only detection)", () => {
    const graphics = createGraphicsMock();
    const detection = {
      id: "obb-1",
      orientedBox: {
        points: [
          { x: 20, y: 10 },
          { x: 30, y: 20 },
          { x: 20, y: 30 },
          { x: 10, y: 20 },
        ] as const,
      },
    };
    const frame = { detections: [detection], mediaTime: 0 };
    const translatedPoints = [
      { x: 50, y: 50 },
      { x: 60, y: 60 },
      { x: 50, y: 70 },
      { x: 40, y: 60 },
    ] as const;
    const engine = {
      getState: () => ({
        activeDetectionId: "obb-1",
        activeHandleId: null,
        kind: AnnotationGestureStateKind.Moving,
        pointerId: 1,
        preview: { ...detection, orientedBox: { points: translatedPoints } },
      }),
      hasCreationTool: () => false,
    };
    const layer = createPixiAnnotationOverlayLayer(engine as never);

    layer.attachGraphics(graphics as never);
    layer.draw({
      frame,
      marquee: null,
      mediaHeight: 100,
      mediaWidth: 100,
      now: 0,
      pointer: null,
      selectedDetectionIds: ["obb-1"],
      viewportScale: 1,
    });

    // Testing coordinate translation alone (e.g. just the first point, or a
    // derived center) would pass even if the preview silently degenerated
    // into a 2-point line or an axis-aligned box -- assert the actual
    // drawing commands use all four translated vertices, in order, and
    // close the path.
    expect(graphics.poly).toHaveBeenCalledWith(
      translatedPoints.flatMap(({ x, y }) => [x, y]),
      true,
    );
    expect(graphics.moveTo).toHaveBeenCalledWith(50, 50);
    expect(graphics.lineTo).toHaveBeenNthCalledWith(1, 60, 60);
    expect(graphics.lineTo).toHaveBeenNthCalledWith(2, 50, 70);
    expect(graphics.lineTo).toHaveBeenNthCalledWith(3, 40, 60);
    expect(graphics.closePath).toHaveBeenCalledTimes(1);
    expect(graphics.roundRect).not.toHaveBeenCalled();
  });

  it("previews both independent geometries while moving an OBB plus rect", () => {
    const graphics = createGraphicsMock();
    const detection = {
      id: "basketball-1",
      orientedBox: {
        points: [
          { x: 20, y: 10 },
          { x: 30, y: 20 },
          { x: 20, y: 30 },
          { x: 10, y: 20 },
        ] as const,
      },
      rect: { height: 20, width: 20, x: 20, y: 20 },
    };
    const frame = { detections: [detection], mediaTime: 0 };
    const translatedPoints = [
      { x: 50, y: 50 },
      { x: 60, y: 60 },
      { x: 50, y: 70 },
      { x: 40, y: 60 },
    ] as const;
    const engine = {
      getState: () => ({
        activeDetectionId: "basketball-1",
        activeHandleId: null,
        kind: AnnotationGestureStateKind.Moving,
        pointerId: 1,
        preview: {
          ...detection,
          orientedBox: { points: translatedPoints },
          rect: { ...detection.rect, x: 50, y: 60 },
        },
      }),
      hasCreationTool: () => false,
    };
    const layer = createPixiAnnotationOverlayLayer(engine as never);

    layer.attachGraphics(graphics as never);
    layer.draw({
      frame,
      marquee: null,
      mediaHeight: 100,
      mediaWidth: 100,
      now: 0,
      pointer: null,
      selectedDetectionIds: ["basketball-1"],
      viewportScale: 1,
    });

    expect(graphics.roundRect).toHaveBeenCalledWith(40, 50, 20, 20, 1);
    expect(graphics.poly).toHaveBeenCalledWith(
      translatedPoints.flatMap(({ x, y }) => [x, y]),
      true,
    );
    expect(graphics.moveTo).toHaveBeenCalledWith(50, 50);
    expect(graphics.lineTo.mock.calls.slice(-3)).toEqual([
      [60, 60],
      [50, 70],
      [40, 60],
    ]);
    expect(graphics.closePath).toHaveBeenCalledTimes(2);
  });

  it("previews a resized rect without reshaping its independent OBB", () => {
    const graphics = createGraphicsMock();
    const detection = {
      id: "ball",
      orientedBox: {
        points: [
          { x: 20, y: 10 },
          { x: 30, y: 20 },
          { x: 20, y: 30 },
          { x: 10, y: 20 },
        ] as const,
      },
      rect: { x: 20, y: 20, width: 20, height: 20 },
    };
    const handle = getAnnotationHandles(detection).find(
      ({ point }) => point.x === 30 && point.y === 30,
    )!;
    const preview = applyAnnotationHandleDrag(detection, handle, {
      x: 50,
      y: 40,
    });
    expect(preview.rect).toEqual({ x: 30, y: 25, width: 40, height: 30 });
    expect(preview.orientedBox).toEqual(detection.orientedBox);
    const engine = {
      getState: () => ({
        activeDetectionId: detection.id,
        activeHandleId: handle.id,
        kind: AnnotationGestureStateKind.Resizing,
        pointerId: 1,
        preview,
      }),
      hasCreationTool: () => false,
    };
    const layer = createPixiAnnotationOverlayLayer(engine as never);
    layer.attachGraphics(graphics as never);
    layer.draw({
      frame: { detections: [detection], mediaTime: 0 },
      marquee: null,
      mediaHeight: 100,
      mediaWidth: 100,
      now: 0,
      pointer: null,
      selectedDetectionIds: [detection.id],
      viewportScale: 1,
    });

    expect(graphics.roundRect).toHaveBeenCalledWith(10, 10, 40, 30, 1);
    expect(graphics.lineTo.mock.calls.slice(0, 3)).toEqual([
      [50, 10],
      [50, 40],
      [10, 40],
    ]);
    expect(graphics.poly).toHaveBeenCalledWith(
      detection.orientedBox.points.flatMap(({ x, y }) => [x, y]),
      true,
    );
    expect(graphics.closePath).toHaveBeenCalledTimes(2);
  });

  it("lets keypoint handles hide behind their markers with keypointAlpha 0", () => {
    const graphics = createGraphicsMock();
    const frame = {
      detections: [
        {
          id: "pose-1",
          keypoints: {
            edges: [],
            points: [
              { x: 10, y: 10 },
              { x: 30, y: 30 },
            ],
          },
          rect: { height: 40, width: 40, x: 20, y: 20 },
        },
      ],
      mediaTime: 0,
    };
    const layer = createPixiAnnotationOverlayLayer(undefined, {
      selectionHandle: { keypointAlpha: 0 },
    });

    layer.attachGraphics(graphics as never);
    layer.draw({
      frame,
      marquee: null,
      mediaHeight: 100,
      mediaWidth: 100,
      now: 0,
      pointer: null,
      selectedDetectionIds: ["pose-1"],
      viewportScale: 1,
    });

    // Eight box handles, no discs over the two keypoints.
    expect(graphics.circle).toHaveBeenCalledTimes(8);
    expect(graphics.circle).not.toHaveBeenCalledWith(
      30,
      30,
      expect.any(Number),
    );
  });

  it("resolves selection handles from each selected annotation", () => {
    const graphics = {
      circle: vi.fn(),
      clear: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
    };
    const frame = {
      detections: [
        {
          className: "purple",
          id: "purple-1",
          rect: { height: 20, width: 20, x: 20, y: 20 },
        },
        {
          className: "green",
          id: "green-1",
          rect: { height: 20, width: 20, x: 60, y: 20 },
        },
      ],
      mediaTime: 0,
    };
    const layer = createPixiAnnotationOverlayLayer(undefined, {
      selectionHandle: {
        fill: (detection) => ({
          alpha: 1,
          color: detection.className === "purple" ? 0x9333ea : 0x22c55e,
        }),
        stroke: { alpha: 0, color: 0, width: 0 },
      },
    });

    layer.attachGraphics(graphics as never);
    layer.draw({
      frame,
      marquee: null,
      mediaHeight: 100,
      mediaWidth: 100,
      now: 0,
      pointer: null,
      selectedDetectionIds: ["purple-1", "green-1"],
      viewportScale: 1,
    });

    expect(graphics.fill).toHaveBeenNthCalledWith(1, {
      alpha: 1,
      color: 0x9333ea,
    });
    expect(graphics.fill).toHaveBeenNthCalledWith(9, {
      alpha: 1,
      color: 0x22c55e,
    });
  });

  it("uses renderer-neutral preview colors and strokes", () => {
    const graphics = {
      clear: vi.fn(),
      closePath: vi.fn(),
      fill: vi.fn(),
      lineTo: vi.fn(),
      moveTo: vi.fn(),
      poly: vi.fn(),
      stroke: vi.fn(),
    };
    graphics.poly.mockReturnValue(graphics);
    const layer = createPixiAnnotationOverlayLayer(undefined, {
      externalPreview: {
        hoverFill: { alpha: 0.4, color: 0x112233 },
        hoverStroke: { alpha: 0.9, color: 0x445566, width: 6 },
      },
    });

    layer.attachGraphics(graphics as never);
    layer.draw({
      frame: undefined,
      marquee: null,
      mediaHeight: 100,
      mediaWidth: 100,
      now: 0,
      pointer: null,
      previewOverlay: {
        hoverPolygons: [
          [
            { x: 0, y: 0 },
            { x: 10, y: 0 },
            { x: 10, y: 10 },
          ],
        ],
      },
      selectedDetectionIds: [],
      viewportScale: 2,
    });

    expect(graphics.fill).toHaveBeenCalledWith({
      alpha: 0.4,
      color: 0x112233,
    });
    expect(graphics.stroke).toHaveBeenCalledWith({
      alpha: 0.9,
      color: 0x445566,
      width: 3,
    });
  });

  it("draws prompt points as squares of the radius it is given", () => {
    const graphics = createGraphicsMock();
    const draw = (externalPreview?: {
      pointShape?: "circle" | "square";
      pointRadius?: number;
    }) => {
      const layer = createPixiAnnotationOverlayLayer(undefined, {
        externalPreview,
      });
      layer.attachGraphics(graphics as never);
      layer.draw({
        frame: undefined,
        marquee: null,
        mediaHeight: 100,
        mediaWidth: 100,
        now: 0,
        pointer: null,
        previewOverlay: {
          points: [
            { positive: true, x: 20, y: 30 },
            { positive: false, x: 50, y: 60 },
          ],
        },
        selectedDetectionIds: [],
        viewportScale: 2,
      });
    };

    // A 3 px radius at 2x zoom is a 3 media px square around each point.
    draw({ pointRadius: 3, pointShape: "square" });
    expect(graphics.rect).toHaveBeenCalledWith(18.5, 28.5, 3, 3);
    expect(graphics.rect).toHaveBeenCalledWith(48.5, 58.5, 3, 3);
    expect(graphics.circle).not.toHaveBeenCalled();

    // The default keeps a 5 px disc.
    vi.clearAllMocks();
    draw();
    expect(graphics.circle).toHaveBeenCalledWith(20, 30, 2.5);
    expect(graphics.rect).not.toHaveBeenCalled();
  });

  describe("pointer guides", () => {
    const solid = {
      shadowStroke: { alpha: 0.5, color: 0x000000, width: 3 },
      stroke: { alpha: 1, color: 0xffffff, width: 1 },
    };
    const frame = {
      detections: [
        { id: "box-1", rect: { height: 20, width: 30, x: 40, y: 50 } },
      ],
      mediaTime: 0,
    };
    const base = {
      frame,
      marquee: null,
      mediaHeight: 100,
      mediaWidth: 200,
      now: 0,
      selectedDetectionIds: [],
      viewportScale: 1,
    };
    const lines = (graphics: ReturnType<typeof createGraphicsMock>) =>
      graphics.moveTo.mock.calls.map(([x, y], index) => [
        x,
        y,
        ...graphics.lineTo.mock.calls[index]!,
      ]);
    const engine = (
      overrides: Partial<{
        creating: boolean;
        kind: AnnotationGestureStateKind;
      }> = {},
    ) =>
      ({
        getState: () => ({
          activeDetectionId: null,
          activeHandleId: null,
          kind: overrides.kind ?? AnnotationGestureStateKind.Idle,
          pointerId: null,
          preview: null,
        }),
        hasCreationTool: () => overrides.creating ?? false,
      }) as never;

    it("keeps the default: media guides while a creation tool is set", () => {
      for (const creating of [true, false]) {
        const graphics = createGraphicsMock();
        const layer = createPixiAnnotationOverlayLayer(engine({ creating }), {
          guide: solid,
        });
        layer.attachGraphics(graphics as never);
        layer.draw({
          ...base,
          pointer: { x: 60, y: 30 },
          viewportBounds: { left: -50, top: -40, right: 250, bottom: 140 },
          viewportPointer: { x: 60, y: 30 },
        });
        expect(lines(graphics)).toEqual(
          creating
            ? [
                [0, 30, 200, 30],
                [60, 0, 60, 100],
                [0, 30, 200, 30],
                [60, 0, 60, 100],
              ]
            : [],
        );
        expect(layer.getViewportGuideBounds()).toBeUndefined();
      }
    });

    it("spans the whole viewport and follows the pointer over the margin", () => {
      const graphics = createGraphicsMock();
      const viewportBounds = { left: -50, top: -40, right: 250, bottom: 140 };
      const layer = createPixiAnnotationOverlayLayer(undefined, {
        guide: { ...solid, extent: "viewport", visible: true },
      });
      layer.attachGraphics(graphics as never);
      expect(layer.getGuideExtent()).toBe("viewport");

      // Over the margin above the media, where the hit area reports nothing.
      layer.draw({
        ...base,
        pointer: null,
        viewportBounds,
        viewportPointer: { x: 230, y: -20 },
      });

      expect(lines(graphics)).toEqual([
        [-50, -20, 250, -20],
        [230, -40, 230, 140],
        [-50, -20, 250, -20],
        [230, -40, 230, 140],
      ]);
      expect(graphics.stroke).toHaveBeenNthCalledWith(1, solid.shadowStroke);
      expect(graphics.stroke).toHaveBeenNthCalledWith(4, solid.stroke);
      expect(layer.getViewportGuideBounds()).toEqual(viewportBounds);

      graphics.moveTo.mockClear();
      graphics.lineTo.mockClear();
      layer.draw({
        ...base,
        pointer: null,
        viewportBounds,
        viewportPointer: null,
      });
      expect(lines(graphics)).toEqual([]);
      expect(layer.getViewportGuideBounds()).toBeUndefined();
    });

    it("asks the visibility predicate with what the renderer knows", () => {
      const visible = vi.fn(() => false);
      const hoveredPick = {
        detection: frame.detections[0]!,
        detectionIndex: 0,
        frame,
        mediaTime: 0,
        point: { x: 40, y: 50 },
        target: "box",
      } as never;
      const graphics = createGraphicsMock();
      // The marquee draws as a filled rectangle.
      Object.assign(graphics, { rect: vi.fn(() => graphics) });
      const viewportBounds = { left: -50, top: -40, right: 250, bottom: 140 };
      const draw = (
        layer: ReturnType<typeof createPixiAnnotationOverlayLayer>,
        overrides: Partial<Parameters<typeof layer.draw>[0]>,
      ) =>
        layer.draw({
          ...base,
          pointer: null,
          viewportBounds,
          viewportPointer: { x: 40, y: 50 },
          ...overrides,
        });

      const moving = createPixiAnnotationOverlayLayer(
        engine({ kind: AnnotationGestureStateKind.Moving }),
        { guide: { ...solid, extent: "viewport", visible } },
      );
      moving.attachGraphics(graphics as never);
      draw(moving, { hoveredPick });
      expect(visible).toHaveBeenLastCalledWith({
        creationTool: false,
        gestureKind: AnnotationGestureStateKind.Moving,
        hoveredHandle: null,
        hoveredPick,
        overMedia: true,
        point: { x: 40, y: 50 },
      });

      const idle = createPixiAnnotationOverlayLayer(
        engine({ creating: true }),
        {
          guide: { ...solid, extent: "viewport", visible },
        },
      );
      idle.attachGraphics(graphics as never);
      draw(idle, {
        marquee: { height: 10, width: 10, x: 0, y: 0 },
        viewportPointer: { x: 210, y: 50 },
      });
      expect(visible).toHaveBeenLastCalledWith({
        creationTool: true,
        gestureKind: AnnotationGestureStateKind.DragSelecting,
        hoveredHandle: null,
        hoveredPick: null,
        overMedia: false,
        point: { x: 210, y: 50 },
      });
      expect(graphics.moveTo).not.toHaveBeenCalled();
      expect(idle.getViewportGuideBounds()).toBeUndefined();

      visible.mockReturnValue(true);
      draw(idle, {});
      expect(lines(graphics)).toHaveLength(4);
      expect(idle.getViewportGuideBounds()).toEqual(viewportBounds);
    });
  });

  describe("selectionHandle.hideWhileDragging", () => {
    const triangle = {
      id: "poly-1",
      polygon: {
        points: [
          { x: 20, y: 20 },
          { x: 60, y: 20 },
          { x: 40, y: 60 },
        ],
      },
    };
    const box = { id: "box-2", rect: { height: 20, width: 20, x: 80, y: 80 } };
    let state: Record<string, unknown> = {};
    const engine = {
      getState: () => ({ pointerId: 1, ...state }),
      hasCreationTool: () => false,
    };

    function overlay(hideWhileDragging: boolean, keypointAlpha = 1) {
      const graphics = createGraphicsMock();
      const layer = createPixiAnnotationOverlayLayer(engine as never, {
        selectionHandle: { hideWhileDragging, keypointAlpha },
      });
      layer.attachGraphics(graphics as never);
      const draw = (detections: readonly Detection[]) => {
        for (const mock of Object.values(graphics)) mock.mockClear();
        return layer.draw({
          frame: { detections, mediaTime: 0 },
          marquee: null,
          mediaHeight: 200,
          mediaWidth: 200,
          now: 0,
          pointer: null,
          selectedDetectionIds: detections.flatMap(({ id }) =>
            id === undefined ? [] : [id],
          ),
          viewportScale: 1,
        });
      };
      return { draw, graphics };
    }

    const idle = {
      activeDetectionId: null,
      activeHandleId: null,
      kind: AnnotationGestureStateKind.Idle,
      preview: null,
    };

    it("hides an inserted vertex's handles until release, and keeps the bounds", () => {
      const hidden = overlay(true);
      const shown = overlay(false);
      state = idle;
      hidden.draw([triangle]);
      // Three vertices and three edge midpoints.
      expect(hidden.graphics.circle).toHaveBeenCalledTimes(6);

      // A press on the top edge's midpoint, dragged up out of the triangle.
      state = {
        activeDetectionId: "poly-1",
        activeHandleId: "add-0",
        kind: AnnotationGestureStateKind.Resizing,
        preview: {
          ...triangle,
          polygon: {
            points: [
              { x: 20, y: 20 },
              { x: 40, y: 0 },
              { x: 60, y: 20 },
              { x: 40, y: 60 },
            ],
          },
        },
      };
      const bounds = hidden.draw([triangle]);
      expect(shown.draw([triangle])).toEqual(bounds);
      expect(bounds?.top).toBeLessThan(0);
      expect(shown.graphics.circle).toHaveBeenCalledTimes(8);
      expect(hidden.graphics.circle).not.toHaveBeenCalled();
      // The four-point preview outline is still drawn.
      expect(hidden.graphics.moveTo).toHaveBeenCalledWith(20, 20);
      expect(hidden.graphics.lineTo.mock.calls).toEqual([
        [40, 0],
        [60, 20],
        [40, 60],
      ]);

      state = idle;
      hidden.draw([triangle]);
      expect(hidden.graphics.circle).toHaveBeenCalledTimes(6);
    });

    it("hides the handles of every member of a group move from the press", () => {
      const hidden = overlay(true);
      const shown = overlay(false);
      const still = {
        id: "still",
        rect: { height: 20, width: 20, x: 150, y: 50 },
      };
      const moved = { ...box, rect: { ...box.rect, x: 90 } };
      // The triangle is pressed and the box goes with it; "still" does not move.
      for (const [preview, companion] of [
        [null, box],
        [triangle, moved],
      ]) {
        state = {
          activeDetectionId: "poly-1",
          activeHandleId: null,
          groupPreviews: [companion],
          kind: AnnotationGestureStateKind.Moving,
          preview,
        };
        const bounds = hidden.draw([triangle, box, still]);
        // Only the eight handles of the box that stays.
        expect(hidden.graphics.circle).toHaveBeenCalledTimes(8);
        expect(shown.draw([triangle, box, still])).toEqual(bounds);
        expect(shown.graphics.circle).toHaveBeenCalledTimes(22);
      }
    });

    it("hides a pressed body's handles at once and a handle's on its first move", () => {
      const hidden = overlay(true);
      const shown = overlay(false);
      // A body press, not moved yet: the box's handles go, the triangle keeps its own.
      state = {
        activeDetectionId: "box-2",
        activeHandleId: null,
        kind: AnnotationGestureStateKind.Moving,
        preview: null,
      };
      const pressedBounds = hidden.draw([triangle, box]);
      expect(hidden.graphics.circle).toHaveBeenCalledTimes(6);
      expect(shown.draw([triangle, box])).toEqual(pressedBounds);
      expect(shown.graphics.circle).toHaveBeenCalledTimes(14);

      // A rotation press, not moved yet, keeps the handle and its stem.
      const obb = {
        id: "obb-1",
        orientedBox: {
          points: [
            { x: 160, y: 120 },
            { x: 240, y: 120 },
            { x: 240, y: 180 },
            { x: 160, y: 180 },
          ] as const,
        },
      };
      state = {
        activeDetectionId: "obb-1",
        activeHandleId: "obb-rotate",
        kind: AnnotationGestureStateKind.Rotating,
        preview: null,
      };
      hidden.draw([obb]);
      shown.draw([obb]);
      expect(hidden.graphics.circle.mock.calls).toEqual(
        shown.graphics.circle.mock.calls,
      );
      expect(hidden.graphics.moveTo).toHaveBeenCalledTimes(1);

      // A body press on the oriented box hides its handles and stem.
      state = {
        ...state,
        activeHandleId: null,
        kind: AnnotationGestureStateKind.Moving,
      };
      hidden.draw([obb]);
      expect(hidden.graphics.circle).not.toHaveBeenCalled();
      expect(hidden.graphics.moveTo).not.toHaveBeenCalled();

      state = idle;
      hidden.draw([triangle, box]);
      expect(hidden.graphics.circle).toHaveBeenCalledTimes(14);
    });

    it("hides only the dragged annotation's handles, once its preview moves", () => {
      const hidden = overlay(true);
      const side = {
        activeDetectionId: "box-2",
        activeHandleId: "e",
        kind: AnnotationGestureStateKind.Resizing,
      };
      // Pressed, not moved yet: every handle stays.
      state = { ...side, preview: null };
      hidden.draw([triangle, box]);
      expect(hidden.graphics.circle).toHaveBeenCalledTimes(14);

      state = {
        ...side,
        preview: { ...box, rect: { ...box.rect, width: 30, x: 85 } },
      };
      hidden.draw([triangle, box]);
      expect(hidden.graphics.circle).toHaveBeenCalledTimes(6);
      for (const [x, y] of hidden.graphics.circle.mock.calls)
        expect(x <= 60 && y <= 60).toBe(true);

      state = {
        activeDetectionId: "poly-1",
        activeHandleId: null,
        kind: AnnotationGestureStateKind.Moving,
        preview: {
          ...triangle,
          polygon: {
            points: triangle.polygon.points.map(({ x, y }) => ({
              x: x + 5,
              y,
            })),
          },
        },
      };
      hidden.draw([triangle, box]);
      expect(hidden.graphics.circle).toHaveBeenCalledTimes(8);
      for (const [x, y] of hidden.graphics.circle.mock.calls)
        expect(x >= 70 && y >= 70).toBe(true);
    });

    it("hides the rotation handle and its stem while rotating", () => {
      const obb = {
        id: "obb-1",
        orientedBox: {
          points: [
            { x: 20, y: 20 },
            { x: 60, y: 20 },
            { x: 60, y: 60 },
            { x: 20, y: 60 },
          ] as const,
        },
      };
      state = {
        activeDetectionId: "obb-1",
        activeHandleId: "obb-rotate",
        kind: AnnotationGestureStateKind.Rotating,
        preview: {
          ...obb,
          orientedBox: {
            points: [
              { x: 40, y: 20 },
              { x: 60, y: 40 },
              { x: 40, y: 60 },
              { x: 20, y: 40 },
            ] as const,
          },
        },
      };
      const hidden = overlay(true);
      const shown = overlay(false);
      hidden.draw([obb]);
      shown.draw([obb]);
      expect(shown.graphics.circle).toHaveBeenCalled();
      expect(hidden.graphics.circle).not.toHaveBeenCalled();
      // The preview outline is the only path left: the stem is gone too.
      expect(shown.graphics.moveTo).toHaveBeenCalledTimes(2);
      expect(hidden.graphics.moveTo).toHaveBeenCalledTimes(1);
    });

    it("keeps a skeleton's box handles while one of its points is dragged", () => {
      const skeleton = {
        id: "pose-1",
        keypoints: {
          edges: [],
          points: [
            { x: 10, y: 10 },
            { x: 30, y: 30 },
          ],
        },
        rect: { height: 40, width: 40, x: 20, y: 20 },
      };
      const drag = (activeHandleId: string, preview: Detection) => {
        state = {
          activeDetectionId: "pose-1",
          activeHandleId,
          kind: AnnotationGestureStateKind.Resizing,
          preview,
        };
        const hidden = overlay(true, 0);
        const shown = overlay(false, 0);
        hidden.draw([skeleton]);
        shown.draw([skeleton]);
        return {
          hidden: hidden.graphics.circle.mock.calls.length,
          shown: shown.graphics.circle.mock.calls.length,
        };
      };
      const point = drag("kp-1", {
        ...skeleton,
        keypoints: {
          ...skeleton.keypoints,
          points: [
            { x: 10, y: 10 },
            { x: 35, y: 32 },
          ],
        },
      });
      expect(point.hidden).toBe(point.shown);
      const corner = drag("se", {
        ...skeleton,
        rect: { height: 50, width: 50, x: 25, y: 25 },
      });
      // The eight box handles go; the point markers stay.
      expect(corner.shown - corner.hidden).toBe(8);
      expect(point.shown).toBe(corner.shown);
    });
  });

  describe("box handle look", () => {
    const WHITE = { alpha: 1, color: 0xffffff };
    const FRAME = { alpha: 1, color: 0x111827, width: 1.5 };
    const box = { id: "box-1", rect: { height: 40, width: 80, x: 60, y: 50 } };

    function drawSelected(
      detections: readonly Detection[],
      selectionHandle: Record<string, unknown>,
      options: { engine?: unknown; viewportScale?: number } = {},
    ) {
      const graphics = createGraphicsMock();
      const layer = createPixiAnnotationOverlayLayer(options.engine as never, {
        selectionHandle,
      });
      layer.attachGraphics(graphics as never);
      layer.draw({
        frame: { detections, mediaTime: 0 },
        marquee: null,
        mediaHeight: 200,
        mediaWidth: 200,
        now: 0,
        pointer: null,
        selectedDetectionIds: detections.flatMap(({ id }) =>
          id === undefined ? [] : [id],
        ),
        viewportScale: options.viewportScale ?? 1,
      });
      return graphics;
    }

    const legacyCorners = {
      resizeFill: WHITE,
      resizeShape: "square",
      resizeStroke: FRAME,
      sideAlpha: 0,
    };

    it("draws framed square corners and no side handles, while the sides still resize", () => {
      const graphics = drawSelected([box], legacyCorners);

      expect(graphics.circle).not.toHaveBeenCalled();
      expect(graphics.rect.mock.calls).toEqual([
        [14, 24, 12, 12],
        [94, 24, 12, 12],
        [94, 64, 12, 12],
        [14, 64, 12, 12],
      ]);
      expect(graphics.fill.mock.calls).toEqual(
        Array.from({ length: 4 }, () => [WHITE]),
      );
      expect(graphics.stroke).toHaveBeenCalledWith(
        expect.objectContaining({ color: 0x111827, width: 1.5 }),
      );
      // Picking reads the handle definitions, not the paint: a press a quarter
      // of the way along the top side still takes that side.
      expect(
        pickAnnotationHandle(getAnnotationHandles(box), { x: 40, y: 31 })?.id,
      ).toBe("n");
    });

    it("paints box sides at a partial alpha and keeps an oriented box's side handles", () => {
      const faint = drawSelected([box], { ...legacyCorners, sideAlpha: 0.5 });
      expect(faint.rect).toHaveBeenCalledTimes(8);
      expect(faint.fill).toHaveBeenNthCalledWith(2, { ...WHITE, alpha: 0.5 });

      const obb = {
        id: "obb-1",
        orientedBox: {
          points: [
            { x: 20, y: 20 },
            { x: 60, y: 20 },
            { x: 60, y: 60 },
            { x: 20, y: 60 },
          ] as const,
        },
      };
      const oriented = drawSelected([obb], legacyCorners);
      // Four corners and four side midpoints, no strip on these sides; the
      // rotation handle stays a disc.
      expect(oriented.rect).toHaveBeenCalledTimes(8);
      expect(oriented.circle).toHaveBeenCalledTimes(1);
    });

    it("treats a side alpha passed as undefined like an omitted one", () => {
      const omitted = drawSelected([box], {});
      const passed = drawSelected([box], { sideAlpha: undefined });
      expect(passed.fill.mock.calls).toEqual(omitted.fill.mock.calls);
      expect(passed.stroke.mock.calls).toEqual(omitted.stroke.mock.calls);
      expect(passed.fill.mock.calls.every(([fill]) => fill.alpha === 1)).toBe(
        true,
      );
    });

    it("keeps a polygon's edge insertion handles when box sides are hidden", () => {
      const triangle = {
        id: "poly-1",
        polygon: {
          points: [
            { x: 120, y: 120 },
            { x: 160, y: 120 },
            { x: 140, y: 160 },
          ],
        },
      };
      const engine = createAnnotationEditingEngine({ vertexInsertion: "edge" });
      expect(
        engine
          .getHandles(triangle)
          .filter(({ kind }) => kind === AnnotationHandleKind.AddVertex)
          .every(({ span }) => span !== undefined),
      ).toBe(true);
      const graphics = drawSelected(
        [box, triangle],
        { ...legacyCorners, fill: { alpha: 1, color: 0x22c55e } },
        { engine },
      );

      // Box: four corner squares. Triangle: three vertex discs and three
      // midpoint discs at the add-vertex alpha.
      expect(graphics.rect).toHaveBeenCalledTimes(4);
      expect(graphics.circle).toHaveBeenCalledTimes(6);
      expect(graphics.fill.mock.calls.slice(4)).toEqual([
        [{ alpha: 1, color: 0x22c55e }],
        [{ alpha: 1, color: 0x22c55e }],
        [{ alpha: 1, color: 0x22c55e }],
        [{ alpha: 0.55, color: 0x22c55e }],
        [{ alpha: 0.55, color: 0x22c55e }],
        [{ alpha: 0.55, color: 0x22c55e }],
      ]);
    });

    describe("center mark", () => {
      const mark = (detection: Detection) => ({
        alpha: 1,
        color: detection.className === "cat" ? 0xff0000 : 0x0000ff,
        width: 1,
      });
      const lines = (graphics: ReturnType<typeof createGraphicsMock>) =>
        graphics.moveTo.mock.calls.map(([x, y], index) => [
          x,
          y,
          ...graphics.lineTo.mock.calls[index]!,
        ]);

      it("draws four ticks at the box center, 10 screen px across, at any zoom", () => {
        expect(lines(drawSelected([box], { centerMark: mark }))).toEqual([
          [55, 50, 57.5, 50],
          [62.5, 50, 65, 50],
          [60, 45, 60, 47.5],
          [60, 52.5, 60, 55],
        ]);
        expect(
          lines(
            drawSelected([box], { centerMark: mark }, { viewportScale: 2 }),
          ),
        ).toEqual([
          [57.5, 50, 58.75, 50],
          [61.25, 50, 62.5, 50],
          [60, 47.5, 60, 48.75],
          [60, 51.25, 60, 52.5],
        ]);
      });

      it("colors each box's mark from its own annotation, a skeleton's box too", () => {
        const skeleton = {
          className: "cat",
          id: "pose-1",
          keypoints: { edges: [], points: [{ x: 150, y: 150 }] },
          rect: { height: 40, width: 40, x: 150, y: 150 },
        };
        const graphics = drawSelected([box, skeleton], {
          centerMark: mark,
          keypointAlpha: 0,
        });
        const strokes = graphics.stroke.mock.calls
          .map(([stroke]) => stroke.color)
          .filter((color) => color === 0xff0000 || color === 0x0000ff);
        expect(strokes).toEqual([
          ...Array.from({ length: 4 }, () => 0x0000ff),
          ...Array.from({ length: 4 }, () => 0xff0000),
        ]);
        expect(lines(graphics).slice(4)[0]).toEqual([145, 150, 147.5, 150]);
      });

      it("follows a moved box and stays while its handles are hidden", () => {
        const engine = {
          getState: () => ({
            activeDetectionId: "box-1",
            activeHandleId: null,
            kind: AnnotationGestureStateKind.Moving,
            pointerId: 1,
            preview: { ...box, rect: { ...box.rect, x: 100 } },
          }),
          hasCreationTool: () => false,
        };
        const graphics = drawSelected(
          [box],
          { centerMark: mark, hideWhileDragging: true },
          { engine },
        );
        expect(graphics.circle).not.toHaveBeenCalled();
        // The preview outline comes first; the mark's ticks are the last four paths.
        const ticks = graphics.moveTo.mock.calls
          .slice(-4)
          .map(([x, y], index) => [
            x,
            y,
            ...graphics.lineTo.mock.calls.slice(-4)[index]!,
          ]);
        expect(ticks).toEqual([
          [95, 50, 97.5, 50],
          [102.5, 50, 105, 50],
          [100, 45, 100, 47.5],
          [100, 52.5, 100, 55],
        ]);
      });

      it("draws no mark without the option, on polygons, oriented boxes or locked boxes", () => {
        const polygon = {
          id: "poly-1",
          polygon: {
            points: [
              { x: 10, y: 10 },
              { x: 30, y: 10 },
              { x: 20, y: 30 },
            ],
          },
          rect: { height: 20, width: 20, x: 20, y: 20 },
        };
        const obb = {
          id: "obb-1",
          orientedBox: {
            points: [
              { x: 20, y: 20 },
              { x: 60, y: 20 },
              { x: 60, y: 60 },
              { x: 20, y: 60 },
            ] as const,
          },
        };
        expect(drawSelected([box], {}).moveTo).not.toHaveBeenCalled();
        expect(
          drawSelected([{ ...box, locked: true }], { centerMark: mark }).moveTo,
        ).not.toHaveBeenCalled();
        expect(
          drawSelected([polygon], { centerMark: mark }).moveTo,
        ).not.toHaveBeenCalled();
        // The rotation stem is the oriented box's only path.
        expect(
          drawSelected([obb], { centerMark: mark }).moveTo,
        ).toHaveBeenCalledTimes(1);
      });
    });
  });
});
