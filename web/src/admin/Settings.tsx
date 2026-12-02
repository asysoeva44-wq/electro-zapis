import { useState, type ReactNode } from 'react';
import { formatTime } from '../../../shared/time';
import { api, setAdminPin } from '../api';
import { inputClass } from '../client/PhoneInput';
import { Button } from '../ui/Button';
import { Sheet } from '../ui/Sheet';
import { useToast } from '../ui/Toast';
import { useAdmin } from './adminContext';
import { halfHourOptions } from './shiftPresets';

/** The PIN that «Сбросить демо-данные» restores (seedDemo). */
const DEMO_PIN = '1234';
const MAX_COUNT = 20;

const selectClass =
  'min-h-[48px] w-full rounded-2xl border border-pink-200 bg-white px-3 text-base text-ink focus:border-pink-500 focus:outline-none';

/** Salon resources and hours, PIN, Telegram hint and demo reset. */
export function Settings() {
  const { settings, setSettings, setUnread, onError } = useAdmin();
  const toast = useToast();
  const [tables, setTables] = useState(settings.tables);
  const [devices, setDevices] = useState(settings.devices);
  const [openMin, setOpenMin] = useState(settings.openMin);
  const [closeMin, setCloseMin] = useState(settings.closeMin);
  const [saving, setSaving] = useState(false);
  const [pin, setPin] = useState('');
  const [pinSaving, setPinSaving] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetting, setResetting] = useState(false);

  const dirty =
    tables !== settings.tables ||
    devices !== settings.devices ||
    openMin !== settings.openMin ||
    closeMin !== settings.closeMin;
  const hoursInvalid = closeMin <= openMin;
  const pinValid = /^\d{4}$/.test(pin);

  const save = async () => {
    setSaving(true);
    try {
      setSettings(await api.admin.updateSettings({ tables, devices, openMin, closeMin }));
      toast('Настройки сохранены');
    } catch (e) {
      onError(e);
    } finally {
      setSaving(false);
    }
  };

  const savePin = async () => {
    setPinSaving(true);
    try {
      const next = await api.admin.updateSettings({ adminPin: pin });
      setAdminPin(pin); // the next requests must carry the new PIN, or the owner is logged out
      setSettings(next);
      setPin('');
      toast('PIN изменён');
    } catch (e) {
      onError(e);
    } finally {
      setPinSaving(false);
    }
  };

  const reset = async () => {
    setResetting(true);
    try {
      await api.admin.resetDemo();
      setAdminPin(DEMO_PIN);
      const fresh = await api.admin.settings();
      setTables(fresh.tables);
      setDevices(fresh.devices);
      setOpenMin(fresh.openMin);
      setCloseMin(fresh.closeMin);
      setSettings(fresh);
      setUnread(0);
      setResetOpen(false);
      toast('Демо-данные восстановлены');
    } catch (e) {
      onError(e);
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="flex flex-col gap-4 pb-4">
      <Card title="Салон">
        <Stepper label="Столы" value={tables} onChange={setTables} />
        <Stepper label="Аппараты" value={devices} onChange={setDevices} />
        <div className="grid grid-cols-2 gap-3 pt-1">
          <label className="flex flex-col gap-1 text-sm text-muted">
            Открытие
            <select className={selectClass} value={openMin} onChange={(e) => setOpenMin(Number(e.target.value))}>
              {halfHourOptions(0, 24 * 60 - 30).map((m) => (
                <option key={m} value={m}>
                  {formatTime(m)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm text-muted">
            Закрытие
            <select className={selectClass} value={closeMin} onChange={(e) => setCloseMin(Number(e.target.value))}>
              {halfHourOptions(30, 24 * 60).map((m) => (
                <option key={m} value={m}>
                  {formatTime(m)}
                </option>
              ))}
            </select>
          </label>
        </div>
        {hoursInvalid && <p className="text-sm text-danger">Закрытие должно быть позже открытия</p>}
        <Button full disabled={!dirty || hoursInvalid || saving} onClick={save}>
          {saving ? 'Сохраняем…' : 'Сохранить'}
        </Button>
      </Card>

      <Card title="PIN для входа">
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (pinValid) savePin();
          }}
        >
          <label htmlFor="new-pin" className="text-sm text-muted">
            Новый PIN — 4 цифры
          </label>
          <div className="flex gap-2">
            <input
              id="new-pin"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              maxLength={4}
              placeholder="••••"
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
              className={`${inputClass} min-w-0 flex-1 tracking-[0.3em]`}
            />
            <Button type="submit" disabled={!pinValid || pinSaving} className="shrink-0">
              {pinSaving ? '…' : 'Сменить'}
            </Button>
          </div>
          <p className="text-xs text-muted">Сброс демо-данных вернёт PIN {DEMO_PIN}</p>
        </form>
      </Card>

      <Card title="Подключить уведомления в Telegram">
        <p className="text-base">
          Откройте бота и отправьте /admin, затем введите PIN. Новые записи и отмены будут приходить вам в Telegram.
        </p>
        <p className={`text-sm font-medium ${settings.adminChatId ? 'text-ok' : 'text-muted'}`}>
          {settings.adminChatId ? 'Уведомления подключены' : 'Пока не подключено'}
        </p>
      </Card>

      <Card title="Демо">
        <p className="text-sm text-muted">Вернёт мастеров, табель, записи и настройки к исходному демо-набору.</p>
        <Button full variant="danger" onClick={() => setResetOpen(true)}>
          Сбросить демо-данные
        </Button>
      </Card>

      <Sheet open={resetOpen} onClose={() => !resetting && setResetOpen(false)} title="Сбросить демо-данные?">
        <div className="flex flex-col gap-4">
          <p className="text-base">
            Все записи, смены, мастера, уведомления и настройки заменятся демо-набором. PIN снова станет {DEMO_PIN}
            {settings.adminChatId ? ', а уведомления в Telegram нужно будет подключить заново' : ''}.
          </p>
          <div className="flex flex-col gap-2">
            <Button full variant="danger" disabled={resetting} onClick={reset}>
              {resetting ? 'Сбрасываем…' : 'Да, сбросить'}
            </Button>
            <Button full variant="secondary" disabled={resetting} onClick={() => setResetOpen(false)}>
              Не сбрасывать
            </Button>
          </div>
        </div>
      </Sheet>
    </div>
  );
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-3xl border border-pink-100 bg-white px-4 py-3">
      <h2 className="text-base font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Stepper({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  const btn =
    'flex h-11 w-11 items-center justify-center rounded-full bg-pink-100 text-xl font-semibold text-pink-700 active:bg-pink-200 disabled:opacity-40';
  return (
    <div className="flex min-h-[48px] items-center justify-between gap-3">
      <span className="text-base">{label}</span>
      <div className="flex items-center gap-3">
        <button type="button" aria-label={`${label}: меньше`} className={btn} disabled={value <= 1} onClick={() => onChange(value - 1)}>
          −
        </button>
        <span className="w-8 text-center text-lg font-semibold tabular-nums" aria-live="polite">
          {value}
        </span>
        <button
          type="button"
          aria-label={`${label}: больше`}
          className={btn}
          disabled={value >= MAX_COUNT}
          onClick={() => onChange(value + 1)}
        >
          +
        </button>
      </div>
    </div>
  );
}
