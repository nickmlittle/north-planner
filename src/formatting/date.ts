const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** "24 Nov" from YYYY-MM-DD. */
export function shortDate(date: string): string {
  return `${Number(date.slice(8))} ${months[Number(date.slice(5, 7)) - 1]}`
}
/** "Mon 9 Nov" from YYYY-MM-DD. */
export function dayDate(date: string): string {
  return `${weekdays[new Date(`${date}T00:00:00Z`).getUTCDay()]} ${shortDate(date)}`
}
/** "Mon" from YYYY-MM-DD. */
export const weekday = (date: string) => weekdays[new Date(`${date}T00:00:00Z`).getUTCDay()]!
const longDayFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })
const longWeekdayFormat = new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'UTC' })
const at = (date: string) => new Date(`${date}T00:00:00Z`)
/** "9 November" from YYYY-MM-DD. */
export const longDay = (date: string) => longDayFormat.format(at(date))
/** "Monday 9 November" from YYYY-MM-DD: the page header's date. */
export const longDayDate = (date: string) => `${longWeekdayFormat.format(at(date))} ${longDay(date)}`
/** When something is due, as people say it: "today", "tomorrow", "Friday" within six days, else "24 December". */
export function dueDay(date: string, today: string): string {
  const days = Math.round((at(date).getTime() - at(today).getTime()) / 86_400_000)
  return days === 0 ? 'today' : days === 1 ? 'tomorrow' : days > 1 && days <= 6 ? longWeekdayFormat.format(at(date)) : longDay(date)
}
