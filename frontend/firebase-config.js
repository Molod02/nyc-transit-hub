// Firebase sign-in and cloud favorites are OPTIONAL. Until you paste your
// project's config below, the app works without login and keeps favorites on
// this device (localStorage).
//
// To turn login on (5 minutes, see README "Turn on login"):
//   1. console.firebase.google.com -> Add project
//   2. Build -> Authentication -> Get started -> Sign-in method -> Google -> Enable
//   3. Build -> Firestore Database -> Create database (production mode), then paste
//      the rules from firestore.rules in this repo
//   4. Project settings -> Your apps -> Web app (</>) -> copy the config object here
//   5. Authentication -> Settings -> Authorized domains -> add your deployed domain
//
// This config is meant to be public (it is not a secret). The Firestore rules
// are what keep each user's data private.
window.FIREBASE_CONFIG = null;
/* Example:
window.FIREBASE_CONFIG = {
  apiKey: "...",
  authDomain: "your-project.firebaseapp.com",
  projectId: "your-project",
  appId: "..."
};
*/
