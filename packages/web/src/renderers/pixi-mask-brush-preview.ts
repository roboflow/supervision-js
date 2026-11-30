import type { MaskBrushPreviewOptions } from "#editing/mask-brush-editor";
import type {
  CanvasSource as PixiCanvasSource,
  Container as PixiContainer,
  Graphics as PixiGraphics,
  Sprite as PixiSprite,
  Texture as PixiTexture,
} from "pixi.js";
import type { Rect } from "supervision-js-core";

import { resolveScreenLength } from "./pixi-path";

/**
 * Edge of one uploaded tile. A texture upload sends its whole source, so a
 * raster the size of the media is split into tiles and a brush update uploads
 * only the tiles it touched, keeping each frame's cost to the brush's size
 * rather than the image's.
 */
export const MASK_BRUSH_PREVIEW_TILE_SIZE = 512;

export interface PixiMaskBrushPreview {
  readonly display: PixiContainer;
  setViewportScale(scale: number): void;
  destroy(): void;
}

interface PreviewTile {
  readonly context: CanvasRenderingContext2D | null;
  readonly height: number;
  readonly resource: HTMLCanvasElement;
  readonly source: PixiCanvasSource;
  readonly sprite: PixiSprite;
  readonly texture: PixiTexture;
  readonly width: number;
  readonly x: number;
  readonly y: number;
}

export function createPixiMaskBrushPreview(options: {
  readonly preview: MaskBrushPreviewOptions;
  readonly onInvalidate?: () => void;
  readonly CanvasSource: new (options: {
    dynamic: boolean;
    height: number;
    resource: HTMLCanvasElement;
    width: number;
  }) => PixiCanvasSource;
  readonly Container: new () => PixiContainer;
  readonly Graphics: new () => PixiGraphics;
  readonly Sprite: new (options: { texture: PixiTexture }) => PixiSprite;
  readonly Texture: new (options: {
    dynamic: boolean;
    source: PixiCanvasSource;
  }) => PixiTexture;
  readonly createCanvas?: (width: number, height: number) => HTMLCanvasElement;
}): PixiMaskBrushPreview {
  const { editor } = options.preview;
  const tiles = createTiles();
  const cursor = new options.Graphics();
  const display = new options.Container();
  let viewportScale = 1;
  let isDestroyed = false;
  let invalidationQueued = false;

  display.addChild(...tiles.map((tile) => tile.sprite), cursor);

  const updateTexture = (dirty?: Rect) => {
    applyTint();
    for (const tile of tiles) {
      const region = dirty ? intersectTile(tile, dirty) : tile;
      if (!region) continue;
      copyIntoTile(tile, region);
      tile.source.update();
    }
    scheduleInvalidation();
  };
  const unsubscribeTexture = editor.subscribeTextureUpdates(updateTexture);
  const unsubscribeCursor = editor.subscribeCursorUpdates(() => {
    drawCursor();
    scheduleInvalidation();
  });
  drawCursor();

  return {
    display,
    setViewportScale(scale) {
      viewportScale = scale;
      drawCursor();
    },
    destroy() {
      isDestroyed = true;
      unsubscribeCursor();
      unsubscribeTexture();
      for (const tile of tiles) {
        tile.texture.destroy();
        tile.source.destroy();
        if (tile.context) {
          // Release the tile's backing store now rather than at collection.
          tile.resource.width = 0;
          tile.resource.height = 0;
        }
      }
    },
  };

  function createTiles(): PreviewTile[] {
    const { width, height } = editor.canvas;
    const tileSize = MASK_BRUSH_PREVIEW_TILE_SIZE;
    // A raster that fits one tile uploads straight from the editor's canvas.
    if (width <= tileSize && height <= tileSize) {
      return [createTile(0, 0, width, height, editor.canvas, null)];
    }
    const createCanvas =
      options.createCanvas ??
      ((tileWidth: number, tileHeight: number) => {
        const canvas = document.createElement("canvas");
        canvas.width = tileWidth;
        canvas.height = tileHeight;
        return canvas;
      });
    const created: PreviewTile[] = [];
    for (let y = 0; y < height; y += tileSize) {
      for (let x = 0; x < width; x += tileSize) {
        const tileWidth = Math.min(tileSize, width - x);
        const tileHeight = Math.min(tileSize, height - y);
        const resource = createCanvas(tileWidth, tileHeight);
        // WebGPU rejects uploading a canvas that has no context, so every
        // tile gets one before the renderer first uploads it.
        const context = resource.getContext("2d");
        if (!context) throw new Error("Unable to create mask brush tile.");
        const tile = createTile(x, y, tileWidth, tileHeight, resource, context);
        copyIntoTile(tile, tile);
        created.push(tile);
      }
    }
    return created;
  }

  function createTile(
    x: number,
    y: number,
    width: number,
    height: number,
    resource: HTMLCanvasElement,
    context: CanvasRenderingContext2D | null,
  ): PreviewTile {
    const source = new options.CanvasSource({
      dynamic: true,
      height,
      resource,
      width,
    });
    const texture = new options.Texture({ dynamic: true, source });
    const sprite = new options.Sprite({ texture });
    sprite.x = x;
    sprite.y = y;
    sprite.width = width;
    sprite.height = height;
    sprite.alpha = options.preview.alpha ?? 0.4;
    return { context, height, resource, source, sprite, texture, width, x, y };
  }

  function copyIntoTile(tile: PreviewTile, region: Rect) {
    if (!tile.context) return;
    const x = region.x - tile.x;
    const y = region.y - tile.y;
    tile.context.clearRect(x, y, region.width, region.height);
    tile.context.drawImage(
      editor.canvas,
      region.x,
      region.y,
      region.width,
      region.height,
      x,
      y,
      region.width,
      region.height,
    );
  }

  function applyTint() {
    const tint = options.preview.color ?? 0x22c55e;
    for (const tile of tiles) tile.sprite.tint = tint;
  }

  function scheduleInvalidation() {
    const onInvalidate = options.onInvalidate;
    if (!onInvalidate || isDestroyed || invalidationQueued) return;
    invalidationQueued = true;
    queueMicrotask(() => {
      invalidationQueued = false;
      if (!isDestroyed) onInvalidate();
    });
  }

  function drawCursor() {
    applyTint();
    cursor.clear();
    const state = editor.getCursor();
    if (!state.point) return;
    cursor.circle(state.point.x, state.point.y, state.radius);
    cursor.stroke({
      alpha: 1,
      color: options.preview.cursorColor ?? 0xffffff,
      width: resolveScreenLength(1, viewportScale),
    });
  }
}

/** The part of `dirty` inside `tile`, on whole pixels, or null when disjoint. */
function intersectTile(tile: PreviewTile, dirty: Rect): Rect | null {
  const left = Math.max(tile.x, Math.floor(dirty.x));
  const top = Math.max(tile.y, Math.floor(dirty.y));
  const right = Math.min(tile.x + tile.width, Math.ceil(dirty.x + dirty.width));
  const bottom = Math.min(
    tile.y + tile.height,
    Math.ceil(dirty.y + dirty.height),
  );
  return right <= left || bottom <= top
    ? null
    : { height: bottom - top, width: right - left, x: left, y: top };
}
