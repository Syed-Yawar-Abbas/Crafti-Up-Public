# Crafti-Up

A Google Colab notebook for working with and publishing this project to GitHub.

## Firebase web app

`firebase-config.js` contains the Firebase web SDK configuration for the
`crafti-up` project. In a JavaScript app, install the Firebase SDK and import
the configuration when initializing Firebase:

```js
import { initializeApp } from "firebase/app";
import { firebaseConfig } from "./firebase-config.js";

export const app = initializeApp(firebaseConfig);
```

The web configuration is intended to be included in client-side code; it is
not a Firebase Admin credential. Protect data with Firebase Security Rules and
restrict the API key in Google Cloud as appropriate. Firebase Authentication,
Firestore, and other services must be enabled and configured separately.

The duplicate Analytics web-stream warning does not prevent Firebase SDK setup.
`measurementId` is optional; do not create another Analytics stream for the
same app ID.

## Connect Colab

1. Open `Crafti-Up-Colab.ipynb` in Google Colab.
2. In Colab, open **Secrets** and add `GITHUB_TOKEN` with a GitHub fine-grained personal access token that can write contents for this repository.
3. Run the cells in order.

The notebook can clone this repository into `/content/Crafti-Up`, preserve the live Colab project files, and optionally push selected project files back to GitHub.

The notebook does not upload database files.
