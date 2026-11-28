import { auth, db, functions } from "./firebase-config.js";
import {
  signInWithCustomToken,
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { httpsCallable } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-functions.js";
import {
  collection,
  doc,
  addDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  getDocs,
  onSnapshot,
  query,
  orderBy,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { DEMO_CATALOG } from "./seed-data.js";

const verifyAdminAccess = httpsCallable(functions, "verifyAdminAccess");
const changeAdminPassword = httpsCallable(functions, "changeAdminPassword");

let allMovies = [];
let allSeries = [];
let allUsers = [];

// Journalisation des actions admin dans Firestore
async function logAdminAction(actionText) {
  await addDoc(collection(db, "admin_logs"), {
    action: actionText,
    actor: "PDG Kirikou",
    timestamp: serverTimestamp()
  });
}

// 1. CONNEXION ADMINISTRATEUR SÉCURISÉE (Vérification côté serveur du mot de passe 277227)
document.getElementById("adminLoginForm").onsubmit = async (e) => {
  e.preventDefault();
  const errBox = document.getElementById("adminLoginError");
  const btn = document.getElementById("adminLoginSubmitBtn");
  errBox.classList.add("hidden");
  btn.disabled = true;

  const password = document.getElementById("adminPassInput").value;
  try {
    const res = await verifyAdminAccess({ password });
    await signInWithCustomToken(auth, res.data.token);
  } catch (err) {
    errBox.textContent = err.message || "Accès refusé.";
    errBox.classList.remove("hidden");
  } finally {
    btn.disabled = false;
  }
};

// Vérification du Custom Claim Admin Firebase
onAuthStateChanged(auth, async (user) => {
  if (!user) {
    document.getElementById("adminLoginScreen").classList.remove("hidden");
    document.getElementById("adminDashboardApp").classList.add("hidden");
    return;
  }

  const tokenResult = await user.getIdTokenResult();
  if (tokenResult.claims.admin === true) {
    document.getElementById("adminLoginScreen").classList.add("hidden");
    document.getElementById("adminDashboardApp").classList.remove("hidden");
    initRealtimeAdminListeners();
  } else {
    await signOut(auth);
  }
});

document.getElementById("adminLogoutBtn").onclick = async () => {
  await signOut(auth);
};

// Navigation par onglets Sidebar
document.querySelectorAll(".side-link").forEach((btn) => {
  btn.onclick = () => {
    document.querySelectorAll(".side-link").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    const tab = btn.dataset.tab;
    document.getElementById("currentTabTitle").textContent = btn.textContent.trim();
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.add("hidden"));
    document.getElementById(`tab-${tab}`).classList.remove("hidden");
  };
});

// 2. ÉCOUTE TEMPS RÉEL DE TOUTE LA BASE DE DONNÉES
function initRealtimeAdminListeners() {
  // Films
  onSnapshot(collection(db, "movies"), (snap) => {
    allMovies = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderMoviesTable();
    renderCurationTable();
    updateDashboardStats();
  });

  // Séries
  onSnapshot(collection(db, "series"), (snap) => {
    allSeries = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderSeriesManager();
    renderCurationTable();
    updateDashboardStats();
  });

  // Utilisateurs
  onSnapshot(query(collection(db, "users"), orderBy("createdAt", "desc")), (snap) => {
    allUsers = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderUsersTable();
    updateDashboardStats();
  });

  // Logs Admin
  onSnapshot(query(collection(db, "admin_logs"), orderBy("timestamp", "desc")), (snap) => {
    const logs = snap.docs.map((d) => d.data());
    const renderLogs = (containerId, limit = 50) => {
      const el = document.getElementById(containerId);
      el.innerHTML = logs
        .slice(0, limit)
        .map((l) => {
          const dateStr = l.timestamp?.toDate ? l.timestamp.toDate().toLocaleString("fr-FR") : "À l'instant";
          return `<div><span>${l.action}</span><span style="color:#888;">${dateStr}</span></div>`;
        })
        .join("");
    };
    renderLogs("recentLogsList", 6);
    renderLogs("fullLogsList", 50);
  });

  // Commentaires
  onSnapshot(query(collection(db, "comments"), orderBy("createdAt", "desc")), (snap) => {
    const el = document.getElementById("adminCommentsList");
    el.innerHTML = "";
    snap.docs.forEach((d) => {
      const c = d.data();
      const row = document.createElement("div");
      row.innerHTML = `<span><strong>${c.authorName}</strong> : ${c.text}</span>`;
      const delBtn = document.createElement("button");
      delBtn.className = "btn btn-primary btn-sm";
      delBtn.textContent = "Supprimer";
      delBtn.onclick = async () => {
        if (confirm("Supprimer ce commentaire ?")) {
          await deleteDoc(doc(db, "comments", d.id));
          await logAdminAction(`Suppression d'un commentaire de ${c.authorName}`);
        }
      };
      row.appendChild(delBtn);
      el.appendChild(row);
    });
  });
}

// 3. STATISTIQUES RÉELLES DU TABLEAU DE BORD
async function updateDashboardStats() {
  document.getElementById("statTotalUsers").textContent = allUsers.length;
  document.getElementById("statVerifiedUsers").textContent = allUsers.filter((u) => u.verified).length;
  document.getElementById("statPublishedMovies").textContent = allMovies.filter((m) => m.status === "published").length;
  document.getElementById("statPublishedSeries").textContent = allSeries.filter((s) => s.status === "published").length;

  let totalViews = 0;
  let totalDownloads = 0;
  allMovies.forEach((m) => {
    totalViews += m.views || 0;
    if (m.downloadUrl) totalDownloads++;
  });
  allSeries.forEach((s) => {
    totalViews += s.views || 0;
  });

  document.getElementById("statTotalViews").textContent = totalViews;
  document.getElementById("statDownloadsCount").textContent = totalDownloads;

  // Comptage réel des épisodes publiés
  let epCount = 0;
  for (const s of allSeries) {
    const seasonsSnap = await getDocs(collection(db, "series", s.id, "seasons"));
    for (const sea of seasonsSnap.docs) {
      const epsSnap = await getDocs(collection(db, "series", s.id, "seasons", sea.id, "episodes"));
      epCount += epsSnap.size;
    }
  }
  document.getElementById("statTotalEpisodes").textContent = epCount;

  // Derniers inscrits
  const recentEl = document.getElementById("recentUsersList");
  recentEl.innerHTML = allUsers
    .slice(0, 6)
    .map((u) => `<div><span>${u.firstName} ${u.lastName} (${u.email})</span><span style="color:#46d369;">${u.provider}</span></div>`)
    .join("");
}

// Importation en 1 clic du catalogue de démonstration dans Firestore
document.getElementById("seedDemoCatalogBtn").onclick = async () => {
  if (!confirm("Importer les 12 titres de démonstration dans la base Firestore ?")) return;
  for (const item of DEMO_CATALOG) {
    const { id, seasons, ...payload } = item;
    await setDoc(doc(db, "series", id), { ...payload, createdAt: serverTimestamp() }, { merge: true });
    if (seasons && seasons.length > 0) {
      for (const s of seasons) {
        const sRef = doc(db, "series", id, "seasons", `season_${s.number}`);
        await setDoc(sRef, { number: s.number, status: s.status });
        for (const ep of s.episodes) {
          await setDoc(doc(db, "series", id, "seasons", `season_${s.number}`, "episodes", `ep_${ep.number}`), ep);
        }
      }
    }
  }
  await logAdminAction("Importation du catalogue de démonstration (12 séries)");
  alert("Catalogue importé et synchronisé avec le site principal !");
};

// 4. GESTION DES FILMS (AJOUT, MODIFICATION, SUPPRESSION, PUBLICATION)
document.getElementById("openAddMovieBtn").onclick = () => {
  document.getElementById("movieForm").reset();
  document.getElementById("movieIdField").value = "";
  document.getElementById("movieModalTitle").textContent = "Ajouter un film";
  document.getElementById("movieFormModal").classList.remove("hidden");
};
document.getElementById("closeMovieModal").onclick = () => document.getElementById("movieFormModal").classList.add("hidden");

document.getElementById("movieForm").onsubmit = async (e) => {
  e.preventDefault();
  const id = document.getElementById("movieIdField").value;
  const data = {
    type: "movie",
    title: document.getElementById("movieTitle").value.trim(),
    poster: document.getElementById("moviePoster").value.trim(),
    backdrop: document.getElementById("movieBackdrop").value.trim() || document.getElementById("moviePoster").value.trim(),
    description: document.getElementById("movieDesc").value.trim(),
    year: Number(document.getElementById("movieYear").value),
    duration: document.getElementById("movieDuration").value.trim(),
    country: document.getElementById("movieCountry").value.trim(),
    genres: document.getElementById("movieGenres").value.split(",").map((g) => g.trim()).filter(Boolean),
    trailerUrl: document.getElementById("movieTrailer").value.trim(),
    videoUrl: document.getElementById("movieVideoUrl").value.trim(),
    downloadUrl: document.getElementById("movieDownloadUrl").value.trim(),
    status: document.getElementById("movieStatus").value,
    featured: document.getElementById("movieFeatured").value === "true",
    isNew: true,
    isPopular: true,
    isDemo: false,
    updatedAt: serverTimestamp()
  };

  if (id) {
    await updateDoc(doc(db, "movies", id), data);
    await logAdminAction(`Modification du film : ${data.title}`);
  } else {
    data.createdAt = serverTimestamp();
    data.views = 0;
    await addDoc(collection(db, "movies"), data);
    await logAdminAction(`Ajout du film : ${data.title}`);
  }
  document.getElementById("movieFormModal").classList.add("hidden");
};

function renderMoviesTable() {
  const tbody = document.getElementById("moviesTableBody");
  const q = document.getElementById("searchMovieAdmin").value.toLowerCase();
  const sort = document.getElementById("sortMoviesAdmin").value;

  let list = allMovies.filter((m) => m.title.toLowerCase().includes(q));
  if (sort === "published") list = list.filter((m) => m.status === "published");
  if (sort === "draft") list = list.filter((m) => m.status === "draft");
  if (sort === "title") list.sort((a, b) => a.title.localeCompare(b.title));

  tbody.innerHTML = "";
  list.forEach((m) => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td><img src="${m.poster}" class="table-poster"></td>
      <td><strong>${m.title}</strong></td>
      <td>${m.year || "-"}</td>
      <td>${(m.genres || []).join(", ")}</td>
      <td><span class="status-pill ${m.status === "published" ? "pill-green" : "pill-red"}">${m.status === "published" ? "Publié" : "Brouillon"}</span></td>
      <td>${m.featured ? "Oui" : "Non"}</td>
      <td>
        <button class="btn btn-outline btn-sm edit-m">Modifier</button>
        <button class="btn btn-outline btn-sm toggle-m">${m.status === "published" ? "Masquer" : "Publier"}</button>
        <button class="btn btn-primary btn-sm del-m">Supprimer</button>
      </td>
    `;
    tr.querySelector(".edit-m").onclick = () => {
      document.getElementById("movieIdField").value = m.id;
      document.getElementById("movieTitle").value = m.title;
      document.getElementById("moviePoster").value = m.poster;
      document.getElementById("movieBackdrop").value = m.backdrop || "";
      document.getElementById("movieDesc").value = m.description;
      document.getElementById("movieYear").value = m.year;
      document.getElementById("movieDuration").value = m.duration;
      document.getElementById("movieCountry").value = m.country;
      document.getElementById("movieGenres").value = (m.genres || []).join(", ");
      document.getElementById("movieTrailer").value = m.trailerUrl || "";
      document.getElementById("movieVideoUrl").value = m.videoUrl || "";
      document.getElementById("movieDownloadUrl").value = m.downloadUrl || "";
      document.getElementById("movieStatus").value = m.status;
      document.getElementById("movieFeatured").value = String(Boolean(m.featured));
      document.getElementById("movieModalTitle").textContent = "Modifier le film";
      document.getElementById("movieFormModal").classList.remove("hidden");
    };
    tr.querySelector(".toggle-m").onclick = async () => {
      const next = m.status === "published" ? "draft" : "published";
      await updateDoc(doc(db, "movies", m.id), { status: next });
      await logAdminAction(`Changement statut film (${m.title}) -> ${next}`);
    };
    tr.querySelector(".del-m").onclick = async () => {
      if (confirm(`Confirmer la suppression définitive du film "${m.title}" ?`)) {
        await deleteDoc(doc(db, "movies", m.id));
        await logAdminAction(`Suppression du film : ${m.title}`);
      }
    };
    tbody.appendChild(tr);
  });
}

document.getElementById("searchMovieAdmin").oninput = renderMoviesTable;
document.getElementById("sortMoviesAdmin").onchange = renderMoviesTable;

// 5. GESTION DES SÉRIES, SAISONS & ÉPISODES
document.getElementById("openAddSeriesBtn").onclick = () => {
  document.getElementById("seriesForm").reset();
  document.getElementById("seriesIdField").value = "";
  document.getElementById("seriesFormModal").classList.remove("hidden");
};
document.getElementById("closeSeriesModal").onclick = () => document.getElementById("seriesFormModal").classList.add("hidden");
document.getElementById("closeEpisodeModal").onclick = () => document.getElementById("episodeFormModal").classList.add("hidden");

document.getElementById("seriesForm").onsubmit = async (e) => {
  e.preventDefault();
  const id = document.getElementById("seriesIdField").value;
  const data = {
    type: "series",
    title: document.getElementById("seriesTitle").value.trim(),
    poster: document.getElementById("seriesPoster").value.trim(),
    backdrop: document.getElementById("seriesBackdrop").value.trim() || document.getElementById("seriesPoster").value.trim(),
    description: document.getElementById("seriesDesc").value.trim(),
    year: Number(document.getElementById("seriesYear").value),
    country: document.getElementById("seriesCountry").value.trim(),
    genres: document.getElementById("seriesGenres").value.split(",").map((g) => g.trim()).filter(Boolean),
    trailerUrl: document.getElementById("seriesTrailer").value.trim(),
    status: document.getElementById("seriesStatus").value,
    isNew: true,
    isPopular: true,
    isDemo: false
  };

  if (id) {
    await updateDoc(doc(db, "series", id), data);
    await logAdminAction(`Modification série : ${data.title}`);
  } else {
    data.createdAt = serverTimestamp();
    data.seasonsCount = 0;
    data.views = 0;
    await addDoc(collection(db, "series"), data);
    await logAdminAction(`Création série : ${data.title}`);
  }
  document.getElementById("seriesFormModal").classList.add("hidden");
};

async function renderSeriesManager() {
  const stack = document.getElementById("seriesManagerList");
  stack.innerHTML = "";

  for (const s of allSeries) {
    const card = document.createElement("div");
    card.className = "series-card-admin";
    card.innerHTML = `
      <div class="series-card-head">
        <div>
          <strong>${s.title}</strong> (${s.year}) — <span class="status-pill ${s.status === "published" ? "pill-green" : "pill-red"}">${s.status}</span>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn btn-primary btn-sm add-season-btn">+ AJOUTER UNE SAISON</button>
          <button class="btn btn-outline btn-sm edit-s-btn">Modifier</button>
          <button class="btn btn-outline btn-sm del-s-btn">Supprimer</button>
        </div>
      </div>
      <div class="seasons-holder"></div>
    `;

    card.querySelector(".edit-s-btn").onclick = () => {
      document.getElementById("seriesIdField").value = s.id;
      document.getElementById("seriesTitle").value = s.title;
      document.getElementById("seriesPoster").value = s.poster;
      document.getElementById("seriesBackdrop").value = s.backdrop || "";
      document.getElementById("seriesDesc").value = s.description;
      document.getElementById("seriesYear").value = s.year;
      document.getElementById("seriesCountry").value = s.country;
      document.getElementById("seriesGenres").value = (s.genres || []).join(", ");
      document.getElementById("seriesTrailer").value = s.trailerUrl || "";
      document.getElementById("seriesStatus").value = s.status;
      document.getElementById("seriesFormModal").classList.remove("hidden");
    };

    card.querySelector(".del-s-btn").onclick = async () => {
      if (confirm(`Supprimer définitivement la série "${s.title}" ?`)) {
        await deleteDoc(doc(db, "series", s.id));
        await logAdminAction(`Suppression série : ${s.title}`);
      }
    };

    // Charger les saisons existantes
    const seasonsSnap = await getDocs(query(collection(db, "series", s.id, "seasons"), orderBy("number", "asc")));
    const nextSeasonNum = seasonsSnap.size + 1;

    card.querySelector(".add-season-btn").onclick = async () => {
      const seasonNum = prompt("Numéro de la nouvelle saison :", String(nextSeasonNum));
      if (!seasonNum) return;
      await addDoc(collection(db, "series", s.id, "seasons"), {
        number: Number(seasonNum),
        status: "published"
      });
      await updateDoc(doc(db, "series", s.id), { seasonsCount: seasonsSnap.size + 1 });
      await logAdminAction(`Ajout Saison ${seasonNum} à ${s.title}`);
      renderSeriesManager();
    };

    const holder = card.querySelector(".seasons-holder");
    for (const sDoc of seasonsSnap.docs) {
      const sea = sDoc.data();
      const sBlock = document.createElement("div");
      sBlock.className = "season-block";
      sBlock.innerHTML = `
        <div class="season-head">
          <strong>Saison ${sea.number} (${sea.status === "published" ? "Publiée" : "Masquée"})</strong>
          <div style="display:flex;gap:6px;">
            <button class="btn btn-primary btn-sm add-ep-btn">+ AJOUTER UN ÉPISODE</button>
            <button class="btn btn-outline btn-sm toggle-sea-btn">${sea.status === "published" ? "Masquer" : "Publier"}</button>
            <button class="btn btn-outline btn-sm del-sea-btn">Supprimer saison</button>
          </div>
        </div>
        <div class="eps-list"></div>
      `;

      sBlock.querySelector(".toggle-sea-btn").onclick = async () => {
        const next = sea.status === "published" ? "draft" : "published";
        await updateDoc(doc(db, "series", s.id, "seasons", sDoc.id), { status: next });
        renderSeriesManager();
      };

      sBlock.querySelector(".del-sea-btn").onclick = async () => {
        if (confirm(`Supprimer la Saison ${sea.number} de ${s.title} ?`)) {
          await deleteDoc(doc(db, "series", s.id, "seasons", sDoc.id));
          renderSeriesManager();
        }
      };

      const epsSnap = await getDocs(query(collection(db, "series", s.id, "seasons", sDoc.id, "episodes"), orderBy("number", "asc")));

      sBlock.querySelector(".add-ep-btn").onclick = () => {
        document.getElementById("episodeForm").reset();
        document.getElementById("epSeriesId").value = s.id;
        document.getElementById("epSeasonId").value = sDoc.id;
        document.getElementById("epIdField").value = "";
        document.getElementById("epSeasonNum").value = sea.number;
        document.getElementById("epNumber").value = epsSnap.size + 1;
        document.getElementById("episodeModalTitle").textContent = `${s.title} — Saison ${sea.number} : Nouvel épisode`;
        document.getElementById("episodeFormModal").classList.remove("hidden");
      };

      const epsList = sBlock.querySelector(".eps-list");
      epsSnap.docs.forEach((eDoc) => {
        const ep = eDoc.data();
        const epRow = document.createElement("div");
        epRow.className = "ep-admin-row";
        epRow.innerHTML = `
          <span>Épisode ${ep.number} : <strong>${ep.title}</strong> (${ep.duration || ""})</span>
          <div style="display:flex;gap:6px;">
            <button class="btn btn-outline btn-sm edit-ep-btn">Modifier</button>
            <button class="btn btn-primary btn-sm del-ep-btn">Supprimer</button>
          </div>
        `;
        epRow.querySelector(".edit-ep-btn").onclick = () => {
          document.getElementById("epSeriesId").value = s.id;
          document.getElementById("epSeasonId").value = sDoc.id;
          document.getElementById("epIdField").value = eDoc.id;
          document.getElementById("epSeasonNum").value = sea.number;
          document.getElementById("epNumber").value = ep.number;
          document.getElementById("epTitle").value = ep.title;
          document.getElementById("epDuration").value = ep.duration || "";
          document.getElementById("epDesc").value = ep.description || "";
          document.getElementById("epThumbnail").value = ep.thumbnail || "";
          document.getElementById("epVideoUrl").value = ep.videoUrl || "";
          document.getElementById("epDownloadUrl").value = ep.downloadUrl || "";
          document.getElementById("epStatus").value = ep.status || "published";
          document.getElementById("episodeFormModal").classList.remove("hidden");
        };
        epRow.querySelector(".del-ep-btn").onclick = async () => {
          if (confirm(`Supprimer l'épisode ${ep.number} ?`)) {
            await deleteDoc(doc(db, "series", s.id, "seasons", sDoc.id, "episodes", eDoc.id));
            renderSeriesManager();
          }
        };
        epsList.appendChild(epRow);
      });

      holder.appendChild(sBlock);
    }

    stack.appendChild(card);
  }
}

document.getElementById("episodeForm").onsubmit = async (e) => {
  e.preventDefault();
  const sId = document.getElementById("epSeriesId").value;
  const seaId = document.getElementById("epSeasonId").value;
  const epId = document.getElementById("epIdField").value;

  const epData = {
    seasonNumber: Number(document.getElementById("epSeasonNum").value),
    number: Number(document.getElementById("epNumber").value),
    title: document.getElementById("epTitle").value.trim(),
    duration: document.getElementById("epDuration").value.trim(),
    description: document.getElementById("epDesc").value.trim(),
    thumbnail: document.getElementById("epThumbnail").value.trim(),
    videoUrl: document.getElementById("epVideoUrl").value.trim(),
    downloadUrl: document.getElementById("epDownloadUrl").value.trim(),
    status: document.getElementById("epStatus").value
  };

  if (epId) {
    await updateDoc(doc(db, "series", sId, "seasons", seaId, "episodes", epId), epData);
    await logAdminAction(`Modification Épisode ${epData.number} (${epData.title})`);
  } else {
    await addDoc(collection(db, "series", sId, "seasons", seaId, "episodes"), epData);
    await logAdminAction(`Ajout Épisode ${epData.number} (${epData.title})`);
  }
  document.getElementById("episodeFormModal").classList.add("hidden");
  renderSeriesManager();
};

// 6. GESTION DES UTILISATEURS (SANS JAMAIS AFFICHER MOT DE PASSE NI OTP)
function renderUsersTable() {
  const tbody = document.getElementById("usersTableBody");
  const q = document.getElementById("searchUserAdmin").value.toLowerCase();
  document.getElementById("usersTabTotal").textContent = allUsers.length;

  const filtered = allUsers.filter(
    (u) =>
      `${u.firstName} ${u.lastName}`.toLowerCase().includes(q) ||
      (u.email || "").toLowerCase().includes(q)
  );

  tbody.innerHTML = "";
  filtered.forEach((u) => {
    const dateStr = u.createdAt?.toDate ? u.createdAt.toDate().toLocaleDateString("fr-FR") : "-";
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td><strong>${u.firstName || ""} ${u.lastName || ""}</strong></td>
      <td>${u.email}</td>
      <td>${dateStr}</td>
      <td><span class="status-pill ${u.verified ? "pill-green" : "pill-red"}">${u.verified ? "Vérifié" : "Non vérifié"}</span></td>
      <td>${u.provider === "google" ? "Google" : "E-mail"}</td>
      <td><span class="status-pill ${u.blocked ? "pill-red" : "pill-green"}">${u.blocked ? "Bloqué" : "Actif"}</span></td>
      <td>
        <button class="btn btn-outline btn-sm block-u-btn">${u.blocked ? "Débloquer" : "Bloquer"}</button>
        <button class="btn btn-primary btn-sm del-u-btn">Supprimer</button>
      </td>
    `;
    tr.querySelector(".block-u-btn").onclick = async () => {
      const nextState = !u.blocked;
      await updateDoc(doc(db, "users", u.id), { blocked: nextState });
      await logAdminAction(`${nextState ? "Blocage" : "Déblocage"} du compte : ${u.email}`);
    };
    tr.querySelector(".del-u-btn").onclick = async () => {
      if (confirm(`Supprimer le profil utilisateur de ${u.email} ?`)) {
        await deleteDoc(doc(db, "users", u.id));
        await logAdminAction(`Suppression du compte utilisateur : ${u.email}`);
      }
    };
    tbody.appendChild(tr);
  });
}

document.getElementById("searchUserAdmin").oninput = renderUsersTable;

// 7. GESTION BANNIÈRES, NOUVEAUTÉS & POPULAIRES
function renderCurationTable() {
  const tbody = document.getElementById("curationTableBody");
  const combined = [
    ...allMovies.map((m) => ({ ...m, col: "movies" })),
    ...allSeries.map((s) => ({ ...s, col: "series" }))
  ];
  tbody.innerHTML = "";
  combined.forEach((item) => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td><strong>${item.title}</strong></td>
      <td>${item.col === "movies" ? "Film" : "Série"}</td>
      <td><input type="checkbox" class="chk-feat" ${item.featured ? "checked" : ""}></td>
      <td><input type="checkbox" class="chk-new" ${item.isNew ? "checked" : ""}></td>
      <td><input type="checkbox" class="chk-pop" ${item.isPopular ? "checked" : ""}></td>
    `;
    tr.querySelector(".chk-feat").onchange = (e) => updateDoc(doc(db, item.col, item.id), { featured: e.target.checked });
    tr.querySelector(".chk-new").onchange = (e) => updateDoc(doc(db, item.col, item.id), { isNew: e.target.checked });
    tr.querySelector(".chk-pop").onchange = (e) => updateDoc(doc(db, item.col, item.id), { isPopular: e.target.checked });
    tbody.appendChild(tr);
  });
}

// 8. PARAMÈTRES GÉNÉRAUX & CHANGEMENT DE MOT DE PASSE ADMIN
document.getElementById("saveGeneralSettingsBtn").onclick = async () => {
  const commentsEnabled = document.getElementById("toggleCommentsSetting").checked;
  await setDoc(doc(db, "settings", "general"), { commentsEnabled }, { merge: true });
  await logAdminAction(`Mise à jour paramètres du site (Commentaires: ${commentsEnabled})`);
  alert("Paramètres enregistrés.");
};

document.getElementById("changeAdminPassForm").onsubmit = async (e) => {
  e.preventDefault();
  const currentPassword = document.getElementById("currentAdminPass").value;
  const newPassword = document.getElementById("newAdminPass").value;
  try {
    await changeAdminPassword({ currentPassword, newPassword });
    document.getElementById("changeAdminPassForm").reset();
    alert("Mot de passe administrateur modifié avec succès.");
  } catch (err) {
    alert(err.message);
  }
};
