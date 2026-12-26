const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789'

/** randomUUID only exists on https pages; live rooms on a classroom network run over http. */
export function newId(length = 12): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length))
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join('')
}
