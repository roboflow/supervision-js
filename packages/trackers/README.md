# supervision-js-trackers

Multi-object tracking engines for JavaScript and TypeScript: SORT, ByteTrack,
C-BIoU, and OC-SORT. They give each detection a stable tracker ID across
frames.

The package is platform-neutral and has no runtime dependencies. It uses no
DOM, worker, or Node.js APIs, so it runs in browsers, workers, Node.js, and
React Native alike. It ships as ES modules with TypeScript declarations.
CommonJS code can also `require()` it on Node.js 20.19+ (20.x), 22.12+ or 23+,
where `require(esm)` is unflagged. Node.js 22.0 to 22.11 can only `import` it.

The browser package [`supervision`](https://www.npmjs.com/package/supervision)
bundles these engines behind its detection post-processors. Install this
package directly when you track plain boxes without the rendering stack, for
example on a server.

## Install

```sh
npm install supervision-js-trackers
```

## Usage

A tracker takes lightweight observations: an axis-aligned `rect`, an optional
`confidence`, and a `detectionIndex` that points back into your own detection
list. `update(detections, frameIndex)` returns which detections got which
tracker ID on that frame. Tracker IDs start at `0`.

```ts
import { createCBIoUTracker } from "supervision-js-trackers";

const tracker = createCBIoUTracker({ frameRate: 30 });

const frames = [
  [
    {
      detectionIndex: 0,
      confidence: 0.9,
      rect: { x: 10, y: 10, width: 40, height: 80 },
    },
  ],
  [
    {
      detectionIndex: 0,
      confidence: 0.88,
      rect: { x: 14, y: 11, width: 40, height: 80 },
    },
  ],
];

frames.forEach((detections, frameIndex) => {
  const { assignments } = tracker.update(detections, frameIndex);

  for (const { detectionIndex, trackerId } of assignments) {
    console.log(
      `frame ${frameIndex}: detection ${detectionIndex} -> track ${trackerId}`,
    );
  }
});
```

Pass every frame in order, including frames with no detections (`[]`), so lost
tracks age correctly. `frameIndex` lets the tracker account for skipped frames.
Call `tracker.reset()` before you track a new video.

A detection that is not matched to a confirmed track gets no assignment. Use
`activeTrackCount` and `confirmedTrackCount` on the update result for
diagnostics.

## Trackers

| Factory                    | Algorithm                                                 |
| -------------------------- | --------------------------------------------------------- |
| `createSortTracker()`      | SORT: Kalman motion model and IoU matching.               |
| `createByteTrackTracker()` | ByteTrack: also associates low-confidence detections.     |
| `createCBIoUTracker()`     | C-BIoU: buffered IoU, robust to fast or irregular motion. |
| `createOCSortTracker()`    | OC-SORT: observation-centric recovery after occlusions.   |

Each factory takes an optional options object, such as `lostTrackBuffer`,
`frameRate`, `minimumConsecutiveFrames`, and IoU or confidence thresholds. The
exported TypeScript types (`SortTrackingOptions`, `CBIoUTrackingOptions`, and
so on) list every option.

The engines follow the reference implementations in
[`roboflow/trackers`](https://github.com/roboflow/trackers).

## License

MIT
