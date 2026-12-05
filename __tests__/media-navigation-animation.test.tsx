import { act, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { AppStateContext, useAppState } from '../src/app/AppState';
import { createMediaNavigationAnimation } from '../src/app/media-navigation-animation';
import AnimateItems from '../src/components/AnimateItems';
import { INITIAL_UPLOAD_STATE } from '../src/admin/upload';

jest.mock('framer-motion', () => ({
  stagger: () => undefined,
  motion: {
    div: ({ children, variants, transition, onAnimationComplete }: {
      children?: ReactNode
      variants?: { hidden?: { transform?: string } }
      transition?: { duration?: number }
      onAnimationComplete?: () => void
    }) => <div data-transform={variants?.hidden?.transform} data-duration={transition?.duration}>
      {children}
      {onAnimationComplete && <button onClick={onAnimationComplete}>Complete motion</button>}
    </div>,
  },
}));

it('keeps directional motion and lets only its destination clear the pending animation', () => {
  const animation = createMediaNavigationAnimation();
  const appState = {
    mediaNavigationAnimation: animation,
    setNextMediaAnimation: animation.set,
    uploadState: INITIAL_UPLOAD_STATE,
  };
  const renderConsumer = jest.fn();
  const Consumer = () => {
    useAppState();
    renderConsumer();
    return null;
  };
  const page = (id: string) => <AppStateContext.Provider value={appState}>
    <Consumer />
    <AnimateItems key={id} animateFromAppState items={[<span key={id}>{id}</span>]} />
  </AppStateContext.Provider>;

  const view = render(page('first'));
  act(() => animation.set({ type: 'left', duration: 0.3 }));
  expect(renderConsumer).toHaveBeenCalledTimes(1);
  expect(screen.getByText('first').parentElement?.getAttribute('data-duration')).toBe('0.6');

  view.rerender(page('second'));
  expect(screen.getByText('second').parentElement?.getAttribute('data-transform')).toBe('translateX(20px)');
  expect(screen.getByText('second').parentElement?.getAttribute('data-duration')).toBe('0.3');

  act(() => animation.set({ type: 'right', duration: 0.3 }));
  act(() => screen.getByRole('button', { name: 'Complete motion' }).click());
  expect(animation.getSnapshot()?.type).toBe('right');

  view.rerender(page('third'));
  expect(screen.getByText('third').parentElement?.getAttribute('data-transform')).toBe('translateX(-20px)');
  act(() => screen.getByRole('button', { name: 'Complete motion' }).click());
  expect(animation.getSnapshot()).toBeUndefined();
});
