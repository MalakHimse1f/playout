// The seats a person can sit in, and the one that holds them all (PL-612).

/**
 * The Owner seat: the person running Playout on this machine, deciding alone. It holds the authority of every other
 * seat, so a solo founder never waits for a second person. Only the machine's owner can sit in it (server/session.js).
 */
export const OWNER = 'owner';

/** Whether a person in `seat` may do what `seats` may: they sit in one of them, or in the Owner seat. */
export const holds = (seat, seats) => seat === OWNER || seats.includes(seat);
