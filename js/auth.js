import { auth, db, functions } from "./firebase-config.js";
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  GoogleAuthProvider,
  sendPasswordResetEmail,
  signOut,
  onAuthStateChanged,
  updateProfile
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  doc,
  setDoc,
  getDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { httpsCallable } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-functions.js";
import { getCurrentLang } from "./i18n.js";

const googleProvider = new GoogleAuthProvider();
const sendEmailOTP = httpsCallable(functions, "sendEmailOTP");
const verifyEmailOTP = httpsCallable(functions, "verifyEmailOTP");

export async function registerWithEmail({ firstName, lastName, email, password }) {
  const userCredential = await createUserWithEmailAndPassword(auth, email, password);
  const user = userCredential.user;

  await updateProfile(user, { displayName: `${firstName} ${lastName}` });

  // Création du profil utilisateur dans Firestore (visible immédiatement dans le panneau Admin)
  await setDoc(doc(db, "users", user.uid), {
    uid: user.uid,
    firstName: firstName.trim(),
    lastName: lastName.trim(),
    email: email.trim().toLowerCase(),
    provider: "email",
    verified: false,
    blocked: false,
    createdAt: serverTimestamp()
  });

  // Envoi automatique du code OTP à 6 chiffres
  await sendEmailOTP({
    email: email.trim().toLowerCase(),
    firstName: firstName.trim(),
    lang: getCurrentLang()
  });

  return user;
}

export async function submitOTPCode(email, code) {
  const result = await verifyEmailOTP({ email, code });
  if (auth.currentUser) {
    await auth.currentUser.reload();
  }
  return result.data;
}

export async function resendOTPCode(email, firstName) {
  const result = await sendEmailOTP({
    email,
    firstName,
    lang: getCurrentLang()
  });
  return result.data;
}

export async function loginWithEmail(email, password) {
  const cred = await signInWithEmailAndPassword(auth, email, password);
  const userSnap = await getDoc(doc(db, "users", cred.user.uid));
  if (userSnap.exists() && userSnap.data().blocked === true) {
    await signOut(auth);
    throw new Error("Ce compte a été suspendu par l'administrateur REDVIX.");
  }
  return cred.user;
}

export async function loginWithGoogle() {
  const result = await signInWithPopup(auth, googleProvider);
  const user = result.user;
  const userRef = doc(db, "users", user.uid);
  const snap = await getDoc(userRef);

  if (snap.exists() && snap.data().blocked === true) {
    await signOut(auth);
    throw new Error("Ce compte a été suspendu par l'administrateur REDVIX.");
  }

  if (!snap.exists()) {
    const names = (user.displayName || "Utilisateur REDVIX").split(" ");
    const firstName = names[0] || "";
    const lastName = names.slice(1).join(" ") || "";
    await setDoc(userRef, {
      uid: user.uid,
      firstName,
      lastName,
      email: user.email.toLowerCase(),
      provider: "google",
      verified: true,
      blocked: false,
      createdAt: serverTimestamp()
    });
  }
  return user;
}

export async function resetUserPassword(email) {
  await sendPasswordResetEmail(auth, email);
}

export async function logoutUser() {
  await signOut(auth);
}

export function observeAuth(callback) {
  return onAuthStateChanged(auth, async (user) => {
    if (!user) {
      callback(null, null);
      return;
    }
    const snap = await getDoc(doc(db, "users", user.uid));
    const profile = snap.exists() ? snap.data() : null;
    if (profile && profile.blocked) {
      await signOut(auth);
      callback(null, null);
      return;
    }
    callback(user, profile);
  });
}
