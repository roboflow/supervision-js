import {
  AnnotationHandleKind,
  type AnnotationHandleDefinition,
  type AnnotationHandleOptions,
  type AnnotationRotationHandleOptions,
} from "#types/editing";
import {
  type Detection,
  KeypointVisibility,
  type OrientedBoxGeometry,
  type Point,
  type Rect,
} from "#types/detections";
import { distanceToSegment } from "#utils/geometry";

import {
  createOrientedBoxGeometry,
  getOrientedRectangleGeometry,
} from "#utils/oriented-rectangle";

const HANDLE_RADIUS = 6;
const ADD_HANDLE_RADIUS = 3.6;
const HANDLE_HIT_SIZE = 16;
/** Screen-pixel width of the strip along each box side that resizes it. */
const SIDE_HIT_WIDTH = 6;

export function getAnnotationHandles(
  detection: Detection,
  viewportScale = 1,
  options: AnnotationHandleOptions = {},
): readonly AnnotationHandleDefinition[] {
  if (detection.locked || detection.mask) return [];
  const radius = HANDLE_RADIUS / viewportScale;
  const hitSize = HANDLE_HIT_SIZE / viewportScale;
  const sideHitWidth = SIDE_HIT_WIDTH / viewportScale;

  const edgeHitWidth =
    options.vertexInsertion === "edge"
      ? (options.edgeHitWidth ?? SIDE_HIT_WIDTH) / viewportScale
      : undefined;
  if (detection.polygon)
    return getPathHandles(
      detection.polygon.points,
      true,
      radius,
      hitSize,
      edgeHitWidth,
    );
  if (detection.polyline)
    return getPathHandles(
      detection.polyline.points,
      false,
      radius,
      hitSize,
      edgeHitWidth,
    );
  if (detection.keypoints) {
    const keypointHandles = detection.keypoints.points.flatMap(
      (point, geometryIndex) =>
        detection.keypoints?.visibility?.[geometryIndex] ===
        KeypointVisibility.NotLabeled
          ? []
          : [
              {
                cursor: "pointer",
                geometryIndex,
                hitSize,
                id: `kp-${geometryIndex}`,
                kind: AnnotationHandleKind.Keypoint,
                point,
                radius,
              },
            ],
    );
    if (!detection.rect) return keypointHandles;

    // The skeleton's box resizes like any box; keypoints come last so a point
    // sitting on the box edge still wins the hit test.
    return [
      ...getBoxHandles(detection.rect, radius, hitSize, sideHitWidth),
      ...keypointHandles,
    ];
  }
  if (detection.orientedBox && !detection.rect) {
    const rectangle = getOrientedRectangleGeometry(detection.orientedBox);
    if (rectangle) {
      const placement =
        typeof options.rotationHandle === "function"
          ? options.rotationHandle(detection)
          : options.rotationHandle;
      return getOrientedBoxHandles(rectangle, viewportScale, placement);
    }
  }
  if (detection.rect)
    return getBoxHandles(detection.rect, radius, hitSize, sideHitWidth);
  return [];
}

export function pickAnnotationHandle(
  handles: readonly AnnotationHandleDefinition[],
  point: Point,
) {
  let picked: AnnotationHandleDefinition | undefined;
  let pickedDistance = Number.POSITIVE_INFINITY;
  for (const handle of handles) {
    const dx = Math.abs(point.x - handle.point.x);
    const dy = Math.abs(point.y - handle.point.y);
    if (dx > handle.hitSize / 2 || dy > handle.hitSize / 2) continue;
    if (
      handle.kind === AnnotationHandleKind.Rotate &&
      Math.hypot(dx, dy) > handle.hitSize / 2
    )
      continue;
    // Clustered handles (face keypoints, a tiny box's corners) share hit
    // areas; the nearest one is what the pointer is on. Later handles draw on
    // top, so they win exact ties.
    const distance = Math.hypot(dx, dy);
    if (distance <= pickedDistance) {
      picked = handle;
      pickedDistance = distance;
    }
  }
  if (picked) return picked;
  // A box side resizes from anywhere along it, not only from its midpoint.
  for (const handle of handles) {
    if (!handle.span) continue;
    const distance = distanceToSegment(point, handle.span.from, handle.span.to);
    if (distance > handle.span.hitWidth / 2) continue;
    if (distance <= pickedDistance) {
      picked = handle;
      pickedDistance = distance;
    }
  }
  return picked;
}

export function applyAnnotationHandleDrag(
  detection: Detection,
  handle: AnnotationHandleDefinition,
  point: Point,
  mediaDimensions?: Pick<Rect, "width" | "height">,
  startPoint?: Point,
): Detection {
  return dragAnnotationHandle(
    detection,
    handle,
    point,
    mediaDimensions,
    startPoint,
  ).detection;
}

/** A handle drag's result: the edited detection and the point it placed. */
export interface AnnotationHandleDrag {
  readonly detection: Detection;
  /**
   * Media-space point the handle placed in `detection`: the dragged vertex,
   * inserted vertex, keypoint or box corner, or the moved side's point nearest
   * the pointer. Null for a rotation and for a drag that changes nothing.
   */
  readonly point: Point | null;
}

/**
 * `applyAnnotationHandleDrag()`, with the point the drag placed, worked out by
 * the same steps so the two cannot disagree.
 */
export function dragAnnotationHandle(
  detection: Detection,
  handle: AnnotationHandleDefinition,
  point: Point,
  mediaDimensions?: Pick<Rect, "width" | "height">,
  startPoint?: Point,
  /** Resize an axis-aligned box about its center: each dragged edge's opposite edge mirrors it. */
  fromCenter = false,
): AnnotationHandleDrag {
  if (detection.orientedBox && handle.id.startsWith("obb-")) {
    const rectangle = getOrientedRectangleGeometry(detection.orientedBox);
    if (!rectangle) return { detection, point: null };
    if (handle.kind === AnnotationHandleKind.Rotate) {
      const start = startPoint ?? handle.point;
      if (Math.hypot(point.x - rectangle.x, point.y - rectangle.y) < 1e-9)
        return { detection, point: null };
      const delta =
        Math.atan2(point.y - rectangle.y, point.x - rectangle.x) -
        Math.atan2(start.y - rectangle.y, start.x - rectangle.x);
      return {
        detection: {
          ...detection,
          orientedBox: createOrientedBoxGeometry(
            rectangle,
            rectangle.rotation + delta,
          ),
        },
        point: null,
      };
    }
    if (handle.kind === AnnotationHandleKind.Resize) {
      const cos = Math.cos(rectangle.rotation);
      const sin = Math.sin(rectangle.rotation);
      const dx = point.x - rectangle.x;
      const dy = point.y - rectangle.y;
      const px = dx * cos + dy * sin;
      const py = -dx * sin + dy * cos;
      const local = resizeRect(
        { x: 0, y: 0, width: rectangle.width, height: rectangle.height },
        handle.id.slice(4),
        { x: px, y: py },
        undefined,
        1,
      );
      const project = ({ x, y }: Point): Point => ({
        x: rectangle.x + x * cos - y * sin,
        y: rectangle.y + x * sin + y * cos,
      });
      return {
        detection: {
          ...detection,
          orientedBox: createOrientedBoxGeometry(
            {
              ...project(local.rect),
              width: local.rect.width,
              height: local.rect.height,
            },
            rectangle.rotation,
          ),
        },
        point: project(local.point),
      };
    }
  }
  if (detection.rect && handle.kind === AnnotationHandleKind.Resize) {
    const { rect, point: placed } = fromCenter
      ? resizeRectFromCenter(detection.rect, handle.id, point, mediaDimensions)
      : resizeRect(detection.rect, handle.id, point, mediaDimensions);
    const boxRelative = detection.keypoints?.boxRelative;
    if (!detection.keypoints || !boxRelative?.some(Boolean)) {
      return { detection: { ...detection, rect }, point: placed };
    }
    // Box-relative keypoints (unplaced template points) follow the rect;
    // points the user positioned keep their coordinates.
    const from = detection.rect;
    const scaleX = from.width > 0 ? rect.width / from.width : 1;
    const scaleY = from.height > 0 ? rect.height / from.height : 1;
    return {
      detection: {
        ...detection,
        keypoints: {
          ...detection.keypoints,
          points: detection.keypoints.points.map((keypoint, index) =>
            boxRelative[index]
              ? {
                  x: rect.x + (keypoint.x - from.x) * scaleX,
                  y: rect.y + (keypoint.y - from.y) * scaleY,
                }
              : keypoint,
          ),
        },
        rect,
      },
      point: placed,
    };
  }

  const polygonPoint =
    detection.polygon && mediaDimensions
      ? {
          x: Math.max(0, Math.min(point.x, mediaDimensions.width)),
          y: Math.max(0, Math.min(point.y, mediaDimensions.height)),
        }
      : point;

  if (
    handle.kind === AnnotationHandleKind.AddVertex &&
    handle.edgeIndex !== undefined
  ) {
    const key = detection.polygon ? "polygon" : "polyline";
    const geometry = detection[key];
    if (!geometry) return { detection, point: null };
    const points = [...geometry.points];
    points.splice(handle.edgeIndex + 1, 0, polygonPoint);
    return {
      detection: { ...detection, [key]: { points } },
      point: polygonPoint,
    };
  }

  if (handle.geometryIndex === undefined) return { detection, point: null };
  if (detection.polygon)
    return {
      detection: replacePathPoint(
        detection,
        "polygon",
        handle.geometryIndex,
        polygonPoint,
      ),
      point: polygonPoint,
    };
  if (detection.polyline)
    return {
      detection: replacePathPoint(
        detection,
        "polyline",
        handle.geometryIndex,
        point,
      ),
      point,
    };
  if (detection.keypoints) {
    const points = [...detection.keypoints.points];
    points[handle.geometryIndex] = point;
    // A positioned point no longer follows the box.
    const boxRelative = detection.keypoints.boxRelative?.map(
      (relative, index) => relative && index !== handle.geometryIndex,
    );
    return {
      detection: {
        ...detection,
        keypoints: {
          ...detection.keypoints,
          points,
          ...(boxRelative ? { boxRelative } : {}),
        },
      },
      point,
    };
  }
  return { detection, point: null };
}

export function deleteAnnotationVertex(
  detection: Detection,
  vertexIndex: number,
): Detection | null {
  const geometry = detection.polygon ?? detection.polyline;
  const minimum = detection.polygon ? 3 : 2;
  if (!geometry || geometry.points.length <= minimum) return null;
  const points = geometry.points.filter((_, index) => index !== vertexIndex);
  return detection.polygon
    ? { ...detection, polygon: { points } }
    : { ...detection, polyline: { points } };
}

/** Inserts a vertex into a path edge at the edge's closest point to `point`. */
export function insertAnnotationVertex(
  detection: Detection,
  edgeIndex: number,
  point: Point,
): Detection | null {
  const key = detection.polygon ? "polygon" : "polyline";
  const points = detection[key]?.points;
  const from = points?.[edgeIndex];
  const to = points?.[(edgeIndex + 1) % points.length];
  if (!points || !from || !to) return null;
  const next = [...points];
  next.splice(edgeIndex + 1, 0, closestPointOnSegment(point, from, to));
  return { ...detection, [key]: { points: next } };
}

export function offsetDetection(
  detection: Detection,
  dx: number,
  dy: number,
): Detection {
  const offsetPoint = ({ x, y }: Point) => ({ x: x + dx, y: y + dy });
  return {
    ...detection,
    ...(detection.rect
      ? {
          rect: {
            ...detection.rect,
            x: detection.rect.x + dx,
            y: detection.rect.y + dy,
          },
        }
      : {}),
    ...(detection.polygon
      ? { polygon: { points: detection.polygon.points.map(offsetPoint) } }
      : {}),
    ...(detection.orientedBox
      ? {
          orientedBox: {
            points: detection.orientedBox.points.map(
              offsetPoint,
            ) as unknown as OrientedBoxGeometry["points"],
          },
        }
      : {}),
    ...(detection.polyline
      ? { polyline: { points: detection.polyline.points.map(offsetPoint) } }
      : {}),
    ...(detection.keypoints
      ? {
          keypoints: {
            ...detection.keypoints,
            points: detection.keypoints.points.map(offsetPoint),
          },
        }
      : {}),
    ...(detection.heatmap
      ? {
          heatmap: {
            ...detection.heatmap,
            bounds: {
              ...detection.heatmap.bounds,
              x: detection.heatmap.bounds.x + dx,
              y: detection.heatmap.bounds.y + dy,
            },
          },
        }
      : {}),
  };
}

/** Without `sideHitWidth`, as for oriented boxes, the sides resize from their midpoints only. */
function getBoxHandles(
  rect: Rect,
  radius: number,
  hitSize: number,
  sideHitWidth?: number,
): AnnotationHandleDefinition[] {
  const left = rect.x - rect.width / 2;
  const right = rect.x + rect.width / 2;
  const top = rect.y - rect.height / 2;
  const bottom = rect.y + rect.height / 2;
  const topLeft = { x: left, y: top };
  const topRight = { x: right, y: top };
  const bottomRight = { x: right, y: bottom };
  const bottomLeft = { x: left, y: bottom };
  const definitions: readonly [string, Point, string, [Point, Point]?][] = [
    ["nw", topLeft, "nwse-resize"],
    ["n", { x: rect.x, y: top }, "ns-resize", [topLeft, topRight]],
    ["ne", topRight, "nesw-resize"],
    ["e", { x: right, y: rect.y }, "ew-resize", [topRight, bottomRight]],
    ["se", bottomRight, "nwse-resize"],
    ["s", { x: rect.x, y: bottom }, "ns-resize", [bottomLeft, bottomRight]],
    ["sw", bottomLeft, "nesw-resize"],
    ["w", { x: left, y: rect.y }, "ew-resize", [topLeft, bottomLeft]],
  ];
  return definitions.map(([id, point, cursor, side]) => ({
    cursor,
    hitSize,
    id,
    kind: AnnotationHandleKind.Resize,
    point,
    radius,
    ...(side && sideHitWidth !== undefined
      ? { span: { from: side[0], to: side[1], hitWidth: sideHitWidth } }
      : {}),
  }));
}

/** With `edgeHitWidth`, each edge's insertion handle also takes presses along the edge. */
function getPathHandles(
  points: readonly Point[],
  closed: boolean,
  radius: number,
  hitSize: number,
  edgeHitWidth?: number,
) {
  const handles: AnnotationHandleDefinition[] = points.map(
    (point, geometryIndex) => ({
      cursor: "move",
      geometryIndex,
      hitSize,
      id: `vertex-${geometryIndex}`,
      kind: AnnotationHandleKind.Vertex,
      point,
      radius,
    }),
  );
  const edgeCount = closed ? points.length : Math.max(0, points.length - 1);
  for (let edgeIndex = 0; edgeIndex < edgeCount; edgeIndex += 1) {
    const from = points[edgeIndex]!;
    const to = points[(edgeIndex + 1) % points.length]!;
    handles.push({
      cursor: "copy",
      edgeIndex,
      hitSize,
      id: `add-${edgeIndex}`,
      kind: AnnotationHandleKind.AddVertex,
      point: { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 },
      radius: ADD_HANDLE_RADIUS / (HANDLE_RADIUS / radius),
      ...(edgeHitWidth !== undefined
        ? { span: { from, to, hitWidth: edgeHitWidth } }
        : {}),
    });
  }
  return handles;
}

/**
 * Moves the edges `handle` names to `point`, and returns the resized rect with
 * the point the handle now sits on.
 */
function resizeRect(
  rect: Rect,
  handle: string,
  point: Point,
  mediaDimensions?: Pick<Rect, "width" | "height">,
  minimumSize = 5,
): { readonly rect: Rect; readonly point: Point } {
  let left = rect.x - rect.width / 2;
  let right = rect.x + rect.width / 2;
  let top = rect.y - rect.height / 2;
  let bottom = rect.y + rect.height / 2;
  if (mediaDimensions) {
    left = Math.max(0, Math.min(left, mediaDimensions.width));
    right = Math.max(0, Math.min(right, mediaDimensions.width));
    top = Math.max(0, Math.min(top, mediaDimensions.height));
    bottom = Math.max(0, Math.min(bottom, mediaDimensions.height));
  }
  if (handle.includes("w"))
    left = resizeEdge(point.x, right, -1, mediaDimensions?.width, minimumSize);
  if (handle.includes("e"))
    right = resizeEdge(point.x, left, 1, mediaDimensions?.width, minimumSize);
  if (handle.includes("n"))
    top = resizeEdge(point.y, bottom, -1, mediaDimensions?.height, minimumSize);
  if (handle.includes("s"))
    bottom = resizeEdge(point.y, top, 1, mediaDimensions?.height, minimumSize);
  // On each axis the handle drags, it sits on the moved edge, even past the
  // fixed one. Along a side, it is the side's point nearest the pointer.
  const along = (value: number, from: number, to: number) =>
    Math.max(Math.min(from, to), Math.min(value, Math.max(from, to)));
  return {
    rect: {
      x: (left + right) / 2,
      y: (top + bottom) / 2,
      width: Math.abs(right - left),
      height: Math.abs(bottom - top),
    },
    point: {
      x: handle.includes("w")
        ? left
        : handle.includes("e")
          ? right
          : along(point.x, left, right),
      y: handle.includes("n")
        ? top
        : handle.includes("s")
          ? bottom
          : along(point.y, top, bottom),
    },
  };
}

/**
 * Moves the edges `handle` names to `point` and their opposite edges by as
 * much the other way, so the box keeps its center. Every edge is then bounded
 * by the media on its own: a box grown past an edge is cut there. The box
 * keeps `minimumSize`, and a drag across the center gives the same box. A box
 * wholly outside the media comes back inside it at that size.
 */
function resizeRectFromCenter(
  rect: Rect,
  handle: string,
  point: Point,
  mediaDimensions?: Pick<Rect, "width" | "height">,
  minimumSize = 5,
): { readonly rect: Rect; readonly point: Point } {
  const axis = (
    dragged: boolean,
    center: number,
    size: number,
    pointer: number,
    toward: -1 | 1,
    extent?: number,
  ) => {
    const bound = (value: number) =>
      extent === undefined ? value : Math.max(0, Math.min(value, extent));
    let from = bound(center - size / 2);
    let to = bound(center + size / 2);
    // A box wholly outside the media has nothing to keep on this axis: it gets
    // the minimum size, at the media's edge nearest to it.
    if (extent !== undefined && size > 0 && to <= from) {
      const kept = Math.min(minimumSize, extent);
      from = Math.min(from, extent - kept);
      to = from + kept;
    }
    // Along a side, the handle is the side's point nearest the pointer.
    const unchanged = {
      from,
      to,
      placed: Math.max(from, Math.min(pointer, to)),
    };
    if (!dragged) return unchanged;
    const half = Math.max(Math.abs(pointer - center), minimumSize / 2);
    const side = pointer === center ? toward : pointer < center ? -1 : 1;
    const resized = {
      from: bound(center - half),
      to: bound(center + half),
      placed: bound(center + side * half),
    };
    // A center outside the media can cut the whole axis away: keep it as it was.
    return resized.to > resized.from ? resized : unchanged;
  };
  const x = axis(
    handle.includes("w") || handle.includes("e"),
    rect.x,
    rect.width,
    point.x,
    handle.includes("w") ? -1 : 1,
    mediaDimensions?.width,
  );
  const y = axis(
    handle.includes("n") || handle.includes("s"),
    rect.y,
    rect.height,
    point.y,
    handle.includes("n") ? -1 : 1,
    mediaDimensions?.height,
  );
  return {
    rect: {
      x: (x.from + x.to) / 2,
      y: (y.from + y.to) / 2,
      width: x.to - x.from,
      height: y.to - y.from,
    },
    point: { x: x.placed, y: y.placed },
  };
}

function resizeEdge(
  point: number,
  anchor: number,
  initialDirection: -1 | 1,
  extent?: number,
  minimum = 5,
) {
  let direction = point === anchor ? initialDirection : point < anchor ? -1 : 1;
  if (extent !== undefined) {
    const available = direction === 1 ? extent - anchor : anchor;
    const opposite = direction === 1 ? anchor : extent - anchor;
    // Crossing cannot push the minimum-size box past the media edge. Use the
    // other side of the fixed anchor when it has more room.
    if (available < Math.min(minimum, extent) && opposite > available) {
      direction *= -1;
    }
    minimum = Math.min(minimum, direction === 1 ? extent - anchor : anchor);
  }
  const edge =
    direction === 1
      ? Math.max(point, anchor + minimum)
      : Math.min(point, anchor - minimum);
  return extent === undefined ? edge : Math.max(0, Math.min(edge, extent));
}

function replacePathPoint(
  detection: Detection,
  key: "polygon" | "polyline",
  index: number,
  point: Point,
) {
  const geometry = detection[key]!;
  const points = [...geometry.points];
  points[index] = point;
  return { ...detection, [key]: { points } };
}

function closestPointOnSegment(point: Point, from: Point, to: Point): Point {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return { x: from.x, y: from.y };
  const t = Math.max(
    0,
    Math.min(
      1,
      ((point.x - from.x) * dx + (point.y - from.y) * dy) / lengthSquared,
    ),
  );
  return { x: from.x + t * dx, y: from.y + t * dy };
}

/** Finds the closest path segment, useful for contextual vertex insertion. */
export function findClosestAnnotationSegment(
  points: readonly Point[],
  point: Point,
  closed: boolean,
) {
  const count = closed ? points.length : points.length - 1;
  let best: { index: number; distance: number } | undefined;
  for (let index = 0; index < count; index += 1) {
    const distance = distanceToSegment(
      point,
      points[index]!,
      points[(index + 1) % points.length]!,
    );
    if (!best || distance < best.distance) best = { index, distance };
  }
  return best;
}

function getOrientedBoxHandles(
  rectangle: Rect & { readonly rotation: number },
  scale: number,
  placement: AnnotationRotationHandleOptions = {},
): AnnotationHandleDefinition[] {
  const cos = Math.cos(rectangle.rotation);
  const sin = Math.sin(rectangle.rotation);
  const project = ({ x, y }: Point): Point => ({
    x: rectangle.x + x * cos - y * sin,
    y: rectangle.y + x * sin + y * cos,
  });
  const handles = getBoxHandles(
    { x: 0, y: 0, width: rectangle.width, height: rectangle.height },
    HANDLE_RADIUS / scale,
    HANDLE_HIT_SIZE / scale,
  ).map((handle) => ({
    ...handle,
    cursor: rotatedResizeCursor(handle.cursor, rectangle.rotation),
    id: `obb-${handle.id}`,
    point: project(handle.point),
  }));
  const edge = placement.edgeIndex ?? 0;
  const offset = (placement.offset ?? 24) / scale;
  if (!Number.isFinite(offset) || offset < 0) {
    throw new RangeError(
      "Rotation handle offset must be finite and nonnegative",
    );
  }
  const stemOffset = (placement.stemOffset ?? 0) / scale;
  if (!Number.isFinite(stemOffset) || stemOffset < 0 || stemOffset > offset) {
    throw new RangeError(
      "Rotation handle stem offset must be finite and between 0 and offset",
    );
  }
  const normals: readonly Point[] = [
    { x: 0, y: -1 },
    { x: 1, y: 0 },
    { x: 0, y: 1 },
    { x: -1, y: 0 },
  ];
  const normal = normals[edge]!;
  const local = {
    x: (normal.x * rectangle.width) / 2,
    y: (normal.y * rectangle.height) / 2,
  };
  const stemFrom = project({
    x: local.x + normal.x * stemOffset,
    y: local.y + normal.y * stemOffset,
  });
  return [
    ...handles,
    {
      id: "obb-rotate",
      kind: AnnotationHandleKind.Rotate,
      cursor: "grab",
      point: project({
        x: local.x + normal.x * offset,
        y: local.y + normal.y * offset,
      }),
      stemFrom,
      radius: 4 / scale,
      hitSize: 20 / scale,
    },
  ];
}

function rotatedResizeCursor(cursor: string, rotation: number): string {
  const cursors = ["ew-resize", "nwse-resize", "ns-resize", "nesw-resize"];
  const index = cursors.indexOf(cursor);
  return cursors[
    (((index + Math.round(rotation / (Math.PI / 4))) % 4) + 4) % 4
  ]!;
}
