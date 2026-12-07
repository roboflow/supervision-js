import { describe, expect, it } from "vitest";
import {
  AnnotationGeometryKind,
  AnnotationGestureStateKind,
  AnnotationHandleKind,
  createAnnotationEditingEngine,
  createOrientedBoxGeometry,
  distanceToSegment,
  pickDetectionAtPoint,
  type Detection,
  type Point,
  type Rect,
} from "../index";

const media = { width: 200, height: 150 };
const pastLeft = { x: -40, y: 70 };
const pastRight = { x: 260, y: 70 };
const pastTop = { x: 90, y: -30 };
const pastBottom = { x: 90, y: 190 };

const polygon: Detection = {
  id: "polygon",
  polygon: {
    points: [
      { x: 20, y: 20 },
      { x: 60, y: 20 },
      { x: 60, y: 60 },
    ],
  },
};
const polyline: Detection = {
  id: "polyline",
  polyline: {
    points: [
      { x: 20, y: 100 },
      { x: 80, y: 100 },
      { x: 140, y: 120 },
    ],
  },
};
const keypoints: Detection = {
  id: "keypoints",
  keypoints: {
    edges: [],
    points: [
      { x: 150, y: 30 },
      { x: 170, y: 40 },
    ],
  },
};
// Left 60, right 140, top 50, bottom 100.
const box: Detection = {
  id: "box",
  rect: { x: 100, y: 75, width: 80, height: 50 },
};
// Left 95, right 105, top 110, bottom 130.
const smallBox: Detection = {
  id: "small",
  rect: { x: 100, y: 120, width: 10, height: 20 },
};
// Left 196, right 200, top 146, bottom 150: no room to cross outward.
const cornerBox: Detection = {
  id: "corner",
  rect: { x: 198, y: 148, width: 4, height: 4 },
};
const skeleton: Detection = {
  ...box,
  id: "skeleton",
  keypoints: { edges: [], points: [{ x: 90, y: 70 }] },
};
const rotation = Math.PI / 6;
const rotated: Detection = {
  id: "rotated",
  orientedBox: createOrientedBoxGeometry(
    { x: 100, y: 75, width: 60, height: 30 },
    rotation,
  ),
};
/** Media point at local (x, y) of `rotated`, whose sides are at ±30 and ±15. */
const onRotated = (x: number, y: number): Point => ({
  x: 100 + x * Math.cos(rotation) - y * Math.sin(rotation),
  y: 75 + x * Math.sin(rotation) + y * Math.cos(rotation),
});
// Left 70, right 130, top 60, bottom 90.
const upright: Detection = {
  id: "upright",
  orientedBox: createOrientedBoxGeometry(
    { x: 100, y: 75, width: 60, height: 30 },
    0,
  ),
};

const handleDrags: readonly {
  readonly name: string;
  readonly detection: Detection;
  readonly handle: string;
  readonly pointer: Point;
  readonly expected: Point;
}[] = [
  // Polygon vertices, dragged or inserted, stop at the media edge.
  ...(
    [
      [pastLeft, { x: 0, y: 70 }],
      [pastRight, { x: 200, y: 70 }],
      [pastTop, { x: 90, y: 0 }],
      [pastBottom, { x: 90, y: 150 }],
    ] as const
  ).flatMap(([pointer, expected]) =>
    [
      { name: "polygon vertex", detection: polygon, handle: "vertex-0" },
      { name: "inserted polygon vertex", detection: polygon, handle: "add-1" },
    ].map((row) => ({ ...row, pointer, expected })),
  ),
  {
    name: "polygon vertex",
    detection: polygon,
    handle: "vertex-2",
    pointer: { x: 33.5, y: 41.25 },
    expected: { x: 33.5, y: 41.25 },
  },
  // Polyline vertices and keypoints follow the pointer past the media.
  ...[pastLeft, pastRight, pastTop, pastBottom].flatMap((pointer) =>
    [
      { name: "polyline vertex", detection: polyline, handle: "vertex-1" },
      {
        name: "inserted polyline vertex",
        detection: polyline,
        handle: "add-0",
      },
      { name: "keypoint", detection: keypoints, handle: "kp-1" },
    ].map((row) => ({ ...row, pointer, expected: pointer })),
  ),
  {
    name: "keypoint of a skeleton",
    detection: skeleton,
    handle: "kp-0",
    pointer: pastLeft,
    expected: pastLeft,
  },
  // A box corner is wherever the resize put it.
  {
    name: "box corner",
    detection: box,
    handle: "nw",
    pointer: pastLeft,
    expected: { x: 0, y: 70 },
  },
  {
    name: "box corner",
    detection: box,
    handle: "se",
    pointer: pastRight,
    expected: { x: 200, y: 70 },
  },
  {
    name: "box corner",
    detection: box,
    handle: "ne",
    pointer: pastTop,
    expected: { x: 90, y: 0 },
  },
  {
    name: "box corner",
    detection: box,
    handle: "sw",
    pointer: pastBottom,
    expected: { x: 90, y: 150 },
  },
  {
    name: "box corner of a skeleton",
    detection: skeleton,
    handle: "se",
    pointer: pastRight,
    expected: { x: 200, y: 70 },
  },
  {
    name: "box corner held at the 5 px minimum",
    detection: smallBox,
    handle: "nw",
    pointer: { x: 104, y: 129 },
    expected: { x: 100, y: 125 },
  },
  {
    name: "box corner just past the opposite corner",
    detection: smallBox,
    handle: "nw",
    pointer: { x: 107, y: 132 },
    expected: { x: 110, y: 135 },
  },
  {
    name: "box corner with no room to cross at the media corner",
    detection: cornerBox,
    handle: "nw",
    pointer: { x: 260, y: 190 },
    expected: { x: 195, y: 145 },
  },
  // A box side is its moved side's point nearest the pointer.
  {
    name: "box side with the pointer off its midpoint",
    detection: box,
    handle: "n",
    pointer: { x: 75, y: 30 },
    expected: { x: 75, y: 30 },
  },
  {
    name: "box side with the pointer past its end",
    detection: box,
    handle: "n",
    pointer: { x: 20, y: 30 },
    expected: { x: 60, y: 30 },
  },
  {
    name: "box side",
    detection: box,
    handle: "e",
    pointer: { x: 260, y: 90 },
    expected: { x: 200, y: 90 },
  },
  {
    name: "box side",
    detection: box,
    handle: "s",
    pointer: { x: 170, y: 190 },
    expected: { x: 140, y: 150 },
  },
  {
    name: "box side held at the 5 px minimum",
    detection: smallBox,
    handle: "n",
    pointer: { x: 103, y: 128 },
    expected: { x: 103, y: 125 },
  },
  {
    name: "box side just past the opposite side",
    detection: smallBox,
    handle: "w",
    pointer: { x: 108, y: 115 },
    expected: { x: 110, y: 115 },
  },
  // Oriented boxes resize in their own axes, unbounded by the media.
  {
    name: "oriented box corner",
    detection: rotated,
    handle: "obb-se",
    pointer: pastRight,
    expected: pastRight,
  },
  {
    name: "oriented box corner",
    detection: rotated,
    handle: "obb-nw",
    pointer: pastTop,
    expected: pastTop,
  },
  {
    name: "oriented box corner held at the 1 px minimum",
    detection: upright,
    handle: "obb-se",
    pointer: { x: 70.5, y: 60.5 },
    expected: { x: 71, y: 61 },
  },
  {
    name: "oriented box side with the pointer off its midpoint",
    detection: rotated,
    handle: "obb-e",
    pointer: onRotated(50, 10),
    expected: onRotated(50, 10),
  },
  {
    name: "oriented box side with the pointer past its end",
    detection: rotated,
    handle: "obb-e",
    pointer: onRotated(50, 40),
    expected: onRotated(50, 15),
  },
];

const format = ({ x, y }: Point) =>
  `(${Number(x.toFixed(2))}, ${Number(y.toFixed(2))})`;

describe("annotation editing active point", () => {
  it.each(
    handleDrags.map(
      (row) =>
        [
          `${row.name} ${row.handle}: pointer ${format(row.pointer)} places ${format(row.expected)}`,
          row,
        ] as const,
    ),
  )("%s", (_title, { detection, handle: handleId, pointer, expected }) => {
    const engine = createAnnotationEditingEngine();
    const handle = engine
      .getHandles(detection)
      .find((entry) => entry.id === handleId)!;
    engine.beginHandleDrag(detection, handle, {
      point: handle.point,
      timestamp: 0,
      mediaDimensions: media,
    });
    // A pressed handle places nothing before it moves.
    expect(engine.getState()).toMatchObject({
      kind: AnnotationGestureStateKind.Resizing,
      preview: null,
      activePoint: null,
    });

    engine.pointerMove({
      point: pointer,
      timestamp: 16,
      mediaDimensions: media,
    });
    const { kind, preview, activePoint } = engine.getState();
    expect(kind).toBe(AnnotationGestureStateKind.Resizing);
    expect(activePoint?.x).toBeCloseTo(expected.x, 9);
    expect(activePoint?.y).toBeCloseTo(expected.y, 9);
    // The point is where the preview has it.
    expect(distanceToOutline(preview!, activePoint!)).toBeCloseTo(0, 9);

    engine.pointerUp({
      point: pointer,
      timestamp: 32,
      mediaDimensions: media,
    });
    expect(engine.getState()).toMatchObject({
      kind: AnnotationGestureStateKind.Idle,
      activePoint: null,
    });
  });

  it("is null while a whole shape moves or rotates", () => {
    const engine = createAnnotationEditingEngine({
      resolveRotation: (radians) => radians,
    });
    expect(engine.getState().activePoint).toBeNull();

    const start = { x: 100, y: 75 };
    engine.pointerDown(
      { point: start, timestamp: 0, mediaDimensions: media },
      pickDetectionAtPoint({ mediaTime: 0, detections: [box] }, start),
    );
    engine.pointerMove({
      point: { x: 130, y: 90 },
      timestamp: 16,
      mediaDimensions: media,
    });
    expect(engine.getState().preview?.rect).toEqual({
      x: 130,
      y: 90,
      width: 80,
      height: 50,
    });
    expect(engine.getState()).toMatchObject({
      kind: AnnotationGestureStateKind.Moving,
      activePoint: null,
    });
    engine.pointerUp({ point: { x: 130, y: 90 }, timestamp: 32 });

    const rotate = engine
      .getHandles(rotated)
      .find((handle) => handle.kind === AnnotationHandleKind.Rotate)!;
    engine.beginHandleDrag(rotated, rotate, {
      point: rotate.point,
      timestamp: 100,
    });
    engine.pointerMove({ point: { x: 160, y: 140 }, timestamp: 116 });
    expect(engine.getState().preview).not.toBeNull();
    expect(engine.getState()).toMatchObject({
      kind: AnnotationGestureStateKind.Rotating,
      activePoint: null,
    });
    engine.setModifiers({ shiftKey: true });
    expect(engine.getState().activePoint).toBeNull();
  });

  it("clears the point when a handle drag is cancelled", () => {
    const engine = createAnnotationEditingEngine();
    const handle = engine
      .getHandles(polygon)
      .find((entry) => entry.id === "vertex-0")!;
    engine.beginHandleDrag(polygon, handle, {
      point: handle.point,
      timestamp: 0,
      pointerId: 3,
      mediaDimensions: media,
    });
    engine.pointerMove({
      point: pastLeft,
      timestamp: 16,
      pointerId: 3,
      mediaDimensions: media,
    });
    expect(engine.getState().activePoint).toEqual({ x: 0, y: 70 });
    engine.pointerCancel(3);
    expect(engine.getState()).toMatchObject({
      kind: AnnotationGestureStateKind.Idle,
      activePoint: null,
    });
  });

  it("follows the corner of a box being drawn, bounded like the box", () => {
    const engine = createAnnotationEditingEngine();
    engine.setCreationTool({
      geometry: AnnotationGeometryKind.Box,
      createDetection: (geometry) => ({ rect: geometry as Rect }),
    });
    engine.pointerDown({
      point: { x: 50, y: 40 },
      timestamp: 0,
      mediaDimensions: media,
    });
    expect(engine.getState()).toMatchObject({
      kind: AnnotationGestureStateKind.Creating,
      activePoint: { x: 50, y: 40 },
    });
    engine.pointerMove({
      point: { x: 260, y: -30 },
      timestamp: 300,
      mediaDimensions: media,
    });
    expect(engine.getState().preview?.rect).toEqual({
      x: 125,
      y: 20,
      width: 150,
      height: 40,
    });
    expect(engine.getState().activePoint).toEqual({ x: 200, y: 0 });
    engine.pointerUp({
      point: { x: 260, y: -30 },
      timestamp: 400,
      mediaDimensions: media,
    });
    expect(engine.getState().activePoint).toBeNull();
  });

  it("follows the end of a multi-click draft", () => {
    const engine = createAnnotationEditingEngine();
    engine.setCreationTool({
      geometry: AnnotationGeometryKind.Polygon,
      createDetection: (points) => ({
        polygon: { points: points as Point[] },
      }),
    });
    const input = (point: Point, timestamp: number) => ({
      point,
      timestamp,
      pointerId: 1,
      mediaDimensions: media,
    });
    const first = { x: 10, y: 10 };
    const second = { x: 70, y: 10 };
    engine.pointerDown(input(first, 0));
    expect(engine.getState().activePoint).toEqual(first);
    engine.pointerUp(input(first, 1));
    // Between clicks it follows the pointer; a draft is not bounded.
    engine.pointerMove(input(pastRight, 300));
    expect(engine.getState().activePoint).toEqual(pastRight);
    engine.pointerDown(input(second, 600));
    expect(engine.getState().activePoint).toEqual(second);
    engine.pointerMove(input({ x: 70, y: 70 }, 700));
    expect(engine.getState().activePoint).toEqual({ x: 70, y: 70 });
    // The draft's end returns to its last vertex until the pointer moves.
    engine.pointerCancel(1);
    expect(engine.getState().activePoint).toEqual(second);
    engine.undoCreation();
    expect(engine.getState().activePoint).toEqual(first);
    expect(engine.getState().preview?.polygon?.points).toEqual([first, first]);
    engine.keyDown("Escape");
    expect(engine.getState().activePoint).toBeNull();
  });

  it("follows the end of a freehand stroke", () => {
    const engine = createAnnotationEditingEngine();
    engine.setCreationTool({
      geometry: AnnotationGeometryKind.Mask,
      createDetection: (points) => ({
        polygon: { points: points as Point[] },
      }),
    });
    engine.pointerDown({ point: { x: 10, y: 10 }, timestamp: 0 });
    expect(engine.getState().activePoint).toEqual({ x: 10, y: 10 });
    engine.pointerMove({ point: { x: 30, y: 15 }, timestamp: 16 });
    engine.pointerMove({ point: pastLeft, timestamp: 32 });
    expect(engine.getState().activePoint).toEqual(pastLeft);
    engine.pointerUp({ point: pastLeft, timestamp: 48 });
    expect(engine.getState().activePoint).toBeNull();
  });
});

/** Distance from `point` to the nearest vertex, keypoint or side of `detection`. */
function distanceToOutline(detection: Detection, point: Point) {
  const segments: (readonly [Point, Point])[] = [];
  const path = (points: readonly Point[], closed: boolean) => {
    const count = closed ? points.length : points.length - 1;
    for (let index = 0; index < count; index += 1)
      segments.push([points[index]!, points[(index + 1) % points.length]!]);
  };
  if (detection.polygon) path(detection.polygon.points, true);
  if (detection.polyline) path(detection.polyline.points, false);
  if (detection.orientedBox) path(detection.orientedBox.points, true);
  for (const keypoint of detection.keypoints?.points ?? [])
    segments.push([keypoint, keypoint]);
  if (detection.rect) {
    const { x, y, width, height } = detection.rect;
    path(
      [
        { x: x - width / 2, y: y - height / 2 },
        { x: x + width / 2, y: y - height / 2 },
        { x: x + width / 2, y: y + height / 2 },
        { x: x - width / 2, y: y + height / 2 },
      ],
      true,
    );
  }
  return Math.min(
    ...segments.map(([from, to]) => distanceToSegment(point, from, to)),
  );
}
