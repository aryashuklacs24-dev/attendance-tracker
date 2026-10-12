import { collection, getDocs, doc, getDoc, setDoc } from "firebase/firestore";
import { db } from "./config";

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

    if (subjects.length === 0) return;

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

    // Determine the earliest start date among subjects
    let earliestDate = null;
    subjects.forEach((subj) => {
      if (subj.semesterStartDate) {
        const [y, m, d] = subj.semesterStartDate.split("-").map(Number);
        const dt = new Date(y, m - 1, d);
        if (!isNaN(dt.getTime())) {
          if (!earliestDate || dt < earliestDate) {
            earliestDate = dt;
          }
        }
      }
    });

    // If no semesterStartDate configured on any subject, we check at least today
    const startDate = earliestDate ? new Date(earliestDate) : new Date(todayDate);
    if (startDate > todayDate) {
      // Future semester start date, but today might have regular classes
      startDate.setTime(todayDate.getTime());
    }

    // Iterate day by day from startDate up to todayDate
    const current = new Date(startDate);
    while (current <= todayDate) {
      const dateStr = formatDateKey(current);
      const dayName = DAY_NAMES[current.getDay()];

      // Collect all classes scheduled for this date
      const scheduledClasses = [];

      // Regular timetable slots
      subjects.forEach((subj) => {
        // If subject has a semesterStartDate, only include dates >= semesterStartDate
        if (subj.semesterStartDate) {
          if (dateStr < subj.semesterStartDate) return;
        }

        if (Array.isArray(subj.weeklySlots)) {
          subj.weeklySlots.forEach((slot) => {
            if (slot.day === dayName) {
              scheduledClasses.push({
                classKey: `${subj.id}_${slot.day}_${slot.startTime}_${slot.endTime}`,
              });
            }
          });
        }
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

      current.setDate(current.getDate() + 1);
    }
  } catch (error) {
    console.error("Error in syncAutoAttendance:", error);
  }
};
