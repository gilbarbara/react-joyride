import { createElement, StrictMode, Suspense } from 'react';

import useTourEngine from '~/hooks/useTourEngine';
import { ACTIONS, EVENTS, LIFECYCLE, STATUS } from '~/literals';
import { getElement, getScrollTo, isElementVisible, needsScrolling, scrollTo } from '~/modules/dom';
import {
  act,
  eventResponseFactory,
  expectControls,
  render,
  renderHook,
  waitFor,
} from '~/test-utils';

import type { Props, Step } from '~/types';

const mockElement = document.createElement('div');

vi.mock('~/modules/dom', async () => {
  const actual = await vi.importActual('~/modules/dom');

  return {
    ...actual,
    getElement: vi.fn(() => mockElement),
    isElementVisible: vi.fn(() => true),
    getScrollParent: vi.fn(() => document.documentElement),
    getScrollTo: vi.fn(() => 0),
    hasCustomScrollParent: vi.fn(() => false),
    needsScrolling: vi.fn(() => false),
    scrollTo: vi.fn(() => ({ cancel: vi.fn(), promise: Promise.resolve() })),
  };
});

describe('useTourEngine', () => {
  const mockOnEvent = vi.fn();
  const getEventResponse = eventResponseFactory({ size: 3 });

  const testSteps: Step[] = [
    { target: '.step-1', content: 'Step 1', skipBeacon: true },
    { target: '.step-2', content: 'Step 2', skipBeacon: true },
    { target: '.step-3', content: 'Step 3', skipBeacon: true },
  ];

  function createProps(overrides: Partial<Props> = {}): Props {
    return {
      steps: testSteps,
      onEvent: mockOnEvent,
      continuous: true,
      run: true,
      ...overrides,
    };
  }

  const consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
  const consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

  beforeEach(() => {
    mockOnEvent.mockClear();
    consoleLogSpy.mockClear();
    consoleWarnSpy.mockClear();
    vi.mocked(getElement).mockClear();
    vi.mocked(getElement).mockReturnValue(mockElement);
    vi.mocked(isElementVisible).mockClear();
    vi.mocked(isElementVisible).mockReturnValue(true);
    vi.mocked(scrollTo).mockClear();
    vi.mocked(scrollTo).mockReturnValue({
      cancel: vi.fn(),
      promise: Promise.resolve(),
    });
  });

  describe('Tour Lifecycle', () => {
    it('should start the tour and fire TOUR_START, STEP_BEFORE, TOOLTIP', async () => {
      renderHook(() => useTourEngine(createProps()));

      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledTimes(3);
      });

      expect(mockOnEvent).toHaveBeenNthCalledWith(
        1,
        getEventResponse({
          action: ACTIONS.START,
          index: 0,
          lifecycle: LIFECYCLE.INIT,
          type: EVENTS.TOUR_START,
        }),
        expectControls(),
      );

      expect(mockOnEvent).toHaveBeenNthCalledWith(
        2,
        getEventResponse({
          action: ACTIONS.UPDATE,
          index: 0,
          lifecycle: LIFECYCLE.READY,
          type: EVENTS.STEP_BEFORE,
        }),
        expectControls(),
      );

      expect(mockOnEvent).toHaveBeenNthCalledWith(
        3,
        getEventResponse({
          action: ACTIONS.UPDATE,
          index: 0,
          lifecycle: LIFECYCLE.TOOLTIP,
          type: EVENTS.TOOLTIP,
        }),
        expectControls(),
      );
    });

    it('should advance to the next step with next()', async () => {
      const { result } = renderHook(() => useTourEngine(createProps()));

      await waitFor(() => expect(mockOnEvent).toHaveBeenCalledTimes(3));
      mockOnEvent.mockClear();

      // next() sets lifecycle=COMPLETE → STEP_AFTER → COMPLETE→INIT → STEP_BEFORE → TOOLTIP
      act(() => {
        result.current.controls.next();
      });

      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledTimes(3);
      });

      expect(mockOnEvent).toHaveBeenNthCalledWith(
        1,
        getEventResponse({
          action: ACTIONS.NEXT,
          index: 0,
          lifecycle: LIFECYCLE.COMPLETE,
          type: EVENTS.STEP_AFTER,
        }),
        expectControls(),
      );

      expect(mockOnEvent).toHaveBeenNthCalledWith(
        2,
        getEventResponse({
          action: ACTIONS.NEXT,
          index: 1,
          lifecycle: LIFECYCLE.READY,
          type: EVENTS.STEP_BEFORE,
        }),
        expectControls(),
      );

      expect(mockOnEvent).toHaveBeenNthCalledWith(
        3,
        getEventResponse({
          action: ACTIONS.UPDATE,
          index: 1,
          lifecycle: LIFECYCLE.TOOLTIP,
          type: EVENTS.TOOLTIP,
        }),
        expectControls(),
      );
    });

    it('should show beacon in non-continuous mode', async () => {
      const steps: Step[] = [{ target: '.step-1', content: 'Step 1' }];

      renderHook(() => useTourEngine(createProps({ steps, continuous: false })));

      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledTimes(3);
      });

      expect(mockOnEvent).toHaveBeenNthCalledWith(
        3,
        getEventResponse({
          action: ACTIONS.UPDATE,
          index: 0,
          lifecycle: LIFECYCLE.BEACON,
          size: 1,
          type: EVENTS.BEACON,
        }),
        expectControls(),
      );
    });

    it('should hide beacon in continuous mode for NEXT action', async () => {
      const steps: Step[] = [
        { target: '.step-1', content: 'Step 1', skipBeacon: true },
        { target: '.step-2', content: 'Step 2' }, // beacon enabled
      ];

      const { result } = renderHook(() => useTourEngine(createProps({ steps })));

      await waitFor(() => expect(mockOnEvent).toHaveBeenCalledTimes(3));
      mockOnEvent.mockClear();

      act(() => {
        result.current.controls.next();
      });

      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          expect.objectContaining({ type: EVENTS.TOOLTIP }),
          expectControls(),
        );
      });

      // Should be TOOLTIP, not BEACON (continuous + NEXT hides beacon)
      const beaconCalls = mockOnEvent.mock.calls.filter(
        (call: any[]) => call[0]?.type === EVENTS.BEACON,
      );

      expect(beaconCalls).toHaveLength(0);
    });

    it('should finish the tour when the last step completes', async () => {
      const steps: Step[] = [{ target: '.step-1', content: 'Step 1', skipBeacon: true }];

      const { result } = renderHook(() => useTourEngine(createProps({ steps })));

      await waitFor(() => expect(mockOnEvent).toHaveBeenCalledTimes(3));
      mockOnEvent.mockClear();

      act(() => {
        result.current.controls.next();
      });

      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          getEventResponse({
            action: ACTIONS.UPDATE,
            index: 0,
            lifecycle: LIFECYCLE.COMPLETE,
            size: 1,
            status: STATUS.FINISHED,
            type: EVENTS.TOUR_END,
          }),
          expectControls(),
        );
      });
    });

    it('should skip the tour and fire TOUR_END', async () => {
      const { result } = renderHook(() => useTourEngine(createProps()));

      await waitFor(() => expect(mockOnEvent).toHaveBeenCalledTimes(3));
      mockOnEvent.mockClear();

      act(() => {
        result.current.controls.skip('button_skip');
      });

      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          getEventResponse({
            action: ACTIONS.SKIP,
            index: 0,
            lifecycle: LIFECYCLE.COMPLETE,
            origin: 'button_skip',
            status: STATUS.SKIPPED,
            type: EVENTS.TOUR_END,
          }),
          expectControls(),
        );
      });
    });

    it('should stop and resume the tour', async () => {
      const { result } = renderHook(() => useTourEngine(createProps()));

      await waitFor(() => expect(mockOnEvent).toHaveBeenCalledTimes(3));
      mockOnEvent.mockClear();

      act(() => {
        result.current.controls.stop();
      });

      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          getEventResponse({
            action: ACTIONS.STOP,
            index: 0,
            lifecycle: LIFECYCLE.COMPLETE,
            status: STATUS.PAUSED,
            type: EVENTS.TOUR_STATUS,
          }),
          expectControls(),
        );
      });

      mockOnEvent.mockClear();

      act(() => {
        result.current.controls.start();
      });

      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          expect.objectContaining({ type: EVENTS.TOUR_START }),
          expectControls(),
        );
      });
    });
  });

  describe('Target Handling', () => {
    it('should fire TARGET_NOT_FOUND and auto-advance when target is missing (uncontrolled)', async () => {
      const steps: Step[] = [
        { target: '.step-1', content: 'Step 1', skipBeacon: true },
        { target: '.missing', content: 'Missing', skipBeacon: true, targetWaitTimeout: 150 },
        { target: '.step-3', content: 'Step 3', skipBeacon: true },
      ];

      const { result } = renderHook(() => useTourEngine(createProps({ steps, debug: true })));

      await waitFor(() => expect(mockOnEvent).toHaveBeenCalledTimes(3));
      mockOnEvent.mockClear();

      // Make .missing target not found before advancing
      vi.mocked(getElement).mockImplementation(target => {
        if (target === '.missing') return null;

        return mockElement;
      });

      act(() => {
        result.current.controls.next();
      });

      // STEP_AFTER fires, then COMPLETE→INIT, INIT polls, TARGET_NOT_FOUND, auto-advance to step 3
      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          expect.objectContaining({ type: EVENTS.TARGET_NOT_FOUND, index: 1 }),
          expectControls(),
        );
      });

      expect(consoleLogSpy).toHaveBeenCalledWith(
        expect.stringMatching(/^step:1 %cTarget not mounted%c /),
        'font-weight: bold',
        'color: gray; font-weight: normal',
        expect.objectContaining({ target: '.missing' }),
      );

      // Auto-advance sets lifecycle=INIT → step 3 shows
      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          expect.objectContaining({ type: EVENTS.STEP_BEFORE, index: 2 }),
          expectControls(),
        );
      });
    });

    it('should fire TARGET_NOT_FOUND when target is not visible', async () => {
      const steps: Step[] = [
        { target: '.step-1', content: 'Step 1', skipBeacon: true },
        { target: '.step-2', content: 'Step 2', skipBeacon: true, targetWaitTimeout: 150 },
      ];

      const { result } = renderHook(() => useTourEngine(createProps({ steps, debug: true })));

      await waitFor(() => expect(mockOnEvent).toHaveBeenCalledTimes(3));
      mockOnEvent.mockClear();

      vi.mocked(isElementVisible).mockReturnValue(false);

      act(() => {
        result.current.controls.next();
      });

      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          expect.objectContaining({ type: EVENTS.TARGET_NOT_FOUND }),
          expectControls(),
        );
      });

      expect(consoleLogSpy).toHaveBeenCalledWith(
        expect.stringMatching(/^step:1 %cTarget not visible%c /),
        'font-weight: bold',
        'color: gray; font-weight: normal',
        expect.objectContaining({ target: '.step-2' }),
      );
    });

    it('should NOT auto-advance in controlled mode when target is missing', async () => {
      const steps: Step[] = [
        { target: '.step-1', content: 'Step 1', skipBeacon: true },
        { target: '.missing', content: 'Missing', skipBeacon: true, targetWaitTimeout: 150 },
      ];

      const { rerender } = renderHook((props: Props) => useTourEngine(props), {
        initialProps: createProps({ steps, stepIndex: 0 }),
      });

      await waitFor(() => expect(mockOnEvent).toHaveBeenCalledTimes(3));
      mockOnEvent.mockClear();

      vi.mocked(getElement).mockReturnValue(null);

      rerender(createProps({ steps, stepIndex: 1 }));

      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          expect.objectContaining({ type: EVENTS.TARGET_NOT_FOUND }),
          expectControls(),
        );
      });

      // No STEP_BEFORE for index 2 (controlled mode doesn't auto-advance)
      const stepBeforeCalls = mockOnEvent.mock.calls.filter(
        (call: any[]) => call[0]?.type === EVENTS.STEP_BEFORE,
      );

      expect(stepBeforeCalls).toHaveLength(0);
    });
  });

  describe('Target Wait/Retry', () => {
    it('should resolve target mid-poll and fire STEP_BEFORE', async () => {
      const steps: Step[] = [
        { target: '.step-1', content: 'Step 1', skipBeacon: true },
        { target: '.step-2', content: 'Step 2', skipBeacon: true, targetWaitTimeout: 1000 },
      ];

      const { result } = renderHook(() => useTourEngine(createProps({ steps })));

      await waitFor(() => expect(mockOnEvent).toHaveBeenCalledTimes(3));
      mockOnEvent.mockClear();

      // Make step-2 target missing before advancing
      vi.mocked(getElement).mockImplementation(target => {
        if (target === '.step-2') return null;

        return mockElement;
      });

      act(() => {
        result.current.controls.next();
      });

      // COMPLETE→INIT starts polling (target missing)
      // No STEP_BEFORE yet — target missing, polling in INIT
      const stepBeforeCalls = mockOnEvent.mock.calls.filter(
        (call: any[]) => call[0]?.type === EVENTS.STEP_BEFORE && call[0]?.index === 1,
      );

      expect(stepBeforeCalls).toHaveLength(0);

      // Target appears — next poll tick resolves it
      vi.mocked(getElement).mockReturnValue(mockElement);

      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          expect.objectContaining({ type: EVENTS.STEP_BEFORE, index: 1 }),
          expectControls(),
        );
      });
    });

    it('should fire TARGET_NOT_FOUND after polling timeout (uncontrolled)', async () => {
      const steps: Step[] = [
        { target: '.step-1', content: 'Step 1', skipBeacon: true },
        { target: '.missing', content: 'Missing', skipBeacon: true, targetWaitTimeout: 200 },
        { target: '.step-3', content: 'Step 3', skipBeacon: true },
      ];

      const { result } = renderHook(() => useTourEngine(createProps({ steps, debug: true })));

      await waitFor(() => expect(mockOnEvent).toHaveBeenCalledTimes(3));
      mockOnEvent.mockClear();
      consoleLogSpy.mockClear();

      // Make .missing target permanently missing before advancing
      vi.mocked(getElement).mockImplementation(target => {
        if (target === '.missing') return null;

        return mockElement;
      });

      act(() => {
        result.current.controls.next();
      });

      // STEP_AFTER fires, then COMPLETE→INIT starts polling for 200ms
      // Wait for polling to time out and fire TARGET_NOT_FOUND
      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          expect.objectContaining({ type: EVENTS.TARGET_NOT_FOUND, index: 1 }),
          expectControls(),
        );
      });

      const notFoundCalls = mockOnEvent.mock.calls.filter(
        (call: any[]) => call[0]?.type === EVENTS.TARGET_NOT_FOUND,
      );

      expect(notFoundCalls).toHaveLength(1);

      expect(consoleLogSpy).toHaveBeenCalledWith(
        expect.stringMatching(/^step:1 %cTarget not mounted%c /),
        'font-weight: bold',
        'color: gray; font-weight: normal',
        expect.objectContaining({ target: '.missing' }),
      );
    });

    it('should skip polling with targetWaitTimeout: 0', async () => {
      const steps: Step[] = [
        { target: '.step-1', content: 'Step 1', skipBeacon: true },
        { target: '.missing', content: 'Missing', skipBeacon: true, targetWaitTimeout: 0 },
      ];

      const { result } = renderHook(() => useTourEngine(createProps({ steps })));

      await waitFor(() => expect(mockOnEvent).toHaveBeenCalledTimes(3));
      mockOnEvent.mockClear();

      // Make target missing before advancing
      vi.mocked(getElement).mockImplementation(target => {
        if (target === '.missing') return null;

        return mockElement;
      });

      act(() => {
        result.current.controls.next();
      });

      // TARGET_NOT_FOUND should fire immediately without polling delay
      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          expect.objectContaining({ type: EVENTS.TARGET_NOT_FOUND, index: 1 }),
          expectControls(),
        );
      });
    });

    it('should fire TARGET_NOT_FOUND exactly once in controlled mode', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });

      const steps: Step[] = [
        { target: '.step-1', content: 'Step 1', skipBeacon: true },
        { target: '.missing', content: 'Missing', skipBeacon: true, targetWaitTimeout: 300 },
      ];

      const { rerender } = renderHook((props: Props) => useTourEngine(props), {
        initialProps: createProps({ steps, stepIndex: 0 }),
      });

      await waitFor(() => expect(mockOnEvent).toHaveBeenCalledTimes(3));
      mockOnEvent.mockClear();

      vi.mocked(getElement).mockImplementation(target => {
        if (target === '.missing') return null;

        return mockElement;
      });

      rerender(createProps({ steps, stepIndex: 1 }));

      await act(async () => {
        vi.advanceTimersByTime(400);
      });

      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          expect.objectContaining({ type: EVENTS.TARGET_NOT_FOUND }),
          expectControls(),
        );
      });

      const notFoundCalls = mockOnEvent.mock.calls.filter(
        (call: any[]) => call[0]?.type === EVENTS.TARGET_NOT_FOUND,
      );

      expect(notFoundCalls).toHaveLength(1);

      vi.useRealTimers();
    });

    it('should set waiting flag immediately during polling', async () => {
      const steps: Step[] = [
        { target: '.step-1', content: 'Step 1', skipBeacon: true },
        {
          target: '.slow',
          content: 'Slow',
          skipBeacon: true,
          targetWaitTimeout: 2000,
          loaderDelay: 200,
        },
      ];

      const { result } = renderHook(() => useTourEngine(createProps({ steps })));

      await waitFor(() => expect(mockOnEvent).toHaveBeenCalledTimes(3));

      // Make .slow target missing before advancing
      vi.mocked(getElement).mockImplementation(target => {
        if (target === '.slow') return null;

        return mockElement;
      });

      act(() => {
        result.current.controls.next();
      });

      // COMPLETE→INIT starts polling — waiting is set immediately
      await waitFor(() => {
        expect(result.current.state.waiting).toBe(true);
      });

      // Target appears — waiting clears
      vi.mocked(getElement).mockReturnValue(mockElement);

      await waitFor(() => {
        expect(result.current.state.waiting).toBe(false);
      });
    });
  });

  describe('Controlled Mode', () => {
    it('should fire NEXT action when stepIndex increases', async () => {
      const steps: Step[] = [
        { target: '.step-1', content: 'Step 1', skipBeacon: true },
        { target: '.step-2', content: 'Step 2', skipBeacon: true },
      ];

      const { rerender, result } = renderHook((props: Props) => useTourEngine(props), {
        initialProps: createProps({ steps, stepIndex: 0 }),
      });

      await waitFor(() => expect(mockOnEvent).toHaveBeenCalledTimes(3));

      expect(result.current.state.controlled).toBe(true);
      mockOnEvent.mockClear();

      rerender(createProps({ steps, stepIndex: 1 }));

      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          getEventResponse({
            action: ACTIONS.NEXT,
            controlled: true,
            index: 1,
            lifecycle: LIFECYCLE.READY,
            size: 2,
            type: EVENTS.STEP_BEFORE,
          }),
          expectControls(),
        );
      });
    });

    it('should fire PREV action when stepIndex decreases', async () => {
      const steps: Step[] = [
        { target: '.step-1', content: 'Step 1', skipBeacon: true },
        { target: '.step-2', content: 'Step 2', skipBeacon: true },
      ];

      const { rerender } = renderHook((props: Props) => useTourEngine(props), {
        initialProps: createProps({ steps, stepIndex: 1 }),
      });

      await waitFor(() => expect(mockOnEvent).toHaveBeenCalledTimes(3));
      mockOnEvent.mockClear();

      rerender(createProps({ steps, stepIndex: 0 }));

      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          getEventResponse({
            action: ACTIONS.PREV,
            controlled: true,
            index: 0,
            lifecycle: LIFECYCLE.READY,
            size: 2,
            type: EVENTS.STEP_BEFORE,
          }),
          expectControls(),
        );
      });
    });

    it('should ignore stepIndex changes when tour is finished', async () => {
      const steps: Step[] = [
        { target: '.step-1', content: 'Step 1', skipBeacon: true },
        { target: '.step-2', content: 'Step 2', skipBeacon: true },
        { target: '.step-3', content: 'Step 3', skipBeacon: true },
      ];

      const { rerender, result } = renderHook((props: Props) => useTourEngine(props), {
        initialProps: createProps({ steps, stepIndex: 1 }),
      });

      await waitFor(() => expect(mockOnEvent).toHaveBeenCalledTimes(3));

      // skip() at index > 0 so previousStep exists and TOUR_END fires
      act(() => {
        result.current.controls.skip();
      });

      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          expect.objectContaining({ type: EVENTS.TOUR_END }),
          expectControls(),
        );
      });

      mockOnEvent.mockClear();

      rerender(createProps({ steps, stepIndex: 2 }));

      // Give time for any async effects to settle
      await act(async () => {
        await new Promise(resolve => {
          setTimeout(resolve, 50);
        });
      });

      const navCallbacks = mockOnEvent.mock.calls.filter(
        (call: any[]) => call[0] && [EVENTS.STEP_BEFORE, EVENTS.TOUR_START].includes(call[0].type),
      );

      expect(navCallbacks).toHaveLength(0);
    });

    it('should reset positioned state when stepIndex changes', async () => {
      const steps: Step[] = [
        { target: '.step-1', content: 'Step 1', skipBeacon: true },
        { target: '.step-2', content: 'Step 2', skipBeacon: true },
      ];

      const { rerender, result } = renderHook((props: Props) => useTourEngine(props), {
        initialProps: createProps({ steps, stepIndex: 0 }),
      });

      // Wait for step 0 to reach TOOLTIP
      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          expect.objectContaining({ type: EVENTS.TOOLTIP, index: 0 }),
          expectControls(),
        );
      });

      // Simulate what Floater does: set positioned to true (as it would in a real browser)
      act(() => {
        result.current.store.current.updateState({ positioned: true });
      });

      expect(result.current.state.positioned).toBe(true);

      mockOnEvent.mockClear();

      // Advance to step 1 via stepIndex (controlled mode)
      // usePropSync must reset positioned to false, otherwise the scroll effect
      // won't detect the positioned change and the lifecycle gets stuck
      rerender(createProps({ steps, stepIndex: 1 }));

      await waitFor(() => {
        expect(result.current.state.positioned).toBe(false);
      });

      // The lifecycle should still reach TOOLTIP for step 1
      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          expect.objectContaining({ type: EVENTS.TOOLTIP, index: 1 }),
          expectControls(),
        );
      });
    });
  });

  describe('Prop Changes', () => {
    it('should start the tour when run changes from false to true', async () => {
      const { rerender } = renderHook((props: Props) => useTourEngine(props), {
        initialProps: createProps({ run: false }),
      });

      expect(mockOnEvent).not.toHaveBeenCalled();

      rerender(createProps({ run: true }));

      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          expect.objectContaining({ type: EVENTS.TOUR_START }),
          expectControls(),
        );
      });
    });

    it('should stop the tour when run changes from true to false', async () => {
      const { rerender } = renderHook((props: Props) => useTourEngine(props), {
        initialProps: createProps({ run: true }),
      });

      await waitFor(() => expect(mockOnEvent).toHaveBeenCalledTimes(3));
      mockOnEvent.mockClear();

      rerender(createProps({ run: false }));

      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          getEventResponse({
            action: ACTIONS.STOP,
            index: 0,
            lifecycle: LIFECYCLE.COMPLETE,
            status: STATUS.PAUSED,
            type: EVENTS.TOUR_STATUS,
          }),
          expectControls(),
        );
      });
    });

    it('should return stable mergedProps reference when props are deeply equal', async () => {
      const initialProps: Props = {
        steps: testSteps,
        onEvent: mockOnEvent,
        continuous: true,
        run: true,
      };

      const { rerender, result } = renderHook((props: Props) => useTourEngine(props), {
        initialProps,
      });

      await waitFor(() => expect(mockOnEvent).toHaveBeenCalledTimes(3));

      const firstRef = result.current.mergedProps;

      // Re-render with a new object that is deeply equal
      rerender({ ...initialProps });

      expect(result.current.mergedProps).toBe(firstRef);
    });

    it('should update store size when steps change', async () => {
      const initialSteps: Step[] = [{ target: '.step-1', content: 'Step 1', skipBeacon: true }];

      const { rerender, result } = renderHook((props: Props) => useTourEngine(props), {
        initialProps: createProps({ steps: initialSteps, run: false }),
      });

      expect(result.current.state.size).toBe(1);

      rerender(createProps({ steps: testSteps, run: false }));

      await waitFor(() => {
        expect(result.current.state.size).toBe(3);
      });
    });
  });

  describe('Scroll', () => {
    beforeEach(() => {
      vi.mocked(needsScrolling).mockReturnValue(true);
    });

    afterEach(() => {
      vi.mocked(needsScrolling).mockReturnValue(false);
    });

    const mockPositionData = {
      placement: 'bottom' as const,
      x: 0,
      y: 0,
      middlewareData: { offset: { x: 0, y: 20, placement: 'bottom' as const } },
    };

    it('should call scrollTo when scrollToFirstStep is true', async () => {
      const { result } = renderHook(() => useTourEngine(createProps({ scrollToFirstStep: true })));

      await waitFor(() => expect(mockOnEvent).toHaveBeenCalledTimes(2));

      act(() => {
        result.current.store.current.setPositionData('tooltip', mockPositionData);
      });

      await waitFor(() => expect(scrollTo).toHaveBeenCalled());
    });

    it('should NOT call scrollTo when skipScroll is true on the step', async () => {
      vi.mocked(needsScrolling).mockReturnValue(false);
      const steps: Step[] = [
        { target: '.step-1', content: 'Step 1', skipBeacon: true, skipScroll: true },
      ];

      const { result } = renderHook(() =>
        useTourEngine(createProps({ steps, scrollToFirstStep: true })),
      );

      await waitFor(() => expect(mockOnEvent).toHaveBeenCalledTimes(3));

      act(() => {
        result.current.store.current.setPositionData('tooltip', mockPositionData);
      });

      expect(scrollTo).not.toHaveBeenCalled();
    });

    it('should cancel previous scroll before starting new scroll', async () => {
      const cancelMock = vi.fn();

      vi.mocked(scrollTo).mockReturnValue({
        cancel: cancelMock,
        promise: Promise.resolve(),
      });

      const { result } = renderHook(() => useTourEngine(createProps({ scrollToFirstStep: true })));

      await waitFor(() => expect(mockOnEvent).toHaveBeenCalledTimes(2));

      act(() => {
        result.current.store.current.setPositionData('tooltip', mockPositionData);
      });

      await waitFor(() => expect(scrollTo).toHaveBeenCalled());

      act(() => {
        result.current.controls.next();
      });

      await waitFor(() => expect(mockOnEvent).toHaveBeenCalledTimes(7));

      act(() => {
        result.current.store.current.setPositionData('tooltip', mockPositionData);
      });

      await waitFor(() => expect(cancelMock).toHaveBeenCalled());
    });

    it('should clamp negative scrollY to 0', async () => {
      vi.mocked(getScrollTo).mockReturnValue(-100);

      const { result } = renderHook(() => useTourEngine(createProps({ scrollToFirstStep: true })));

      await waitFor(() => expect(mockOnEvent).toHaveBeenCalledTimes(2));

      act(() => {
        result.current.store.current.setPositionData('tooltip', mockPositionData);
      });

      await waitFor(() => expect(scrollTo).toHaveBeenCalledWith(0, expect.any(Object)));
    });

    it('should use scrollTarget for scroll calculations when set', async () => {
      const scrollTargetElement = document.createElement('div');

      vi.mocked(needsScrolling).mockReturnValue(true);
      vi.mocked(getElement).mockImplementation(selector => {
        if (selector === '.scroll-target') return scrollTargetElement;

        return mockElement;
      });

      const steps: Step[] = [
        {
          target: '.step-1',
          content: 'Step 1',
          skipBeacon: true,
          scrollTarget: '.scroll-target',
        },
      ];

      const { result } = renderHook(() =>
        useTourEngine(createProps({ steps, scrollToFirstStep: true })),
      );

      await waitFor(() => expect(mockOnEvent).toHaveBeenCalledTimes(2));

      act(() => {
        result.current.store.current.setPositionData('tooltip', mockPositionData);
      });

      await waitFor(() => expect(scrollTo).toHaveBeenCalled());
      expect(getElement).toHaveBeenCalledWith('.scroll-target');
    });
  });

  describe('Edge Cases', () => {
    it('should not fire callbacks when run=false', async () => {
      const { result } = renderHook(() => useTourEngine(createProps({ run: false })));

      // Give time for any async effects
      await act(async () => {
        await new Promise(resolve => {
          setTimeout(resolve, 50);
        });
      });

      expect(mockOnEvent).not.toHaveBeenCalled();
      expect(result.current.state.status).toBe(STATUS.READY);
    });

    it('should not crash with empty steps', () => {
      expect(() => {
        renderHook(() => useTourEngine(createProps({ steps: [] })));
      }).not.toThrow();
    });

    it('should use TOOLTIP for center placement (beacon hidden)', async () => {
      const steps: Step[] = [{ target: '.step-1', content: 'Step 1', placement: 'center' }];

      renderHook(() => useTourEngine(createProps({ steps, continuous: false })));

      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledTimes(3);
      });

      expect(mockOnEvent).toHaveBeenNthCalledWith(
        3,
        getEventResponse({
          action: ACTIONS.UPDATE,
          index: 0,
          lifecycle: LIFECYCLE.TOOLTIP,
          size: 1,
          type: EVENTS.TOOLTIP,
        }),
        expectControls(),
      );
    });

    it('should track lastAction for STEP_BEFORE callback after NEXT', async () => {
      const { result } = renderHook(() => useTourEngine(createProps()));

      await waitFor(() => expect(mockOnEvent).toHaveBeenCalledTimes(3));
      mockOnEvent.mockClear();

      act(() => {
        result.current.controls.next();
      });

      // next() triggers STEP_AFTER → STEP_BEFORE with NEXT action preserved
      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          getEventResponse({
            action: ACTIONS.NEXT,
            index: 1,
            lifecycle: LIFECYCLE.READY,
            type: EVENTS.STEP_BEFORE,
          }),
          expectControls(),
        );
      });
    });

    it('should reset any placement from COMPLETE to INIT', async () => {
      const steps: Step[] = [
        { target: '.step-1', content: 'Step 1', placement: 'center', skipBeacon: true },
        { target: '.step-2', content: 'Step 2', skipBeacon: true },
      ];

      const { result } = renderHook(() => useTourEngine(createProps({ steps })));

      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          expect.objectContaining({ type: EVENTS.TOOLTIP, index: 0 }),
          expectControls(),
        );
      });
      mockOnEvent.mockClear();

      // Manually set lifecycle to COMPLETE — should reset COMPLETE→INIT→READY→TOOLTIP
      act(() => {
        result.current.store.current.updateState({ lifecycle: LIFECYCLE.COMPLETE });
      });

      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          expect.objectContaining({ type: EVENTS.TOOLTIP, index: 0 }),
          expectControls(),
        );
      });
    });

    it('should auto-advance backward when PREV target is missing', async () => {
      const steps: Step[] = [
        { target: '.step-1', content: 'Step 1', skipBeacon: true },
        { target: '.missing', content: 'Missing', skipBeacon: true, targetWaitTimeout: 150 },
        { target: '.step-3', content: 'Step 3', skipBeacon: true },
      ];

      const { result } = renderHook(() => useTourEngine(createProps({ steps })));

      await waitFor(() => expect(mockOnEvent).toHaveBeenCalledTimes(3));

      // Advance to step 2
      mockOnEvent.mockClear();
      act(() => {
        result.current.controls.next();
      });
      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          expect.objectContaining({ type: EVENTS.TOOLTIP, index: 1 }),
          expectControls(),
        );
      });

      // Advance to step 3
      mockOnEvent.mockClear();
      act(() => {
        result.current.controls.next();
      });
      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          expect.objectContaining({ type: EVENTS.TOOLTIP, index: 2 }),
          expectControls(),
        );
      });

      // Now at step 3 (index 2). Make step 2 target missing.
      vi.mocked(getElement).mockImplementation(target => {
        if (target === '.missing') return null;

        return mockElement;
      });

      mockOnEvent.mockClear();

      act(() => {
        result.current.controls.prev();
      });

      // STEP_AFTER for step 3, then TARGET_NOT_FOUND for step 2 (index 1)
      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          expect.objectContaining({ type: EVENTS.TARGET_NOT_FOUND, index: 1 }),
          expectControls(),
        );
      });

      // Auto-advance backward to step 1 (index 0)
      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          expect.objectContaining({ type: EVENTS.STEP_BEFORE, index: 0 }),
          expectControls(),
        );
      });
    });

    it('should warn when steps become invalid', async () => {
      const { rerender } = renderHook((props: Props) => useTourEngine(props), {
        initialProps: createProps({ debug: true }),
      });

      await waitFor(() => expect(mockOnEvent).toHaveBeenCalledTimes(3));
      consoleLogSpy.mockClear();

      // Steps without target are invalid
      const invalidSteps = [{ content: 'No target' }] as unknown as Step[];

      rerender(createProps({ steps: invalidSteps, debug: true }));

      await waitFor(() => {
        expect(consoleLogSpy).toHaveBeenCalledWith(
          expect.stringMatching(/^tour %cSteps are not valid%c /),
          'font-weight: bold',
          'color: gray; font-weight: normal',
          invalidSteps,
        );
      });
    });
  });

  describe('Async steps', () => {
    const invalidSteps = [{ content: 'No target' }] as unknown as Step[];
    const beaconSteps = testSteps.map(step => ({ ...step, skipBeacon: false }));

    const getTourStarts = () =>
      mockOnEvent.mock.calls.filter(([data]) => data.type === EVENTS.TOUR_START);

    const setup = (props: Partial<Props>, strict = false) =>
      renderHook((hookProps: Props) => useTourEngine(hookProps), {
        initialProps: createProps(props),
        wrapper: strict ? StrictMode : undefined,
      });

    /** Renders the hook next to a component that suspends, so React discards that render */
    const setupSuspense = (props: Partial<Props> = {}) => {
      const pending = new Promise(() => {});
      const result = {} as { current: ReturnType<typeof useTourEngine> };

      function Tour(hookProps: Props) {
        result.current = useTourEngine(hookProps);

        return null;
      }

      function Sibling({ suspend }: { suspend: boolean }) {
        if (suspend) {
          throw pending;
        }

        return null;
      }

      const getTree = (nextProps: Partial<Props>, suspend: boolean) =>
        createElement(
          Suspense,
          { fallback: null },
          createElement(Tour, createProps(nextProps)),
          createElement(Sibling, { suspend }),
        );

      const { rerender } = render(getTree(props, false));

      return {
        result,
        rerender: (nextProps: Partial<Props>, suspend = false) =>
          rerender(getTree(nextProps, suspend)),
      };
    };

    const expectStartedOnce = async (
      result: ReturnType<typeof setup>['result'],
      index: number = 0,
    ) => {
      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          expect.objectContaining({ type: EVENTS.STEP_BEFORE, index }),
          expectControls(),
        );
      });

      expect(result.current.state.status).toBe(STATUS.RUNNING);
      expect(getTourStarts()).toHaveLength(1);
      expect(getTourStarts()[0][0]).toEqual(
        expect.objectContaining({ action: ACTIONS.START, index, lifecycle: LIFECYCLE.INIT }),
      );
    };

    it.each([
      { name: 'uncontrolled', props: {}, index: 0 },
      { name: 'initialStepIndex', props: { initialStepIndex: 1 }, index: 1 },
      { name: 'out of bounds initialStepIndex', props: { initialStepIndex: 99 }, index: 0 },
      { name: 'controlled', props: { stepIndex: 1 }, index: 1 },
      { name: 'StrictMode', props: {}, index: 0, strict: true },
    ])('should wait for steps when run is true ($name)', async ({ index, props, strict }) => {
      const { rerender, result } = setup({ ...props, steps: [] }, strict);

      expect(result.current.state.status).toBe(STATUS.WAITING);
      expect(mockOnEvent).not.toHaveBeenCalled();

      rerender(createProps(props));

      await expectStartedOnce(result, index);
    });

    it('should start when invalid steps are replaced with valid ones', async () => {
      const { rerender, result } = setup({ steps: invalidSteps });

      expect(result.current.state).toEqual(
        expect.objectContaining({ size: 0, status: STATUS.WAITING }),
      );

      rerender(createProps());

      await expectStartedOnce(result);
    });

    it('should start when run is enabled with invalid steps that are later replaced', async () => {
      const { rerender, result } = setup({ run: false, steps: invalidSteps });

      rerender(createProps({ steps: invalidSteps }));
      expect(result.current.state.status).toBe(STATUS.WAITING);

      rerender(createProps());

      await expectStartedOnce(result);
    });

    it('should be READY when steps load before run', async () => {
      const { rerender, result } = setup({ run: false, steps: [] });

      expect(result.current.state.status).toBe(STATUS.IDLE);

      rerender(createProps({ run: false }));
      expect(result.current.state.status).toBe(STATUS.READY);

      rerender(createProps());

      await expectStartedOnce(result);
    });

    it('should start at initialStepIndex when controls.start() is called before steps load', async () => {
      const { rerender, result } = setup({ initialStepIndex: 1, run: false, steps: [] });

      act(() => {
        result.current.controls.start();
      });

      expect(result.current.state.status).toBe(STATUS.WAITING);

      rerender(createProps({ initialStepIndex: 1, run: false }));

      await expectStartedOnce(result, 1);
    });

    it.each([
      { name: 'with the steps', early: false },
      { name: 'before the steps', early: true },
    ])('should use the latest initialStepIndex when it changes $name', async ({ early }) => {
      const { rerender, result } = setup({ steps: [] });

      if (early) {
        rerender(createProps({ initialStepIndex: 2, steps: [] }));
      }

      expect(mockOnEvent).not.toHaveBeenCalled();

      rerender(createProps({ initialStepIndex: 2 }));

      await expectStartedOnce(result, 2);
    });

    it.each([
      { name: 'with the steps', early: false },
      { name: 'before the steps', early: true },
    ])(
      'should fire TOUR_START with the START action when stepIndex changes $name',
      async ({ early }) => {
        const { rerender, result } = setup({ stepIndex: 0, steps: [] });

        if (early) {
          rerender(createProps({ stepIndex: 1, steps: [] }));
        }

        expect(mockOnEvent).not.toHaveBeenCalled();

        rerender(createProps({ stepIndex: 1 }));

        await expectStartedOnce(result, 1);
      },
    );

    it.each([99, -1])(
      'should start at 0 when run is enabled with an out of bounds initialStepIndex (%i)',
      async initialStepIndex => {
        const { rerender, result } = setup({ initialStepIndex, run: false });

        expect(mockOnEvent).not.toHaveBeenCalled();

        rerender(createProps({ initialStepIndex }));

        await expectStartedOnce(result);
      },
    );

    it.each([99, -1])(
      'should start at 0 when run is enabled before steps load with an out of bounds initialStepIndex (%i)',
      async initialStepIndex => {
        const { rerender, result } = setup({ initialStepIndex, run: false, steps: [] });

        rerender(createProps({ initialStepIndex, steps: [] }));
        expect(mockOnEvent).not.toHaveBeenCalled();

        rerender(createProps({ initialStepIndex }));

        await expectStartedOnce(result);
      },
    );

    it('should stay paused at 0 with an out of bounds initialStepIndex', async () => {
      const { rerender, result } = setup({ initialStepIndex: 99, steps: [] });

      rerender(createProps({ initialStepIndex: 99, run: false, steps: [] }));
      rerender(createProps({ initialStepIndex: 99, run: false }));

      expect(result.current.state).toEqual(
        expect.objectContaining({ index: 0, status: STATUS.PAUSED }),
      );

      rerender(createProps({ initialStepIndex: 99 }));

      await expectStartedOnce(result);
    });

    it.each([
      {
        name: 'waiting',
        sequence: [{ stepIndex: 0, steps: [] }, { stepIndex: 1 }],
      },
      {
        name: 'ready',
        sequence: [{ run: false, stepIndex: 0 }, { run: false, stepIndex: 1 }, { stepIndex: 1 }],
      },
      {
        name: 'paused before steps load',
        sequence: [
          { stepIndex: 0, steps: [] },
          { run: false, stepIndex: 0, steps: [] },
          { run: false, stepIndex: 1 },
          { stepIndex: 1 },
        ],
      },
    ])(
      'should show the first beacon when stepIndex changes while $name',
      async ({ sequence }: { sequence: Array<Partial<Props>> }) => {
        const withBeacon = (props: Partial<Props>) => ({ steps: beaconSteps, ...props });
        const { rerender, result } = setup(withBeacon(sequence[0]));

        sequence.slice(1).forEach(props => rerender(createProps(withBeacon(props))));

        await expectStartedOnce(result, 1);
        await waitFor(() => {
          expect(mockOnEvent).toHaveBeenCalledWith(
            expect.objectContaining({ type: EVENTS.BEACON, index: 1 }),
            expectControls(),
          );
        });
        expect(mockOnEvent).toHaveBeenCalledWith(
          expect.objectContaining({ type: EVENTS.STEP_BEFORE, action: ACTIONS.UPDATE, index: 1 }),
          expectControls(),
        );
      },
    );

    it('should keep stepIndex changes as navigation while paused mid-tour', async () => {
      const { rerender } = setup({ stepIndex: 0, steps: beaconSteps });

      await waitFor(() => expect(getTourStarts()).toHaveLength(1));

      rerender(createProps({ run: false, stepIndex: 0, steps: beaconSteps }));
      rerender(createProps({ run: false, stepIndex: 1, steps: beaconSteps }));
      rerender(createProps({ run: false, stepIndex: 2, steps: beaconSteps }));
      rerender(createProps({ stepIndex: 2, steps: beaconSteps }));

      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          expect.objectContaining({ type: EVENTS.STEP_BEFORE, action: ACTIONS.NEXT, index: 2 }),
          expectControls(),
        );
      });
    });

    it.each([true, false])('should report invalid steps on mount (run: %s)', run => {
      setup({ debug: true, run, steps: invalidSteps });

      expect(mockOnEvent).toHaveBeenCalledTimes(1);
      expect(mockOnEvent).toHaveBeenCalledWith(
        expect.objectContaining({ type: EVENTS.ERROR, error: new Error('Steps are not valid') }),
        expectControls(),
      );
      expect(consoleLogSpy).toHaveBeenCalledWith(
        expect.stringMatching(/^tour %ctarget is missing from the step%c /),
        'font-weight: bold',
        'color: gray; font-weight: normal',
      );
    });

    it.each([
      ['without a target', invalidSteps, { target: '', content: 'No target' }],
      ['with a null target', [{ target: null, content: 'Null' }], { target: '', content: 'Null' }],
      ['that are not objects', ['step'], { target: '', content: '' }],
      ['that are null', null, { target: '', content: '' }],
    ])('should report a step with the defaults for steps %s', (_, steps, expected) => {
      setup({ locale: { next: 'Go' }, steps: steps as unknown as Step[] });

      expect(mockOnEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          type: EVENTS.ERROR,
          step: expect.objectContaining({
            ...expected,
            locale: expect.objectContaining({ next: 'Go', skip: 'Skip' }),
            styles: expect.objectContaining({ tooltip: expect.any(Object) }),
          }),
        }),
        expectControls(),
      );
    });

    it('should not finish when stepIndex is out of bounds before the tour runs', async () => {
      const { rerender, result } = setup({ run: false, stepIndex: 5, steps: [] });

      rerender(createProps({ run: false, stepIndex: 5 }));
      expect(result.current.state.status).toBe(STATUS.READY);

      rerender(createProps({ run: false, stepIndex: 1 }));
      rerender(createProps({ stepIndex: 1 }));

      await expectStartedOnce(result, 1);
    });

    it('should log when a running tour has an out of bounds stepIndex', async () => {
      const { result } = setup({ debug: true, stepIndex: 5 });

      await waitFor(() => expect(result.current.state.status).toBe(STATUS.FINISHED));

      expect(consoleLogSpy).toHaveBeenCalledWith(
        expect.stringMatching(/^tour %cstepIndex is out of bounds%c /),
        'font-weight: bold',
        'color: gray; font-weight: normal',
        5,
      );
    });

    it('should not start when steps load as run is disabled', () => {
      const { rerender, result } = setup({ steps: [] });

      rerender(createProps({ run: false }));

      expect(result.current.state.status).toBe(STATUS.PAUSED);
      expect(result.current.store.current.isStarted()).toBe(false);
      expect(getTourStarts()).toHaveLength(0);
    });

    it('should keep running the last valid steps when invalid ones arrive', async () => {
      const { rerender, result } = setup({});

      await waitFor(() => expect(getTourStarts()).toHaveLength(1));

      rerender(createProps({ steps: invalidSteps }));
      act(() => {
        result.current.controls.next();
      });

      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          expect.objectContaining({
            type: EVENTS.TOOLTIP,
            index: 1,
            step: expect.objectContaining({ target: '.step-2' }),
          }),
          expectControls(),
        );
      });
    });

    it('should continue a running tour when emptied steps return', async () => {
      const { rerender } = setup({ stepIndex: 0 });

      await waitFor(() => expect(getTourStarts()).toHaveLength(1));

      rerender(createProps({ stepIndex: 1, steps: [] }));
      rerender(createProps({ stepIndex: 1 }));

      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          expect.objectContaining({ type: EVENTS.STEP_BEFORE, index: 1 }),
          expectControls(),
        );
      });
      expect(getTourStarts()).toHaveLength(1);
    });

    it.each([
      { name: 'resume when the same steps', props: {}, nextSteps: testSteps, index: 2 },
      { name: 'start over when different steps', props: {}, nextSteps: beaconSteps, index: 0 },
      {
        name: 'use initialStepIndex when different steps',
        props: { initialStepIndex: 1 },
        nextSteps: beaconSteps,
        index: 1,
      },
    ])(
      'should $name load after being emptied while paused',
      async ({ index, nextSteps, props }) => {
        const { rerender, result } = setup(props);

        await waitFor(() => expect(getTourStarts()).toHaveLength(1));

        act(() => {
          result.current.controls.go(2);
        });
        await waitFor(() => {
          expect(mockOnEvent).toHaveBeenCalledWith(
            expect.objectContaining({ type: EVENTS.TOOLTIP, index: 2 }),
            expectControls(),
          );
        });

        rerender(createProps({ ...props, run: false }));
        rerender(createProps({ ...props, run: false, steps: [] }));
        rerender(createProps({ ...props, run: false, steps: nextSteps }));

        expect(result.current.state).toEqual(
          expect.objectContaining({ index, status: STATUS.PAUSED }),
        );
      },
    );

    it('should keep navigation actions after an indexed start on a running tour', async () => {
      const props = { stepIndex: 0, steps: beaconSteps };
      const { rerender, result } = setup(props);

      await waitFor(() => expect(getTourStarts()).toHaveLength(1));

      act(() => {
        result.current.controls.start(0);
      });
      rerender(createProps({ ...props, stepIndex: 1 }));

      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          expect.objectContaining({ type: EVENTS.STEP_BEFORE, action: ACTIONS.NEXT, index: 1 }),
          expectControls(),
        );
      });
    });

    it('should fire TOUR_STATUS for reset() after stop()', async () => {
      const { result } = setup({});

      await waitFor(() => expect(getTourStarts()).toHaveLength(1));

      act(() => {
        result.current.controls.stop();
      });
      act(() => {
        result.current.controls.reset();
      });

      expect(mockOnEvent).toHaveBeenCalledWith(
        expect.objectContaining({ type: EVENTS.TOUR_STATUS, action: ACTIONS.RESET }),
        expectControls(),
      );
    });

    it('should not carry the last action to a new tour when stopped without steps', async () => {
      const { rerender, result } = setup({});

      await waitFor(() => expect(getTourStarts()).toHaveLength(1));

      act(() => {
        result.current.controls.next();
      });
      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          expect.objectContaining({ type: EVENTS.TOOLTIP, index: 1 }),
          expectControls(),
        );
      });

      rerender(createProps({ run: false, steps: [] }));
      mockOnEvent.mockClear();
      rerender(createProps({ steps: beaconSteps }));

      await expectStartedOnce(result);
      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          expect.objectContaining({ type: EVENTS.BEACON, index: 0 }),
          expectControls(),
        );
      });
    });

    it('should check initialStepIndex against steps that change with it', async () => {
      const { rerender, result } = setup({ run: false, steps: testSteps.slice(0, 1) });

      rerender(createProps({ initialStepIndex: 2, run: false }));
      expect(mockOnEvent).not.toHaveBeenCalled();

      act(() => {
        result.current.controls.start();
      });

      await expectStartedOnce(result, 2);
    });

    it('should end a paused controlled tour when stepIndex moves past the last step', async () => {
      const { rerender, result } = setup({ stepIndex: 2 });

      await waitFor(() => expect(getTourStarts()).toHaveLength(1));

      rerender(createProps({ run: false, stepIndex: 2 }));
      rerender(createProps({ run: false, stepIndex: 3 }));

      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          expect.objectContaining({ type: EVENTS.TOUR_END, index: 2 }),
          expectControls(),
        );
      });
      expect(result.current.state.status).toBe(STATUS.FINISHED);
    });

    it('should keep a controlled tour running when shorter steps arrive before stepIndex', async () => {
      const nextSteps = beaconSteps.slice(0, 2);
      const { rerender, result } = setup({ stepIndex: 2 });

      await waitFor(() => expect(getTourStarts()).toHaveLength(1));

      rerender(createProps({ stepIndex: 2, steps: nextSteps }));
      expect(result.current.state.status).toBe(STATUS.RUNNING);

      rerender(createProps({ stepIndex: 0, steps: nextSteps }));

      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          expect.objectContaining({ type: EVENTS.STEP_BEFORE, index: 0 }),
          expectControls(),
        );
      });
    });

    it('should continue after next() is called in the same update that empties the steps', async () => {
      const { rerender, result } = setup({});

      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          expect.objectContaining({ type: EVENTS.TOOLTIP, index: 0 }),
          expectControls(),
        );
      });

      // eslint-disable-next-line testing-library/no-unnecessary-act -- batches both updates
      act(() => {
        result.current.controls.next();
        rerender(createProps({ steps: [] }));
      });
      rerender(createProps());

      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          expect.objectContaining({ type: EVENTS.TOOLTIP, index: 1 }),
          expectControls(),
        );
      });
      expect(mockOnEvent).not.toHaveBeenCalledWith(
        expect.objectContaining({ type: EVENTS.TOUR_END }),
        expectControls(),
      );
    });

    it('should restart at 0 when reset(true) is called without steps', async () => {
      const props = { initialStepIndex: 1 };
      const { rerender, result } = setup(props);

      await waitFor(() => expect(getTourStarts()).toHaveLength(1));

      rerender(createProps({ ...props, steps: [] }));
      act(() => {
        result.current.controls.reset(true);
      });
      rerender(createProps({ ...props, steps: beaconSteps }));

      await waitFor(() => expect(getTourStarts()).toHaveLength(2));
      expect(getTourStarts()[1][0].index).toBe(0);
    });

    it.each(['next', 'prev', 'close'] as const)(
      'should ignore controls.%s() while a running tour has no steps',
      async method => {
        const { rerender, result } = setup({ initialStepIndex: 1 });

        await waitFor(() => expect(getTourStarts()).toHaveLength(1));

        rerender(createProps({ initialStepIndex: 1, steps: [] }));
        act(() => {
          result.current.controls[method]();
        });
        rerender(createProps({ initialStepIndex: 1 }));

        expect(result.current.state).toEqual(
          expect.objectContaining({ index: 1, status: STATUS.RUNNING }),
        );
      },
    );

    it('should fire TOUR_END with the last step when skipped without steps', async () => {
      const { rerender, result } = setup({ initialStepIndex: 2 });

      await waitFor(() => expect(getTourStarts()).toHaveLength(1));

      rerender(createProps({ initialStepIndex: 2, steps: [] }));
      act(() => {
        result.current.controls.skip();
      });

      expect(mockOnEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          type: EVENTS.TOUR_END,
          action: ACTIONS.SKIP,
          index: 2,
          status: STATUS.SKIPPED,
          step: expect.objectContaining({ target: '.step-3' }),
        }),
        expectControls(),
      );
    });

    it('should fire TOUR_END with the index of the last step when stepIndex changes without steps', async () => {
      const { rerender, result } = setup({ stepIndex: 0 });

      await waitFor(() => expect(getTourStarts()).toHaveLength(1));

      rerender(createProps({ stepIndex: 2, steps: [] }));
      act(() => {
        result.current.controls.skip();
      });

      expect(mockOnEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          type: EVENTS.TOUR_END,
          index: 0,
          step: expect.objectContaining({ target: '.step-1' }),
        }),
        expectControls(),
      );
    });

    it('should keep the last valid steps when a render with new ones is discarded', async () => {
      const { rerender, result } = setupSuspense();

      await waitFor(() => expect(getTourStarts()).toHaveLength(1));

      rerender({ steps: [{ target: '.discarded', content: 'Discarded' }] }, true);
      rerender({ steps: invalidSteps });

      expect(result.current.step?.target).toBe('.step-1');

      act(() => {
        result.current.controls.next();
      });

      await waitFor(() => expect(result.current.step?.target).toBe('.step-2'));
      expect(result.current.state.status).toBe(STATUS.RUNNING);
    });

    it('should not fire TOUR_END with a step from a discarded render', async () => {
      const { rerender, result } = setupSuspense();

      await waitFor(() => expect(getTourStarts()).toHaveLength(1));

      rerender({ steps: [{ target: '.discarded', content: 'Discarded' }] }, true);
      rerender({ steps: [] });
      act(() => {
        result.current.controls.skip();
      });

      expect(mockOnEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          type: EVENTS.TOUR_END,
          step: expect.objectContaining({ target: '.step-1' }),
        }),
        expectControls(),
      );
    });

    it('should wait for steps when they are null', async () => {
      const { rerender, result } = setup({ steps: null as unknown as Step[] });

      expect(result.current.state.status).toBe(STATUS.WAITING);
      expect(mockOnEvent).toHaveBeenCalledWith(
        expect.objectContaining({ type: EVENTS.ERROR }),
        expectControls(),
      );

      rerender(createProps());

      await expectStartedOnce(result);
    });

    it('should keep the index passed to controls.start() before steps load', async () => {
      const { rerender, result } = setup({ run: false, steps: [] });

      act(() => {
        result.current.controls.start(2);
      });
      expect(mockOnEvent).not.toHaveBeenCalled();

      rerender(createProps({ run: false }));

      await expectStartedOnce(result, 2);
    });

    it('should stay paused when run is disabled before steps load, and start when re-enabled', async () => {
      const { rerender, result } = setup({ steps: [] });

      rerender(createProps({ run: false, steps: [] }));
      expect(result.current.state.status).toBe(STATUS.PAUSED);

      rerender(createProps({ run: false }));
      expect(result.current.state.status).toBe(STATUS.PAUSED);
      expect(mockOnEvent).not.toHaveBeenCalled();

      rerender(createProps());

      await expectStartedOnce(result);
    });

    it('should wait again when run is toggled before steps load', async () => {
      const { rerender, result } = setup({ steps: [] });

      rerender(createProps({ run: false, steps: [] }));
      rerender(createProps({ steps: [] }));
      expect(result.current.state.status).toBe(STATUS.WAITING);

      rerender(createProps());

      await expectStartedOnce(result);
    });

    it('should wait for steps after reset(true)', async () => {
      const { rerender, result } = setup({ run: false, steps: [] });

      act(() => {
        result.current.controls.reset(true);
      });

      expect(result.current.state.status).toBe(STATUS.WAITING);

      rerender(createProps({ run: false }));

      await waitFor(() => expect(getTourStarts()).toHaveLength(1));
    });

    it('should not restart when steps change after reset()', async () => {
      const { rerender, result } = setup({});

      await waitFor(() => expect(getTourStarts()).toHaveLength(1));

      act(() => {
        result.current.controls.reset();
      });

      rerender(createProps({ steps: testSteps.slice(0, 2) }));

      expect(result.current.state).toEqual(
        expect.objectContaining({ size: 2, status: STATUS.READY }),
      );
      expect(getTourStarts()).toHaveLength(1);
    });

    it('should fire TOUR_START when a controlled tour restarts after being skipped', async () => {
      const { result } = setup({ stepIndex: 0 });

      await waitFor(() => expect(getTourStarts()).toHaveLength(1));

      act(() => {
        result.current.controls.skip();
      });
      expect(result.current.state.status).toBe(STATUS.SKIPPED);

      act(() => {
        result.current.controls.start(0);
      });

      await waitFor(() => expect(getTourStarts()).toHaveLength(2));
    });
  });

  describe('initialStepIndex', () => {
    it('should start at the specified step index', async () => {
      renderHook(() => useTourEngine(createProps({ initialStepIndex: 1 })));

      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledTimes(3);
      });

      expect(mockOnEvent).toHaveBeenNthCalledWith(
        1,
        getEventResponse({
          action: ACTIONS.START,
          index: 1,
          lifecycle: LIFECYCLE.INIT,
          type: EVENTS.TOUR_START,
        }),
        expectControls(),
      );

      expect(mockOnEvent).toHaveBeenNthCalledWith(
        2,
        getEventResponse({
          action: ACTIONS.UPDATE,
          index: 1,
          lifecycle: LIFECYCLE.READY,
          type: EVENTS.STEP_BEFORE,
        }),
        expectControls(),
      );
    });

    it('should be ignored in controlled mode', async () => {
      renderHook(() => useTourEngine(createProps({ initialStepIndex: 1, stepIndex: 0 })));

      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledTimes(3);
      });

      expect(mockOnEvent).toHaveBeenNthCalledWith(
        1,
        getEventResponse({
          action: ACTIONS.START,
          controlled: true,
          index: 0,
          lifecycle: LIFECYCLE.INIT,
          type: EVENTS.TOUR_START,
        }),
        expectControls(),
      );
    });

    it('should start at the specified step index when run changes to true', async () => {
      const { rerender } = renderHook((props: Props) => useTourEngine(props), {
        initialProps: createProps({ run: false }),
      });

      expect(mockOnEvent).not.toHaveBeenCalled();

      rerender(createProps({ run: true, initialStepIndex: 1 }));

      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledTimes(3);
      });

      expect(mockOnEvent).toHaveBeenNthCalledWith(
        1,
        getEventResponse({
          action: ACTIONS.START,
          index: 1,
          lifecycle: LIFECYCLE.INIT,
          type: EVENTS.TOUR_START,
        }),
        expectControls(),
      );

      expect(mockOnEvent).toHaveBeenNthCalledWith(
        2,
        getEventResponse({
          action: ACTIONS.UPDATE,
          index: 1,
          lifecycle: LIFECYCLE.READY,
          type: EVENTS.STEP_BEFORE,
        }),
        expectControls(),
      );
    });
  });

  describe('before hook', () => {
    it('should delay step transition with before hook', async () => {
      const steps: Step[] = [
        { target: '.step-1', content: 'Step 1', skipBeacon: true },
        {
          target: '.step-2',
          content: 'Step 2',
          skipBeacon: true,
          loaderDelay: 0,
          before: () => new Promise(resolve => setTimeout(resolve, 200)),
        },
      ];

      const { result } = renderHook(() => useTourEngine(createProps({ steps })));

      await waitFor(() => expect(mockOnEvent).toHaveBeenCalledTimes(3));
      mockOnEvent.mockClear();

      act(() => {
        result.current.controls.next();
      });

      // STEP_AFTER fires immediately
      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          expect.objectContaining({ type: EVENTS.STEP_AFTER, index: 0 }),
          expectControls(),
        );
      });

      // waiting should be true during the delay
      expect(result.current.state.waiting).toBe(true);

      // After real 200ms, STEP_BEFORE and TOOLTIP fire
      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          expect.objectContaining({ type: EVENTS.TOOLTIP, index: 1 }),
          expectControls(),
        );
      });

      expect(result.current.state.waiting).toBe(false);
    });

    it('should delay step transition with before in controlled mode', async () => {
      const steps: Step[] = [
        { target: '.step-1', content: 'Step 1', skipBeacon: true },
        {
          target: '.step-2',
          content: 'Step 2',
          skipBeacon: true,
          before: () => new Promise(resolve => setTimeout(resolve, 500)),
        },
      ];

      const { rerender, result } = renderHook((props: Props) => useTourEngine(props), {
        initialProps: createProps({ steps, stepIndex: 0 }),
      });

      await waitFor(() => expect(mockOnEvent).toHaveBeenCalledTimes(3));
      mockOnEvent.mockClear();

      rerender(createProps({ steps, stepIndex: 1 }));

      // waiting should be true during the delay
      await waitFor(() => {
        expect(result.current.state.waiting).toBe(true);
      });

      // After real 200ms, TOOLTIP fires
      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          expect.objectContaining({ type: EVENTS.TOOLTIP, index: 1 }),
          expectControls(),
        );
      });

      expect(result.current.state.waiting).toBe(false);
    });

    it('should delay step transition with async before', async () => {
      let resolveDelay: () => void;
      const delayPromise = new Promise<void>(resolve => {
        resolveDelay = resolve;
      });

      const steps: Step[] = [
        { target: '.step-1', content: 'Step 1', skipBeacon: true },
        {
          target: '.step-2',
          content: 'Step 2',
          skipBeacon: true,
          before: () => delayPromise,
        },
      ];

      const { result } = renderHook(() => useTourEngine(createProps({ steps })));

      await waitFor(() => expect(mockOnEvent).toHaveBeenCalledTimes(3));
      mockOnEvent.mockClear();

      act(() => {
        result.current.controls.next();
      });

      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          expect.objectContaining({ type: EVENTS.STEP_AFTER, index: 0 }),
          expectControls(),
        );
      });

      await waitFor(() => {
        expect(result.current.state.waiting).toBe(true);
      });

      // Resolve the async delay
      await act(async () => {
        resolveDelay!();
        await delayPromise;
      });

      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          expect.objectContaining({ type: EVENTS.TOOLTIP, index: 1 }),
          expectControls(),
        );
      });

      expect(result.current.state.waiting).toBe(false);
    });

    it('should pass callback data to async before', async () => {
      const beforeFn = vi.fn(() => Promise.resolve());

      const steps: Step[] = [
        { target: '.step-1', content: 'Step 1', skipBeacon: true },
        { target: '.step-2', content: 'Step 2', skipBeacon: true, before: beforeFn },
      ];

      const { result } = renderHook(() => useTourEngine(createProps({ steps })));

      await waitFor(() => expect(mockOnEvent).toHaveBeenCalledTimes(3));

      act(() => {
        result.current.controls.next();
      });

      await waitFor(() => {
        expect(beforeFn).toHaveBeenCalledWith(
          expect.objectContaining({
            action: expect.any(String),
            index: expect.any(Number),
            status: STATUS.RUNNING,
            step: expect.objectContaining({ target: '.step-2' }),
          }),
        );
      });
    });

    it('should proceed if async before rejects', async () => {
      const steps: Step[] = [
        { target: '.step-1', content: 'Step 1', skipBeacon: true },
        {
          target: '.step-2',
          content: 'Step 2',
          skipBeacon: true,
          before: () => Promise.reject(new Error('fail')),
        },
      ];

      const { result } = renderHook(() => useTourEngine(createProps({ steps })));

      await waitFor(() => expect(mockOnEvent).toHaveBeenCalledTimes(3));
      mockOnEvent.mockClear();

      act(() => {
        result.current.controls.next();
      });

      // Should still proceed to TOOLTIP despite rejection
      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          expect.objectContaining({ type: EVENTS.TOOLTIP, index: 1 }),
          expectControls(),
        );
      });

      expect(result.current.state.waiting).toBe(false);
    });

    it('should proceed after beforeTimeout if async before never resolves', async () => {
      const steps: Step[] = [
        { target: '.step-1', content: 'Step 1', skipBeacon: true },
        {
          target: '.step-2',
          content: 'Step 2',
          skipBeacon: true,
          before: () => new Promise<void>(() => {}),
          loaderDelay: 100,
          beforeTimeout: 500,
        },
      ];

      const { result } = renderHook(() => useTourEngine(createProps({ steps })));

      await waitFor(() => expect(mockOnEvent).toHaveBeenCalledTimes(3));
      mockOnEvent.mockClear();

      act(() => {
        result.current.controls.next();
      });

      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          expect.objectContaining({ type: EVENTS.STEP_AFTER, index: 0 }),
          expectControls(),
        );
      });

      await waitFor(() => {
        expect(result.current.state.waiting).toBe(true);
      });

      // After beforeTimeout (500ms), should proceed
      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          expect.objectContaining({ type: EVENTS.TOOLTIP, index: 1 }),
          expectControls(),
        );
      });

      expect(result.current.state.waiting).toBe(false);
    });
  });

  describe('after hook', () => {
    it('should call after with correct data when step completes', async () => {
      const afterFn = vi.fn();
      const steps: Step[] = [
        { target: '.step-1', content: 'Step 1', skipBeacon: true, after: afterFn },
        { target: '.step-2', content: 'Step 2', skipBeacon: true },
      ];

      const { result } = renderHook(() => useTourEngine(createProps({ steps })));

      await waitFor(() => expect(mockOnEvent).toHaveBeenCalledTimes(3));

      act(() => {
        result.current.controls.next();
      });

      await waitFor(() => {
        expect(afterFn).toHaveBeenCalledWith(
          expect.objectContaining({
            action: ACTIONS.NEXT,
            index: 0,
            step: expect.objectContaining({ target: '.step-1' }),
          }),
        );
      });
    });

    it('should not break the tour if after throws', async () => {
      const afterFn = vi.fn(() => {
        throw new Error('user error');
      });
      const steps: Step[] = [
        { target: '.step-1', content: 'Step 1', skipBeacon: true, after: afterFn },
        { target: '.step-2', content: 'Step 2', skipBeacon: true },
      ];

      const { result } = renderHook(() => useTourEngine(createProps({ steps })));

      await waitFor(() => expect(mockOnEvent).toHaveBeenCalledTimes(3));
      mockOnEvent.mockClear();

      act(() => {
        result.current.controls.next();
      });

      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          expect.objectContaining({ type: EVENTS.TOOLTIP, index: 1 }),
          expectControls(),
        );
      });

      expect(afterFn).toHaveBeenCalled();
    });
  });

  describe('event ordering', () => {
    it('should fire tour:start before step:before_hook when first step has before hook', async () => {
      const steps: Step[] = [
        {
          target: '.step-1',
          content: 'Step 1',
          skipBeacon: true,
          before: () => Promise.resolve(),
        },
      ];

      renderHook(() => useTourEngine(createProps({ steps })));

      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledTimes(4);
      });

      expect(mockOnEvent).toHaveBeenNthCalledWith(
        1,
        getEventResponse({
          action: ACTIONS.START,
          index: 0,
          lifecycle: LIFECYCLE.INIT,
          size: 1,
          type: EVENTS.TOUR_START,
        }),
        expectControls(),
      );

      expect(mockOnEvent).toHaveBeenNthCalledWith(
        2,
        getEventResponse({
          action: ACTIONS.START,
          index: 0,
          lifecycle: LIFECYCLE.INIT,
          size: 1,
          type: EVENTS.STEP_BEFORE_HOOK,
          waiting: true,
        }),
        expectControls(),
      );

      expect(mockOnEvent).toHaveBeenNthCalledWith(
        3,
        getEventResponse({
          action: ACTIONS.START,
          index: 0,
          lifecycle: LIFECYCLE.READY,
          size: 1,
          type: EVENTS.STEP_BEFORE,
        }),
        expectControls(),
      );

      expect(mockOnEvent).toHaveBeenNthCalledWith(
        4,
        getEventResponse({
          action: ACTIONS.UPDATE,
          index: 0,
          lifecycle: LIFECYCLE.TOOLTIP,
          size: 1,
          type: EVENTS.TOOLTIP,
        }),
        expectControls(),
      );
    });

    it('should fire step:after and step:after_hook before tour:end on last step', async () => {
      const afterFn = vi.fn();
      const steps: Step[] = [
        { target: '.step-1', content: 'Step 1', skipBeacon: true, after: afterFn },
      ];

      const { result } = renderHook(() => useTourEngine(createProps({ steps })));

      await waitFor(() => expect(mockOnEvent).toHaveBeenCalledTimes(3));
      mockOnEvent.mockClear();

      act(() => {
        result.current.controls.next();
      });

      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          expect.objectContaining({ type: EVENTS.TOUR_END }),
          expectControls(),
        );
      });

      const calls = mockOnEvent.mock.calls.map((call: any[]) => call[0]?.type);
      const stepAfterIndex = calls.indexOf(EVENTS.STEP_AFTER);
      const stepAfterHookIndex = calls.indexOf(EVENTS.STEP_AFTER_HOOK);
      const tourEndIndex = calls.indexOf(EVENTS.TOUR_END);

      expect(stepAfterIndex).toBeGreaterThanOrEqual(0);
      expect(stepAfterHookIndex).toBeGreaterThan(stepAfterIndex);
      expect(tourEndIndex).toBeGreaterThan(stepAfterHookIndex);

      expect(afterFn).toHaveBeenCalled();
    });

    it('should not fire step:after on skip (status is already SKIPPED)', async () => {
      const afterFn = vi.fn();
      const steps: Step[] = [
        { target: '.step-1', content: 'Step 1', skipBeacon: true, after: afterFn },
        { target: '.step-2', content: 'Step 2', skipBeacon: true },
      ];

      const { result } = renderHook(() => useTourEngine(createProps({ steps })));

      await waitFor(() => expect(mockOnEvent).toHaveBeenCalledTimes(3));
      mockOnEvent.mockClear();

      act(() => {
        result.current.controls.skip();
      });

      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          expect.objectContaining({ type: EVENTS.TOUR_END, status: STATUS.SKIPPED }),
          expectControls(),
        );
      });

      const calls = mockOnEvent.mock.calls.map((call: any[]) => call[0]?.type);

      expect(calls).not.toContain(EVENTS.STEP_AFTER);
      expect(calls).not.toContain(EVENTS.STEP_AFTER_HOOK);
      expect(afterFn).not.toHaveBeenCalled();
    });

    it('should fire tour:start before step:before_hook on stop/start resume', async () => {
      const steps: Step[] = [
        { target: '.step-1', content: 'Step 1', skipBeacon: true },
        {
          target: '.step-2',
          content: 'Step 2',
          skipBeacon: true,
          before: () => Promise.resolve(),
        },
      ];

      const { result } = renderHook(() => useTourEngine(createProps({ steps })));

      await waitFor(() => expect(mockOnEvent).toHaveBeenCalledTimes(3));

      act(() => {
        result.current.controls.next();
      });

      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          expect.objectContaining({ type: EVENTS.TOOLTIP, index: 1 }),
          expectControls(),
        );
      });

      act(() => {
        result.current.controls.stop();
      });

      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledWith(
          expect.objectContaining({ type: EVENTS.TOUR_STATUS, status: STATUS.PAUSED }),
          expectControls(),
        );
      });

      mockOnEvent.mockClear();

      act(() => {
        result.current.controls.start();
      });

      await waitFor(() => {
        expect(mockOnEvent).toHaveBeenCalledTimes(4);
      });

      expect(mockOnEvent).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          action: ACTIONS.START,
          type: EVENTS.TOUR_START,
        }),
        expectControls(),
      );

      expect(mockOnEvent).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          lifecycle: LIFECYCLE.INIT,
          type: EVENTS.STEP_BEFORE_HOOK,
        }),
        expectControls(),
      );

      expect(mockOnEvent).toHaveBeenNthCalledWith(
        3,
        expect.objectContaining({
          lifecycle: LIFECYCLE.READY,
          type: EVENTS.STEP_BEFORE,
        }),
        expectControls(),
      );

      expect(mockOnEvent).toHaveBeenNthCalledWith(
        4,
        expect.objectContaining({
          lifecycle: LIFECYCLE.TOOLTIP,
          type: EVENTS.TOOLTIP,
        }),
        expectControls(),
      );
    });
  });

  describe('failures', () => {
    it('should be empty initially', async () => {
      const { result } = renderHook(() => useTourEngine(createProps()));

      expect(result.current.failures).toEqual([]);
    });

    it('should accumulate target_not_found failures', async () => {
      const steps: Step[] = [
        { target: '.step-1', content: 'Step 1', skipBeacon: true },
        { target: '.missing', content: 'Missing', skipBeacon: true, targetWaitTimeout: 150 },
        { target: '.step-3', content: 'Step 3', skipBeacon: true },
      ];

      const { result } = renderHook(() => useTourEngine(createProps({ steps })));

      await waitFor(() => expect(mockOnEvent).toHaveBeenCalledTimes(3));

      vi.mocked(getElement).mockImplementation(target => {
        if (target === '.missing') return null;

        return mockElement;
      });

      act(() => {
        result.current.controls.next();
      });

      await waitFor(() => {
        expect(result.current.failures).toHaveLength(1);
      });

      expect(result.current.failures[0]).toEqual(
        expect.objectContaining({ reason: 'target_not_found' }),
      );
      expect(result.current.failures[0].step.target).toBe('.missing');
    });

    it('should clear failures on start()', async () => {
      const steps: Step[] = [
        { target: '.step-1', content: 'Step 1', skipBeacon: true },
        { target: '.missing', content: 'Missing', skipBeacon: true, targetWaitTimeout: 150 },
        { target: '.step-3', content: 'Step 3', skipBeacon: true },
      ];

      const { result } = renderHook(() => useTourEngine(createProps({ steps })));

      await waitFor(() => expect(mockOnEvent).toHaveBeenCalledTimes(3));

      vi.mocked(getElement).mockImplementation(target => {
        if (target === '.missing') return null;

        return mockElement;
      });

      act(() => {
        result.current.controls.next();
      });

      await waitFor(() => {
        expect(result.current.failures).toHaveLength(1);
      });

      // Wait for tour to finish auto-advancing to step 3
      await waitFor(() => {
        expect(result.current.state.index).toBe(2);
      });

      vi.mocked(getElement).mockReturnValue(mockElement);

      act(() => {
        result.current.controls.start(0);
      });

      expect(result.current.failures).toEqual([]);
    });
  });
});
