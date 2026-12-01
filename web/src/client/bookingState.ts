import { DEFAULT_DURATION, FULL_BODY_MIN, type ZoneId } from '../../../shared/zones';

/** What the client has picked so far in the booking flow. */
export interface Draft {
  masterId?: number;
  zones: ZoneId[];
  fourHands: boolean;
  durationMin: number;
  date?: string;
  startMin?: number;
}

export type DraftAction =
  | { type: 'master'; masterId: number; doesMale: boolean }
  | { type: 'toggleZone'; zone: ZoneId }
  | { type: 'fourHands'; value: boolean }
  | { type: 'duration'; durationMin: number }
  | { type: 'date'; date: string }
  | { type: 'slot'; startMin: number };

export const initialDraft: Draft = { zones: [], fourHands: false, durationMin: DEFAULT_DURATION };

export function reduce(state: Draft, action: DraftAction): Draft {
  switch (action.type) {
    case 'master': {
      if (action.masterId === state.masterId) return state;
      const zones = action.doesMale ? state.zones : state.zones.filter((z) => z !== 'male');
      return { ...state, masterId: action.masterId, zones, date: undefined, startMin: undefined };
    }
    case 'toggleZone': {
      const on = state.zones.includes(action.zone);
      const zones = on ? state.zones.filter((z) => z !== action.zone) : [...state.zones, action.zone];
      const durationMin =
        !on && action.zone === 'full_body' && state.durationMin < FULL_BODY_MIN ? FULL_BODY_MIN : state.durationMin;
      return { ...state, zones, durationMin, startMin: undefined };
    }
    case 'fourHands':
      return { ...state, fourHands: action.value, startMin: undefined };
    case 'duration':
      return { ...state, durationMin: action.durationMin, startMin: undefined };
    case 'date':
      return { ...state, date: action.date, startMin: undefined };
    case 'slot':
      return { ...state, startMin: action.startMin };
  }
}
