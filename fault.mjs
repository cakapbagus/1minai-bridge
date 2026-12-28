export const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
export class Fault extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export function requireThat(ok, message, status = 400) {
  if (!ok) throw new Fault(status, message);
}
