# Crafti-Up

A Google Colab notebook for working with and publishing this project to GitHub.

## Firebase web app

`firebase-config.js` contains the Firebase web SDK configuration for the
`crafti-up` project. Install the Firebase SDK in your JavaScript app:

```sh
npm install firebase
```

Import `app` and `analytics` from `firebase.js` where needed. `analytics` is a
promise that resolves to the Analytics instance when supported, or `null` when
the current environment does not support Analytics.

The web configuration is intended to be included in client-side code; it is
not a Firebase Admin credential. Protect data with Firebase Security Rules and
restrict the API key in Google Cloud as appropriate. Firebase Authentication,
Firestore, and other services must be enabled and configured separately.

The Firebase console currently reports that this app is not linked to a Google
Analytics stream. The SDK config includes a `measurementId`, but Analytics
reporting requires linking or creating a stream for this app in the Firebase
console. Until then, Firebase app initialization works independently; skip
Analytics if you do not want reporting.

## Connect Colab

1. Open `Crafti-Up-Colab.ipynb` in Google Colab.
2. In Colab, open **Secrets** and add `GITHUB_TOKEN` with a GitHub fine-grained personal access token that can write contents for this repository.
3. Run the cells in order.

The notebook can clone this repository into `/content/Crafti-Up`, preserve the live Colab project files, and optionally push selected project files back to GitHub.

The notebook does not upload database files.
