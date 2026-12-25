import { describe, expect, it, vi } from "vitest";
import type { Filter } from "pixi.js";

import { createPixiLabelLayer } from "#renderers/pixi-label-layer";
import { createPixiBoxLayer } from "#renderers/pixi-box-layer";
import type { BufferedDetectionTimeline } from "supervision-js-core";
import type { DetectionFrame } from "supervision-js-core";
import {
  BaseBoxStyle,
  BaseVertexLabelStyle,
  createDefaultAnnotationPresentation,
  DetectionMaskEncoding,
  LabelPlacement,
  type BoxStyle,
  type Detection,
} from "supervision-js-core";
import { DetectionPickTarget } from "supervision-js-core";
import type { LabelBoundary, LabelStyle } from "supervision-js-core";

const firstFrame: DetectionFrame = {
  detections: [
    {
      className: "player",
      confidence: 0.93,
      id: "player-1",
      rect: { height: 20, width: 10, x: 15, y: 40 },
    },
  ],
  frameIndex: 1,
  mediaTime: 1,
};

const secondFrame: DetectionFrame = {
  detections: [
    {
      className: "player",
      confidence: 0.93,
      rect: { height: 20, width: 10, x: 21, y: 44 },
    },
  ],
  frameIndex: 2,
  mediaTime: 2,
};

describe("pixi label layer", () => {
  it("shares background captures between separated labels and splits before overlapping chips", () => {
    const frame: DetectionFrame = {
      ...firstFrame,
      detections: [10, 110, 110].map((x, index) => ({
        id: `label-${index}`,
        rect: { height: 20, width: 10, x: x + 5, y: 40 },
      })),
    };
    const style = createStableLabelStyle();
    const layer = createPixiLabelLayer({
      Container: FakeContainer as never,
      Graphics: FakeGraphics as never,
      Text: FakeText as never,
      detectionTimeline: createTimeline([frame]),
      labelStyle: {
        resolve: (detection, context) => ({
          ...style.resolve(detection, context)!,
          text: String(detection.id),
          textStyle: { alpha: 0.6, color: 0xffffff },
        }),
      },
    });
    const container = layer.createContainer() as FakeContainer;
    layer.drawFrame(1);
    const flat = [...container.children];
    const filter = { padding: 2 } as Filter;

    layer.setBackgroundAntialiasFilter(filter);

    const [before, firstText, secondText, after, lastText] = container.children;
    expect((before as FakeContainer).children).toEqual([flat[0], flat[2]]);
    expect((after as FakeContainer).children).toEqual([flat[4]]);
    expect((before as FakeContainer).filters).toEqual([filter]);
    expect((after as FakeContainer).filters).toBe(
      (before as FakeContainer).filters,
    );
    expect([firstText, secondText, lastText]).toEqual([
      flat[1],
      flat[3],
      flat[5],
    ]);
    for (const text of [firstText, secondText, lastText] as FakeText[]) {
      expect(text.alpha).toBe(0.6);
      expect(text.parent).toBe(container);
      expect(text.styleAssignments).toBe(1);
      expect(text.textAssignments).toBe(1);
    }
    expect((flat[0] as FakeGraphics).fill).toHaveBeenLastCalledWith({
      alpha: 0.8,
      color: 0x111111,
    });
    layer.setBackgroundAntialiasFilter(null);
    expect(container.children).toEqual(flat);
    expect((before as FakeContainer).filters).toBeNull();
    expect((after as FakeContainer).filters).toBeNull();
    layer.setBackgroundAntialiasFilter(filter);
    expect(container.children[0]).toBe(before);
    expect(container.children[3]).toBe(after);
    layer.destroy();
    expect((before as FakeContainer).filters).toBeNull();
    expect((after as FakeContainer).filters).toBeNull();
  });

  it.each([
    { padding: 2, gap: 1, paddingX: 7 },
    { padding: 0, gap: 4, paddingX: -6 },
  ])(
    "keeps AA fringes and text outside chip padding in separate captures ($paddingX)",
    ({ padding, gap, paddingX }) => {
      const style = createStableLabelStyle();
      const width = 20 + paddingX * 2;
      const frame: DetectionFrame = {
        ...firstFrame,
        detections: [10, 10 + width + gap].map((left, index) => ({
          id: index,
          rect: { height: 20, width: 10, x: left + 5, y: 40 },
        })),
      };
      const { layer, container } = createBoxAwareLabelLayer(
        {
          resolve: (detection, context) => {
            const instruction = style.resolve(detection, context)!;
            return {
              ...instruction,
              background: { ...instruction.background!, paddingX },
            };
          },
        },
        [frame],
      );
      layer.setBackgroundAntialiasFilter({ padding } as Filter);
      layer.drawFrame(1);
      expect(
        container.children.filter((child) => child instanceof FakeContainer),
      ).toHaveLength(2);
    },
  );

  it("repartitions fast-translated labels without rerasterizing their text", () => {
    const frame: DetectionFrame = {
      ...firstFrame,
      detections: [15, 115].map((x, index) => ({
        id: `label-${index}`,
        rect: { height: 20, width: 10, x, y: 40 },
      })),
    };
    const { layer, container } = createBoxAwareLabelLayer(
      createStableLabelStyle(),
      [frame],
    );
    layer.setBackgroundAntialiasFilter({ padding: 2 } as Filter);
    layer.drawFrame(1);
    const texts = container.children.filter(
      (child) => child instanceof FakeText,
    ) as FakeText[];
    expect(
      container.children.filter((child) => child instanceof FakeContainer),
    ).toHaveLength(1);
    expect(layer.translateDetection("label-0", 100, 0)).toBe(true);
    expect(
      container.children.filter((child) => child instanceof FakeContainer),
    ).toHaveLength(2);
    for (const text of texts) {
      expect(text.textAssignments).toBe(1);
      expect(text.styleAssignments).toBe(1);
    }
  });

  it.each([LabelPlacement.Top, LabelPlacement.Bottom])(
    "preserves displayed-box attachment at %s during FXAA background capture",
    (placement) => {
      const defaultStyle = createDefaultAnnotationPresentation().labelStyle!;
      const frame: DetectionFrame = {
        ...firstFrame,
        detections: [
          {
            ...firstFrame.detections[0]!,
            mask: {
              counts: "04",
              encoding: DetectionMaskEncoding.CompressedRle,
              height: 2,
              width: 2,
            },
          },
        ],
      };
      const { boxLayer, layer, container } = createBoxAwareLabelLayer(
        {
          resolve: (detection, context) => ({
            ...defaultStyle.resolve(detection, context)!,
            placement,
          }),
        },
        [frame],
        null,
      );
      layer.setBackgroundAntialiasFilter({ padding: 2 } as Filter);
      boxLayer.drawFrame(1);
      layer.drawFrame(1);
      const group = container.children[0] as FakeContainer;
      const background = group.children[0] as FakeGraphics;
      expect(background.roundRect).toHaveBeenCalledOnce();
      boxLayer.setBoxStyle(new BaseBoxStyle());
      boxLayer.drawFrame(1);
      layer.drawFrame(1);
      expect(background.moveTo).toHaveBeenLastCalledWith(
        0,
        placement === LabelPlacement.Top ? 16 : 0,
      );
      boxLayer.setBoxStyle(null);
      boxLayer.drawFrame(1);
      layer.drawFrame(1);
      expect(background.roundRect).toHaveBeenCalledTimes(2);
      expect(container.children[0]).toBe(group);
      const text = container.children[1] as FakeText;
      expect(text.parent).toBe(container);
      expect(text.textAssignments).toBe(1);
    },
  );

  it("retains creation-preview order when later frames allocate more labels", () => {
    const frames = [firstFrame];
    const style = createStableLabelStyle();
    const { layer, container } = createBoxAwareLabelLayer(
      {
        resolve: (detection, context) => ({
          ...style.resolve(detection, context)!,
          text: String(detection.id),
        }),
      },
      frames,
    );
    layer.setBackgroundAntialiasFilter({ padding: 2 } as Filter);
    layer.drawFrame(1);
    layer.drawCreationPreview(
      { ...firstFrame.detections[0]!, id: "preview" },
      1,
    );
    frames[0] = {
      ...firstFrame,
      detections: [
        ...firstFrame.detections,
        { ...firstFrame.detections[0]!, id: "player-2" },
      ],
    };
    layer.drawFrame(1);
    const texts = container.children.filter(
      (child) => child instanceof FakeText,
    ) as FakeText[];
    expect(texts.map((text) => text.text)).toEqual([
      "player-1",
      "preview",
      "player-2",
    ]);
    expect(
      container.children.filter((child) => child instanceof FakeContainer),
    ).toHaveLength(3);
    layer.drawCreationPreview(null, 1);
    expect(texts[1]!.visible).toBe(false);
    expect(
      container.children.filter((child) => child instanceof FakeContainer),
    ).toHaveLength(2);
  });

  it.each([
    {
      name: "mask",
      geometry: {
        mask: {
          counts: "04",
          encoding: DetectionMaskEncoding.CompressedRle,
          height: 2,
          width: 2,
        },
      },
    },
    {
      name: "heatmap",
      geometry: {
        heatmap: {
          bounds: firstFrame.detections[0]!.rect!,
          height: 1,
          width: 1,
          values: [1],
        },
      },
    },
  ])(
    "only attaches a $name label to a box that is displayed",
    ({ geometry }) => {
      const frame: DetectionFrame = {
        ...firstFrame,
        detections: [
          { ...firstFrame.detections[0]!, ...geometry } as Detection,
        ],
      };
      const { boxLayer, layer, container } = createBoxAwareLabelLayer(
        createDefaultAnnotationPresentation().labelStyle!,
        [frame],
        null,
      );
      boxLayer.drawFrame(1);
      layer.drawFrame(1);
      const [background, label] = container.children as [
        FakeGraphics,
        FakeText,
      ];
      expect(background.roundRect).toHaveBeenCalledOnce();

      boxLayer.setBoxStyle(new BaseBoxStyle());
      boxLayer.drawFrame(1);
      layer.drawFrame(1);
      expect(background.moveTo).toHaveBeenLastCalledWith(0, 16);
      expect(background.roundRect).toHaveBeenCalledOnce();

      boxLayer.setBoxStyle(null);
      boxLayer.drawFrame(1);
      layer.drawFrame(1);
      expect(background.roundRect).toHaveBeenCalledTimes(2);
      expect(background.clear).toHaveBeenCalledTimes(3);
      expect(label.textAssignments).toBe(1);
      expect(label.styleAssignments).toBe(1);
      layer.drawFrame(1);
      expect(background.clear).toHaveBeenCalledTimes(3);
    },
  );

  it.each([
    [LabelPlacement.Top, "top"],
    [LabelPlacement.Bottom, "bottom"],
    [LabelPlacement.InsideTop, "bottom"],
    [LabelPlacement.InsideBottom, "top"],
    [LabelPlacement.Center, "all"],
  ] as const)(
    "rounds the unattached corner pair at %s",
    (placement, corners) => {
      const style = createStableLabelStyle();
      const { boxLayer, layer, container } = createBoxAwareLabelLayer({
        resolve: (detection, context) => ({
          ...style.resolve(detection, context)!,
          placement,
        }),
      });
      boxLayer.drawFrame(1);
      layer.drawFrame(1);
      const [background] = container.children as [FakeGraphics, FakeText];
      if (corners === "all") {
        expect(background.roundRect).toHaveBeenCalledOnce();
      } else {
        expect(background.moveTo).toHaveBeenCalledWith(
          0,
          corners === "top" ? 18 : 0,
        );
        expect(background.roundRect).not.toHaveBeenCalled();
      }
    },
  );

  it("reverses the corner pair when placement changes without changing chip size", () => {
    const style = createStableLabelStyle();
    const { boxLayer, layer, container } = createBoxAwareLabelLayer(style);
    boxLayer.drawFrame(1);
    layer.drawFrame(1);
    const [background] = container.children as [FakeGraphics, FakeText];
    expect(background.moveTo).toHaveBeenLastCalledWith(0, 18);

    layer.setLabelStyle({
      resolve: (detection, context) => ({
        ...style.resolve(detection, context)!,
        placement: LabelPlacement.Bottom,
      }),
    });
    layer.drawFrame(1);
    expect(background.moveTo).toHaveBeenLastCalledWith(0, 0);
    expect(background.quadraticCurveTo).toHaveBeenLastCalledWith(0, 18, 0, 14);
    expect(background.clear).toHaveBeenCalledTimes(2);
  });

  it.each([
    [LabelPlacement.Top, 0, 3],
    [LabelPlacement.Bottom, 0, 3],
    [LabelPlacement.InsideTop, 0, 3],
    [LabelPlacement.InsideBottom, 0, 3],
    [LabelPlacement.Top, 100, 0],
  ] as const)(
    "rounds %s labels detached by offset (%s, %s)",
    (placement, offsetX, offsetY) => {
      const style = createStableLabelStyle();
      const { boxLayer, layer, container } = createBoxAwareLabelLayer({
        resolve: (detection, context) => ({
          ...style.resolve(detection, context)!,
          placement,
          offsetX,
          offsetY,
        }),
      });
      boxLayer.drawFrame(1);
      layer.drawFrame(1);
      expect(
        (container.children[0] as FakeGraphics).roundRect,
      ).toHaveBeenCalledOnce();
    },
  );

  it.each([true, false])(
    "preserves explicit topCornersOnly:%s",
    (topCornersOnly) => {
      const style = createStableLabelStyle();
      const { boxLayer, layer, container } = createBoxAwareLabelLayer(
        {
          resolve(detection, context) {
            const instruction = style.resolve(detection, context)!;
            return {
              ...instruction,
              background: { ...instruction.background!, topCornersOnly },
              placement: LabelPlacement.Bottom,
            };
          },
        },
        [firstFrame],
        topCornersOnly ? null : new BaseBoxStyle(),
      );
      boxLayer.drawFrame(1);
      layer.drawFrame(1);
      const [background] = container.children as [FakeGraphics, FakeText];
      if (topCornersOnly) {
        expect(background.moveTo).toHaveBeenCalledWith(0, 18);
        expect(background.roundRect).not.toHaveBeenCalled();
      } else {
        expect(background.roundRect).toHaveBeenCalledOnce();
      }
    },
  );

  it("uses the drawn box rectangle and refuses a box from a replaced frame", () => {
    const frames = [firstFrame];
    const { boxLayer, layer, container } = createBoxAwareLabelLayer(
      createStableLabelStyle(),
      frames,
    );
    boxLayer.drawFrame(1);
    layer.drawFrame(1);
    const [background] = container.children as [FakeGraphics, FakeText];
    expect(background.roundRect).not.toHaveBeenCalled();
    frames[0] = { ...firstFrame };
    layer.drawFrame(1);
    expect(background.roundRect).toHaveBeenCalledOnce();

    const baseBox = new BaseBoxStyle();
    boxLayer.setBoxStyle({
      resolve(detection, context) {
        const instruction = baseBox.resolve(detection, context)!;
        return { ...instruction, rect: { ...instruction.rect, y: 100 } };
      },
    });
    boxLayer.drawFrame(1);
    layer.drawFrame(1);
    expect(background.roundRect).toHaveBeenCalledOnce();
    expect(background.clear).toHaveBeenCalledTimes(2);
  });

  it("moves stable labels without re-rasterizing text or redrawing backgrounds", () => {
    const timeline = createTimeline([firstFrame, secondFrame]);
    const layer = createPixiLabelLayer({
      Container: FakeContainer as never,
      Graphics: FakeGraphics as never,
      Text: FakeText as never,
      detectionTimeline: timeline,
      labelStyle: createStableLabelStyle(),
    });
    const container = layer.createContainer() as FakeContainer;

    layer.drawFrame(1);
    layer.drawFrame(2);

    const [background, label] = container.children as [FakeGraphics, FakeText];

    expect(label.textAssignments).toBe(1);
    expect(label.styleAssignments).toBe(1);
    expect(label.x).toBe(23);
    expect(label.y).toBe(20);
    expect(background.clear).toHaveBeenCalledTimes(1);
    expect(background.roundRect).toHaveBeenCalledTimes(1);
    expect(background.x).toBe(16);
    expect(background.y).toBe(16);
  });

  it("redraws a replacement frame at the same timeline position", () => {
    const frames = [firstFrame];
    const layer = createPixiLabelLayer({
      Container: FakeContainer as never,
      Graphics: FakeGraphics as never,
      Text: FakeText as never,
      detectionTimeline: createTimeline(frames),
      labelStyle: createStableLabelStyle(),
    });
    const container = layer.createContainer() as FakeContainer;

    layer.drawFrame(1);
    const [background] = container.children as [FakeGraphics, FakeText];
    expect(background.x).toBe(10);

    frames[0] = {
      ...firstFrame,
      detections: [
        {
          ...firstFrame.detections[0]!,
          rect: { height: 20, width: 10, x: 45, y: 40 },
        },
      ],
    };
    layer.drawFrame(1);

    expect(background.x).toBe(40);
  });

  it("places labels relative to detection rectangles", () => {
    const timeline = createTimeline([firstFrame]);
    const layer = createPixiLabelLayer({
      Container: FakeContainer as never,
      Graphics: FakeGraphics as never,
      Text: FakeText as never,
      detectionTimeline: timeline,
      labelStyle: {
        resolve(detection) {
          if (!detection.rect) {
            return undefined;
          }

          return {
            background: {
              alpha: 0.8,
              color: 0x111111,
              cornerRadius: 4,
              paddingX: 7,
              paddingY: 4,
            },
            offsetX: 2,
            offsetY: 3,
            placement: LabelPlacement.Bottom,
            rect: detection.rect,
            text: "player",
          };
        },
      },
    });
    const container = layer.createContainer() as FakeContainer;

    layer.drawFrame(1);

    const [background, label] = container.children as [FakeGraphics, FakeText];

    expect(background.x).toBe(12);
    expect(background.y).toBe(53);
    expect(label.x).toBe(19);
    expect(label.y).toBe(57);
  });

  describe("keepWithin", () => {
    // Text measures 20x10, so with this padding a chip is 32x18.
    const keptLabel =
      (
        placement: LabelPlacement,
        keepWithin?: LabelBoundary,
      ): LabelStyle["resolve"] =>
      (detection) => ({
        background: { alpha: 1, color: 0x111111, paddingX: 6, paddingY: 4 },
        keepWithin,
        offsetX: 7,
        offsetY: 7,
        placement,
        rect: detection.rect!,
        text: "nose",
      });
    const point = (x: number, y: number): DetectionFrame => ({
      detections: [{ id: "nose", rect: { height: 0, width: 0, x, y } }],
      mediaTime: 1,
    });
    const media = { height: 100, width: 100, x: 0, y: 0 };
    function place(
      frame: DetectionFrame,
      placement: LabelPlacement,
      boundary: typeof media | undefined = media,
      keepWithin: LabelBoundary | null = "media",
    ) {
      const layer = createPixiLabelLayer({
        Container: FakeContainer as never,
        Graphics: FakeGraphics as never,
        Text: FakeText as never,
        detectionTimeline: createTimeline([frame]),
        getBoundary: () => boundary,
        labelStyle: { resolve: keptLabel(placement, keepWithin ?? undefined) },
      });
      const container = layer.createContainer() as FakeContainer;
      layer.drawFrame(1);
      const [background] = container.children as [FakeGraphics];
      return { layer, x: background.x, y: background.y };
    }

    it("places a label that fits exactly as requested", () => {
      expect(place(point(50, 50), LabelPlacement.Top)).toMatchObject({
        x: 57,
        y: 25,
      });
    });

    it("flips to the left of a point at the right edge", () => {
      expect(place(point(90, 50), LabelPlacement.Top)).toMatchObject({
        x: 51,
        y: 25,
      });
      // Unkept, the same label runs past the edge.
      expect(
        place(point(90, 50), LabelPlacement.Top, media, null),
      ).toMatchObject({ x: 97 });
    });

    it("shifts a label right at the left edge when neither side fits", () => {
      const box: DetectionFrame = {
        detections: [
          { id: "box", rect: { height: 20, width: 20, x: -2, y: 50 } },
        ],
        mediaTime: 1,
      };
      expect(place(box, LabelPlacement.Top)).toMatchObject({ x: 0, y: 15 });
      expect(place(point(3, 50), LabelPlacement.Center)).toMatchObject({
        x: 0,
        y: 48,
      });
    });

    it("flips below a point at the top edge", () => {
      expect(place(point(50, 5), LabelPlacement.Top)).toMatchObject({
        x: 57,
        y: 12,
      });
    });

    it("flips a label placed below back above a point at the bottom edge", () => {
      expect(place(point(50, 95), LabelPlacement.Bottom)).toMatchObject({
        x: 57,
        y: 70,
      });
    });

    it("shifts inside where neither side of the point fits", () => {
      const short = { height: 30, width: 100, x: 0, y: 0 };
      expect(place(point(50, 15), LabelPlacement.Top, short)).toMatchObject({
        y: 0,
      });
      expect(place(point(50, 15), LabelPlacement.Bottom, short)).toMatchObject({
        y: 12,
      });
    });

    it("draws over the margin inside the viewport and reports how far", () => {
      const viewport = { height: 180, width: 180, x: -40, y: -40 };
      const { layer, x, y } = place(
        point(90, 5),
        LabelPlacement.Top,
        viewport,
        "viewport",
      );
      expect({ x, y }).toEqual({ x: 97, y: -20 });
      expect(layer.getViewportLabelBounds()).toEqual({
        height: 18,
        width: 32,
        x: 97,
        y: -20,
      });
      expect(layer.keepsLabelsWithin()).toBe(true);
      expect(
        place(point(90, 5), LabelPlacement.Top).layer.getViewportLabelBounds(),
      ).toBeNull();
    });

    it("places a kept label again when the viewport moves", () => {
      let boundary = media;
      const layer = createPixiLabelLayer({
        Container: FakeContainer as never,
        Graphics: FakeGraphics as never,
        Text: FakeText as never,
        detectionTimeline: createTimeline([point(60, 50)]),
        getBoundary: () => boundary,
        labelStyle: { resolve: keptLabel(LabelPlacement.Top, "media") },
      });
      const container = layer.createContainer() as FakeContainer;
      layer.drawFrame(1);
      const [background] = container.children as [FakeGraphics];
      expect(background.x).toBe(67);

      // A pan that hides the media right of x = 90 leaves frame and scale
      // unchanged, and still has to move the label.
      boundary = { height: 100, width: 100, x: -10, y: 0 };
      layer.drawFrame(1);
      expect(background.x).toBe(21);
    });

    it("leaves the label of a box outside the area beside its box, unpickable at the edge", () => {
      // Zoomed in on the top-left of the media: this box is right of the view.
      const offScreen: DetectionFrame = {
        detections: [
          { id: "far", rect: { height: 20, width: 20, x: 200, y: 50 } },
        ],
        mediaTime: 1,
      };
      const { layer, x, y } = place(
        offScreen,
        LabelPlacement.Top,
        media,
        "viewport",
      );

      // As requested, not pinned at the right edge (x = 68).
      expect({ x, y }).toEqual({ x: 197, y: 15 });
      expect(layer.pickDetectionAtPoint({ x: 80, y: 20 }, 1)).toBeNull();
      expect(layer.getViewportLabelBounds()).toBeNull();
    });

    it("re-places only kept labels when only the boundary moves", () => {
      let boundary = { height: 100, width: 100, x: 0, y: 0 };
      const getBoundary = vi.fn((kind: LabelBoundary) =>
        kind === "media" ? boundary : undefined,
      );
      const resolve = vi.fn((detection: Detection) => ({
        ...keptLabel(LabelPlacement.Top, "media")(detection, {} as never)!,
        keepWithin: detection.id === "nose" ? ("media" as const) : undefined,
      }));
      const frame: DetectionFrame = {
        detections: [
          { id: "nose", rect: { height: 0, width: 0, x: 60, y: 50 } },
          { id: "eye", rect: { height: 0, width: 0, x: 20, y: 50 } },
          { id: "ear", rect: { height: 0, width: 0, x: 30, y: 80 } },
        ],
        mediaTime: 1,
      };
      const layer = createPixiLabelLayer({
        Container: FakeContainer as never,
        Graphics: FakeGraphics as never,
        Text: FakeText as never,
        detectionTimeline: createTimeline([frame]),
        getBoundary,
        labelStyle: { resolve },
      });
      const container = layer.createContainer() as FakeContainer;
      layer.drawFrame(1);
      const [nose, , eye] = container.children as FakeGraphics[];
      expect(resolve).toHaveBeenCalledTimes(3);
      // Each boundary a drawn label uses is read once per draw.
      expect(getBoundary.mock.calls).toEqual([["media"]]);
      expect([nose!.x, eye!.x]).toEqual([67, 27]);

      resolve.mockClear();
      getBoundary.mockClear();
      layer.drawFrame(1);
      expect(nose!.x).toBe(67);

      // A pan that hides the media right of x = 90.
      boundary = { height: 100, width: 90, x: 0, y: 0 };
      layer.drawFrame(1);
      expect(resolve).not.toHaveBeenCalled();
      expect(getBoundary.mock.calls).toEqual([["media"], ["media"]]);
      expect([nose!.x, eye!.x]).toEqual([21, 27]);
    });

    it("keeps a label on its translated box when a pan moves the boundary", () => {
      let boundary = { height: 100, width: 200, x: 0, y: 0 };
      const layer = createPixiLabelLayer({
        Container: FakeContainer as never,
        Graphics: FakeGraphics as never,
        Text: FakeText as never,
        detectionTimeline: createTimeline([point(50, 50)]),
        getBoundary: () => boundary,
        labelStyle: { resolve: keptLabel(LabelPlacement.Top, "media") },
      });
      const container = layer.createContainer() as FakeContainer;
      layer.drawFrame(1);
      const [background] = container.children as [FakeGraphics];

      // Mid-move: the point is dragged 40 to the right.
      layer.translateDetection("nose", 40, 0);
      expect(background.x).toBe(97);

      // Panning mid-move flips the label left of the dragged point, not back
      // to the committed one (x = 57).
      boundary = { height: 100, width: 120, x: 0, y: 0 };
      layer.drawFrame(1);
      expect(background.x).toBe(51);
    });

    it("reports a box's label once a pan brings the box into view at the same place", () => {
      let boundary = { height: 100, width: 100, x: 0, y: 0 };
      const layer = createPixiLabelLayer({
        Container: FakeContainer as never,
        Graphics: FakeGraphics as never,
        Text: FakeText as never,
        // Right of the view: placed as requested, at x = 127.
        detectionTimeline: createTimeline([point(120, 50)]),
        getBoundary: () => boundary,
        labelStyle: { resolve: keptLabel(LabelPlacement.Top, "viewport") },
      });
      layer.createContainer();
      layer.drawFrame(1);
      expect(layer.getViewportLabelBounds()).toBeNull();

      // In view now, and its requested place fits, so it does not move.
      boundary = { height: 100, width: 100, x: 100, y: 0 };
      layer.drawFrame(1);
      expect(layer.getViewportLabelBounds()).toEqual({
        height: 18,
        width: 32,
        x: 127,
        y: 25,
      });
    });

    it("keeps a creation preview's label inside through a pan", () => {
      let boundary = { height: 100, width: 200, x: 0, y: 0 };
      const layer = createPixiLabelLayer({
        Container: FakeContainer as never,
        Graphics: FakeGraphics as never,
        Text: FakeText as never,
        detectionTimeline: createTimeline([{ detections: [], mediaTime: 1 }]),
        getBoundary: () => boundary,
        labelStyle: { resolve: keptLabel(LabelPlacement.Top, "viewport") },
      });
      const container = layer.createContainer() as FakeContainer;
      layer.drawFrame(1);
      layer.drawCreationPreview(
        { id: "draft", rect: { height: 0, width: 0, x: 90, y: 50 } },
        1,
        1,
      );
      const [background] = container.children as [FakeGraphics];
      expect(background.x).toBe(97);

      // A pan leaves the draft near the right edge: its label flips left.
      boundary = { height: 100, width: 120, x: 0, y: 0 };
      layer.drawFrame(1);
      expect(background.x).toBe(51);
      expect(layer.getViewportLabelBounds()).toMatchObject({ x: 51 });
    });

    it("keeps a fast-translated label inside", () => {
      const { layer } = place(point(50, 50), LabelPlacement.Top);
      const container = layer.createContainer() as FakeContainer;
      const [background] = container.children as [FakeGraphics];
      expect(layer.translateDetection("nose", 40, 0)).toBe(true);
      expect(background.x).toBe(51);
    });
  });

  it("renders creation labels with the committed label style", () => {
    const resolve = vi.fn(createStableLabelStyle().resolve.bind(null));
    const layer = createPixiLabelLayer({
      Container: FakeContainer as never,
      Graphics: FakeGraphics as never,
      Text: FakeText as never,
      detectionTimeline: createTimeline([firstFrame]),
      labelStyle: { resolve },
    });
    const container = layer.createContainer() as FakeContainer;
    const preview = {
      className: "player",
      id: "draft-player",
      rect: { height: 20, width: 10, x: 45, y: 40 },
    };

    layer.drawFrame(1);
    layer.drawCreationPreview(preview, 1, 2);

    const [, , previewBackground, previewLabel] = container.children as [
      FakeGraphics,
      FakeText,
      FakeGraphics,
      FakeText,
    ];
    expect(resolve).toHaveBeenLastCalledWith(
      preview,
      expect.objectContaining({
        ephemeral: false,
        isCreating: true,
        mediaTime: 1,
        viewportScale: 2,
      }),
    );
    expect(previewBackground.x).toBe(40);
    expect(previewLabel.visible).toBe(true);
    expect(previewBackground.roundRect).toHaveBeenCalledOnce();
    layer.drawCreationPreview(preview, 1, 2, preview.rect);
    expect(previewBackground.moveTo).toHaveBeenCalledWith(0, 9);
    expect(previewBackground.roundRect).toHaveBeenCalledOnce();

    layer.drawCreationPreview(null, 1, 2);
    expect(previewBackground.visible).toBe(false);
    expect(previewLabel.visible).toBe(false);
  });

  it("updates editing-box attachment without resetting a fast-translated label", () => {
    const { boxLayer, layer, container } = createBoxAwareLabelLayer(
      createStableLabelStyle(),
    );
    boxLayer.drawFrame(1);
    layer.drawFrame(1);
    const [background, label] = container.children as [FakeGraphics, FakeText];
    layer.translateDetection("player-1", 3, 4);
    layer.updateEditingBox("player-1", { height: 20, width: 10, x: 18, y: 44 });
    expect(background).toMatchObject({ x: 13, y: 16 });
    expect(background.clear).toHaveBeenCalledOnce();

    layer.translateDetection("player-1", 5, 8);
    layer.updateEditingBox("player-1", undefined);
    expect(background).toMatchObject({ x: 15, y: 20 });
    expect(background.roundRect).toHaveBeenCalledOnce();
    layer.updateEditingBox("player-1", { height: 20, width: 10, x: 20, y: 48 });
    expect(background).toMatchObject({ x: 15, y: 20 });
    expect(background.clear).toHaveBeenCalledTimes(3);
    expect(label.textAssignments).toBe(1);
    expect(label.styleAssignments).toBe(1);
  });

  it("does not add an implicit top gutter when the scene supplies viewport scale", () => {
    const timeline = createTimeline([firstFrame]);
    const layer = createPixiLabelLayer({
      Container: FakeContainer as never,
      Graphics: FakeGraphics as never,
      Text: FakeText as never,
      detectionTimeline: timeline,
      labelStyle: createStableLabelStyle(),
    });
    const container = layer.createContainer() as FakeContainer;

    layer.drawFrame(1, 2);

    const [background, label] = container.children as [FakeGraphics, FakeText];

    expect(background.y).toBe(21);
    expect(label.y).toBe(23);
  });

  it("rasterizes label text at its on-screen size at every zoom", () => {
    const layer = createPixiLabelLayer({
      Container: FakeContainer as never,
      Graphics: FakeGraphics as never,
      Text: FakeText as never,
      detectionTimeline: createTimeline([firstFrame]),
      labelStyle: createStableLabelStyle(),
    });
    const container = layer.createContainer() as FakeContainer;
    const preview = { ...firstFrame.detections[0]!, id: "draft-player" };

    for (const viewportScale of [0.25, 1, 8, 32]) {
      layer.drawFrame(1, viewportScale);
      layer.drawCreationPreview(preview, 1, viewportScale);
      const [, label, , previewLabel] = container.children as FakeText[];
      for (const text of [label!, previewLabel!]) {
        // The texture holds the requested 14px font and maps 1:1 to the
        // screen, so its pixels track the display instead of the media.
        expect(text.style).toMatchObject({ fontSize: 14 });
        expect(text.scale.x * viewportScale).toBeCloseTo(1);
        expect(text.scale.y * viewportScale).toBeCloseTo(1);
        expect(text.height * viewportScale).toBeCloseTo(10);
        expect(text.styleAssignments).toBe(1);
      }
    }
  });

  it.each([LabelPlacement.Top, LabelPlacement.InsideBottom])(
    "keeps %s labels inside the media at its top edge",
    (placement) => {
      const edgeFrame: DetectionFrame = {
        detections: [
          {
            rect: { height: 10, width: 10, x: 10, y: 5 },
          },
        ],
        mediaTime: 3,
      };
      const boxLayer = createPixiBoxLayer({
        detectionTimeline: createTimeline([edgeFrame]),
        boxStyle: new BaseBoxStyle(),
      });
      boxLayer.attachGraphics(new FakeGraphics() as never);
      boxLayer.drawFrame(3);
      const layer = createPixiLabelLayer({
        Container: FakeContainer as never,
        Graphics: FakeGraphics as never,
        Text: FakeText as never,
        detectionTimeline: createTimeline([edgeFrame]),
        getRenderedBoxes: () => boxLayer.getRenderedBoxes(),
        labelStyle: {
          resolve(detection) {
            if (!detection.rect) return undefined;
            return {
              background: {
                alpha: 0.8,
                color: 0x111111,
                paddingX: 7,
                paddingY: 4,
              },
              placement,
              rect: detection.rect,
              text: "edge",
            };
          },
        },
      });
      const container = layer.createContainer() as FakeContainer;

      layer.drawFrame(3);

      const [background, label] = container.children as [
        FakeGraphics,
        FakeText,
      ];
      expect(background.y).toBe(0);
      expect(background.roundRect).toHaveBeenCalledOnce();
      expect(label.y).toBe(4);
    },
  );

  it("picks the visible label chip before underlying geometry", () => {
    const timeline = createTimeline([firstFrame]);
    const layer = createPixiLabelLayer({
      Container: FakeContainer as never,
      Graphics: FakeGraphics as never,
      Text: FakeText as never,
      detectionTimeline: timeline,
      labelStyle: createStableLabelStyle(),
    });

    layer.createContainer();
    layer.drawFrame(1);

    const pick = layer.pickDetectionAtPoint({ x: 11, y: 13 }, 1);

    expect(pick?.detectionIndex).toBe(0);
    expect(pick?.target).toBe(DetectionPickTarget.Label);
    expect(layer.pickDetectionAtPoint({ x: 100, y: 100 }, 1)).toBeNull();
  });

  it("lays out measured labels once per absolute move and picks the drawn position", () => {
    const style = createStableLabelStyle();
    const layout = vi.fn((bounds: { x: number; y: number }) => ({
      x: bounds.x + 50,
      y: bounds.y + 30,
      background: { topCornersOnly: true },
    }));
    const layer = createPixiLabelLayer({
      Container: FakeContainer as never,
      Graphics: FakeGraphics as never,
      Text: FakeText as never,
      detectionTimeline: createTimeline([firstFrame]),
      labelStyle: {
        resolve(detection, context) {
          return { ...style.resolve(detection, context)!, layout };
        },
      },
    });
    const container = layer.createContainer() as FakeContainer;
    layer.drawFrame(1);
    expect(layout).toHaveBeenLastCalledWith(
      { x: 10, y: 12, width: 34, height: 18 },
      1,
    );
    const [background, text] = container.children as [FakeGraphics, FakeText];
    expect(background).toMatchObject({ x: 60, y: 42 });
    expect(text).toMatchObject({ x: 67, y: 46 });
    expect(background.roundRect).not.toHaveBeenCalled();
    expect(layer.pickDetectionAtPoint({ x: 61, y: 43 }, 1)?.target).toBe(
      DetectionPickTarget.Label,
    );
    expect(layer.pickDetectionAtPoint({ x: 11, y: 13 }, 1)).toBeNull();

    layer.translateDetection("player-1", 3, 4);
    layer.translateDetection("player-1", 5, 8);
    expect(layout).toHaveBeenLastCalledWith(
      { x: 15, y: 20, width: 34, height: 18 },
      1,
    );
    expect(layer.getDetectionLabelBounds("player-1")).toEqual({
      x: 65,
      y: 50,
      width: 34,
      height: 18,
    });
    expect(background).toMatchObject({ x: 65, y: 50 });
    expect(text).toMatchObject({ x: 72, y: 54 });
    expect(layer.pickDetectionAtPoint({ x: 66, y: 66 }, 1)?.target).toBe(
      DetectionPickTarget.Label,
    );
    expect(layer.pickDetectionAtPoint({ x: 61, y: 43 }, 1)).toBeNull();
    expect(text.textAssignments).toBe(1);
    expect(text.styleAssignments).toBe(1);
  });

  it("uses current resize geometry for layout and restores the committed anchor when preview geometry clears", () => {
    const style = createStableLabelStyle();
    const layer = createPixiLabelLayer({
      Container: FakeContainer as never,
      Graphics: FakeGraphics as never,
      Text: FakeText as never,
      detectionTimeline: createTimeline([firstFrame]),
      labelStyle: {
        resolve(detection, context) {
          if (detection.rect!.width > 100) return undefined;
          return {
            ...style.resolve(detection, context)!,
            layout: (bounds) => bounds,
          };
        },
      },
    });
    const container = layer.createContainer() as FakeContainer;
    layer.setBackgroundAntialiasFilter({ padding: 2 } as Filter);
    layer.drawFrame(1);
    const preview = {
      ...firstFrame.detections[0]!,
      rect: { x: 200, y: 200, width: 40, height: 60 },
    };
    layer.updateEditingBox("player-1", preview.rect, preview);
    expect(layer.getDetectionLabelBounds("player-1")).toEqual({
      x: 180,
      y: 152,
      width: 34,
      height: 18,
    });
    expect(layer.pickDetectionAtPoint({ x: 181, y: 153 }, 1)?.target).toBe(
      DetectionPickTarget.Label,
    );
    const hiddenPreview = { ...preview, rect: { ...preview.rect, width: 200 } };
    layer.updateEditingBox("player-1", hiddenPreview.rect, hiddenPreview);
    expect(layer.getDetectionLabelBounds("player-1")).toBeNull();
    expect(layer.pickDetectionAtPoint({ x: 181, y: 153 }, 1)).toBeNull();
    expect(
      container.children.filter((child) => child instanceof FakeContainer),
    ).toHaveLength(0);
    layer.updateEditingBox("player-1", preview.rect, preview);
    expect(layer.getDetectionLabelBounds("player-1")?.x).toBe(180);
    expect(
      container.children.filter((child) => child instanceof FakeContainer),
    ).toHaveLength(1);
    layer.updateEditingBox("player-1", undefined);
    expect(layer.getDetectionLabelBounds("player-1")).toEqual({
      x: 10,
      y: 12,
      width: 34,
      height: 18,
    });
  });

  it("updates a neighboring label's bounds, picking, and captures on later previews in the same gesture", () => {
    const style = createStableLabelStyle();
    let obstacleRight = -10;
    const frame: DetectionFrame = {
      ...firstFrame,
      detections: [
        firstFrame.detections[0]!,
        { id: "neighbor", rect: { x: 115, y: 40, width: 10, height: 20 } },
      ],
    };
    const layer = createPixiLabelLayer({
      Container: FakeContainer as never,
      Graphics: FakeGraphics as never,
      Text: FakeText as never,
      detectionTimeline: createTimeline([frame]),
      labelStyle: {
        resolve(detection, context) {
          const instruction = style.resolve(detection, context)!;
          if (detection.id !== "neighbor") return instruction;
          return {
            ...instruction,
            layout: (bounds) => ({ x: obstacleRight + 20, y: bounds.y }),
          };
        },
      },
    });
    const container = layer.createContainer() as FakeContainer;
    layer.setBackgroundAntialiasFilter({ padding: 2 } as Filter);
    layer.drawFrame(1);
    const backgrounds = container.children
      .filter((child) => child instanceof FakeContainer)
      .map((group) => (group as FakeContainer).children[0]);
    expect(backgrounds).toHaveLength(2);
    const texts = container.children.filter(
      (child) => child instanceof FakeText,
    );
    const preview = {
      ...frame.detections[0]!,
      rect: { x: 200, y: 200, width: 40, height: 60 },
    };
    obstacleRight = 220;
    layer.updateEditingBox("player-1", preview.rect, preview);
    const previousBounds = layer.getDetectionLabelBounds("neighbor");
    expect(previousBounds).toEqual({ x: 240, y: 12, width: 34, height: 18 });
    expect(
      container.children.filter((child) => child instanceof FakeContainer),
    ).toHaveLength(1);
    expect((container.children[0] as FakeContainer).children).toEqual(
      backgrounds,
    );
    expect(container.children.slice(1)).toEqual(texts);
    expect(
      layer.pickDetectionAtPoint({ x: 241, y: 13 }, 1)?.detectionIndex,
    ).toBe(1);

    const laterPreview = {
      ...preview,
      rect: { ...preview.rect, x: 300, width: 60 },
    };
    obstacleRight = 330;
    layer.updateEditingBox("player-1", laterPreview.rect, laterPreview);
    expect(layer.getDetectionLabelBounds("neighbor")).toEqual({
      x: 350,
      y: 12,
      width: 34,
      height: 18,
    });
    expect(
      layer.pickDetectionAtPoint({ x: 351, y: 13 }, 1)?.detectionIndex,
    ).toBe(1);
    expect(layer.pickDetectionAtPoint({ x: 241, y: 13 }, 1)).toBeNull();
    expect(previousBounds).toEqual({ x: 240, y: 12, width: 34, height: 18 });

    obstacleRight = -10;
    layer.updateEditingBox("player-1", laterPreview.rect, laterPreview);
    expect(
      container.children.filter((child) => child instanceof FakeContainer),
    ).toHaveLength(2);
    for (const text of texts as FakeText[]) {
      expect(text.textAssignments).toBe(1);
      expect(text.styleAssignments).toBe(1);
    }
  });

  it("rejects a non-finite layout position", () => {
    const layer = createPixiLabelLayer({
      Container: FakeContainer as never,
      Graphics: FakeGraphics as never,
      Text: FakeText as never,
      detectionTimeline: createTimeline([firstFrame]),
      labelStyle: {
        resolve: () => ({
          rect: { x: 0, y: 0, width: 1, height: 1 },
          text: "x",
          layout: () => ({ x: NaN, y: 0 }),
        }),
      },
    });
    layer.createContainer();
    expect(() => layer.drawFrame(1)).toThrow(RangeError);
  });

  it("reports the exact laid-out label bounds by detection id", () => {
    const layer = createPixiLabelLayer({
      Container: FakeContainer as never,
      Graphics: FakeGraphics as never,
      Text: FakeText as never,
      detectionTimeline: createTimeline([firstFrame]),
      labelStyle: createStableLabelStyle(),
    });

    layer.createContainer();
    layer.drawFrame(1);

    expect(layer.getDetectionLabelBounds("player-1")).toEqual({
      height: 18,
      width: 34,
      x: 10,
      y: 12,
    });

    layer.translateDetection("player-1", 3, 4);

    expect(layer.getDetectionLabelBounds("player-1")).toEqual({
      height: 18,
      width: 34,
      x: 13,
      y: 16,
    });

    layer.drawFrame(99);
    expect(layer.getDetectionLabelBounds("player-1")).toBeNull();
  });

  describe("vertex labels", () => {
    const poseFrame: DetectionFrame = {
      detections: [
        {
          className: "person",
          id: "person-1",
          keypoints: {
            edges: [[0, 1]],
            points: [
              { x: 30, y: 20 },
              { x: 60, y: 70 },
            ],
          },
          rect: { height: 80, width: 60, x: 45, y: 50 },
        },
      ],
      frameIndex: 1,
      mediaTime: 1,
    };
    const createPoseLayer = (labelStyle?: LabelStyle) =>
      createPixiLabelLayer({
        Container: FakeContainer as never,
        Graphics: FakeGraphics as never,
        Text: FakeText as never,
        detectionTimeline: createTimeline([poseFrame]),
        labelStyle,
        vertexLabelStyle: new BaseVertexLabelStyle({
          background: { paddingX: 0, paddingY: 0 },
          text: (_detection, { keypointIndex }) =>
            ["nose", "left_wrist"][keypointIndex],
        }),
      });
    const visibleTexts = (container: FakeContainer) =>
      container.children
        .filter(
          (child): child is FakeText =>
            child instanceof FakeText && child.visible,
        )
        .map(({ text, x, y }) => ({ text, x, y }));

    it("draws one label centered on each keypoint", () => {
      const layer = createPoseLayer();
      const container = layer.createContainer() as FakeContainer;

      layer.drawFrame(1);

      // Text measures 20x10, so a centered label starts 10 left and 5 up.
      expect(visibleTexts(container)).toEqual([
        { text: "nose", x: 20, y: 15 },
        { text: "left_wrist", x: 50, y: 65 },
      ]);
    });

    it("draws vertex labels beside the detection's own label", () => {
      const layer = createPoseLayer(createStableLabelStyle());
      const container = layer.createContainer() as FakeContainer;

      layer.drawFrame(1);

      expect(visibleTexts(container).map(({ text }) => text)).toEqual([
        "player 93%",
        "nose",
        "left_wrist",
      ]);
    });

    it("picks the detection under a vertex label", () => {
      const layer = createPoseLayer();
      layer.createContainer();
      layer.drawFrame(1);

      expect(
        layer.pickDetectionAtPoint({ x: 55, y: 68 }, 1)?.detection.id,
      ).toBe("person-1");
      expect(layer.pickDetectionAtPoint({ x: 5, y: 5 }, 1)).toBeNull();
    });

    it("moves every vertex label with its detection", () => {
      const layer = createPoseLayer();
      const container = layer.createContainer() as FakeContainer;
      layer.drawFrame(1);

      expect(layer.translateDetection("person-1", 5, -5)).toBe(true);
      expect(visibleTexts(container)).toEqual([
        { text: "nose", x: 25, y: 10 },
        { text: "left_wrist", x: 55, y: 60 },
      ]);
    });

    it("stops drawing them when the style is removed", () => {
      const layer = createPoseLayer();
      const container = layer.createContainer() as FakeContainer;
      layer.drawFrame(1);

      layer.setVertexLabelStyle(null);
      layer.drawFrame(1);

      expect(visibleTexts(container)).toEqual([]);
    });
  });
});

class FakeContainer {
  readonly children: unknown[] = [];
  filters: readonly Filter[] | null = null;
  label = "";
  parent: FakeContainer | null = null;
  destroy() {
    this.removeChildren();
  }

  addChild(...children: unknown[]) {
    for (const child of children as { parent?: FakeContainer | null }[]) {
      child.parent?.removeChild(child);
      child.parent = this;
      this.children.push(child);
    }
  }

  removeChild(child: unknown) {
    const index = this.children.indexOf(child);
    if (index >= 0) this.children.splice(index, 1);
    (child as { parent: null }).parent = null;
  }

  removeChildren() {
    const children = this.children.splice(0);
    for (const child of children as { parent: null }[]) child.parent = null;
    return children;
  }
}

class FakeGraphics {
  parent: FakeContainer | null = null;
  readonly clear = vi.fn(() => this);
  readonly fill = vi.fn(() => this);
  readonly roundRect = vi.fn(() => this);
  readonly rect = vi.fn(() => this);
  readonly stroke = vi.fn(() => this);
  readonly moveTo = vi.fn(() => this);
  readonly lineTo = vi.fn(() => this);
  readonly quadraticCurveTo = vi.fn(() => this);
  readonly closePath = vi.fn(() => this);
  visible = false;
  x = 0;
  y = 0;
}

class FakeText {
  parent: FakeContainer | null = null;
  private currentText = "";
  private currentStyle: unknown = {};
  alpha = 1;
  visible = false;
  x = 0;
  y = 0;
  readonly scale = {
    x: 1,
    y: 1,
    set(x: number, y = x) {
      this.x = x;
      this.y = y;
    },
  };
  styleAssignments = 0;
  textAssignments = 0;

  constructor(options: { text?: string; style?: unknown }) {
    this.currentText = options.text ?? "";
    this.currentStyle = options.style ?? {};
  }

  get height() {
    return 10 * Math.abs(this.scale.y);
  }

  get style() {
    return this.currentStyle;
  }

  set style(nextStyle: unknown) {
    this.styleAssignments += 1;
    this.currentStyle = nextStyle;
  }

  get text() {
    return this.currentText;
  }

  set text(nextText: string) {
    this.textAssignments += 1;
    this.currentText = nextText;
  }

  get width() {
    return 20 * Math.abs(this.scale.x);
  }
}

function createStableLabelStyle(): LabelStyle {
  return {
    resolve(detection) {
      if (!detection.rect) {
        return undefined;
      }

      return {
        background: {
          alpha: 0.8,
          color: 0x111111,
          cornerRadius: 4,
          paddingX: 7,
          paddingY: 4,
        },
        rect: detection.rect,
        text: "player 93%",
        textStyle: {
          alpha: 1,
          color: 0xffffff,
          fontFamily: "Inter, sans-serif",
          fontSize: 14,
          fontWeight: "750",
        },
      };
    },
  };
}

function createBoxAwareLabelLayer(
  labelStyle: LabelStyle,
  frames: readonly DetectionFrame[] = [firstFrame],
  boxStyle: BoxStyle | null = new BaseBoxStyle(),
) {
  const detectionTimeline = createTimeline(frames);
  const boxLayer = createPixiBoxLayer({ detectionTimeline, boxStyle });
  boxLayer.attachGraphics(new FakeGraphics() as never);
  const layer = createPixiLabelLayer({
    Container: FakeContainer as never,
    Graphics: FakeGraphics as never,
    Text: FakeText as never,
    detectionTimeline,
    labelStyle,
    getRenderedBoxes: () => boxLayer.getRenderedBoxes(),
  });
  return {
    boxLayer,
    layer,
    container: layer.createContainer() as FakeContainer,
  };
}

function createTimeline(
  frames: readonly DetectionFrame[],
): BufferedDetectionTimeline {
  return {
    destroy() {},
    getBufferedFrames: () => frames,
    getState: () => ({
      bufferEndTime: frames.at(-1)?.mediaTime ?? null,
      bufferStartTime: frames[0]?.mediaTime ?? null,
      detectionCount: frames.reduce(
        (count, frame) => count + frame.detections.length,
        0,
      ),
      errorMessage: null,
      frameCount: frames.length,
      requestedEndTime: frames.at(-1)?.mediaTime ?? null,
      requestedStartTime: frames[0]?.mediaTime ?? null,
      status: "ready",
    }),
    prepare: async () => undefined,
    prefetch() {},
    selectFrame: (mediaTime: number) =>
      frames.find((frame) => frame.mediaTime === mediaTime),
  } as unknown as BufferedDetectionTimeline;
}
