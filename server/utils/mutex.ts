// server/utils/mutex.ts
let locked = false;

// Returns a release function if acquired; otherwise null (no waiters/queue).
export function tryAcquire(): (() => void) | null {
  if (locked) return null;
  locked = true;
  return release;
}

function release() {
  locked = false;
}
