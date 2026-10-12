import { collection, getDocs, doc, getDoc, setDoc } from "firebase/firestore";
import { db } from "./config";
import {
  dateKeyToLocalDate,
  getUniqueWeeklySlots,
  isDateOnOrAfterSemesterStart,
  normalizeWeekday,
} from "../utils/attendance";

const DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

const formatDateKey = (date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

/**
 * Synchronizes attendance up to today.
 * If user hasn't opened the app for several days, all past scheduled classes
 * (and today's scheduled classes) from semesterStartDate onwards
 * will be automatically recorded as "present" if they have no status yet.
 */
export const syncAutoAttendance = async (userId) => {
  if (!userId) return;

  try {
    // 1. Fetch all subjects
    const subjectsSnapshot = await getDocs(
      collection(db, "users", userId, "subjects")
    );

    const subjects = [];
    subjectsSnapshot.forEach((docSnap) => {
      subjects.push({
        id: docSnap.id,
        ...docSnap.data(),
      });
    });

    // 2. Fetch extra classes
    const extraSnapshot = await getDocs(
      collection(db, "users", userId, "extraClasses")
    );
    const extraClassesByDate = {};
    extraSnapshot.forEach((docSnap) => {
      const data = docSnap.data();
      if (data.date) {
        if (!extraClassesByDate[data.date]) {
          extraClassesByDate[data.date] = [];
        }
        extraClassesByDate[data.date].push({
          id: docSnap.id,
          ...data,
        });
      }
    });

    const todayDate = new Date();
    todayDate.setHours(0, 0, 0, 0);
    const todayDateKey = formatDateKey(todayDate);
    const dateKeysToProcess = new Set([todayDateKey]);

    // A configured semester date enables backfill for that subject only.
    // Subjects without one retain the existing optional-date behavior: today
    // can be synced, but no historical start date is inferred.
    subjects.forEach((subject) => {
      const semesterStart = subject.semesterStartDate
        ? dateKeyToLocalDate(subject.semesterStartDate)
        : null;
      if (!semesterStart || semesterStart > todayDate) return;

      const current = new Date(semesterStart);
      while (current <= todayDate) {
        dateKeysToProcess.add(formatDateKey(current));
        current.setDate(current.getDate() + 1);
      }
    });

    // Extra classes have their own explicit dates and are independent of a
    // subject's recurring timetable start date.
    Object.keys(extraClassesByDate).forEach((dateKey) => {
      if (dateKey <= todayDateKey && dateKeyToLocalDate(dateKey)) {
        dateKeysToProcess.add(dateKey);
      }
    });

    const sortedDateKeys = [...dateKeysToProcess].sort();
    for (const dateStr of sortedDateKeys) {
      const date = dateKeyToLocalDate(dateStr);
      if (!date) continue;
      const dayName = DAY_NAMES[date.getDay()];

      // Collect all classes scheduled for this date
      const scheduledClasses = [];
      const seenClassKeys = new Set();

      // Regular timetable slots
      subjects.forEach((subj) => {
        const isConfigured = Boolean(subj.semesterStartDate);
        if (
          !isDateOnOrAfterSemesterStart(dateStr, subj.semesterStartDate) ||
          (!isConfigured && dateStr !== todayDateKey)
        ) return;

        getUniqueWeeklySlots(subj.id, subj.weeklySlots).forEach((slot) => {
          if (normalizeWeekday(slot.day) !== dayName) return;

          const classKey = `${subj.id}_${slot.day}_${slot.startTime}_${slot.endTime}`;
          if (seenClassKeys.has(classKey)) return;
          seenClassKeys.add(classKey);
          scheduledClasses.push({ classKey });
        });
      });

      // Extra classes scheduled on this date
      if (extraClassesByDate[dateStr]) {
        extraClassesByDate[dateStr].forEach((ex) => {
          scheduledClasses.push({
            classKey: `extra_${ex.subjectId}_${ex.id}`,
          });
        });
      }

      if (scheduledClasses.length > 0) {
        const attendanceRef = doc(db, "users", userId, "attendance", dateStr);
        const docSnap = await getDoc(attendanceRef);
        const existingData = docSnap.exists() ? docSnap.data() : {};

        const newEntries = {};
        scheduledClasses.forEach((cls) => {
          if (!existingData[cls.classKey]) {
            newEntries[cls.classKey] = "present";
          }
        });

        if (Object.keys(newEntries).length > 0) {
          await setDoc(attendanceRef, newEntries, { merge: true });
        }
      }
    }
  } catch (error) {
    console.error("Error in syncAutoAttendance:", error);
  }
};
