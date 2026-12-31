import {
  collection,
  getDocs,
  doc,
  writeBatch,
  deleteField,
} from "firebase/firestore";
import { db } from "./config";
import {
  calculateAttendanceMetrics,
  calculateNextWeekLectureUnits,
  dateKeyToLocalDate,
  getClassDuration,
  getRegularClassDuration,
  getUniqueWeeklySlots,
  isDateOnWeekday,
  isHolidayDate,
  isDateOnOrAfterSemesterStart,
  normalizeWeekday,
  RISK_THRESHOLD,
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

const MAX_BATCH_OPS = 400;

const formatDateKey = (date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const getTodayLocal = () => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return today;
};

/**
 * Helper to commit Firestore batch writes in chunks below the 500-op limit.
 */
const commitBatchedOps = async (ops) => {
  if (ops.length === 0) return;

  for (let i = 0; i < ops.length; i += MAX_BATCH_OPS) {
    const batch = writeBatch(db);
    const chunk = ops.slice(i, i + MAX_BATCH_OPS);
    chunk.forEach((op) => {
      if (op.type === "set") {
        batch.set(op.ref, op.data, { merge: true });
      } else if (op.type === "update") {
        batch.update(op.ref, op.data);
      }
    });
    await batch.commit();
  }
};

/**
 * Extract the weekday name from a regular classKey (`subjectId_day_startTime_endTime`).
 * Returns normalized weekday or "" if key does not match the regular format.
 */
const getWeekdayFromClassKey = (classKey) => {
  if (!classKey || classKey.startsWith("extra_")) return "";
  const match = classKey.match(/^.+_([^_]+)_(\d{2}:\d{2})_(\d{2}:\d{2})$/);
  return match ? normalizeWeekday(match[1]) : "";
};

const getRegularSlotMap = (subjectId, weeklySlots) => {
  const slotMap = new Map();
  getUniqueWeeklySlots(subjectId, weeklySlots).forEach((slot) => {
    const day = normalizeWeekday(slot.day);
    if (!day || !slot.startTime || !slot.endTime) return;
    const classKey = `${subjectId}_${slot.day}_${slot.startTime}_${slot.endTime}`;
    slotMap.set(classKey, day);
  });
  return slotMap;
};

const activeSyncs = new Map();

/**
 * Synchronizes a single subject's attendance records in Firestore using batched writes.
 * - Cleans up stale/removed slots, weekday-mismatched records (e.g. old UTC shifts),
 *   and records earlier than the new semesterStartDate (or before today if cleared).
 * - Fills missing scheduled regular classes as "present" from semesterStartDate to today
 *   (or today only when semesterStartDate is unset), skipping holidays.
 * - Preserves all existing valid attendance statuses and never touches extra classes.
 */
export const syncSubjectAttendance = async (
  userId,
  subjectId,
  weeklySlots,
  semesterStartDate,
  oldSemesterStartDate = null
) => {
  if (!userId || !subjectId) return;

  try {
    // Wait for any background global sync to avoid racing writes.
    const pendingSync = activeSyncs.get(userId);
    if (pendingSync) {
      await pendingSync;
    }

    const [attendanceSnapshot, holidaySnapshot] = await Promise.all([
      getDocs(collection(db, "users", userId, "attendance")),
      getDocs(collection(db, "users", userId, "holidays")),
    ]);

    const holidayRanges = holidaySnapshot.docs.map((h) => h.data());
    const todayDate = getTodayLocal();
    const todayDateKey = formatDateKey(todayDate);

    const validSlots = getRegularSlotMap(subjectId, weeklySlots);
    const slotsByDay = {};
    validSlots.forEach((day, classKey) => {
      if (!slotsByDay[day]) slotsByDay[day] = [];
      slotsByDay[day].push(classKey);
    });

    const existingByDate = new Map();
    attendanceSnapshot.forEach((attendanceDoc) => {
      existingByDate.set(attendanceDoc.id, attendanceDoc.data());
    });

    const ops = [];
    const semesterCleared = Boolean(oldSemesterStartDate && !semesterStartDate);
    const subjectPrefix = `${subjectId}_`;

    // 1. Clean up stale / invalid regular records for this subject.
    existingByDate.forEach((data, dateStr) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return;

      const deletes = {};
      let hasDeletes = false;

      Object.keys(data).forEach((classKey) => {
        if (classKey.startsWith("extra_")) return;
        if (!classKey.startsWith(subjectPrefix)) return;

        const keyDay = validSlots.get(classKey) || getWeekdayFromClassKey(classKey);
        const dateObj = dateKeyToLocalDate(dateStr);
        const actualDay = dateObj ? DAY_NAMES[dateObj.getDay()] : "";

        const isRemovedSlot = !validSlots.has(classKey);
        const isWrongWeekday = Boolean(keyDay && actualDay && keyDay !== actualDay);
        const isBeforeNewStart = semesterStartDate
          ? !isDateOnOrAfterSemesterStart(dateStr, semesterStartDate)
          : false;
        const isClearedHistorical = semesterCleared && dateStr < todayDateKey;

        if (isRemovedSlot || isWrongWeekday || isBeforeNewStart || isClearedHistorical) {
          deletes[classKey] = deleteField();
          hasDeletes = true;
        }
      });

      if (hasDeletes) {
        ops.push({
          type: "update",
          ref: doc(db, "users", userId, "attendance", dateStr),
          data: deletes,
        });
      }
    });

    // 2. Backfill missing valid regular classes.
    const startObj = semesterStartDate
      ? dateKeyToLocalDate(semesterStartDate)
      : todayDate;

    if (startObj && startObj <= todayDate) {
      const current = new Date(startObj);
      while (current <= todayDate) {
        const dateStr = formatDateKey(current);
        if (!isHolidayDate(dateStr, holidayRanges)) {
          const dayName = DAY_NAMES[current.getDay()];
          const dayKeys = slotsByDay[dayName] || [];

          if (dayKeys.length > 0) {
            const existingData = existingByDate.get(dateStr) || {};
            const newEntries = {};
            dayKeys.forEach((classKey) => {
              if (!existingData[classKey]) {
                newEntries[classKey] = "present";
              }
            });

            if (Object.keys(newEntries).length > 0) {
              ops.push({
                type: "set",
                ref: doc(db, "users", userId, "attendance", dateStr),
                data: newEntries,
              });
            }
          }
        }

        current.setDate(current.getDate() + 1);
      }
    }

    await commitBatchedOps(ops);
  } catch (error) {
    console.error("Error in syncSubjectAttendance:", error);
    throw error;
  }
};

/**
 * Synchronizes attendance up to today across all subjects and extra classes.
 * - Cleans up provably invalid regular records (e.g. weekday mismatches from
 *   earlier UTC shifts or dates before a subject's semesterStartDate).
 * - Automatically marks missing scheduled classes (and extra classes on their
 *   explicit dates) as "present", skipping holidays.
 * - Preserves all existing valid attendance statuses.
 */
export const syncAutoAttendance = (userId) => {
  if (!userId) return Promise.resolve();

  const existingPromise = activeSyncs.get(userId);
  if (existingPromise) return existingPromise;

  const syncPromise = (async () => {
    try {
      const [
        subjectsSnapshot,
        extraSnapshot,
        holidaySnapshot,
        attendanceSnapshot,
      ] = await Promise.all([
        getDocs(collection(db, "users", userId, "subjects")),
        getDocs(collection(db, "users", userId, "extraClasses")),
        getDocs(collection(db, "users", userId, "holidays")),
        getDocs(collection(db, "users", userId, "attendance")),
      ]);

      const subjects = subjectsSnapshot.docs.map((docSnap) => {
        const data = docSnap.data();
        return {
          id: docSnap.id,
          ...data,
          slotMap: getRegularSlotMap(docSnap.id, data.weeklySlots),
        };
      });

      const holidayRanges = holidaySnapshot.docs.map((h) => h.data());

      const extraClassesByDate = {};
      extraSnapshot.forEach((docSnap) => {
        const data = docSnap.data();
        if (data.date && data.subjectId) {
          if (!extraClassesByDate[data.date]) {
            extraClassesByDate[data.date] = [];
          }
          extraClassesByDate[data.date].push({
            id: docSnap.id,
            ...data,
          });
        }
      });

      const existingByDate = new Map();
      attendanceSnapshot.forEach((attendanceDoc) => {
        existingByDate.set(attendanceDoc.id, attendanceDoc.data());
      });

      // Map regular classKey -> { day, semesterStartDate }
      const regularKeyMeta = new Map();
      subjects.forEach((subj) => {
        subj.slotMap.forEach((day, classKey) => {
          regularKeyMeta.set(classKey, {
            day,
            semesterStartDate: subj.semesterStartDate || null,
          });
        });
      });

      const ops = [];

      // 1. Prune provably impossible regular class entries (e.g., weekday mismatch
      //    from old UTC-shifted backfill or dates before semesterStartDate).
      existingByDate.forEach((data, dateStr) => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return;
        const dateObj = dateKeyToLocalDate(dateStr);
        if (!dateObj) return;
        const actualDay = DAY_NAMES[dateObj.getDay()];

        const deletes = {};
        let hasDeletes = false;

        Object.keys(data).forEach((classKey) => {
          if (classKey.startsWith("extra_")) return;
          const meta = regularKeyMeta.get(classKey);
          if (!meta) return;

          const isWrongWeekday = meta.day !== actualDay;
          const isBeforeStart = !isDateOnOrAfterSemesterStart(
            dateStr,
            meta.semesterStartDate
          );

          if (isWrongWeekday || isBeforeStart) {
            deletes[classKey] = deleteField();
            hasDeletes = true;
          }
        });

        if (hasDeletes) {
          ops.push({
            type: "update",
            ref: doc(db, "users", userId, "attendance", dateStr),
            data: deletes,
          });
        }
      });

      // 2. Determine all dates to check for missing "present" entries.
      const todayDate = getTodayLocal();
      const todayDateKey = formatDateKey(todayDate);
      const dateKeysToProcess = new Set([todayDateKey]);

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

      Object.keys(extraClassesByDate).forEach((dateKey) => {
        if (dateKey <= todayDateKey && dateKeyToLocalDate(dateKey)) {
          dateKeysToProcess.add(dateKey);
        }
      });

      // 3. Create missing "present" entries in batches.
      const sortedDateKeys = [...dateKeysToProcess].sort();
      sortedDateKeys.forEach((dateStr) => {
        if (isHolidayDate(dateStr, holidayRanges)) return;
        const date = dateKeyToLocalDate(dateStr);
        if (!date) return;
        const dayName = DAY_NAMES[date.getDay()];

        const existingData = existingByDate.get(dateStr) || {};
        const newEntries = {};

        subjects.forEach((subj) => {
          const isConfigured = Boolean(subj.semesterStartDate);
          if (
            !isDateOnOrAfterSemesterStart(dateStr, subj.semesterStartDate) ||
            (!isConfigured && dateStr !== todayDateKey)
          ) {
            return;
          }

          subj.slotMap.forEach((day, classKey) => {
            if (day === dayName && !existingData[classKey]) {
              newEntries[classKey] = "present";
            }
          });
        });

        if (extraClassesByDate[dateStr]) {
          extraClassesByDate[dateStr].forEach((ex) => {
            const classKey = `extra_${ex.subjectId}_${ex.id}`;
            if (!existingData[classKey]) {
              newEntries[classKey] = "present";
            }
          });
        }

        if (Object.keys(newEntries).length > 0) {
          ops.push({
            type: "set",
            ref: doc(db, "users", userId, "attendance", dateStr),
            data: newEntries,
          });
        }
      });

      await commitBatchedOps(ops);
    } catch (error) {
      console.error("Error in syncAutoAttendance:", error);
    } finally {
      activeSyncs.delete(userId);
    }
  })();

  activeSyncs.set(userId, syncPromise);
  return syncPromise;
};

/**
 * Fetches duration-weighted attendance analytics and next-week predictions
 * for every subject and overall, after running syncAutoAttendance.
 */
export const fetchSubjectAttendanceStats = async (
  userId,
  targetPercentage = RISK_THRESHOLD
) => {
  if (!userId) {
    return {
      subjects: [],
      overall: {
        present: 0,
        absent: 0,
        cancelled: 0,
        leave: 0,
        ...calculateAttendanceMetrics({
          present: 0,
          absent: 0,
          targetPercentage,
        }),
      },
    };
  }

  await syncAutoAttendance(userId);

  const [
    subjectsSnapshot,
    attendanceSnapshot,
    extraClassesSnapshot,
    holidaySnapshot,
  ] = await Promise.all([
    getDocs(collection(db, "users", userId, "subjects")),
    getDocs(collection(db, "users", userId, "attendance")),
    getDocs(collection(db, "users", userId, "extraClasses")),
    getDocs(collection(db, "users", userId, "holidays")),
  ]);

  const holidayRanges = holidaySnapshot.docs.map((h) => h.data());

  const subjects = subjectsSnapshot.docs.map((subjectDoc) => {
    const data = subjectDoc.data();
    return {
      id: subjectDoc.id,
      name: data.name,
      weeklySlots: data.weeklySlots || [],
      semesterStartDate: data.semesterStartDate || null,
    };
  });

  const attendanceRecords = attendanceSnapshot.docs.map((attendanceDoc) => ({
    date: attendanceDoc.id,
    data: attendanceDoc.data(),
  }));

  const extraClassMeta = {};
  extraClassesSnapshot.forEach((extraDoc) => {
    const extra = extraDoc.data();
    const classKey = `extra_${extra.subjectId}_${extraDoc.id}`;
    extraClassMeta[classKey] = {
      duration: getClassDuration(extra.startTime, extra.endTime),
      date: extra.date || "",
      subjectId: extra.subjectId || "",
    };
  });

  let totalPresent = 0;
  let totalAbsent = 0;
  let totalCancelled = 0;
  let totalLeave = 0;

  const subjectSummaries = subjects.map((subject) => {
    let present = 0;
    let absent = 0;
    let cancelled = 0;
    let leave = 0;
    const regularClassDays = getRegularSlotMap(subject.id, subject.weeklySlots);

    attendanceRecords.forEach(({ date, data }) => {
      if (isHolidayDate(date, holidayRanges)) return;

      Object.entries(data).forEach(([classKey, status]) => {
        const isNormalClass = regularClassDays.has(classKey);
        const extra = extraClassMeta[classKey];
        const isExtraClass = Boolean(extra && extra.subjectId === subject.id);

        if (!isNormalClass && !isExtraClass) return;
        if (isExtraClass && extra.date && extra.date !== date) return;
        if (
          isNormalClass &&
          (!isDateOnWeekday(date, regularClassDays.get(classKey)) ||
            !isDateOnOrAfterSemesterStart(date, subject.semesterStartDate))
        ) {
          return;
        }

        const duration = isNormalClass
          ? getRegularClassDuration(classKey)
          : extra.duration || 1;

        if (status === "present") present += duration;
        else if (status === "absent") absent += duration;
        else if (status === "cancelled") cancelled += duration;
        else if (status === "leave") leave += duration;
      });
    });

    totalPresent += present;
    totalAbsent += absent;
    totalCancelled += cancelled;
    totalLeave += leave;

    const metrics = calculateAttendanceMetrics({
      present,
      absent,
      targetPercentage,
    });

    const nextWeekClasses = calculateNextWeekLectureUnits(
      subject,
      holidayRanges
    );
    const nextWeekTotal = metrics.totalClasses + nextWeekClasses;
    const nextWeekPresent = present + nextWeekClasses;
    const nextWeekPercentage =
      nextWeekTotal === 0
        ? "0.00"
        : ((nextWeekPresent / nextWeekTotal) * 100).toFixed(2);

    return {
      id: subject.id,
      name: subject.name,
      present,
      absent,
      cancelled,
      leave,
      ...metrics,
      classesNeededFor75: metrics.classesNeeded,
      nextWeekClasses,
      nextWeekPercentage,
    };
  });

  const overallMetrics = calculateAttendanceMetrics({
    present: totalPresent,
    absent: totalAbsent,
    targetPercentage,
  });

  return {
    subjects: subjectSummaries,
    overall: {
      present: totalPresent,
      absent: totalAbsent,
      cancelled: totalCancelled,
      leave: totalLeave,
      ...overallMetrics,
    },
  };
};
