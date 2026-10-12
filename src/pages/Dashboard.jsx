import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
    collection,
    getDocs,
    doc,
    getDoc,
    setDoc
} from "firebase/firestore";
import { useAuth } from "../context/AuthContext";
import { db } from "../firebase/config";
import {
    isDateOnWeekday,
    getUniqueWeeklySlots,
    isDateOnOrAfterSemesterStart,
    normalizeWeekday,
} from "../utils/attendance";
import {
    BookOpen,
    Calendar,
    CheckCircle2,
    XCircle,
    Percent,
    Clock,
    ArrowRight,
    AlertTriangle,
    CalendarCheck2,
    BarChart3,
    History,
    Sparkles,
    Check,
    Ban
} from "lucide-react";
import "../styles/Dashboard.css";

function Dashboard() {
    const { user } = useAuth();

    const [totalSubjects, setTotalSubjects] = useState(0);
    const [todayClasses, setTodayClasses] = useState(0);
    const [totalPresent, setTotalPresent] = useState(0);
    const [totalAbsent, setTotalAbsent] = useState(0);
    const [todayClassDetails, setTodayClassDetails] = useState([]);
    const [overallPercentage, setOverallPercentage] = useState("0.00");
    const [subjectAttendance, setSubjectAttendance] = useState([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        if (user) {
            fetchDashboardData();
        }
    }, [user]);

    const getTodayDate = () => {
        const date = new Date();
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, "0");
        const day = String(date.getDate()).padStart(2, "0");
        return `${year}-${month}-${day}`;
    };

    const fetchDashboardData = async () => {
        try {
            setLoading(true);

            // Helper: returns duration in hours (= lecture units)
            // 1-hr class = 1 lecture, 2-hr class = 2 lectures, etc.
            const getClassDuration = (startTime, endTime) => {
                if (!startTime || !endTime) return 1;
                const [sh, sm] = startTime.split(":").map(Number);
                const [eh, em] = endTime.split(":").map(Number);
                const duration = (eh * 60 + em - (sh * 60 + sm)) / 60;
                return duration > 0 ? duration : 1;
            };

            // =========================
            // 1. GET SUBJECTS
            // =========================

            const subjectsSnapshot = await getDocs(
                collection(db, "users", user.uid, "subjects")
            );

            setTotalSubjects(subjectsSnapshot.size);

            // =========================
            // 2. TODAY'S DAY
            // =========================

            const days = [
                "Sunday",
                "Monday",
                "Tuesday",
                "Wednesday",
                "Thursday",
                "Friday",
                "Saturday",
            ];

            const today = days[new Date().getDay()];
            const todayDate = getTodayDate();

            // =========================
            // 3. PREPARE SUBJECT STATS
            // =========================

            const subjectStats = {};

            subjectsSnapshot.forEach((subjectDoc) => {
                const subject = subjectDoc.data();

                subjectStats[subjectDoc.id] = {
                    name: subject.name,
                    present: 0,
                    absent: 0,
                };
            });

            // =========================
            // 4. PREPARE TODAY'S
            //    NORMAL CLASSES
            // =========================

            let normalClassesToday = 0;

            const todayClassList = [];

            subjectsSnapshot.forEach((subjectDoc) => {
                const subject = subjectDoc.data();

                if (!isDateOnOrAfterSemesterStart(todayDate, subject.semesterStartDate)) {
                    return;
                }

                getUniqueWeeklySlots(subjectDoc.id, subject.weeklySlots).forEach((slot) => {
                    if (normalizeWeekday(slot.day) !== today) return;

                    normalClassesToday++;

                    todayClassList.push({
                        subjectId: subjectDoc.id,
                        subjectName: subject.name,
                        startTime: slot.startTime,
                        endTime: slot.endTime,
                        classKey: `${subjectDoc.id}_${slot.day}_${slot.startTime}_${slot.endTime}`,
                        isExtraClass: false,
                    });
                });
            });

            // =========================
            // 5. GET EXTRA CLASSES TODAY
            // =========================

            const extraClassesSnapshot = await getDocs(
                collection(
                    db,
                    "users",
                    user.uid,
                    "extraClasses"
                )
            );

            let extraClassesToday = 0;

            // Build a lookup of extra class durations for lecture-weighted counting
            const extraClassDurations = {};

            extraClassesSnapshot.forEach((extraDoc) => {

                const extraClass = extraDoc.data();
                const classKey = `extra_${extraClass.subjectId}_${extraDoc.id}`;

                // Store duration for all extra classes (not just today)
                extraClassDurations[classKey] = getClassDuration(
                    extraClass.startTime,
                    extraClass.endTime
                );

                if (extraClass.date === todayDate) {

                    extraClassesToday++;

                    todayClassList.push({
                        subjectId: extraClass.subjectId,
                        subjectName: extraClass.subjectName,
                        startTime: extraClass.startTime,
                        endTime: extraClass.endTime,

                        classKey:
                            `extra_${extraClass.subjectId}_${extraDoc.id}`,

                        isExtraClass: true,
                    });
                }
            });

            // =========================
            // 6. TODAY'S CLASS COUNT
            // =========================

            setTodayClasses(
                normalClassesToday + extraClassesToday
            );

            // =========================
            // 7. GET TODAY'S ATTENDANCE
            // =========================

            const todayAttendanceRef = doc(
                db,
                "users",
                user.uid,
                "attendance",
                todayDate
            );

            const todayAttendanceDoc = await getDoc(
                todayAttendanceRef
            );

            const todayAttendanceData =
                todayAttendanceDoc.exists()
                    ? todayAttendanceDoc.data()
                    : {};

            // =========================
            // 8. AUTO-MARK NEW CLASSES
            //    AS PRESENT
            // =========================

            const updatedTodayAttendance = {
                ...todayAttendanceData
            };

            const newPresentRecords = {};

            todayClassList.forEach((item) => {

                // Only create Present if there is
                // NO existing attendance status.
                //
                // Existing Absent/Cancelled/Present
                // will NOT be changed.

                if (!updatedTodayAttendance[item.classKey]) {

                    updatedTodayAttendance[item.classKey] =
                        "present";

                    newPresentRecords[item.classKey] =
                        "present";
                }
            });

            // =========================
            // 9. SAVE AUTO-PRESENT
            //    TO FIRESTORE
            // =========================

            if (
                Object.keys(newPresentRecords).length > 0
            ) {

                await setDoc(
                    todayAttendanceRef,
                    newPresentRecords,
                    {
                        merge: true,
                    }
                );
            }

            // =========================
            // 10. BUILD TODAY'S
            //     CLASS DISPLAY
            // =========================

            const mappedTodayClasses =
                todayClassList.map((item) => ({
                    ...item,

                    status:
                        updatedTodayAttendance[
                        item.classKey
                        ] || "present",
                }));

            // Sort by start time
            mappedTodayClasses.sort((a, b) =>
                a.startTime.localeCompare(
                    b.startTime
                )
            );

            setTodayClassDetails(
                mappedTodayClasses
            );

            // =========================
            // 11. GET ALL ATTENDANCE
            // =========================

            const attendanceSnapshot = await getDocs(
                collection(
                    db,
                    "users",
                    user.uid,
                    "attendance"
                )
            );

            // =========================
            // 12. CREATE VALID CLASS KEYS
            // =========================

            const regularClassDetails = new Map();
            const validClassKeys = new Set();

            // Normal weekly classes
            subjectsSnapshot.forEach((subjectDoc) => {

                const subject =
                    subjectDoc.data();

                getUniqueWeeklySlots(subjectDoc.id, subject.weeklySlots).forEach((slot) => {
                    const classKey =
                        `${subjectDoc.id}_${slot.day}_${slot.startTime}_${slot.endTime}`;

                    validClassKeys.add(classKey);
                    regularClassDetails.set(
                        classKey,
                        {
                            semesterStartDate: subject.semesterStartDate || null,
                            day: normalizeWeekday(slot.day),
                        }
                    );
                });
            });

            // Extra classes
            extraClassesSnapshot.forEach(
                (extraDoc) => {

                    const extraClass =
                        extraDoc.data();

                    if (extraClass.subjectId) {

                        const classKey =
                            `extra_${extraClass.subjectId}_${extraDoc.id}`;

                        validClassKeys.add(
                            classKey
                        );
                    }
                }
            );

            // =========================
            // 13. COUNT ATTENDANCE
            // =========================

            let present = 0;
            let absent = 0;

            attendanceSnapshot.forEach(
                (attendanceDoc) => {

                    const attendanceData =
                        attendanceDoc.data();

                    Object.entries(
                        attendanceData
                    ).forEach(
                        ([classKey, status]) => {

                            // Ignore invalid/old records
                            if (
                                !validClassKeys.has(
                                    classKey
                                )
                            ) {
                                return;
                            }

                            const regularDetails =
                                regularClassDetails.get(classKey);
                            if (
                                regularDetails &&
                                (!isDateOnWeekday(
                                    attendanceDoc.id,
                                    regularDetails.day
                                ) ||
                                !isDateOnOrAfterSemesterStart(
                                    attendanceDoc.id,
                                    regularDetails.semesterStartDate
                                ))
                            ) {
                                return;
                            }

                            // Cancelled classes don't
                            // count toward attendance
                            if (
                                status ===
                                "cancelled"
                            ) {
                                return;
                            }

                            // ==============================
                            // DURATION-WEIGHTED COUNTING
                            // 1hr class = 1 lecture unit
                            // 2hr class = 2 lecture units
                            // ==============================
                            let duration = 1;

                            if (classKey.startsWith("extra_")) {
                                // Extra class: use precomputed duration map
                                duration = extraClassDurations[classKey] || 1;
                            } else {
                                // Normal class key: subjectId_day_startTime_endTime
                                const parts = classKey.split("_");
                                if (parts.length >= 4) {
                                    const startTime = parts[parts.length - 2];
                                    const endTime = parts[parts.length - 1];
                                    duration = getClassDuration(startTime, endTime);
                                }
                            }

                            // Overall attendance (duration-weighted)
                            if (
                                status ===
                                "present"
                            ) {
                                present += duration;
                            }

                            if (
                                status ===
                                "absent"
                            ) {
                                absent += duration;
                            }

                            // =========================
                            // SUBJECT-WISE ATTENDANCE
                            // =========================

                            Object.keys(
                                subjectStats
                            ).forEach(
                                (subjectId) => {

                                    const isNormal =
                                        classKey.startsWith(
                                            `${subjectId}_`
                                        );

                                    const isExtra =
                                        classKey.startsWith(
                                            `extra_${subjectId}_`
                                        );

                                    if (
                                        isNormal ||
                                        isExtra
                                    ) {

                                        if (
                                            status ===
                                            "present"
                                        ) {
                                            subjectStats[
                                                subjectId
                                            ].present += duration;
                                        }

                                        if (
                                            status ===
                                            "absent"
                                        ) {
                                            subjectStats[
                                                subjectId
                                            ].absent += duration;
                                        }
                                    }
                                }
                            );
                        }
                    );
                }
            );


            // =========================
            // 14. SET OVERALL STATS
            // =========================

            setTotalPresent(present);
            setTotalAbsent(absent);

            const total =
                present + absent;

            const percentage =
                total === 0
                    ? "0.00"
                    : (
                        (present / total) *
                        100
                    ).toFixed(2);

            setOverallPercentage(
                percentage
            );

            // =========================
            // 15. SUBJECT-WISE BREAKDOWN
            // =========================

            const subjectAttendanceData =
                Object.values(
                    subjectStats
                ).map((subj) => {

                    const subTotal =
                        subj.present +
                        subj.absent;

                    const subPercentage =
                        subTotal === 0
                            ? "0.00"
                            : (
                                (subj.present /
                                    subTotal) *
                                100
                            ).toFixed(2);

                    return {
                        name: subj.name,
                        present: subj.present,
                        absent: subj.absent,
                        total: subTotal,
                        percentage:
                            subPercentage,
                    };
                });

            setSubjectAttendance(
                subjectAttendanceData
            );

        } catch (error) {

            console.error(
                "Dashboard error:",
                error
            );

        } finally {

            setLoading(false);
        }
    };

    const formattedDate = new Intl.DateTimeFormat("en-US", {
        weekday: "long",
        month: "short",
        day: "numeric",
        year: "numeric",
    }).format(new Date());

    const isAttendanceSafe = Number(overallPercentage) >= 75;

    if (loading) {
        return (
            <div className="dashboard-page">
                <div
                    style={{
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        justifyContent: "center",
                        minHeight: "400px",
                        gap: "14px",
                        color: "var(--text-muted)",
                    }}
                >
                    <span
                        className="spinner spinner-primary"
                        style={{ width: "32px", height: "32px", borderWidth: "3px" }}
                    ></span>
                    <p style={{ fontWeight: 600, fontSize: "15px" }}>
                        Loading your dashboard data...
                    </p>
                </div>
            </div>
        );
    }

    return (
        <div className="dashboard-page">
            {/* HEADER HERO */}
            <div className="dashboard-hero">
                <div className="hero-content">
                    <div className="hero-date-badge">
                        <Calendar size={14} />
                        <span>{formattedDate}</span>
                    </div>
                    <h1>
                        Academic Overview <Sparkles className="hero-sparkle" size={24} />
                    </h1>
                    <p>
                        Welcome back, <strong>{user?.email}</strong>. Track your attendance health and upcoming classes.
                    </p>
                </div>

                <div className={`health-pill ${isAttendanceSafe ? "safe" : "danger"}`}>
                    {isAttendanceSafe ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
                    <span>{isAttendanceSafe ? "Attendance On Track" : "Attendance Below 75%"}</span>
                </div>
            </div>

            {/* OVERVIEW STATS GRID */}
            <div className="stats-section">
                <div className="stats-grid">
                    {/* TOTAL SUBJECTS */}
                    <div className="stat-card stat-subjects">
                        <div className="stat-icon-wrap">
                            <BookOpen size={20} />
                        </div>
                        <div className="stat-info">
                            <h3>Total Subjects</h3>
                            <p className="stat-value">{totalSubjects}</p>
                        </div>
                    </div>

                    {/* TODAY'S CLASSES */}
                    <div className="stat-card stat-classes">
                        <div className="stat-icon-wrap">
                            <Calendar size={20} />
                        </div>
                        <div className="stat-info">
                            <h3>Today's Classes</h3>
                            <p className="stat-value">{todayClasses}</p>
                        </div>
                    </div>

                    {/* TOTAL PRESENT */}
                    <div className="stat-card stat-present">
                        <div className="stat-icon-wrap">
                            <CheckCircle2 size={20} />
                        </div>
                        <div className="stat-info">
                            <h3>Attended</h3>
                            <p className="stat-value">{totalPresent}</p>
                        </div>
                    </div>

                    {/* TOTAL ABSENT */}
                    <div className="stat-card stat-absent">
                        <div className="stat-icon-wrap">
                            <XCircle size={20} />
                        </div>
                        <div className="stat-info">
                            <h3>Missed</h3>
                            <p className="stat-value">{totalAbsent}</p>
                        </div>
                    </div>

                    {/* OVERALL PERCENTAGE */}
                    <div className={`stat-card stat-percentage ${isAttendanceSafe ? "safe" : "low"}`}>
                        <div className="stat-icon-wrap">
                            <Percent size={20} />
                        </div>
                        <div className="stat-info">
                            <h3>Overall Ratio</h3>
                            <p className="stat-value">{overallPercentage}%</p>
                        </div>
                    </div>
                </div>
            </div>

            {/* ATTENDANCE WARNING ADVISOR (WHEN < 75%) */}
            {!isAttendanceSafe && totalPresent + totalAbsent > 0 && (
                <div className="attendance-warning-card">
                    <div className="warning-icon-wrap">
                        <AlertTriangle size={24} />
                    </div>
                    <div className="warning-text">
                        <h3>Attendance Warning — Below 75% Requirement</h3>
                        <p>
                            Your current attendance sits at <strong>{overallPercentage}%</strong>, below the minimum required 75%.
                            Make sure to attend upcoming scheduled classes regularly to recover your percentage.
                        </p>
                    </div>
                    <Link to="/attendance-summary" className="warning-action-btn">
                        View Recovery Simulator <ArrowRight size={16} />
                    </Link>
                </div>
            )}

            {/* MAIN TWO-COLUMN DASHBOARD CONTENT */}
            <div className="dashboard-grid-layout">
                {/* LEFT COLUMN: TODAY'S CLASSES */}
                <div className="dashboard-column">
                    <div className="section-header-row">
                        <h2 className="dashboard-section-title">
                            <Clock size={20} />
                            <span>Today's Classes</span>
                        </h2>
                        <Link to="/attendance" className="section-link">
                            Mark Now <ArrowRight size={14} />
                        </Link>
                    </div>

                    {todayClassDetails.length === 0 ? (
                        <div className="empty-classes-card">
                            <div className="empty-icon-circle">🎉</div>
                            <h3>No Classes Scheduled Today</h3>
                            <p>You have a free schedule today. Use this time to revise or explore subjects!</p>
                        </div>
                    ) : (
                        <div className="today-classes-list">
                            {todayClassDetails.map((item, index) => (
                                <div className="today-class-card" key={index}>
                                    <div className="class-main-details">
                                        <h4>{item.subjectName}</h4>
                                        <div className="class-time-row">
                                            <Clock size={14} />
                                            <span>{item.startTime} – {item.endTime}</span>
                                            {item.isExtraClass && (
                                                <span className="extra-class-badge">Extra Class</span>
                                            )}
                                        </div>
                                    </div>

                                    <div className={`status-badge ${item.status}`}>
                                        {item.status === "present" && (
                                            <>
                                                <Check size={14} />
                                                <span>Present</span>
                                            </>
                                        )}
                                        {item.status === "absent" && (
                                            <>
                                                <XCircle size={14} />
                                                <span>Absent</span>
                                            </>
                                        )}
                                        {item.status === "cancelled" && (
                                            <>
                                                <Ban size={14} />
                                                <span>Cancelled</span>
                                            </>
                                        )}
                                        {item.status === "not-marked" && (
                                            <>
                                                <Clock size={14} />
                                                <span>Pending</span>
                                            </>
                                        )}
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {/* RIGHT COLUMN: SUBJECT ATTENDANCE TRACKER */}
                <div className="dashboard-column">
                    <div className="section-header-row">
                        <h2 className="dashboard-section-title">
                            <BarChart3 size={20} />
                            <span>Subject Attendance</span>
                        </h2>
                        <Link to="/subjects" className="section-link">
                            Manage <ArrowRight size={14} />
                        </Link>
                    </div>

                    {subjectAttendance.length === 0 ? (
                        <div className="empty-classes-card">
                            <div className="empty-icon-circle">📚</div>
                            <h3>No Subjects Configured</h3>
                            <p>Add your first subject and weekly schedule to start tracking.</p>
                            <Link to="/subjects" className="btn btn-secondary mt-3">
                                Add Subjects
                            </Link>
                        </div>
                    ) : (
                        <div className="subject-attendance-list">
                            {subjectAttendance.map((subject, idx) => {
                                const subNum = Number(subject.percentage);
                                const isGood = subNum >= 75;
                                return (
                                    <div className="subject-item-card" key={idx}>
                                        <div className="subject-item-header">
                                            <span className="subject-title">{subject.name}</span>
                                            <span className={`subject-badge ${isGood ? "good" : "low"}`}>
                                                {subject.percentage}%
                                            </span>
                                        </div>

                                        {/* PROGRESS BAR WITH 75% MARKER */}
                                        <div className="progress-track">
                                            <div
                                                className={`progress-fill ${isGood ? "good" : "low"}`}
                                                style={{ width: `${Math.min(subNum, 100)}%` }}
                                            />
                                            <div className="target-marker" style={{ left: "75%" }} title="75% Target">
                                                <span className="marker-label">75%</span>
                                            </div>
                                        </div>

                                        <div className="subject-meta-row">
                                            <span>Attended: <strong>{subject.present}</strong></span>
                                            <span>Missed: <strong>{subject.absent}</strong></span>
                                            <span>Total: <strong>{subject.total}</strong></span>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            </div>

            {/* QUICK ACTIONS */}
            <div className="quick-actions-section">
                <h2 className="dashboard-section-title">Quick Actions</h2>
                <div className="quick-actions-grid">
                    <Link to="/subjects" className="action-tile">
                        <div className="action-tile-icon indigo">
                            <BookOpen size={22} />
                        </div>
                        <div className="action-tile-content">
                            <h4>Manage Subjects</h4>
                            <p>Configure course names & timetable slots</p>
                        </div>
                        <ArrowRight className="action-arrow" size={16} />
                    </Link>

                    <Link to="/attendance" className="action-tile">
                        <div className="action-tile-icon emerald">
                            <CalendarCheck2 size={22} />
                        </div>
                        <div className="action-tile-content">
                            <h4>Mark Attendance</h4>
                            <p>Record present, absent, or cancelled classes</p>
                        </div>
                        <ArrowRight className="action-arrow" size={16} />
                    </Link>

                    <Link to="/attendance-summary" className="action-tile">
                        <div className="action-tile-icon sky">
                            <BarChart3 size={22} />
                        </div>
                        <div className="action-tile-content">
                            <h4>Target & Simulator</h4>
                            <p>Simulate future attendance and calculate bunk margin</p>
                        </div>
                        <ArrowRight className="action-arrow" size={16} />
                    </Link>

                    <Link to="/attendance-history" className="action-tile">
                        <div className="action-tile-icon amber">
                            <History size={22} />
                        </div>
                        <div className="action-tile-content">
                            <h4>Attendance History</h4>
                            <p>Review past dated records and audits</p>
                        </div>
                        <ArrowRight className="action-arrow" size={16} />
                    </Link>
                </div>
            </div>
        </div>
    );
}

export default Dashboard;