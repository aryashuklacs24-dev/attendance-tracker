import { useEffect, useState } from "react";
import { collection, getDocs, doc, setDoc } from "firebase/firestore";
import { db } from "../firebase/config";
import { useAuth } from "../context/AuthContext";
import { syncAutoAttendance } from "../firebase/attendanceSync";
import {
  getUniqueWeeklySlots,
  isHolidayDate,
  isDateOnWeekday,
  isDateOnOrAfterSemesterStart,
  normalizeWeekday,
} from "../utils/attendance";
import { Check, X, Ban } from "lucide-react";
import "../styles/AttendanceCalendar.css";

const weekdays = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

const validStatuses = ["present", "absent", "cancelled", "leave"];

const formatDateKey = (year, month, day) =>
  `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

const formatDate = (dateKey) => {
  const [year, month, day] = dateKey.split("-").map(Number);

  return new Date(year, month - 1, day).toLocaleDateString("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
};

function AttendanceCalendar({ embedded = false }) {
  const { user } = useAuth();

  const [currentDate, setCurrentDate] = useState(new Date());
  const [attendanceByDate, setAttendanceByDate] = useState({});
  const [holidayRanges, setHolidayRanges] = useState([]);
  const [selectedDate, setSelectedDate] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!user?.uid) {
      setAttendanceByDate({});
      setLoading(false);
      return;
    }

    let isActive = true;

    const fetchAttendance = async () => {
      setLoading(true);
      setError("");

      try {
        await syncAutoAttendance(user.uid);
        const subjectsRef = collection(db, "users", user.uid, "subjects");
        const attendanceRef = collection(
          db,
          "users",
          user.uid,
          "attendance"
        );
        const extraClassesRef = collection(
          db,
          "users",
          user.uid,
          "extraClasses"
        );
        const holidaysRef = collection(db, "users", user.uid, "holidays");

        const [subjectSnapshot, attendanceSnapshot, extraSnapshot, holidaySnapshot] =
          await Promise.all([
            getDocs(subjectsRef),
            getDocs(attendanceRef),
            getDocs(extraClassesRef),
            getDocs(holidaysRef),
          ]);
        const ranges = holidaySnapshot.docs.map((holidayDoc) =>
          holidayDoc.data()
        );
        setHolidayRanges(ranges);

          const subjectNames = {};
          const classLookup = {};
        // Build regular timetable records, preserving subject IDs for exact lookups.
        subjectSnapshot.forEach((subjectDoc) => {
          const subject = subjectDoc.data();
          const subjectName =
            typeof subject.name === "string" && subject.name.trim()
              ? subject.name.trim()
              : "Unnamed subject";
          subjectNames[subjectDoc.id] = subjectName;

          getUniqueWeeklySlots(subjectDoc.id, subject.weeklySlots).forEach((slot) => {
              const day = normalizeWeekday(slot.day);
              const startTime = slot.startTime || "";
              const endTime = slot.endTime || "";
              const classKey = `${subjectDoc.id}_${slot.day}_${startTime}_${endTime}`;

              const classDetails = {
                subjectId: subjectDoc.id,
                subjectName,
                day,
                startTime,
                endTime,
                type: "Regular class",
                classKey,
                isExtraClass: false,
                semesterStartDate: subject.semesterStartDate || null,
              };

              classLookup[classKey] = classDetails;

            });
        });

        // Build extra classes. Use subjectId as a fallback when subjectName
        // was not saved on the extra-class document.
        extraSnapshot.forEach((extraDoc) => {
          const extra = extraDoc.data();
          const subjectId = extra.subjectId || "";
          const classKey = `extra_${subjectId}_${extraDoc.id}`;
          const extraDetails = {
            subjectId,
            subjectName:
              (typeof extra.subjectName === "string" &&
              extra.subjectName.trim()
                ? extra.subjectName.trim()
                : "") ||
              subjectNames[subjectId] ||
              "Subject unavailable",
            startTime: extra.startTime || "",
            endTime: extra.endTime || "",
            type: "Extra class",
            classKey,
            isExtraClass: true,
            date: extra.date || "",
          };

          classLookup[classKey] = extraDetails;

        });

        const records = {};

        attendanceSnapshot.forEach((attendanceDoc) => {
          const dateKey = attendanceDoc.id;

          if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return;

          const data = attendanceDoc.data();
          if (isHolidayDate(dateKey, ranges)) {
            records[dateKey] = {
              classes: [],
              statuses: [],
              hasExtraClass: false,
              isHoliday: true,
            };
            return;
          }
          const classes = Object.entries(data)
            .filter(([, status]) => validStatuses.includes(status))
            .map(([classKey, status]) => {
              // 1. Exact current-format key, including extra classes.
              const details = classLookup[classKey];

              if (details) {
                if (
                  !details.isExtraClass &&
                  (!isDateOnWeekday(dateKey, details.day) ||
                    !isDateOnOrAfterSemesterStart(
                      dateKey,
                      details.semesterStartDate
                    ))
                ) {
                  return null;
                }
                if (
                  details.isExtraClass &&
                  details.date &&
                  details.date !== dateKey
                ) {
                  return null;
                }

                return {
                  key: classKey,
                  subjectId: details.subjectId,
                  subjectName: details.subjectName || "Subject unavailable",
                  startTime: details.startTime || "",
                  endTime: details.endTime || "",
                  type: details.type || "Class",
                  isExtraClass: details.isExtraClass,
                  status,
                };
              }

              // 2. Legacy numeric keys do not contain class identity. Do not
              // associate them with today's schedule by array position.
              const legacyMatch = classKey.match(/^(?:class_)?(\d+)$/);

              if (legacyMatch) {
                return {
                  key: classKey,
                  subjectName: "Legacy attendance record",
                  startTime: "",
                  endTime: "",
                  type: "Unmatched legacy record",
                  status,
                };
              }

              // Do not infer a regular lecture from a stale or unknown key.
              // Only current timetable slots and explicitly stored extra
              // classes may be mapped to named classes.
              if (!classKey.startsWith("extra_")) return null;

              return {
                key: classKey,
                subjectName: "Extra class",
                startTime: "",
                endTime: "",
                type: "Extra class",
                status,
              };
            })
            .filter(Boolean);

          records[dateKey] = {
            classes,
            statuses: [...new Set(classes.map((item) => item.status))],
            hasExtraClass: classes.some((item) => item.type === "Extra class"),
            isHoliday: isHolidayDate(dateKey, ranges),
          };
        });

        if (isActive) {
          setAttendanceByDate(records);
        }
      } catch (err) {
        console.error("Error loading calendar details:", err);

        if (isActive) {
          setError(
            "Could not load attendance details. Please refresh and try again."
          );
        }
      } finally {
        if (isActive) {
          setLoading(false);
        }
      }
    };

    fetchAttendance();

    return () => {
      isActive = false;
    };
  }, [user?.uid]);

  const handleUpdateStatus = async (dateKey, classKey, newStatus) => {
    if (!user?.uid || !dateKey || !classKey) return;
    try {
      const attendanceDocRef = doc(db, "users", user.uid, "attendance", dateKey);
      await setDoc(attendanceDocRef, { [classKey]: newStatus }, { merge: true });

      // Update local state immediately
      setAttendanceByDate((prev) => {
        const record = prev[dateKey];
        if (!record) return prev;
        const updatedClasses = record.classes.map((c) =>
          c.key === classKey ? { ...c, status: newStatus } : c
        );
        const uniqueStatuses = [...new Set(updatedClasses.map((c) => c.status))];
        return {
          ...prev,
          [dateKey]: {
            ...record,
            classes: updatedClasses,
            statuses: uniqueStatuses,
          },
        };
      });
    } catch (err) {
      console.error("Error updating attendance status:", err);
    }
  };

  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();

  const monthName = currentDate.toLocaleString("en-US", {
    month: "long",
    year: "numeric",
  });

  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const firstDay = (new Date(year, month, 1).getDay() + 6) % 7;

  const calendarDays = [
    ...Array(firstDay).fill(null),
    ...Array.from({ length: daysInMonth }, (_, index) => index + 1),
  ];

  while (calendarDays.length % 7 !== 0) {
    calendarDays.push(null);
  }

  const goToPreviousMonth = () => {
    setCurrentDate(new Date(year, month - 1, 1));
    setSelectedDate("");
  };

  const goToNextMonth = () => {
    setCurrentDate(new Date(year, month + 1, 1));
    setSelectedDate("");
  };

  const goToCurrentMonth = () => {
    setCurrentDate(new Date());
    setSelectedDate("");
  };

  const today = new Date();

  const isToday = (day) =>
    day !== null &&
    day === today.getDate() &&
    month === today.getMonth() &&
    year === today.getFullYear();

  const selectedRecord = selectedDate ? attendanceByDate[selectedDate] : null;

  return (
    <div className={`attendance-calendar-page${embedded ? " calendar-embedded" : ""}`}>
      {!embedded && (
        <div className="calendar-page-header">
          <div>
            <p className="calendar-eyebrow">ATTENDANCE TRACKER</p>
            <h1>Attendance Calendar</h1>
            <p className="calendar-subtitle">
              Select any date to view its saved attendance.
            </p>
          </div>

          <button className="calendar-today-button" onClick={goToCurrentMonth}>
            Go to today
          </button>
        </div>
      )}

      {embedded && (
        <div className="calendar-embedded-toolbar">
          <p className="calendar-subtitle">Select any date to view its saved attendance.</p>
          <button className="calendar-today-button" onClick={goToCurrentMonth}>
            Go to today
          </button>
        </div>
      )}
      <section className="calendar-card">
        <div className="calendar-toolbar">
          <button
            className="calendar-nav-button"
            onClick={goToPreviousMonth}
            aria-label="Previous month"
          >
            &#8592;
          </button>

          <h2>{monthName}</h2>

          <button
            className="calendar-nav-button"
            onClick={goToNextMonth}
            aria-label="Next month"
          >
            &#8594;
          </button>
        </div>

        {loading ? (
          <p className="calendar-note">Loading attendance records...</p>
        ) : error ? (
          <p className="calendar-note" role="alert">
            {error}
          </p>
        ) : (
          <>
            <div className="calendar-grid">
              {weekdays.map((day) => (
                <div className="calendar-weekday" key={day}>
                  {day.slice(0, 3)}
                </div>
              ))}

              {calendarDays.map((day, index) => {
                const dateKey =
                  day === null ? null : formatDateKey(year, month, day);
                const record = dateKey ? attendanceByDate[dateKey] : null;
                const isSelected = dateKey === selectedDate;

                return (
                  <div
                    className={[
                      "calendar-day",
                      day === null ? "calendar-empty-day" : "",
                      isToday(day) ? "calendar-today" : "",
                      isSelected ? "calendar-selected-day" : "",
                      dateKey && isHolidayDate(dateKey, holidayRanges)
                        ? "calendar-holiday"
                        : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    key={`${year}-${month}-${index}`}
                    role={day === null ? undefined : "button"}
                    tabIndex={day === null ? undefined : 0}
                    onClick={() => {
                      if (dateKey) setSelectedDate(dateKey);
                    }}
                    onKeyDown={(event) => {
                      if (
                        dateKey &&
                        (event.key === "Enter" || event.key === " ")
                      ) {
                        event.preventDefault();
                        setSelectedDate(dateKey);
                      }
                    }}
                    aria-pressed={day === null ? undefined : isSelected}
                    title={dateKey ? `View attendance for ${dateKey}` : undefined}
                  >
                    {day !== null && (
                      <>
                        <span className="calendar-day-number">{day}</span>

                        {isToday(day) && (
                          <span className="calendar-today-label">Today</span>
                        )}
                        {dateKey && isHolidayDate(dateKey, holidayRanges) && (
                          <span className="calendar-holiday-label">Holiday</span>
                        )}

                        {record && (
                          <div className="calendar-day-dots">
                            {record.statuses.includes("present") && (
                              <span
                                className="legend-dot legend-present"
                                title="Present"
                              />
                            )}
                            {record.statuses.includes("absent") && (
                              <span
                                className="legend-dot legend-absent"
                                title="Absent"
                              />
                            )}
                            {record.statuses.includes("cancelled") && (
                              <span
                                className="legend-dot legend-cancelled"
                                title="Cancelled"
                              />
                            )}
                            {record.statuses.includes("leave") && (
                              <span
                                className="legend-dot legend-leave"
                                title="Leave"
                              />
                            )}
                            {record.hasExtraClass && (
                              <span
                                className="legend-dot legend-extra"
                                title="Extra class"
                              />
                            )}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="calendar-legend">
              <div>
                <span className="legend-dot legend-present" /> Present
              </div>
              <div>
                <span className="legend-dot legend-absent" /> Absent
              </div>
              <div>
                <span className="legend-dot legend-cancelled" /> Cancelled
              </div>
              <div>
                <span className="legend-dot legend-leave" /> Leave
              </div>
              <div>
                <span className="legend-dot legend-extra" /> Extra class
              </div>
            </div>

            <p className="calendar-note">
              Click a date to view the attendance saved for that day.
            </p>

            {selectedDate && (
              <section className="calendar-details">
                <h3>{formatDate(selectedDate)}</h3>

                {isHolidayDate(selectedDate, holidayRanges) ? (
                  <p className="calendar-note">Holiday — no classes scheduled.</p>
                ) : !selectedRecord || selectedRecord.classes.length === 0 ? (
                  <p className="calendar-note">
                    No saved attendance records for this date.
                  </p>
                ) : (
                  <div className="calendar-class-list">
                    {selectedRecord.classes.map((item) => (
                      <div className="calendar-class-item" key={item.key}>
                        <div className="calendar-class-info">
                          <strong>{item.subjectName}</strong>
                          <span>{item.type}</span>

                          {item.startTime && item.endTime && (
                            <span>
                              {item.startTime} – {item.endTime}
                            </span>
                          )}
                        </div>

                        <div className="calendar-status-actions">
                          <button
                            type="button"
                            className={`cal-status-btn cal-btn-present ${item.status === "present" ? "active" : ""}`}
                            onClick={() => handleUpdateStatus(selectedDate, item.key, "present")}
                            title="Mark Present"
                          >
                            <Check size={14} />
                            <span>Present</span>
                          </button>

                          <button
                            type="button"
                            className={`cal-status-btn cal-btn-absent ${item.status === "absent" ? "active" : ""}`}
                            onClick={() => handleUpdateStatus(selectedDate, item.key, "absent")}
                            title="Mark Absent"
                          >
                            <X size={14} />
                            <span>Absent</span>
                          </button>

                          <button
                            type="button"
                            className={`cal-status-btn cal-btn-cancelled ${item.status === "cancelled" ? "active" : ""}`}
                            onClick={() => handleUpdateStatus(selectedDate, item.key, "cancelled")}
                            title="Mark Cancelled"
                          >
                            <Ban size={14} />
                            <span>Cancel</span>
                          </button>
                          <button
                            type="button"
                            className={`cal-status-btn cal-btn-leave ${item.status === "leave" ? "active" : ""}`}
                            onClick={() => handleUpdateStatus(selectedDate, item.key, "leave")}
                            title="Mark Leave"
                          >
                            <span>Leave</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </section>
    </div>
  );
}

export default AttendanceCalendar;
