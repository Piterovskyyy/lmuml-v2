const careerDate = new Intl.DateTimeFormat("pl-PL", { dateStyle: "medium", timeZone: "UTC" });

export function formatCareerDate(date: string): string {
  return careerDate.format(new Date(date));
}
