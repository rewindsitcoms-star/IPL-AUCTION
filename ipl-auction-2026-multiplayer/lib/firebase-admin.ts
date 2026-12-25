import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
if (!raw) throw new Error("Missing FIREBASE_SERVICE_ACCOUNT_JSON");
const serviceAccount = JSON.parse(raw);
const adminApp = getApps().length ? getApps()[0] : initializeApp({ credential: cert(serviceAccount) });
export const adminAuth = getAuth(adminApp);
export const adminDb = getFirestore(adminApp);
