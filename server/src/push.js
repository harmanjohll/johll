// Delivery to a person's devices. Notifications are the next step of Phase 1; until
// then this refuses, and the minute job is not switched on, so nothing is marked sent.
export async function sendPush() {
  throw new Error('Notifications are not switched on yet.');
}
