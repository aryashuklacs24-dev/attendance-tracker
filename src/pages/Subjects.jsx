import { useState, useEffect } from "react";
import {
  addDoc,
  collection,
  getDocs,
  deleteDoc,
  doc,
  updateDoc,
  setDoc,
  getDoc,
  deleteField,
  writeBatch,
} from "firebase/firestore";
import { db } from "../firebase/config";
import { useAuth } from "../context/AuthContext";
import { syncAutoAttendance } from "../firebase/attendanceSync";
import {
  BookOpen,
  Plus,
  Trash2,
  Edit2,
  Clock,
  Check,
  X,
  AlertCircle,
  CheckCircle2,
  CalendarDays,
  LayoutGrid,
  Calendar
} from "lucide-react";
import "../styles/Subjects.css";

const DAYS_OF_WEEK = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

function Subjects() {
  const { user } = useAuth();

  const [subjectName, setSubjectName] = useState("");
  const [semesterStartDate, setSemesterStartDate] = useState("");
  const [weeklySlots, setWeeklySlots] = useState([
    { day: "Monday", startTime: "", endTime: "" },
  ]);
  const [subjects, setSubjects] = useState([]);
  const [editingSubjectId, setEditingSubjectId] = useState(null);
  const [editSubject, setEditSubject] = useState(null);
  const [toast, setToast] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [viewMode, setViewMode] = useState("cards"); // 'cards' | 'timetable'

  const showToast = (type, message) => {
    setToast({ type, message });
    setTimeout(() => {
      setToast(null);
    }, 5000);
  };

  // =============================
  // FETCH SUBJECTS
  // =============================
  const fetchSubjects = async () => {
    try {
      const querySnapshot = await getDocs(
        collection(db, "users", user.uid, "subjects")
      );
      const subjectsList = querySnapshot.docs.map((doc) => ({
        id: doc.id,
        ...doc.data(),
      }));
      setSubjects(subjectsList);
    } catch (error) {
      console.error("Error fetching subjects:", error);
      showToast("error", "Failed to fetch subjects. Please refresh.");
    }
  };

  useEffect(() => {
    if (user) {
      fetchSubjects();
    }
  }, [user]);

  // =============================
  // TIME OVERLAP CHECKS
  // =============================
  const convertToMinutes = (time) => {
    if (!time) return 0;
    const [hours, minutes] = time.split(":").map(Number);
    return hours * 60 + minutes;
  };

  const hasTimeOverlap = (slot1, slot2) => {
    if (slot1.day !== slot2.day) return false;
    const start1 = convertToMinutes(slot1.startTime);
    const end1 = convertToMinutes(slot1.endTime);
    const start2 = convertToMinutes(slot2.startTime);
    const end2 = convertToMinutes(slot2.endTime);

    return start1 < end2 && end1 > start2;
  };

  // =============================
  // ADD NEW SUBJECT
  // =============================
  const handleSlotChange = (index, field, value) => {
    const updatedSlots = [...weeklySlots];
    updatedSlots[index][field] = value;
    setWeeklySlots(updatedSlots);
  };

  const addWeeklySlot = () => {
    setWeeklySlots([
      ...weeklySlots,
      { day: "Monday", startTime: "", endTime: "" },
    ]);
  };

  const removeWeeklySlot = (index) => {
    if (weeklySlots.length === 1) return;
    setWeeklySlots(weeklySlots.filter((_, i) => i !== index));
  };

  // Helper to format Date object into local YYYY-MM-DD string without timezone skew
  const formatLocalDate = (date) => {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  };

  // =============================
  // BACKFILL PAST ATTENDANCE
  // Adjusts past attendance when semester start date is set or edited:
  // 1. Removes past attendance for this subject before the new startDate (if moved later or cleared).
  // 2. Fills in missing past classes from startDate to yesterday as "present".
  // =============================
  const backfillPastAttendance = async (subjectId, slots, startDate, oldStartDate) => {
    const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // 1. If start date was moved later, or removed, clean up older attendance records for this subject
    if (oldStartDate && (!startDate || startDate > oldStartDate)) {
      try {
        const attendanceSnapshot = await getDocs(
          collection(db, "users", user.uid, "attendance")
        );

        for (const attendanceDoc of attendanceSnapshot.docs) {
          const docDate = attendanceDoc.id; // YYYY-MM-DD
          // If the date is earlier than the new startDate (or earlier than today if startDate was cleared)
          const shouldPurge = startDate ? docDate < startDate : docDate < formatLocalDate(today);

          if (shouldPurge && docDate >= oldStartDate) {
            const data = attendanceDoc.data();
            const updates = {};
            let hasSubjectKeys = false;

            Object.keys(data).forEach((key) => {
              if (key.startsWith(`${subjectId}_`)) {
                updates[key] = deleteField();
                hasSubjectKeys = true;
              }
            });

            if (hasSubjectKeys) {
              await updateDoc(attendanceDoc.ref, updates);
            }
          }
        }
      } catch (err) {
        console.error("Error purging old attendance:", err);
      }
    }

    if (!startDate) return;

    // Parse startDate in local time (avoid timezone shift from UTC)
    const [startYear, startMonth, startDay] = startDate.split("-").map(Number);
    const start = new Date(startYear, startMonth - 1, startDay);

    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);

    if (start > yesterday) return; // No past dates to backfill

    const current = new Date(start);

    while (current <= yesterday) {
      const dayName = DAY_NAMES[current.getDay()];
      const dateStr = formatLocalDate(current);

      // Find slots that match this day of the week
      const matchingSlots = (slots || []).filter((s) => s.day === dayName);

      if (matchingSlots.length > 0) {
        const attendanceRef = doc(db, "users", user.uid, "attendance", dateStr);

        // Only write keys that don't already exist
        const existingDoc = await getDoc(attendanceRef);
        const existingData = existingDoc.exists() ? existingDoc.data() : {};

        const newEntries = {};
        matchingSlots.forEach((slot) => {
          const classKey = `${subjectId}_${slot.day}_${slot.startTime}_${slot.endTime}`;
          if (!existingData[classKey]) {
            newEntries[classKey] = "present";
          }
        });

        if (Object.keys(newEntries).length > 0) {
          await setDoc(attendanceRef, newEntries, { merge: true });
        }
      }

      current.setDate(current.getDate() + 1);
    }
  };

  const handleAddSubject = async (e) => {
    e.preventDefault();
    if (!subjectName.trim()) {
      showToast("error", "Subject name cannot be empty.");
      return;
    }

    // 1. Validate times
    for (let i = 0; i < weeklySlots.length; i++) {
      const slot = weeklySlots[i];
      if (!slot.startTime || !slot.endTime) {
        showToast("error", `Please set start and end time for class #${i + 1}.`);
        return;
      }
      if (convertToMinutes(slot.startTime) >= convertToMinutes(slot.endTime)) {
        showToast("error", `End time must be after start time for class #${i + 1}.`);
        return;
      }
    }

    // 2. Check internal overlaps
    for (let i = 0; i < weeklySlots.length; i++) {
      for (let j = i + 1; j < weeklySlots.length; j++) {
        if (hasTimeOverlap(weeklySlots[i], weeklySlots[j])) {
          showToast(
            "error",
            `Conflict within slots on ${weeklySlots[i].day} (${weeklySlots[i].startTime} - ${weeklySlots[i].endTime}).`
          );
          return;
        }
      }
    }

    // 3. Check existing subjects overlaps
    for (const newSlot of weeklySlots) {
      for (const existingSubj of subjects) {
        if (existingSubj.weeklySlots) {
          for (const existingSlot of existingSubj.weeklySlots) {
            if (hasTimeOverlap(newSlot, existingSlot)) {
              showToast(
                "error",
                `Conflict with "${existingSubj.name}" on ${newSlot.day} (${existingSlot.startTime} - ${existingSlot.endTime}).`
              );
              return;
            }
          }
        }
      }
    }

    try {
      setSubmitting(true);
      const docRef = await addDoc(collection(db, "users", user.uid, "subjects"), {
        name: subjectName.trim(),
        weeklySlots,
        semesterStartDate: semesterStartDate || null,
        createdAt: new Date().toISOString(),
      });

      // Auto-backfill past attendance from semester start date
      if (semesterStartDate) {
        await backfillPastAttendance(docRef.id, weeklySlots, semesterStartDate);
      }
      await syncAutoAttendance(user.uid);

      showToast("success", `Subject "${subjectName.trim()}" added successfully!`);
      setSubjectName("");
      setSemesterStartDate("");
      setWeeklySlots([{ day: "Monday", startTime: "", endTime: "" }]);
      await fetchSubjects();
    } catch (error) {
      console.error("Error adding subject:", error);
      showToast("error", "Could not save subject. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  // =============================
  // DELETE SUBJECT
  // =============================
  const handleDeleteSubject = async (subjectId, name) => {
    if (!window.confirm(`Are you sure you want to delete "${name}"?`)) return;

    try {
      await deleteDoc(doc(db, "users", user.uid, "subjects", subjectId));
      showToast("success", `Subject "${name}" deleted.`);
      await fetchSubjects();
    } catch (error) {
      console.error("Error deleting subject:", error);
      showToast("error", "Failed to delete subject.");
    }
  };

  // =============================
  // EDIT SUBJECT
  // =============================
  const handleEditSlotChange = (index, field, value) => {
    const updatedSlots = [...editSubject.weeklySlots];
    updatedSlots[index][field] = value;
    setEditSubject({ ...editSubject, weeklySlots: updatedSlots });
  };

  const addEditWeeklySlot = () => {
    setEditSubject({
      ...editSubject,
      weeklySlots: [
        ...editSubject.weeklySlots,
        { day: "Monday", startTime: "", endTime: "" },
      ],
    });
  };

  const removeEditWeeklySlot = (index) => {
    if (editSubject.weeklySlots.length === 1) return;
    setEditSubject({
      ...editSubject,
      weeklySlots: editSubject.weeklySlots.filter((_, i) => i !== index),
    });
  };

  const handleUpdateSubject = async () => {
    if (!editSubject.name.trim()) {
      showToast("error", "Subject name cannot be empty.");
      return;
    }

    for (let i = 0; i < editSubject.weeklySlots.length; i++) {
      const slot = editSubject.weeklySlots[i];
      if (!slot.startTime || !slot.endTime) {
        showToast("error", `Please set start and end time for class #${i + 1}.`);
        return;
      }
      if (convertToMinutes(slot.startTime) >= convertToMinutes(slot.endTime)) {
        showToast("error", `End time must be after start time for class #${i + 1}.`);
        return;
      }
    }

    for (let i = 0; i < editSubject.weeklySlots.length; i++) {
      for (let j = i + 1; j < editSubject.weeklySlots.length; j++) {
        if (hasTimeOverlap(editSubject.weeklySlots[i], editSubject.weeklySlots[j])) {
          showToast(
            "error",
            `Internal conflict on ${editSubject.weeklySlots[i].day} (${editSubject.weeklySlots[i].startTime} - ${editSubject.weeklySlots[i].endTime}).`
          );
          return;
        }
      }
    }

    for (const editSlot of editSubject.weeklySlots) {
      for (const otherSubject of subjects) {
        if (otherSubject.id === editSubject.id) continue;
        if (otherSubject.weeklySlots) {
          for (const otherSlot of otherSubject.weeklySlots) {
            if (hasTimeOverlap(editSlot, otherSlot)) {
              showToast(
                "error",
                `Conflict with "${otherSubject.name}" on ${editSlot.day} (${otherSlot.startTime} - ${otherSlot.endTime}).`
              );
              return;
            }
          }
        }
      }
    }

    try {
      await updateDoc(doc(db, "users", user.uid, "subjects", editSubject.id), {
        name: editSubject.name.trim(),
        weeklySlots: editSubject.weeklySlots,
        semesterStartDate: editSubject.semesterStartDate || null,
      });

      // Adjust past attendance if semester start date was added, changed, or removed
      await backfillPastAttendance(
        editSubject.id,
        editSubject.weeklySlots,
        editSubject.semesterStartDate || null,
        editSubject.oldSemesterStartDate || null
      );
      await syncAutoAttendance(user.uid);

      showToast("success", "Subject updated successfully!");
      setEditingSubjectId(null);
      setEditSubject(null);
      await fetchSubjects();
    } catch (error) {
      console.error("Error updating subject:", error);
      showToast("error", "Failed to update subject.");
    }
  };

  // Build weekly timetable schedule
  const weeklyTimetable = DAYS_OF_WEEK.map((day) => {
    const dayClasses = [];
    subjects.forEach((subj) => {
      if (subj.weeklySlots) {
        subj.weeklySlots.forEach((slot) => {
          if (slot.day === day) {
            dayClasses.push({
              subjectName: subj.name,
              subjectId: subj.id,
              startTime: slot.startTime,
              endTime: slot.endTime,
            });
          }
        });
      }
    });
    dayClasses.sort((a, b) => a.startTime.localeCompare(b.startTime));
    return { day, classes: dayClasses };
  });

  return (
    <div className="subjects-page">
      {/* HEADER */}
      <div className="subjects-header">
        <h1 className="page-title">Course Subjects & Timetable</h1>
        <p className="page-subtitle">
          Add the subjects you are enrolled in along with their recurring weekly lecture slots.
        </p>
      </div>

      {/* TOAST NOTIFICATION */}
      {toast && (
        <div className={`app-toast ${toast.type}`}>
          <div className="toast-left">
            {toast.type === "success" ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />}
            <span>{toast.message}</span>
          </div>
          <button
            type="button"
            className="toast-close"
            onClick={() => setToast(null)}
            aria-label="Close notification"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* ADD SUBJECT FORM CARD */}
      <div className="subjects-form-card">
        <div className="card-title-row">
          <div className="card-icon-chip">
            <Plus size={18} />
          </div>
          <div>
            <h2>Add New Subject</h2>
            <p>Enter the subject title and assign its recurring weekly lecture slots.</p>
          </div>
        </div>

        <form onSubmit={handleAddSubject} className="add-subject-form">
          <div className="form-group main-name-group">
            <label htmlFor="new-subject-name">Subject Name</label>
            <div className="input-with-icon">
              <BookOpen size={18} className="field-icon" />
              <input
                id="new-subject-name"
                type="text"
                placeholder="e.g. Data Structures & Algorithms, Physics 101"
                value={subjectName}
                onChange={(e) => setSubjectName(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="form-group main-name-group">
            <label htmlFor="new-semester-start">
              Semester Start Date
              <span className="slots-hint" style={{ marginLeft: "8px" }}>
                (Optional) Classes from this date onward will be auto-populated as Present
              </span>
            </label>
            <div className="input-with-icon">
              <Calendar size={18} className="field-icon" />
              <input
                id="new-semester-start"
                type="date"
                value={semesterStartDate}
                onChange={(e) => setSemesterStartDate(e.target.value)}
                max={new Date().toISOString().split("T")[0]}
              />
            </div>
          </div>

          <div className="slots-builder-section">
            <div className="slots-header">
              <label>Weekly Schedule Classes ({weeklySlots.length})</label>
              <span className="slots-hint">Configure times for each day of the week</span>
            </div>

            <div className="slots-list">
              {weeklySlots.map((slot, index) => (
                <div className="schedule-slot-row" key={index}>
                  <div className="slot-field day-field">
                    <label>Day</label>
                    <select
                      value={slot.day}
                      onChange={(e) => handleSlotChange(index, "day", e.target.value)}
                    >
                      {DAYS_OF_WEEK.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="slot-field time-field">
                    <label>Start Time</label>
                    <input
                      type="time"
                      value={slot.startTime}
                      onChange={(e) => handleSlotChange(index, "startTime", e.target.value)}
                      required
                    />
                  </div>

                  <div className="slot-field time-field">
                    <label>End Time</label>
                    <input
                      type="time"
                      value={slot.endTime}
                      onChange={(e) => handleSlotChange(index, "endTime", e.target.value)}
                      required
                    />
                  </div>

                  <button
                    type="button"
                    className="slot-remove-btn"
                    onClick={() => removeWeeklySlot(index)}
                    disabled={weeklySlots.length === 1}
                    title={weeklySlots.length === 1 ? "At least one class is required" : "Remove class"}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
            </div>

            <div className="slot-actions-bar">
              <button
                type="button"
                className="add-slot-btn"
                onClick={addWeeklySlot}
              >
                <Plus size={16} />
                <span>Add Another Slot</span>
              </button>

              <button
                type="submit"
                className="btn btn-primary submit-subject-btn"
                disabled={submitting}
              >
                {submitting ? (
                  <>
                    <span className="spinner"></span>
                    <span>Saving...</span>
                  </>
                ) : (
                  <>
                    <Check size={16} />
                    <span>Create Subject</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      </div>

      {/* ENROLLED SUBJECTS / TIMETABLE SECTION */}
      <div className="added-subjects-section">
        <div className="section-header-bar">
          <div className="section-title-wrap">
            <CalendarDays size={22} />
            <h2>Enrolled Subjects ({subjects.length})</h2>
          </div>

          {/* VIEW SWITCHER: CARDS VS WEEKLY TIMETABLE GRID */}
          <div className="view-switch-pills">
            <button
              type="button"
              className={`view-pill ${viewMode === "cards" ? "active" : ""}`}
              onClick={() => setViewMode("cards")}
            >
              <LayoutGrid size={15} />
              <span>Course Cards</span>
            </button>
            <button
              type="button"
              className={`view-pill ${viewMode === "timetable" ? "active" : ""}`}
              onClick={() => setViewMode("timetable")}
            >
              <Calendar size={15} />
              <span>Weekly Timetable Grid</span>
            </button>
          </div>
        </div>

        {subjects.length === 0 ? (
          <div className="empty-subjects-card">
            <div className="empty-icon-wrap">
              <BookOpen size={32} />
            </div>
            <h3>No Subjects Added Yet</h3>
            <p>
              Use the form above to add your first course and set up its weekly timetable schedule.
            </p>
          </div>
        ) : viewMode === "timetable" ? (
          /* ================= WEEKLY TIMETABLE MATRIX VIEW ================= */
          <div className="timetable-matrix-container">
            <div className="timetable-matrix-grid">
              {weeklyTimetable.map((dayGroup) => (
                <div className="timetable-day-column" key={dayGroup.day}>
                  <div className="timetable-day-header">
                    <span className="day-name">{dayGroup.day}</span>
                    <span className="day-count-badge">
                      {dayGroup.classes.length} class{dayGroup.classes.length !== 1 ? "es" : ""}
                    </span>
                  </div>

                  <div className="timetable-day-classes">
                    {dayGroup.classes.length === 0 ? (
                      <div className="timetable-free-day">
                        <span>Free Day</span>
                      </div>
                    ) : (
                      dayGroup.classes.map((cls, idx) => (
                        <div className="timetable-class-card" key={idx}>
                          <div className="class-subject-title">{cls.subjectName}</div>
                          <div className="class-time-tag">
                            <Clock size={12} />
                            <span>{cls.startTime} – {cls.endTime}</span>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          /* ================= COURSE CARDS VIEW ================= */
          <div className="subjects-grid">
            {subjects.map((subject) => (
              <div className="subject-card" key={subject.id}>
                {editingSubjectId === subject.id ? (
                  /* ================= EDIT MODE ================= */
                  <div className="subject-edit-mode">
                    <div className="edit-header">
                      <label>Subject Name</label>
                      <input
                        type="text"
                        className="edit-subject-input"
                        value={editSubject.name}
                        onChange={(e) =>
                          setEditSubject({ ...editSubject, name: e.target.value })
                        }
                        placeholder="Subject name"
                      />
                    </div>

                    <div className="edit-header">
                      <label>
                        Semester Start Date
                        <span className="slots-hint" style={{ marginLeft: "8px", fontSize: "12px" }}>
                          (Optional) Auto-populate past classes as Present
                        </span>
                      </label>
                      <input
                        type="date"
                        className="edit-subject-input"
                        value={editSubject.semesterStartDate || ""}
                        onChange={(e) =>
                          setEditSubject({ ...editSubject, semesterStartDate: e.target.value || null })
                        }
                        max={new Date().toISOString().split("T")[0]}
                      />
                    </div>

                    <div className="edit-slots-list">
                      <label className="edit-section-label">Weekly Schedule</label>
                      {editSubject.weeklySlots.map((slot, index) => (
                        <div className="edit-slot-row" key={index}>
                          <select
                            value={slot.day}
                            onChange={(e) =>
                              handleEditSlotChange(index, "day", e.target.value)
                            }
                          >
                            {DAYS_OF_WEEK.map((d) => (
                              <option key={d} value={d}>
                                {d}
                              </option>
                            ))}
                          </select>

                          <input
                            type="time"
                            value={slot.startTime}
                            onChange={(e) =>
                              handleEditSlotChange(index, "startTime", e.target.value)
                            }
                          />

                          <input
                            type="time"
                            value={slot.endTime}
                            onChange={(e) =>
                              handleEditSlotChange(index, "endTime", e.target.value)
                            }
                          />

                          <button
                            type="button"
                            className="slot-remove-btn"
                            onClick={() => removeEditWeeklySlot(index)}
                            disabled={editSubject.weeklySlots.length === 1}
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      ))}

                      <button
                        type="button"
                        className="add-slot-btn small"
                        onClick={addEditWeeklySlot}
                      >
                        <Plus size={14} /> Add Slot
                      </button>
                    </div>

                    <div className="edit-actions-row">
                      <button
                        type="button"
                        className="btn btn-success"
                        onClick={handleUpdateSubject}
                      >
                        <Check size={16} /> Save Changes
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => {
                          setEditingSubjectId(null);
                          setEditSubject(null);
                        }}
                      >
                        <X size={16} /> Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  /* ================= NORMAL VIEW ================= */
                  <div className="subject-view-mode">
                    <div className="subject-header-row">
                      <div className="subject-title-wrap">
                        <h3>{subject.name}</h3>
                        <span className="slots-count-chip">
                          {subject.weeklySlots?.length || 0} class
                          {subject.weeklySlots?.length !== 1 ? "es" : ""}/wk
                        </span>
                      </div>

                      <div className="subject-card-actions">
                        <button
                          type="button"
                          className="icon-action-btn edit"
                          onClick={() => {
                            setEditingSubjectId(subject.id);
                            setEditSubject({
                              ...subject,
                              semesterStartDate: subject.semesterStartDate || "",
                              oldSemesterStartDate: subject.semesterStartDate || "",
                              weeklySlots: subject.weeklySlots
                                ? subject.weeklySlots.map((s) => ({ ...s }))
                                : [],
                            });
                          }}
                          title="Edit Subject"
                        >
                          <Edit2 size={16} />
                        </button>
                        <button
                          type="button"
                          className="icon-action-btn delete"
                          onClick={() => handleDeleteSubject(subject.id, subject.name)}
                          title="Delete Subject"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </div>

                    <div className="slots-divider"></div>

                    <div className="slots-summary-list">
                      {subject.weeklySlots && subject.weeklySlots.length > 0 ? (
                        subject.weeklySlots.map((slot, idx) => (
                          <div className="slot-chip" key={idx}>
                            <span className="slot-day-pill">{slot.day.slice(0, 3)}</span>
                            <div className="slot-time-text">
                              <Clock size={13} />
                              <span>{slot.startTime} – {slot.endTime}</span>
                            </div>
                          </div>
                        ))
                      ) : (
                        <p className="no-slots-note">No weekly slots configured.</p>
                      )}
                    </div>

                    {subject.semesterStartDate && (
                      <div className="semester-start-display">
                        <Calendar size={13} />
                        <span>Semester starts: <strong>{new Date(subject.semesterStartDate + "T00:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</strong></span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export default Subjects;