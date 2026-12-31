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

export const RISK_THRESHOLD = 75;
export const NEAR_RISK_BUFFER = 5;

export const getClassDuration = (startTime, endTime) => {
  if (!startTime || !endTime) return 1;

  const [startHour, startMinute] = String(startTime).split(":").map(Number);
  const [endHour, endMinute] = String(endTime).split(":").map(Number);

  if (
    !Number.isFinite(startHour) ||
    !Number.isFinite(startMinute) ||
    !Number.isFinite(endHour) ||
    !Number.isFinite(endMinute)
  ) {
    return 1;
  }

  const duration = (endHour * 60 + endMinute - (startHour * 60 + startMinute)) / 60;
  return duration > 0 ? duration : 1;
};

export const getRegularClassDuration = (classKey) => {
  if (typeof classKey !== "string" || classKey.startsWith("extra_")) return 1;
  const parts = classKey.split("_");
  if (parts.length < 4) return 1;
  return getClassDuration(parts[parts.length - 2], parts[parts.length - 1]);
};

export const calculateAttendanceMetrics = ({
  present = 0,
  absent = 0,
  targetPercentage = RISK_THRESHOLD,
} = {}) => {
  const totalClasses = present + absent;
  const ratio = targetPercentage / 100;
  const percentage =
    totalClasses === 0 ? 0 : Number(((present / totalClasses) * 100).toFixed(2));

  let classesNeeded = 0;
  let classesCanMiss = 0;

  if (totalClasses > 0 && ratio > 0 && ratio < 1) {
    if (percentage < targetPercentage) {
      classesNeeded = Math.max(
        0,
        Math.ceil((ratio * totalClasses - present) / (1 - ratio))
      );
    } else {
      classesCanMiss = Math.max(
        0,
        Math.floor((present - ratio * totalClasses) / ratio)
      );
    }
  } else if (totalClasses > 0 && ratio >= 1 && present < totalClasses) {
    classesNeeded = Infinity;
  }

  let riskLevel = "safe";
  if (totalClasses > 0) {
    if (percentage < targetPercentage) {
      riskLevel = "at-risk";
    } else if (percentage < targetPercentage + NEAR_RISK_BUFFER) {
      riskLevel = "approaching";
    }
  }

  return {
    totalClasses,
    percentage: totalClasses === 0 ? "0.00" : percentage.toFixed(2),
    percentageValue: percentage,
    classesNeeded,
    classesCanMiss,
    riskLevel,
  };
};

export const calculateNextWeekLectureUnits = (
  subject,
  holidayRanges = [],
  fromDate = new Date()
) => {
  const predictionStart = new Date(fromDate);
  predictionStart.setHours(0, 0, 0, 0);
  const predictionEnd = new Date(predictionStart);
  predictionEnd.setDate(predictionEnd.getDate() + 6);

  const semesterStart = subject?.semesterStartDate
    ? dateKeyToLocalDate(subject.semesterStartDate)
    : null;

  return getUniqueWeeklySlots(subject?.id, subject?.weeklySlots).reduce(
    (sum, slot) => {
      const duration = getClassDuration(slot.startTime, slot.endTime);
      if (subject?.semesterStartDate && !semesterStart) return sum;

      const weekdayIndex = weekdayNames.indexOf(normalizeWeekday(slot.day));
      if (weekdayIndex < 0) return sum;

      const daysUntilClass =
        (weekdayIndex - predictionStart.getDay() + 7) % 7;
      const classDate = new Date(predictionStart);
      classDate.setDate(classDate.getDate() + daysUntilClass);

      const classDateKey = [
        classDate.getFullYear(),
        String(classDate.getMonth() + 1).padStart(2, "0"),
        String(classDate.getDate()).padStart(2, "0"),
      ].join("-");

      return (!semesterStart || classDate >= semesterStart) &&
        classDate <= predictionEnd &&
        !isHolidayDate(classDateKey, holidayRanges)
        ? sum + duration
        : sum;
    },
    0
  );
};

export const isHolidayDate = (dateKey, holidayRanges) => {
  if (!isDateKey(dateKey) || !Array.isArray(holidayRanges)) return false;

  return holidayRanges.some(
    ({ startDate, endDate }) =>
      isDateKey(startDate) &&
      isDateKey(endDate) &&
      startDate <= dateKey &&
      dateKey <= endDate
  );
};
