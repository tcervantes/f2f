// Anchor service time to elapsed time on the local monotonic clock.
export class GroupClock {
  constructor(serverTime) {
    this.time = serverTime;
    this.sample = serverTime;
    this.sampledAt = performance.now();
    this.measured = this.sampledAt;
  }

  get now() {
    const measured = performance.now();
    this.measured = Math.max(this.measured, measured);
    this.time = Math.max(this.time, this.sample + (measured - this.sampledAt));
    return this.time;
  }

  get regressed() {
    return performance.now() < this.measured;
  }

  advance(serverTime) {
    this.time = Math.max(this.now, serverTime);
    this.sample = this.time;
    this.sampledAt = performance.now();
    this.measured = this.sampledAt;
  }
}
