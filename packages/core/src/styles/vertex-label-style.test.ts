import { describe, expect, it } from "vitest";
import { KeypointVisibility, type Detection } from "#types/detections";
import { LabelPlacement } from "#types/label-style";
import { BaseVertexLabelStyle } from "#styles/vertex-label-style";

const detection: Detection = {
  className: "person",
  id: "d1",
  keypoints: {
    edges: [
      [0, 1],
      [1, 2],
    ],
    points: [
      { x: 10, y: 20 },
      { x: 30, y: 40 },
      { x: 50, y: 60 },
    ],
  },
  rect: { height: 100, width: 60, x: 30, y: 40 },
};

const context = {
  detectionIndex: 0,
  frame: { detections: [detection], mediaTime: 0 },
  mediaTime: 0,
  viewportScale: 1,
};

describe("BaseVertexLabelStyle", () => {
  it("labels every keypoint with its index, centered on the point", () => {
    const instructions = new BaseVertexLabelStyle().resolve(detection, context);

    expect(instructions?.map(({ text }) => text)).toEqual(["0", "1", "2"]);
    expect(instructions?.[1]?.rect).toEqual({
      height: 0,
      width: 0,
      x: 30,
      y: 40,
    });
    expect(instructions?.[1]?.placement).toBe(LabelPlacement.Center);
    expect(instructions?.[1]?.background?.topCornersOnly).toBe(false);
  });

  it("uses skeleton vertex names and colors for the detection's class", () => {
    const style = new BaseVertexLabelStyle({
      definitions: {
        person: {
          edges: [],
          vertices: [
            { color: 0xff0000, id: 0, name: "nose" },
            { id: 1, name: "left_eye" },
          ],
        },
      },
    });
    const instructions = style.resolve(detection, context);

    expect(instructions?.map(({ text }) => text)).toEqual([
      "nose",
      "left_eye",
      "2",
    ]);
    expect(instructions?.[0]?.background?.color).toBe(0xff0000);
  });

  it("passes the keypoint to resolvers and skips null text", () => {
    const names = ["nose", null, "right_eye"];
    const style = new BaseVertexLabelStyle({
      background: (_detection, { keypointIndex }) => ({
        color: keypointIndex === 0 ? 0x00ff00 : 0x0000ff,
      }),
      text: (_detection, { keypointIndex }) => names[keypointIndex],
    });
    const instructions = style.resolve(detection, context);

    expect(instructions?.map(({ text }) => text)).toEqual([
      "nose",
      "right_eye",
    ]);
    expect(instructions?.map(({ background }) => background?.color)).toEqual([
      0x00ff00, 0x0000ff,
    ]);
  });

  it("skips unlabeled points, and occluded points when asked", () => {
    const hiddenPoints: Detection = {
      ...detection,
      keypoints: {
        ...detection.keypoints!,
        visibility: [
          KeypointVisibility.NotLabeled,
          KeypointVisibility.Occluded,
          KeypointVisibility.Visible,
        ],
      },
    };

    expect(
      new BaseVertexLabelStyle()
        .resolve(hiddenPoints, context)
        ?.map(({ text }) => text),
    ).toEqual(["1", "2"]);
    expect(
      new BaseVertexLabelStyle({ includeOccluded: false })
        .resolve(hiddenPoints, context)
        ?.map(({ text }) => text),
    ).toEqual(["2"]);
  });

  it("draws nothing for hidden detections, ones without keypoints, or ones shouldRender rejects", () => {
    const style = new BaseVertexLabelStyle({
      shouldRender: ({ className }) => className !== "ball",
    });

    expect(style.resolve(detection, { ...context, hidden: true })).toBe(
      undefined,
    );
    expect(style.resolve({ ...detection, keypoints: undefined }, context)).toBe(
      undefined,
    );
    expect(style.resolve({ ...detection, className: "ball" }, context)).toBe(
      undefined,
    );
  });

  it("applies placement, offset and keepWithin to each label", () => {
    const [first] =
      new BaseVertexLabelStyle({
        keepWithin: "media",
        offset: { x: 2, y: -4 },
        placement: LabelPlacement.Top,
      }).resolve(detection, context) ?? [];

    expect(first).toMatchObject({
      keepWithin: "media",
      offsetX: 2,
      offsetY: -4,
      placement: LabelPlacement.Top,
    });
  });
});
