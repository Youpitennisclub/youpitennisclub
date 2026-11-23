/** Coach's Monday daytime removal; other dates and hours stay unchanged. */
export function isRemovedMondayHour(date: string, hour: number): boolean {
  return date >= "2026-11-23" && date <= "2027-03-31" &&
    new Date(`${date}T12:00:00Z`).getUTCDay() === 1 && hour >= 13 && hour < 16;
}