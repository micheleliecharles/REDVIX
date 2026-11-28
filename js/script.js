import {
  registerWithEmail,
  submitOTPCode,
  resendOTPCode,
  loginWithEmail,
  loginWithGoogle,
  resetUserPassword,
  logoutUser,
  observeAuth
} from "./auth.js";
import {
  subscribeToCatalog,
  getSeriesSeasonsAndEpisodes,
  subscribeWatchlist,
  toggleWatchlistItem,
  subscribeWatchHistory,
  saveWatchProgress,
  getWatchProgress,
  recordViewStat,
  getComments,
  addComment,
  subscribeSiteSettings
} from "./database.js";
import { applyTranslations, getCurrentLang, t } from "./i18n.js";

// État global de l'application
let currentUser = null;
let currentUserProfile = null;
let fullCatalog = [];
let userWatchlist = [];
let userHistory = [];
let selectedItem = null;
let pendingVerificationEmail = "";
let pendingVerificationFirstName = "";
let activeVideoContentId = null;
let siteSettings = { commentsEnabled: true };

const CATEGORIES = [
  { key: "Action", i18n: "cat_action" },
  { key: "Aventure", i18n: "cat_adventure" },
  { key: "Science-fiction", i18n: "cat_scifi" },
  { key: "Horreur", i18n: "cat_horror" },
  { key: "Romance", i18n: "cat_romance" },
  { key: "Drame", i18n: "cat_drama" },
  { key: "Comédie", i18n: "cat_comedy" },
  { key: "Thriller", i18n: "cat_thriller" },
  { key: "Animation", i18n: "cat_animation" }
];

function showToast(msg) {
  const toast = document.getElementById("toastNotification");
  toast.textContent = msg;
  toast.classList.remove("hidden");
  setTimeout(() => toast.classList.add("hidden"), 4000);
}

function showAuthAlert(msg) {
  const box = document.getElementById("authAlert");
  box.textContent = msg;
  box.classList.remove("hidden");
}

function clearAuthAlert() {
  document.getElementById("authAlert").classList.add("hidden");
}

// Initialisation de la langue mémorisée
function initLanguage() {
  const savedLang = getCurrentLang();
  applyTranslations(savedLang);
  document.querySelectorAll(".lang-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.lang === savedLang);
    btn.addEventListener("click", () => {
      const chosen = btn.dataset.lang;
      applyTranslations(chosen);
      document.querySelectorAll(".lang-btn").forEach((b) =>
        b.classList.toggle("active", b.dataset.lang === chosen)
      );
      renderCatalogSections();
      renderHero();
      updateAccountSettingsUI();
    });
  });
}

// Effet scroll navbar
window.addEventListener("scroll", () => {
  document.getElementById("navbar").classList.toggle("scrolled", window.scrollY > 40);
});

// Menu mobile
document.getElementById("mobileMenuBtn").addEventListener("click", () => {
  document.getElementById("navLinks").classList.toggle("open");
});

// Écoute de l'authentification Firebase
let unsubWatchlist = null;
let unsubHistory = null;

observeAuth((user, profile) => {
  currentUser = user;
  currentUserProfile = profile;

  const guestBox = document.getElementById("guestActions");
  const userBox = document.getElementById("userActions");

  if (unsubWatchlist) unsubWatchlist();
  if (unsubHistory) unsubHistory();

  if (user) {
    guestBox.classList.add("hidden");
    userBox.classList.remove("hidden");
    const displayName = profile?.firstName || user.displayName || user.email;
    document.getElementById("userDisplayName").textContent = displayName;

    unsubWatchlist = subscribeWatchlist(user.uid, (ids) => {
      userWatchlist = ids;
      renderCatalogSections();
    });

    unsubHistory = subscribeWatchHistory(user.uid, (items) => {
      userHistory = items;
      renderCatalogSections();
    });
  } else {
    guestBox.classList.remove("hidden");
    userBox.classList.add("hidden");
    userWatchlist = [];
    userHistory = [];
    renderCatalogSections();
  }
  updateAccountSettingsUI();
});

// Synchronisation temps réel avec Firestore (Films & Séries)
subscribeToCatalog((catalog) => {
  fullCatalog = catalog;
  renderHero();
  renderCatalogSections();
});

subscribeSiteSettings((settings) => {
  siteSettings = settings;
});

// Rendu de la bannière principale (Hero)
function renderHero() {
  if (!fullCatalog.length) return;
  const featuredItems = fullCatalog.filter((i) => i.featured);
  const heroItem = featuredItems[0] || fullCatalog[0];

  document.getElementById("heroBackdrop").style.backgroundImage = `url('${heroItem.backdrop || heroItem.poster}')`;
  document.getElementById("heroTitle").textContent = heroItem.title;
  document.getElementById("heroDesc").textContent = heroItem.description;
  document.getElementById("heroDemoBadge").classList.toggle("hidden", !heroItem.isDemo);

  const metaParts = [
    heroItem.year,
    (heroItem.genres || []).join(" • "),
    heroItem.type === "series" ? `${heroItem.seasonsCount || 1} ${t("seasons")}` : heroItem.duration || "",
    `★ ${heroItem.rating || "8.5"}`
  ].filter(Boolean);

  document.getElementById("heroMeta").textContent = metaParts.join("  |  ");

  document.getElementById("heroWatchBtn").onclick = () => handleWatchRequest(heroItem);
  document.getElementById("heroInfoBtn").onclick = () => openDetailModal(heroItem);
}

// Création d'une carte affiche
function createPosterCard(item) {
  const card = document.createElement("div");
  card.className = "poster-card";
  const typeLabel = item.type === "series" ? t("badge_series") : t("badge_movie");
  const demoBadge = item.isDemo ? `<span class="poster-demo-tag">${t("badge_demo")}</span>` : "";

  card.innerHTML = `
    <div class="poster-img-wrap">
      <img src="${item.poster}" alt="${item.title}" loading="lazy">
      <span class="poster-type-tag">${typeLabel}</span>
      ${demoBadge}
    </div>
    <div class="poster-overlay">
      <div class="poster-title">${item.title}</div>
      <div class="poster-sub">
        <span>${item.year || ""}</span>
        <span>★ ${item.rating || "8.0"}</span>
      </div>
    </div>
  `;
  card.addEventListener("click", () => openDetailModal(item));
  return card;
}

// Rendu de tous les carrousels de la page d'accueil
function renderCatalogSections() {
  const wrapper = document.getElementById("carouselsWrapper");
  wrapper.innerHTML = "";

  const addCarousel = (titleText, items) => {
    if (!items || items.length === 0) return;
    const sec = document.createElement("section");
    sec.className = "catalog-section";
    sec.innerHTML = `<h2 class="section-title">${titleText}</h2>`;
    const row = document.createElement("div");
    row.className = "carousel-row";
    items.forEach((item) => row.appendChild(createPosterCard(item)));
    sec.appendChild(row);
    wrapper.appendChild(sec);
  };

  // 1. Continuer à regarder (si connecté avec historique)
  if (currentUser && userHistory.length > 0) {
    const continueItems = userHistory
      .map((h) => fullCatalog.find((c) => c.id === h.id || c.id === h.parentId))
      .filter(Boolean);
    addCarousel(t("sec_continue"), [...new Set(continueItems)]);
  }

  // 2. Ma liste (si connecté avec favoris)
  if (currentUser && userWatchlist.length > 0) {
    const myItems = fullCatalog.filter((c) => userWatchlist.includes(c.id));
    addCarousel(t("sec_mylist"), myItems);
  }

  // 3. Nouveautés
  addCarousel(t("sec_new"), fullCatalog.filter((c) => c.isNew));

  // 4. Films populaires
  addCarousel(t("sec_popular_movies"), fullCatalog.filter((c) => c.type === "movie" && c.isPopular));

  // 5. Séries populaires
  addCarousel(t("sec_popular_series"), fullCatalog.filter((c) => c.type === "series" && c.isPopular));

  // 6. Toutes les catégories demandées
  CATEGORIES.forEach((cat) => {
    const catItems = fullCatalog.filter((c) =>
      (c.genres || []).some((g) => g.toLowerCase() === cat.key.toLowerCase())
    );
    addCarousel(t(cat.i18n), catItems);
  });
}

// Navigation par onglets & Barre de recherche
document.querySelectorAll(".nav-item").forEach((link) => {
  link.addEventListener("click", (e) => {
    e.preventDefault();
    document.querySelectorAll(".nav-item").forEach((l) => l.classList.remove("active"));
    link.classList.add("active");
    document.getElementById("navLinks").classList.remove("open");

    const filter = link.dataset.filter;
    const filteredSec = document.getElementById("filteredSection");
    const carousels = document.getElementById("carouselsWrapper");
    const grid = document.getElementById("filteredGrid");

    if (filter === "all") {
      filteredSec.classList.add("hidden");
      carousels.classList.remove("hidden");
      return;
    }

    carousels.classList.add("hidden");
    filteredSec.classList.remove("hidden");
    grid.innerHTML = "";

    let list = [];
    if (filter === "series") {
      document.getElementById("filteredTitle").textContent = t("nav_series");
      list = fullCatalog.filter((c) => c.type === "series");
    } else if (filter === "movie") {
      document.getElementById("filteredTitle").textContent = t("nav_movies");
      list = fullCatalog.filter((c) => c.type === "movie");
    } else if (filter === "new") {
      document.getElementById("filteredTitle").textContent = t("nav_new");
      list = fullCatalog.filter((c) => c.isNew);
    } else if (filter === "mylist") {
      document.getElementById("filteredTitle").textContent = t("nav_mylist");
      if (!currentUser) {
        openAuthModal("login");
        return;
      }
      list = fullCatalog.filter((c) => userWatchlist.includes(c.id));
    }

    list.forEach((item) => grid.appendChild(createPosterCard(item)));
  });
});

document.getElementById("searchInput").addEventListener("input", (e) => {
  const q = e.target.value.trim().toLowerCase();
  const filteredSec = document.getElementById("filteredSection");
  const carousels = document.getElementById("carouselsWrapper");
  const grid = document.getElementById("filteredGrid");

  if (!q) {
    filteredSec.classList.add("hidden");
    carousels.classList.remove("hidden");
    return;
  }

  carousels.classList.add("hidden");
  filteredSec.classList.remove("hidden");
  document.getElementById("filteredTitle").textContent = `Recherche : "${e.target.value}"`;
  grid.innerHTML = "";

  const matches = fullCatalog.filter(
    (c) =>
      c.title.toLowerCase().includes(q) ||
      (c.country || "").toLowerCase().includes(q) ||
      (c.genres || []).some((g) => g.toLowerCase().includes(q))
  );
  matches.forEach((item) => grid.appendChild(createPosterCard(item)));
});

// MODALE DE DÉTAIL D'UN FILM OU D'UNE SÉRIE
async function openDetailModal(item) {
  selectedItem = item;
  const modal = document.getElementById("detailModal");
  modal.classList.remove("hidden");

  document.getElementById("detailBackdrop").style.backgroundImage = `url('${item.backdrop || item.poster}')`;
  document.getElementById("detailPoster").src = item.poster;
  document.getElementById("detailTitle").textContent = item.title;
  document.getElementById("detailDesc").textContent = item.description;
  document.getElementById("detailDemoBadge").classList.toggle("hidden", !item.isDemo);

  const meta = [
    `${t("year")}: ${item.year || "-"}`,
    `${t("genre")}: ${(item.genres || []).join(", ")}`,
    `${t("country")}: ${item.country || "-"}`,
    item.type === "series"
      ? `${item.seasonsCount || 1} ${t("seasons")}`
      : `${t("duration")}: ${item.duration || "-"}`,
    `★ ${item.rating || "8.5"}`
  ];
  document.getElementById("detailMeta").innerHTML = meta.map((m) => `<span>${m}</span>`).join(" • ");

  // Bouton Télécharger (uniquement si autorisé et URL présente)
  const dlBtn = document.getElementById("detailDownloadBtn");
  if (item.downloadUrl) {
    dlBtn.classList.remove("hidden");
    dlBtn.onclick = (e) => {
      if (!verifyUserCanStream()) {
        e.preventDefault();
        return;
      }
      dlBtn.href = item.downloadUrl;
    };
  } else {
    dlBtn.classList.add("hidden");
  }

  // Bouton Ma Liste
  updateWatchlistButtonUI();
  document.getElementById("detailListBtn").onclick = async () => {
    if (!currentUser) {
      openAuthModal("login");
      return;
    }
    const inList = userWatchlist.includes(item.id);
    const added = await toggleWatchlistItem(currentUser.uid, item.id, inList);
    showToast(added ? t("msg_added_list") : t("msg_removed_list"));
  };

  // Bouton Regarder
  document.getElementById("detailWatchBtn").onclick = () => handleWatchRequest(item);

  // Saisons et Épisodes si Série
  const seasonsContainer = document.getElementById("seriesSeasonsContainer");
  if (item.type === "series") {
    seasonsContainer.classList.remove("hidden");
    const seasons = await getSeriesSeasonsAndEpisodes(item);
    const select = document.getElementById("seasonSelect");
    const epList = document.getElementById("episodesList");
    select.innerHTML = "";
    epList.innerHTML = "";

    if (seasons.length === 0) {
      epList.innerHTML = `<p style="color:#888;">Aucun épisode publié pour le moment.</p>`;
    } else {
      seasons.forEach((s, idx) => {
        const opt = document.createElement("option");
        opt.value = idx;
        opt.textContent = `${t("season")} ${s.number}`;
        select.appendChild(opt);
      });

      const renderEpisodes = (seasonIdx) => {
        epList.innerHTML = "";
        const season = seasons[seasonIdx];
        (season.episodes || []).forEach((ep) => {
          const row = document.createElement("div");
          row.className = "episode-item";
          row.innerHTML = `
            <img src="${ep.thumbnail || item.backdrop || item.poster}" alt="Ep ${ep.number}" class="episode-thumb">
            <div class="episode-meta">
              <h4>${ep.number}. ${ep.title} <span style="color:#888;font-weight:400;">(${ep.duration || ""})</span></h4>
              <p>${ep.description || ""}</p>
            </div>
            <div class="episode-actions">
              <button class="btn btn-primary btn-sm play-ep-btn"><i class="fa-solid fa-play"></i></button>
              ${ep.downloadUrl ? `<a href="${ep.downloadUrl}" download target="_blank" class="btn btn-outline btn-sm dl-ep-btn"><i class="fa-solid fa-download"></i></a>` : ""}
            </div>
          `;
          row.querySelector(".play-ep-btn").onclick = () =>
            handleWatchRequest(item, ep.videoUrl, `${item.title} - S${season.number}E${ep.number} : ${ep.title}`, `${item.id}_s${season.number}_e${ep.number}`);
          const dlLink = row.querySelector(".dl-ep-btn");
          if (dlLink) {
            dlLink.onclick = (e) => {
              if (!verifyUserCanStream()) e.preventDefault();
            };
          }
          epList.appendChild(row);
        });
      };

      select.onchange = () => renderEpisodes(select.value);
      renderEpisodes(0);
    }
  } else {
    seasonsContainer.classList.add("hidden");
  }

  // Commentaires
  const commentsSec = document.getElementById("commentsSection");
  if (siteSettings.commentsEnabled !== false) {
    commentsSec.classList.remove("hidden");
    loadItemComments(item.id);
  } else {
    commentsSec.classList.add("hidden");
  }
}

function updateWatchlistButtonUI() {
  if (!selectedItem) return;
  const btn = document.getElementById("detailListBtn");
  const inList = userWatchlist.includes(selectedItem.id);
  btn.innerHTML = inList
    ? `<i class="fa-solid fa-check"></i> <span>${t("btn_in_list")}</span>`
    : `<i class="fa-solid fa-plus"></i> <span>${t("btn_add_list")}</span>`;
}

document.getElementById("closeDetailModal").onclick = () => {
  document.getElementById("detailModal").classList.add("hidden");
};

// CONTRÔLE D'ACCÈS STRICT POUR REGARDER / TÉLÉCHARGER
function verifyUserCanStream() {
  if (!currentUser) {
    showToast(t("err_login_required"));
    openAuthModal("login");
    return false;
  }
  const isVerified = currentUser.emailVerified || currentUserProfile?.verified === true;
  if (!isVerified) {
    showToast(t("err_verify_required"));
    pendingVerificationEmail = currentUser.email;
    pendingVerificationFirstName = currentUserProfile?.firstName || "";
    openAuthModal("otp");
    return false;
  }
  return true;
}

async function handleWatchRequest(item, customVideoUrl = null, customTitle = null, customContentId = null) {
  if (!verifyUserCanStream()) return;

  const videoUrl = customVideoUrl || item.videoUrl;
  if (!videoUrl) {
    showToast(t("err_no_video"));
    return;
  }

  activeVideoContentId = customContentId || item.id;
  document.getElementById("playerTitle").textContent = customTitle || item.title;
  const videoEl = document.getElementById("redvixVideo");
  videoEl.src = videoUrl;

  // Reprise de lecture automatique depuis Firestore
  const savedTime = await getWatchProgress(currentUser.uid, activeVideoContentId);
  videoEl.onloadedmetadata = () => {
    if (savedTime > 5 && savedTime < videoEl.duration - 10) {
      videoEl.currentTime = savedTime;
    }
    videoEl.play();
  };

  document.getElementById("playerModal").classList.remove("hidden");
  await recordViewStat(item);
}

// LECTEUR VIDÉO PERSONNALISÉ & SAUVEGARDE PROGRESSION
const videoEl = document.getElementById("redvixVideo");
const playPauseBtn = document.getElementById("playPauseBtn");
const seekBar = document.getElementById("seekBar");
const volumeBar = document.getElementById("volumeBar");
const muteBtn = document.getElementById("muteBtn");
const timeDisplay = document.getElementById("timeDisplay");

function formatTime(sec) {
  if (isNaN(sec)) return "00:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

playPauseBtn.onclick = () => {
  if (videoEl.paused) videoEl.play();
  else videoEl.pause();
};

videoEl.onplay = () => (playPauseBtn.innerHTML = `<i class="fa-solid fa-pause"></i>`);
videoEl.onpause = () => (playPauseBtn.innerHTML = `<i class="fa-solid fa-play"></i>`);

document.getElementById("rewindBtn").onclick = () => (videoEl.currentTime = Math.max(0, videoEl.currentTime - 10));
document.getElementById("forwardBtn").onclick = () => (videoEl.currentTime = Math.min(videoEl.duration || 0, videoEl.currentTime + 10));

volumeBar.oninput = () => {
  videoEl.volume = volumeBar.value;
  videoEl.muted = videoEl.volume === 0;
};

muteBtn.onclick = () => {
  videoEl.muted = !videoEl.muted;
  muteBtn.innerHTML = videoEl.muted
    ? `<i class="fa-solid fa-volume-xmark"></i>`
    : `<i class="fa-solid fa-volume-high"></i>`;
};

let lastSavedAt = 0;
videoEl.ontimeupdate = () => {
  if (videoEl.duration) {
    seekBar.value = (videoEl.currentTime / videoEl.duration) * 100;
    timeDisplay.textContent = `${formatTime(videoEl.currentTime)} / ${formatTime(videoEl.duration)}`;

    // Enregistrer la progression toutes les 10 secondes
    if (currentUser && activeVideoContentId && Date.now() - lastSavedAt > 10000) {
      lastSavedAt = Date.now();
      saveWatchProgress(currentUser.uid, activeVideoContentId, videoEl.currentTime, videoEl.duration, {
        parentId: selectedItem?.id || activeVideoContentId
      });
    }
  }
};

seekBar.oninput = () => {
  if (videoEl.duration) {
    videoEl.currentTime = (seekBar.value / 100) * videoEl.duration;
  }
};

document.getElementById("fullscreenBtn").onclick = () => {
  const container = document.getElementById("playerContainer");
  if (!document.fullscreenElement) container.requestFullscreen();
  else document.exitFullscreen();
};

document.getElementById("closePlayerModal").onclick = () => {
  videoEl.pause();
  videoEl.src = "";
  document.getElementById("playerModal").classList.add("hidden");
};

// COMMENTAIRES
async function loadItemComments(contentId) {
  const listEl = document.getElementById("commentsList");
  listEl.innerHTML = "";
  const comments = await getComments(contentId);
  comments.forEach((c) => {
    const div = document.createElement("div");
    div.className = "comment-item";
    div.innerHTML = `<div class="comment-author">${c.authorName}</div><div>${c.text}</div>`;
    listEl.appendChild(div);
  });
}

document.getElementById("commentForm").onsubmit = async (e) => {
  e.preventDefault();
  if (!currentUser) {
    openAuthModal("login");
    return;
  }
  const input = document.getElementById("commentInput");
  if (!input.value.trim() || !selectedItem) return;
  const authorName = currentUserProfile?.firstName || currentUser.displayName || "Membre REDVIX";
  await addComment(currentUser.uid, authorName, selectedItem.id, input.value);
  input.value = "";
  loadItemComments(selectedItem.id);
};

// GESTION DES MODALES AUTHENTIFICATION
function openAuthModal(mode = "login") {
  clearAuthAlert();
  document.getElementById("authModal").classList.remove("hidden");
  document.getElementById("loginForm").classList.toggle("hidden", mode !== "login");
  document.getElementById("registerForm").classList.toggle("hidden", mode !== "register");
  document.getElementById("otpForm").classList.toggle("hidden", mode !== "otp");
  document.getElementById("forgotForm").classList.toggle("hidden", mode !== "forgot");
}

document.getElementById("openLoginBtn").onclick = () => openAuthModal("login");
document.getElementById("openRegisterBtn").onclick = () => openAuthModal("register");
document.getElementById("closeAuthModal").onclick = () => document.getElementById("authModal").classList.add("hidden");
document.getElementById("showRegisterLink").onclick = (e) => { e.preventDefault(); openAuthModal("register"); };
document.getElementById("showLoginLink").onclick = (e) => { e.preventDefault(); openAuthModal("login"); };
document.getElementById("showForgotLink").onclick = (e) => { e.preventDefault(); openAuthModal("forgot"); };
document.getElementById("backToLoginLink").onclick = (e) => { e.preventDefault(); openAuthModal("login"); };

// Soumission Inscription + Envoi OTP
document.getElementById("registerForm").onsubmit = async (e) => {
  e.preventDefault();
  clearAuthAlert();
  const lastName = document.getElementById("regLastName").value;
  const firstName = document.getElementById("regFirstName").value;
  const email = document.getElementById("regEmail").value;
  const password = document.getElementById("regPassword").value;
  const confirm = document.getElementById("regConfirmPassword").value;

  if (password !== confirm) {
    showAuthAlert(t("err_password_mismatch"));
    return;
  }

  try {
    await registerWithEmail({ firstName, lastName, email, password });
    pendingVerificationEmail = email.trim().toLowerCase();
    pendingVerificationFirstName = firstName.trim();
    openAuthModal("otp");
  } catch (err) {
    showAuthAlert(err.message);
  }
};

// Validation OTP 6 chiffres
document.getElementById("otpForm").onsubmit = async (e) => {
  e.preventDefault();
  clearAuthAlert();
  const code = document.getElementById("otpCodeInput").value;
  try {
    await submitOTPCode(pendingVerificationEmail, code);
    document.getElementById("authModal").classList.add("hidden");
    showToast("Compte vérifié avec succès ! Bienvenue sur REDVIX.");
  } catch (err) {
    showAuthAlert(err.message);
  }
};

document.getElementById("resendOtpBtn").onclick = async () => {
  clearAuthAlert();
  try {
    await resendOTPCode(pendingVerificationEmail, pendingVerificationFirstName);
    showToast("Nouveau code OTP envoyé par e-mail.");
  } catch (err) {
    showAuthAlert(err.message);
  }
};

// Connexion Email
document.getElementById("loginForm").onsubmit = async (e) => {
  e.preventDefault();
  clearAuthAlert();
  const email = document.getElementById("loginEmail").value;
  const password = document.getElementById("loginPassword").value;
  try {
    await loginWithEmail(email, password);
    document.getElementById("authModal").classList.add("hidden");
    showToast("Connexion réussie.");
  } catch (err) {
    showAuthAlert(err.message);
  }
};

// Connexion Google
const handleGoogle = async () => {
  clearAuthAlert();
  try {
    await loginWithGoogle();
    document.getElementById("authModal").classList.add("hidden");
    showToast("Connecté avec Google.");
  } catch (err) {
    showAuthAlert(err.message);
  }
};
document.getElementById("googleLoginBtn").onclick = handleGoogle;
document.getElementById("googleRegisterBtn").onclick = handleGoogle;

// Mot de passe oublié
document.getElementById("forgotForm").onsubmit = async (e) => {
  e.preventDefault();
  clearAuthAlert();
  const email = document.getElementById("forgotEmail").value;
  try {
    await resetUserPassword(email);
    showToast(t("msg_reset_sent"));
    openAuthModal("login");
  } catch (err) {
    showAuthAlert(err.message);
  }
};

document.getElementById("logoutBtn").onclick = async () => {
  await logoutUser();
  showToast("Vous êtes déconnecté.");
};

// MODALE PARAMÈTRES & LANGUE
document.getElementById("openSettingsBtn").onclick = () => {
  updateAccountSettingsUI();
  document.getElementById("settingsModal").classList.remove("hidden");
};
document.getElementById("closeSettingsModal").onclick = () => {
  document.getElementById("settingsModal").classList.add("hidden");
};

function updateAccountSettingsUI() {
  const box = document.getElementById("accountDetailsContent");
  if (!currentUser) {
    box.innerHTML = `<p style="color:#999;font-size:0.9rem;">Non connecté.</p>`;
    return;
  }
  const verified = currentUser.emailVerified || currentUserProfile?.verified;
  box.innerHTML = `
    <p><strong>${currentUserProfile?.firstName || ""} ${currentUserProfile?.lastName || ""}</strong></p>
    <p style="color:#bbb;font-size:0.88rem;">${currentUser.email}</p>
    <p style="margin-top:6px;color:${verified ? "#46d369" : "#e50914"};font-size:0.85rem;">
      ${verified ? t("settings_status_verified") : t("settings_status_unverified")}
    </p>
  `;
}

initLanguage();
