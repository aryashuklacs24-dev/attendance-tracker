import { useEffect, useState } from "react";
import { collection, getDocs, doc, setDoc } from "firebase/firestore";
import { db } from "../firebase/config";
import { useAuth } from "../context/AuthContext";
import { syncAutoAttendance } from "../firebase/attendanceSync";
import {
  getClassDuration,
  getUniqueWeeklySlots,
  isHolidayDate,
  isDateOnWeekday,
  isDateOnOrAfterSemesterStart,
  normalizeWeekday,
} from "../utils/attendance";
import {
  History,
  Calendar,
  Clock,
  Search,
  CheckCircle2,
  XCircle,
  Ban,
  Check,
  X,
  BookOpen,
  CalendarDays,
  Percent,
  Coffee,
} from "lucide-react";
import "../styles/AttendanceHistory.css";
import AttendanceCalendar from "../pages/AttendanceCalendar";

const AttendanceHistory = () => {
  const { user } = useAuth();

  const [activeTab, setActiveTab] = useState("history");

  const [history, setHistory] = useState([]);
  const [subjectOptions, setSubjectOptions] = useState([]);
  const [selectedSubjectId, setSelectedSubjectId] = useState("all");
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    if (user) {
      fetchAttendanceHistory();
    }
  }, [user]);

  const fetchAttendanceHistory = async () => {
    try {
      setLoading(true);
      await syncAutoAttendance(user.uid);

      // 1. GET ALL SUBJECTS
      const subjectsSnapshot = await getDocs(
        collection(db, "users", user.uid, "subjects")
      );

      const normalClassesMap = {};
      const subjectsById = new Map();
      subjectsSnapshot.forEach((subjectDoc) => {
        const subject = subjectDoc.data();
        subjectsById.set(subjectDoc.id, subject.name || "Unnamed subject");
        getUniqueWeeklySlots(subjectDoc.id, subject.weeklySlots).forEach((slot) => {
          const classKey = `${subjectDoc.id}_${slot.day}_${slot.startTime}_${slot.endTime}`;
          normalClassesMap[classKey] = {
            subjectId: subjectDoc.id,
            subjectName: subject.name,
            startTime: slot.startTime,
            endTime: slot.endTime,
            day: normalizeWeekday(slot.day),
            semesterStartDate: subject.semesterStartDate || null,
          };
        });
      });

      // 2. GET ALL EXTRA CLASSES
      const extraClassesSnapshot = await getDocs(
        collection(db, "users", user.uid, "extraClasses")
      );

      const extraClassesMap = {};
      extraClassesSnapshot.forEach((extraDoc) => {
        const extraClass = extraDoc.data();
        if (extraClass.subjectId) {
          const classKey = `extra_${extraClass.subjectId}_${extraDoc.id}`;
          extraClassesMap[classKey] = {
            subjectId: extraClass.subjectId,
            subjectName:
              extraClass.subjectName ||
              subjectsById.get(extraClass.subjectId) ||
              "Subject unavailable",
            startTime: extraClass.startTime,
            endTime: extraClass.endTime,
            date: extraClass.date || "",
          };
        }
      });

      extraClassesSnapshot.forEach((extraDoc) => {
        const extraClass = extraDoc.data();
        if (!extraClass.subjectId || subjectsById.has(extraClass.subjectId)) return;
        subjectsById.set(
          extraClass.subjectId,
          extraClass.subjectName || "Subject unavailable"
        );
      });
      setSubjectOptions(
        [...subjectsById.entries()]
          .map(([id, name]) => ({ id, name }))
          .sort((a, b) => a.name.localeCompare(b.name))
      );

      // 3. GET ATTENDANCE RECORDS
      const attendanceSnapshot = await getDocs(
        collection(db, "users", user.uid, "attendance")
      );
      const holidaySnapshot = await getDocs(
        collection(db, "users", user.uid, "holidays")
      );
      const holidayRanges = holidaySnapshot.docs.map((holidayDoc) =>
        holidayDoc.data()
      );

      const historyData = [];

      attendanceSnapshot.forEach((attendanceDoc) => {
        const date = attendanceDoc.id;
        if (isHolidayDate(date, holidayRanges)) return;
        const attendanceData = attendanceDoc.data();

        Object.entries(attendanceData).forEach(([classKey, status]) => {
          let classDetails = null;

          if (normalClassesMap[classKey]) {
            classDetails = normalClassesMap[classKey];
          } else if (extraClassesMap[classKey]) {
            classDetails = extraClassesMap[classKey];
          }

          if (!classDetails) return;
          if (
            extraClassesMap[classKey] &&
            classDetails.date &&
            classDetails.date !== date
          ) {
            return;
          }
          if (
            normalClassesMap[classKey] &&
            (!isDateOnWeekday(date, classDetails.day) ||
              !isDateOnOrAfterSemesterStart(
                date,
                classDetails.semesterStartDate
              ))
          ) {
            return;
          }

          historyData.push({
            date,
            classKey,
            subjectId: classDetails.subjectId,
            subjectName: classDetails.subjectName,
            startTime: classDetails.startTime,
            endTime: classDetails.endTime,
            duration: getClassDuration(
              classDetails.startTime,
              classDetails.endTime
            ),
            isExtraClass: Boolean(extraClassesMap[classKey]),
            status,
          });
        });
      });

      // Sort by date descending, then time descending
      historyData.sort((a, b) => {
        if (a.date !== b.date) {
          return b.date.localeCompare(a.date);
        }
        return b.startTime.localeCompare(a.startTime);
      });

      setHistory(historyData);
    } catch (error) {
      console.error("Error fetching history:", error);
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateStatus = async (date, classKey, newStatus) => {
    if (!user?.uid || !date || !classKey) return;
    try {
      const attendanceDocRef = doc(db, "users", user.uid, "attendance", date);
      await setDoc(attendanceDocRef, { [classKey]: newStatus }, { merge: true });

      setHistory((prev) =>
        prev.map((item) =>
          item.date === date && item.classKey === classKey
            ? { ...item, status: newStatus }
            : item
        )
      );
    } catch (err) {
      console.error("Error updating history status:", err);
    }
  };

  // Filter history
  const filteredHistory = history.filter((item) => {
    const matchesSubject =
      selectedSubjectId === "all" || item.subjectId === selectedSubjectId;
    const matchesStatus = statusFilter === "all" || item.status === statusFilter;
    const matchesSearch =
      searchQuery.trim() === "" ||
      item.subjectName.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesSubject && matchesStatus && matchesSearch;
  });

  // Duration-weighted metrics (1 hr = 1 lecture unit) to match Dashboard & Analytics.
  const subjectHistory =
    selectedSubjectId === "all"
      ? history
      : history.filter((item) => item.subjectId === selectedSubjectId);
  const sumDuration = (items) =>
    items.reduce((sum, item) => sum + (item.duration || 1), 0);

  const presentCount = sumDuration(
    subjectHistory.filter((item) => item.status === "present")
  );
  const absentCount = sumDuration(
    subjectHistory.filter((item) => item.status === "absent")
  );
  const cancelledCount = sumDuration(
    subjectHistory.filter((item) => item.status === "cancelled")
  );
  const leaveCount = sumDuration(
    subjectHistory.filter((item) => item.status === "leave")
  );
  const totalCount = presentCount + absentCount + cancelledCount + leaveCount;
  const attendanceTotal = presentCount + absentCount;
  const attendancePercentage =
    attendanceTotal === 0
      ? "0.00"
      : ((presentCount / attendanceTotal) * 100).toFixed(2);

  const formatDate = (dateString) => {
    try {
      const [year, month, day] = dateString.split("-");
      const date = new Date(year, month - 1, day);
      return new Intl.DateTimeFormat("en-US", {
        weekday: "short",
        month: "short",
        day: "numeric",
        year: "numeric",
      }).format(date);
    } catch {
      return dateString;
    }
  };

  return (
    <div className="history-page">
      {/* HEADER */}
      <div className="history-header">
        <h1 className="page-title">Attendance History &amp; Log</h1>
        <p className="page-subtitle">
          Chronological audit of all past attendance markings and cancelled lectures.
        </p>
      </div>

      {/* TAB SWITCHER */}
      <div className="history-tab-bar">
        <button
          type="button"
          className={`history-tab-btn ${activeTab === "history" ? "active" : ""}`}
          onClick={() => setActiveTab("history")}
        >
          <History size={16} />
          History Log
        </button>
        <button
          type="button"
          className={`history-tab-btn ${activeTab === "calendar" ? "active" : ""}`}
          onClick={() => setActiveTab("calendar")}
        >
          <CalendarDays size={16} />
          Calendar View
        </button>
      </div>

      {activeTab === "history" ? (
        <>
          {/* METRIC CHIPS ROW */}
          <div className="history-metrics-grid">
            <div className="history-metric total">
              <div className="metric-icon total-icon">
                <History size={18} />
              </div>
              <div className="metric-info">
                <span>Total Lectures</span>
                <strong>{totalCount}</strong>
              </div>
            </div>

            <div className="history-metric present">
              <div className="metric-icon present-icon">
                <CheckCircle2 size={18} />
              </div>
              <div className="metric-info">
                <span>Attended</span>
                <strong>{presentCount}</strong>
              </div>
            </div>

            <div className="history-metric absent">
              <div className="metric-icon absent-icon">
                <XCircle size={18} />
              </div>
              <div className="metric-info">
                <span>Missed</span>
                <strong>{absentCount}</strong>
              </div>
            </div>

            <div className="history-metric cancelled">
              <div className="metric-icon cancelled-icon">
                <Ban size={18} />
              </div>
              <div className="metric-info">
                <span>Cancelled</span>
                <strong>{cancelledCount}</strong>
              </div>
            </div>

            <div className="history-metric attendance-rate">
              <div className="metric-icon attendance-rate-icon">
                <Percent size={18} />
              </div>
              <div className="metric-info">
                <span>Attendance Rate</span>
                <strong>{attendancePercentage}%</strong>
              </div>
            </div>

            <div className="history-metric leave-metric">
              <div className="metric-icon leave-icon">
                <Coffee size={18} />
              </div>
              <div className="metric-info">
                <span>Leave</span>
                <strong>{leaveCount}</strong>
              </div>
            </div>
          </div>

          {/* CONTROLS BAR: SUBJECT, SEARCH & STATUS FILTER */}
          <div className="history-controls-bar">
            <label className="history-subject-filter">
              <span>Subject</span>
              <select
                value={selectedSubjectId}
                onChange={(event) => setSelectedSubjectId(event.target.value)}
              >
                <option value="all">All subjects</option>
                {subjectOptions.map((subject) => (
                  <option key={subject.id} value={subject.id}>
                    {subject.name}
                  </option>
                ))}
              </select>
            </label>

            <div className="search-input-wrapper">
              <Search size={16} className="search-icon" />
              <input
                type="text"
                placeholder="Search by subject name..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            <div className="history-filter-pills">
              <button
                type="button"
                className={`filter-btn ${statusFilter === "all" ? "active" : ""}`}
                onClick={() => setStatusFilter("all")}
              >
                All
              </button>
              <button
                type="button"
                className={`filter-btn ${statusFilter === "present" ? "active" : ""}`}
                onClick={() => setStatusFilter("present")}
              >
                Present
              </button>
              <button
                type="button"
                className={`filter-btn ${statusFilter === "absent" ? "active" : ""}`}
                onClick={() => setStatusFilter("absent")}
              >
                Absent
              </button>
              <button
                type="button"
                className={`filter-btn ${statusFilter === "cancelled" ? "active" : ""}`}
                onClick={() => setStatusFilter("cancelled")}
              >
                Cancelled
              </button>
              <button
                type="button"
                className={`filter-btn ${statusFilter === "leave" ? "active" : ""}`}
                onClick={() => setStatusFilter("leave")}
              >
                Leave
              </button>
            </div>
          </div>

          {/* CONTENT */}
          {loading ? (
            <div className="history-loading-card">
              <span className="spinner spinner-primary"></span>
              <p>Loading attendance logs...</p>
            </div>
          ) : history.length === 0 ? (
            <div className="empty-history-card">
              <div className="empty-icon-box">📭</div>
              <h3>No Records Found</h3>
              <p>You have not recorded any attendance logs yet. Mark today's classes to begin logging.</p>
            </div>
          ) : filteredHistory.length === 0 ? (
            <div className="empty-history-card">
              <Search size={36} className="text-slate-400" />
              <h3>No Matching Logs</h3>
              <p>No attendance entries match the selected subject, search, or status filter.</p>
            </div>
          ) : (
            <div className="history-list-grid">
              {filteredHistory.map((item) => {
                const isPresent = item.status === "present";
                const isAbsent = item.status === "absent";
                const isCancelled = item.status === "cancelled";
                const isLeave = item.status === "leave";

                return (
                  <div
                    className={`history-card ${item.status}`}
                    key={`${item.date}_${item.classKey}`}
                  >
                    <div className="card-top-row">
                      <div className="subject-name-col">
                        <BookOpen size={16} className="subject-icon" />
                        <h4>{item.subjectName}</h4>
                      </div>
                      <div className={`status-pill ${item.status}`}>
                        {isPresent && <Check size={13} />}
                        {isAbsent && <XCircle size={13} />}
                        {isCancelled && <Ban size={13} />}
                        {isLeave && <Coffee size={13} />}
                        <span>{item.status.toUpperCase()}</span>
                      </div>
                    </div>

                    <div className="history-card-details">
                      <div className="detail-item">
                        <Calendar size={14} />
                        <span>{formatDate(item.date)}</span>
                      </div>
                      <div className="detail-item">
                        <Clock size={14} />
                        <span>
                          {item.startTime && item.endTime
                            ? `${item.startTime} – ${item.endTime}`
                            : item.isExtraClass
                              ? "Extra class"
                              : "Time unavailable"}
                        </span>
                      </div>
                      {item.duration > 1 && (
                        <span className="history-class-type">
                          {item.duration} lectures
                        </span>
                      )}
                      {item.isExtraClass && (
                        <span className="history-class-type">Extra class</span>
                      )}
                    </div>

                    <div className="history-card-actions">
                      <button
                        type="button"
                        className={`history-action-btn btn-present ${isPresent ? "active" : ""}`}
                        onClick={() => handleUpdateStatus(item.date, item.classKey, "present")}
                        title="Mark Present"
                      >
                        <Check size={13} />
                        <span>Present</span>
                      </button>

                      <button
                        type="button"
                        className={`history-action-btn btn-absent ${isAbsent ? "active" : ""}`}
                        onClick={() => handleUpdateStatus(item.date, item.classKey, "absent")}
                        title="Mark Absent"
                      >
                        <X size={13} />
                        <span>Absent</span>
                      </button>

                      <button
                        type="button"
                        className={`history-action-btn btn-cancel ${isCancelled ? "active" : ""}`}
                        onClick={() => handleUpdateStatus(item.date, item.classKey, "cancelled")}
                        title="Mark Cancelled"
                      >
                        <Ban size={13} />
                        <span>Cancel</span>
                      </button>

                      <button
                        type="button"
                        className={`history-action-btn btn-leave ${isLeave ? "active" : ""}`}
                        onClick={() => handleUpdateStatus(item.date, item.classKey, "leave")}
                        title="Mark Leave"
                      >
                        <Coffee size={13} />
                        <span>Leave</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      ) : (
        /* CALENDAR TAB */
        <AttendanceCalendar embedded />
      )}
    </div>
  );
};

export default AttendanceHistory;