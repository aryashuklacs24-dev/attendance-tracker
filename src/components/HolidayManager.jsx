import { useCallback, useEffect, useState } from "react";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
} from "firebase/firestore";
import { CalendarDays, Plus, Trash2 } from "lucide-react";
import { db } from "../firebase/config";
import "../styles/HolidayManager.css";

const formatDate = (dateKey) => {
  if (!dateKey) return "";
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
};

function HolidayManager({ user, onChange }) {
  const [holidays, setHolidays] = useState([]);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const fetchHolidays = useCallback(async () => {
    if (!user?.uid) return;

    try {
      const snapshot = await getDocs(
        collection(db, "users", user.uid, "holidays")
      );
      setHolidays(
        snapshot.docs
          .map((holidayDoc) => ({ id: holidayDoc.id, ...holidayDoc.data() }))
          .sort((a, b) => a.startDate.localeCompare(b.startDate))
      );
    } catch (fetchError) {
      console.error("Error fetching holidays:", fetchError);
      setError("Could not load holidays. Please try again.");
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    fetchHolidays();
  }, [fetchHolidays]);

  const handleAddHoliday = async (event) => {
    event.preventDefault();
    if (!user?.uid || !startDate || !endDate) {
      setError("Choose both a start date and an end date.");
      return;
    }
    if (endDate < startDate) {
      setError("The end date must be on or after the start date.");
      return;
    }

    setSaving(true);
    setError("");
    try {
      await addDoc(collection(db, "users", user.uid, "holidays"), {
        name: name.trim() || "Holiday",
        startDate,
        endDate,
        createdAt: new Date().toISOString(),
      });
      setName("");
      setStartDate("");
      setEndDate("");
      await fetchHolidays();
      await onChange();
    } catch (saveError) {
      console.error("Error saving holiday:", saveError);
      setError("Could not save this holiday. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteHoliday = async (holidayId) => {
    if (!user?.uid) return;

    setError("");
    try {
      await deleteDoc(doc(db, "users", user.uid, "holidays", holidayId));
      await fetchHolidays();
      await onChange();
    } catch (deleteError) {
      console.error("Error deleting holiday:", deleteError);
      setError("Could not delete this holiday. Please try again.");
    }
  };

  return (
    <section className="holiday-manager">
      <div className="holiday-manager-heading">
        <div className="holiday-manager-icon">
          <CalendarDays size={18} />
        </div>
        <div>
          <h2>Holidays</h2>
          <p>Classes, including extra classes, are skipped during these dates.</p>
        </div>
      </div>

      <form className="holiday-form" onSubmit={handleAddHoliday}>
        <label>
          Holiday name
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="e.g. Diwali break"
            maxLength={80}
          />
        </label>
        <label>
          Start date
          <input
            type="date"
            value={startDate}
            onChange={(event) => {
              setStartDate(event.target.value);
              if (endDate && event.target.value > endDate) {
                setEndDate(event.target.value);
              }
            }}
            required
          />
        </label>
        <label>
          End date
          <input
            type="date"
            value={endDate}
            min={startDate || undefined}
            onChange={(event) => setEndDate(event.target.value)}
            required
          />
        </label>
        <button type="submit" className="holiday-add-button" disabled={saving}>
          <Plus size={16} />
          {saving ? "Saving..." : "Add Holiday"}
        </button>
      </form>

      {error && <p className="holiday-error" role="alert">{error}</p>}

      {loading ? (
        <p className="holiday-empty">Loading holidays...</p>
      ) : holidays.length === 0 ? (
        <p className="holiday-empty">No holiday dates configured.</p>
      ) : (
        <ul className="holiday-list">
          {holidays.map((holiday) => (
            <li key={holiday.id}>
              <div>
                <strong>{holiday.name || "Holiday"}</strong>
                <span>
                  {formatDate(holiday.startDate)}
                  {holiday.endDate !== holiday.startDate &&
                    ` – ${formatDate(holiday.endDate)}`}
                </span>
              </div>
              <button
                type="button"
                className="holiday-delete-button"
                onClick={() => handleDeleteHoliday(holiday.id)}
                aria-label={`Delete ${holiday.name || "holiday"}`}
                title="Delete holiday"
              >
                <Trash2 size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default HolidayManager;
