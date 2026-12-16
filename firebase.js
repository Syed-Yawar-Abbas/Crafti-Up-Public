// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
import { getAnalytics, isSupported } from "firebase/analytics";
// TODO: Add SDKs for Firebase products that you want to use
// https://firebase.google.com/docs/web/setup#available-libraries

// Your web app's Firebase configuration
// For Firebase JS SDK v7.20.0 and later, measurementId is optional
const firebaseConfig = {
  apiKey: "AIzaSyDTDUfb4mQBZvFEN03PHLr3HoDCvNTllmI",
  authDomain: "crafti-up.firebaseapp.com",
  projectId: "crafti-up",
  storageBucket: "crafti-up.firebasestorage.app",
  messagingSenderId: "461072115652",
  appId: "1:461072115652:web:ae9abc41ae4af0bb166691",
  measurementId: "G-ZNWNKVQXQH"
};

// Initialize Firebase
export const app = initializeApp(firebaseConfig);
export const analytics = isSupported().then((supported) =>
  supported ? getAnalytics(app) : null
);
