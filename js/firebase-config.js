// Where optional sync connects to. This is public by design (every Firebase web
// app ships it); the database's own rules are what keep each person's log private.
// With an empty apiKey the Sync section is hidden and the app is device-only.
export default {
  apiKey: 'AIzaSyCl1ndarPhCuLDQsPpunpmlABAypuIWT0A',
  authDomain: 'setlist-log-sync.firebaseapp.com',
  projectId: 'setlist-log-sync',
  storageBucket: 'setlist-log-sync.firebasestorage.app',
  messagingSenderId: '970940007536',
  appId: '1:970940007536:web:b9ec1a0fae71982bf520b5',
  // The AI helper (js/ai.js, firebase/functions). Its Claude key is kept on that server, never here. Empty = no AI in the app.
  aiUrl: 'https://us-east1-setlist-log-sync.cloudfunctions.net/ai',
  // The one account whose weekly totals are published for a home-screen widget (js/widget.js), as a one-way
  // fingerprint (SHA-256) of its id: enough to recognise the account, but the id can't be worked out from it.
  widgetOwner: 'o0xJlgs1e3qIllmHBXhHa7v0d5BV7j7uS3SjqsqMEqc=',
  // Google's public id for this app's sign-in, and the app addresses Google may send a person back to
  // after they sign in on Google's own page. Each address must also be listed on that id in the Google
  // Cloud console (Credentials → the Web client → Authorized redirect URIs), or Google shows an error.
  googleClientId: '970940007536-1kqedm4r6k4mohc95foldem7ru6hfffo.apps.googleusercontent.com',
  signInReturn: ['https://cafe100elm.github.io/setlist/', 'http://localhost:8817/'],
};
