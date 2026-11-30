import type { MaskBrushEditor } from "#editing/mask-brush-editor";
import type { Rect } from "supervision-js-core";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  MASK_BRUSH_PREVIEW_TILE_SIZE,
  createPixiMaskBrushPreview,
} from "./pixi-mask-brush-preview";

describe("Pixi mask brush preview", () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([true, false])("draws synchronously (notify: %s)", async (notify) => {
    const queueMicrotask = vi.spyOn(globalThis, "queueMicrotask");
    let textureListener: (() => void) | null = null;
    let cursorListener: (() => void) | null = null;
    const sourceUpdate = vi.fn();
    const textureUpdate = vi.fn();
    const cursorClear = vi.fn();
    const cursorStroke = vi.fn();
    const onInvalidate = vi.fn();
    const addChild = vi.fn<(sprite: Sprite, cursor: Graphics) => void>();
    let color = 0xff0000;
    let cursorPoint: { x: number; y: number } | null = { x: 4, y: 5 };
    const editor = {
      canvas: { height: 40, width: 60 },
      getCursor: () => ({ mode: "add", point: cursorPoint, radius: 3 }),
      subscribeCursorUpdates(listener: () => void) {
        cursorListener = listener;
        return () => {
          cursorListener = null;
        };
      },
      subscribeTextureUpdates(listener: () => void) {
        textureListener = listener;
        return () => {
          textureListener = null;
        };
      },
    } as unknown as MaskBrushEditor;

    class Source {
      destroy = vi.fn();
      update = sourceUpdate;
    }
    class Texture {
      destroy = vi.fn();
      update = textureUpdate;
    }
    class Sprite {
      alpha = 1;
      height = 0;
      tint = 0;
      width = 0;
    }
    class Graphics {
      circle = vi.fn();
      clear = cursorClear;
      stroke = cursorStroke;
    }
    class Container {
      addChild = addChild;
    }

    const preview = createPixiMaskBrushPreview({
      CanvasSource: Source as never,
      Container: Container as never,
      Graphics: Graphics as never,
      Sprite: Sprite as never,
      Texture: Texture as never,
      preview: {
        editor,
        get color() {
          return color;
        },
        get cursorColor() {
          return color;
        },
      },
      onInvalidate: notify ? onInvalidate : undefined,
    });
    const sprite = addChild.mock.calls[0]![0];

    expect(cursorClear).toHaveBeenCalledTimes(1);
    expect(sprite.tint).toBe(color);
    expect(onInvalidate).not.toHaveBeenCalled();
    color = 0x0000ff;
    cursorListener!();
    expect(sprite.tint).toBe(color);
    expect(cursorStroke).toHaveBeenLastCalledWith(
      expect.objectContaining({ color }),
    );
    expect(cursorClear).toHaveBeenCalledTimes(2);
    expect(sourceUpdate).not.toHaveBeenCalled();
    expect(onInvalidate).not.toHaveBeenCalled();

    color = 0x000000;
    textureListener!();
    expect(sprite.tint).toBe(color);
    expect(sourceUpdate).toHaveBeenCalledTimes(1);
    expect(textureUpdate).not.toHaveBeenCalled();
    expect(cursorClear).toHaveBeenCalledTimes(2);
    expect(onInvalidate).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(onInvalidate).toHaveBeenCalledTimes(notify ? 1 : 0);

    preview.setViewportScale(2);
    await Promise.resolve();
    expect(onInvalidate).toHaveBeenCalledTimes(notify ? 1 : 0);

    color = 0xff0000;
    cursorPoint = null;
    cursorListener!();
    expect(sprite.tint).toBe(color);
    preview.destroy();
    await Promise.resolve();
    expect(onInvalidate).toHaveBeenCalledTimes(notify ? 1 : 0);
    expect(textureListener).toBeNull();
    expect(cursorListener).toBeNull();
    if (!notify) expect(queueMicrotask).not.toHaveBeenCalled();
  });

  it("uploads only the tiles a large raster's update touched", () => {
    const tile = MASK_BRUSH_PREVIEW_TILE_SIZE;
    let textureListener: ((dirty?: Rect) => void) | null = null;
    const editorCanvas = { height: tile + 88, width: tile * 2 + 76 };
    const editor = {
      canvas: editorCanvas,
      getCursor: () => ({ mode: "add", point: null, radius: 3 }),
      subscribeCursorUpdates: () => () => undefined,
      subscribeTextureUpdates(listener: (dirty?: Rect) => void) {
        textureListener = listener;
        return () => {
          textureListener = null;
        };
      },
    } as unknown as MaskBrushEditor;
    const draws: Array<{ origin: string; args: number[] }> = [];
    const tileCanvases: HTMLCanvasElement[] = [];
    const createCanvas = (width: number, height: number) => {
      const origin = `${tileCanvases.length}`;
      const canvas = {
        getContext: () => ({
          clearRect: vi.fn(),
          drawImage: (_source: unknown, ...args: number[]) =>
            draws.push({ args, origin }),
        }),
        height,
        width,
      } as unknown as HTMLCanvasElement;
      tileCanvases.push(canvas);
      return canvas;
    };
    const uploads: HTMLCanvasElement[] = [];
    class Source {
      readonly resource: HTMLCanvasElement;
      constructor(options: { resource: HTMLCanvasElement }) {
        this.resource = options.resource;
      }
      destroy = vi.fn();
      update() {
        uploads.push(this.resource);
      }
    }
    class Texture {
      destroy = vi.fn();
    }
    class Sprite {
      alpha = 1;
      height = 0;
      tint = 0;
      width = 0;
      x = 0;
      y = 0;
    }
    class Graphics {
      circle = vi.fn();
      clear = vi.fn();
      stroke = vi.fn();
    }
    const children: unknown[] = [];
    class Container {
      addChild = (...added: unknown[]) => children.push(...added);
    }

    const preview = createPixiMaskBrushPreview({
      CanvasSource: Source as never,
      Container: Container as never,
      Graphics: Graphics as never,
      Sprite: Sprite as never,
      Texture: Texture as never,
      createCanvas,
      preview: { editor },
    });

    expect(tileCanvases.map(({ height, width }) => [width, height])).toEqual([
      [tile, tile],
      [tile, tile],
      [76, tile],
      [tile, 88],
      [tile, 88],
      [76, 88],
    ]);
    const sprites = children.slice(0, -1) as Sprite[];
    expect(sprites.map(({ x, y }) => [x, y])).toEqual([
      [0, 0],
      [tile, 0],
      [tile * 2, 0],
      [0, tile],
      [tile, tile],
      [tile * 2, tile],
    ]);
    draws.length = 0;

    textureListener!({ height: 20, width: 20, x: tile - 10, y: 100 });

    expect(uploads).toEqual([tileCanvases[0], tileCanvases[1]]);
    expect(draws).toEqual([
      { args: [tile - 10, 100, 10, 20, tile - 10, 100, 10, 20], origin: "0" },
      { args: [tile, 100, 10, 20, 0, 100, 10, 20], origin: "1" },
    ]);

    uploads.length = 0;
    textureListener!();
    expect(uploads).toEqual(tileCanvases);

    preview.destroy();
    expect(textureListener).toBeNull();
    expect(tileCanvases.every(({ width }) => width === 0)).toBe(true);
  });
});
