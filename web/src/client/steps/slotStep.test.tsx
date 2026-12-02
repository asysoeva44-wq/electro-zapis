import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { SlotStep } from './SlotStep';

afterEach(cleanup);

const days = [
  { date: '2026-12-02', working: true },
  { date: '2026-12-03', working: true },
];
const base = { days, date: '2026-12-02', slots: [] as number[], onDate: () => {}, onSlot: () => {} };

describe('SlotStep empty day', () => {
  it('shows only the short line without help props (admin and old callers)', () => {
    render(<SlotStep {...base} />);
    expect(screen.getByText('На этот день свободных окон нет')).toBeInTheDocument();
    expect(screen.queryAllByRole('button').filter((b) => !b.hasAttribute('aria-pressed'))).toHaveLength(0);
  });

  it('offers the nearest free day and selects it', () => {
    const onNearest = vi.fn();
    render(<SlotStep {...base} nearestDate="2026-12-03" onNearest={onNearest} />);
    fireEvent.click(screen.getByRole('button', { name: 'Ближайшее свободное: чт, 3 дек' }));
    expect(onNearest).toHaveBeenCalledWith('2026-12-03');
  });

  it('says it is still searching', () => {
    render(<SlotStep {...base} nearestSearching onNearest={() => {}} />);
    expect(screen.getByText('Ищем ближайший свободный день…')).toBeInTheDocument();
  });

  it('suggests turning off four hands and a shorter duration', () => {
    const noFour = vi.fn();
    const shorter = vi.fn();
    render(<SlotStep {...base} nearestDate={null} onWithoutFourHands={noFour} onShorterDuration={shorter} />);
    fireEvent.click(screen.getByRole('button', { name: 'Попробуйте без «4 рук» — так окон больше' }));
    fireEvent.click(screen.getByRole('button', { name: 'или выберите меньшую длительность' }));
    expect(noFour).toHaveBeenCalled();
    expect(shorter).toHaveBeenCalled();
  });

  it('on a failed load offers a retry instead of «no free time» and hints', () => {
    const onRetry = vi.fn();
    render(
      <SlotStep {...base} slotsError onRetry={onRetry} nearestSearching onNearest={() => {}} onShorterDuration={() => {}} />,
    );
    expect(screen.queryByText('На этот день свободных окон нет')).not.toBeInTheDocument();
    expect(screen.queryByText('Ищем ближайший свободный день…')).not.toBeInTheDocument();
    expect(screen.queryByText(/длительность/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
    expect(onRetry).toHaveBeenCalled();
  });

  it('suggests a shorter duration alone', () => {
    render(<SlotStep {...base} onShorterDuration={() => {}} />);
    expect(screen.getByRole('button', { name: 'Выберите меньшую длительность — так окон больше' })).toBeInTheDocument();
    expect(screen.queryByText(/4 рук/)).not.toBeInTheDocument();
  });
});
