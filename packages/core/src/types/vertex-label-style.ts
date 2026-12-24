import type { Detection, KeypointVisibility, Point } from "#types/detections";
import type { LabelDrawInstruction } from "#types/label-style";
import type { AnnotationStyleContext } from "#types/style";

export type VertexLabelStyleContext = AnnotationStyleContext;

/**
 * Context for resolving one keypoint's label. Extends the detection's style
 * context with the keypoint being labeled.
 */
export interface VertexLabelContext extends VertexLabelStyleContext {
  /** Index of the keypoint in `detection.keypoints.points`. */
  readonly keypointIndex: number;
  /** Keypoint position in media pixels. */
  readonly point: Point;
  readonly visibility: KeypointVisibility;
  /** Vertex name from the class's skeleton definition, when one is given. */
  readonly vertexName?: string;
}

/**
 * Vertex label presentation contract.
 *
 * The `supervision-js` equivalent of a vertex label annotator: it converts the
 * keypoints of one detection into one label instruction per labeled keypoint.
 * Each instruction is an ordinary label anchored to its keypoint, so it draws,
 * hovers and picks like any other label.
 */
export interface VertexLabelStyle {
  resolve(
    detection: Detection,
    context: VertexLabelStyleContext,
  ): readonly LabelDrawInstruction[] | undefined;
}
