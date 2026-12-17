
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";

import { getAuth } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";

import { getDatabase } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-database.js";

const firebaseConfig = {
  apiKey: "AIzaSyBUtcHoQtvwxabQoZrkefieLgezeqMMRls",
  authDomain: "earn-captcha-4b5c1.firebaseapp.com",
  databaseURL: "https://earn-captcha-4b5c1-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "earn-captcha-4b5c1",
  storageBucket: "earn-captcha-4b5c1.firebasestorage.app",
  messagingSenderId: "1088364778086",
  appId: "1:1088364778086:web:c62fa38089a7f4576353a7"
};

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);

export const db = getDatabase(app);
