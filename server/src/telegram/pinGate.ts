export const MAX_PIN_ATTEMPTS = 5;
export const PIN_PENDING_TTL_MS = 5 * 60 * 1000;
export const PIN_LOCK_MS = 15 * 60 * 1000;

export type PinResult = 'none' | 'ok' | 'wrong' | 'locked';

/** Per-chat PIN prompt state: expiry of a pending prompt, attempt limit, temporary lockout. In memory, one instance. */
export class PinGate {
  private pending = new Map<string, { expires: number; wrong: number }>();
  private lockedUntil = new Map<string, number>();

  constructor(private now: () => number = Date.now) {}

  isLocked(chat: string): boolean {
    const until = this.lockedUntil.get(chat);
    if (until === undefined) return false;
    if (until > this.now()) return true;
    this.lockedUntil.delete(chat);
    return false;
  }

  /** Starts (or restarts) a prompt; false if the chat is locked out. */
  begin(chat: string): boolean {
    if (this.isLocked(chat)) return false;
    this.pending.set(chat, { expires: this.now() + PIN_PENDING_TTL_MS, wrong: this.pending.get(chat)?.wrong ?? 0 });
    return true;
  }

  isPending(chat: string): boolean {
    const p = this.pending.get(chat);
    if (!p) return false;
    if (p.expires <= this.now()) {
      this.pending.delete(chat);
      return false;
    }
    return true;
  }

  attempt(chat: string, text: string, pin: string): PinResult {
    if (this.isLocked(chat)) return 'locked';
    if (!this.isPending(chat)) return 'none';
    if (text.trim() === pin) {
      this.pending.delete(chat);
      return 'ok';
    }
    const p = this.pending.get(chat)!;
    p.wrong += 1;
    if (p.wrong >= MAX_PIN_ATTEMPTS) {
      this.pending.delete(chat);
      this.lockedUntil.set(chat, this.now() + PIN_LOCK_MS);
      return 'locked';
    }
    return 'wrong';
  }
}
