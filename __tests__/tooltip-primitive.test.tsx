import { fireEvent, render, screen } from '@testing-library/react';
import { Profiler } from 'react';
import { INITIAL_UPLOAD_STATE } from '@/admin/upload';
import { AppControlStateContext } from '@/app/AppControlState';
import { AppStateContext } from '@/app/AppState';
import LoaderButton from '@/components/primitives/LoaderButton';
import TooltipPrimitive from '@/components/primitives/TooltipPrimitive';

jest.mock('../src/components/primitives/MenuSurface', () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

it('listens for outside presses only while a mobile tooltip is open', () => {
  const add = jest.spyOn(document, 'addEventListener');
  const remove = jest.spyOn(document, 'removeEventListener');
  const view = render(<AppControlStateContext value={{ supportsHover: false }}>
    <TooltipPrimitive content="Hover help">Hover control</TooltipPrimitive>
    <TooltipPrimitive content="Touch help" supportMobile>Touch control</TooltipPrimitive>
  </AppControlStateContext>);
  try {
    const pressHandlers = () => add.mock.calls.filter(([event]) => event === 'mousedown');
    expect(pressHandlers()).toHaveLength(0);

    const trigger = screen.getByRole('button', { name: 'Touch control' });
    fireEvent.click(trigger);
    expect(screen.getByRole('tooltip').textContent).toBe('Touch help');
    expect(pressHandlers()).toHaveLength(1);

    fireEvent.mouseDown(trigger);
    expect(screen.getByRole('tooltip')).toBeTruthy();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('tooltip')).toBeNull();
    expect(remove).toHaveBeenCalledWith(...pressHandlers()[0]);

    fireEvent.click(trigger);
    expect(screen.getByRole('tooltip')).toBeTruthy();
    fireEvent.click(trigger);
    expect(screen.queryByRole('tooltip')).toBeNull();
  } finally {
    view.unmount();
    add.mockRestore();
    remove.mockRestore();
  }
});

it('keeps ordinary tooltips available when a control receives keyboard focus', () => {
  const view = render(<TooltipPrimitive content="Keyboard help">
    <button type="button">Focus control</button>
  </TooltipPrimitive>);
  try {
    const button = screen.getByRole('button', { name: 'Focus control' });
    fireEvent.focus(button);
    expect(screen.getByRole('tooltip').textContent).toBe('Keyboard help');
    fireEvent.blur(button);
    expect(screen.queryByRole('tooltip')).toBeNull();
  } finally {
    view.unmount();
  }
});

it('keeps idle controls out of unrelated app state renders', () => {
  const onRender = jest.fn();
  const controls = <AppControlStateContext value={{ supportsHover: false }}>
    <Profiler id="feed-controls" onRender={onRender}>
      <LoaderButton tooltip="Help">Play</LoaderButton>
      <TooltipPrimitive content="Touch help" supportMobile>Touch control</TooltipPrimitive>
    </Profiler>
  </AppControlStateContext>;
  const page = (isCommandKOpen: boolean) =>
    <AppStateContext value={{ uploadState: INITIAL_UPLOAD_STATE, isCommandKOpen }}>
      {controls}
    </AppStateContext>;
  const view = render(page(false));
  try {
    expect(screen.getByRole('button', { name: 'Play' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Touch control' })).toBeTruthy();
    expect(onRender).toHaveBeenCalled();
    onRender.mockClear();
    view.rerender(page(true));
    expect(onRender).not.toHaveBeenCalled();
  } finally {
    view.unmount();
  }
});
