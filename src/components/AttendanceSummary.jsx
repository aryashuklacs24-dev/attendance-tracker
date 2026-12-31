import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  BookOpen,
  Check,
  CheckCircle2,
  Sparkles,
  Target,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { fetchSubjectAttendanceStats } from "../firebase/attendanceSync";
import { RISK_THRESHOLD } from "../utils/attendance";
import "../styles/AttendanceSummary.css";

const AttendanceSummary = () => {
  const { user } = useAuth();

  const [summary, setSummary] = useState([]);
  const [loading, setLoading] = useState(true);
  const [overallAttendance, setOverallAttendance] = useState({
    present: 0,
    absent: 0,
    cancelled: 0,
    leave: 0,
    totalClasses: 0,
    percentage: "0.00",
  });

  useEffect(() => {
    if (!user) return;
    let active = true;

    const loadSummary = async () => {
      try {
        setLoading(true);
        const data = await fetchSubjectAttendanceStats(
          user.uid,
          RISK_THRESHOLD
        );
        if (!active) return;
        setSummary(data.subjects);
        setOverallAttendance(data.overall);
      } catch (error) {
        console.error("Error fetching attendance summary:", error);
      } finally {
        if (active) setLoading(false);
      }
    };

    loadSummary();
    return () => {
      active = false;
    };
  }, [user]);

  const isOverallSafe = Number(overallAttendance.percentage) >= RISK_THRESHOLD;
  const atRiskCount = summary.filter(
    (subject) => subject.riskLevel !== "safe"
  ).length;

  return (
    <div className="summary-page">
      {/* HEADER */}
      <div className="summary-header">
        <h1 className="page-title">Attendance Analytics</h1>
        <p className="page-subtitle">
          Duration-weighted statistics across all subjects (1 hr = 1 lecture).
        </p>
      </div>

      {/* OVERALL SUMMARY HERO BANNER */}
      <div className="overall-summary-banner">
        <div className="overall-info">
          <span className="overall-tag">Total Academic Standing</span>
          <h2>
            Overall Attendance:{" "}
            <strong>{overallAttendance.percentage}%</strong>
          </h2>
          <p>
            {overallAttendance.totalClasses > 0
              ? isOverallSafe
                ? "Excellent work! Your overall attendance is above the 75% threshold."
                : "Caution: Your overall attendance is below 75%. Open the Predictor to plan your recovery."
              : "No attendance records tracked yet. Start recording your class sessions to view analytics."}
          </p>
          <div style={{ marginTop: "14px" }}>
            <Link
              to="/predictor"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                padding: "9px 14px",
                borderRadius: "10px",
                background: "rgba(255, 255, 255, 0.16)",
                color: "inherit",
                fontSize: "13px",
                fontWeight: 600,
                textDecoration: "none",
              }}
            >
              <Sparkles size={15} />
              <span>
                {atRiskCount > 0
                  ? `Open Predictor (${atRiskCount} subject${atRiskCount !== 1 ? "s" : ""} flagged)`
                  : "Open Predictor & Simulator"}
              </span>
              <ArrowRight size={14} />
            </Link>
          </div>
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
            <span>Total Lectures</span>
            <strong>{overallAttendance.totalClasses}</strong>
          </div>
        </div>
      </div>

      {/* SUBJECT CARDS GRID */}
      {loading ? (
        <div className="summary-loading">
          <span className="spinner spinner-primary"></span>
          <p>Loading course statistics...</p>
        </div>
      ) : summary.length === 0 ? (
        <div className="empty-summary-card">
          <BookOpen size={40} className="text-slate-400 mb-2" />
          <h3>No Subjects Enrolled</h3>
          <p>
            Configure your subjects in the Subjects tab to track analytics and
            targets.
          </p>
        </div>
      ) : (
        <div className="summary-grid">
          {summary.map((subject) => {
            const isCurrentGood = Number(subject.percentage) >= RISK_THRESHOLD;

            return (
              <div className="summary-card" key={subject.id}>
                {/* CARD HEADER */}
                <div className="summary-card-header">
                  <div>
                    <h2>{subject.name}</h2>
                    <span className="classes-total-text">
                      {subject.totalClasses} lecture
                      {subject.totalClasses !== 1 ? "s" : ""} conducted
                    </span>
                  </div>
                  <span
                    className={`percentage-badge ${isCurrentGood ? "good" : "low"}`}
                  >
                    {subject.percentage}%
                  </span>
                </div>

                {/* PROGRESS */}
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
                    <div className="target-marker" style={{ left: "75%" }}>
                      <span className="marker-label">75% Target</span>
                    </div>
                  </div>
                </div>

                {/* STATS */}
                <div className="risk-stats-row">
                  <div className="risk-stat">
                    <Check size={12} className="risk-stat-icon present" />
                    <span>{subject.present} present</span>
                  </div>
                  <div className="risk-stat">
                    <X size={12} className="risk-stat-icon absent" />
                    <span>{subject.absent} absent</span>
                  </div>
                  <div className="risk-stat">
                    <Ban size={12} className="risk-stat-icon cancelled" />
                    <span>{subject.cancelled} cancelled</span>
                  </div>
                </div>

                {/* TARGET SUMMARY */}
                <div className="feature-box target-box">
                  <div className="feature-header">
                    {isCurrentGood ? (
                      <CheckCircle2 size={16} />
                    ) : (
                      <AlertTriangle size={16} />
                    )}
                    <h4>75% Target</h4>
                  </div>
                  {subject.totalClasses === 0 ? (
                    <p>Start marking attendance to compute required targets.</p>
                  ) : isCurrentGood ? (
                    <p>
                      Above target! You can safely miss{" "}
                      <strong>{subject.classesCanMiss}</strong> more lecture
                      {subject.classesCanMiss !== 1 ? "s" : ""} while staying at
                      or above 75%.
                    </p>
                  ) : (
                    <p>
                      Attend{" "}
                      <strong>{subject.classesNeeded}</strong> more consecutive
                      lecture{subject.classesNeeded !== 1 ? "s" : ""} to reach
                      75%.
                    </p>
                  )}
                </div>

                <div
                  style={{
                    display: "flex",
                    justifyContent: "flex-end",
                    marginTop: "4px",
                  }}
                >
                  <Link
                    to="/predictor"
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "6px",
                      fontSize: "13px",
                      fontWeight: 600,
                      color: "var(--color-primary, #4f46e5)",
                      textDecoration: "none",
                    }}
                  >
                    <Target size={14} />
                    <span>Simulate &amp; Predict</span>
                    <ArrowRight size={14} />
                  </Link>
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
