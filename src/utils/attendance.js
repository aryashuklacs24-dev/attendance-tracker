const weekdayAliases = {
  mon: "Monday",
  monday: "Monday",
  tue: "Tuesday",
  tues: "Tuesday",
  tuesday: "Tuesday",
  wed: "Wednesday",
  weds: "Wednesday",
  wednesday: "Wednesday",
  thu: "Thursday",
  thur: "Thursday",
  thurs: "Thursday",
  thursday: "Thursday",
  fri: "Friday",
  friday: "Friday",
  sat: "Saturday",
  saturday: "Saturday",
  sun: "Sunday",
  sunday: "Sunday",
};

const weekdayNames = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

export const normalizeWeekday = (day) => {
  if (!day) return "";
  return weekdayAliases[String(day).trim().toLowerCase()] || "";
};

export const isDateOnWeekday = (dateKey, weekday) => {
  const date = dateKeyToLocalDate(dateKey);
  const normalizedWeekday = normalizeWeekday(weekday);

  return Boolean(
    date &&
      normalizedWeekday &&
      weekdayNames[date.getDay()] === normalizedWeekday
  );
};

export const getUniqueWeeklySlots = (subjectId, weeklySlots) => {
  if (!Array.isArray(weeklySlots)) return [];

  const seenClassKeys = new Set();

  return weeklySlots.filter((slot) => {
    if (!slot || typeof slot !== "object") return false;

    const classKey = `${subjectId}_${slot.day}_${slot.startTime}_${slot.endTime}`;
    if (seenClassKeys.has(classKey)) return false;

    seenClassKeys.add(classKey);
    return true;
  });
};

const isDateKey = (dateKey) => {
  if (typeof dateKey !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
    return false;
  }

  const [year, month, day] = dateKey.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return (
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day
  );
};

export const dateKeyToLocalDate = (dateKey) => {
  if (!isDateKey(dateKey)) return null;

  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(year, month - 1, day);
};

export const isDateOnOrAfterSemesterStart = (dateKey, semesterStartDate) => {
  if (!isDateKey(dateKey)) return false;
  if (!semesterStartDate) return true;
  if (!isDateKey(semesterStartDate)) return false;

  return dateKey >= semesterStartDate;
};
