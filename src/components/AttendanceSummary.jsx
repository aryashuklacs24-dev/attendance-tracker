import { useEffect, useState } from "react";

import { collection, getDocs } from "firebase/firestore";

import { db } from "../firebase/config";

import { useAuth } from "../context/AuthContext";
import {
  dateKeyToLocalDate,
  getUniqueWeeklySlots,
  isDateOnWeekday,
  isDateOnOrAfterSemesterStart,
  normalizeWeekday,
} from "../utils/attendance";

import {

  Target,

  Sparkles,

  Plus,

  Minus,

  CheckCircle2,

  AlertTriangle,

  Calendar,

  Check,

  ChevronDown,

  ChevronUp,

  X,

  Ban,

  BookOpen,

  ShieldAlert,

  TrendingUp,

  Flame,

} from "lucide-react";

import "../styles/AttendanceSummary.css";



const RISK_THRESHOLD = 75;

const NEAR_RISK_BUFFER = 5;
const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];



const getClassDuration = (startTime, endTime) => {

  if (!startTime || !endTime) return 1;



  const [startHour, startMinute] = startTime.split(":").map(Number);

  const [endHour, endMinute] = endTime.split(":").map(Number);



  const startMinutes = startHour * 60 + startMinute;

  const endMinutes = endHour * 60 + endMinute;



  const duration = (endMinutes - startMinutes) / 60;



  return duration > 0 ? duration : 1;

};



const AttendanceSummary = () => {

  const { user } = useAuth();



  const [summary, setSummary] = useState([]);

  const [loading, setLoading] = useState(true);



  const [overallAttendance, setOverallAttendance] = useState({

    present: 0,

    absent: 0,

    cancelled: 0,

    totalClasses: 0,

    percentage: 0,

  });



  // Stores simulator values separately for each subject

  const [simulator, setSimulator] = useState({});



  // Risk predictor panel open/close

  const [riskPanelOpen, setRiskPanelOpen] = useState(true);



  useEffect(() => {

    if (user) {

      fetchAttendanceSummary();

    }

  }, [user]);



  const fetchAttendanceSummary = async () => {

    try {

      setLoading(true);



      // 1. GET ALL SUBJECTS

      const subjectsSnapshot = await getDocs(

        collection(db, "users", user.uid, "subjects")

      );



      const subjects = [];



      subjectsSnapshot.forEach((subjectDoc) => {

        const subject = subjectDoc.data();



        subjects.push({

          id: subjectDoc.id,
          name: subject.name,
          weeklySlots: subject.weeklySlots || [],
          semesterStartDate: subject.semesterStartDate || null,
        });

      });



      // 2. GET ALL ATTENDANCE RECORDS

      const attendanceSnapshot = await getDocs(

        collection(db, "users", user.uid, "attendance")

      );



      const attendanceRecords = [];



      attendanceSnapshot.forEach((attendanceDoc) => {
        attendanceRecords.push({
          date: attendanceDoc.id,
          data: attendanceDoc.data(),
        });

      });



      // 2.5. GET EXTRA CLASSES AND THEIR DURATIONS

      const extraClassesSnapshot = await getDocs(

        collection(db, "users", user.uid, "extraClasses")

      );



      const extraClassDurations = {};



      extraClassesSnapshot.forEach((extraClassDoc) => {

        const extraClass = extraClassDoc.data();

        const classKey = `extra_${extraClass.subjectId}_${extraClassDoc.id}`;



        extraClassDurations[classKey] = getClassDuration(

          extraClass.startTime,

          extraClass.endTime

        );

      });



      // 3. CALCULATE METRICS PER SUBJECT

      let totalOverallPresent = 0;

      let totalOverallAbsent = 0;

      let totalOverallCancelled = 0;



      const result = subjects.map((subject) => {
        let present = 0;
        let absent = 0;
        let cancelled = 0;
        const regularClassDays = new Map(
          getUniqueWeeklySlots(subject.id, subject.weeklySlots).map((slot) => [
            `${subject.id}_${slot.day}_${slot.startTime}_${slot.endTime}`,
            normalizeWeekday(slot.day),
          ])
        );



        attendanceRecords.forEach(({ date, data }) => {
          Object.entries(data).forEach(([classKey, status]) => {
            const isNormalClass = regularClassDays.has(classKey);
            const isExtraClass = classKey.startsWith(`extra_${subject.id}_`);

            if (!isNormalClass && !isExtraClass) return;
            if (
              isNormalClass &&
              (!isDateOnWeekday(date, regularClassDays.get(classKey)) ||
                !isDateOnOrAfterSemesterStart(date, subject.semesterStartDate))
            ) {
              return;
            }



            let duration = 1;



            // NORMAL CLASS

            if (isNormalClass) {

              const parts = classKey.split("_");



              // Format:

              // subjectId_day_startTime_endTime

              if (parts.length >= 4) {

                const startTime = parts[parts.length - 2];

                const endTime = parts[parts.length - 1];



                duration = getClassDuration(startTime, endTime);

              }

            }



            // EXTRA CLASS

            else if (isExtraClass) {

              duration = extraClassDurations[classKey] || 1;

            }



            if (status === "present") {

              present += duration;

            } else if (status === "absent") {

              absent += duration;

            } else if (status === "cancelled") {

              cancelled += duration;

            }

          });

        });

        totalOverallPresent += present;

        totalOverallAbsent += absent;

        totalOverallCancelled += cancelled;



        // Cancelled classes are excluded from attendance percentage

        const totalClasses = present + absent;



        const percentage =

          totalClasses === 0

            ? 0

            : ((present / totalClasses) * 100).toFixed(2);



        // 75% TARGET CALCULATION

        let classesNeededFor75 = 0;

        let classesCanMiss = 0;



        if (Number(percentage) < RISK_THRESHOLD) {

          // (present + x) / (total + x) >= 0.75

          classesNeededFor75 = Math.max(

            0,

            Math.ceil((0.75 * totalClasses - present) / 0.25)

          );

        } else if (totalClasses > 0) {

          // present / (total + y) >= 0.75

          classesCanMiss = Math.max(

            0,

            Math.floor((present - 0.75 * totalClasses) / 0.75)

          );

        }



        // NEXT WEEK PREDICTION
        // Sum lecture units per slot (1-hr slot = 1 unit, 2-hr slot = 2 units)

        const predictionStart = new Date();
        predictionStart.setHours(0, 0, 0, 0);
        const predictionEnd = new Date(predictionStart);
        predictionEnd.setDate(predictionEnd.getDate() + 6);
        const semesterStart = subject.semesterStartDate
          ? dateKeyToLocalDate(subject.semesterStartDate)
          : null;

        const nextWeekClasses = getUniqueWeeklySlots(
          subject.id,
          subject.weeklySlots
        ).reduce((sum, slot) => {
          const duration = getClassDuration(slot.startTime, slot.endTime);
          if (!subject.semesterStartDate) return sum + duration;
          if (!semesterStart) return sum;

          const weekdayIndex = WEEKDAYS.indexOf(normalizeWeekday(slot.day));
          if (weekdayIndex < 0) return sum;

          const daysUntilClass =
            (weekdayIndex - predictionStart.getDay() + 7) % 7;
          const classDate = new Date(predictionStart);
          classDate.setDate(classDate.getDate() + daysUntilClass);

          return classDate >= semesterStart && classDate <= predictionEnd
            ? sum + duration
            : sum;
        }, 0);



        const nextWeekTotal = totalClasses + nextWeekClasses;

        const nextWeekPresent = present + nextWeekClasses;



        const nextWeekPercentage =

          nextWeekTotal === 0

            ? 0

            : ((nextWeekPresent / nextWeekTotal) * 100).toFixed(2);



        // RISK LEVEL

        const pct = Number(percentage);



        let riskLevel = "safe";



        if (totalClasses > 0) {

          if (pct < RISK_THRESHOLD) {

            riskLevel = "at-risk";

          } else if (pct < RISK_THRESHOLD + NEAR_RISK_BUFFER) {

            riskLevel = "approaching";

          }

        }



        return {

          id: subject.id,

          name: subject.name,

          present,

          absent,

          cancelled,

          totalClasses,

          percentage,

          classesNeededFor75,

          classesCanMiss,

          nextWeekClasses,

          nextWeekPercentage,

          riskLevel,

        };

      });



      // OVERALL METRICS

      const overallTotal = totalOverallPresent + totalOverallAbsent;



      const overallPerc =

        overallTotal === 0

          ? 0

          : ((totalOverallPresent / overallTotal) * 100).toFixed(2);



      setOverallAttendance({

        present: totalOverallPresent,

        absent: totalOverallAbsent,

        cancelled: totalOverallCancelled,

        totalClasses: overallTotal,

        percentage: overallPerc,

      });



      setSummary(result);

    } catch (error) {

      console.error("Error fetching attendance summary:", error);

    } finally {

      setLoading(false);

    }

  };



  const updateSimulator = (subjectId, type, value) => {

    const safeValue = Math.max(0, value);



    setSimulator((prev) => ({

      ...prev,

      [subjectId]: {

        attend:

          type === "attend"

            ? safeValue

            : prev[subjectId]?.attend || 0,



        miss:

          type === "miss"

            ? safeValue

            : prev[subjectId]?.miss || 0,

      },

    }));

  };



  const isOverallSafe = Number(overallAttendance.percentage) >= 75;



  // Subjects that need attention

  const atRiskSubjects = summary.filter(

    (subject) => subject.riskLevel !== "safe"

  );



  return (

    <div className="summary-page">



      {/* HEADER */}

      <div className="summary-header">

        <h1 className="page-title">

          Attendance Analytics &amp; Simulator

        </h1>



        <p className="page-subtitle">

          Comprehensive statistics, 75% goal calculators, and interactive

          what-if projections.

        </p>

      </div>



      {/* OVERALL SUMMARY HERO BANNER */}

      <div className="overall-summary-banner">

        <div className="overall-info">

          <span className="overall-tag">

            Total Academic Standing

          </span>



          <h2>

            Overall Attendance:{" "}

            <strong>{overallAttendance.percentage}%</strong>

          </h2>



          <p>

            {overallAttendance.totalClasses > 0

              ? isOverallSafe

                ? "Excellent work! Your overall attendance is maintaining above the 75% institutional threshold."

                : "Caution: Your overall attendance is below the 75% requirement. Use the simulator below to plan recovery."

              : "No attendance records tracked yet. Start recording your class sessions to view analytics."}

          </p>

        </div>



        <div className="overall-metrics-grid">

          <div className="metric-chip present">

            <span>Attended</span>

            <strong>{overallAttendance.present}</strong>

          </div>



          <div className="metric-chip absent">

            <span>Missed</span>

            <strong>{overallAttendance.absent}</strong>

          </div>



          <div className="metric-chip cancelled">

            <span>Cancelled</span>

            <strong>{overallAttendance.cancelled}</strong>

          </div>



          <div className="metric-chip total">

            <span>Total Logged</span>

            <strong>{overallAttendance.totalClasses}</strong>

          </div>

        </div>

      </div>



      {/* ATTENDANCE RISK PREDICTOR PANEL */}

      {!loading && summary.length > 0 && (

        <div

          className={`risk-predictor-panel ${atRiskSubjects.length === 0 ? "all-safe" : ""

            }`}

        >

          {/* PANEL HEADER */}

          <button

            type="button"

            className="risk-panel-header"

            onClick={() => setRiskPanelOpen((open) => !open)}

            aria-expanded={riskPanelOpen}

          >

            <div className="risk-panel-title-group">

              <div

                className={`risk-panel-icon-wrap ${atRiskSubjects.length === 0 ? "safe" : "danger"

                  }`}

              >

                {atRiskSubjects.length === 0 ? (

                  <CheckCircle2 size={20} />

                ) : (

                  <ShieldAlert size={20} />

                )}

              </div>



              <div>

                <h3 className="risk-panel-title">

                  Attendance Risk Predictor

                </h3>



                <p className="risk-panel-subtitle">

                  {atRiskSubjects.length === 0

                    ? "All subjects are above the 75% threshold — great work!"

                    : `${atRiskSubjects.filter(

                      (subject) => subject.riskLevel === "at-risk"

                    ).length

                    } subject${atRiskSubjects.filter(

                      (subject) => subject.riskLevel === "at-risk"

                    ).length !== 1

                      ? "s"

                      : ""

                    } below 75% · ${atRiskSubjects.filter(

                      (subject) => subject.riskLevel === "approaching"

                    ).length

                    } approaching threshold`}

                </p>

              </div>

            </div>



            <span className="risk-panel-chevron">

              {riskPanelOpen ? (

                <ChevronUp size={18} />

              ) : (

                <ChevronDown size={18} />

              )}

            </span>

          </button>



          {/* EXPANDABLE BODY */}

          {riskPanelOpen && (

            <div className="risk-panel-body">

              {atRiskSubjects.length === 0 ? (

                /* ALL SAFE */

                <div className="risk-all-safe-state">

                  <CheckCircle2

                    size={32}

                    className="risk-safe-icon"

                  />



                  <div>

                    <p className="risk-safe-title">

                      You&apos;re on track!

                    </p>



                    <p className="risk-safe-desc">

                      Every subject is comfortably above 75%.

                      Keep attending regularly to maintain your

                      standing.

                    </p>

                  </div>

                </div>

              ) : (

                <>

                  {/* INTRO */}

                  <p className="risk-intro-text">

                    Subjects below <strong>75%</strong> or within{" "}

                    <strong>{NEAR_RISK_BUFFER}%</strong> of the

                    threshold are flagged below. Cancelled classes

                    are excluded from all calculations.

                  </p>



                  {/* RISK CARDS */}

                  <div className="risk-cards-grid">

                    {atRiskSubjects.map((subject) => {

                      const pct = Number(subject.percentage);

                      const nextPct = Number(

                        subject.nextWeekPercentage

                      );



                      const isAtRisk =

                        subject.riskLevel === "at-risk";



                      const nextWeekImproves =

                        nextPct >= RISK_THRESHOLD &&

                        pct < RISK_THRESHOLD;



                      return (

                        <div

                          className={`risk-card ${subject.riskLevel}`}

                          key={subject.id}

                        >

                          {/* CARD TOP */}

                          <div className="risk-card-top">

                            <div className="risk-card-name-group">

                              <span

                                className={`risk-level-badge ${subject.riskLevel}`}

                              >

                                {isAtRisk ? (

                                  <>

                                    <Flame size={11} />

                                    At Risk

                                  </>

                                ) : (

                                  <>

                                    <AlertTriangle size={11} />

                                    Approaching

                                  </>

                                )}

                              </span>



                              <h4 className="risk-subject-name">

                                {subject.name}

                              </h4>

                            </div>



                            <div className="risk-pct-display">

                              <span

                                className={`risk-pct-value ${isAtRisk

                                  ? "danger"

                                  : "warning"

                                  }`}

                              >

                                {subject.percentage}%

                              </span>



                              <span className="risk-pct-label">

                                current

                              </span>

                            </div>

                          </div>



                          {/* PROGRESS BAR */}

                          <div className="risk-progress-track">

                            <div

                              className={`risk-progress-fill ${isAtRisk

                                ? "danger"

                                : "warning"

                                }`}

                              style={{

                                width: `${Math.min(

                                  pct,

                                  100

                                )}%`,

                              }}

                            />



                            <div

                              className="risk-target-marker"

                              style={{ left: "75%" }}

                            >

                              <span className="risk-marker-label">

                                75%

                              </span>

                            </div>

                          </div>



                          {/* INFO ROWS */}

                          <div className="risk-info-rows">



                            {/* ROW 1 */}

                            <div

                              className={`risk-info-row ${isAtRisk

                                ? "danger-row"

                                : "warning-row"

                                }`}

                            >

                              <div className="risk-info-icon">

                                {isAtRisk ? (

                                  <TrendingUp size={14} />

                                ) : (

                                  <CheckCircle2 size={14} />

                                )}

                              </div>



                              <div className="risk-info-content">

                                {isAtRisk ? (

                                  <>

                                    <span className="risk-info-label">

                                      Classes needed to reach 75%

                                    </span>



                                    <strong className="risk-info-value danger">

                                      {subject.classesNeededFor75 ===

                                        0

                                        ? "Already at 75% — keep it up!"

                                        : `Attend ${subject.classesNeededFor75

                                        } consecutive class${subject.classesNeededFor75 !==

                                          1

                                          ? "es"

                                          : ""

                                        }`}

                                    </strong>

                                  </>

                                ) : (

                                  <>

                                    <span className="risk-info-label">

                                      Classes you can safely miss

                                    </span>



                                    <strong className="risk-info-value warning">

                                      {subject.classesCanMiss} more

                                      class

                                      {subject.classesCanMiss !==

                                        1

                                        ? "es"

                                        : ""}{" "}

                                      before dropping below 75%

                                    </strong>

                                  </>

                                )}

                              </div>

                            </div>



                            {/* ROW 2 */}

                            <div className="risk-info-row neutral-row">

                              <div className="risk-info-icon">

                                <Calendar size={14} />

                              </div>



                              <div className="risk-info-content">

                                <span className="risk-info-label">

                                  Next week (

                                  {subject.nextWeekClasses}{" "}

                                  class

                                  {subject.nextWeekClasses !== 1

                                    ? "es"

                                    : ""}{" "}

                                  scheduled)

                                </span>



                                <div className="risk-next-week-row">

                                  <strong

                                    className={`risk-info-value ${nextPct >= RISK_THRESHOLD

                                      ? "safe"

                                      : "danger"

                                      }`}

                                  >

                                    {subject.nextWeekClasses === 0

                                      ? "No classes scheduled"

                                      : `${subject.nextWeekPercentage}% if fully attended`}

                                  </strong>



                                  {subject.nextWeekClasses > 0 && (

                                    <span

                                      className={`risk-next-tag ${nextPct >= RISK_THRESHOLD

                                        ? "safe"

                                        : "danger"

                                        }`}

                                    >

                                      {nextPct >= RISK_THRESHOLD

                                        ? nextWeekImproves

                                          ? "✓ Recovers to 75%"

                                          : "✓ Stays above 75%"

                                        : "Still below 75%"}

                                    </span>

                                  )}

                                </div>

                              </div>

                            </div>



                            {/* ROW 3 */}

                            <div className="risk-stats-row">

                              <div className="risk-stat">

                                <Check

                                  size={12}

                                  className="risk-stat-icon present"

                                />

                                <span>

                                  {subject.present} present

                                </span>

                              </div>



                              <div className="risk-stat">

                                <X

                                  size={12}

                                  className="risk-stat-icon absent"

                                />

                                <span>

                                  {subject.absent} absent

                                </span>

                              </div>



                              <div className="risk-stat">

                                <Ban

                                  size={12}

                                  className="risk-stat-icon cancelled"

                                />

                                <span>

                                  {subject.cancelled} cancelled

                                </span>

                              </div>

                            </div>

                          </div>

                        </div>

                      );

                    })}

                  </div>

                </>

              )}

            </div>

          )}

        </div>

      )}



      {/* SUBJECTS CARDS GRID */}

      {loading ? (

        <div className="summary-loading">

          <span className="spinner spinner-primary"></span>

          <p>

            Loading course statistics and simulator...

          </p>

        </div>

      ) : summary.length === 0 ? (

        <div className="empty-summary-card">

          <BookOpen

            size={40}

            className="text-slate-400 mb-2"

          />



          <h3>No Subjects Enrolled</h3>



          <p>

            Configure your subjects in the Subjects tab to track

            analytics and targets.

          </p>

        </div>

      ) : (

        <div className="summary-grid">

          {summary.map((subject) => {

            const currentSim = simulator[subject.id] || {

              attend: 0,

              miss: 0,

            };



            const attend = currentSim.attend;

            const miss = currentSim.miss;



            const simTotal =

              subject.totalClasses + attend + miss;



            const simPresent = subject.present + attend;



            const simPercentage =

              simTotal === 0

                ? 0

                : ((simPresent / simTotal) * 100).toFixed(2);



            const isCurrentGood =

              Number(subject.percentage) >= 75;



            const isSimGood =

              Number(simPercentage) >= 75;



            return (

              <div

                className="summary-card"

                key={subject.id}

              >

                {/* CARD HEADER */}

                <div className="summary-card-header">

                  <div>

                    <h2>{subject.name}</h2>



                    <span className="classes-total-text">

                      {subject.totalClasses} classes conducted

                    </span>

                  </div>



                  <span

                    className={`percentage-badge ${isCurrentGood ? "good" : "low"

                      }`}

                  >

                    {subject.percentage}%

                  </span>

                </div>



                {/* PROGRESS */}

                <div className="summary-progress-wrapper">

                  <div className="summary-progress-track">

                    <div

                      className={`summary-progress-fill ${isCurrentGood ? "good" : "low"

                        }`}

                      style={{

                        width: `${Math.min(

                          Number(subject.percentage),

                          100

                        )}%`,

                      }}

                    />



                    <div

                      className="target-marker"

                      style={{ left: "75%" }}

                    >

                      <span className="marker-label">

                        75% Target

                      </span>

                    </div>

                  </div>

                </div>



                {/* STATS */}

                <div className="summary-stats-bar">

                  <div className="sub-stat present">

                    <span>Present</span>

                    <strong>{subject.present}</strong>

                  </div>



                  <div className="sub-stat absent">

                    <span>Absent</span>

                    <strong>{subject.absent}</strong>

                  </div>



                  <div className="sub-stat cancelled">

                    <span>Cancelled</span>

                    <strong>{subject.cancelled}</strong>

                  </div>



                  <div className="sub-stat total">

                    <span>Total</span>

                    <strong>{subject.totalClasses}</strong>

                  </div>

                </div>



                {/* 75% TARGET ADVISOR */}

                <div

                  className={`feature-box target-box ${isCurrentGood ? "safe" : "danger"

                    }`}

                >

                  <div className="feature-header">

                    <Target size={16} />

                    <h4>75% Attendance Target</h4>

                  </div>



                  {subject.totalClasses === 0 ? (

                    <p>

                      Start marking attendance to compute your

                      required targets.

                    </p>

                  ) : isCurrentGood ? (

                    <p>

                      🎉 Above target! You can safely miss{" "}

                      <strong>

                        {subject.classesCanMiss}

                      </strong>{" "}

                      more class

                      {subject.classesCanMiss !== 1

                        ? "es"

                        : ""}{" "}

                      while staying above 75%.

                    </p>

                  ) : (

                    <p>

                      ⚠️ You need to attend{" "}

                      <strong>

                        {subject.classesNeededFor75}

                      </strong>{" "}

                      more consecutive class

                      {subject.classesNeededFor75 !== 1

                        ? "es"

                        : ""}{" "}

                      to reach 75%.

                    </p>

                  )}

                </div>



                {/* NEXT WEEK PREDICTION */}

                <div className="feature-box prediction-box">

                  <div className="feature-header">

                    <Calendar size={16} />

                    <h4>Next Week Prediction</h4>

                  </div>



                  <p>

                    If you attend all{" "}

                    <strong>

                      {subject.nextWeekClasses}

                    </strong>{" "}

                    scheduled classes next week:

                  </p>



                  <div className="prediction-result-row">

                    <span>Projected:</span>



                    <strong

                      className={`prediction-val ${Number(

                        subject.nextWeekPercentage

                      ) >= 75

                        ? "good"

                        : "low"

                        }`}

                    >

                      {subject.nextWeekPercentage}%

                    </strong>

                  </div>

                </div>



                {/* ATTENDANCE SIMULATOR */}

                <div className="feature-box simulator-box">

                  <div className="feature-header">

                    <Sparkles size={16} />

                    <h4>Attendance Simulator</h4>

                  </div>



                  <p className="simulator-subtitle">

                    Test how future attendance affects your final

                    percentage.

                  </p>



                  <div className="simulator-controls-row">



                    {/* ATTEND */}

                    <div className="stepper-item">

                      <span className="stepper-label">

                        Attend (+)

                      </span>



                      <div className="stepper-controls">

                        <button

                          type="button"

                          className="stepper-btn"

                          onClick={() =>

                            updateSimulator(

                              subject.id,

                              "attend",

                              attend - 1

                            )

                          }

                          disabled={attend === 0}

                        >

                          <Minus size={14} />

                        </button>



                        <span className="stepper-count">

                          {attend}

                        </span>



                        <button

                          type="button"

                          className="stepper-btn"

                          onClick={() =>

                            updateSimulator(

                              subject.id,

                              "attend",

                              attend + 1

                            )

                          }

                        >

                          <Plus size={14} />

                        </button>

                      </div>

                    </div>



                    {/* MISS */}

                    <div className="stepper-item">

                      <span className="stepper-label">

                        Miss (-)

                      </span>



                      <div className="stepper-controls">

                        <button

                          type="button"

                          className="stepper-btn"

                          onClick={() =>

                            updateSimulator(

                              subject.id,

                              "miss",

                              miss - 1

                            )

                          }

                          disabled={miss === 0}

                        >

                          <Minus size={14} />

                        </button>



                        <span className="stepper-count">

                          {miss}

                        </span>



                        <button

                          type="button"

                          className="stepper-btn"

                          onClick={() =>

                            updateSimulator(

                              subject.id,

                              "miss",

                              miss + 1

                            )

                          }

                        >

                          <Plus size={14} />

                        </button>

                      </div>

                    </div>

                  </div>



                  {/* SIMULATED RESULT */}

                  {(attend > 0 || miss > 0) && (

                    <div className="simulated-result-card">

                      <div className="sim-details">

                        <span>Simulated Ratio</span>



                        <strong

                          className={

                            isSimGood ? "good" : "low"

                          }

                        >

                          {simPercentage}%

                        </strong>

                      </div>



                      <span

                        className={`sim-tag ${isSimGood ? "safe" : "danger"

                          }`}

                      >

                        {isSimGood

                          ? ">= 75% Safe"

                          : "< 75% Risk"}

                      </span>

                    </div>

                  )}

                </div>

              </div>

            );

          })}

        </div>

      )}

    </div>

  );

};



export default AttendanceSummary;