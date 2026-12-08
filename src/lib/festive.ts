/** Holiday season in local time: December 1 through January 6 (inclusive). */
export function isFestiveSeason(date: Date): boolean {
  const month = date.getMonth();
  return month === 11 || (month === 0 && date.getDate() <= 6);
}
