import type { Unsubscribe } from "./types";

type StoredListener = (payload: never) => void;

export interface EventEmitterOptions {
  /** Called when a listener throws; listener failures never escape `emit`. */
  onListenerError?: (error: unknown) => void;
}

/**
 * Minimal typed event emitter. It deliberately swallows listener failures so
 * a badly behaved UI callback can never turn a hardware operation into an
 * uncaught exception.
 */
export class TypedEventEmitter<M extends object> {
  private readonly listeners = new Map<keyof M, Set<StoredListener>>();

  constructor(private readonly options: EventEmitterOptions = {}) {}

  on<K extends keyof M>(event: K, listener: (payload: M[K]) => void): Unsubscribe {
    const set = this.listeners.get(event) ?? new Set<StoredListener>();
    set.add(listener as StoredListener);
    this.listeners.set(event, set);
    return () => {
      set.delete(listener as StoredListener);
      if (set.size === 0 && this.listeners.get(event) === set) this.listeners.delete(event);
    };
  }

  once<K extends keyof M>(event: K, listener: (payload: M[K]) => void): Unsubscribe {
    let unsubscribe: Unsubscribe = () => undefined;
    unsubscribe = this.on(event, (payload) => {
      unsubscribe();
      listener(payload);
    });
    return unsubscribe;
  }

  off<K extends keyof M>(event: K, listener: (payload: M[K]) => void): void {
    const set = this.listeners.get(event);
    if (!set) return;
    set.delete(listener as StoredListener);
    if (set.size === 0) this.listeners.delete(event);
  }

  emit<K extends keyof M>(event: K, payload: M[K]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const listener of [...set]) {
      try {
        (listener as unknown as (value: M[K]) => void)(payload);
      } catch (error) {
        try {
          this.options.onListenerError?.(error);
        } catch {
          // A failing error hook must not break event delivery either.
        }
      }
    }
  }

  listenerCount<K extends keyof M>(event: K): number {
    return this.listeners.get(event)?.size ?? 0;
  }

  clear(): void {
    this.listeners.clear();
  }
}
