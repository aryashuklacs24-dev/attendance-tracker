import { Navigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import Navbar from "./Navbar";

function ProtectedRoute({ children }) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div
        style={{
          minHeight: "100vh",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: "14px",
          background: "#f8fafc",
          color: "#64748b",
          fontFamily: "var(--font-sans)",
        }}
      >
        <span className="spinner spinner-primary" style={{ width: "32px", height: "32px", borderWidth: "3px" }}></span>
        <span style={{ fontSize: "14px", fontWeight: "600" }}>Loading AttendanceHub...</span>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return (
    <>
      <Navbar />
      <main>{children}</main>
    </>
  );
}

export default ProtectedRoute;