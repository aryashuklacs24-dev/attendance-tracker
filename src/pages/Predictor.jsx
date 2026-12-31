import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  Ban,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Flame,
  Minus,
  Plus,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Target,
  TrendingUp,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { fetchSubjectAttendanceStats } from "../firebase/attendanceSync";
import {
  calculateAttendanceMetrics,
  NEAR_RISK_BUFFER,
  RISK_THRESHOLD,
} from "../utils/attendance";
import "../styles/AttendanceSummary.css";

function Predictor() {
  const { user } = useAuth();
  const [targetPercentage, setTargetPercentage] = useState(RISK_THRESHOLD);
  const [summary, setSummary] = useState([]);
  const [overall, setOverall] = useState({
    present: 0,
    absent: 0,
    cancelled: 0,
    totalClasses: 0,
    percentage: "0.00",
    classesNeeded: 0,
    classesCanMiss: 0,
    riskLevel: "safe",
  });
  const [loading, setLoading] = useState(true);
  const [riskPanelOpen, setRiskPanelOpen] = useState(true);
  const [simulator, setSimulator] = useState({});

  useEffect(() => {
    if (!user) return;
    let active = true;

    const loadPredictorData = async () => {
      try {
        setLoading(true);
        const data = await fetchSubjectAttendanceStats(
          user.uid,
          RISK_THRESHOLD
        );
        if (!active) return;
        setSummary(data.subjects);
        setOverall(data.overall);
      } catch (error) {
        console.error("Error loading predictor data:", error);
      } finally {
        if (active) setLoading(false);
      }
    };

    loadPredictorData();
    return () => {
      active = false;
    };
  }, [user]);

  const evaluatedSubjects = useMemo(() => {
    return summary.map((subject) => {
      const metrics = calculateAttendanceMetrics({
        present: subject.present,
        absent: subject.absent,
        targetPercentage,
      });
      const nextWeekTotal = metrics.totalClasses + subject.nextWeekClasses;
      const nextWeekPresent = subject.present + subject.nextWeekClasses;
      const nextWeekPercentage =
        nextWeekTotal === 0
          ? "0.00"
          : ((nextWeekPresent / nextWeekTotal) * 100).toFixed(2);

      return {
        ...subject,
        ...metrics,
        nextWeekPercentage,
      };
    });
  }, [summary, targetPercentage]);

  const evaluatedOverall = useMemo(() => {
    const metrics = calculateAttendanceMetrics({
      present: overall.present,
      absent: overall.absent,
      targetPercentage,
    });
    return {
      ...overall,
      ...metrics,
    };
  }, [overall, targetPercentage]);

  const atRiskSubjects = evaluatedSubjects.filter(
    (subject) => subject.riskLevel !== "safe"
  );
  const belowTargetCount = atRiskSubjects.filter(
    (subject) => subject.riskLevel === "at-risk"
  ).length;
  const approachingCount = atRiskSubjects.filter(
    (subject) => subject.riskLevel === "approaching"
  ).length;

  const updateSimulator = (subjectId, type, value) => {
    const safeValue = Math.max(0, value);
    setSimulator((prev) => ({
      ...prev,
      [subjectId]: {
        attend: type === "attend" ? safeValue : prev[subjectId]?.attend || 0,
        miss: type === "miss" ? safeValue : prev[subjectId]?.miss || 0,
      },
    }));
  };

  const resetSimulator = (subjectId) => {
    setSimulator((prev) => ({
      ...prev,
      [subjectId]: { attend: 0, miss: 0 },
    }));
  };

  const isOverallSafe = Number(evaluatedOverall.percentage) >= targetPercentage;

  return (
    <div className="summary-page">
      {/* HEADER */}
      <div className="summary-header">
        <h1 className="page-title">Attendance Predictor &amp; Simulator</h1>
        <p className="page-subtitle">
          Duration-weighted risk analysis (1 hr = 1 lecture), recovery targets,
          next-week projections, and interactive what-if simulation.
        </p>
      </div>

      {/* OVERALL STANDING & TARGET CONTROL */}
      <div className="overall-summary-banner">
        <div className="overall-info">
          <span className="overall-tag">Target Threshold: {targetPercentage}%</span>
          <h2>
            Overall Standing:{" "}
            <strong>{evaluatedOverall.percentage}%</strong>
          </h2>
          <p>
            {evaluatedOverall.totalClasses === 0
              ? "No attendance records tracked yet. Start recording classes to generate predictions."
              : isOverallSafe
                ? `Above target! You can miss ${evaluatedOverall.classesCanMiss} more lecture${evaluatedOverall.classesCanMiss !== 1 ? "s" : ""} overall and stay at or above ${targetPercentage}%.`
                : Number.isFinite(evaluatedOverall.classesNeeded)
                  ? `Attend ${evaluatedOverall.classesNeeded} consecutive lecture${evaluatedOverall.classesNeeded !== 1 ? "s" : ""} overall to reach ${targetPercentage}%.`
                  : "100% attendance can no longer be reached after an absence."}
          </p>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "12px",
              marginTop: "14px",
              flexWrap: "wrap",
            }}
          >
            <label
              htmlFor="target-threshold-range"
              style={{ fontSize: "13px", fontWeight: 600 }}
            >
              Goal: {targetPercentage}%
            </label>
            <input
              id="target-threshold-range"
              type="range"
              min="50"
              max="95"
              step="5"
              value={targetPercentage}
              onChange={(event) => setTargetPercentage(Number(event.target.value))}
              style={{ cursor: "pointer" }}
            />
            <Link
              to="/attendance-summary"
              style={{
                fontSize: "13px",
                fontWeight: 600,
                color: "inherit",
                textDecoration: "underline",
              }}
            >
              View full analytics
            </Link>
          </div>
        </div>

        <div className="overall-metrics-grid">
          <div className="metric-chip present">
            <span>Attended</span>
            <strong>{evaluatedOverall.present}</strong>
          </div>
          <div className="metric-chip absent">
            <span>Missed</span>
            <strong>{evaluatedOverall.absent}</strong>
          </div>
          <div className="metric-chip cancelled">
            <span>Cancelled</span>
            <strong>{evaluatedOverall.cancelled}</strong>
          </div>
          <div className="metric-chip total">
            <span>Total Lectures</span>
            <strong>{evaluatedOverall.totalClasses}</strong>
          </div>
        </div>
      </div>

      {/* RISK PREDICTOR PANEL */}
      {!loading && evaluatedSubjects.length > 0 && (
        <div
          className={`risk-predictor-panel ${
            atRiskSubjects.length === 0 ? "all-safe" : ""
          }`}
        >
          <button
            type="button"
            className="risk-panel-header"
            onClick={() => setRiskPanelOpen((open) => !open)}
            aria-expanded={riskPanelOpen}
          >
            <div className="risk-panel-title-group">
              <div
                className={`risk-panel-icon-wrap ${
                  atRiskSubjects.length === 0 ? "safe" : "danger"
                }`}
              >
                {atRiskSubjects.length === 0 ? (
                  <CheckCircle2 size={20} />
                ) : (
                  <ShieldAlert size={20} />
                )}
              </div>
              <div>
                <h3 className="risk-panel-title">Attendance Risk Predictor</h3>
                <p className="risk-panel-subtitle">
                  {atRiskSubjects.length === 0
                    ? `All subjects are safely above the ${targetPercentage}% threshold.`
                    : `${belowTargetCount} subject${belowTargetCount !== 1 ? "s" : ""} below ${targetPercentage}% · ${approachingCount} approaching threshold`}
                </p>
              </div>
            </div>
            <span className="risk-panel-chevron">
              {riskPanelOpen ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
            </span>
          </button>

          {riskPanelOpen && (
            <div className="risk-panel-body">
              {atRiskSubjects.length === 0 ? (
                <div className="risk-all-safe-state">
                  <CheckCircle2 size={32} className="risk-safe-icon" />
                  <div>
                    <p className="risk-safe-title">You&apos;re on track!</p>
                    <p className="risk-safe-desc">
                      Every subject is comfortably above {targetPercentage}%. Keep
                      attending regularly to maintain your standing.
                    </p>
                  </div>
                </div>
              ) : (
                <>
                  <p className="risk-intro-text">
                    Subjects below <strong>{targetPercentage}%</strong> or within{" "}
                    <strong>{NEAR_RISK_BUFFER}%</strong> of the threshold are
                    flagged below. Cancelled and leave entries are excluded from
                    attendance ratios.
                  </p>
                  <div className="risk-cards-grid">
                    {atRiskSubjects.map((subject) => {
                      const pct = Number(subject.percentage);
                      const nextPct = Number(subject.nextWeekPercentage);
                      const isAtRisk = subject.riskLevel === "at-risk";
                      const nextWeekRecovers =
                        nextPct >= targetPercentage && pct < targetPercentage;

                      return (
                        <div
                          className={`risk-card ${subject.riskLevel}`}
                          key={subject.id}
                        >
                          <div className="risk-card-top">
                            <div className="risk-card-name-group">
                              <span
                                className={`risk-level-badge ${subject.riskLevel}`}
                              >
                                {isAtRisk ? (
                                  <>
                                    <Flame size={11} /> At Risk
                                  </>
                                ) : (
                                  <>
                                    <AlertTriangle size={11} /> Approaching
                                  </>
                                )}
                              </span>
                              <h4 className="risk-subject-name">{subject.name}</h4>
                            </div>
                            <div className="risk-pct-display">
                              <span
                                className={`risk-pct-value ${
                                  isAtRisk ? "danger" : "warning"
                                }`}
                              >
                                {subject.percentage}%
                              </span>
                              <span className="risk-pct-label">current</span>
                            </div>
                          </div>

                          <div className="risk-progress-track">
                            <div
                              className={`risk-progress-fill ${
                                isAtRisk ? "danger" : "warning"
                              }`}
                              style={{ width: `${Math.min(pct, 100)}%` }}
                            />
                            <div
                              className="risk-target-marker"
                              style={{ left: `${targetPercentage}%` }}
                            >
                              <span className="risk-marker-label">
                                {targetPercentage}%
                              </span>
                            </div>
                          </div>

                          <div className="risk-info-rows">
                            <div
                              className={`risk-info-row ${
                                isAtRisk ? "danger-row" : "warning-row"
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
                                      Lectures needed to reach {targetPercentage}%
                                    </span>
                                    <strong className="risk-info-value danger">
                                      {subject.classesNeeded === 0
                                        ? `Already at ${targetPercentage}%`
                                        : `Attend ${subject.classesNeeded} consecutive lecture${subject.classesNeeded !== 1 ? "s" : ""}`}
                                    </strong>
                                  </>
                                ) : (
                                  <>
                                    <span className="risk-info-label">
                                      Lectures you can safely miss
                                    </span>
                                    <strong className="risk-info-value warning">
                                      {subject.classesCanMiss} more lecture
                                      {subject.classesCanMiss !== 1 ? "s" : ""}{" "}
                                      before dropping below {targetPercentage}%
                                    </strong>
                                  </>
                                )}
                              </div>
                            </div>

                            <div className="risk-info-row neutral-row">
                              <div className="risk-info-icon">
                                <Calendar size={14} />
                              </div>
                              <div className="risk-info-content">
                                <span className="risk-info-label">
                                  Next week ({subject.nextWeekClasses} lecture
                                  {subject.nextWeekClasses !== 1 ? "s" : ""}{" "}
                                  scheduled)
                                </span>
                                <div className="risk-next-week-row">
                                  <strong
                                    className={`risk-info-value ${
                                      nextPct >= targetPercentage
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
                                      className={`risk-next-tag ${
                                        nextPct >= targetPercentage
                                          ? "safe"
                                          : "danger"
                                      }`}
                                    >
                                      {nextPct >= targetPercentage
                                        ? nextWeekRecovers
                                          ? `✓ Recovers to ${targetPercentage}%`
                                          : `✓ Stays above ${targetPercentage}%`
                                        : `Still below ${targetPercentage}%`}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="risk-stats-row">
                              <div className="risk-stat">
                                <Check
                                  size={12}
                                  className="risk-stat-icon present"
                                />
                                <span>{subject.present} present</span>
                              </div>
                              <div className="risk-stat">
                                <X size={12} className="risk-stat-icon absent" />
                                <span>{subject.absent} absent</span>
                              </div>
                              <div className="risk-stat">
                                <Ban
                                  size={12}
                                  className="risk-stat-icon cancelled"
                                />
                                <span>{subject.cancelled} cancelled</span>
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

      {/* PER-SUBJECT SIMULATOR */}
      {loading ? (
        <div className="summary-loading">
          <span className="spinner spinner-primary"></span>
          <p>Loading predictions and simulator...</p>
        </div>
      ) : evaluatedSubjects.length === 0 ? (
        <div className="empty-summary-card">
          <BookOpen size={40} className="text-slate-400 mb-2" />
          <h3>No Subjects Enrolled</h3>
          <p>
            Configure your subjects in the Subjects tab to generate attendance
            predictions.
          </p>
        </div>
      ) : (
        <div className="summary-grid">
          {evaluatedSubjects.map((subject) => {
            const currentSim = simulator[subject.id] || { attend: 0, miss: 0 };
            const { attend, miss } = currentSim;
            const simTotal = subject.totalClasses + attend + miss;
            const simPresent = subject.present + attend;
            const simPercentage =
              simTotal === 0
                ? "0.00"
                : ((simPresent / simTotal) * 100).toFixed(2);
            const isCurrentGood = Number(subject.percentage) >= targetPercentage;
            const isSimGood = Number(simPercentage) >= targetPercentage;

            return (
              <div className="summary-card" key={subject.id}>
                <div className="summary-card-header">
                  <div>
                    <h2>{subject.name}</h2>
                    <span className="classes-total-text">
                      {subject.present} / {subject.totalClasses} lectures attended
                    </span>
                  </div>
                  <span
                    className={`percentage-badge ${isCurrentGood ? "good" : "low"}`}
                  >
                    {subject.percentage}%
                  </span>
                </div>

                <div className="summary-progress-wrapper">
                  <div className="summary-progress-track">
                    <div
                      className={`summary-progress-fill ${
                        isCurrentGood ? "good" : "low"
                      }`}
                      style={{
                        width: `${Math.min(Number(subject.percentage), 100)}%`,
                      }}
                    />
                    <div
                      className="target-marker"
                      style={{ left: `${targetPercentage}%` }}
                    >
                      <span className="marker-label">{targetPercentage}%</span>
                    </div>
                  </div>
                </div>

                <div className="feature-box target-box">
                  <div className="feature-header">
                    <Target size={16} />
                    <h4>{targetPercentage}% Target</h4>
                  </div>
                  {subject.totalClasses === 0 ? (
                    <p>Start marking attendance to compute required targets.</p>
                  ) : isCurrentGood ? (
                    <p>
                      Above target! You can safely miss{" "}
                      <strong>{subject.classesCanMiss}</strong> more lecture
                      {subject.classesCanMiss !== 1 ? "s" : ""} while staying at
                      or above {targetPercentage}%.
                    </p>
                  ) : (
                    <p>
                      You need to attend{" "}
                      <strong>{subject.classesNeeded}</strong> more consecutive
                      lecture{subject.classesNeeded !== 1 ? "s" : ""} to reach{" "}
                      {targetPercentage}%.
                    </p>
                  )}
                </div>

                <div className="feature-box prediction-box">
                  <div className="feature-header">
                    <Calendar size={16} />
                    <h4>Next Week Projection</h4>
                  </div>
                  <p>
                    If you attend all{" "}
                    <strong>{subject.nextWeekClasses}</strong> scheduled lecture
                    {subject.nextWeekClasses !== 1 ? "s" : ""} next week:
                  </p>
                  <div className="prediction-result-row">
                    <span>Projected:</span>
                    <strong
                      className={`prediction-val ${
                        Number(subject.nextWeekPercentage) >= targetPercentage
                          ? "good"
                          : "low"
                      }`}
                    >
                      {subject.nextWeekPercentage}%
                    </strong>
                  </div>
                </div>

                <div className="feature-box simulator-box">
                  <div
                    className="feature-header"
                    style={{ justifyContent: "space-between", width: "100%" }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <Sparkles size={16} />
                      <h4>What-If Simulator</h4>
                    </div>
                    <div style={{ display: "flex", gap: "6px" }}>
                      {subject.nextWeekClasses > 0 && (
                        <button
                          type="button"
                          className="stepper-btn"
                          style={{
                            width: "auto",
                            padding: "0 8px",
                            fontSize: "11px",
                            fontWeight: 600,
                          }}
                          onClick={() =>
                            updateSimulator(
                              subject.id,
                              "attend",
                              attend + subject.nextWeekClasses
                            )
                          }
                          title="Add next week's scheduled lectures as attended"
                        >
                          +{subject.nextWeekClasses} wk
                        </button>
                      )}
                      {(attend > 0 || miss > 0) && (
                        <button
                          type="button"
                          className="stepper-btn"
                          onClick={() => resetSimulator(subject.id)}
                          title="Reset simulator"
                        >
                          <RotateCcw size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="simulator-subtitle">
                    Test how attending or missing upcoming lectures changes your
                    percentage.
                  </p>

                  <div className="simulator-controls-row">
                    <div className="stepper-item">
                      <span className="stepper-label">Attend (+)</span>
                      <div className="stepper-controls">
                        <button
                          type="button"
                          className="stepper-btn"
                          onClick={() =>
                            updateSimulator(subject.id, "attend", attend - 1)
                          }
                          disabled={attend === 0}
                        >
                          <Minus size={14} />
                        </button>
                        <span className="stepper-count">{attend}</span>
                        <button
                          type="button"
                          className="stepper-btn"
                          onClick={() =>
                            updateSimulator(subject.id, "attend", attend + 1)
                          }
                        >
                          <Plus size={14} />
                        </button>
                      </div>
                    </div>

                    <div className="stepper-item">
                      <span className="stepper-label">Miss (-)</span>
                      <div className="stepper-controls">
                        <button
                          type="button"
                          className="stepper-btn"
                          onClick={() =>
                            updateSimulator(subject.id, "miss", miss - 1)
                          }
                          disabled={miss === 0}
                        >
                          <Minus size={14} />
                        </button>
                        <span className="stepper-count">{miss}</span>
                        <button
                          type="button"
                          className="stepper-btn"
                          onClick={() =>
                            updateSimulator(subject.id, "miss", miss + 1)
                          }
                        >
                          <Plus size={14} />
                        </button>
                      </div>
                    </div>
                  </div>

                  {(attend > 0 || miss > 0) && (
                    <div className="simulated-result-card">
                      <div className="sim-details">
                        <span>Simulated Ratio</span>
                        <strong className={isSimGood ? "good" : "low"}>
                          {simPercentage}%
                        </strong>
                      </div>
                      <span
                        className={`sim-tag ${isSimGood ? "safe" : "danger"}`}
                      >
                        {isSimGood
                          ? `>= ${targetPercentage}% Safe`
                          : `< ${targetPercentage}% Risk`}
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
}

export default Predictor;
