import { useState, useEffect } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import { signOut } from "firebase/auth";
import { auth } from "../firebase/config";
import { useAuth } from "../context/AuthContext";
import {
  GraduationCap,
  LayoutDashboard,
  BookOpen,
  CalendarCheck2,
  BarChart3,
  History,
  Sparkles,
  LogOut,
  Menu,
  X,
  Sun,
  Moon
} from "lucide-react";
import "../styles/Navbar.css";

function Navbar() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);

  // Dark/Light theme state
  const [theme, setTheme] = useState(() => {
    const saved = localStorage.getItem("attendance_theme");
    if (saved) return saved;
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  });

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("attendance_theme", theme);
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === "dark" ? "light" : "dark"));
  };

  const handleLogout = async () => {
    try {
      await signOut(auth);
      setMenuOpen(false);
      navigate("/login");
    } catch (error) {
      console.error("Error logging out:", error.message);
    }
  };

  const closeMenu = () => {
    setMenuOpen(false);
  };

  // Extract user initial and username preview
  const userInitial = user?.email ? user.email.charAt(0).toUpperCase() : "S";
  const userDisplayName = user?.displayName || user?.email?.split("@")[0] || "Student";

  return (
    <nav className="navbar">
      <div className="navbar-inner">
        {/* BRAND */}
        <NavLink
          to="/dashboard"
          className="navbar-brand"
          onClick={closeMenu}
        >
          <div className="brand-icon-wrapper">
            <GraduationCap size={22} />
          </div>
          <span className="brand-text">
            Attendance<strong>Hub</strong>
          </span>
        </NavLink>

        {/* MOBILE MENU TOGGLE BUTTON */}
        <button
          type="button"
          className="menu-btn"
          onClick={() => setMenuOpen(!menuOpen)}
          aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
        >
          {menuOpen ? <X size={24} /> : <Menu size={24} />}
        </button>

        {/* NAVIGATION LINKS */}
        <div className={`navbar-links ${menuOpen ? "active" : ""}`}>
          <div className="nav-items-group">
            <NavLink
              to="/dashboard"
              className={({ isActive }) =>
                isActive ? "nav-link active-link" : "nav-link"
              }
              onClick={closeMenu}
            >
              <LayoutDashboard size={18} />
              <span>Dashboard</span>
            </NavLink>


            <NavLink
              to="/subjects"
              className={({ isActive }) =>
                isActive ? "nav-link active-link" : "nav-link"
              }
              onClick={closeMenu}
            >
              <BookOpen size={18} />
              <span>Subjects</span>
            </NavLink>

            <NavLink
              to="/attendance"
              className={({ isActive }) =>
                isActive ? "nav-link active-link" : "nav-link"
              }
              onClick={closeMenu}
            >
              <CalendarCheck2 size={18} />
              <span>Mark Attendance</span>
            </NavLink>

            <NavLink
              to="/attendance-summary"
              className={({ isActive }) =>
                isActive ? "nav-link active-link" : "nav-link"
              }
              onClick={closeMenu}
            >
              <BarChart3 size={18} />
              <span>Analytics</span>
            </NavLink>

            <NavLink
              to="/predictor"
              className={({ isActive }) =>
                isActive ? "nav-link active-link" : "nav-link"
              }
              onClick={closeMenu}
            >
              <Sparkles size={18} />
              <span>Predictor</span>
            </NavLink>

            <NavLink
              to="/attendance-history"
              className={({ isActive }) =>
                isActive ? "nav-link active-link" : "nav-link"
              }
              onClick={closeMenu}
            >
              <History size={18} />
              <span>History</span>
            </NavLink>
          </div>

          {/* USER & LOGOUT SECTION */}
          <div className="navbar-user-section">
            {/* THEME TOGGLE BUTTON */}
            <button
              type="button"
              className="theme-toggle-btn"
              onClick={toggleTheme}
              title={theme === "dark" ? "Switch to Light mode" : "Switch to Dark mode"}
              aria-label="Toggle theme mode"
            >
              {theme === "dark" ? (
                <Sun size={18} className="theme-icon sun" />
              ) : (
                <Moon size={18} className="theme-icon moon" />
              )}
            </button>

            {user && (
              <div className="user-profile-badge" title={user.email}>
                <div className="user-avatar">{userInitial}</div>
                <span className="user-name">{userDisplayName}</span>
              </div>
            )}

            <button
              type="button"
              className="logout-btn"
              onClick={handleLogout}
              aria-label="Log out"
            >
              <LogOut size={17} />
              <span>Logout</span>
            </button>
          </div>
        </div>
      </div>
    </nav>
  );
}

export default Navbar;