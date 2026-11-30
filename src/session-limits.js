export const invitationLifetime = 2 * 60_000;
export const maximumSessionLifetime = 4 * 60 * 60_000;

// An invitation may close early if its parent room is close to expiry.
export function sessionExpiryLimit(invitationExpiry) {
  return invitationExpiry + maximumSessionLifetime - invitationLifetime;
}

export class LocalSessionLifetime {
  #wallStart = Date.now();
  #monotonicStart = performance.now();

  get remaining() {
    // Some browsers suspend the monotonic clock during system sleep.
    const elapsed = Math.max(Date.now() - this.#wallStart, performance.now() - this.#monotonicStart);
    return maximumSessionLifetime - elapsed;
  }
}
