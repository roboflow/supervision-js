import { Container, Rectangle, updateRenderGroupTransforms } from "pixi.js";
import { describe, expect, it } from "vitest";

import {
  createPixiSceneLayerSlot,
  PixiSceneLayerKind,
  syncPixiSceneLayerChildren,
} from "./pixi-scene-layer-slot";

describe("pixi scene layer slots", () => {
  it("syncs scene children in canonical layer order", () => {
    const scene = new FakeContainer();
    const mediaSlot = createPixiSceneLayerSlot(PixiSceneLayerKind.Media);
    const maskSlot = createPixiSceneLayerSlot(PixiSceneLayerKind.Mask);
    const boxSlot = createPixiSceneLayerSlot(PixiSceneLayerKind.Box);
    const interactionSlot = createPixiSceneLayerSlot(
      PixiSceneLayerKind.Interaction,
    );
    const handleSlot = createPixiSceneLayerSlot(PixiSceneLayerKind.Handle);
    const labelSlot = createPixiSceneLayerSlot(PixiSceneLayerKind.Label);
    const media = new FakeDisplay("media");
    const mask = new FakeDisplay("mask");
    const box = new FakeDisplay("box");
    const interaction = new FakeDisplay("interaction");
    const handle = new FakeDisplay("handle");
    const label = new FakeDisplay("label");
    const slots = [
      mediaSlot,
      maskSlot,
      boxSlot,
      handleSlot,
      interactionSlot,
      labelSlot,
    ];

    labelSlot.setDisplay(label as never);
    boxSlot.setDisplay(box as never);
    mediaSlot.setDisplay(media as never);
    syncPixiSceneLayerChildren(scene as never, slots);

    expect(scene.children.map((child) => child.name)).toEqual([
      "media",
      "box",
      "label",
    ]);

    maskSlot.setDisplay(mask as never);
    interactionSlot.setDisplay(interaction as never);
    handleSlot.setDisplay(handle as never);
    syncPixiSceneLayerChildren(scene as never, slots);

    expect(scene.children.map((child) => child.name)).toEqual([
      "media",
      "mask",
      "box",
      "interaction",
      "handle",
      "label",
    ]);

    maskSlot.setDisplay(undefined);
    syncPixiSceneLayerChildren(scene as never, slots);

    expect(scene.children.map((child) => child.name)).toEqual([
      "media",
      "box",
      "interaction",
      "handle",
      "label",
    ]);
  });

  it("leaves displays in place when the layer order is unchanged", () => {
    const scene = new FakeContainer();
    const mediaSlot = createPixiSceneLayerSlot(PixiSceneLayerKind.Media);
    const labelSlot = createPixiSceneLayerSlot(PixiSceneLayerKind.Label);
    mediaSlot.setDisplay(new FakeDisplay("media") as never);
    labelSlot.setDisplay(new FakeDisplay("label") as never);
    syncPixiSceneLayerChildren(scene as never, [mediaSlot, labelSlot]);
    let removals = 0;
    const removeChildren = scene.removeChildren.bind(scene);
    scene.removeChildren = () => {
      removals += 1;
      return removeChildren();
    };

    syncPixiSceneLayerChildren(scene as never, [mediaSlot, labelSlot]);
    expect(removals).toBe(0);

    const boxSlot = createPixiSceneLayerSlot(PixiSceneLayerKind.Box);
    boxSlot.setDisplay(new FakeDisplay("box") as never);
    syncPixiSceneLayerChildren(scene as never, [mediaSlot, boxSlot, labelSlot]);
    expect(removals).toBe(1);
    expect(scene.children.map((child) => child.name)).toEqual([
      "media",
      "box",
      "label",
    ]);
  });

  it("captures the whole focus overlay for FXAA when zoomed out", () => {
    const stage = new Container({ isRenderGroup: true });
    const scene = stage.addChild(new Container());
    scene.scale.set(0.5);
    const focus = new Container();
    focus.addChild(new Container()).boundsArea = new Rectangle(0, 0, 960, 540);
    const slot = createPixiSceneLayerSlot(PixiSceneLayerKind.Focus);
    slot.setDisplay(focus);
    syncPixiSceneLayerChildren(scene, [slot]);

    updateRenderGroupTransforms(stage.renderGroup!, true);
    expect(scene.getFastGlobalBounds(true).rectangle).toMatchObject({
      width: 480,
      height: 270,
    });
    stage.destroy({ children: true });
  });

  it("isolates label updates from the media", () => {
    const slot = createPixiSceneLayerSlot(PixiSceneLayerKind.Label);
    const display = { isRenderGroup: false };
    slot.setDisplay(display as never);
    expect(display.isRenderGroup).toBe(true);
    const plain = { isRenderGroup: false };
    createPixiSceneLayerSlot(PixiSceneLayerKind.Media).setDisplay(
      plain as never,
    );
    expect(plain.isRenderGroup).toBe(false);
  });
});

class FakeContainer {
  readonly children: FakeDisplay[] = [];

  addChild(...children: FakeDisplay[]) {
    this.children.push(...children);
  }

  removeChildren() {
    return this.children.splice(0);
  }
}

class FakeDisplay {
  constructor(readonly name: string) {}
}
