import { db } from "./firebase-config.js";
import {
  collection,
  doc,
  getDocs,
  getDoc,
  setDoc,
  deleteDoc,
  addDoc,
  onSnapshot,
  query,
  orderBy,
  serverTimestamp,
  increment,
  updateDoc
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { DEMO_CATALOG } from "./seed-data.js";

// Écoute temps réel des films et séries publiés
export function subscribeToCatalog(onUpdate) {
  let moviesList = [];
  let seriesList = [];

  const emit = () => {
    const combined = [...moviesList, ...seriesList].filter(
      (item) => item.status === "published"
    );
    // Si la base Firestore est encore vide, afficher le catalogue de démonstration
    if (combined.length === 0) {
      onUpdate(DEMO_CATALOG);
    } else {
      onUpdate(combined);
    }
  };

  const unsubMovies = onSnapshot(collection(db, "movies"), (snap) => {
    moviesList = snap.docs.map((d) => ({ id: d.id, type: "movie", ...d.data() }));
    emit();
  }, (err) => {
    console.warn("Lecture Firestore movies (mode démo actif) :", err.message);
    onUpdate(DEMO_CATALOG);
  });

  const unsubSeries = onSnapshot(collection(db, "series"), (snap) => {
    seriesList = snap.docs.map((d) => ({ id: d.id, type: "series", ...d.data() }));
    emit();
  }, () => {});

  return () => {
    unsubMovies();
    unsubSeries();
  };
}

// Charger les saisons et épisodes d'une série
export async function getSeriesSeasonsAndEpisodes(seriesItem) {
  if (seriesItem.isDemo && seriesItem.seasons) {
    return seriesItem.seasons;
  }
  const seasonsSnap = await getDocs(
    query(collection(db, "series", seriesItem.id, "seasons"), orderBy("number", "asc"))
  );
  const seasons = [];
  for (const sDoc of seasonsSnap.docs) {
    const sData = sDoc.data();
    if (sData.status !== "published") continue;
    const epSnap = await getDocs(
      query(collection(db, "series", seriesItem.id, "seasons", sDoc.id, "episodes"), orderBy("number", "asc"))
    );
    const episodes = epSnap.docs
      .map((e) => ({ id: e.id, ...e.data() }))
      .filter((e) => e.status === "published");
    seasons.push({ id: sDoc.id, ...sData, episodes });
  }
  return seasons;
}

// Ma liste (Favoris)
export function subscribeWatchlist(uid, callback) {
  return onSnapshot(collection(db, "users", uid, "watchlist"), (snap) => {
    callback(snap.docs.map((d) => d.id));
  });
}

export async function toggleWatchlistItem(uid, itemId, isCurrentlyInList) {
  const ref = doc(db, "users", uid, "watchlist", itemId);
  if (isCurrentlyInList) {
    await deleteDoc(ref);
    return false;
  } else {
    await setDoc(ref, { addedAt: serverTimestamp() });
    return true;
  }
}

// Historique de lecture & Reprise automatique
export function subscribeWatchHistory(uid, callback) {
  return onSnapshot(
    query(collection(db, "users", uid, "history"), orderBy("updatedAt", "desc")),
    (snap) => {
      callback(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    }
  );
}

export async function saveWatchProgress(uid, contentId, progressSeconds, durationSeconds, meta = {}) {
  if (!uid || !contentId) return;
  await setDoc(
    doc(db, "users", uid, "history", contentId),
    {
      contentId,
      progressSeconds,
      durationSeconds,
      ...meta,
      updatedAt: serverTimestamp()
    },
    { merge: true }
  );
}

export async function getWatchProgress(uid, contentId) {
  if (!uid || !contentId) return 0;
  const snap = await getDoc(doc(db, "users", uid, "history", contentId));
  return snap.exists() ? snap.data().progressSeconds || 0 : 0;
}

// Incrémenter les statistiques réelles de visionnage
export async function recordViewStat(item) {
  if (item.isDemo) return;
  const colName = item.type === "series" ? "series" : "movies";
  try {
    await updateDoc(doc(db, colName, item.id), {
      views: increment(1)
    });
  } catch (_) {}
}

// Commentaires
export async function getComments(contentId) {
  const snap = await getDocs(
    query(collection(db, "comments"), orderBy("createdAt", "desc"))
  );
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((c) => c.contentId === contentId);
}

export async function addComment(uid, authorName, contentId, text) {
  await addDoc(collection(db, "comments"), {
    uid,
    authorName,
    contentId,
    text: text.trim(),
    createdAt: serverTimestamp()
  });
}

// Paramètres globaux du site
export function subscribeSiteSettings(callback) {
  return onSnapshot(doc(db, "settings", "general"), (snap) => {
    callback(snap.exists() ? snap.data() : { commentsEnabled: true, siteTitle: "REDVIX" });
  });
}
