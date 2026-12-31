import { useEffect, useState } from "react";



import {



  collection,



  getDocs,



  doc,



  setDoc,



  getDoc,



  addDoc



} from "firebase/firestore";



import { db } from "../firebase/config";
import { useAuth } from "../context/AuthContext";
import { syncAutoAttendance } from "../firebase/attendanceSync";
import HolidayManager from "../components/HolidayManager";
import {
  dateKeyToLocalDate,
  getUniqueWeeklySlots,
  isDateOnOrAfterSemesterStart,
  isHolidayDate,
  normalizeWeekday,
} from "../utils/attendance";



import {



  CalendarCheck2,



  Calendar,



  Clock,



  Plus,



  Check,



  X,



  Ban,
  Coffee,



  AlertCircle,



  CheckCircle2,



  ChevronDown,



  ChevronUp,



  Filter



} from "lucide-react";



import "../styles/Attendance.css";







function Attendance() {



  const { user } = useAuth();







  const [today, setToday] = useState("");
  const [isTodayHoliday, setIsTodayHoliday] = useState(false);



  const [todayClasses, setTodayClasses] = useState([]);



  const [attendance, setAttendance] = useState({});



  const [subjects, setSubjects] = useState([]);







  // Extra class form state



  const [showExtraForm, setShowExtraForm] = useState(false);



  const [extraClassSubjectId, setExtraClassSubjectId] = useState("");



  const [extraClassSubject, setExtraClassSubject] = useState("");



  const [extraClassDate, setExtraClassDate] = useState("");



  const [extraClassStartTime, setExtraClassStartTime] = useState("");



  const [extraClassEndTime, setExtraClassEndTime] = useState("");



  const [savingExtra, setSavingExtra] = useState(false);







  // Filter state: 'all' | 'pending' | 'marked'



  const [filter, setFilter] = useState("all");







  // In-app Toast message



  const [toast, setToast] = useState(null);







  // Set of classKeys auto-marked present this session (for the badge)



  const [autoMarkedKeys, setAutoMarkedKeys] = useState(new Set());







  // Set of classKeys waiting for inline cancel confirmation



  const [cancelPendingKeys, setCancelPendingKeys] = useState(new Set());







  const showToast = (type, message) => {



    setToast({ type, message });







    setTimeout(() => {



      setToast(null);



    }, 5000);



  };







  const getTodayDate = () => {



    const date = new Date();







    const year = date.getFullYear();



    const month = String(date.getMonth() + 1).padStart(2, "0");



    const day = String(date.getDate()).padStart(2, "0");







    return `${year}-${month}-${day}`;



  };







  // =========================



  // GET CURRENT DAY



  // =========================







  useEffect(() => {



    const days = [



      "Sunday",



      "Monday",



      "Tuesday",



      "Wednesday",



      "Thursday",



      "Friday",



      "Saturday",



    ];







    const currentDay = days[new Date().getDay()];







    setToday(currentDay);



    setExtraClassDate(getTodayDate());



  }, []);







  // =========================



  // LOAD ATTENDANCE PAGE



  // =========================







  useEffect(() => {



    if (!user || !today) return;







    const loadPage = async () => {



      await syncAutoAttendance(user.uid);



      await fetchTodayClasses();



      await fetchSubjects();



    };







    loadPage();



  }, [user, today]);







  // =========================



  // FETCH TODAY'S CLASSES
  // =========================

  const fetchTodayClasses = async () => {
    if (!user || !today) return;

    try {
      const todayDate = getTodayDate();
      const todayDay = normalizeWeekday(today);

      const subjectsSnapshot = await getDocs(
        collection(db, "users", user.uid, "subjects")
      );
      const holidaySnapshot = await getDocs(
        collection(db, "users", user.uid, "holidays")
      );
      const holidayRanges = holidaySnapshot.docs.map((holidayDoc) =>
        holidayDoc.data()
      );
      const todayIsHoliday = isHolidayDate(todayDate, holidayRanges);
      setIsTodayHoliday(todayIsHoliday);

      const normalClasses = [];
      const seenClassKeys = new Set();

      if (!todayIsHoliday) subjectsSnapshot.forEach((subjectDoc) => {
        const subject = subjectDoc.data();

        // Do not show a subject's classes before its semester starts.
        if (!isDateOnOrAfterSemesterStart(todayDate, subject.semesterStartDate)) {
          return;
        }

        getUniqueWeeklySlots(subjectDoc.id, subject.weeklySlots).forEach((slot) => {
          if (!slot || normalizeWeekday(slot.day) !== todayDay) return;
          if (!slot.startTime || !slot.endTime) return;

          // Keep the existing key format to preserve previously saved attendance.
          const classKey = `${subjectDoc.id}_${slot.day}_${slot.startTime}_${slot.endTime}`;
          if (seenClassKeys.has(classKey)) return;
          seenClassKeys.add(classKey);

          normalClasses.push({
            subjectId: subjectDoc.id,
            subjectName: subject.name,
            day: slot.day,
            startTime: slot.startTime,
            endTime: slot.endTime,
            classKey,
            isExtraClass: false,
          });
        });
      });

      // Add only extra classes explicitly scheduled for today.
      const extraSnapshot = await getDocs(
        collection(db, "users", user.uid, "extraClasses")
      );
      const extraClasses = [];

      if (!todayIsHoliday) extraSnapshot.forEach((extraDoc) => {
        const extraClass = extraDoc.data();
        if (extraClass.date !== todayDate) return;

        const classKey = `extra_${extraClass.subjectId}_${extraDoc.id}`;
        if (seenClassKeys.has(classKey)) return;
        seenClassKeys.add(classKey);

        extraClasses.push({
          extraClassId: extraDoc.id,
          subjectId: extraClass.subjectId,
          subjectName: extraClass.subjectName,
          day: todayDay,
          startTime: extraClass.startTime,
          endTime: extraClass.endTime,
          isExtraClass: true,
          classKey,
        });
      });

      const allClasses = [...normalClasses, ...extraClasses].sort((a, b) =>
        a.startTime.localeCompare(b.startTime)
      );

      setTodayClasses(allClasses);
      await fetchTodayAttendance(allClasses);
    } catch (error) {
      console.error("Error fetching today's classes:", error);
      showToast("error", "Could not load today's classes.");
    }
  };

  // =========================

  // FETCH ENROLLED SUBJECTS



  // =========================







  const fetchSubjects = async () => {



    try {



      const querySnapshot = await getDocs(



        collection(db, "users", user.uid, "subjects")



      );







      const subjectList = [];







      querySnapshot.forEach((docSnapshot) => {



        subjectList.push({



          id: docSnapshot.id,



          name: docSnapshot.data().name,



          weeklySlots:



            docSnapshot.data().weeklySlots || [],



        });



      });







      setSubjects(subjectList);







    } catch (error) {



      console.error(



        "Error fetching subjects:",



        error



      );



    }



  };







  // =========================



  // FETCH TODAY'S ATTENDANCE



  // =========================



  //



  // IMPORTANT BEHAVIOR:



  //



  // If a class has no saved status,



  // automatically mark it Present.



  //



  // If a class already has a status,



  // KEEP that status.



  //



  // Therefore:



  //



  // No status  -> Present



  // Present     -> Present



  // Absent      -> Absent



  // Cancelled   -> Cancelled



  //



  // =========================







  const fetchTodayAttendance = async (classes) => {



    try {



      const todayDate = getTodayDate();







      const attendanceRef = doc(



        db,



        "users",



        user.uid,



        "attendance",



        todayDate



      );







      const attendanceSnapshot =



        await getDoc(attendanceRef);







      const savedAttendance =



        attendanceSnapshot.exists()



          ? attendanceSnapshot.data()



          : {};







      // Start with whatever is already saved.



      // This preserves explicitly marked Absent/Cancelled.



      const updatedAttendance = {



        ...savedAttendance,



      };







      // Keep track of newly created Present statuses.



      const newAttendance = {};







      // =========================



      // DEFAULT EVERY NEW CLASS TO PRESENT



      // =========================







      classes.forEach((item) => {







        // If there is no status for this class,



        // automatically mark it as Present.



        if (!updatedAttendance[item.classKey]) {







          updatedAttendance[item.classKey] =



            "present";







          newAttendance[item.classKey] =



            "present";



        }



      });







      // Update React state



      setAttendance(updatedAttendance);







      // =========================



      // SAVE DEFAULT PRESENT STATUS



      // =========================







      if (Object.keys(newAttendance).length > 0) {







        await setDoc(



          attendanceRef,



          newAttendance,



          {



            merge: true,



          }



        );







        // Track which keys were auto-marked this session



        setAutoMarkedKeys(new Set(Object.keys(newAttendance)));



      }







    } catch (error) {



      console.error(



        "Error fetching today's attendance:",



        error



      );



    }



  };







  // =========================



  // MARK ATTENDANCE



  // (also clears auto-mark badge)



  // =========================







  const markAttendance = async (



    classKey,



    status



  ) => {



    // Clear auto-mark badge when user explicitly acts



    setAutoMarkedKeys((prev) => {



      const next = new Set(prev);



      next.delete(classKey);



      return next;



    });



    // Clear any pending-cancel state for this card



    setCancelPendingKeys((prev) => {



      const next = new Set(prev);



      next.delete(classKey);



      return next;



    });







    try {



      const todayDate = getTodayDate();







      const attendanceRef = doc(



        db,



        "users",



        user.uid,



        "attendance",



        todayDate



      );







      const updated = {



        ...attendance,



        [classKey]: status,



      };







      await setDoc(



        attendanceRef,



        {



          [classKey]: status,



        },



        {



          merge: true,



        }



      );







      setAttendance(updated);







      showToast(



        "success",



        `Class marked as ${status.toUpperCase()}!`



      );







    } catch (error) {



      console.error(



        "Error marking attendance:",



        error



      );







      showToast(



        "error",



        "Failed to record attendance. Please try again."



      );



    }



  };







  // =========================



  // CANCEL CLASS — inline two-step, no confirm dialog



  // =========================







  // Step 1: arm the card (show "Confirm cancel?" prompt inline)



  const requestCancelClass = (classKey) => {



    setCancelPendingKeys((prev) => {



      const next = new Set(prev);



      next.add(classKey);



      return next;



    });



  };







  // Step 2: user confirms inline → actually cancel



  const cancelClass = async (



    classKey,



    subjectName



  ) => {



    // Dismiss the pending state first



    setCancelPendingKeys((prev) => {



      const next = new Set(prev);



      next.delete(classKey);



      return next;



    });



    // Also remove auto-mark badge



    setAutoMarkedKeys((prev) => {



      const next = new Set(prev);



      next.delete(classKey);



      return next;



    });







    try {



      const todayDate = getTodayDate();







      const attendanceRef = doc(



        db,



        "users",



        user.uid,



        "attendance",



        todayDate



      );







      const updated = {



        ...attendance,



        [classKey]: "cancelled",



      };







      await setDoc(



        attendanceRef,



        {



          [classKey]: "cancelled",



        },



        {



          merge: true,



        }



      );







      setAttendance(updated);







      showToast(



        "success",



        `Class "${subjectName}" marked as Cancelled.`



      );







    } catch (error) {



      console.error(



        "Error cancelling class:",



        error



      );







      showToast(



        "error",



        "Failed to cancel class."



      );



    }



  };







  // Dismiss a pending-cancel without acting



  const dismissCancelPending = (classKey) => {



    setCancelPendingKeys((prev) => {



      const next = new Set(prev);



      next.delete(classKey);



      return next;



    });



  };







  // =========================



  // ADD EXTRA CLASS



  // =========================







  const convertToMinutes = (time) => {



    if (!time) return 0;







    const [h, m] =



      time.split(":").map(Number);







    return h * 60 + m;



  };







  const addExtraClass = async () => {







    if (



      !extraClassSubjectId ||



      !extraClassDate ||



      !extraClassStartTime ||



      !extraClassEndTime



    ) {



      showToast(



        "error",



        "Please fill in all extra class fields."



      );







      return;



    }







    const newStart =



      convertToMinutes(extraClassStartTime);







    const newEnd =



      convertToMinutes(extraClassEndTime);







    if (newStart >= newEnd) {



      showToast(



        "error",



        "End time must be later than start time."



      );







      return;



    }







    try {



      setSavingExtra(true);







      const extraDateObj = dateKeyToLocalDate(extraClassDate);
      const selectedDay = extraDateObj
        ? extraDateObj.toLocaleDateString("en-US", { weekday: "long" })
        : "";







      // =========================



      // CHECK REGULAR CLASS OVERLAP



      // =========================







      let conflict = null;







      subjects.forEach((subj) => {







        if (!subj.weeklySlots) return;







        subj.weeklySlots.forEach((slot) => {







          if (normalizeWeekday(slot.day) === selectedDay) {







            const start =



              convertToMinutes(slot.startTime);







            const end =



              convertToMinutes(slot.endTime);







            if (



              newStart < end &&



              newEnd > start



            ) {



              conflict = {



                subjectName: subj.name,



                startTime: slot.startTime,



                endTime: slot.endTime,



              };



            }



          }



        });



      });







      if (conflict) {







        showToast(



          "error",



          `Cannot schedule: overlaps with "${conflict.subjectName}" (${conflict.startTime} - ${conflict.endTime}) on ${selectedDay}.`



        );







        return;



      }







      // =========================



      // CHECK EXTRA CLASS OVERLAP



      // =========================







      const extraClassesSnapshot =



        await getDocs(



          collection(



            db,



            "users",



            user.uid,



            "extraClasses"



          )



        );







      extraClassesSnapshot.forEach(



        (extraDoc) => {







          const ex =



            extraDoc.data();







          if (



            ex.date ===



            extraClassDate



          ) {







            const start =



              convertToMinutes(



                ex.startTime



              );







            const end =



              convertToMinutes(



                ex.endTime



              );







            if (



              newStart < end &&



              newEnd > start



            ) {



              conflict = {



                subjectName:



                  ex.subjectName,







                startTime:



                  ex.startTime,







                endTime:



                  ex.endTime,



              };



            }



          }



        }



      );







      if (conflict) {







        showToast(



          "error",



          `Cannot schedule: overlaps with existing extra class "${conflict.subjectName}" (${conflict.startTime} - ${conflict.endTime}).`



        );







        return;



      }







      // =========================



      // SAVE EXTRA CLASS



      // =========================







      await addDoc(



        collection(



          db,



          "users",



          user.uid,



          "extraClasses"



        ),



        {



          subjectId:



            extraClassSubjectId,







          subjectName:



            extraClassSubject,







          date:



            extraClassDate,







          startTime:



            extraClassStartTime,







          endTime:



            extraClassEndTime,







          createdAt:



            new Date().toISOString(),



        }



      );







      showToast(



        "success",



        `Extra class for "${extraClassSubject}" scheduled!`



      );







      setExtraClassSubjectId("");



      setExtraClassSubject("");



      setExtraClassStartTime("");



      setExtraClassEndTime("");



      setShowExtraForm(false);







      // If the extra class is today,



      // reload today's classes.



      if (



        extraClassDate ===



        getTodayDate()



      ) {



        await fetchTodayClasses();



      }







    } catch (error) {







      console.error(



        "Error adding extra class:",



        error



      );







      showToast(



        "error",



        "Failed to schedule extra class."



      );







    } finally {



      setSavingExtra(false);



    }



  };







  // =========================



  // FILTER CLASSES



  // =========================







  const filteredClasses =



    todayClasses.filter((item) => {







      const status =



        attendance[item.classKey];







      if (filter === "pending") {



        return (



          !status ||



          status === "not-marked"



        );



      }







      if (filter === "marked") {



        return (



          status &&



          status !== "not-marked"



        );



      }







      return true;



    });







  // =========================



  // MARKED COUNT



  // =========================







  const markedCount =



    todayClasses.filter(



      (item) =>



        attendance[item.classKey] &&



        attendance[item.classKey] !==



        "not-marked"



    ).length;







  const formattedDate =



    new Intl.DateTimeFormat(



      "en-US",



      {



        weekday: "long",



        month: "long",



        day: "numeric",



        year: "numeric",



      }



    ).format(new Date());







  return (



    <div className="attendance-page">







      {/* HEADER BANNER */}







      <div className="attendance-header-card">







        <div className="attendance-header-main">







          <div className="date-tag">



            <Calendar size={14} />







            <span>



              {today}, {formattedDate}



            </span>



          </div>







          <h1>



            Mark Today's Attendance



          </h1>







          <p>



            Record your attendance status for



            lectures scheduled today.



          </p>







        </div>







        <div className="attendance-progress-pill">







          <div className="pill-numbers">







            <strong>



              {markedCount}



            </strong>







            {" / "}







            {todayClasses.length}







          </div>







          <span>



            Classes Marked



          </span>







        </div>







      </div>







      {/* TOAST ALERT */}







      {toast && (







        <div



          className={`app-toast ${toast.type}`}



        >







          <div className="toast-left">







            {toast.type === "success"



              ? <CheckCircle2 size={18} />



              : <AlertCircle size={18} />



            }







            <span>



              {toast.message}



            </span>







          </div>







          <button



            type="button"



            className="toast-close"



            onClick={() =>



              setToast(null)



            }



          >



            <X size={16} />



          </button>







        </div>







      )}







      {/* EXTRA CLASS TOGGLE */}







      <div className="extra-class-container">







        <button



          type="button"



          className="extra-class-toggle-btn"



          onClick={() =>



            setShowExtraForm(



              !showExtraForm



            )



          }



        >







          <div className="toggle-btn-left">







            <div className="plus-icon-chip">



              <Plus size={16} />



            </div>







            <div>







              <h3>



                Add Extra Class



              </h3>







              <p>



                Schedule a makeup or special



                session for any day



              </p>







            </div>







          </div>







          {showExtraForm



            ? <ChevronUp size={20} />



            : <ChevronDown size={20} />



          }







        </button>







        {showExtraForm && (







          <div className="extra-class-form-body">







            <div className="extra-form-grid">







              <div className="form-group">







                <label>



                  Subject



                </label>







                <select



                  value={extraClassSubjectId}



                  onChange={(e) => {







                    const sel =



                      subjects.find(



                        (s) =>



                          s.id ===



                          e.target.value



                      );







                    if (sel) {







                      setExtraClassSubjectId(



                        sel.id



                      );







                      setExtraClassSubject(



                        sel.name



                      );







                    } else {







                      setExtraClassSubjectId(



                        ""



                      );







                      setExtraClassSubject(



                        ""



                      );



                    }



                  }}



                >







                  <option value="">



                    Select a subject...



                  </option>







                  {subjects.map((s) => (







                    <option



                      key={s.id}



                      value={s.id}



                    >



                      {s.name}



                    </option>







                  ))}







                </select>







              </div>







              <div className="form-group">







                <label>



                  Date



                </label>







                <input



                  type="date"



                  value={extraClassDate}



                  onChange={(e) =>



                    setExtraClassDate(



                      e.target.value



                    )



                  }



                />







              </div>







              <div className="form-group">







                <label>



                  Start Time



                </label>







                <input



                  type="time"



                  value={



                    extraClassStartTime



                  }



                  onChange={(e) =>



                    setExtraClassStartTime(



                      e.target.value



                    )



                  }



                />







              </div>







              <div className="form-group">







                <label>



                  End Time



                </label>







                <input



                  type="time"



                  value={



                    extraClassEndTime



                  }



                  onChange={(e) =>



                    setExtraClassEndTime(



                      e.target.value



                    )



                  }



                />







              </div>







            </div>







            <div className="extra-form-actions">







              <button



                type="button"



                className="btn btn-secondary"



                onClick={() =>



                  setShowExtraForm(false)



                }



              >



                Cancel



              </button>







              <button



                type="button"



                className="btn btn-primary"



                onClick={addExtraClass}



                disabled={savingExtra}



              >



                {savingExtra



                  ? "Saving..."



                  : "Confirm Extra Class"



                }



              </button>







            </div>







          </div>







        )}







      </div>







      <HolidayManager
        user={user}
        onChange={async () => {
          await syncAutoAttendance(user.uid);
          await fetchTodayClasses();
        }}
      />

      {/* TODAY'S CLASSES */}







      <div className="today-classes-section">







        <div className="classes-section-bar">







          <div className="section-title-wrap">







            <CalendarCheck2 size={22} />







            <h2>



              Today's Schedule (



              {todayClasses.length}



              )



            </h2>







          </div>







          {/* FILTER PILLS */}







          {todayClasses.length > 0 && (







            <div className="classes-filter-group">







              <button



                type="button"



                className={`filter-pill ${filter === "all"



                  ? "active"



                  : ""



                  }`}



                onClick={() =>



                  setFilter("all")



                }



              >



                All ({todayClasses.length})



              </button>







              <button



                type="button"



                className={`filter-pill ${filter === "pending"



                  ? "active"



                  : ""



                  }`}



                onClick={() =>



                  setFilter("pending")



                }



              >



                Pending (



                {



                  todayClasses.length -



                  markedCount



                }



                )



              </button>







              <button



                type="button"



                className={`filter-pill ${filter === "marked"



                  ? "active"



                  : ""



                  }`}



                onClick={() =>



                  setFilter("marked")



                }



              >



                Marked ({markedCount})



              </button>







            </div>







          )}







        </div>







        {todayClasses.length === 0 ? (







          <div className="no-classes-card">







            <div className="no-classes-graphic">



              {isTodayHoliday ? "🏖️" : "🎉"}



            </div>







            <h3>



              {isTodayHoliday
                ? "Holiday — No Classes Today"
                : "No Classes Scheduled for Today"}



            </h3>







            <p>



              {isTodayHoliday
                ? "Regular and extra classes are not scheduled during this holiday."
                : "You have a free day! Check back tomorrow or schedule an extra class above."}



            </p>







          </div>







        ) : filteredClasses.length === 0 ? (







          <div className="no-classes-card">







            <Filter



              size={32}



              className="text-slate-400"



            />







            <h3>



              No Classes Match Filter



            </h3>







            <p>



              Try switching to "All" to view



              all today's timetable sessions.



            </p>







          </div>







        ) : (







          <div className="attendance-grid">







            {filteredClasses.map((item) => {







              const currentStatus =



                attendance[item.classKey];







              const isPresent =



                currentStatus === "present";







              const isAbsent =



                currentStatus === "absent";







              const isCancelled =
                currentStatus === "cancelled";
              const isLeave = currentStatus === "leave";







              return (







                <div



                  className={`attendance-session-card ${currentStatus ||



                    "unmarked"



                    }`}



                  key={item.classKey}



                >







                  <div className="session-card-header">







                    <div className="session-info">







                      <h3>



                        {item.subjectName}



                      </h3>







                      {item.isExtraClass && (







                        <span className="extra-class-chip">



                          Extra Class



                        </span>







                      )}







                    </div>







                    <div className="session-time-chip">







                      <Clock size={13} />







                      <span>



                        {item.startTime}



                        {" – "}



                        {item.endTime}



                      </span>







                    </div>







                  </div>







                  {/* ACTIVE STATUS */}







                  {currentStatus && (







                    <div



                      className={`active-status-bar ${currentStatus



                        }`}



                    >







                      {isPresent && (



                        <>



                          <CheckCircle2



                            size={16}



                          />







                          <span>



                            Status: Present



                          </span>



                        </>



                      )}







                      {isAbsent && (



                        <>



                          <X size={16} />







                          <span>



                            Status: Absent



                          </span>



                        </>



                      )}







                      {isCancelled && (



                        <>



                          <Ban size={16} />







                          <span>



                            Status: Cancelled



                          </span>



                        </>



                      )}

                      {isLeave && (
                        <>
                          <Coffee size={16} />
                          <span>Status: Leave</span>
                        </>
                      )}







                    </div>







                  )}







                  {/* ACTION BUTTONS */}







                  <div className="session-actions-grid">







                    <button



                      type="button"



                      className={`action-btn btn-present ${isPresent



                        ? "selected"



                        : ""



                        }`}



                      onClick={() =>



                        markAttendance(



                          item.classKey,



                          "present"



                        )



                      }



                    >







                      <Check size={16} />







                      <span>



                        Present



                      </span>







                    </button>







                    <button



                      type="button"



                      className={`action-btn btn-absent ${isAbsent



                        ? "selected"



                        : ""



                        }`}



                      onClick={() =>



                        markAttendance(



                          item.classKey,



                          "absent"



                        )



                      }



                    >







                      <X size={16} />







                      <span>



                        Absent



                      </span>







                    </button>







                    <button
                      type="button"
                      className={`action-btn btn-cancel ${isCancelled



                        ? "selected"



                        : ""



                        }`}



                      onClick={() =>



                        cancelClass(



                          item.classKey,



                          item.subjectName



                        )



                      }



                    >

                      <Ban size={16} />


                      <span>



                        Cancel



                      </span>


                    </button>

                    <button
                      type="button"
                      className={`action-btn btn-leave ${isLeave ? "selected" : ""}`}
                      onClick={() => markAttendance(item.classKey, "leave")}
                    >
                      <Coffee size={16} />
                      <span>Leave</span>
                    </button>

                  </div>

                </div>


              );



            })}


          </div>

        )}


      </div>


    </div>

  );



}


export default Attendance;