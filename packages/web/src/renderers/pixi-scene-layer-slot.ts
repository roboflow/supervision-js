import type { Container as PixiContainer } from "pixi.js";

export enum PixiSceneLayerKind {
  Media = "media",
  Depth = "depth",
  Heatmap = "heatmap",
  Mask = "mask",
  Box = "box",
  Vector = "vector",
  Region = "region",
  Focus = "focus",
  Preview = "preview",
  Guide = "guide",
  Handle = "handle",
  Interaction = "interaction",
  Label = "label",
}

export interface PixiSceneLayerSlot {
  /** Open identifier: hosts may register their own layer kinds. */
  readonly kind: string;
  readonly order: number;
  getDisplay(): PixiContainer | undefined;
  setDisplay(display: PixiContainer | undefined): void;
}

export function createPixiSceneLayerSlot(
  kind: string,
  order = defaultLayerOrder(kind),
): PixiSceneLayerSlot {
  // Isolate frequently rebuilt layers so hover changes can reuse retained
  // masks and boxes. Keep focus in the scene group. Pixi already transforms
  // its boundsArea to world coordinates, so a nested group scales the FXAA
  // capture bounds twice.
  const ownGroup =
    kind === PixiSceneLayerKind.Vector ||
    kind === PixiSceneLayerKind.Interaction ||
    kind === PixiSceneLayerKind.Label;
  let display: PixiContainer | undefined;

  return {
    getDisplay() {
      return display;
    },

    kind,
    order,

    setDisplay(nextDisplay) {
      if (ownGroup && nextDisplay && !nextDisplay.isRenderGroup)
        nextDisplay.isRenderGroup = true;
      display = nextDisplay;
    },
  };
}

export function syncPixiSceneLayerChildren(
  scene: PixiContainer | undefined,
  slots: readonly PixiSceneLayerSlot[],
) {
  if (!scene) {
    return;
  }

  const displays = [...slots]
    .sort((left, right) => left.order - right.order)
    .map((slot) => slot.getDisplay())
    .filter((display): display is PixiContainer => display !== undefined);

  // A presentation update syncs the layers each time. Removing and adding back
  // displays that are already in place would make Pixi rebuild every render
  // group in the scene, the retained masks and boxes included.
  const current = (scene as { children?: readonly unknown[] }).children;
  if (
    current?.length === displays.length &&
    displays.every((display, index) => current[index] === display)
  ) {
    return;
  }

  clearSceneChildren(scene);

  if (displays.length === 0) {
    return;
  }

  scene.addChild(...displays);
}

function defaultLayerOrder(kind: string) {
  switch (kind) {
    case PixiSceneLayerKind.Media:
      return 0;
    case PixiSceneLayerKind.Focus:
      return 10;
    case PixiSceneLayerKind.Depth:
      return 25;
    case PixiSceneLayerKind.Heatmap:
      return 50;
    case PixiSceneLayerKind.Mask:
      return 100;
    case PixiSceneLayerKind.Box:
      return 200;
    case PixiSceneLayerKind.Vector:
      return 250;
    case PixiSceneLayerKind.Region:
      return 275;
    case PixiSceneLayerKind.Preview:
      return 400;
    case PixiSceneLayerKind.Guide:
      return 500;
    case PixiSceneLayerKind.Handle:
      return 750;
    case PixiSceneLayerKind.Interaction:
      return 700;
    case PixiSceneLayerKind.Label:
      return 800;
    default:
      return 350;
  }
}

function clearSceneChildren(scene: PixiContainer) {
  if (typeof scene.removeChildren === "function") {
    scene.removeChildren();
    return;
  }

  const fakeScene = scene as { children?: unknown[] };

  if (Array.isArray(fakeScene.children)) {
    fakeScene.children.splice(0);
  }
}
