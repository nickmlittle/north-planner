const pad = (value: number) => String(value).padStart(2, '0')

/**
 * When something was checked, made or sent, on the device's clock: "09:12" on `today` (YYYY-MM-DD), "22/12 09:12" on any
 * other day. A date in a sentence, or one something is due by, is written in words instead (`longDay`, `dueDay`).
 */
export function timeWhen(iso: string, today: string): string {
  const at = new Date(iso), day = `${pad(at.getDate())}/${pad(at.getMonth() + 1)}`, time = `${pad(at.getHours())}:${pad(at.getMinutes())}`
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}` === today ? time : `${day} ${time}`
}
