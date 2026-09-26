import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import { getFirestore } from "firebase/firestore";
// import { getAuth } from "firebase/auth";
// import { getFirestore } from "firebase/firestore";

const firebaseConfig = {
  apiKey: "AIzaSyBErMo9eZ3Zxg64qZGsQsOUhC6zPKK6dtw",
  authDomain: "student-attendance-track-cfd76.firebaseapp.com",
  projectId: "student-attendance-track-cfd76",
  storageBucket: "student-attendance-track-cfd76.firebasestorage.app",
  messagingSenderId: "740081240482",
  appId: "1:740081240482:web:09f4edc408fc0c932f8afb"
};

const app = initializeApp(firebaseConfig);
// export const auth = getAuth(app);
export const auth = getAuth(app);
export const db = getFirestore(app);