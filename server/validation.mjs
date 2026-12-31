export const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
export class Failure extends Error {
  constructor(status) { super(String(status)); this.status=status }
}
export function check(ok,status=400) { if (!ok) throw new Failure(status) }
