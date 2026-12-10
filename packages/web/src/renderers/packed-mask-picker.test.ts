import { describe, expect, it } from "vitest";
import {
  encodeBinaryMask,
  type Detection,
  type DetectionFrame,
  type DetectionPickOptions,
} from "supervision-js-core";
import {
  createPackedMaskCoverage,
  createPackedMaskCoverageEntries,
} from "#render-preparation/packed-mask-coverage";
import type { SerializableMaskInstruction } from "#render-preparation/mask-preparation-worker-protocol";
import {
  pickEncodedMaskAtPoint,
  pickPackedMaskAtPoint,
} from "./packed-mask-picker";

describe("packed mask picking", () => {
  it("picks original identities through holes and eligibility filters across mask resolutions", () => {
    const lower = encodeBinaryMask(new Uint8Array(16).fill(1), 4, 4);
    const upper = encodeBinaryMask(Uint8Array.from([1, 0, 1, 1]), 2, 2);
    const frame: DetectionFrame = {
      mediaTime: 3,
      detections: [
        ...Array.from({ length: 300 }, (_, index) => ({ id: `box-${index}` })),
        { id: "lower", mask: lower, zIndex: 5 },
        { id: "upper", mask: upper, zIndex: 10, locked: true },
      ],
    };
    const entries = [
      createPackedMaskCoverage(lower, 300)!,
      createPackedMaskCoverage(upper, 301)!,
    ];
    const dimensions = { width: 100, height: 100 };
    const pick = (x: number, y: number, options = {}) =>
      pickPackedMaskAtPoint(frame, entries, { x, y }, dimensions, options);
    expect(pick(25, 25)).toMatchObject({
      detection: { id: "upper" },
      detectionIndex: 301,
      mediaTime: 3,
    });
    expect(pick(75, 25)?.detection.id).toBe("lower");
    expect(pick(25, 25, { includeLocked: false })?.detection.id).toBe("lower");
    expect(
      pick(25, 25, {
        filter: (_detection: unknown, index: number) => index !== 301,
      })?.detection.id,
    ).toBe("lower");
    expect(pick(-1, 25)).toBeNull();
    expect(pick(100, 100)).toBeNull();
    const tied = {
      ...frame,
      detections: frame.detections.map((detection) => ({
        ...detection,
        zIndex: 5,
      })),
    };
    expect(
      pickPackedMaskAtPoint(
        tied,
        [...entries].reverse(),
        { x: 25, y: 25 },
        dimensions,
      )?.detection.id,
    ).toBe("upper");
  });
});

describe("encoded mask picking", () => {
  function seeded(seed: number) {
    return () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** An ellipse, a third of them with a hole, anywhere on the mask grid. */
  function ellipse(width: number, height: number, next: () => number) {
    const rx = width * (0.05 + next() * 0.25);
    const ry = height * (0.05 + next() * 0.25);
    const cx = next() * width;
    const cy = next() * height;
    const hole = next() < 0.33 ? 0.5 : 0;
    const data = new Uint8Array(width * height);
    for (let y = 0; y < height; y += 1)
      for (let x = 0; x < width; x += 1) {
        const r = ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2;
        if (r < 1 && r >= hole ** 2) data[y * width + x] = 1;
      }
    return encodeBinaryMask(data, width, height);
  }

  it.each([
    [1, 200, 150, 400, 300],
    [2, 200, 150, 333, 251],
    [3, 97, 61, 97, 61],
    [4, 160, 120, 640, 480],
  ])(
    "picks what the prepared coverage picks (seed %i, masks %ix%i, media %ix%i)",
    (seed, maskWidth, maskHeight, mediaWidth, mediaHeight) => {
      const next = seeded(seed);
      const detections: Detection[] = Array.from({ length: 40 }, (_, index) => {
        const zRoll = next();
        return {
          id: `d${index}`,
          // Every fifth detection has no mask.
          ...(index % 5 === 4
            ? { rect: { x: 1, y: 1, width: 4, height: 4 } }
            : { mask: ellipse(maskWidth, maskHeight, next) }),
          // Ties, negatives and missing values.
          ...(zRoll < 0.3
            ? { zIndex: Math.floor(next() * 3) }
            : zRoll < 0.4
              ? { zIndex: -1 }
              : {}),
          ...(next() < 0.15 ? { locked: true } : {}),
        };
      });
      const frame: DetectionFrame = { detections, mediaTime: 2 };
      // A style that hides some, draws some invisibly, swaps the mask of
      // some and gives one a polygon.
      const instructions = detections.flatMap(
        (detection, detectionIndex): SerializableMaskInstruction[] => {
          if (!detection.mask || detectionIndex % 7 === 3) return [];
          const paint = { alpha: 0.5, color: 0xff0000, detectionIndex };
          if (detectionIndex === 8)
            return [
              {
                ...paint,
                polygon: { height: maskHeight, points: [], width: maskWidth },
              },
            ];
          return [
            {
              ...paint,
              mask:
                detectionIndex % 13 === 6
                  ? ellipse(maskWidth, maskHeight, next)
                  : detection.mask,
              visible: detectionIndex % 11 !== 5,
            },
          ];
        },
      );
      const entries = createPackedMaskCoverageEntries(instructions);
      const media = { width: mediaWidth, height: mediaHeight };
      const optionSets: DetectionPickOptions[] = [
        {},
        { includeLocked: false },
        { filter: (_detection, index) => index % 3 !== 0 },
      ];
      let hits = 0;
      for (let sample = 0; sample < 100; sample += 1) {
        // Some points fall outside the media.
        const point = {
          x: next() * mediaWidth * 1.1 - mediaWidth * 0.05,
          y: next() * mediaHeight * 1.1 - mediaHeight * 0.05,
        };
        for (const options of optionSets) {
          const packed = pickPackedMaskAtPoint(
            frame,
            entries,
            point,
            media,
            options,
          );
          expect(
            pickEncodedMaskAtPoint(frame, instructions, point, media, options),
          ).toEqual(packed);
          if (packed) hits += 1;
        }
      }
      expect(hits).toBeGreaterThan(100);
    },
  );
});
