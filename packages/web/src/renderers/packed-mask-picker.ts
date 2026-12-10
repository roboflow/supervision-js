import {
  decodeCompressedRleCounts,
  DetectionPickTarget,
  type DetectionFrame,
  type DetectionMask,
  type DetectionPickOptions,
  type DetectionPickPoint,
  type DetectionPickResult,
} from "supervision-js-core";
import {
  readPackedMaskCoverage,
  type PreparedPackedMaskCoverage,
} from "#render-preparation/packed-mask-coverage";
import type { SerializableMaskInstruction } from "#render-preparation/mask-preparation-worker-protocol";

/** Picks independent prepared coverage without decoding RLE on pointer movement. */
export function pickPackedMaskAtPoint(
  frame: DetectionFrame,
  entries: readonly PreparedPackedMaskCoverage[],
  point: DetectionPickPoint,
  media: { readonly width: number; readonly height: number },
  options: DetectionPickOptions = {},
): DetectionPickResult | null {
  if (media.width <= 0 || media.height <= 0) return null;
  return pickTopmostMask(frame, entries, point, options, (entry) =>
    readPackedMaskCoverage(
      entry,
      (point.x * entry.sourceWidth) / media.width,
      (point.y * entry.sourceHeight) / media.height,
    ),
  );
}

/**
 * Picks what the packed coverage of a frame still being prepared will pick,
 * from the encoded runs: one point test per mask, no raster.
 */
export function pickEncodedMaskAtPoint(
  frame: DetectionFrame,
  instructions: readonly SerializableMaskInstruction[],
  point: DetectionPickPoint,
  media: { readonly width: number; readonly height: number },
  options: DetectionPickOptions = {},
): DetectionPickResult | null {
  if (media.width <= 0 || media.height <= 0) return null;
  return pickTopmostMask(
    frame,
    instructions,
    point,
    options,
    ({ mask, visible }) =>
      mask !== undefined &&
      visible !== false &&
      readEncodedMask(
        mask,
        (point.x * mask.width) / media.width,
        (point.y * mask.height) / media.height,
      ),
  );
}

function pickTopmostMask<Entry extends { readonly detectionIndex: number }>(
  frame: DetectionFrame,
  entries: readonly Entry[],
  point: DetectionPickPoint,
  options: DetectionPickOptions,
  covers: (entry: Entry) => boolean,
): DetectionPickResult | null {
  let result: DetectionPickResult | null = null;
  for (const entry of entries) {
    const detectionIndex = entry.detectionIndex;
    const detection = frame.detections[detectionIndex];
    if (
      !detection ||
      (detection.locked && options.includeLocked === false) ||
      options.filter?.(detection, detectionIndex) === false
    )
      continue;
    if (!covers(entry)) continue;
    const order = detection.zIndex ?? detectionIndex;
    const previousOrder = result?.detection.zIndex ?? result?.detectionIndex;
    if (
      result &&
      previousOrder !== undefined &&
      (previousOrder > order ||
        (previousOrder === order && result.detectionIndex > detectionIndex))
    )
      continue;
    result = {
      detection,
      detectionIndex,
      frame,
      mediaTime: frame.mediaTime,
      point,
      target: DetectionPickTarget.Mask,
    };
  }
  return result;
}

/** Column-major runs that alternate empty and filled, starting empty. */
function readEncodedMask(mask: DetectionMask, x: number, y: number): boolean {
  const column = Math.floor(x);
  const row = Math.floor(y);
  if (column < 0 || row < 0 || column >= mask.width || row >= mask.height)
    return false;
  let remaining = column * mask.height + row;
  let filled = false;
  for (const run of decodeCompressedRleCounts(mask.counts)) {
    if (remaining < run) return filled;
    remaining -= run;
    filled = !filled;
  }
  return false;
}
