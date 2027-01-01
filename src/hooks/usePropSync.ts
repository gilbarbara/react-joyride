import { type RefObject, useEffect, useRef } from 'react';
import isEqual from '@gilbarbara/deep-equal';
import is from 'is-lite';

import type { EmitEvent } from '~/hooks/useEventEmitter';
import type { MergedProps } from '~/hooks/useTourEngine';
import { ACTIONS, EVENTS, LIFECYCLE, STATUS } from '~/literals';
import { treeChanges } from '~/modules/changes';
import { log } from '~/modules/helpers';
import { getMergedStep, validateSteps } from '~/modules/step';
import createStore from '~/modules/store';
import type { StoreState } from '~/modules/store';

import type { Controls, Status, StepMerged } from '~/types';

interface UsePropSyncParams {
  controls: Controls;
  emitEvent: EmitEvent;
  props: MergedProps;
  state: StoreState;
  store: RefObject<ReturnType<typeof createStore>>;
}

function checkSteps(props: MergedProps, emitEvent: EmitEvent): boolean {
  const { debug, steps } = props;

  if (validateSteps(steps, debug)) {
    return true;
  }

  log(debug, 'tour', 'Steps are not valid', steps);

  const firstStep = steps?.[0];
  const step = getMergedStep(props, {
    ...firstStep,
    content: firstStep?.content ?? '',
    target: firstStep?.target ?? '',
  }) as StepMerged;

  emitEvent(EVENTS.ERROR, step, {
    error: new Error('Steps are not valid'),
  });

  return false;
}

function syncStepIndex(
  store: ReturnType<typeof createStore>,
  status: Status,
  stepIndex: number,
  previousStepIndex: number | undefined,
): void {
  if (status === STATUS.FINISHED || status === STATUS.SKIPPED) {
    return;
  }

  const isNext = is.number(previousStepIndex) && previousStepIndex < stepIndex;
  const navigationAction = isNext ? ACTIONS.NEXT : ACTIONS.PREV;

  store.updateState(
    {
      // Before the tour starts, this isn't a navigation
      action: store.isStarted() ? navigationAction : undefined,
      index: stepIndex,
      lifecycle: LIFECYCLE.INIT,
      positioned: false,
    },
    true,
  );
}

export default function usePropSync({
  controls,
  emitEvent,
  props,
  state,
  store,
}: UsePropSyncParams): void {
  const { initialStepIndex, run, stepIndex, steps } = props;

  const previousPropsRef = useRef<MergedProps | undefined>(undefined);
  const stateRef = useRef(state);
  const controlsRef = useRef(controls);

  stateRef.current = state;
  controlsRef.current = controls;

  useEffect(() => {
    const previousProps = previousPropsRef.current;

    previousPropsRef.current = props;

    if (props === previousProps) {
      return;
    }

    const hasNewSteps = !isEqual(previousProps?.steps, steps) && checkSteps(props, emitEvent);

    if (!previousProps) {
      return;
    }

    const { hasChanged } = treeChanges(props, previousProps);
    const { status } = stateRef.current;
    const isCancelled = hasChanged('run') && !run && status === STATUS.WAITING;

    // Stop before the steps are set, otherwise they would start the tour
    if (isCancelled) {
      controlsRef.current.stop();
    }

    if (hasChanged('initialStepIndex')) {
      store.current.setInitialStepIndex(initialStepIndex, hasNewSteps ? steps.length : undefined);
    }

    if (hasNewSteps) {
      store.current.setSteps(steps);
    }

    if (hasChanged('run')) {
      if (run) {
        controlsRef.current.start(stepIndex ?? store.current.getInitialIndex(initialStepIndex));
      } else if (!isCancelled) {
        controlsRef.current.stop();
      }
    } else if (is.number(stepIndex) && hasChanged('stepIndex')) {
      syncStepIndex(store.current, status, stepIndex, previousProps.stepIndex);
    }
  }, [emitEvent, initialStepIndex, props, run, stepIndex, steps, store]);
}
