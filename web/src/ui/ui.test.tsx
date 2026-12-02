import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { Chip } from './Chip';
import { DayStrip } from './DayStrip';
import { Sheet } from './Sheet';

afterEach(cleanup);

describe('Chip', () => {
  it('toggles aria-pressed', () => {
    const onChange = vi.fn();
    const { rerender } = render(<Chip selected={false} onChange={onChange}>Лицо</Chip>);
    const btn = screen.getByRole('button', { name: 'Лицо' });
    expect(btn).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(btn);
    expect(onChange).toHaveBeenCalledWith(true);
    rerender(<Chip selected onChange={onChange}>Лицо</Chip>);
    expect(btn).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('DayStrip', () => {
  it('disabled day button is disabled and does not fire', () => {
    const onChange = vi.fn();
    render(
      <DayStrip
        days={['2026-12-07', '2026-12-08']}
        value="2026-12-07"
        onChange={onChange}
        disabled={(d) => d === '2026-12-08'}
      />,
    );
    const buttons = screen.getAllByRole('button');
    expect(buttons[1]).toBeDisabled();
    expect(buttons[0]).toBeEnabled();
    fireEvent.click(buttons[1]);
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('Sheet', () => {
  it('renders nothing when closed', () => {
    const { container } = render(<Sheet open={false} onClose={() => {}}>x</Sheet>);
    expect(container).toBeEmptyDOMElement();
  });
  it('closes on Escape and backdrop tap', () => {
    const onClose = vi.fn();
    render(<Sheet open onClose={onClose}>content</Sheet>);
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(screen.getByTestId('sheet-backdrop'));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
