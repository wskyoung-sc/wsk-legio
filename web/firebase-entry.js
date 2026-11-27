// Firebase 웹 SDK 중 앱이 쓰는 부분만 묶어서 public/vendor/firebase.js 로 만든다 (CDN 없이 동작)
export { initializeApp } from "firebase/app";
export { getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, signInWithCredential, signOut, onAuthStateChanged, connectAuthEmulator } from "firebase/auth";
export { getFirestore, connectFirestoreEmulator, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, collection, query, where, onSnapshot, serverTimestamp, orderBy } from "firebase/firestore";
export { getStorage, connectStorageEmulator, ref as storageRef, uploadBytes, getDownloadURL, deleteObject } from "firebase/storage";
export { getFunctions, connectFunctionsEmulator, httpsCallable } from "firebase/functions";
