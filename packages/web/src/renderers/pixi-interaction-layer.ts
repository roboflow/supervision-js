import {
  createDetectionPickKey,
  followDetectionPickAcrossFrames,
  haveSameDetectionPickIdentities,
  pickDetectionAtPoint,
  rebaseDetectionPickToFrame,
  getDetectionRect,
  getAnnotationHandles,
  pickAnnotationHandle,
  AnnotationGestureStateKind,
  AnnotationHandleKind,
  centerRectToTopLeftRect,
} from "supervision-js-core";
import type { BufferedDetectionTimeline } from "supervision-js-core";
import type { DetectionFrame } from "supervision-js-core";
import type { Detection } from "supervision-js-core";
import type {
  DetectionPickOptions,
  DetectionPickPoint,
  DetectionPickResult,
  DetectionSelectionOptions,
  MediaInteractionOptions,
  AnnotationEditingEngine,
  AnnotationPointerInput,
  AnnotationModifierKeys,
  AnnotationHandleDefinition,
} from "supervision-js-core";
import { DetectionPickTarget, MediaInteractionMode } from "supervision-js-core";

const DEFAULT_PICK_PADDING = 4;
const POINT_PRECISE_PICK_TARGETS = new Set([
  DetectionPickTarget.Keypoint,
  DetectionPickTarget.Edge,
  DetectionPickTarget.Polyline,
]);

type ContainerConstructor = new () => PixiInteractionContainer;
type RectangleConstructor = new (
  x: number,
  y: number,
  width: number,
  height: number,
) => unknown;

type InteractionEventName =
  | "pointermove"
  | "globalpointermove"
  | "pointerout"
  | "pointertap"
  | "pointerdown"
  | "pointerup"
  | "pointerupoutside";

type PixiInteractionContainer = {
  cursor?: string;
  eventMode?: string;
  hitArea?: unknown;
  addChild(...children: unknown[]): unknown;
  on(
    eventName: InteractionEventName,
    handler: (event: PixiInteractionPointerEvent) => void,
  ): unknown;
};

type PixiInteractionPointerEvent = {
  getLocalPosition(container: PixiInteractionContainer): DetectionPickPoint;
  readonly altKey?: boolean;
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  readonly shiftKey?: boolean;
  readonly pointerId?: number;
  readonly button?: number;
  readonly buttons?: number;
  readonly detail?: number;
  readonly timeStamp?: number;
  readonly nativeEvent?: { readonly timeStamp: number } | Touch;
};

export interface PixiInteractionLayerState {
  readonly hoveredPick: DetectionPickResult | null;
  readonly selectedPick: DetectionPickResult | null;
  readonly selectedPicks: readonly DetectionPickResult[];
  readonly marqueeRect: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  } | null;
  readonly pointerPoint: DetectionPickPoint | null;
}

export interface PixiInteractionLayer {
  createDisplay(dimensions: {
    readonly width: number;
    readonly height: number;
  }): PixiInteractionContainer;
  setHandleBounds(
    bounds:
      | {
          readonly left: number;
          readonly top: number;
          readonly right: number;
          readonly bottom: number;
        }
      | undefined,
  ): void;
  drawFrame(mediaTime: number): void;
  setSelectedDetection(
    selection: DetectionSelectionOptions | null,
  ): DetectionPickResult | null;
  getState(): PixiInteractionLayerState;
  /**
   * The primary selection's handle at a media point, as a press would grab it.
   * Undefined without an editing engine, since no press grabs a handle then.
   */
  getSelectedHandleAt(
    point: DetectionPickPoint,
  ): AnnotationHandleDefinition | undefined;
  cycleSelection(direction?: 1 | -1): DetectionPickResult | null;
  pointerCancel(pointerId: number): void;
  pointerCaptureLost(
    pointerId: number,
    buttons?: number,
    timeStamp?: number,
  ): void;
  pointerUpFallback(pointerId: number): void;
  viewportChanged(): void;
  setModifiers(modifiers: AnnotationModifierKeys): void;
  destroy(): void;
}

export function createPixiInteractionLayer(options: {
  readonly Container: ContainerConstructor;
  readonly Rectangle: RectangleConstructor;
  readonly canInteract: () => boolean;
  readonly detectionTimeline: BufferedDetectionTimeline;
  readonly interaction: MediaInteractionOptions;
  readonly canPickDetection?: (detection: Detection) => boolean;
  readonly onStateChange?: (state: PixiInteractionLayerState) => void;
  readonly pickMaskDetectionAtPoint?: (
    point: DetectionPickPoint,
    mediaTime: number,
    pickOptions?: DetectionPickOptions,
  ) => DetectionPickResult | null;
  readonly pickLabelDetectionAtPoint?: (
    point: DetectionPickPoint,
    mediaTime: number,
    accept?: (pick: DetectionPickResult) => boolean,
  ) => DetectionPickResult | null;
  readonly editingEngine?: AnnotationEditingEngine;
  readonly getViewportScale?: () => number;
  readonly mediaToScreen?: (point: DetectionPickPoint) => DetectionPickPoint;
  readonly screenToMedia?: (point: DetectionPickPoint) => DetectionPickPoint;
  readonly getMediaDimensions?: () => {
    readonly width: number;
    readonly height: number;
  };
  readonly capturePointer?: (pointerId: number) => void;
  readonly releasePointer?: (pointerId: number) => void;
}): PixiInteractionLayer {
  const mode = options.interaction.mode ?? MediaInteractionMode.PausedOnly;
  const pickPadding = options.interaction.padding ?? DEFAULT_PICK_PADDING;
  let container: PixiInteractionContainer | undefined;
  let displayDimensions:
    { readonly width: number; readonly height: number } | undefined;
  let currentMediaTime = 0;
  let hoveredPick: DetectionPickResult | null = null;
  let hoveredPickKey: string | null = null;
  let selectedPick: DetectionPickResult | null = null;
  let selectedPicks: DetectionPickResult[] = [];
  let marqueeStart: DetectionPickPoint | null = null;
  let marqueeRect: PixiInteractionLayerState["marqueeRect"] = null;
  let pointerPoint: DetectionPickPoint | null = null;
  let editingPointer: {
    input: AnnotationPointerInput;
    screen: DetectionPickPoint;
  } | null = null;
  const handledPresses = new Map<number | undefined, AnnotationPointerInput>();
  let suppressedTap: AnnotationPointerInput | null = null;
  /**
   * The selection a press applies if it ends as a click, leaving the shape
   * where it was. A Shift press on a selected box's resize handle deselects
   * its pick, or adds it when it was not selected; a press on a member of a
   * group move selects that member alone.
   */
  let clickSelection: {
    readonly input: AnnotationPointerInput;
    readonly pick: DetectionPickResult;
    readonly kind: "deselect" | "add" | "select";
    /** The selection at the press, which a `select` replaces only if unchanged. */
    readonly selection?: readonly DetectionPickResult[];
  } | null = null;
  let defaultPress: {
    kind: "editing" | "marquee";
    input: AnnotationPointerInput;
  } | null = null;
  let captureReleased = false;
  let captureReleaseTime = -Infinity;
  let activeFrame: DetectionFrame | undefined;
  let isDestroyed = false;
  const unsubscribeEditing = options.editingEngine?.subscribe((state) => {
    if (state.kind === AnnotationGestureStateKind.Idle) editingPointer = null;
    const press = defaultPress;
    if (press?.kind !== "editing") return;
    if (
      state.kind === AnnotationGestureStateKind.Idle ||
      (press.input.pointerId !== undefined &&
        state.pointerId !== press.input.pointerId)
    )
      retirePress(press);
  });

  return {
    createDisplay({ width, height }) {
      displayDimensions = { width, height };
      container = new options.Container();
      container.eventMode = "static";
      container.cursor = "default";
      container.hitArea = new options.Rectangle(0, 0, width, height);
      container.on("pointermove", handlePointerMove);
      container.on("globalpointermove", handleGlobalPointerMove);
      container.on("pointerout", handlePointerOut);
      container.on("pointertap", handlePointerTap);
      container.on("pointerdown", handlePointerDown);
      container.on("pointerup", handlePointerUp);
      container.on("pointerupoutside", handlePointerUp);

      return container;
    },

    setHandleBounds(bounds) {
      if (!container || !displayDimensions) return;
      const left = Math.min(0, bounds?.left ?? 0);
      const top = Math.min(0, bounds?.top ?? 0);
      container.hitArea = new options.Rectangle(
        left,
        top,
        Math.max(displayDimensions.width, bounds?.right ?? 0) - left,
        Math.max(displayDimensions.height, bounds?.bottom ?? 0) - top,
      );
    },

    drawFrame(mediaTime) {
      currentMediaTime = mediaTime;
      activeFrame = options.detectionTimeline.selectFrame(mediaTime);

      if (canHandleInteraction()) {
        clearStalePicks(activeFrame);
        return;
      }

      pointerPoint = null;
      marqueeRect = null;
      setHoveredPick(null);

      if (isDestroyed || mode === MediaInteractionMode.Disabled) {
        setSelectedPick(null);
        return;
      }

      // Paused-only interaction gates new picks during playback, but an
      // existing selection keeps following its detection so selection-driven
      // presentation such as focus survives frame advances.
      followSelectedPicks(activeFrame);
    },

    setSelectedDetection(selection) {
      if (selection === null) {
        setSelectedPick(null);
        return null;
      }

      if (!canHandleInteraction()) {
        setSelectedPick(null);
        return null;
      }

      const nextPicks = selection.detectionIds
        ? [...new Set(selection.detectionIds)].flatMap((detectionId) => {
            const pick = createPickFromSelection({
              detectionId,
              mediaTime: selection.mediaTime,
              point: selection.point,
              target: selection.target,
            });
            return pick ? [pick] : [];
          })
        : [createPickFromSelection(selection)].filter(
            (pick): pick is DetectionPickResult => pick !== null,
          );

      setSelectedPicks(nextPicks);

      return nextPicks.at(-1) ?? null;
    },

    getState() {
      return createState();
    },

    getSelectedHandleAt(point) {
      return options.editingEngine ? selectedHandleAt(point) : undefined;
    },

    cycleSelection(direction = 1) {
      const visibleDetections = activeFrame?.detections.flatMap(
        (detection, detectionIndex) =>
          canPickDetection(detection) ? [{ detection, detectionIndex }] : [],
      );
      if (!activeFrame || !visibleDetections?.length) return null;
      const currentVisibleIndex = visibleDetections.findIndex(
        ({ detectionIndex }) => detectionIndex === selectedPick?.detectionIndex,
      );
      const nextVisibleIndex =
        (currentVisibleIndex + direction + visibleDetections.length) %
        visibleDetections.length;
      const { detection, detectionIndex } =
        visibleDetections[nextVisibleIndex]!;
      const next = createPickFromSelection({
        detectionIndex,
        point: getDetectionCenter(detection),
      });
      setSelectedPick(next);
      return next;
    },

    pointerCancel,
    pointerCaptureLost(pointerId, buttons = 1, timeStamp) {
      if (
        !defaultPress ||
        !samePointer(defaultPress.input, { pointerId }) ||
        handledPresses.has(pointerId)
      )
        return;
      if (buttons === 0) {
        // Chrome may deliver pointerup in a later task. Keep the release pending
        // rather than racing it with a timer that rolls the edit back.
        captureReleased = true;
        captureReleaseTime = timeStamp ?? -Infinity;
      } else {
        pointerCancel(pointerId);
      }
    },
    pointerUpFallback: deferPressRetirement,
    setModifiers(modifiers) {
      if (editingPointer)
        editingPointer.input = {
          ...editingPointer.input,
          shiftKey: modifiers.shiftKey ?? false,
          altKey: modifiers.altKey ?? false,
          ctrlKey: modifiers.ctrlKey ?? false,
          metaKey: modifiers.metaKey ?? false,
        };
      options.editingEngine?.setModifiers?.(modifiers);
    },
    viewportChanged() {
      const engine = options.editingEngine;
      const state = engine?.getState();
      if (
        !container ||
        !engine ||
        !editingPointer ||
        captureReleased ||
        !canHandleInteraction() ||
        !state ||
        ![
          AnnotationGestureStateKind.Creating,
          AnnotationGestureStateKind.Resizing,
          AnnotationGestureStateKind.Rotating,
        ].includes(state.kind) ||
        !samePointer(editingPointer.input, {
          pointerId: state.pointerId ?? undefined,
        })
      )
        return;

      const point =
        options.screenToMedia?.(editingPointer.screen) ?? editingPointer.screen;
      const previous = editingPointer.input.point;
      if (point.x === previous.x && point.y === previous.y) return;
      // A viewport transform moves the media beneath a stationary pointer.
      // Reproject the accepted input; never retain Pixi's pooled event.
      const input = {
        ...editingPointer.input,
        point: { x: point.x, y: point.y },
      };
      editingPointer.input = input;
      pointerPoint = input.point;
      updateCursor(input.point);
      engine.pointerMove(input);
      notifyStateChange();
    },
    destroy() {
      isDestroyed = true;
      handledPresses.clear();
      unsubscribeEditing?.();
      if (defaultPress) pointerCancel(defaultPress.input.pointerId);
      suppressedTap = null;
      setHoveredPick(null);
      setSelectedPick(null);
    },
  };

  function handlePointerMove(event: PixiInteractionPointerEvent) {
    if (isOtherPressPointer(event)) return;
    if (retireReleasedPress(event)) return;
    if (!canHandleInteraction()) {
      setHoveredPick(null);
      return;
    }

    const editingEngine = options.editingEngine;
    // Pixi emits local and global moves inside the hit area. Marquees and
    // editing use the global route to keep moving outside.
    if (
      defaultPress?.kind === "marquee" ||
      (editingEngine &&
        editingEngine.getState().kind !== AnnotationGestureStateKind.Idle)
    ) {
      return;
    }

    pointerPoint = getPoint(event);
    updateCursor(pointerPoint);

    const hoverChanged = setHoveredPick(
      selectedKeypointPickAt(pointerPoint) ?? pickFromPointerEvent(event),
    );
    if (!hoverChanged && editingEngine?.hasCreationTool()) {
      notifyStateChange();
    }
  }

  function handleGlobalPointerMove(event: PixiInteractionPointerEvent) {
    if (isOtherPressPointer(event)) return;
    if (retireReleasedPress(event)) return;
    if (defaultPress?.kind === "marquee") {
      if (!canHandleInteraction() || !marqueeStart) return;
      pointerPoint = getPoint(event);
      updateCursor(pointerPoint);
      if (
        Math.hypot(
          pointerPoint.x - marqueeStart.x,
          pointerPoint.y - marqueeStart.y,
        ) >= 4
      ) {
        marqueeRect = rectFromPoints(marqueeStart, pointerPoint);
        options.interaction.onMarqueeChange?.(marqueeRect);
        notifyStateChange();
      }
      return;
    }
    const editingEngine = options.editingEngine;
    const state = editingEngine?.getState();
    if (
      !editingEngine ||
      handledPresses.has(event.pointerId) ||
      !state ||
      state.kind === AnnotationGestureStateKind.Idle ||
      !canHandleInteraction() ||
      isOtherEditingPointer(event)
    ) {
      return;
    }

    pointerPoint = getPoint(event);
    updateCursor(pointerPoint);
    const input = toPointerInput(event, pointerPoint);
    rememberEditingPointer(input);
    editingEngine.pointerMove(input);
    notifyStateChange();
  }

  function handlePointerOut() {
    const hadPointer = pointerPoint !== null;
    pointerPoint = null;
    const hoverChanged = setHoveredPick(null);
    if (
      !hoverChanged &&
      hadPointer &&
      options.editingEngine?.hasCreationTool()
    ) {
      notifyStateChange();
    }
  }

  function handlePointerTap(event: PixiInteractionPointerEvent) {
    if (handledPresses.delete(event.pointerId)) return;
    if (isOtherPressPointer(event) || isOtherEditingPointer(event)) return;
    if (suppressedTap && samePointer(suppressedTap, event)) {
      suppressedTap = null;
      return;
    }
    if (!canHandleInteraction()) {
      return;
    }

    if (!isMediaPoint(getPoint(event))) return;
    const pick = pickFromPointerEvent(event);
    if (options.interaction.multiSelect && event.shiftKey) {
      toggleSelectedPick(pick);
    } else {
      setSelectedPick(pick);
    }
  }

  function handlePointerDown(event: PixiInteractionPointerEvent) {
    if (captureReleased) pointerCancel(defaultPress?.input.pointerId);
    handledPresses.delete(event.pointerId);
    if (suppressedTap && samePointer(suppressedTap, event))
      suppressedTap = null;
    if (
      !canHandleInteraction() ||
      isOtherPressPointer(event) ||
      isOtherEditingPointer(event)
    )
      return;
    clickSelection = null;
    const point = getPoint(event);
    const input = toPointerInput(event, point);
    pointerPoint = point;
    const pick = pickFromPointerEvent(event);
    const selected = selectedPick?.detection;
    const handle = selected
      ? pickAnnotationHandle(getHandles(selected), point)
      : undefined;

    if (
      options.interaction.onPointerPress?.({
        input,
        pick,
        selectedHandle:
          handle && selectedPick ? { pick: selectedPick, handle } : null,
      }) === "handled"
    ) {
      handledPresses.set(event.pointerId, input);
      return;
    }

    // The expanded hit surface exposes selected controls, not new background.
    // Hosts still receive the press before the default media boundary applies.
    if ((!handle || !options.editingEngine) && !isMediaPoint(point)) {
      suppressedTap = input;
      return;
    }

    if (
      options.editingEngine &&
      (handle || pick || options.editingEngine.hasCreationTool())
    ) {
      if (
        handle?.kind === AnnotationHandleKind.Vertex &&
        handle.geometryIndex !== undefined &&
        selected &&
        (event.button === 2 || event.shiftKey)
      ) {
        options.editingEngine.deleteVertex(selected, handle.geometryIndex);
        if (event.button === undefined || event.button === 0)
          suppressedTap = input;
        notifyStateChange();
        return;
      }

      // Editing gestures are primary-pointer gestures. Do not suppress a
      // browser's secondary-pointer behavior when there is no vertex-delete
      // action to perform.
      if (event.button !== undefined && event.button !== 0) {
        return;
      }

      const engine = options.editingEngine;
      const togglesSelection =
        options.interaction.multiSelect &&
        event.shiftKey &&
        handle?.kind !== AnnotationHandleKind.Rotate &&
        pick &&
        !engine.hasCreationTool() &&
        engine.getState().kind === AnnotationGestureStateKind.Idle;
      // Shift on a box's resize handle resizes the box about its center, so
      // the selection toggles only if the press ends without moving it.
      const resizesFromCenter =
        handle?.kind === AnnotationHandleKind.Resize &&
        selected?.rect !== undefined;
      if (togglesSelection && !resizesFromCenter) {
        // Selection modifiers must run before the editing engine captures a
        // move. The following pointertap belongs to this same toggle.
        toggleSelectedPick(pick);
        suppressedTap = input;
        return;
      }
      clickSelection =
        togglesSelection && pick
          ? {
              input,
              pick,
              kind: isSelectedPick(pick) ? "deselect" : "add",
            }
          : null;

      // A press on a member of a multi-selection moves the whole selection.
      const companions =
        pick &&
        !handle &&
        !event.shiftKey &&
        engine.beginMove &&
        !pick.detection.locked &&
        !pick.detection.mask &&
        !engine.hasCreationTool()
          ? groupCompanions(pick)
          : null;
      const selects = pick && !handle && !engine.hasCreationTool();
      // Keep selection owned by this layer. The editing engine deliberately
      // treats a click as a cancelled move, so it cannot establish selection
      // itself; selecting here also makes resize handles available on the next
      // gesture.
      if (selects && !companions) setSelectedPick(pick);
      const press = { kind: "editing" as const, input };
      defaultPress = press;
      rememberEditingPointer(input);
      if (handle && selected) {
        engine.beginHandleDrag(selected, handle, input);
      } else if (pick && companions) {
        engine.beginMove!(pick, input, companions);
      } else {
        engine.pointerDown(input, pick);
      }
      // A group the engine moves keeps its selection unless the press ends
      // as a click; an engine that moves the member alone selects it now.
      if (selects && companions) {
        if (engine.getState().groupPreviews)
          clickSelection = {
            input,
            pick,
            kind: "select",
            selection: selectedPicks,
          };
        else setSelectedPick(pick);
      }
      if (defaultPress === press) capturePress(press);
      suppressedTap = input;
      notifyStateChange();
      return;
    }

    if (options.interaction.multiSelect && !pick) {
      const press = { kind: "marquee" as const, input };
      defaultPress = press;
      marqueeStart = point;
      marqueeRect = null;
      capturePress(press);
    }
  }

  function handlePointerUp(event: PixiInteractionPointerEvent) {
    if (handledPresses.has(event.pointerId)) {
      deferPressRetirement(event.pointerId);
      return;
    }
    if (isOtherPressPointer(event) || isOtherEditingPointer(event)) return;
    const press = defaultPress;
    defaultPress = null;
    captureReleased = false;
    const completedRect = press?.kind === "marquee" ? marqueeRect : null;
    if (press?.kind === "marquee") {
      marqueeStart = null;
      marqueeRect = null;
    }
    const tap = suppressedTap;
    if (tap && samePointer(tap, event)) {
      queueMicrotask(() => {
        if (suppressedTap === tap) suppressedTap = null;
      });
    }
    const editingEngine = options.editingEngine;
    const click = clickSelection;
    clickSelection = null;
    if (
      editingEngine &&
      editingEngine.getState().kind !== AnnotationGestureStateKind.Idle
    ) {
      const before = editingEngine.getState();
      const input = toPointerInput(event, getPoint(event));
      rememberEditingPointer(input);
      editingEngine.pointerUp(input);
      // A shape or handle that never moved leaves no preview: the press was
      // a click. Frames may have changed since the press, so it removes what
      // the selection holds of that detection now, or adds or selects it as
      // the frame has it.
      if (
        click &&
        samePointer(click.input, event) &&
        (before.kind === AnnotationGestureStateKind.Moving ||
          before.kind === AnnotationGestureStateKind.Resizing) &&
        before.preview === null
      ) {
        if (click.kind === "deselect") {
          // Compared by index in the candidate's own frame, so another
          // selected detection that shares the id stays.
          const kept = selectedPicks.filter(
            (candidate) =>
              candidate.detectionIndex !==
              (candidate.frame === click.pick.frame
                ? click.pick
                : followDetectionPickAcrossFrames(click.pick, candidate.frame)
              )?.detectionIndex,
          );
          if (kept.length !== selectedPicks.length) setSelectedPicks(kept);
        } else {
          const current = filterPick(
            followDetectionPickAcrossFrames(click.pick, activeFrame),
          );
          if (current && click.kind === "add") toggleSelectedPick(current);
          // A selection the host made during the press keeps what it chose,
          // and one that already holds just this detection, maybe as another
          // target, is this click's selection.
          else if (
            current &&
            haveSameDetectionPickIdentities(
              click.selection ?? [],
              selectedPicks,
            ) &&
            !(
              selectedPicks.length === 1 &&
              haveSameDetectionPickIdentities(selectedPicks, [current])
            )
          )
            setSelectedPick(current);
        }
      }
      notifyStateChange();
    }
    if (press) releasePress(press);
    if (press?.kind !== "marquee" || defaultPress) return;
    if (completedRect && activeFrame) {
      suppressedTap = press?.input ?? toPointerInput(event, getPoint(event));
      const nextPicks = activeFrame.detections.flatMap(
        (detection, detectionIndex) => {
          if (
            !canPickDetection(detection) ||
            options.interaction.filter?.(detection, detectionIndex) === false
          )
            return [];
          const rect = getDetectionRect(detection);
          if (
            !rect ||
            !matchesMarquee(
              rect,
              completedRect,
              options.interaction.marqueeSelectionMode,
            )
          )
            return [];
          return [
            {
              detection,
              detectionIndex,
              frame: activeFrame!,
              mediaTime: activeFrame!.mediaTime,
              point: getDetectionCenter(detection),
              target: detection.mask
                ? DetectionPickTarget.Mask
                : detection.polygon
                  ? DetectionPickTarget.Polygon
                  : DetectionPickTarget.Box,
            },
          ];
        },
      );
      setSelectedPicks(nextPicks);
    }
    options.interaction.onMarqueeChange?.(null);
    notifyStateChange();
  }

  function deferPressRetirement(pointerId?: number) {
    const press = defaultPress;
    const tap = suppressedTap;
    const handled = handledPresses.get(pointerId);
    // Native listeners can run microtasks before Pixi receives this release.
    // Retire only after the complete pointerup/pointertap dispatch has finished.
    setTimeout(() => {
      if (handled && handledPresses.get(pointerId) === handled)
        handledPresses.delete(pointerId);
      if (tap && suppressedTap === tap && samePointer(tap, { pointerId }))
        suppressedTap = null;
      if (
        press &&
        defaultPress === press &&
        press.input.pointerId === pointerId
      )
        pointerCancel(pointerId);
    }, 0);
  }

  function retireReleasedPress(event: PixiInteractionPointerEvent): boolean {
    if (
      !captureReleased ||
      event.buttons !== 0 ||
      !defaultPress ||
      !samePointer(defaultPress.input, event)
    )
      return false;
    // Chrome can lose capture while processing a buttonless native move,
    // before dispatching pointerup. Pixi's own timestamp is processing time,
    // so compare the native event that caused that capture transition.
    const nativeEvent = event.nativeEvent;
    const timeStamp =
      nativeEvent && "timeStamp" in nativeEvent
        ? nativeEvent.timeStamp
        : event.timeStamp;
    if (timeStamp !== undefined && timeStamp <= captureReleaseTime) return true;
    pointerCancel(event.pointerId);
    return true;
  }

  function pointerCancel(pointerId?: number) {
    handledPresses.delete(pointerId);
    const press = defaultPress;
    if (press && !samePointer(press.input, { pointerId })) return;
    if (editingPointer && samePointer(editingPointer.input, { pointerId }))
      editingPointer = null;
    if (press) defaultPress = null;
    captureReleased = false;
    clickSelection = null;
    const tap = suppressedTap;
    if (press && tap && samePointer(tap, { pointerId })) suppressedTap = null;
    if (press?.kind === "marquee") {
      marqueeStart = null;
      marqueeRect = null;
      options.interaction.onMarqueeChange?.(null);
    }
    const engine = options.editingEngine;
    if (engine?.pointerCancel) engine.pointerCancel(pointerId);
    else if (
      engine &&
      pointerId !== undefined &&
      engine.getState().pointerId === pointerId
    ) {
      engine.cancel();
    }
    if (press) releasePress(press);
    notifyStateChange();
  }

  function samePointer(
    first: Pick<AnnotationPointerInput, "pointerId">,
    second: Pick<AnnotationPointerInput, "pointerId">,
  ) {
    return (
      first.pointerId === undefined ||
      second.pointerId === undefined ||
      first.pointerId === second.pointerId
    );
  }

  function isOtherPressPointer(event: PixiInteractionPointerEvent) {
    return defaultPress !== null && !samePointer(defaultPress.input, event);
  }

  function capturePress(press: NonNullable<typeof defaultPress>) {
    if (press.input.pointerId !== undefined)
      options.capturePointer?.(press.input.pointerId);
  }

  function retirePress(press: NonNullable<typeof defaultPress>) {
    if (defaultPress !== press) return;
    defaultPress = null;
    captureReleased = false;
    releasePress(press);
  }

  function releasePress(press: NonNullable<typeof defaultPress>) {
    const pointerId = press.input.pointerId;
    if (
      pointerId !== undefined &&
      defaultPress?.input.pointerId !== pointerId
    ) {
      options.releasePointer?.(pointerId);
    }
  }

  function isOtherEditingPointer(event: PixiInteractionPointerEvent) {
    const pointerId = options.editingEngine?.getState().pointerId;
    return (
      pointerId !== undefined &&
      pointerId !== null &&
      event.pointerId !== undefined &&
      event.pointerId !== pointerId
    );
  }

  function isMediaPoint(point: DetectionPickPoint) {
    return (
      displayDimensions !== undefined &&
      point.x >= 0 &&
      point.y >= 0 &&
      point.x <= displayDimensions.width &&
      point.y <= displayDimensions.height
    );
  }

  function pickFromPointerEvent(event: PixiInteractionPointerEvent) {
    if (!container) {
      return null;
    }

    const point = getPoint(event);
    if (!isMediaPoint(point)) return null;
    const pickPoint = { x: point.x, y: point.y };

    const filter = options.interaction.filter;
    // A label the filter rejects lets the next label under the point answer.
    // One whose detection is not in the active frame is left to the check below.
    const labelPick = options.pickLabelDetectionAtPoint?.(
      pickPoint,
      currentMediaTime,
      filter &&
        ((pick) => {
          const activePick = rebaseDetectionPickToFrame(pick, activeFrame);
          return (
            !activePick ||
            filter(activePick.detection, activePick.detectionIndex) !== false
          );
        }),
    );
    const activeLabelPick = rebaseDetectionPickToFrame(
      labelPick ?? null,
      activeFrame,
    );
    if (activeLabelPick && canPickDetection(activeLabelPick.detection)) {
      return activeLabelPick;
    }

    const geometryPick = pickDetectionAtPoint(activeFrame, pickPoint, {
      ...options.interaction,
      filter: (detection, detectionIndex) =>
        canPickDetection(detection) &&
        (options.interaction.filter?.(detection, detectionIndex) ?? true),
      includeMasks: options.pickMaskDetectionAtPoint === undefined,
      maskMediaDimensions: options.getMediaDimensions?.(),
      padding: pickPadding,
      viewportScale: options.getViewportScale?.() ?? 1,
    });

    const orderedMasks =
      options.interaction.preferTopmost &&
      options.interaction.maskOrder === "detection";
    if (
      geometryPick &&
      !orderedMasks &&
      (options.interaction.preferTopmost ||
        POINT_PRECISE_PICK_TARGETS.has(geometryPick.target))
    ) {
      return geometryPick;
    }

    const maskPick =
      options.interaction.maskOrder === "detection"
        ? options.pickMaskDetectionAtPoint?.(pickPoint, currentMediaTime, {
            ...options.interaction,
            filter: (detection, detectionIndex) =>
              canPickDetection(detection) &&
              (options.interaction.filter?.(detection, detectionIndex) ?? true),
          })
        : options.pickMaskDetectionAtPoint?.(pickPoint, currentMediaTime);

    const activeMaskPick = rebaseDetectionPickToFrame(
      maskPick ?? null,
      activeFrame,
    );

    if (!activeMaskPick || !canPickDetection(activeMaskPick.detection))
      return geometryPick;
    if (orderedMasks && geometryPick) {
      const maskOrder =
        activeMaskPick.detection.zIndex ?? activeMaskPick.detectionIndex;
      const geometryOrder =
        geometryPick.detection.zIndex ?? geometryPick.detectionIndex;
      if (
        geometryOrder > maskOrder ||
        (geometryOrder === maskOrder &&
          geometryPick.detectionIndex >= activeMaskPick.detectionIndex)
      )
        return geometryPick;
    }
    return activeMaskPick;
  }

  function createPickFromSelection(
    selection: DetectionSelectionOptions,
  ): DetectionPickResult | null {
    const frame =
      selection.mediaTime === undefined
        ? activeFrame
        : options.detectionTimeline.selectFrame(selection.mediaTime);
    const detectionIndex =
      selection.detectionId === undefined
        ? selection.detectionIndex
        : frame?.detections.findIndex(
            (detection) => detection.id === selection.detectionId,
          );
    const detection =
      detectionIndex === undefined || detectionIndex < 0
        ? undefined
        : frame?.detections[detectionIndex];

    if (
      !frame ||
      detectionIndex === undefined ||
      !detection ||
      !canPickDetection(detection)
    ) {
      return null;
    }

    return {
      detection,
      detectionIndex,
      frame,
      mediaTime: frame.mediaTime,
      point: selection.point ?? getDetectionCenter(detection),
      target:
        selection.target ??
        (detection.mask ? DetectionPickTarget.Mask : DetectionPickTarget.Box),
    };
  }

  function clearStalePicks(frame: DetectionFrame | undefined) {
    // Hover stays bound to the pointer, so it keeps a per-frame lifetime.
    const nextHoveredPick = filterPick(
      rebaseDetectionPickToFrame(hoveredPick, frame),
    );

    if (hoveredPick && !nextHoveredPick) {
      setHoveredPick(null);
    } else if (nextHoveredPick && nextHoveredPick !== hoveredPick) {
      // Hover remains pointer-owned. Refresh its frame snapshot without
      // emitting a second event-driven redraw from the normal frame path.
      hoveredPick = nextHoveredPick;
      hoveredPickKey = createDetectionPickKey(nextHoveredPick);
    }

    followSelectedPicks(frame);
  }

  function followSelectedPicks(frame: DetectionFrame | undefined) {
    // An absent frame means detection data for this time has not arrived, not
    // that the selection left the video, and a dropped selection never returns.
    if (!frame || selectedPicks.length === 0) {
      return;
    }

    const nextSelectedPicks = selectedPicks.flatMap((pick) => {
      const nextPick = filterPick(followDetectionPickAcrossFrames(pick, frame));
      return nextPick ? [nextPick] : [];
    });
    const currentKeys = selectedPicks.map(createDetectionPickKey).join("|");
    const nextKeys = nextSelectedPicks.map(createDetectionPickKey).join("|");
    const identityChanged = !haveSameDetectionPickIdentities(
      selectedPicks,
      nextSelectedPicks,
    );

    selectedPicks = nextSelectedPicks;
    selectedPick = nextSelectedPicks.at(-1) ?? null;

    if (nextKeys === currentKeys) {
      return;
    }

    // A followed pick re-bases onto every new frame, so its full pick key
    // changes at playback rate. The scene's normal frame path consumes this
    // refreshed state immediately; emitting onStateChange here would redraw
    // focus and interaction a second time. Public callbacks only report
    // identity or membership changes.
    if (identityChanged) {
      options.interaction.onSelect?.(selectedPick);
      options.interaction.onSelectionChange?.(selectedPicks);
    }
  }

  function setHoveredPick(nextPick: DetectionPickResult | null) {
    const nextKey = createDetectionPickKey(nextPick);

    if (nextKey === hoveredPickKey) {
      hoveredPick = nextPick;
      if (container && !selectedHandleAt(pointerPoint)) {
        container.cursor = nextPick
          ? hoverCursor(nextPick)
          : resolveIdleCursor();
      }
      return false;
    }

    hoveredPick = nextPick;
    hoveredPickKey = nextKey;
    if (container && !selectedHandleAt(pointerPoint)) {
      container.cursor = nextPick ? hoverCursor(nextPick) : resolveIdleCursor();
    }
    options.interaction.onHover?.(nextPick);
    notifyStateChange();
    return true;
  }

  function setSelectedPick(nextPick: DetectionPickResult | null) {
    setSelectedPicks(nextPick ? [nextPick] : []);
  }

  function setSelectedPicks(nextPicks: DetectionPickResult[]) {
    const unchanged =
      selectedPicks.length === nextPicks.length &&
      selectedPicks.every(
        (pick, index) =>
          createDetectionPickKey(pick) ===
          createDetectionPickKey(nextPicks[index]!),
      );

    selectedPicks = nextPicks;
    selectedPick = nextPicks.at(-1) ?? null;
    if (unchanged) return;

    options.interaction.onSelect?.(selectedPick);
    options.interaction.onSelectionChange?.(selectedPicks);
    notifyStateChange();
  }

  function notifyStateChange() {
    options.onStateChange?.(createState());
  }

  function createState(): PixiInteractionLayerState {
    const result = { hoveredPick, selectedPick } as PixiInteractionLayerState;
    Object.defineProperties(result, {
      marqueeRect: { enumerable: false, value: marqueeRect },
      pointerPoint: { enumerable: false, value: pointerPoint },
      selectedPicks: { enumerable: false, value: selectedPicks },
    });
    return result;
  }

  function toggleSelectedPick(pick: DetectionPickResult | null) {
    if (!pick) return;
    const key = createSelectionKey(pick);
    const index = selectedPicks.findIndex(
      (candidate) => createSelectionKey(candidate) === key,
    );
    setSelectedPicks(
      index >= 0
        ? selectedPicks.filter((_, candidateIndex) => candidateIndex !== index)
        : [...selectedPicks, pick],
    );
  }

  function createSelectionKey(pick: DetectionPickResult) {
    // Selection toggles the detection, regardless of whether its body, label,
    // or keypoint was hit. Keep the picker's frame/index fallback for duplicate ids.
    return createDetectionPickKey({
      ...pick,
      geometryIndex: undefined,
      target: DetectionPickTarget.Box,
    });
  }

  function getPoint(event: PixiInteractionPointerEvent) {
    if (!container) return { x: 0, y: 0 };
    const point = event.getLocalPosition(container);
    return { x: point.x, y: point.y };
  }

  function rememberEditingPointer(input: AnnotationPointerInput) {
    if (!container) return;
    const screen = options.mediaToScreen?.(input.point) ?? input.point;
    editingPointer = { input, screen: { x: screen.x, y: screen.y } };
  }

  function toPointerInput(
    event: PixiInteractionPointerEvent,
    point: DetectionPickPoint,
  ) {
    return {
      altKey: event.altKey,
      button: event.button,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      detail: event.detail,
      mediaDimensions: options.getMediaDimensions?.() ?? displayDimensions,
      point,
      pointerId: event.pointerId,
      shiftKey: event.shiftKey,
      timestamp: event.timeStamp ?? Date.now(),
    };
  }

  function getHandles(detection: Detection) {
    const scale = options.getViewportScale?.() ?? 1;
    return (
      options.editingEngine?.getHandles?.(detection, scale) ??
      getAnnotationHandles(detection, scale)
    );
  }

  function selectedHandleAt(point: DetectionPickPoint | null) {
    if (!point || !selectedPick) return undefined;
    return pickAnnotationHandle(getHandles(selectedPick.detection), point);
  }

  /**
   * With `hoverSelectedKeypoints`, the primary selection's keypoint whose
   * handle a press at this point would take, as a hover pick. A press there
   * edits that keypoint even where another detection lies on top of it.
   */
  function selectedKeypointPickAt(
    point: DetectionPickPoint | null,
  ): DetectionPickResult | null {
    if (!options.interaction.hoverSelectedKeypoints || !selectedPick)
      return null;
    const handle = selectedHandleAt(point);
    if (
      !point ||
      handle?.kind !== AnnotationHandleKind.Keypoint ||
      handle.geometryIndex === undefined
    )
      return null;
    return {
      ...selectedPick,
      geometryIndex: handle.geometryIndex,
      point: { x: point.x, y: point.y },
      target: DetectionPickTarget.Keypoint,
    };
  }

  function updateCursor(point: DetectionPickPoint) {
    if (!container) return;
    const editingState = options.editingEngine?.getState();
    if (editingState?.kind === AnnotationGestureStateKind.Moving) {
      container.cursor = "move";
      return;
    }
    if (
      (editingState?.kind === AnnotationGestureStateKind.Resizing ||
        editingState?.kind === AnnotationGestureStateKind.Rotating) &&
      selectedPick
    ) {
      // Keep the grabbed handle's cursor for the whole drag.
      const active = getHandles(selectedPick.detection).find(
        (handle) => handle.id === editingState.activeHandleId,
      );
      if (active) {
        container.cursor = active.cursor;
        return;
      }
    }
    const handle = selectedHandleAt(point);
    container.cursor =
      handle?.cursor ??
      (hoveredPick ? hoverCursor(hoveredPick) : resolveIdleCursor());
  }

  /**
   * Editable geometry drags, so it advertises `move`; a keypoint is a point
   * target. With a creation tool, a press off the handles creates, so it
   * advertises creation.
   */
  function hoverCursor(pick: DetectionPickResult) {
    if (options.editingEngine?.hasCreationTool()) return resolveIdleCursor();
    if (!options.editingEngine || pick.detection.locked || pick.detection.mask)
      return "pointer";
    return pick.target === DetectionPickTarget.Keypoint ? "pointer" : "move";
  }

  function isSelectedPick(pick: DetectionPickResult) {
    // Picks of one frame compare by index; a key walks the whole frame.
    let key: string | null | undefined;
    return selectedPicks.some((candidate) => {
      if (candidate.frame === pick.frame)
        return candidate.detectionIndex === pick.detectionIndex;
      if (key === undefined) key = createSelectionKey(pick);
      return createSelectionKey(candidate) === key;
    });
  }

  /**
   * The rest of the selection a press on one of its members moves with it,
   * or null to move that member alone. The renderer hides, previews and
   * translates moving detections by id, and its labels by `String(id)`, so a
   * group needs ids that name one detection each, even as strings.
   */
  function groupCompanions(pick: DetectionPickResult): Detection[] | null {
    if (selectedPicks.length < 2 || !isSelectedPick(pick)) return null;
    const counts = new Map<string, number>();
    for (const { id } of activeFrame?.detections ?? [])
      if (id !== undefined)
        counts.set(String(id), (counts.get(String(id)) ?? 0) + 1);
    if (
      selectedPicks.some(
        ({ detection }) =>
          detection.id === undefined || counts.get(String(detection.id)) !== 1,
      )
    )
      return null;
    const key = createSelectionKey(pick);
    return selectedPicks.flatMap((candidate) =>
      createSelectionKey(candidate) === key ? [] : [candidate.detection],
    );
  }

  function resolveIdleCursor() {
    return options.editingEngine?.hasCreationTool() ? "crosshair" : "default";
  }

  function canHandleInteraction() {
    if (isDestroyed || mode === MediaInteractionMode.Disabled) {
      return false;
    }

    if (mode === MediaInteractionMode.Always) {
      return true;
    }

    return options.canInteract();
  }

  function canPickDetection(detection: Detection) {
    return options.canPickDetection?.(detection) ?? true;
  }

  function filterPick(pick: DetectionPickResult | null) {
    return pick && canPickDetection(pick.detection) ? pick : null;
  }
}

function getDetectionCenter(
  detection: DetectionPickResult["detection"],
): DetectionPickPoint {
  const rect = getDetectionRect(detection);
  if (!rect) {
    return { x: 0, y: 0 };
  }

  return {
    x: rect.x,
    y: rect.y,
  };
}

function rectFromPoints(start: DetectionPickPoint, end: DetectionPickPoint) {
  const x = Math.min(start.x, end.x);
  const y = Math.min(start.y, end.y);
  return {
    x,
    y,
    width: Math.abs(end.x - start.x),
    height: Math.abs(end.y - start.y),
  };
}

function matchesMarquee(
  rect: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  },
  marquee: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  },
  mode: "intersects" | "contained" | undefined,
) {
  const { x: left, y: top } = centerRectToTopLeftRect(rect);
  if (mode === "contained") {
    return (
      left >= marquee.x &&
      left + rect.width <= marquee.x + marquee.width &&
      top >= marquee.y &&
      top + rect.height <= marquee.y + marquee.height
    );
  }
  return (
    left <= marquee.x + marquee.width &&
    left + rect.width >= marquee.x &&
    top <= marquee.y + marquee.height &&
    top + rect.height >= marquee.y
  );
}
