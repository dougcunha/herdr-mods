// The order of the cards on screen. A card shows a new status at once, but the list does not move
// under the pointer: it keeps its order while the pointer is over a card, and for a short time after
// the pointer leaves. A pointer that rests on the list does not hold the order for good.

export const LEAVE_MS = 5000;
export const REST_MS = 15000;

export class OrderHold {
  constructor() {
    this.shown = null;    // { order, needs, pins, first }: what the screen shows
    this.over = null;     // the card under the pointer
    this.movedAt = -Infinity;
    this.leftAt = -Infinity;
    this.dueAt = null;    // when a held order must settle; null when nothing is held
  }

  /** The pointer is on this card: it came in, moved or clicked. */
  touch(id, now) {
    this.over = id;
    this.movedAt = now;
  }

  /** The pointer left this card. The next card can report first, so only the current card counts. */
  leave(id, now) {
    if (this.over !== id) return;
    this.over = null;
    this.leftAt = now;
  }

  /** Until when the order must stay as it is. */
  heldUntil() {
    return this.over !== null ? this.movedAt + REST_MS : this.leftAt + LEAVE_MS;
  }

  /**
   * Takes the wanted order and gives the order to show.
   * `order`: addresses. `needs`: the set of agents that need the person. `pins`: the set of pinned
   * agents. `first`: the "Needs you first" setting.
   */
  settle(wanted, now) {
    const old = this.shown;
    const until = this.heldUntil();
    const apply = () => { this.shown = wanted; this.dueAt = null; return wanted; };
    if (!old || now >= until) return apply();
    // The person changed the order: a pin or the setting.
    const known = new Set(old.order);
    if (old.first !== wanted.first) return apply();
    if (wanted.order.some((a) => known.has(a) && old.pins.has(a) !== wanted.pins.has(a))) return apply();
    // An agent that needs the person goes up at once when the pointer is not on the list.
    if (this.over === null && [...wanted.needs].some((a) => !old.needs.has(a))) return apply();

    // Hold: closed agents go out, new agents go to the end.
    const live = new Set(wanted.order);
    const order = [...old.order.filter((a) => live.has(a)), ...wanted.order.filter((a) => !known.has(a))];
    const needs = new Set([...old.needs].filter((a) => live.has(a)));
    this.shown = { order, needs, pins: wanted.pins, first: wanted.first };
    const same = order.every((a, i) => a === wanted.order[i]) && needs.size === wanted.needs.size && [...needs].every((a) => wanted.needs.has(a));
    this.dueAt = same ? null : until;
    return this.shown;
  }

  /** True when a held order waits and its time is over. The pointer can move after the last draw. */
  ready(now) {
    return this.dueAt !== null && now >= this.heldUntil();
  }
}
