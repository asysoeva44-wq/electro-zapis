import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { normalizePhone } from '../../../shared/time';
import { durationOptions, validateZones } from '../../../shared/zones';
import { api, ApiError, type DayInfo, type Info } from '../api';
import { tgInitData, tgUserName, useTelegramBack } from '../telegram';
import { Button } from '../ui/Button';
import { DemoBanner } from '../ui/DemoBanner';
import { useToast } from '../ui/Toast';
import { initialDraft, reduce } from './bookingState';
import { BackArrow, BottomBar, Page } from './layout';
import { findNearestFree, laterWorkingDays } from './nearestFree';
import { formatPhoneInput, loadLastPhone, saveLastPhone } from './phone';
import { contactsValid, ContactsStep } from './steps/ContactsStep';
import { BookingSummary, Done, type SummaryData } from './steps/Done';
import { DurationStep } from './steps/DurationStep';
import { MasterStep } from './steps/MasterStep';
import { SlotStep } from './steps/SlotStep';
import { ZonesStep } from './steps/ZonesStep';

const TITLES = ['Выберите мастера', 'Выберите зоны', 'Сколько времени нужно', 'Выберите день и время', 'Ваши контакты'];
const STEPS = TITLES.length;

const errorText = (e: unknown) => (e instanceof ApiError ? e.message : 'Что-то пошло не так');

export function BookingFlow() {
  const navigate = useNavigate();
  const toast = useToast();

  const [info, setInfo] = useState<Info | null>(null);
  const [infoError, setInfoError] = useState<string | null>(null);
  const [infoAttempt, setInfoAttempt] = useState(0);

  const [step, setStep] = useState(1);
  const [draft, dispatch] = useReducer(reduce, initialDraft);
  const [days, setDays] = useState<DayInfo[] | null>(null);
  /** Slots tagged with the request they answer, so stale ones never show against a new choice. */
  const [slotsResult, setSlotsResult] = useState<{ key: string; slots: number[]; failed?: boolean } | null>(null);
  const [slotsAttempt, setSlotsAttempt] = useState(0);

  const [name, setName] = useState(() => tgUserName() ?? '');
  const [phone, setPhone] = useState(() => formatPhoneInput(loadLastPhone()));
  const [consent, setConsent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState<SummaryData | null>(null);
  const [confirmationSent, setConfirmationSent] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setInfoError(null);
    api.public
      .info()
      .then((i) => !cancelled && setInfo(i))
      .catch((e) => !cancelled && setInfoError(errorText(e)));
    return () => {
      cancelled = true;
    };
  }, [infoAttempt]);

  const onSlotStep = step === 4 && !done;
  const { masterId, date, durationMin, fourHands } = draft;

  useEffect(() => {
    if (!onSlotStep || masterId === undefined) return;
    let cancelled = false;
    setDays(null);
    api.public
      .days(masterId)
      .then((d) => !cancelled && setDays(d))
      .catch((e) => {
        if (cancelled) return;
        toast(errorText(e));
        setDays([]);
      });
    return () => {
      cancelled = true;
    };
  }, [onSlotStep, masterId, toast]);

  // pick the first working day when there is no (valid) day yet
  useEffect(() => {
    if (!onSlotStep || !days) return;
    if (date && days.some((d) => d.date === date && d.working)) return;
    const first = days.find((d) => d.working);
    if (first) dispatch({ type: 'date', date: first.date });
  }, [onSlotStep, days, date]);

  const slotsKey = `${masterId}|${date}|${durationMin}|${fourHands}|${slotsAttempt}`;
  const slots = slotsResult?.key === slotsKey ? slotsResult.slots : null;
  const slotsFailed = slotsResult?.key === slotsKey && slotsResult.failed === true;
  /** Slots already fetched, by the same key; shown at once and refreshed when a day is opened. */
  const slotsCache = useRef(new Map<string, number[]>());
  /** Nearest later day with slots for the empty chosen day, tagged with the chosen day's key. */
  const [nearest, setNearest] = useState<{ key: string; date: string | null } | null>(null);

  useEffect(() => {
    if (!onSlotStep || masterId === undefined || !date) return;
    let cancelled = false;
    const cached = slotsCache.current.get(slotsKey);
    if (cached) setSlotsResult({ key: slotsKey, slots: cached });
    api.public
      .slots({ masterId, date, durationMin, fourHands })
      .then((r) => {
        slotsCache.current.set(slotsKey, r.slots);
        if (!cancelled) setSlotsResult({ key: slotsKey, slots: r.slots });
      })
      .catch((e) => {
        if (cancelled) return;
        toast(errorText(e));
        // keep a cached answer if there is one; otherwise say the load failed (not «no free time»)
        if (!cached) setSlotsResult({ key: slotsKey, slots: [], failed: true });
      });
    return () => {
      cancelled = true;
    };
  }, [onSlotStep, masterId, date, durationMin, fourHands, slotsKey, toast]);

  // an empty day: look for the nearest later working day with slots, one day at a time
  const emptyDay = slots !== null && slots.length === 0 && !slotsFailed;
  const laterDays = useMemo(() => (days && date ? laterWorkingDays(days, date) : []), [days, date]);
  useEffect(() => {
    if (!onSlotStep || !emptyDay || masterId === undefined) return;
    let cancelled = false;
    const slotsFor = async (d: string) => {
      const key = `${masterId}|${d}|${durationMin}|${fourHands}|${slotsAttempt}`;
      const hit = slotsCache.current.get(key);
      if (hit) return hit;
      const r = await api.public.slots({ masterId, date: d, durationMin, fourHands });
      slotsCache.current.set(key, r.slots);
      return r.slots;
    };
    findNearestFree(laterDays, slotsFor, () => cancelled)
      .catch(() => null)
      .then((found) => !cancelled && setNearest({ key: slotsKey, date: found }));
    return () => {
      cancelled = true;
    };
  }, [onSlotStep, emptyDay, masterId, durationMin, fourHands, slotsAttempt, laterDays, slotsKey]);
  const nearestDate = nearest?.key === slotsKey ? nearest.date : null;
  const nearestSearching = emptyDay && nearest?.key !== slotsKey;

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [step, done]);

  const goHome = useCallback(() => navigate('/'), [navigate]);
  const back = useCallback(() => {
    if (done || step === 1) navigate('/');
    else setStep((s) => s - 1);
  }, [done, step, navigate]);
  useTelegramBack(back);

  if (!info) {
    return (
      <Page>
        <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center">
          {infoError ? (
            <>
              <p className="text-muted">{infoError}</p>
              <Button variant="secondary" onClick={() => setInfoAttempt((n) => n + 1)}>
                Повторить
              </Button>
            </>
          ) : (
            <p className="text-muted">Загружаем…</p>
          )}
        </div>
      </Page>
    );
  }

  const masters = [...info.masters].sort((a, b) => a.sortOrder - b.sortOrder);
  const master = masters.find((m) => m.id === masterId);
  const masterName = (id: number | null) => masters.find((m) => m.id === id)?.name;

  if (done) {
    return (
      <Page>
        <div className="pt-4">
          <Done
            summary={done}
            confirmationSent={confirmationSent}
            onMyBookings={() => navigate('/my')}
            onHome={goHome}
          />
        </div>
      </Page>
    );
  }

  const zonesError = validateZones(draft.zones, master?.doesMale ?? false);
  const canNext = [
    master !== undefined,
    zonesError === null,
    true,
    date !== undefined && draft.startMin !== undefined,
    contactsValid(name, phone, consent) && !submitting,
  ][step - 1];

  const submit = async () => {
    if (!master || !date || draft.startMin === undefined) return;
    const clientPhone = normalizePhone(phone);
    if (!clientPhone) return;
    setSubmitting(true);
    try {
      const b = await api.public.createBooking({
        masterId: master.id,
        date,
        startMin: draft.startMin,
        durationMin,
        zones: draft.zones,
        fourHands: fourHands || undefined,
        clientName: name.trim(),
        clientPhone,
        tgInitData: tgInitData() ?? undefined,
      });
      saveLastPhone(b.clientPhone);
      setConfirmationSent(b.telegramId !== null);
      setDone({
        date: b.date,
        startMin: b.startMin,
        durationMin: b.durationMin,
        zones: b.zones,
        masterName: masterName(b.masterId) ?? master.name,
        fourHands: fourHands || b.secondMasterId !== null,
        secondMasterName: masterName(b.secondMasterId),
      });
    } catch (e) {
      toast(errorText(e));
      if (e instanceof ApiError && e.status === 409) {
        dispatch({ type: 'date', date }); // drops the taken slot
        setStep(4);
        setSlotsAttempt((n) => n + 1);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const next = () => (step < STEPS ? setStep(step + 1) : void submit());

  return (
    <Page bottomBar>
      <div className="-mx-4">
        <DemoBanner />
      </div>
      <header className="sticky top-0 z-10 -mx-4 bg-bg/95 px-4 pb-3 pt-2 backdrop-blur">
        <div className="flex min-h-[44px] items-center gap-1">
          <BackArrow onClick={back} />
          <span className="text-sm text-muted">
            Шаг {step} из {STEPS}
          </span>
        </div>
        <div className="mt-1 flex gap-1" aria-hidden>
          {TITLES.map((_, i) => (
            <span key={i} className={`h-1 flex-1 rounded-full ${i < step ? 'bg-pink-500' : 'bg-pink-100'}`} />
          ))}
        </div>
      </header>

      <h1 className="mb-5 mt-3 text-2xl font-semibold">{TITLES[step - 1]}</h1>

      {step === 1 && (
        <MasterStep
          masters={masters}
          value={masterId}
          onSelect={(m) => dispatch({ type: 'master', masterId: m.id, doesMale: m.doesMale })}
        />
      )}
      {step === 2 && (
        <ZonesStep
          selected={draft.zones}
          doesMale={master?.doesMale ?? false}
          fourHands={fourHands}
          hint={zonesError}
          onToggle={(zone) => dispatch({ type: 'toggleZone', zone })}
          onFourHands={(value) => dispatch({ type: 'fourHands', value })}
        />
      )}
      {step === 3 && (
        <DurationStep
          options={durationOptions(draft.zones)}
          value={durationMin}
          fullBody={draft.zones.includes('full_body')}
          onChange={(d) => dispatch({ type: 'duration', durationMin: d })}
        />
      )}
      {step === 4 && (
        <SlotStep
          days={days}
          date={date}
          slots={slots}
          startMin={draft.startMin}
          onDate={(d) => dispatch({ type: 'date', date: d })}
          onSlot={(s) => dispatch({ type: 'slot', startMin: s })}
          slotsError={slotsFailed}
          onRetry={() => setSlotsAttempt((n) => n + 1)}
          nearestDate={nearestDate}
          nearestSearching={nearestSearching}
          onNearest={(d) => dispatch({ type: 'date', date: d })}
          onWithoutFourHands={fourHands ? () => dispatch({ type: 'fourHands', value: false }) : undefined}
          onShorterDuration={
            durationMin > 60 && durationOptions(draft.zones).some((d) => d < durationMin) ? () => setStep(3) : undefined
          }
        />
      )}
      {step === 5 && master && date && draft.startMin !== undefined && (
        <div className="flex flex-col gap-6">
          <BookingSummary
            data={{ date, startMin: draft.startMin, durationMin, zones: draft.zones, masterName: master.name, fourHands }}
          />
          <ContactsStep
            name={name}
            phone={phone}
            consent={consent}
            onName={setName}
            onPhone={setPhone}
            onConsent={setConsent}
          />
        </div>
      )}

      <BottomBar>
        <Button full disabled={!canNext} onClick={next}>
          {step < STEPS ? 'Далее' : submitting ? 'Записываем…' : 'Записаться'}
        </Button>
      </BottomBar>
    </Page>
  );
}
