import { describe, expect, it, vi } from "vitest";
import {
  AnnotationGestureStateKind,
  AnnotationHandleKind,
  AnnotationGeometryKind,
  applyAnnotationHandleDrag,
  createOrientedBoxGeometry,
  createAnnotationEditingEngine,
  createEditableAnnotationFrameSession,
  deleteAnnotationVertex,
  DetectionMaskEncoding,
  DetectionPickTarget,
  getAnnotationHandles,
  KeypointVisibility,
  pickAnnotationHandle,
  pickDetectionAtPoint,
  type Detection,
  type DetectionFrame,
  type AnnotationCreationTool,
  type Rect,
  type Point,
} from "../index";

describe("annotation editing engine", () => {
  it("keeps fast distant vertices and closes on a nearby double click without native detail", () => {
    const onCommit = vi.fn();
    const engine = createAnnotationEditingEngine({ onCommit });
    engine.setCreationTool({
      geometry: AnnotationGeometryKind.Polygon,
      createDetection: (points) => ({ polygon: { points: points as Point[] } }),
    });
    const points = [
      { x: 10, y: 10 },
      { x: 70, y: 10 },
      { x: 70, y: 70 },
      { x: 20, y: 80 },
    ];
    points.forEach((point, index) => {
      engine.pointerDown({ point, timestamp: index * 65 });
      engine.pointerUp({ point, timestamp: index * 65 + 1 });
    });
    expect(onCommit).not.toHaveBeenCalled();
    engine.pointerDown({ point: { x: 21, y: 80 }, timestamp: 260 });
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(
      { polygon: { points } },
      null,
    );
  });

  it.each([
    { scale: 1, far: { x: 10, y: 0 }, near: { x: 6, y: 3 } },
    // At 2x, 4 media px are 8 screen px: outside the zone.
    { scale: 2, far: { x: 4, y: 0 }, near: { x: 3, y: 1 } },
  ])(
    "closes a polygon only within 7 screen px of its first vertex at $scale x",
    ({ scale, far, near }) => {
      const onCommit = vi.fn();
      const engine = createAnnotationEditingEngine({
        onCommit,
        viewportScale: () => scale,
      });
      engine.setCreationTool({
        geometry: AnnotationGeometryKind.Polygon,
        createDetection: (points) => ({
          polygon: { points: points as Point[] },
        }),
      });
      // A strip a few screen px wide: its far corner lands near the first vertex.
      const points = [
        { x: 0, y: 0 },
        { x: 0, y: 100 },
        { x: far.x, y: 100 },
        far,
      ];
      points.forEach((point, index) => {
        engine.pointerDown({ point, timestamp: index * 1000 });
        engine.pointerUp({ point, timestamp: index * 1000 + 1 });
      });
      expect(onCommit).not.toHaveBeenCalled();
      engine.pointerDown({ point: near, timestamp: 5000 });
      expect(onCommit).toHaveBeenCalledExactlyOnceWith(
        { polygon: { points } },
        null,
      );
    },
  );

  it("completes a path only on a press on its last vertex, measured at the current zoom", () => {
    const onCommit = vi.fn();
    const engine = createAnnotationEditingEngine({
      onCommit,
      viewportScale: () => 2,
    });
    engine.setCreationTool({
      geometry: AnnotationGeometryKind.Polyline,
      createDetection: (points) => ({ polygon: { points: points as Point[] } }),
    });
    const points = [
      { x: 10, y: 10 },
      { x: 70, y: 10 },
      { x: 77, y: 10 },
      // 1 media px is 2 screen px at 2x: a new vertex, even right away.
      { x: 78, y: 10 },
    ];
    points.forEach((point, index) => {
      engine.pointerDown({ point, timestamp: index * 65 });
      engine.pointerUp({ point, timestamp: index * 65 + 1 });
    });
    expect(onCommit).not.toHaveBeenCalled();
    engine.pointerDown({ point: { x: 78.4, y: 10 }, timestamp: 260 });
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(
      { polygon: { points } },
      null,
    );
  });

  it("adds fast, close vertices along a thin object instead of closing the polygon", () => {
    const onCommit = vi.fn();
    const engine = createAnnotationEditingEngine({ onCommit });
    engine.setCreationTool({
      geometry: AnnotationGeometryKind.Polygon,
      createDetection: (points) => ({ polygon: { points: points as Point[] } }),
    });
    // Each press follows the last within 80 ms, 8 px away; a native detail of 2 changes nothing.
    const points = [
      { x: 0, y: 0 },
      { x: 0, y: 100 },
      { x: 8, y: 100 },
      { x: 16, y: 100 },
      { x: 16, y: 92 },
    ];
    points.forEach((point, index) => {
      engine.pointerDown({ point, timestamp: index * 80, detail: 2 });
      engine.pointerUp({ point, timestamp: index * 80 + 1 });
    });
    expect(onCommit).not.toHaveBeenCalled();
    // A press on the last vertex completes the draft, however long after it, as legacy did.
    engine.pointerDown({ point: { x: 16, y: 92 }, timestamp: 5000 });
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(
      { polygon: { points } },
      null,
    );
  });

  it.each([
    AnnotationGeometryKind.Polygon,
    AnnotationGeometryKind.Polyline,
    AnnotationGeometryKind.Keypoints,
  ])(
    "retains accepted %s vertices across an interrupted contact",
    (geometry) => {
      const onCommit = vi.fn();
      const onCancel = vi.fn();
      const onRejected = vi.fn();
      const releasePointer = vi.fn();
      const engine = createAnnotationEditingEngine({
        onCommit,
        onCancel,
        releasePointer,
      });
      engine.setCreationTool({
        geometry,
        onRejected,
        createDetection: (points) => ({
          polygon: { points: points as Point[] },
        }),
      });
      const points = [
        { x: 10, y: 10 },
        { x: 70, y: 10 },
        { x: 70, y: 70 },
        { x: 20, y: 80 },
      ];
      points.forEach((point, index) => {
        engine.pointerDown({ point, timestamp: index * 300, pointerId: 0 });
        if (index < 3)
          engine.pointerUp({ point, timestamp: index * 300 + 1, pointerId: 0 });
      });
      engine.pointerMove({
        point: { x: 999, y: 888 },
        timestamp: 950,
        pointerId: 0,
      });
      const before = engine.getState();
      engine.pointerCancel(8);
      expect(engine.getState()).toBe(before);
      engine.pointerCancel(0);
      const interrupted = engine.getState();
      expect(interrupted.pointerId).toBeNull();
      expect(interrupted.kind).toBe(AnnotationGestureStateKind.Creating);
      expect(interrupted.preview?.polygon?.points).toEqual([
        ...points,
        points[3],
      ]);
      engine.pointerCancel(0);
      engine.pointerUp({
        point: { x: 999, y: 888 },
        timestamp: 960,
        pointerId: 0,
      });
      expect(engine.getState()).toBe(interrupted);
      expect(onCancel).not.toHaveBeenCalled();
      expect(onRejected).not.toHaveBeenCalled();
      expect(onCommit).not.toHaveBeenCalled();
      engine.keyDown("Enter");
      expect(onCommit).toHaveBeenCalledExactlyOnceWith(
        { polygon: { points } },
        null,
      );
      expect(releasePointer.mock.calls).toEqual([[0], [0], [0], [0]]);
    },
  );

  it.each([undefined, 7])(
    "interrupts an unidentified contact (id: %s) and preserves its first vertex",
    (pointerId) => {
      const engine = createAnnotationEditingEngine();
      engine.setCreationTool({
        geometry: AnnotationGeometryKind.Polygon,
        createDetection: (points) => ({
          polygon: { points: points as Point[] },
        }),
      });
      engine.pointerDown({ point: { x: 10, y: 10 }, timestamp: 0 });
      engine.pointerCancel(pointerId);
      expect(engine.getState().kind).toBe(AnnotationGestureStateKind.Creating);
      expect(engine.undoCreation()).toBe(true);
      expect(engine.getState().kind).toBe(AnnotationGestureStateKind.Idle);
    },
  );

  it.each([undefined, 2])(
    "breaks interrupted double-click timing (detail: %s)",
    (detail) => {
      const onCommit = vi.fn();
      const engine = createAnnotationEditingEngine({ onCommit });
      engine.setCreationTool({
        geometry: AnnotationGeometryKind.Polygon,
        createDetection: (points) => ({
          polygon: { points: points as Point[] },
        }),
      });
      const points = [
        { x: 10, y: 10 },
        { x: 70, y: 10 },
        { x: 70, y: 70 },
      ];
      points.forEach((point, index) => {
        engine.pointerDown({ point, timestamp: index * 300, pointerId: 7 });
        if (index < 2)
          engine.pointerUp({ point, timestamp: index * 300 + 1, pointerId: 7 });
      });
      engine.pointerCancel();
      engine.pointerDown({
        point: { x: 20, y: 80 },
        timestamp: 700,
        pointerId: 8,
        detail,
      });
      expect(onCommit).not.toHaveBeenCalled();
      engine.keyDown("Enter");
      expect(onCommit.mock.calls[0]?.[0].polygon.points).toHaveLength(4);
    },
  );

  it("keeps closure committed on pointerDown and preserves path rejection semantics", () => {
    const onCommit = vi.fn();
    const onCancel = vi.fn();
    const onRejected = vi.fn();
    let accepted = true;
    const engine = createAnnotationEditingEngine({ onCommit, onCancel });
    engine.setCreationTool({
      geometry: AnnotationGeometryKind.Polygon,
      shouldCommit: () => accepted,
      onRejected,
      createDetection: (points) => ({ polygon: { points: points as Point[] } }),
    });
    const points = [
      { x: 10, y: 10 },
      { x: 70, y: 10 },
      { x: 70, y: 70 },
      { x: 10, y: 10 },
    ];
    for (const base of [0, 2000]) {
      points.forEach((point, index) =>
        engine.pointerDown({
          point,
          timestamp: base + index * 300,
          pointerId: 7,
        }),
      );
      engine.pointerCancel(7);
      accepted = false;
    }
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onRejected).not.toHaveBeenCalled();
  });

  it.each(["capture", "preview", "state", "subscriber"] as const)(
    "retains cancellation from a %s callback during creation",
    (source) => {
      const cancel = () => engine.cancel();
      const engine: ReturnType<typeof createAnnotationEditingEngine> =
        createAnnotationEditingEngine({
          capturePointer: source === "capture" ? cancel : undefined,
          onPreview:
            source === "preview"
              ? (preview) => {
                  if (preview) cancel();
                }
              : undefined,
          onStateChange:
            source === "state"
              ? (state) => {
                  if (state.kind !== AnnotationGestureStateKind.Idle) cancel();
                }
              : undefined,
        });
      if (source === "subscriber")
        engine.subscribe((state) => {
          if (state.kind !== AnnotationGestureStateKind.Idle) cancel();
        });
      const states = vi.fn();
      engine.subscribe(states);
      engine.setCreationTool({
        geometry: AnnotationGeometryKind.Polygon,
        createDetection: (points) => ({
          polygon: { points: points as Point[] },
        }),
      });
      engine.pointerDown({
        point: { x: 10, y: 10 },
        timestamp: 0,
        pointerId: 7,
      });
      expect(engine.getState().kind).toBe(AnnotationGestureStateKind.Idle);
      expect(engine.undoCreation()).toBe(false);
      expect(states.mock.calls.map(([state]) => state.kind)).toEqual([
        AnnotationGestureStateKind.Idle,
      ]);
    },
  );

  it.each(["path", "box", "tool change"] as const)(
    "settles a %s before a release callback can cancel it",
    (kind) => {
      const onCommit = vi.fn();
      const engine: ReturnType<typeof createAnnotationEditingEngine> =
        createAnnotationEditingEngine({
          onCommit,
          releasePointer: () => {
            if (kind === "tool change") engine.setCreationTool(null);
            else engine.cancel();
          },
        });
      engine.setCreationTool({
        geometry:
          kind === "path"
            ? AnnotationGeometryKind.Polygon
            : AnnotationGeometryKind.Box,
        createDetection: (geometry) =>
          kind === "path"
            ? { polygon: { points: geometry as Point[] } }
            : { rect: geometry as Rect },
      });
      engine.pointerDown({
        point: { x: 10, y: 10 },
        timestamp: 0,
        pointerId: 7,
      });
      expect(() =>
        engine.pointerUp({
          point: { x: 70, y: 70 },
          timestamp: 400,
          pointerId: 7,
        }),
      ).not.toThrow();
      expect(engine.getState().kind).toBe(AnnotationGestureStateKind.Idle);
      expect(onCommit).toHaveBeenCalledTimes(kind === "tool change" ? 1 : 0);
    },
  );

  it.each(["release", "cancel", "commit"] as const)(
    "preserves a successor started by the %s callback",
    (source) => {
      let started = false;
      const successor = () => {
        if (started) return;
        started = true;
        engine.pointerDown({
          point: { x: 30, y: 30 },
          timestamp: 500,
          pointerId: 8,
        });
      };
      const onCommit = vi.fn<
        (detection: Detection, previous: Detection | null) => void
      >(() => {
        if (source === "commit") successor();
      });
      const engine: ReturnType<typeof createAnnotationEditingEngine> =
        createAnnotationEditingEngine({
          onCommit,
          onCancel: source === "cancel" ? successor : undefined,
          releasePointer: source === "release" ? successor : undefined,
        });
      engine.setCreationTool({
        geometry: AnnotationGeometryKind.Box,
        createDetection: (rect) => ({ rect: rect as Rect }),
      });
      engine.pointerDown({
        point: { x: 10, y: 10 },
        timestamp: 0,
        pointerId: 7,
      });
      if (source === "commit")
        engine.pointerUp({
          point: { x: 70, y: 70 },
          timestamp: 400,
          pointerId: 7,
        });
      else engine.cancel();
      expect(engine.getState().kind).toBe(AnnotationGestureStateKind.Creating);
      expect(engine.getState().pointerId).toBe(8);
      engine.pointerUp({
        point: { x: 90, y: 90 },
        timestamp: 900,
        pointerId: 8,
      });
      expect(onCommit.mock.calls.at(-1)?.[0].rect).toEqual({
        x: 60,
        y: 60,
        width: 60,
        height: 60,
      });
    },
  );

  it("commits with retained host context before notifying terminal Idle", () => {
    let context: string | null = "context";
    const contexts: (string | null)[] = [];
    const engine = createAnnotationEditingEngine({
      onCommit: () => {
        contexts.push(context);
        expect(engine.getState().kind).toBe(AnnotationGestureStateKind.Idle);
      },
    });
    engine.subscribe((state) => {
      if (state.kind === AnnotationGestureStateKind.Idle) context = null;
    });
    engine.setCreationTool({
      geometry: AnnotationGeometryKind.Box,
      createDetection: (rect) => ({ rect: rect as Rect }),
    });
    engine.pointerDown({ point: { x: 10, y: 10 }, timestamp: 0 });
    engine.pointerUp({ point: { x: 70, y: 70 }, timestamp: 400 });
    expect(contexts).toEqual(["context"]);
    expect(context).toBeNull();
  });

  it.each(["box", "freehand", "move", "resize"] as const)(
    "discards an interrupted %s without committing or rejecting it",
    (kind) => {
      const onCommit = vi.fn();
      const onCancel = vi.fn();
      const onRejected = vi.fn();
      const engine = createAnnotationEditingEngine({ onCommit, onCancel });
      const detection = {
        id: "box",
        rect: { x: 20, y: 30, width: 10, height: 20 },
      };
      const start = { point: { x: 20, y: 30 }, timestamp: 0, pointerId: 7 };
      if (kind === "resize")
        engine.beginHandleDrag(
          detection,
          getAnnotationHandles(detection)[0]!,
          start,
        );
      else {
        if (kind === "box" || kind === "freehand")
          engine.setCreationTool({
            geometry:
              kind === "box"
                ? AnnotationGeometryKind.Box
                : AnnotationGeometryKind.Mask,
            mode: kind === "box" ? "drag" : "freehand",
            onRejected,
            createDetection: (geometry) =>
              kind === "box"
                ? { rect: geometry as Rect }
                : { polyline: { points: geometry as Point[] } },
          });
        engine.pointerDown(
          start,
          pickDetectionAtPoint(
            { mediaTime: 0, detections: [detection] },
            start.point,
          ),
        );
      }
      engine.pointerMove({
        point: { x: 70, y: 70 },
        timestamp: 300,
        pointerId: 7,
      });
      const active = engine.getState();
      engine.pointerCancel(8);
      expect(engine.getState()).toBe(active);
      engine.pointerCancel(7);
      engine.pointerCancel(7);
      engine.pointerUp({
        point: { x: 70, y: 70 },
        timestamp: 400,
        pointerId: 7,
      });
      expect(engine.getState().kind).toBe(AnnotationGestureStateKind.Idle);
      expect(onCancel).toHaveBeenCalledTimes(1);
      expect(onCommit).not.toHaveBeenCalled();
      expect(onRejected).not.toHaveBeenCalled();
    },
  );

  it.each(["box", "freehand", "move", "resize"] as const)(
    "keeps the initiating pointer in control of a %s gesture",
    (kind) => {
      const onCommit = vi.fn();
      const onCancel = vi.fn();
      const capturePointer = vi.fn();
      const releasePointer = vi.fn();
      const engine = createAnnotationEditingEngine({
        onCommit,
        onCancel,
        capturePointer,
        releasePointer,
      });
      const detection = {
        id: "box",
        rect: { x: 20, y: 30, width: 10, height: 20 },
      };
      const handle = getAnnotationHandles(detection).find(
        (entry) => entry.id === "se",
      )!;
      const start = {
        point: kind === "resize" ? handle.point : { x: 20, y: 30 },
        timestamp: 0,
        pointerId: 7,
      };
      if (kind === "resize") {
        engine.beginHandleDrag(detection, handle, start);
      } else {
        if (kind === "box")
          engine.setCreationTool({
            geometry: AnnotationGeometryKind.Box,
            createDetection: (rect) => ({ rect: rect as Rect }),
          });
        if (kind === "freehand")
          engine.setCreationTool({
            geometry: AnnotationGeometryKind.Mask,
            mode: "freehand",
            createDetection: (points) => ({
              polyline: { points: points as Point[] },
            }),
          });
        engine.pointerDown(
          start,
          pickDetectionAtPoint(
            { mediaTime: 0, detections: [detection] },
            start.point,
          ),
        );
      }
      const ownerState = engine.getState();
      expect(ownerState.pointerId).toBe(7);
      const other = { point: { x: 90, y: 90 }, timestamp: 300, pointerId: 8 };
      engine.pointerMove(other);
      engine.pointerDown(other);
      engine.beginHandleDrag(detection, handle, other);
      engine.pointerUp(other);
      expect(engine.getState()).toEqual(ownerState);
      expect(onCommit).not.toHaveBeenCalled();
      expect(onCancel).not.toHaveBeenCalled();
      expect(capturePointer).toHaveBeenCalledExactlyOnceWith(7);
      expect(releasePointer).not.toHaveBeenCalled();

      const end = { point: { x: 60, y: 70 }, timestamp: 400, pointerId: 7 };
      const intermediate = { x: 50, y: 60 };
      engine.pointerMove({ ...end, point: intermediate });
      engine.pointerUp(end);
      expect(engine.getState().kind).toBe(AnnotationGestureStateKind.Idle);
      expect(onCommit).toHaveBeenCalledOnce();
      expect(onCommit.mock.calls[0]?.[0]).toMatchObject(
        kind === "freehand"
          ? { polyline: { points: [start.point, intermediate, end.point] } }
          : {
              rect:
                kind === "box"
                  ? { x: 40, y: 50, width: 40, height: 40 }
                  : kind === "move"
                    ? { x: 60, y: 70, width: 10, height: 20 }
                    : { x: 37.5, y: 45, width: 45, height: 50 },
            },
      );
      expect(releasePointer).toHaveBeenCalledExactlyOnceWith(7);
    },
  );

  it("lets a new pointer continue a multi-click draft after the previous press ends", () => {
    const onCommit = vi.fn();
    const capturePointer = vi.fn();
    const releasePointer = vi.fn();
    const engine = createAnnotationEditingEngine({
      onCommit,
      capturePointer,
      releasePointer,
    });
    engine.setCreationTool({
      geometry: AnnotationGeometryKind.Polyline,
      createDetection: (points) => ({
        polyline: { points: points as Point[] },
      }),
    });
    const first = { point: { x: 10, y: 10 }, timestamp: 0, pointerId: 7 };
    const second = { point: { x: 70, y: 70 }, timestamp: 300, pointerId: 8 };
    engine.pointerDown(first);
    const firstState = engine.getState();
    engine.pointerDown(second);
    engine.pointerMove(second);
    engine.pointerUp(second);
    expect(engine.getState()).toEqual(firstState);
    engine.pointerUp({ ...first, timestamp: 1 });
    engine.pointerDown(second);
    engine.pointerUp({ ...second, timestamp: 301 });
    engine.keyDown("Enter");
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(
      { polyline: { points: [first.point, second.point] } },
      null,
    );
    expect(capturePointer.mock.calls).toEqual([[7], [8]]);
    expect(releasePointer.mock.calls).toEqual([[7], [8]]);
  });

  it.each([
    [7, undefined],
    [undefined, 8],
  ] as const)(
    "accepts omitted pointer identity (start: %s, end: %s)",
    (startId, endId) => {
      const onCommit = vi.fn();
      const engine = createAnnotationEditingEngine({ onCommit });
      engine.setCreationTool({
        geometry: AnnotationGeometryKind.Box,
        createDetection: (rect) => ({ rect: rect as Rect }),
      });
      engine.pointerDown({
        point: { x: 10, y: 10 },
        timestamp: 0,
        pointerId: startId,
      });
      const end = { point: { x: 70, y: 70 }, timestamp: 300, pointerId: endId };
      engine.pointerMove(end);
      engine.pointerUp(end);
      expect(onCommit).toHaveBeenCalledExactlyOnceWith(
        { rect: { x: 40, y: 40, width: 60, height: 60 } },
        null,
      );
    },
  );

  it("undoes draft vertices before a polygon can commit", () => {
    const onCommit = vi.fn();
    const onCancel = vi.fn();
    const releasePointer = vi.fn();
    const engine = createAnnotationEditingEngine({
      onCommit,
      onCancel,
      releasePointer,
    });
    engine.setCreationTool({
      geometry: AnnotationGeometryKind.Polygon,
      mode: "multiClick",
      createDetection: (geometry) => ({
        polygon: { points: geometry as Point[] },
      }),
    });
    const points = [
      { x: 10, y: 10 },
      { x: 50, y: 10 },
      { x: 50, y: 50 },
    ];
    points.forEach((point, index) =>
      engine.pointerDown({ point, timestamp: index * 300, pointerId: 7 }),
    );
    expect(engine.getState().kind).toBe(AnnotationGestureStateKind.Creating);
    expect(engine.undoCreation()).toBe(true);
    expect(engine.getState().preview?.polygon?.points).toEqual([
      points[0],
      points[1],
      points[1],
    ]);
    expect(onCommit).not.toHaveBeenCalled();
    expect(engine.undoCreation()).toBe(true);
    expect(engine.undoCreation()).toBe(true);
    expect(engine.getState().kind).toBe(AnnotationGestureStateKind.Idle);
    expect(releasePointer).toHaveBeenCalledTimes(1);
    expect(releasePointer).toHaveBeenCalledWith(7);
    expect(onCancel).toHaveBeenCalledOnce();
    expect(engine.undoCreation()).toBe(false);

    points.forEach((point, index) =>
      engine.pointerDown({
        point,
        timestamp: 2000 + index * 300,
        pointerId: 8,
      }),
    );
    engine.undoCreation();
    const replacement = { x: 10, y: 50 };
    engine.pointerDown({ point: replacement, timestamp: 4000, pointerId: 8 });
    engine.keyDown("Enter");
    expect(onCommit.mock.calls[0]?.[0].polygon.points).toEqual([
      points[0],
      points[1],
      replacement,
    ]);
    expect(engine.undoCreation()).toBe(false);
  });

  it.each([AnnotationGeometryKind.Polygon, AnnotationGeometryKind.Polyline])(
    "retains the minimum vertex guard after draft Undo (%s)",
    (geometry) => {
      const onCommit = vi.fn();
      const engine = createAnnotationEditingEngine({ onCommit });
      engine.setCreationTool({
        geometry,
        mode: "multiClick",
        createDetection: (points) => ({
          polygon: { points: points as Point[] },
        }),
      });
      const minimum = geometry === AnnotationGeometryKind.Polygon ? 3 : 2;
      for (let index = 0; index < minimum; index += 1)
        engine.pointerDown({
          point: { x: 10 + index * 30, y: 10 },
          timestamp: index * 300,
        });
      engine.undoCreation();
      engine.keyDown("Enter");
      expect(onCommit).not.toHaveBeenCalled();
      expect(engine.getState().kind).toBe(AnnotationGestureStateKind.Idle);
      expect(engine.undoCreation()).toBe(false);
    },
  );

  it.each(["Escape", "tool change", "media cancel"])(
    "discards Undo ownership on %s",
    (reason) => {
      const onCommit = vi.fn();
      const engine = createAnnotationEditingEngine({ onCommit });
      const tool: AnnotationCreationTool = {
        geometry: AnnotationGeometryKind.Polygon,
        createDetection: (points) => ({
          polygon: { points: points as Point[] },
        }),
      };
      engine.setCreationTool(tool);
      engine.pointerDown({ point: { x: 10, y: 10 }, timestamp: 0 });
      if (reason === "Escape") engine.keyDown("Escape");
      else if (reason === "tool change") engine.setCreationTool(null);
      else engine.cancel();
      expect(engine.undoCreation()).toBe(false);
      expect(onCommit).not.toHaveBeenCalled();
      engine.setCreationTool(tool);
      engine.pointerDown({ point: { x: 90, y: 90 }, timestamp: 1000 });
      expect(engine.getState().preview?.polygon?.points).toEqual([
        { x: 90, y: 90 },
        { x: 90, y: 90 },
      ]);
    },
  );

  it.each([undefined, 2])(
    "breaks the double-click chain after Undo (detail: %s)",
    (detail) => {
      const onCommit = vi.fn();
      const engine = createAnnotationEditingEngine({ onCommit });
      engine.setCreationTool({
        geometry: AnnotationGeometryKind.Polygon,
        createDetection: (points) => ({
          polygon: { points: points as Point[] },
        }),
      });
      const points = [
        { x: 10, y: 10 },
        { x: 50, y: 10 },
        { x: 50, y: 50 },
        { x: 10, y: 50 },
      ];
      points.forEach((point, index) =>
        engine.pointerDown({ point, timestamp: index * 300 }),
      );
      engine.undoCreation();
      const replacement = { x: 30, y: 70 };
      engine.pointerDown({ point: replacement, timestamp: 1100, detail });
      expect(onCommit).not.toHaveBeenCalled();
      engine.keyDown("Enter");
      expect(onCommit.mock.calls[0]?.[0].polygon.points).toEqual([
        ...points.slice(0, 3),
        replacement,
      ]);

      points.forEach((point, index) =>
        engine.pointerDown({ point, timestamp: 2000 + index * 300 }),
      );
      engine.undoCreation();
      engine.pointerDown({ point: points[0]!, timestamp: 3100, detail });
      expect(onCommit.mock.calls[1]?.[0].polygon.points).toEqual(
        points.slice(0, 3),
      );
    },
  );

  it("keeps a move alive when the unchanged creation tool is synchronized", () => {
    const onCommit = vi.fn();
    const engine = createAnnotationEditingEngine({ onCommit });
    const frame: DetectionFrame = {
      mediaTime: 12.5,
      detections: [
        { id: "box", rect: { x: 20, y: 30, width: 10, height: 10 } },
      ],
    };
    const pick = pickDetectionAtPoint(frame, { x: 20, y: 30 });
    engine.pointerDown(
      { point: { x: 20, y: 30 }, timestamp: 0, pointerId: 7 },
      pick,
    );
    engine.setCreationTool(null);
    engine.pointerMove({
      point: { x: 30, y: 40 },
      timestamp: 16,
      pointerId: 7,
    });
    engine.pointerUp({ point: { x: 30, y: 40 }, timestamp: 32, pointerId: 7 });
    expect(onCommit).toHaveBeenCalledOnce();
    expect(onCommit.mock.calls[0]?.[0].rect).toEqual({
      x: 30,
      y: 40,
      width: 10,
      height: 10,
    });
  });

  it("reports rejected creation separately from explicit cancellation", () => {
    const onRejected = vi.fn();
    const onCommit = vi.fn();
    const engine = createAnnotationEditingEngine({ onCommit });
    const tool: AnnotationCreationTool = {
      geometry: AnnotationGeometryKind.Box,
      mode: "drag",
      createDetection: (geometry) => ({ rect: geometry as Rect }),
      onRejected,
    };
    engine.setCreationTool(tool);
    engine.pointerDown({ point: { x: 10, y: 10 }, timestamp: 0 });
    engine.pointerUp({ point: { x: 10, y: 10 }, timestamp: 1 });
    expect(onRejected).toHaveBeenCalledOnce();
    expect(engine.getState().kind).toBe(AnnotationGestureStateKind.Idle);

    engine.pointerDown({ point: { x: 10, y: 10 }, timestamp: 2 });
    engine.keyDown("Escape");
    engine.pointerDown({ point: { x: 10, y: 10 }, timestamp: 3 });
    engine.setCreationTool(null);
    expect(onRejected).toHaveBeenCalledOnce();

    engine.setCreationTool(tool);
    engine.pointerDown({ point: { x: 10, y: 10 }, timestamp: 10 });
    engine.setCreationTool(tool);
    engine.pointerMove({ point: { x: 50, y: 50 }, timestamp: 310 });
    engine.pointerUp({ point: { x: 50, y: 50 }, timestamp: 400 });
    expect(onCommit).toHaveBeenCalledOnce();
    expect(onRejected).toHaveBeenCalledOnce();
  });

  it("moves a heatmap with its pickable rectangle", () => {
    const frame: DetectionFrame = {
      mediaTime: 0,
      detections: [
        {
          id: "anomaly",
          rect: { x: 20, y: 30, width: 10, height: 10 },
          heatmap: {
            bounds: { x: 22, y: 31, width: 6, height: 4 },
            width: 1,
            height: 1,
            values: [0.8],
          },
        },
      ],
    };
    const onCommit = vi.fn();
    const engine = createAnnotationEditingEngine({ onCommit });
    const pick = pickDetectionAtPoint(frame, { x: 20, y: 30 });

    engine.pointerDown({ point: { x: 20, y: 30 }, timestamp: 0 }, pick);
    engine.pointerMove({ point: { x: 30, y: 25 }, timestamp: 16 });
    expect(engine.getState().preview?.heatmap?.bounds).toEqual({
      x: 32,
      y: 26,
      width: 6,
      height: 4,
    });
    engine.pointerUp({ point: { x: 30, y: 25 }, timestamp: 32 });

    expect(onCommit.mock.calls[0]?.[0].heatmap.bounds).toEqual({
      x: 32,
      y: 26,
      width: 6,
      height: 4,
    });
    expect(frame.detections[0]?.heatmap?.bounds.x).toBe(22);
  });

  it.each([false, true])(
    "drags oriented boxes through picking, preview, and commit (other geometry: %s)",
    (withOtherGeometry) => {
      const frame: DetectionFrame = {
        mediaTime: 0,
        detections: [
          {
            id: "obb",
            orientedBox: {
              points: [
                { x: 10, y: 30 },
                { x: 20, y: 20 },
                { x: 30, y: 30 },
                { x: 20, y: 40 },
              ],
            },
            ...(withOtherGeometry
              ? {
                  rect: { x: 20, y: 30, width: 40, height: 40 },
                  polygon: {
                    points: [
                      { x: 0, y: 0 },
                      { x: 50, y: 0 },
                      { x: 25, y: 60 },
                    ],
                  },
                }
              : {}),
          },
        ],
      };
      const session = createEditableAnnotationFrameSession(frame);
      const previous = session.getSnapshot();
      const onCommit = vi.fn((detection: Detection) =>
        session.update("obb", detection),
      );
      const engine = createAnnotationEditingEngine({ onCommit });
      const pick = pickDetectionAtPoint(previous, { x: 20, y: 30 });
      expect(pick?.target).toBe(DetectionPickTarget.OrientedBox);

      engine.pointerDown({ point: { x: 20, y: 30 }, timestamp: 0 }, pick);
      engine.pointerMove({ point: { x: 30, y: 25 }, timestamp: 16 });
      const movedPoints = [
        { x: 20, y: 25 },
        { x: 30, y: 15 },
        { x: 40, y: 25 },
        { x: 30, y: 35 },
      ];
      expect(engine.getState().preview?.orientedBox?.points).toEqual(
        movedPoints,
      );
      expect(session.getSnapshot()).toBe(previous);
      engine.pointerUp({ point: { x: 30, y: 25 }, timestamp: 32 });

      const committed = session.getSnapshot().detections[0]!;
      expect(onCommit).toHaveBeenCalledTimes(1);
      expect(committed.orientedBox?.points).toEqual(movedPoints);
      expect(previous).toEqual(frame);
      expect(
        pickDetectionAtPoint(session.getSnapshot(), { x: 30, y: 25 })?.target,
      ).toBe(DetectionPickTarget.OrientedBox);
      if (withOtherGeometry) {
        expect(committed.rect).toEqual({ x: 30, y: 25, width: 40, height: 40 });
        expect(committed.polygon?.points).toEqual([
          { x: 10, y: -5 },
          { x: 60, y: -5 },
          { x: 35, y: 55 },
        ]);
      }
    },
  );

  it.each(["vertex-0", "add-0"])(
    "bounds polygon %s previews and commits to the media",
    (handleId) => {
      const onCommit = vi.fn();
      const engine = createAnnotationEditingEngine({ onCommit });
      const detection = {
        id: "polygon",
        polygon: {
          points: [
            { x: 20, y: 20 },
            { x: 60, y: 20 },
            { x: 60, y: 60 },
          ],
        },
      };
      const handle = getAnnotationHandles(detection).find(
        (entry) => entry.id === handleId,
      )!;
      engine.beginHandleDrag(detection, handle, {
        point: handle.point,
        timestamp: 0,
        mediaDimensions: { width: 100, height: 80 },
      });
      const index = handleId === "vertex-0" ? 0 : 1;
      for (const [point, expected] of [
        [
          { x: -50, y: -30 },
          { x: 0, y: 0 },
        ],
        [
          { x: 150, y: 120 },
          { x: 100, y: 80 },
        ],
        [
          { x: 40, y: 30 },
          { x: 40, y: 30 },
        ],
      ]) {
        engine.pointerMove({ point: point!, timestamp: 16 });
        expect(engine.getState().preview?.polygon?.points[index]).toEqual(
          expected,
        );
      }
      engine.pointerUp({ point: { x: -50, y: 120 }, timestamp: 32 });
      const points = [...detection.polygon.points];
      if (handleId === "vertex-0") points[0] = { x: 0, y: 80 };
      else points.splice(1, 0, { x: 0, y: 80 });
      expect(onCommit).toHaveBeenCalledExactlyOnceWith(
        { ...detection, polygon: { points } },
        detection,
      );
      expect(detection.polygon.points[0]).toEqual({ x: 20, y: 20 });
    },
  );

  it("keeps polygon handle coordinates unbounded without media dimensions", () => {
    const detection = {
      polygon: {
        points: [
          { x: 20, y: 20 },
          { x: 60, y: 20 },
          { x: 60, y: 60 },
        ],
      },
    };
    const handle = getAnnotationHandles(detection)[0]!;
    expect(
      applyAnnotationHandleDrag(detection, handle, { x: -50, y: 120 }).polygon
        ?.points[0],
    ).toEqual({ x: -50, y: 120 });
  });

  it.each([
    ["nw", { x: -200, y: -200 }, { x: 35, y: 25, width: 70, height: 50 }],
    ["n", { x: 50, y: -200 }, { x: 50, y: 25, width: 40, height: 50 }],
    ["ne", { x: 200, y: -200 }, { x: 65, y: 25, width: 70, height: 50 }],
    ["e", { x: 200, y: 40 }, { x: 65, y: 40, width: 70, height: 20 }],
    ["se", { x: 200, y: 200 }, { x: 65, y: 55, width: 70, height: 50 }],
    ["s", { x: 50, y: 200 }, { x: 50, y: 55, width: 40, height: 50 }],
    ["sw", { x: -200, y: 200 }, { x: 35, y: 55, width: 70, height: 50 }],
    ["w", { x: -200, y: 40 }, { x: 35, y: 40, width: 70, height: 20 }],
    ["nw", { x: 200, y: 200 }, { x: 85, y: 65, width: 30, height: 30 }],
    ["se", { x: -200, y: -200 }, { x: 15, y: 15, width: 30, height: 30 }],
  ])(
    "bounds the %s handle in both preview and commit at %j",
    (id, point, rect) => {
      const onCommit = vi.fn();
      const engine = createAnnotationEditingEngine({ onCommit });
      const detection = {
        id: "box",
        rect: { x: 50, y: 40, width: 40, height: 20 },
      };
      const handle = getAnnotationHandles(detection).find(
        (entry) => entry.id === id,
      )!;
      engine.beginHandleDrag(detection, handle, {
        point: handle.point,
        timestamp: 0,
        mediaDimensions: { width: 100, height: 80 },
      });
      engine.pointerMove({ point, timestamp: 16 });
      expect(engine.getState().preview?.rect).toEqual(rect);
      engine.pointerUp({ point, timestamp: 32 });
      expect(onCommit).toHaveBeenCalledExactlyOnceWith(
        { ...detection, rect },
        detection,
      );
      expect(detection.rect).toEqual({ x: 50, y: 40, width: 40, height: 20 });
    },
  );

  it.each([
    {
      rect: { x: 98, y: 78, width: 4, height: 4 },
      media: { width: 100, height: 80 },
      expected: { x: 97.5, y: 77.5, width: 5, height: 5 },
    },
    {
      rect: { x: 1.5, y: 1, width: 3, height: 2 },
      media: { width: 3, height: 2 },
      expected: { x: 1.5, y: 1, width: 3, height: 2 },
    },
  ])(
    "keeps the minimum-size resize inside media $media",
    ({ rect, media, expected }) => {
      const detection = { rect };
      const handle = getAnnotationHandles(detection).find(
        (entry) => entry.id === "nw",
      )!;
      expect(
        applyAnnotationHandleDrag(detection, handle, { x: 200, y: 200 }, media)
          .rect,
      ).toEqual(expected);
    },
  );

  it("bounds a move without resizing the box and keeps fast translation consistent", () => {
    const onCommit = vi.fn();
    const onFastTranslate = vi.fn();
    const engine = createAnnotationEditingEngine({
      onCommit,
      onFastTranslate,
      viewportScale: () => 0.25,
    });
    const detection = {
      id: "box",
      rect: { x: 50, y: 40, width: 40, height: 20 },
    };
    const start = { x: 45, y: 38 };
    const pick = pickDetectionAtPoint(
      { mediaTime: 0, detections: [detection] },
      start,
    );
    engine.pointerDown(
      {
        point: start,
        timestamp: 0,
        mediaDimensions: { width: 100, height: 80 },
      },
      pick,
    );
    engine.pointerMove({ point: { x: 200, y: 200 }, timestamp: 16 });
    expect(engine.getState().preview?.rect).toEqual({
      x: 80,
      y: 70,
      width: 40,
      height: 20,
    });
    expect(onFastTranslate).toHaveBeenLastCalledWith("box", 30, 30);
    engine.pointerMove({ point: start, timestamp: 32 });
    expect(engine.getState().preview?.rect).toEqual(detection.rect);
    engine.pointerMove({ point: { x: -200, y: -200 }, timestamp: 48 });
    const rect = { x: 20, y: 10, width: 40, height: 20 };
    expect(engine.getState().preview?.rect).toEqual(rect);
    expect(onFastTranslate).toHaveBeenLastCalledWith("box", -30, -30);
    engine.pointerUp({ point: { x: -400, y: -400 }, timestamp: 64 });
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(
      { ...detection, rect },
      detection,
    );
  });

  describe("a group move", () => {
    const mediaDimensions = { width: 100, height: 80 };
    const a = { id: "a", rect: { x: 20, y: 20, width: 20, height: 20 } };
    // Five pixels from the right edge.
    const b = { id: "b", rect: { x: 85, y: 20, width: 20, height: 20 } };
    // No rect: a single move does not bound it, and neither does a group.
    const c = {
      id: "c",
      polygon: {
        points: [
          { x: 80, y: 50 },
          { x: 95, y: 50 },
          { x: 95, y: 60 },
        ],
      },
    };
    const locked = { ...b, id: "locked", locked: true };
    const mask = {
      id: "mask",
      mask: {
        counts: "04",
        encoding: DetectionMaskEncoding.CompressedRle,
        height: 80,
        width: 100,
      },
      rect: { x: 50, y: 70, width: 10, height: 10 },
    };
    const pickA = {
      detection: a,
      detectionIndex: 0,
      frame: { detections: [a, b, c, locked, mask], mediaTime: 0 },
      mediaTime: 0,
      point: { x: 20, y: 20 },
      target: DetectionPickTarget.Box,
    };
    const press = { point: { x: 20, y: 20 }, timestamp: 0, mediaDimensions };
    const setup = (group = true) => {
      const onCommit = vi.fn();
      const onGroupCommit = vi.fn();
      const onFastTranslate = vi.fn();
      const onCancel = vi.fn();
      const engine = createAnnotationEditingEngine({
        onCancel,
        onCommit,
        onFastTranslate,
        ...(group ? { onGroupCommit } : {}),
      });
      return { engine, onCancel, onCommit, onFastTranslate, onGroupCommit };
    };

    it("moves every companion by the pointer, each kept inside the media on its own", () => {
      const { engine, onCommit, onFastTranslate, onGroupCommit } = setup();
      engine.beginMove!(pickA, press, [b, c, locked, mask]);
      // Locked and mask companions stay put.
      expect(engine.getState()).toMatchObject({
        activeDetectionId: "a",
        groupPreviews: [b, c],
        kind: AnnotationGestureStateKind.Moving,
        preview: null,
      });
      engine.pointerMove({ point: { x: 22, y: 20 }, timestamp: 8 });
      expect(engine.getState().preview).toBeNull();
      expect(onFastTranslate).not.toHaveBeenCalled();

      engine.pointerMove({ point: { x: 35, y: 20 }, timestamp: 16 });
      const moved = [
        { ...b, rect: { ...b.rect, x: 90 } },
        {
          ...c,
          polygon: {
            points: c.polygon.points.map(({ x, y }) => ({ x: x + 15, y })),
          },
        },
      ];
      expect(engine.getState()).toMatchObject({
        groupPreviews: moved,
        preview: { ...a, rect: { ...a.rect, x: 35 } },
      });
      // Companions first, each with its own delta, then the pressed one.
      expect(onFastTranslate.mock.calls).toEqual([
        ["b", 5, 0],
        ["c", 15, 0],
        ["a", 15, 0],
      ]);

      engine.pointerUp({ point: { x: 35, y: 20 }, timestamp: 32 });
      expect(onGroupCommit).toHaveBeenCalledExactlyOnceWith([
        { detection: { ...a, rect: { ...a.rect, x: 35 } }, previous: a },
        { detection: moved[0], previous: b },
        { detection: moved[1], previous: c },
      ]);
      expect(onCommit).not.toHaveBeenCalled();
      expect(engine.getState().groupPreviews).toBeUndefined();
    });

    it("stays a group when every companion is refused", () => {
      const { engine, onCommit, onGroupCommit } = setup();
      engine.beginMove!(pickA, press, [locked]);
      expect(engine.getState().groupPreviews).toEqual([]);
      engine.pointerMove({ point: { x: 30, y: 20 }, timestamp: 16 });
      engine.pointerUp({ point: { x: 30, y: 20 }, timestamp: 32 });
      expect(onGroupCommit).toHaveBeenCalledExactlyOnceWith([
        { detection: { ...a, rect: { ...a.rect, x: 30 } }, previous: a },
      ]);
      expect(onCommit).not.toHaveBeenCalled();
    });

    it("commits nothing for a click and nothing once cancelled", () => {
      const { engine, onCancel, onCommit, onGroupCommit } = setup();
      engine.beginMove!(pickA, press, [b]);
      engine.pointerUp({ point: { x: 21, y: 20 }, timestamp: 16 });
      engine.beginMove!(pickA, press, [b]);
      engine.pointerMove({ point: { x: 40, y: 20 }, timestamp: 16 });
      engine.keyDown("Escape");
      expect(engine.getState()).toMatchObject({
        kind: AnnotationGestureStateKind.Idle,
        preview: null,
      });
      expect(engine.getState().groupPreviews).toBeUndefined();
      engine.pointerUp({ point: { x: 40, y: 20 }, timestamp: 32 });
      expect(onCancel).toHaveBeenCalledOnce();
      expect(onGroupCommit).not.toHaveBeenCalled();
      expect(onCommit).not.toHaveBeenCalled();
    });

    it("moves the pressed detection alone for a host without onGroupCommit", () => {
      const { engine, onCommit, onFastTranslate } = setup(false);
      engine.beginMove!(pickA, press, [b]);
      expect(engine.getState().groupPreviews).toBeUndefined();
      engine.pointerMove({ point: { x: 30, y: 20 }, timestamp: 16 });
      expect(onFastTranslate.mock.calls).toEqual([["a", 10, 0]]);
      engine.pointerUp({ point: { x: 30, y: 20 }, timestamp: 32 });
      expect(onCommit).toHaveBeenCalledExactlyOnceWith(
        { ...a, rect: { ...a.rect, x: 30 } },
        a,
      );
    });
  });

  it("fits a previously oversized box inside the media when moving it", () => {
    const engine = createAnnotationEditingEngine();
    const detection = {
      id: "box",
      rect: { x: 50, y: 40, width: 140, height: 100 },
    };
    const point = { x: 50, y: 40 };
    engine.pointerDown(
      { point, timestamp: 0, mediaDimensions: { width: 100, height: 80 } },
      pickDetectionAtPoint({ mediaTime: 0, detections: [detection] }, point),
    );
    engine.pointerMove({ point: { x: 200, y: 200 }, timestamp: 16 });
    expect(engine.getState().preview?.rect).toEqual({
      x: 50,
      y: 40,
      width: 100,
      height: 80,
    });
  });

  it.each([
    [
      { x: -200, y: -200 },
      { x: 25, y: 20, width: 50, height: 40 },
    ],
    [
      { x: 200, y: -200 },
      { x: 75, y: 20, width: 50, height: 40 },
    ],
    [
      { x: -200, y: 200 },
      { x: 25, y: 60, width: 50, height: 40 },
    ],
    [
      { x: 200, y: 200 },
      { x: 75, y: 60, width: 50, height: 40 },
    ],
  ])("bounds a created box at %j", (point, rect) => {
    const onCommit = vi.fn();
    const engine = createAnnotationEditingEngine({ onCommit });
    engine.setCreationTool({
      geometry: AnnotationGeometryKind.Box,
      createDetection: (geometry) => ({ rect: geometry as Rect }),
    });
    engine.pointerDown({
      point: { x: 50, y: 40 },
      timestamp: 0,
      mediaDimensions: { width: 100, height: 80 },
    });
    engine.pointerMove({ point, timestamp: 300 });
    expect(engine.getState().preview?.rect).toEqual(rect);
    engine.pointerUp({ point, timestamp: 400 });
    expect(onCommit).toHaveBeenCalledExactlyOnceWith({ rect }, null);
  });

  it("creates center-based boxes and applies the click-cancel threshold", () => {
    const onCommit = vi.fn();
    const engine = createAnnotationEditingEngine({ onCommit });
    engine.setCreationTool({
      geometry: AnnotationGeometryKind.Box,
      createDetection: (geometry) => ({ id: "new", rect: geometry as never }),
    });
    engine.pointerDown({ point: { x: 10, y: 20 }, timestamp: 0, pointerId: 1 });
    engine.pointerMove({
      point: { x: 50, y: 60 },
      timestamp: 300,
      pointerId: 1,
    });
    engine.pointerUp({ point: { x: 50, y: 60 }, timestamp: 300, pointerId: 1 });
    expect(onCommit).toHaveBeenCalledWith(
      expect.objectContaining({
        rect: { x: 30, y: 40, width: 40, height: 40 },
      }),
      null,
    );

    engine.pointerDown({ point: { x: 0, y: 0 }, timestamp: 0 });
    engine.pointerUp({ point: { x: 10, y: 10 }, timestamp: 100 });
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it.each([
    // Zoomed out to 30%, a quick 20 screen-pixel drag draws a 66 pixel box: kept.
    [0.3, { x: 66, y: 0 }, true],
    // Zoomed in to 400%, a quick 60 screen-pixel drag draws a 15 pixel box: dropped.
    [4, { x: 15, y: 0 }, false],
  ])(
    "measures the quick-click cancel on the box in media pixels at zoom %s",
    (zoom, offset, kept) => {
      const onCommit = vi.fn();
      const onRejected = vi.fn();
      const engine = createAnnotationEditingEngine({
        onCommit,
        viewportScale: () => zoom,
      });
      engine.setCreationTool({
        geometry: AnnotationGeometryKind.Box,
        createDetection: (geometry) => ({ rect: geometry as Rect }),
        onRejected,
      });
      const start = { x: 100, y: 100 };
      const end = { x: start.x + offset.x, y: start.y + 10 };
      engine.pointerDown({ point: start, timestamp: 0 });
      engine.pointerMove({ point: end, timestamp: 100 });
      engine.pointerUp({ point: end, timestamp: 100 });
      expect(onCommit).toHaveBeenCalledTimes(kept ? 1 : 0);
      expect(onRejected).toHaveBeenCalledTimes(kept ? 0 : 1);
    },
  );

  it("measures the quick-click cancel on the box bounded by the media, not the pointer", () => {
    const onCommit = vi.fn();
    const onRejected = vi.fn();
    const engine = createAnnotationEditingEngine({ onCommit });
    engine.setCreationTool({
      geometry: AnnotationGeometryKind.Box,
      createDetection: (geometry) => ({ rect: geometry as Rect }),
      onRejected,
    });
    const mediaDimensions = { width: 100, height: 80 };
    // The pointer travels 100 pixels, but the box stops 15 by 20 at the corner.
    const draw = (timestamp: number) => {
      engine.pointerDown({
        point: { x: 85, y: 60 },
        timestamp: 0,
        mediaDimensions,
      });
      engine.pointerUp({
        point: { x: 145, y: 140 },
        timestamp,
        mediaDimensions,
      });
    };
    draw(100);
    expect(onCommit).not.toHaveBeenCalled();
    expect(onRejected).toHaveBeenCalledOnce();
    // Drawn slowly, the same small box is kept.
    draw(300);
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(
      { rect: { x: 92.5, y: 70, width: 15, height: 20 } },
      null,
    );
  });

  it.each([
    ["left of it", [-30, 40], "e", [-28, 40], [2.5, 40, 5, 20]],
    ["right of it", [130, 40], "w", [128, 40], [97.5, 40, 5, 20]],
    ["above it", [50, -30], "s", [50, -28], [50, 2.5, 20, 5]],
    // The axis a side does not drag would be cut away too.
    ["above it, by a side", [50, -30], "e", [70, -30], [50, 2.5, 40, 5]],
    // Dragged far enough to reach the media, it is the part inside.
    ["left of it, into it", [-30, 40], "e", [10, 40], [5, 40, 10, 20]],
  ] as const)(
    "brings a box wholly outside the media back at a positive size on a Shift resize: %s",
    (_, center, id, to, [x, y, width, height]) => {
      const onCommit = vi.fn();
      const engine = createAnnotationEditingEngine({ onCommit });
      const detection = {
        id: "box",
        rect: { x: center[0], y: center[1], width: 20, height: 20 },
      };
      const handle = engine
        .getHandles(detection)
        .find((candidate) => candidate.id === id)!;
      engine.beginHandleDrag(detection, handle, {
        point: handle.point,
        timestamp: 0,
        shiftKey: true,
        mediaDimensions: { width: 100, height: 80 },
      });
      const point = { x: to[0], y: to[1] };
      engine.pointerMove({ point, timestamp: 8 });
      engine.pointerUp({ point, timestamp: 16 });
      expect(onCommit).toHaveBeenLastCalledWith(
        { ...detection, rect: { x, y, width, height } },
        detection,
      );
    },
  );

  it("resizes a box about its center while Shift was held at the press", () => {
    const onCommit = vi.fn();
    const engine = createAnnotationEditingEngine({ onCommit });
    const detection = {
      id: "box",
      rect: { x: 50, y: 50, width: 20, height: 10 },
    };
    const handle = (id: string) =>
      engine.getHandles(detection).find((candidate) => candidate.id === id)!;
    const mediaDimensions = { width: 100, height: 100 };

    // The south-east corner moves 10 right and 5 down; the north-west one
    // moves as far the other way.
    engine.beginHandleDrag(detection, handle("se"), {
      point: { x: 60, y: 55 },
      timestamp: 0,
      shiftKey: true,
      mediaDimensions,
    });
    engine.pointerMove({ point: { x: 70, y: 60 }, timestamp: 16 });
    expect(engine.getState().preview?.rect).toEqual({
      x: 50,
      y: 50,
      width: 40,
      height: 20,
    });
    expect(engine.getState().activePoint).toEqual({ x: 70, y: 60 });
    // Shift is read at the press: letting it go keeps the center.
    engine.pointerUp({
      point: { x: 70, y: 60 },
      timestamp: 32,
      shiftKey: false,
    });
    expect(onCommit).toHaveBeenLastCalledWith(
      { ...detection, rect: { x: 50, y: 50, width: 40, height: 20 } },
      detection,
    );

    // A side moves its opposite side only.
    engine.beginHandleDrag(detection, handle("e"), {
      point: { x: 60, y: 50 },
      timestamp: 0,
      shiftKey: true,
      mediaDimensions,
    });
    engine.pointerMove({ point: { x: 65, y: 80 }, timestamp: 8 });
    engine.pointerUp({ point: { x: 65, y: 80 }, timestamp: 16 });
    expect(onCommit).toHaveBeenLastCalledWith(
      { ...detection, rect: { x: 50, y: 50, width: 30, height: 10 } },
      detection,
    );

    // Past the media edge the far side is cut there, as the near one is.
    engine.beginHandleDrag(detection, handle("w"), {
      point: { x: 40, y: 50 },
      timestamp: 0,
      shiftKey: true,
      mediaDimensions,
    });
    engine.pointerMove({ point: { x: -20, y: 50 }, timestamp: 8 });
    engine.pointerUp({ point: { x: -20, y: 50 }, timestamp: 16 });
    expect(onCommit).toHaveBeenLastCalledWith(
      { ...detection, rect: { x: 50, y: 50, width: 100, height: 10 } },
      detection,
    );
    engine.beginHandleDrag(detection, handle("w"), {
      point: { x: 40, y: 50 },
      timestamp: 0,
      shiftKey: true,
      mediaDimensions: { width: 80, height: 100 },
    });
    engine.pointerMove({ point: { x: 10, y: 50 }, timestamp: 8 });
    engine.pointerUp({ point: { x: 10, y: 50 }, timestamp: 16 });
    expect(onCommit).toHaveBeenLastCalledWith(
      { ...detection, rect: { x: 45, y: 50, width: 70, height: 10 } },
      detection,
    );

    // Across the center the box keeps its minimum size.
    engine.beginHandleDrag(detection, handle("se"), {
      point: { x: 60, y: 55 },
      timestamp: 0,
      shiftKey: true,
      mediaDimensions,
    });
    engine.pointerMove({ point: { x: 49, y: 50 }, timestamp: 8 });
    engine.pointerUp({ point: { x: 49, y: 50 }, timestamp: 16 });
    expect(onCommit).toHaveBeenLastCalledWith(
      { ...detection, rect: { x: 50, y: 50, width: 5, height: 5 } },
      detection,
    );

    // A box partly outside the media keeps its own center.
    const outside = {
      id: "outside",
      rect: { x: 10, y: 40, width: 40, height: 20 },
    };
    engine.beginHandleDrag(
      outside,
      engine.getHandles(outside).find((candidate) => candidate.id === "e")!,
      {
        point: { x: 30, y: 40 },
        timestamp: 0,
        shiftKey: true,
        mediaDimensions: { width: 100, height: 80 },
      },
    );
    engine.pointerMove({ point: { x: 17, y: 40 }, timestamp: 8 });
    expect(engine.getState().activePoint).toEqual({ x: 17, y: 40 });
    engine.pointerUp({ point: { x: 17, y: 40 }, timestamp: 16 });
    expect(onCommit).toHaveBeenLastCalledWith(
      { ...outside, rect: { x: 10, y: 40, width: 14, height: 20 } },
      outside,
    );

    // A center outside the media that would cut the axis away keeps it.
    const offside = {
      id: "offside",
      rect: { x: -5, y: 40, width: 40, height: 20 },
    };
    engine.beginHandleDrag(
      offside,
      engine.getHandles(offside).find((candidate) => candidate.id === "e")!,
      {
        point: { x: 15, y: 40 },
        timestamp: 0,
        shiftKey: true,
        mediaDimensions: { width: 100, height: 80 },
      },
    );
    engine.pointerMove({ point: { x: 0, y: 40 }, timestamp: 8 });
    engine.pointerUp({ point: { x: 0, y: 40 }, timestamp: 16 });
    expect(onCommit).toHaveBeenLastCalledWith(
      { ...offside, rect: { x: 7.5, y: 40, width: 15, height: 20 } },
      offside,
    );

    // A box in the media's corner stays inside it, below the minimum size.
    const corner = {
      id: "corner",
      rect: { x: 98, y: 78, width: 4, height: 4 },
    };
    const northwest = engine
      .getHandles(corner)
      .find((candidate) => candidate.id === "nw")!;
    engine.beginHandleDrag(corner, northwest, {
      point: northwest.point,
      timestamp: 0,
      shiftKey: true,
      mediaDimensions: { width: 100, height: 80 },
    });
    engine.pointerMove({ point: { x: 97, y: 77 }, timestamp: 16 });
    expect(engine.getState().activePoint).toEqual({ x: 95.5, y: 75.5 });
    engine.pointerUp({ point: { x: 97, y: 77 }, timestamp: 32 });
    expect(onCommit).toHaveBeenLastCalledWith(
      { ...corner, rect: { x: 97.75, y: 77.75, width: 4.5, height: 4.5 } },
      corner,
    );

    // Shift pressed only after the press resizes from the opposite corner.
    engine.beginHandleDrag(detection, handle("se"), {
      point: { x: 60, y: 55 },
      timestamp: 0,
      mediaDimensions,
    });
    engine.pointerMove({
      point: { x: 70, y: 60 },
      timestamp: 8,
      shiftKey: true,
    });
    engine.pointerUp({
      point: { x: 70, y: 60 },
      timestamp: 16,
      shiftKey: true,
    });
    expect(onCommit).toHaveBeenLastCalledWith(
      { ...detection, rect: { x: 55, y: 52.5, width: 30, height: 15 } },
      detection,
    );
  });

  it("keeps an oriented box's resize on its opposite edge with Shift", () => {
    const onCommit = vi.fn();
    const engine = createAnnotationEditingEngine({ onCommit });
    const detection = {
      id: "obb",
      orientedBox: createOrientedBoxGeometry({
        x: 50,
        y: 50,
        width: 20,
        height: 10,
      }),
    };
    const east = engine
      .getHandles(detection)
      .find((candidate) => candidate.id === "obb-e")!;
    const drag = (shiftKey: boolean) => {
      engine.beginHandleDrag(detection, east, {
        point: east.point,
        timestamp: 0,
        shiftKey,
      });
      engine.pointerMove({ point: { x: 70, y: 50 }, timestamp: 8, shiftKey });
      engine.pointerUp({ point: { x: 70, y: 50 }, timestamp: 16, shiftKey });
      return onCommit.mock.lastCall?.[0];
    };
    expect(drag(true)).toEqual(drag(false));
  });

  it("resizes a box from anywhere along a side, not only its midpoint", () => {
    // left 60, right 140, top 70, bottom 130
    const rect = { x: 100, y: 100, width: 80, height: 60 };
    const handles = getAnnotationHandles({ rect }, 1);
    const pick = (x: number, y: number, scale = 1) =>
      pickAnnotationHandle(getAnnotationHandles({ rect }, scale), { x, y });

    // A quarter of the way along each side, far from every point handle.
    expect(pick(75, 71)).toMatchObject({ id: "n", cursor: "ns-resize" });
    expect(pick(139, 115)).toMatchObject({ id: "e", cursor: "ew-resize" });
    expect(pick(120, 131)).toMatchObject({ id: "s", cursor: "ns-resize" });
    expect(pick(59, 85)).toMatchObject({ id: "w", cursor: "ew-resize" });
    // Corners keep their own diagonal handles.
    expect(pick(62, 72)).toMatchObject({ id: "nw" });
    // The side is a thin strip: a few screen pixels inside, the body moves.
    expect(pick(75, 76)).toBeUndefined();
    // The strip keeps its screen width at any zoom.
    expect(pick(75, 70.5, 4)).toMatchObject({ id: "n" });
    expect(pick(75, 71, 4)).toBeUndefined();

    // A keypoint on the side still wins over the strip.
    const skeleton = {
      keypoints: { edges: [], points: [{ x: 75, y: 72 }] },
      rect,
    };
    expect(
      pickAnnotationHandle(getAnnotationHandles(skeleton), { x: 75, y: 71 }),
    ).toMatchObject({ kind: AnnotationHandleKind.Keypoint });

    // Oriented boxes keep midpoint-only sides; their edges carry other controls.
    const oriented = getAnnotationHandles(
      { orientedBox: createOrientedBoxGeometry(rect, 0) },
      1,
    );
    expect(oriented.some((handle) => handle.span)).toBe(false);
    expect(pickAnnotationHandle(oriented, { x: 75, y: 71 })).toBeUndefined();

    // Dragging the strip moves only that side.
    const north = pickAnnotationHandle(handles, { x: 75, y: 71 })!;
    expect(
      applyAnnotationHandleDrag({ rect }, north, { x: 75, y: 50 }).rect,
    ).toEqual({ x: 100, y: 90, width: 80, height: 80 });
  });

  it("provides resize, midpoint, and safe vertex deletion handles", () => {
    const boxHandles = getAnnotationHandles(
      { rect: { x: 20, y: 30, width: 10, height: 20 } },
      2,
    );
    expect(boxHandles).toHaveLength(8);
    expect(boxHandles[0]).toMatchObject({ point: { x: 15, y: 20 }, radius: 3 });

    const polygon = {
      polygon: {
        points: [
          { x: 0, y: 0 },
          { x: 4, y: 0 },
          { x: 0, y: 4 },
          { x: 1, y: 1 },
        ],
      },
    };
    expect(getAnnotationHandles(polygon)).toHaveLength(8);
    expect(deleteAnnotationVertex(polygon, 3)?.polygon?.points).toHaveLength(3);
    expect(
      deleteAnnotationVertex(deleteAnnotationVertex(polygon, 3)!, 2),
    ).toBeNull();
  });

  it("treats rects as ancillary bounds for masks and native geometries", () => {
    const rect = { height: 20, width: 10, x: 20, y: 30 };
    const points = [
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 0, y: 4 },
    ];

    expect(
      getAnnotationHandles({
        mask: {
          counts: "04",
          encoding: DetectionMaskEncoding.CompressedRle,
          height: 80,
          width: 120,
        },
        rect,
      }),
    ).toEqual([]);
    expect(
      getAnnotationHandles({ polygon: { points }, rect })[0],
    ).toMatchObject({
      id: "vertex-0",
      kind: AnnotationHandleKind.Vertex,
    });
    const keypointDetection = {
      keypoints: { edges: [[0, 1]] as const, points: points.slice(0, 2) },
      rect,
    };
    const keypointHandles = getAnnotationHandles(keypointDetection);
    expect(keypointHandles).toHaveLength(10);
    // The skeleton's box carries the same inset handles as any box.
    expect(keypointHandles[0]).toMatchObject({
      id: "nw",
      kind: AnnotationHandleKind.Resize,
      point: { x: 15, y: 20 },
    });
    expect(keypointHandles.at(-1)).toMatchObject({
      id: "kp-1",
      kind: AnnotationHandleKind.Keypoint,
    });
    expect(pickAnnotationHandle(keypointHandles, points[0]!)).toMatchObject({
      kind: AnnotationHandleKind.Keypoint,
    });

    const hiddenKeypointHandles = getAnnotationHandles({
      ...keypointDetection,
      keypoints: {
        ...keypointDetection.keypoints,
        visibility: [KeypointVisibility.Visible, KeypointVisibility.NotLabeled],
      },
    });
    expect(hiddenKeypointHandles).toHaveLength(9);
    expect(hiddenKeypointHandles.some((handle) => handle.id === "kp-1")).toBe(
      false,
    );
  });

  it("resizes a skeleton's box from its handles without moving its keypoints", () => {
    const detection = {
      keypoints: {
        edges: [[0, 1]] as const,
        points: [
          { x: 15, y: 20 },
          { x: 25, y: 40 },
        ],
      },
      rect: { x: 20, y: 30, width: 10, height: 20 },
    };
    const southeast = getAnnotationHandles(detection).find(
      (handle) => handle.id === "se",
    )!;

    expect(
      applyAnnotationHandleDrag(detection, southeast, { x: 35, y: 50 }),
    ).toMatchObject({
      keypoints: {
        points: [
          { x: 15, y: 20 },
          { x: 25, y: 40 },
        ],
      },
      rect: { x: 25, y: 35, width: 20, height: 30 },
    });
  });

  it.each([
    ["nw", { x: 35, y: 50 }, { x: 30, y: 45, width: 10, height: 10 }],
    ["n", { x: 20, y: 50 }, { x: 20, y: 45, width: 10, height: 10 }],
    ["ne", { x: 5, y: 50 }, { x: 10, y: 45, width: 10, height: 10 }],
    ["e", { x: 5, y: 30 }, { x: 10, y: 30, width: 10, height: 20 }],
    ["se", { x: 5, y: 10 }, { x: 10, y: 15, width: 10, height: 10 }],
    ["s", { x: 20, y: 10 }, { x: 20, y: 15, width: 10, height: 10 }],
    ["sw", { x: 35, y: 10 }, { x: 30, y: 15, width: 10, height: 10 }],
    ["w", { x: 35, y: 30 }, { x: 30, y: 30, width: 10, height: 20 }],
    ["nw", { x: 35, y: 10 }, { x: 30, y: 25, width: 10, height: 30 }],
    ["nw", { x: 5, y: 50 }, { x: 15, y: 45, width: 20, height: 10 }],
    ["nw", { x: 24, y: 39 }, { x: 22.5, y: 37.5, width: 5, height: 5 }],
    ["nw", { x: 25, y: 40 }, { x: 22.5, y: 37.5, width: 5, height: 5 }],
    ["nw", { x: 26, y: 41 }, { x: 27.5, y: 42.5, width: 5, height: 5 }],
  ])("resizes %s through the opposite edges at %j", (id, point, rect) => {
    const detection = {
      id: "box",
      rect: { x: 20, y: 30, width: 10, height: 20 },
    };
    const handle = getAnnotationHandles(detection).find(
      (entry) => entry.id === id,
    )!;

    expect(applyAnnotationHandleDrag(detection, handle, point)).toEqual({
      ...detection,
      rect,
    });
    expect(detection.rect).toEqual({ x: 20, y: 30, width: 10, height: 20 });
  });

  it.each([false, true])(
    "keeps the opposite corner anchored through crossing and return (cancel: %s)",
    (cancel) => {
      const onCommit = vi.fn();
      const releasePointer = vi.fn();
      const engine = createAnnotationEditingEngine({
        onCommit,
        releasePointer,
      });
      const detection = {
        id: "box",
        rect: { x: 20, y: 30, width: 10, height: 20 },
      };
      const handle = getAnnotationHandles(detection).find(
        (entry) => entry.id === "nw",
      )!;
      engine.beginHandleDrag(detection, handle, {
        point: handle.point,
        timestamp: 0,
        pointerId: 7,
      });
      engine.pointerMove({
        point: { x: 25, y: 40 },
        timestamp: 16,
        pointerId: 7,
      });
      expect(engine.getState().preview?.rect).toEqual({
        x: 22.5,
        y: 37.5,
        width: 5,
        height: 5,
      });
      engine.pointerMove({
        point: { x: 35, y: 50 },
        timestamp: 32,
        pointerId: 7,
      });
      expect(engine.getState().preview?.rect).toEqual({
        x: 30,
        y: 45,
        width: 10,
        height: 10,
      });
      engine.pointerMove({
        point: { x: 5, y: 10 },
        timestamp: 48,
        pointerId: 7,
      });
      const returned = { x: 15, y: 25, width: 20, height: 30 };
      expect(engine.getState().preview?.rect).toEqual(returned);
      expect(onCommit).not.toHaveBeenCalled();

      if (cancel) {
        engine.keyDown("Escape");
        engine.pointerUp({
          point: { x: 5, y: 10 },
          timestamp: 64,
          pointerId: 7,
        });
        expect(onCommit).not.toHaveBeenCalled();
      } else {
        engine.pointerUp({
          point: { x: 35, y: 50 },
          timestamp: 64,
          pointerId: 7,
        });
        expect(onCommit).toHaveBeenCalledExactlyOnceWith(
          { ...detection, rect: { x: 30, y: 45, width: 10, height: 10 } },
          detection,
        );
      }
      expect(engine.getState().kind).toBe(AnnotationGestureStateKind.Idle);
      expect(releasePointer).toHaveBeenCalledExactlyOnceWith(7);
      expect(detection.rect).toEqual({ x: 20, y: 30, width: 10, height: 20 });
    },
  );

  it("scales only box-relative keypoints with the box and unflags dragged points", () => {
    const detection = {
      keypoints: {
        boxRelative: [true, false],
        edges: [[0, 1]] as const,
        points: [
          { x: 20, y: 30 },
          { x: 23, y: 36 },
        ],
      },
      rect: { x: 20, y: 30, width: 10, height: 20 },
    };
    const handles = getAnnotationHandles(detection);
    const southeast = handles.find((handle) => handle.id === "se")!;

    // Growing the box from its south-east corner: the template point at the
    // old center lands on the new center, the placed point stays put.
    expect(
      applyAnnotationHandleDrag(detection, southeast, { x: 35, y: 50 }),
    ).toMatchObject({
      keypoints: {
        boxRelative: [true, false],
        points: [
          { x: 25, y: 35 },
          { x: 23, y: 36 },
        ],
      },
      rect: { x: 25, y: 35, width: 20, height: 30 },
    });

    const keypointHandle = handles.find((handle) => handle.id === "kp-0")!;
    const dragged = applyAnnotationHandleDrag(detection, keypointHandle, {
      x: 18,
      y: 22,
    });
    expect(dragged.keypoints).toMatchObject({
      boxRelative: [false, false],
      points: [
        { x: 18, y: 22 },
        { x: 23, y: 36 },
      ],
    });
  });

  it("picks the nearest handle when clustered handles share a hit area", () => {
    const handles = getAnnotationHandles({
      keypoints: {
        edges: [[0, 1]] as const,
        points: [
          { x: 100, y: 100 },
          { x: 104, y: 100 },
          { x: 104, y: 100 },
        ],
      },
    });

    expect(pickAnnotationHandle(handles, { x: 101, y: 100 })?.id).toBe("kp-0");
    expect(pickAnnotationHandle(handles, { x: 103, y: 101 })?.id).toBe("kp-2");
    expect(pickAnnotationHandle(handles, { x: 120, y: 100 })).toBeUndefined();
  });

  it("treats a handle click without movement as a no-op instead of snapping to the pointer", () => {
    const onCommit = vi.fn();
    const onPreview = vi.fn();
    const engine = createAnnotationEditingEngine({ onCommit, onPreview });
    const detection = {
      id: "skeleton-1",
      keypoints: {
        edges: [[0, 1]] as const,
        points: [
          { x: 15, y: 20 },
          { x: 25, y: 40 },
        ],
      },
      rect: { x: 20, y: 30, width: 10, height: 20 },
    };
    const keypointHandle = getAnnotationHandles(detection).find(
      (handle) => handle.id === "kp-0",
    )!;

    // A click lands inside the handle's hit area, not on its exact center.
    // Browsers can report a move that goes nowhere between press and release.
    engine.beginHandleDrag(detection, keypointHandle, {
      point: { x: 17, y: 21 },
      timestamp: 0,
      pointerId: 1,
    });
    expect(engine.getState().preview).toBeNull();
    engine.pointerMove({
      point: { x: 17, y: 21 },
      timestamp: 16,
      pointerId: 1,
    });
    engine.pointerUp({ point: { x: 17, y: 21 }, timestamp: 32, pointerId: 1 });

    expect(onPreview).not.toHaveBeenCalled();
    expect(onCommit).not.toHaveBeenCalled();
    expect(engine.getState().kind).toBe(AnnotationGestureStateKind.Idle);

    // Past the threshold it is a drag and the keypoint follows the pointer.
    engine.beginHandleDrag(detection, keypointHandle, {
      point: { x: 17, y: 21 },
      timestamp: 100,
      pointerId: 1,
    });
    engine.pointerMove({
      point: { x: 30, y: 40 },
      timestamp: 116,
      pointerId: 1,
    });
    engine.pointerUp({ point: { x: 30, y: 40 }, timestamp: 132, pointerId: 1 });

    expect(onCommit).toHaveBeenCalledWith(
      expect.objectContaining({
        keypoints: expect.objectContaining({
          points: [
            { x: 30, y: 40 },
            { x: 25, y: 40 },
          ],
        }),
      }),
      detection,
    );
  });

  it("deletes a clicked vertex and inserts one where an edge is clicked when the host opts in", () => {
    const square = {
      id: "square",
      polygon: {
        points: [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
          { x: 100, y: 100 },
          { x: 0, y: 100 },
        ],
      },
    };
    const click = (
      engine: ReturnType<typeof createAnnotationEditingEngine>,
      detection: Detection,
      point: Point,
      to = point,
    ) => {
      const handle = pickAnnotationHandle(engine.getHandles(detection), point);
      if (!handle) return undefined;
      engine.beginHandleDrag(detection, handle, {
        point,
        timestamp: 0,
        pointerId: 1,
        mediaDimensions: { width: 200, height: 200 },
      });
      engine.pointerMove({ point: to, timestamp: 16, pointerId: 1 });
      engine.pointerUp({ point: to, timestamp: 32, pointerId: 1 });
      return handle;
    };

    // By default a click changes nothing, and an edge takes a press only at
    // its midpoint handle.
    const defaultCommit = vi.fn();
    const defaults = createAnnotationEditingEngine({ onCommit: defaultCommit });
    expect(click(defaults, square, { x: 101, y: 1 })?.id).toBe("vertex-1");
    expect(click(defaults, square, { x: 50, y: 1 })?.id).toBe("add-0");
    expect(click(defaults, square, { x: 25, y: 1 })).toBeUndefined();
    expect(defaultCommit).not.toHaveBeenCalled();

    const onCommit = vi.fn();
    const engine = createAnnotationEditingEngine({
      onCommit,
      vertexClick: "delete",
      vertexInsertion: "edge",
    });

    // A click inside a vertex's hit area deletes that vertex.
    expect(click(engine, square, { x: 101, y: 1 })?.id).toBe("vertex-1");
    expect(onCommit).toHaveBeenLastCalledWith(
      {
        ...square,
        polygon: {
          points: [
            { x: 0, y: 0 },
            { x: 100, y: 100 },
            { x: 0, y: 100 },
          ],
        },
      },
      square,
    );
    expect(engine.getState().kind).toBe(AnnotationGestureStateKind.Idle);

    // A click a quarter of the way along an edge, just off it, inserts a
    // vertex at the closest point on that edge.
    expect(click(engine, square, { x: 25, y: 2 })?.id).toBe("add-0");
    expect(onCommit).toHaveBeenLastCalledWith(
      {
        ...square,
        polygon: {
          points: [
            { x: 0, y: 0 },
            { x: 25, y: 0 },
            { x: 100, y: 0 },
            { x: 100, y: 100 },
            { x: 0, y: 100 },
          ],
        },
      },
      square,
    );
    // So does a click on the midpoint handle.
    expect(click(engine, square, { x: 52, y: 101 })?.id).toBe("add-2");
    expect(onCommit.mock.lastCall?.[0].polygon.points[3]).toEqual({
      x: 52,
      y: 100,
    });

    // Drags keep their meaning: a vertex moves and an edge press inserts a
    // vertex that follows the pointer.
    click(engine, square, { x: 1, y: 99 }, { x: 10, y: 120 });
    expect(onCommit.mock.lastCall?.[0].polygon.points[3]).toEqual({
      x: 10,
      y: 120,
    });
    click(engine, square, { x: 99, y: 25 }, { x: 130, y: 25 });
    expect(onCommit.mock.lastCall?.[0].polygon.points).toEqual([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 130, y: 25 },
      { x: 100, y: 100 },
      { x: 0, y: 100 },
    ]);

    // A nudge shorter than the click distance moves the vertex too, as in
    // other annotation tools, instead of deleting it as a click would.
    onCommit.mockClear();
    const nudged = { ...square, id: "nudged" };
    expect(
      click(engine, nudged, { x: 100, y: 100 }, { x: 103, y: 100 })?.id,
    ).toBe("vertex-2");
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit.mock.lastCall?.[0].polygon.points).toEqual([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 103, y: 100 },
      { x: 0, y: 100 },
    ]);

    // The band is a few screen pixels wide at any zoom; inside it, the body
    // still moves.
    expect(click(engine, square, { x: 25, y: 8 })).toBeUndefined();

    // A triangle keeps its last three vertices, as with deleteVertex().
    onCommit.mockClear();
    const triangle = {
      id: "triangle",
      polygon: { points: square.polygon.points.slice(0, 3) },
    };
    expect(click(engine, triangle, { x: 100, y: 100 })?.id).toBe("vertex-2");
    expect(onCommit).not.toHaveBeenCalled();
    const polyline = {
      id: "polyline",
      polyline: { points: square.polygon.points.slice(0, 2) },
    };
    expect(click(engine, polyline, { x: 0, y: 0 })?.id).toBe("vertex-0");
    expect(onCommit).not.toHaveBeenCalled();

    // Keypoints are not vertices.
    const skeleton = {
      id: "skeleton",
      keypoints: { edges: [[0, 1]] as const, points: square.polygon.points },
    };
    expect(click(engine, skeleton, { x: 0, y: 0 })?.kind).toBe(
      AnnotationHandleKind.Keypoint,
    );
    expect(onCommit).not.toHaveBeenCalled();

    // While a creation tool is set, edges take no press and a midpoint click
    // inserts nothing. A vertex takes its press ahead of the tool, so a click
    // there places no point and deletes the vertex, and a drag moves it.
    engine.setCreationTool({
      geometry: AnnotationGeometryKind.Polygon,
      createDetection: (points) => ({
        polygon: { points: points as Point[] },
      }),
    });
    expect(click(engine, square, { x: 50, y: 1 })?.id).toBe("add-0");
    expect(click(engine, square, { x: 25, y: 1 })).toBeUndefined();
    expect(onCommit).not.toHaveBeenCalled();
    expect(click(engine, square, { x: 101, y: 1 })?.id).toBe("vertex-1");
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenLastCalledWith(
      {
        ...square,
        polygon: {
          points: [
            { x: 0, y: 0 },
            { x: 100, y: 100 },
            { x: 0, y: 100 },
          ],
        },
      },
      square,
    );
    expect(engine.getState().kind).toBe(AnnotationGestureStateKind.Idle);
    expect(engine.hasCreationTool()).toBe(true);
    click(engine, square, { x: 100, y: 100 }, { x: 102, y: 101 });
    expect(onCommit).toHaveBeenCalledTimes(2);
    expect(onCommit.mock.lastCall?.[0].polygon.points).toEqual([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 102, y: 101 },
      { x: 0, y: 100 },
    ]);
  });

  it("widens the edge insertion band to the host's edgeHitWidth", () => {
    const square = {
      id: "square",
      polygon: {
        points: [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
          { x: 100, y: 100 },
          { x: 0, y: 100 },
        ],
      },
    };
    const at = (
      options: Parameters<typeof createAnnotationEditingEngine>[0],
      point: Point,
      scale = 1,
    ) =>
      pickAnnotationHandle(
        createAnnotationEditingEngine(options).getHandles(square, scale),
        point,
      )?.id;
    // The default band is 6 px: 4.5 px off the edge misses it.
    expect(at({ vertexInsertion: "edge" }, { x: 25, y: 4.5 })).toBeUndefined();
    // A 10 px band takes it, and still misses 6 px off.
    const wide = { vertexInsertion: "edge" as const, edgeHitWidth: 10 };
    expect(at(wide, { x: 25, y: 4.5 })).toBe("add-0");
    expect(at(wide, { x: 25, y: 6 })).toBeUndefined();
    // It is measured on screen: at 200% zoom, 4.5 screen px is 2.25 media px.
    expect(at(wide, { x: 25, y: 2.25 }, 2)).toBe("add-0");
    expect(at(wide, { x: 25, y: 3 }, 2)).toBeUndefined();
    // Midpoint insertion ignores it.
    expect(at({ edgeHitWidth: 10 }, { x: 25, y: 4.5 })).toBeUndefined();
  });

  it("inserts on an edge click with a creation tool set when the host keeps edge insertion", () => {
    const square = {
      id: "square",
      polygon: {
        points: [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
          { x: 100, y: 100 },
          { x: 0, y: 100 },
        ],
      },
    };
    const input = (point: Point, timestamp: number) => ({
      point,
      timestamp,
      pointerId: 1,
      mediaDimensions: { width: 200, height: 200 },
    });
    const click = (
      engine: ReturnType<typeof createAnnotationEditingEngine>,
      point: Point,
      to = point,
    ) => {
      const handle = pickAnnotationHandle(engine.getHandles(square), point);
      if (!handle) return undefined;
      engine.beginHandleDrag(square, handle, input(point, 0));
      engine.pointerMove(input(to, 16));
      engine.pointerUp(input(to, 32));
      return handle;
    };
    const polygonTool = {
      geometry: AnnotationGeometryKind.Polygon,
      createDetection: (points: Rect | readonly Point[]) => ({
        polygon: { points: points as Point[] },
      }),
    };
    const onCommit = vi.fn();
    const engine = createAnnotationEditingEngine({
      onCommit,
      vertexClick: "delete",
      vertexInsertion: "edge",
      edgeInsertionWithCreationTool: true,
    });
    engine.setCreationTool(polygonTool);

    // A click a quarter of the way along the top edge inserts a vertex there.
    expect(click(engine, { x: 25, y: 2 })?.id).toBe("add-0");
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit.mock.lastCall?.[0].polygon.points).toEqual([
      { x: 0, y: 0 },
      { x: 25, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 0, y: 100 },
    ]);
    // A drag from an edge inserts a vertex under the pointer.
    click(engine, { x: 99, y: 25 }, { x: 130, y: 25 });
    expect(onCommit.mock.lastCall?.[0].polygon.points[2]).toEqual({
      x: 130,
      y: 25,
    });
    // A vertex click still deletes, and the tool stays set.
    expect(click(engine, { x: 101, y: 1 })?.id).toBe("vertex-1");
    expect(onCommit).toHaveBeenCalledTimes(3);
    expect(engine.hasCreationTool()).toBe(true);

    // While a path is being drawn, no insertion handle takes a press, the
    // midpoints included, so the next point never inserts into the selected
    // annotation and the path survives.
    const midpoint = pickAnnotationHandle(engine.getHandles(square), {
      x: 50,
      y: 1,
    })!;
    expect(midpoint.kind).toBe(AnnotationHandleKind.AddVertex);
    onCommit.mockClear();
    engine.pointerDown(input({ x: 150, y: 150 }, 100));
    engine.pointerUp(input({ x: 150, y: 150 }, 110));
    expect(engine.getState().kind).toBe(AnnotationGestureStateKind.Creating);
    expect(
      pickAnnotationHandle(engine.getHandles(square), { x: 25, y: 2 }),
    ).toBeUndefined();
    expect(
      pickAnnotationHandle(engine.getHandles(square), { x: 50, y: 1 }),
    ).toBeUndefined();
    // A host holding an insertion handle from before cannot interrupt it.
    engine.beginHandleDrag(square, midpoint, input({ x: 50, y: 1 }, 120));
    engine.pointerUp(input({ x: 50, y: 1 }, 130));
    expect(onCommit).not.toHaveBeenCalled();
    expect(engine.getState().kind).toBe(AnnotationGestureStateKind.Creating);
    // A vertex still takes its press during the path, as without the option.
    expect(
      pickAnnotationHandle(engine.getHandles(square), { x: 0, y: 100 })?.kind,
    ).toBe(AnnotationHandleKind.Vertex);
  });

  it("moves every handle with the first pixel of movement but keeps a whole shape still", () => {
    const onCommit = vi.fn();
    const engine = createAnnotationEditingEngine({ onCommit });
    const detection = {
      id: "skeleton-1",
      keypoints: {
        edges: [[0, 1]] as const,
        points: [
          { x: 15, y: 20 },
          { x: 25, y: 40 },
        ],
      },
      rect: { x: 20, y: 30, width: 10, height: 20 },
    };
    const handles = getAnnotationHandles(detection);
    const keypointHandle = handles.find((handle) => handle.id === "kp-0")!;
    const boxHandle = handles.find(
      (handle) => handle.kind === AnnotationHandleKind.Resize,
    )!;

    // Placing a point precisely takes one-pixel nudges: the point lands under
    // the pointer as soon as it moves, and the release commits it.
    engine.beginHandleDrag(detection, keypointHandle, {
      point: { x: 15, y: 20 },
      timestamp: 0,
      pointerId: 1,
    });
    engine.pointerMove({
      point: { x: 16, y: 20 },
      timestamp: 16,
      pointerId: 1,
    });
    expect(engine.getState().preview?.keypoints?.points[0]).toEqual({
      x: 16,
      y: 20,
    });
    engine.pointerUp({ point: { x: 16, y: 20 }, timestamp: 32, pointerId: 1 });
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit.mock.calls[0]![0].keypoints.points[0]).toEqual({
      x: 16,
      y: 20,
    });

    // A polygon vertex is placed the same way.
    const polygon = {
      id: "polygon-1",
      polygon: {
        points: [
          { x: 0, y: 0 },
          { x: 50, y: 0 },
          { x: 50, y: 50 },
        ],
      },
    };
    const vertexHandle = getAnnotationHandles(polygon).find(
      (handle) => handle.id === "vertex-1",
    )!;
    engine.beginHandleDrag(polygon, vertexHandle, {
      point: { x: 50, y: 0 },
      timestamp: 50,
      pointerId: 1,
    });
    engine.pointerMove({ point: { x: 51, y: 0 }, timestamp: 66, pointerId: 1 });
    expect(engine.getState().preview?.polygon?.points[1]).toEqual({
      x: 51,
      y: 0,
    });
    engine.pointerUp({ point: { x: 51, y: 0 }, timestamp: 82, pointerId: 1 });
    expect(onCommit).toHaveBeenCalledTimes(2);
    expect(onCommit.mock.calls[1]![0].polygon.points[1]).toEqual({
      x: 51,
      y: 0,
    });

    // So is a box side or corner.
    engine.beginHandleDrag(detection, boxHandle, {
      point: boxHandle.point,
      timestamp: 100,
      pointerId: 1,
    });
    const nudge = { x: boxHandle.point.x + 1, y: boxHandle.point.y };
    engine.pointerMove({ point: nudge, timestamp: 116, pointerId: 1 });
    expect(engine.getState().preview).not.toBeNull();
    engine.pointerUp({ point: nudge, timestamp: 132, pointerId: 1 });
    expect(onCommit).toHaveBeenCalledTimes(3);
    expect(onCommit.mock.calls[2]![0].rect).not.toEqual(detection.rect);

    // And a rotation handle turns the box as soon as it moves.
    const orientedBox = {
      id: "oriented-1",
      orientedBox: createOrientedBoxGeometry(
        { x: 100, y: 100, width: 80, height: 40 },
        0,
      ),
    };
    const rotate = engine
      .getHandles(orientedBox)
      .find((handle) => handle.kind === AnnotationHandleKind.Rotate)!;
    engine.beginHandleDrag(orientedBox, rotate, {
      point: rotate.point,
      timestamp: 150,
      pointerId: 1,
    });
    const turn = { x: rotate.point.x + 1, y: rotate.point.y };
    engine.pointerMove({ point: turn, timestamp: 166, pointerId: 1 });
    expect(engine.getState().preview?.orientedBox).toBeDefined();
    expect(engine.getState().preview?.orientedBox).not.toEqual(
      orientedBox.orientedBox,
    );
    engine.pointerUp({ point: turn, timestamp: 182, pointerId: 1 });
    expect(onCommit).toHaveBeenCalledTimes(4);

    // An edge midpoint inserts its vertex under the pointer after one pixel.
    const midpoint = getAnnotationHandles(polygon).find(
      (handle) => handle.kind === AnnotationHandleKind.AddVertex,
    )!;
    const below = { x: midpoint.point.x, y: midpoint.point.y + 1 };
    engine.beginHandleDrag(polygon, midpoint, {
      point: midpoint.point,
      timestamp: 190,
      pointerId: 1,
    });
    engine.pointerMove({ point: below, timestamp: 192, pointerId: 1 });
    expect(engine.getState().preview?.polygon?.points).toContainEqual(below);
    engine.pointerUp({ point: below, timestamp: 194, pointerId: 1 });
    expect(onCommit).toHaveBeenCalledTimes(5);
    expect(onCommit.mock.calls[4]![0].polygon.points).toContainEqual(below);

    // A whole shape waits for the move threshold, so a click that wobbles a
    // pixel never moves it.
    const pick = {
      detection: polygon,
      detectionIndex: 0,
      frame: { detections: [polygon], mediaTime: 0 },
      mediaTime: 0,
      point: { x: 30, y: 10 },
      target: DetectionPickTarget.Polygon,
    };
    engine.pointerDown(
      { point: pick.point, timestamp: 200, pointerId: 1 },
      pick,
    );
    engine.pointerMove({
      point: { x: 31, y: 10 },
      timestamp: 216,
      pointerId: 1,
    });
    expect(engine.getState().preview).toBeNull();
    engine.pointerUp({ point: { x: 31, y: 10 }, timestamp: 232, pointerId: 1 });
    expect(onCommit).toHaveBeenCalledTimes(5);
  });

  it("keeps a still press on a handle a click when the pointer is projected again", () => {
    const onCommit = vi.fn();
    const engine = createAnnotationEditingEngine({
      onCommit,
      viewportScale: () => 0.75,
    });
    const box = {
      id: "box-1",
      rect: { x: 120, y: 120, width: 100, height: 80 },
    };
    const east = getAnnotationHandles(box, 0.75).find(
      (handle) => handle.id === "e",
    )!;
    // A viewport transform applied again with the same values projects the
    // still pointer back a rounding error away from where it pressed.
    engine.beginHandleDrag(box, east, {
      point: { x: 173.33333333333331, y: 120 },
      timestamp: 0,
      pointerId: 1,
    });
    engine.pointerMove({
      point: { x: 173.33333333333334, y: 120 },
      timestamp: 16,
      pointerId: 1,
    });
    expect(engine.getState().preview).toBeNull();
    engine.pointerUp({
      point: { x: 173.33333333333334, y: 120 },
      timestamp: 32,
      pointerId: 1,
    });
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("moves a whole skeleton without changing its shape", () => {
    const onCommit = vi.fn();
    const engine = createAnnotationEditingEngine({ onCommit });
    const detection = {
      id: "skeleton-1",
      keypoints: {
        edges: [[0, 1]] as const,
        points: [
          { x: 15, y: 20 },
          { x: 25, y: 40 },
        ],
      },
      rect: { x: 20, y: 30, width: 10, height: 20 },
    };
    const pick = {
      detection,
      detectionIndex: 0,
      frame: { detections: [detection], mediaTime: 0 },
      mediaTime: 0,
      point: { x: 20, y: 30 },
      target: DetectionPickTarget.Box,
    };

    engine.pointerDown({ point: pick.point, timestamp: 0 }, pick);
    engine.pointerMove({ point: { x: 30, y: 35 }, timestamp: 16 });
    engine.pointerUp({ point: { x: 30, y: 35 }, timestamp: 32 });

    expect(onCommit).toHaveBeenCalledWith(
      expect.objectContaining({
        keypoints: {
          edges: [[0, 1]],
          points: [
            { x: 25, y: 25 },
            { x: 35, y: 45 },
          ],
        },
        rect: { x: 30, y: 35, width: 10, height: 20 },
      }),
      detection,
    );
  });

  it("does not move a mask by changing only its ancillary bounds", () => {
    const onCommit = vi.fn();
    const engine = createAnnotationEditingEngine({ onCommit });
    const detection = {
      id: "mask-1",
      mask: {
        counts: "04",
        encoding: DetectionMaskEncoding.CompressedRle,
        height: 80,
        width: 120,
      },
      rect: { height: 20, width: 10, x: 20, y: 30 },
    };
    const pick = {
      detection,
      detectionIndex: 0,
      frame: { detections: [detection], mediaTime: 0 },
      mediaTime: 0,
      point: { x: 20, y: 30 },
      target: DetectionPickTarget.Mask,
    };

    engine.pointerDown({ point: pick.point, timestamp: 0 }, pick);
    engine.pointerMove({ point: { x: 40, y: 50 }, timestamp: 16 });
    engine.pointerUp({ point: { x: 40, y: 50 }, timestamp: 32 });

    expect(engine.getState().kind).toBe("idle");
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("publishes renderer subscriptions without taking ownership of persistence", () => {
    const engine = createAnnotationEditingEngine();
    const states = vi.fn();
    const translations = vi.fn();
    const unsubscribeState = engine.subscribe(states);
    const unsubscribeTranslation = engine.subscribeFastTranslate(translations);
    const detection = {
      id: "box-1",
      rect: { x: 10, y: 10, width: 4, height: 4 },
    };
    const pick = {
      detection,
      detectionIndex: 0,
      frame: { detections: [detection], mediaTime: 0 },
      mediaTime: 0,
      point: { x: 10, y: 10 },
      target: DetectionPickTarget.Box,
    };

    engine.pointerDown({ point: { x: 10, y: 10 }, timestamp: 0 }, pick);
    engine.pointerMove({ point: { x: 20, y: 10 }, timestamp: 16 });

    expect(translations).toHaveBeenCalledWith("box-1", 10, 0);
    expect(states).toHaveBeenCalledWith(
      expect.objectContaining({
        preview: expect.objectContaining({ id: "box-1" }),
      }),
    );

    unsubscribeState();
    unsubscribeTranslation();
    engine.pointerMove({ point: { x: 30, y: 10 }, timestamp: 32 });
    expect(translations).toHaveBeenCalledTimes(1);
  });

  it("supports freehand creation as one previewed, pointer-captured gesture", () => {
    const onCommit = vi.fn();
    const capturePointer = vi.fn();
    const releasePointer = vi.fn();
    const engine = createAnnotationEditingEngine({
      capturePointer,
      onCommit,
      releasePointer,
    });
    engine.setCreationTool({
      geometry: AnnotationGeometryKind.Mask,
      createDetection: (points) => ({
        id: "stroke-1",
        polyline: { points: points as never },
      }),
      mode: "freehand",
    });

    engine.pointerDown({ point: { x: 1, y: 2 }, timestamp: 0, pointerId: 4 });
    engine.pointerMove({ point: { x: 3, y: 4 }, timestamp: 10, pointerId: 4 });
    engine.pointerUp({ point: { x: 5, y: 6 }, timestamp: 20, pointerId: 4 });

    expect(capturePointer).toHaveBeenCalledWith(4);
    expect(releasePointer).toHaveBeenCalledWith(4);
    expect(onCommit).toHaveBeenCalledWith(
      expect.objectContaining({
        polyline: {
          points: [
            { x: 1, y: 2 },
            { x: 3, y: 4 },
            { x: 5, y: 6 },
          ],
        },
      }),
      null,
    );
  });
});
