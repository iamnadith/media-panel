import { fireEvent, render, screen } from '@testing-library/react';
import TooltipPrimitive from '@/components/primitives/TooltipPrimitive';

jest.mock('../src/app/AppState', () => ({
  useAppState: () => ({ supportsHover: false }),
}));
jest.mock('../src/components/primitives/MenuSurface', () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

it('listens for outside presses only while a mobile tooltip is open', () => {
  const add = jest.spyOn(document, 'addEventListener');
  const remove = jest.spyOn(document, 'removeEventListener');
  const view = render(<>
    <TooltipPrimitive content="Hover help">Hover control</TooltipPrimitive>
    <TooltipPrimitive content="Touch help" supportMobile>Touch control</TooltipPrimitive>
  </>);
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
