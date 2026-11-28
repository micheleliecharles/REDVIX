# REDVIX — Plateforme de Streaming (PDG Kirikou)

## 1. Configuration de votre projet Firebase
1. Rendez-vous sur la [Console Firebase](https://console.firebase.google.com/) et créez un projet nommé `redvix`.
2. Activez **Authentication** -> Méthodes de connexion :
   - **Adresse e-mail / Mot de passe**
   - **Google**
3. Activez **Cloud Firestore** (en mode production) et **Firebase Storage**.
4. Copiez la configuration de votre application Web Firebase dans `js/firebase-config.js` (remplacer `apiKey`, `authDomain`, `projectId`, etc.).

## 2. Déploiement des Cloud Functions (OTP E-mail & Auth Admin 277227)
1. Installez Firebase CLI : `npm install -g firebase-tools`
2. Connectez-vous : `firebase login`
3. Dans le dossier `functions/`, installez les dépendances :
   ```bash
   cd functions && npm install && cd ..
