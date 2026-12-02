import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { addDays, normalizePhone, nowMoscow } from '../../../shared/time';
import type { Booking, Master } from '../../../shared/types';
import { durationOptions, STEP, validateZones } from '../../../shared/zones';
import { api, ApiError, type Violation } from '../api';
import { initialDraft, reduce } from '../client/bookingState';
import { BackArrow, BottomBar, Page } from '../client/layout';
import { contactsValid, ContactsStep } from '../client/steps/ContactsStep';
import { BookingSummary } from '../client/steps/Done';
import { DurationStep } from '../client/steps/DurationStep';
import { MasterStep } from '../client/steps/MasterStep';
import { SlotStep } from '../client/steps/SlotStep';
import { ZonesStep } from '../client/steps/ZonesStep';
import { Button } from '../ui/Button';
import { useToast } from '../ui/Toast';
import { NOTIFIED, useAdmin } from './adminContext';
import { DAYS_AROUND } from './Diary';

const TITLES = ['Мастер', 'Зоны', 'Длительность', 'День и время', 'Клиентка'];
const STEPS = TITLES.length;
/** Today and the days after it that the diary strip shows. */
const DAYS_AHEAD = DAYS_AROUND + 1;
/** A forced four-hands booking with nobody free is saved without a second master (server keeps it null). */
export const NO_SECOND_TEXT = 'Нет свободного второго мастера — назначьте его потом в карточке записи';

/** Violations as shown to the salon; the «no second master» one says what happens next. */
export function warningsFor(violations: Violation[], fourHands: boolean, secondMasterId: number | null): string[] {
  const out = violations.map((v) => (v.code === 'no_second_master' ? NO_SECOND_TEXT : v.message));
  if (fourHands && secondMasterId === null && !out.includes(NO_SECOND_TEXT)) out.push(NO_SECOND_TEXT);
  return out;
}

/** Manual booking by the salon: the client's steps, but any grid time can be forced after a warning. */
export function NewBooking() {
  const navigate = useNavigate();
  const toast = useToast();
  const { settings, diaryDate, setDiaryDate, onError } = useAdmin();
  const today = nowMoscow().date;
  const defaultDate = diaryDate >= today ? diaryDate : today;

  const [masters, setMasters] = useState<Master[] | null>(null);
  const [step, setStep] = useState(1);
  const [draft, dispatch] = useReducer(reduce, { ...initialDraft, date: defaultDate });
  const [slotsResult, setSlotsResult] = useState<{ key: string; slots: number[] } | null>(null);
  const [slotsAttempt, setSlotsAttempt] = useState(0);
  /** /check answer for the picked non-free time, tagged with the request it answers. */
  const [check, setCheck] = useState<{ key: string; violations: Violation[]; secondMasterId: number | null } | null>(
    null,
  );
  /** The booking as the server saved it. */
  const [saved, setSaved] = useState<Booking | null>(null);
  const [forced, setForced] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api.admin
      .masters()
      .then((ms) => !cancelled && setMasters(ms.filter((m) => m.active).sort((a, b) => a.sortOrder - b.sortOrder)))
      .catch((e) => !cancelled && onError(e));
    return () => {
      cancelled = true;
    };
  }, [onError]);

  const { masterId, date, durationMin, fourHands, startMin } = draft;
  const days = useMemo(
    () => Array.from({ length: DAYS_AHEAD }, (_, i) => ({ date: addDays(today, i), working: true })),
    [today],
  );

  const slotsKey = `${masterId}|${date}|${durationMin}|${fourHands}|${slotsAttempt}`;
  const slots = slotsResult?.key === slotsKey ? slotsResult.slots : null;
  useEffect(() => {
    if (step !== 4 || masterId === undefined || !date) return;
    let cancelled = false;
    api.admin
      .slots({ masterId, date, durationMin, fourHands })
      .then((r) => !cancelled && setSlotsResult({ key: slotsKey, slots: r.slots }))
      .catch((e) => {
        if (cancelled) return;
        onError(e);
        setSlotsResult({ key: slotsKey, slots: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [step, masterId, date, durationMin, fourHands, slotsKey, onError]);

  /** Every grid start inside salon hours; for today only those not yet past. */
  const allTimes = useMemo(() => {
    const now = nowMoscow();
    const out: number[] = [];
    for (let t = settings.openMin; t < settings.closeMin; t += STEP)
      if (date !== now.date || t >= now.minutes) out.push(t);
    return out;
  }, [settings.openMin, settings.closeMin, date]);

  const pickKey = `${slotsKey}|${startMin}`;
  const isFree = startMin !== undefined && slots !== null && slots.includes(startMin);
  const picked = !isFree && check?.key === pickKey ? check : null;
  const violations = useMemo(
    () => (picked ? warningsFor(picked.violations, fourHands, picked.secondMasterId) : null),
    [picked, fourHands],
  );
  /** Forced four-hands time where the server will save no second master. */
  const noSecond = fourHands && picked !== null && picked.secondMasterId === null;

  // picking a busy time asks the server what exactly would be broken
  useEffect(() => {
    if (step !== 4 || masterId === undefined || !date || startMin === undefined || slots === null || isFree) return;
    let cancelled = false;
    api.admin
      .check({ date, startMin, durationMin, masterId, fourHands })
      .then(
        (r) =>
          !cancelled &&
          setCheck({ key: pickKey, violations: r.ok ? [] : r.violations, secondMasterId: r.secondMasterId }),
      )
      .catch((e) => !cancelled && onError(e));
    return () => {
      cancelled = true;
    };
  }, [step, masterId, date, startMin, durationMin, fourHands, slots, isFree, pickKey, onError]);

  useEffect(() => setForced(false), [pickKey]);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [step, saved]);

  // bring the warning into view: on a phone it lands below the time grid
  const warningRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (violations?.length) warningRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
  }, [violations]);

  const back = useCallback(() => (step === 1 ? navigate('/admin') : setStep((s) => s - 1)), [step, navigate]);

  if (!masters)
    return (
      <Page>
        <p className="flex flex-1 items-center justify-center text-muted">Загружаем…</p>
      </Page>
    );

  if (saved) {
    const nameOf = (id: number | null) => masters.find((m) => m.id === id)?.name;
    return (
      <Page bottomBar>
        <div className="flex flex-col gap-6 pt-6">
          <div className="flex flex-col items-center gap-3 text-center">
            <span
              aria-hidden
              className="flex h-16 w-16 items-center justify-center rounded-full bg-pink-100 text-3xl text-pink-700"
            >
              ✓
            </span>
            <h1 className="text-2xl font-semibold">Запись создана</h1>
            <p className="text-sm text-muted">{saved.clientName}</p>
          </div>
          {fourHands && saved.secondMasterId === null && (
            <p className="rounded-2xl border-2 border-danger bg-danger/5 px-4 py-2.5 text-sm font-medium text-danger">
              Второй мастер не назначен — назначьте его в карточке записи
            </p>
          )}
          <BookingSummary
            data={{
              date: saved.date,
              startMin: saved.startMin,
              durationMin: saved.durationMin,
              zones: saved.zones,
              masterName: nameOf(saved.masterId) ?? '',
              fourHands: saved.secondMasterId !== null,
              secondMasterName: nameOf(saved.secondMasterId),
            }}
          />
        </div>
        <BottomBar>
          <Button full onClick={() => navigate('/admin')}>
            К ежедневнику
          </Button>
        </BottomBar>
      </Page>
    );
  }

  const master = masters.find((m) => m.id === masterId);
  const zonesError = validateZones(draft.zones, master?.doesMale ?? false);
  const needsForce = step === 4 && startMin !== undefined && !isFree;
  const canNext = [
    master !== undefined,
    zonesError === null,
    true,
    startMin !== undefined && (isFree || violations !== null),
    contactsValid(name, phone, true) && !submitting,
  ][step - 1];

  const submit = async () => {
    if (!master || !date || startMin === undefined) return;
    const clientPhone = normalizePhone(phone);
    if (!clientPhone) return;
    setSubmitting(true);
    try {
      const b = await api.admin.createBooking({
        masterId: master.id,
        date,
        startMin,
        durationMin,
        zones: draft.zones,
        fourHands: fourHands || undefined,
        clientName: name.trim(),
        clientPhone,
        force: forced || undefined,
      });
      toast(NOTIFIED);
      setDiaryDate(b.date);
      setSaved(b);
    } catch (e) {
      setSubmitting(false);
      if (e instanceof ApiError && e.violations?.length) {
        // the time got taken meanwhile: back to the grid with the reasons shown
        setStep(4);
        setSlotsAttempt((n) => n + 1);
        toast('Это время уже занято — посмотрите предупреждение');
        return;
      }
      onError(e);
    }
  };

  const next = () => {
    if (step === 4) setForced(needsForce && (violations?.length ?? 0) > 0);
    if (step < STEPS) setStep(step + 1);
    else void submit();
  };

  return (
    <Page bottomBar>
      <header className="sticky top-0 z-10 -mx-4 bg-bg/95 px-4 pb-3 pt-2 backdrop-blur">
        <div className="flex min-h-[44px] items-center gap-1">
          <BackArrow onClick={back} />
          <span className="text-sm text-muted">
            Новая запись · шаг {step} из {STEPS}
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
          onSelect={(m) => {
            // choosing a master clears the day in the shared reducer; keep the one already picked
            dispatch({ type: 'master', masterId: m.id, doesMale: m.doesMale });
            dispatch({ type: 'date', date: date ?? defaultDate });
          }}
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
        <div className="flex flex-col gap-4">
          <SlotStep
            days={days}
            date={date}
            slots={slots}
            startMin={startMin}
            allTimes={allTimes}
            onDate={(d) => dispatch({ type: 'date', date: d })}
            onSlot={(s) => dispatch({ type: 'slot', startMin: s })}
          />
          {needsForce && (
            <div ref={warningRef} role="alert" className="rounded-2xl border-2 border-danger bg-danger/5 px-4 py-3 text-sm">
              {violations === null ? (
                <p className="text-muted">Проверяем это время…</p>
              ) : violations.length === 0 ? (
                <p className="text-ok">Это время свободно</p>
              ) : (
                <>
                  <p className="font-semibold text-danger">В это время нельзя записать без нарушения:</p>
                  <ul className="mt-1 list-disc pl-5 text-danger">
                    {violations.map((text, i) => (
                      <li key={i}>{text}</li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          )}
        </div>
      )}
      {step === 5 && master && date && startMin !== undefined && (
        <div className="flex flex-col gap-6">
          {forced && (
            <p className="rounded-2xl border-2 border-danger bg-danger/5 px-4 py-2.5 text-sm font-medium text-danger">
              Запись с нарушением правил — будет выделена в ежедневнике
              {noSecond && (
                <>
                  <br />
                  {NO_SECOND_TEXT}
                </>
              )}
            </p>
          )}
          <BookingSummary
            data={{
              date,
              startMin,
              durationMin,
              zones: draft.zones,
              masterName: master.name,
              fourHands: fourHands && !(forced && noSecond),
            }}
          />
          <ContactsStep
            name={name}
            phone={phone}
            consent
            showConsent={false}
            namePlaceholder="Имя клиентки"
            onName={setName}
            onPhone={setPhone}
            onConsent={() => {}}
          />
        </div>
      )}

      <BottomBar>
        <Button
          full
          variant={needsForce && violations?.length ? 'danger' : 'primary'}
          disabled={!canNext}
          onClick={next}
        >
          {step < STEPS
            ? needsForce && violations?.length
              ? 'Всё равно записать'
              : 'Далее'
            : submitting
              ? 'Записываем…'
              : 'Записать'}
        </Button>
      </BottomBar>
    </Page>
  );
}
