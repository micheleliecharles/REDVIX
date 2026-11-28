const { onCall, HttpsError } = require("firebase-functions/v2/https");
const admin = require("firebase-admin");
const nodemailer = require("nodemailer");
const bcrypt = require("bcryptjs");
const crypto = require("crypto");

admin.initializeApp();
const db = admin.firestore();

// Configuration SMTP (À renseigner via Firebase Secrets ou variables d'environnement)
// Ex: firebase functions:secrets:set SMTP_USER et SMTP_PASS
function getTransporter() {
  return nodemailer.createTransport({
    service: "gmail",
    auth: {
      user: process.env.SMTP_USER || "votre-email@gmail.com",
      pass: process.env.SMTP_PASS || "votre-mot-de-passe-application"
    }
  });
}

// 1. ENVOI D'UN CODE OTP À 6 CHIFFRES
exports.sendEmailOTP = onCall(async (request) => {
  const { email, firstName, lang } = request.data;
  if (!email) {
    throw new HttpsError("invalid-argument", "Adresse e-mail requise.");
  }

  const normalizedEmail = email.trim().toLowerCase();
  const otpRef = db.collection("otp_codes").doc(normalizedEmail);
  const existingDoc = await otpRef.get();

  // Protection anti-spam : minimum 45 secondes entre deux envois
  if (existingDoc.exists) {
    const data = existingDoc.data();
    const now = Date.now();
    if (data.lastSentAt && now - data.lastSentAt < 45000) {
      throw new HttpsError("resource-exhausted", "Veuillez patienter 45 secondes avant de renvoyer un code.");
    }
    if (data.resendCount >= 5 && now - data.firstSentAt < 3600000) {
      throw new HttpsError("resource-exhausted", "Trop de demandes de code. Réessayez dans 1 heure.");
    }
  }

  // Génération cryptographique à 6 chiffres
  const code = crypto.randomInt(100000, 999999).toString();
  const codeHash = await bcrypt.hash(code, 10);
  const now = Date.now();
  const expiresAt = now + 10 * 60 * 1000; // Expire dans 10 minutes

  await otpRef.set({
    codeHash,
    expiresAt,
    attempts: 0,
    lastSentAt: now,
    firstSentAt: existingDoc.exists ? existingDoc.data().firstSentAt : now,
    resendCount: existingDoc.exists ? (existingDoc.data().resendCount || 0) + 1 : 1
  });

  const subjects = {
    fr: `REDVIX - Votre code de vérification : ${code}`,
    en: `REDVIX - Your verification code: ${code}`,
    es: `REDVIX - Tu código de verificación: ${code}`
  };

  const mailOptions = {
    from: `"REDVIX Streaming" <${process.env.SMTP_USER || "noreply@redvix.com"}>`,
    to: normalizedEmail,
    subject: subjects[lang] || subjects.fr,
    html: `
      <div style="background:#0a0a0a;color:#ffffff;font-family:Arial,sans-serif;padding:30px;border-radius:10px;max-width:500px;margin:auto;border:1px solid #e50914;">
        <div style="text-align:center;margin-bottom:20px;">
          <img src="https://i.ibb.co/bMWRdFKX/file-00000000eb948212885087c19e44c797.png" alt="REDVIX" style="height:45px;">
        </div>
        <h2 style="color:#e50914;text-align:center;">Vérification de votre compte</h2>
        <p>Bonjour <strong>${firstName || ""}</strong>,</p>
        <p>Voici votre code de sécurité à 6 chiffres pour activer votre accès REDVIX :</p>
        <div style="background:#181818;border:1px dashed #e50914;padding:15px;text-align:center;font-size:32px;font-weight:bold;letter-spacing:8px;color:#ffffff;margin:20px 0;">
          ${code}
        </div>
        <p style="color:#aaaaaa;font-size:12px;">Ce code expire dans 10 minutes. Ne le partagez avec personne.</p>
      </div>
    `
  };

  try {
    await getTransporter().sendMail(mailOptions);
    return { success: true, expiresAt };
  } catch (err) {
    console.error("Erreur envoi email OTP:", err);
    throw new HttpsError("internal", "Impossible d'envoyer l'e-mail de vérification. Vérifiez la configuration SMTP.");
  }
});

// 2. VÉRIFICATION DU CODE OTP
exports.verifyEmailOTP = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Utilisateur non authentifié.");
  }

  const { email, code } = request.data;
  if (!email || !code) {
    throw new HttpsError("invalid-argument", "E-mail et code requis.");
  }

  const normalizedEmail = email.trim().toLowerCase();
  const otpRef = db.collection("otp_codes").doc(normalizedEmail);
  const otpDoc = await otpRef.get();

  if (!otpDoc.exists) {
    throw new HttpsError("not-found", "Aucun code trouvé. Demandez un nouvel envoi.");
  }

  const data = otpDoc.data();

  if (Date.now() > data.expiresAt) {
    await otpRef.delete();
    throw new HttpsError("deadline-exceeded", "Ce code a expiré. Veuillez en demander un nouveau.");
  }

  if (data.attempts >= 5) {
    await otpRef.delete();
    throw new HttpsError("resource-exhausted", "Nombre maximal de tentatives atteint. Demandez un nouveau code.");
  }

  const isValid = await bcrypt.compare(String(code).trim(), data.codeHash);

  if (!isValid) {
    await otpRef.update({ attempts: admin.firestore.FieldValue.increment(1) });
    throw new HttpsError("permission-denied", `Code incorrect. Tentatives restantes : ${4 - data.attempts}`);
  }

  // Code valide : activer l'utilisateur dans Auth et Firestore
  await admin.auth().updateUser(request.auth.uid, { emailVerified: true });
  await db.collection("users").doc(request.auth.uid).set({
    verified: true,
    verifiedAt: admin.firestore.FieldValue.serverTimestamp()
  }, { merge: true });

  await otpRef.delete();
  return { success: true };
});

// 3. CONNEXION ADMINISTRATEUR SÉCURISÉE (Mot de passe initial : 277227 hashé côté serveur)
exports.verifyAdminAccess = onCall(async (request) => {
  const { password } = request.data;
  if (!password) {
    throw new HttpsError("invalid-argument", "Mot de passe administrateur requis.");
  }

  const secRef = db.collection("admin_security").doc("master");
  const secDoc = await secRef.get();

  let passwordHash;
  if (!secDoc.exists) {
    // Initialisation automatique sécurisée du mot de passe initial 277227
    passwordHash = await bcrypt.hash("277227", 12);
    await secRef.set({
      passwordHash,
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    });
  } else {
    passwordHash = secDoc.data().passwordHash;
  }

  const isMatch = await bcrypt.compare(String(password), passwordHash);
  if (!isMatch) {
    throw new HttpsError("permission-denied", "Mot de passe administrateur invalide.");
  }

  // Créer ou récupérer le compte Admin Firebase dédié au PDG Kirikou
  const adminUid = "redvix_ceo_kirikou";
  try {
    await admin.auth().getUser(adminUid);
  } catch (e) {
    await admin.auth().createUser({
      uid: adminUid,
      displayName: "PDG Kirikou",
      email: "admin@redvix.com"
    });
  }

  // Attribuer le rôle Custom Claim "admin: true"
  await admin.auth().setCustomUserClaims(adminUid, { admin: true });
  const customToken = await admin.auth().createCustomToken(adminUid, { admin: true });

  await db.collection("admin_logs").add({
    action: "Connexion au panneau d'administration",
    actor: "PDG Kirikou",
    timestamp: admin.firestore.FieldValue.serverTimestamp()
  });

  return { token: customToken };
});

// 4. CHANGEMENT DU MOT DE PASSE ADMINISTRATEUR
exports.changeAdminPassword = onCall(async (request) => {
  if (!request.auth || request.auth.token.admin !== true) {
    throw new HttpsError("permission-denied", "Accès réservé à l'administrateur.");
  }

  const { currentPassword, newPassword } = request.data;
  if (!currentPassword || !newPassword || newPassword.length < 6) {
    throw new HttpsError("invalid-argument", "Le nouveau mot de passe doit contenir au moins 6 caractères.");
  }

  const secRef = db.collection("admin_security").doc("master");
  const secDoc = await secRef.get();
  const isMatch = await bcrypt.compare(String(currentPassword), secDoc.data().passwordHash);

  if (!isMatch) {
    throw new HttpsError("permission-denied", "Mot de passe actuel incorrect.");
  }

  const newHash = await bcrypt.hash(String(newPassword), 12);
  await secRef.update({
    passwordHash: newHash,
    updatedAt: admin.firestore.FieldValue.serverTimestamp()
  });

  await db.collection("admin_logs").add({
    action: "Modification du mot de passe administrateur",
    actor: "PDG Kirikou",
    timestamp: admin.firestore.FieldValue.serverTimestamp()
  });

  return { success: true };
});
