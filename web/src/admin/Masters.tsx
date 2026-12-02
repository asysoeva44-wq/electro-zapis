import { useEffect, useState } from 'react';
import type { Master } from '../../../shared/types';
import { api } from '../api';
import { inputClass } from '../client/PhoneInput';
import { Button } from '../ui/Button';
import { useToast } from '../ui/Toast';
import { useAdmin } from './adminContext';

type Patch = Partial<Omit<Master, 'id'>>;

/** Masters list: rename, male-epilation flag, «works in the salon» flag. */
export function Masters() {
  const { onError } = useAdmin();
  const [masters, setMasters] = useState<Master[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    api.admin
      .masters()
      .then((ms) => !cancelled && setMasters(ms))
      .catch((e) => !cancelled && onError(e));
    return () => {
      cancelled = true;
    };
  }, [onError]);

  if (masters === null) return <p className="py-10 text-center text-muted">Загружаем…</p>;

  const replace = (m: Master) => setMasters((ms) => ms && ms.map((x) => (x.id === m.id ? m : x)));
  const sorted = [...masters].sort((a, b) => a.sortOrder - b.sortOrder);

  return (
    <div className="flex flex-col gap-3 pb-4">
      <p className="px-1 text-sm text-muted">
        Мастер, который не работает, не виден клиенткам и в табеле. Его уже созданные записи не удаляются.
      </p>
      {sorted.map((m) => (
        <MasterCard key={m.id} master={m} onSaved={replace} />
      ))}
    </div>
  );
}

function MasterCard({ master, onSaved }: { master: Master; onSaved: (m: Master) => void }) {
  const { onError } = useAdmin();
  const toast = useToast();
  const [name, setName] = useState(master.name);
  const [busy, setBusy] = useState(false);
  useEffect(() => setName(master.name), [master.name]);

  const trimmed = name.trim();
  const nameChanged = trimmed !== master.name;

  const save = async (patch: Patch, message: string) => {
    setBusy(true);
    try {
      onSaved(await api.admin.updateMaster(master.id, patch));
      toast(message);
    } catch (e) {
      onError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={`flex flex-col gap-2 rounded-3xl border border-pink-100 bg-white px-4 py-3 ${master.active ? '' : 'opacity-75'}`}>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (nameChanged && trimmed) save({ name: trimmed }, 'Имя сохранено');
        }}
      >
        <input
          aria-label={`Имя: ${master.name}`}
          value={name}
          maxLength={40}
          onChange={(e) => setName(e.target.value)}
          className={`${inputClass} min-w-0 flex-1 font-semibold`}
        />
        {nameChanged && (
          <Button type="submit" disabled={busy || !trimmed} className="shrink-0 px-4">
            {busy ? '…' : 'OK'}
          </Button>
        )}
      </form>
      {!trimmed && <p className="text-sm text-danger">Укажите имя мастера</p>}
      <Toggle
        label="Мужская эпиляция"
        checked={master.doesMale}
        disabled={busy}
        onChange={(v) => save({ doesMale: v }, v ? 'Берёт мужскую эпиляцию' : 'Не берёт мужскую эпиляцию')}
      />
      <Toggle
        label="Работает"
        checked={master.active}
        disabled={busy}
        onChange={(v) => save({ active: v }, v ? `${master.name} снова работает` : `${master.name} больше не принимает записи`)}
      />
    </section>
  );
}

function Toggle({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="flex min-h-[48px] items-center justify-between gap-3 text-left text-base disabled:opacity-60"
    >
      <span>{label}</span>
      <span
        aria-hidden
        className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${checked ? 'bg-pink-500' : 'bg-pink-200'}`}
      >
        <span
          className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${checked ? 'left-[22px]' : 'left-0.5'}`}
        />
      </span>
    </button>
  );
}
