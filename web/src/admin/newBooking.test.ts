import { describe, expect, it } from 'vitest';
import type { Violation } from '../api';
import { NO_SECOND_TEXT, warningsFor } from './NewBooking';

const busy: Violation = { code: 'master_busy', masterId: 3, message: 'У Мастер 3 уже есть запись' };
const noSecond: Violation = { code: 'no_second_master', message: 'Нет свободного второго мастера' };

describe('warningsFor', () => {
  it('explains a missing second master instead of the bare server text', () => {
    expect(warningsFor([busy, noSecond], true, null)).toEqual([busy.message, NO_SECOND_TEXT]);
  });
  it('adds the second-master warning whenever four hands has no second master', () => {
    expect(warningsFor([busy], true, null)).toEqual([busy.message, NO_SECOND_TEXT]);
  });
  it('says nothing about a second master when one is found or four hands is off', () => {
    expect(warningsFor([busy], true, 5)).toEqual([busy.message]);
    expect(warningsFor([busy], false, null)).toEqual([busy.message]);
  });
});
