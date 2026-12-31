import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMemoDeepCompare, useMount, usePrevious } from '@gilbarbara/hooks';
import { useSyncExternalStore } from 'use-sync-external-store/shim';

import { defaultProps } from '~/defaults';
import useControls from '~/hooks/useControls';
import useDebugLogger from '~/hooks/useDebugLogger';
import useEventEmitter from '~/hooks/useEventEmitter';
import useLifecycleEffect from '~/hooks/useLifecycleEffect';
import usePropSync from '~/hooks/usePropSync';
import useScrollEffect from '~/hooks/useScrollEffect';
import { mergeProps } from '~/modules/helpers';
import { getMergedStep, validateSteps } from '~/modules/step';
import createStore from '~/modules/store';
import type { StoreState } from '~/modules/store';

import type { Controls, FailureReason, Props, StepFailure, StepMerged } from '~/types';

export type AddFailure = (step: StepMerged, reason: FailureReason) => void;

export type MergedProps = ReturnType<typeof mergeProps<typeof defaultProps, Props>>;

export interface UseTourEngineReturn {
  controls: Controls;
  failures: StepFailure[];
  mergedProps: MergedProps;
  state: StoreState;
  step: StepMerged | null;
  store: RefObject<ReturnType<typeof createStore>>;
}

export default function useTourEngine(props: Props): UseTourEngineReturn {
  const mergedProps = useMemoDeepCompare(() => mergeProps(defaultProps, props), [props]);
  const { debug, onEvent, run } = mergedProps;

  const store = useRef(createStore(mergedProps));
  const validStepsRef = useRef<Props['steps']>([]);
  const state = useSyncExternalStore<StoreState>(
    store.current.subscribe,
    store.current.getSnapshot,
    store.current.getServerSnapshot,
  );

  const [failures, setFailures] = useState<StepFailure[]>([]);

  const addFailure: AddFailure = useCallback((failedStep, reason) => {
    setFailures(previous => [...previous, { reason, step: failedStep }]);
  }, []);

  const clearFailures = useCallback(() => {
    setFailures([]);
  }, []);

  useDebugLogger(store, debug);

  const controls = useControls(store, debug, clearFailures);
  const emitEvent = useEventEmitter(onEvent, controls, store);

  const { index } = state;

  const previousState = usePrevious(state);

  // The store ignores invalid steps, so the tour keeps using the last valid ones
  const tourProps = useMemo(() => {
    if (validateSteps(mergedProps.steps)) {
      return mergedProps;
    }

    return { ...mergedProps, steps: validStepsRef.current };
  }, [mergedProps]);

  // Not during render, because React can discard it
  useEffect(() => {
    validStepsRef.current = tourProps.steps;
  }, [tourProps]);

  const step = useMemo(() => getMergedStep(tourProps, tourProps.steps[index]), [index, tourProps]);

  useMount(() => {
    if (run) {
      // Without usable steps this sets WAITING, and the store starts the tour when they arrive
      controls.start();
    }
  });

  usePropSync({
    controls,
    emitEvent,
    props: mergedProps,
    state,
    store,
  });

  useLifecycleEffect({
    addFailure,
    controls,
    emitEvent,
    previousState,
    props: tourProps,
    state,
    step,
    store,
  });

  useScrollEffect({
    emitEvent,
    previousState,
    props: mergedProps,
    state,
    step,
    store,
  });

  return { controls, failures, mergedProps, state, step, store };
}
