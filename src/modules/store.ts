import deepEqual from '@gilbarbara/deep-equal';
import is from 'is-lite';

import { ACTIONS, LIFECYCLE, STATUS } from '~/literals';
import { log, omit } from '~/modules/helpers';
import { getMergedStep, validateSteps } from '~/modules/step';

import type {
  Controls,
  EventData,
  EventHandler,
  Events,
  PositionData,
  Props,
  State,
  Step,
  StepMerged,
} from '~/types';

type Listener = (state: StoreState) => void;

/** Internal store state. Extends `State` with positioning tracking. */
export type StoreState = State & { positioned: boolean };

class Store {
  private beaconPosition: PositionData | null = null;
  private readonly debug: boolean;
  private readonly eventListeners: Map<string, Set<EventHandler>> = new Map();
  private initialStepIndex: number | undefined;
  private readonly listeners: Set<Listener> = new Set();
  private loadedSteps: Array<Step>;
  private readonly props: Props;
  private snapshot: StoreState;
  /** tour:start was fired and the tour hasn't ended. Pausing doesn't clear it. */
  private started = false;
  private state: StoreState;
  private steps: Array<Step>;
  private tooltipPosition: PositionData | null = null;

  constructor(options?: Props) {
    const { initialStepIndex, stepIndex } = options ?? {};
    const steps = options?.steps && validateSteps(options.steps) ? options.steps : [];
    const isControlled = is.number(stepIndex);

    let startIndex = 0;

    this.debug = options?.debug ?? false;

    if (isControlled) {
      startIndex = stepIndex;

      if (is.number(initialStepIndex)) {
        log(this.debug, 'tour', 'initialStepIndex is ignored in controlled mode');
      }
    } else {
      startIndex = this.getInitialIndex(initialStepIndex, steps.length) ?? 0;
    }

    this.initialStepIndex = initialStepIndex;
    this.props = options ?? { steps: [] };
    this.loadedSteps = steps;
    this.steps = steps;
    this.state = {
      action: ACTIONS.INIT,
      controlled: isControlled,
      index: startIndex,
      lifecycle: LIFECYCLE.INIT,
      origin: null,
      positioned: false,
      scrolling: false,
      size: steps.length,
      status: steps.length ? STATUS.READY : STATUS.IDLE,
      waiting: false,
    };
    this.snapshot = Object.freeze({ ...this.state });
  }

  private applyTransitions(draft: StoreState): StoreState {
    if (draft.status === STATUS.WAITING && draft.size > 0) {
      return { ...draft, status: STATUS.RUNNING };
    }

    if (draft.status === STATUS.IDLE && draft.size > 0) {
      return { ...draft, status: STATUS.READY };
    }

    return draft;
  }

  private getStep(nextIndex?: number): StepMerged | null {
    return getMergedStep(this.props, this.steps[nextIndex ?? this.state.index]);
  }

  public cleanupPositionData = () => {
    this.beaconPosition = null;
    this.tooltipPosition = null;
  };

  /**
   * Resolve the index an uncontrolled tour starts at. Out of bounds values fall back to 0.
   * Without steps there is no upper bound yet, so it's checked again in setSteps.
   */
  public getInitialIndex = (
    initialStepIndex: number | undefined,
    size: number = this.state.size,
  ): number | undefined => {
    if (!is.number(initialStepIndex)) {
      return undefined;
    }

    if (initialStepIndex < 0 || (size > 0 && initialStepIndex >= size)) {
      log(this.debug, 'tour', 'initialStepIndex is out of bounds');

      return 0;
    }

    return initialStepIndex;
  };

  public getPositionData = (name: 'beacon' | 'tooltip'): PositionData | null => {
    if (name === 'beacon') {
      return this.beaconPosition;
    }

    return this.tooltipPosition;
  };

  public getServerSnapshot = (): StoreState => this.snapshot;

  public getSnapshot = (): StoreState => this.snapshot;

  public getEventState = (): Omit<StoreState, 'positioned'> => omit(this.snapshot, 'positioned');

  public getState = (): State => omit(this.snapshot, 'positioned');

  public setPositionData = (name: 'beacon' | 'tooltip', data: PositionData) => {
    const previous = name === 'beacon' ? this.beaconPosition : this.tooltipPosition;

    if (previous?.placement !== data.placement) {
      log(this.debug, `step:${this.state.index}`, 'positioned', `${name} ${data.placement}`);
    }

    if (name === 'beacon') {
      this.beaconPosition = data;
    } else {
      this.tooltipPosition = data;
    }

    const isBeforePhase =
      this.state.lifecycle === LIFECYCLE.BEACON_BEFORE ||
      this.state.lifecycle === LIFECYCLE.TOOLTIP_BEFORE;

    if (isBeforePhase && !this.state.positioned) {
      this.updateState({ positioned: true });
    }

    const onPosition = this.getStep()?.floatingOptions?.onPosition;

    if (onPosition) {
      onPosition(data);
    }
  };

  public isStarted = (): boolean => this.started;

  public setStarted = (started: boolean) => {
    this.started = started;
  };

  public setInitialStepIndex = (initialStepIndex: number | undefined, size?: number) => {
    const { controlled, status } = this.state;

    this.initialStepIndex = initialStepIndex;

    if (!controlled && !this.started && status !== STATUS.RUNNING) {
      this.updateState({ index: this.getInitialIndex(initialStepIndex, size) ?? 0 });
    }
  };

  public setSteps = (steps: Array<Step>) => {
    const { controlled, size, status } = this.state;
    let { index } = this.state;

    const isIdle = status !== STATUS.RUNNING;
    const isReload = isIdle && !size && steps.length > 0;

    // Reloading the same steps resumes the tour, but different ones are a new tour
    if (isReload && this.started && !deepEqual(this.loadedSteps, steps)) {
      this.started = false;
      index = this.initialStepIndex ?? 0;
    }

    if (!controlled && isIdle && (!this.started || !size)) {
      index = this.getInitialIndex(index, steps.length) ?? 0;
    }

    if (steps.length) {
      this.loadedSteps = steps;
    }

    this.steps = steps;

    this.updateState({ index, size: steps.length });
  };

  public dispatch = (data: EventData, controls: Controls): void => {
    const handlers = this.eventListeners.get(data.type);

    if (handlers) {
      for (const handler of handlers) {
        try {
          handler(data, controls);
        } catch {
          // fire-and-forget: don't let subscriber errors break the tour or other subscribers
        }
      }
    }
  };

  public on = (eventType: Events, handler: EventHandler): (() => void) => {
    let handlers = this.eventListeners.get(eventType);

    if (!handlers) {
      handlers = new Set();
      this.eventListeners.set(eventType, handlers);
    }

    handlers.add(handler);

    return () => {
      handlers.delete(handler);
    };
  };

  public subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  };

  public updateState = (patch: Partial<StoreState>, forceIndex = false) => {
    const { controlled, index } = this.state;
    const previousSnapshot = this.snapshot;

    const resolvedIndex =
      controlled && !forceIndex && patch.index !== undefined ? index : (patch.index ?? index);

    const merged: StoreState = {
      action: patch.action ?? this.state.action,
      controlled,
      index: resolvedIndex,
      lifecycle: patch.lifecycle ?? this.state.lifecycle,
      origin: patch.origin ?? null,
      positioned: patch.positioned ?? this.state.positioned,
      scrolling: patch.scrolling ?? this.state.scrolling,
      size: patch.size ?? this.state.size,
      status: patch.status ?? this.state.status,
      waiting: patch.waiting ?? this.state.waiting,
    };

    const final = this.applyTransitions(merged);

    this.state = final;

    // FINISHED and SKIPPED are cleared after tour:end
    if (final.status === STATUS.IDLE || final.status === STATUS.READY) {
      this.started = false;
    }

    if (!deepEqual(previousSnapshot, final)) {
      this.snapshot = Object.freeze({ ...final });

      for (const listener of this.listeners) {
        listener(this.snapshot);
      }
    }
  };
}

export default function createStore(options?: Props) {
  return new Store(options);
}
