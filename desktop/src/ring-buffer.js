// @ts-check
/** The last `capacity` lines of a process's output. */
export class RingBuffer {
  /** @param {number} capacity */
  constructor(capacity) {
    this.capacity = capacity;
    /** @type {string[]} */
    this.items = [];
  }

  /** @param {string} line */
  push(line) {
    this.items.push(line);
    if (this.items.length > this.capacity) this.items.splice(0, this.items.length - this.capacity);
  }

  /** @param {number} n */
  last(n) {
    return n >= this.items.length ? [...this.items] : this.items.slice(this.items.length - n);
  }
}
