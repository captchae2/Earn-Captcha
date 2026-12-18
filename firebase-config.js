// Earn Captcha - Firebase Spark compatible client configuration.
// This file intentionally uses only Authentication + Realtime Database.
import { initializeApp, getApps, getApp } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import { getAuth } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import { getDatabase } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-database.js';

const firebaseConfig = {
  apiKey: 'AIzaSyBUtcHoQtvwxabQoZrkefieLgezeqMMRls',
  authDomain: 'earn-captcha-4b5c1.firebaseapp.com',
  databaseURL: 'https://earn-captcha-4b5c1-default-rtdb.asia-southeast1.firebasedatabase.app',
  projectId: 'earn-captcha-4b5c1',
  messagingSenderId: '1088364778086',
  appId: '1:1088364778086:web:c62fa38089a7f4576353a7',
  measurementId: 'G-MDK1XDE2QT'
};

export const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getDatabase(app, firebaseConfig.databaseURL);

// Replace this after creating your admin account in Firebase Authentication.
// This value is only a UI check; database.rules.json must contain the same UID.
export const ADMIN_UID = GxDsYSoI5IUXbDHWlf2TXVmqtaA2;
