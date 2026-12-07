import axios from 'axios'
import { API_BASE_URL } from '@/utils/constants'

// Access token gardé en mémoire uniquement (jamais persisté) : un XSS ne peut
// ni le lire durablement, ni obtenir un nouveau refresh (cookie httpOnly).
let accessToken = null
let refreshTimer = null
let onSessionExpired = null

// L'access est renouvelé 60 s avant son expiration : il n'expire donc jamais
// en pleine navigation (la déconnexion « à 15 min » disparaît).
const ACCESS_REFRESH_LEAD_MS = 60 * 1000
// Délai avant une nouvelle tentative après une erreur transitoire (réseau).
const ACCESS_RETRY_DELAY_MS = 15 * 1000

// Handler appelé quand la session est réellement morte (refresh refusé).
export const setSessionExpiredHandler = (fn) => { onSessionExpired = fn }

export const clearAuthToken = () => {
  accessToken = null
  clearTimeout(refreshTimer)
}

const getTokenExpiry = (token) => {
  try {
    const payload = JSON.parse(atob(token.split('.')[1]))
    return payload.exp ? payload.exp * 1000 : null
  } catch {
    return null
  }
}

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: { 'Content-Type': 'application/json' },
  // Le refresh token voyage dans un cookie httpOnly envoyé automatiquement.
  withCredentials: true,
})

// Refresh silencieux partagé (garde anti-réentrance) : en cas de 401 ou juste
// avant l'expiration, une seule requête de refresh est en vol à la fois, les
// autres appels attendent le même résultat.
let refreshPromise = null
const silentRefresh = () => {
  if (!refreshPromise) {
    refreshPromise = api
      .post('/auth/token/refresh/', null, { _retry: true })
      .then(({ data }) => {
        accessToken = data.access
        scheduleRefresh()
        return data.access
      })
      .finally(() => { refreshPromise = null })
  }
  return refreshPromise
}

// Planifie le prochain renouvellement juste avant l'expiration de l'access.
const scheduleRefresh = () => {
  clearTimeout(refreshTimer)
  const exp = getTokenExpiry(accessToken)
  if (!exp) return
  let delay = exp - Date.now() - ACCESS_REFRESH_LEAD_MS
  if (delay < 0) delay = ACCESS_RETRY_DELAY_MS // déjà dans la fenêtre : réessaie
  refreshTimer = setTimeout(() => {
    silentRefresh().catch(handleRefreshFailure)
  }, delay)
}

// Onglet de retour au premier plan : on renouvelle si l'access est sur le point
// d'expirer (les setTimeout sont throttlés dans les onglets en arrière-plan).
const onWindowVisible = () => {
  const exp = getTokenExpiry(accessToken)
  if (exp && exp - Date.now() < ACCESS_REFRESH_LEAD_MS * 2) {
    silentRefresh().catch(handleRefreshFailure)
  }
}
if (typeof window !== 'undefined') {
  window.addEventListener('focus', onWindowVisible)
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) onWindowVisible()
  })
}

// Échec du refresh : une vraie session morte (401) est nettoyée sans hard
// reload (PrivateRoute redirige) ; une erreur réseau transitoire ne détruit
// pas la session et relance le refresh un peu plus tard.
const handleRefreshFailure = (err) => {
  if (err?.response?.status === 401) {
    clearAuthToken()
    if (onSessionExpired) onSessionExpired()
  } else {
    scheduleRefresh()
  }
}

export const setAuthToken = (token) => {
  accessToken = token
  scheduleRefresh()
}

// Injecter le token JWT (mémoire) automatiquement
api.interceptors.request.use((config) => {
  if (accessToken) config.headers.Authorization = `Bearer ${accessToken}`
  return config
})

// Refresh silencieux si 401 (cookie httpOnly), avec garde anti-réentrance.
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const original = error.config
    if (error.response?.status === 401 && !original._retry) {
      original._retry = true
      try {
        await silentRefresh()
        return api(original)
      } catch (refreshError) {
        handleRefreshFailure(refreshError)
        return Promise.reject(refreshError)
      }
    }
    return Promise.reject(error)
  }
)

// ── Auth ──────────────────────────────────────────
export const authService = {
  login:    (data) => api.post('/auth/token/', { ...data, espace: 'plateforme' }),
  register: (data) => api.post('/auth/register/', data),
  logout:   ()     => api.post('/auth/logout/'),
  me:       ()     => api.get('/auth/me/'),
  updateMe: (data) => api.patch('/auth/me/', data),
  passwordResetRequest: (data) => api.post('/auth/password-reset/request/', data),
  passwordResetVerify:  (data) => api.post('/auth/password-reset/verify/', data),
  passwordResetConfirm: (data) => api.post('/auth/password-reset/confirm/', data),
}

// ── Artisans ──────────────────────────────────────
export const artisanService = {
  list:        (params) => api.get('/artisans/', { params }),
  detail:      (id)     => api.get(`/artisans/${id}/`),
  create:      (data)   => api.post('/artisans/', data),
  update:      (id, d)  => api.patch(`/artisans/${id}/`, d),
  uploadPhoto: (id, f)  => {
    const fd = new FormData()
    fd.append('photo', f)
    return api.patch(`/artisans/${id}/`, fd, { headers: { 'Content-Type': 'multipart/form-data' } })
  },
  avis:        (id, params) => api.get(`/artisans/${id}/avis/`, { params }),
  // Pages de référencement « métier » et « métier × ville ».
  pagesMetiers: () => api.get('/artisans/pages-metiers/'),
  pageMetier:   (metier, ville) => api.get(`/artisans/pages-metiers/${metier}/${ville ? `${ville}/` : ''}`),
  // Profil public : avant / après (avec l'accord du client) et travaux réalisés (badge).
  portfolio:   (id, params) => api.get(`/artisans/${id}/portfolio/`, { params }),
  // Galerie libre de l'artisan (ses photos et vidéos de réalisations).
  medias:          (id) => api.get(`/artisans/${id}/medias/`),
  ajouterMedias:   (id, fichiers, onProgression) => {
    const fd = new FormData()
    fichiers.forEach((f) => fd.append('fichiers', f))
    return api.post(`/artisans/${id}/medias/`, fd, { ...multipart, ...suiviEnvoi(onProgression) })
  },
  supprimerMedia:  (id, mediaUid) => api.delete(`/artisans/${id}/medias/${mediaUid}/`),
}

// Formulaire multipart : champs simples, photos (répétées) et vidéo facultative.
const enFormData = (data, photos = [], video = null) => {
  const fd = new FormData()
  Object.entries(data).forEach(([k, v]) => {
    if (Array.isArray(v)) v.forEach((item) => fd.append(k, item))
    else if (v !== undefined && v !== null && v !== '') fd.append(k, v)
  })
  photos.forEach((p) => fd.append('photos', p))
  if (video) fd.append('video', video)
  return fd
}

const multipart = { headers: { 'Content-Type': 'multipart/form-data' } }

// Progression d'un envoi de fichiers, en pourcentage.
const suiviEnvoi = (onProgression) => (onProgression
  ? { onUploadProgress: ({ loaded, total }) => total && onProgression(Math.min(100, Math.round((loaded / total) * 100))) }
  : {})

// ── Demandes ──────────────────────────────────────
export const demandeService = {
  // Mission terminée : le client donne son accord ({accord}), l'artisan publie ({publier}).
  portfolio: (id, data) => api.post(`/demandes/${id}/portfolio/`, data),
  list:   (params) => api.get('/demandes/', { params }),
  detail: (id)     => api.get(`/demandes/${id}/`),
  // Avec des photos ou une vidéo de la panne, la demande part en multipart.
  create: ({ photos = [], video = null, ...data }) => {
    if (!photos.length && !video) return api.post('/demandes/', data)
    return api.post('/demandes/', enFormData(data, photos, video), { headers: { 'Content-Type': 'multipart/form-data' } })
  },
  update: (id, d)  => api.patch(`/demandes/${id}/`, d),
  fixerPrix: (id, prix) => api.patch(`/demandes/${id}/fixer-prix/`, { prix_total: prix }),
  confirmerPaiement: (id, montant) => api.post(`/demandes/${id}/confirmer-paiement/`, { montant_confirme: montant }),
  // typePhoto : PANNE (client), AVANT ou APRES (artisan)
  ajouterPhotos: (id, typePhoto, photos) => {
    const fd = new FormData()
    fd.append('type_photo', typePhoto)
    photos.forEach((p) => fd.append('photos', p))
    return api.post(`/demandes/${id}/photos/`, fd, { headers: { 'Content-Type': 'multipart/form-data' } })
  },
  supprimerPhoto: (id, photoUid) => api.delete(`/demandes/${id}/photos/${photoUid}/`),
}

// ── Volet entreprises ─────────────────────────────
export const entrepriseService = {
  moi:          ()        => api.get('/entreprises/moi/'),
  tableauDeBord: ()       => api.get('/entreprises/tableau-de-bord/'),
  abonnement:   ()        => api.get('/entreprises/abonnement/'),
  factures:     (params)  => api.get('/entreprises/factures/', { params }),
  facturePdf:   (uid)     => api.get(`/entreprises/factures/${uid}/pdf/`, { responseType: 'blob' }),
  payerFacture: (uid)     => api.post(`/entreprises/factures/${uid}/payer/`, {}),
  // action : souscrire | changer | payer | resilier | annuler-resiliation
  actionAbonnement: (action, data = {}) => api.post(`/entreprises/abonnement/${action}/`, data),
  membres:      ()        => api.get('/entreprises/membres/'),
  ajouterMembre: (data)   => api.post('/entreprises/membres/', data),
  retirerMembre: (uid)    => api.delete(`/entreprises/membres/${uid}/`),
  // Rattacher un compte à un site (responsable de site) ou à tous les sites (site = null).
  changerSiteMembre: (uid, site) => api.patch(`/entreprises/membres/${uid}/`, { site }),
  sites:        ()        => api.get('/entreprises/sites/'),
  ajouterSite:  (data)    => api.post('/entreprises/sites/', data),
  majSite:      (uid, data) => api.patch(`/entreprises/sites/${uid}/`, data),
  retirerSite:  (uid)     => api.delete(`/entreprises/sites/${uid}/`),
  majMoi:       (data)    => api.patch('/entreprises/moi/', data),
  demandes:     (params)  => api.get('/entreprises/demandes/', { params }),
  demande:      (uid)     => api.get(`/entreprises/demandes/${uid}/`),
  creer: ({ photos = [], video = null, ...data }) =>
    api.post('/entreprises/demandes/', enFormData(data, photos, video), multipart),
  annuler:      (uid, motif) => api.post(`/entreprises/demandes/${uid}/annuler/`, { motif }),
  ajouterPhotos: (uid, photos) => api.post(`/entreprises/demandes/${uid}/photos/`, enFormData({}, photos), multipart),
  supprimerPhoto: (uid, photoUid) => api.delete(`/entreprises/demandes/${uid}/photos/${photoUid}/`),
  // Devis validé par l'inspecteur : action = 'accepter' | 'refuser' (motif obligatoire pour refuser).
  repondreDevis: (uid, devisUid, action, motif = '') =>
    api.post(`/entreprises/demandes/${uid}/devis/${devisUid}/${action}/`, { motif }),
  devisPdf:     (uid, devisUid) => api.get(`/entreprises/demandes/${uid}/devis/${devisUid}/pdf/`, { responseType: 'blob' }),
  rapportPdf:   (uid)     => api.get(`/entreprises/demandes/${uid}/rapport/`, { responseType: 'blob' }),
  discuterDevis: (uid, devisUid, message) => api.post(`/entreprises/demandes/${uid}/devis/${devisUid}/discuter/`, { message }),
  signerPv:     (uid)     => api.post(`/entreprises/demandes/${uid}/signer-pv/`),
  reclamer: (uid, { photos = [], ...data }) =>
    api.post(`/entreprises/demandes/${uid}/reclamation/`, enFormData(data, photos), multipart),
  garantie: (uid, { photos = [], ...data }) =>
    api.post(`/entreprises/demandes/${uid}/garantie/`, enFormData(data, photos), multipart),
  replanifier:  (uid, data) => api.patch(`/entreprises/demandes/${uid}/planification/`, data),
  rapports:     ()        => api.get('/entreprises/rapports/'),
  rapportMensuelPdf: (cle) => api.get(`/entreprises/rapports/${cle}/pdf/`, { responseType: 'blob' }),
  noter:        (uid, note, commentaire) => api.post(`/entreprises/demandes/${uid}/noter/`, { note, commentaire }),
  accordPortfolio: (uid, accord) => api.post(`/entreprises/demandes/${uid}/accord-portfolio/`, { accord }),
}

// Missions entreprises de l'artisan (délégations de l'inspecteur).
export const missionService = {
  list:   (etat)       => api.get('/entreprises/missions/', { params: { etat } }),
  maZone: ()           => api.get('/entreprises/ma-zone/'),
  mesResultats: ()     => api.get('/entreprises/mes-resultats/'),
  detail: (uid)        => api.get(`/entreprises/missions/${uid}/`),
  // action : accepter | refuser | arrivee | terminer
  action: (uid, action, data = {}) => api.post(`/entreprises/missions/${uid}/${action}/`, data),
  ajouterPhotos: (uid, typePhoto, photos) =>
    api.post(`/entreprises/missions/${uid}/photos/`, enFormData({ type_photo: typePhoto }, photos), multipart),
  supprimerPhoto: (uid, photoUid) => api.delete(`/entreprises/missions/${uid}/photos/${photoUid}/`),
  // Lignes du devis pour son corps de métier : [{type_ligne, libelle, quantite, prix_unitaire}].
  proposerDevis: (uid, data) => api.post(`/entreprises/missions/${uid}/devis/`, data),
  publierPortfolio: (uid, publier) => api.post(`/entreprises/missions/${uid}/portfolio/`, { publier }),
}

// ── Avis ──────────────────────────────────────────
export const avisService = {
  create: (data) => api.post('/avis/', data),
  repondre: (id, data) => api.patch(`/avis/${id}/reponse/`, data),
}

// ── Identité ──────────────────────────────────────
export const identiteService = {
  get:    (uid) => api.get(`/artisans/${uid}/identite/`),
  upsert: (uid, formData, onProgression) =>
    api.put(`/artisans/${uid}/identite/`, formData, { ...multipart, ...suiviEnvoi(onProgression) }),
}

// ── Dossier professionnel (badge « Vérifié ») ──────
export const dossierProService = {
  get:          (uid) => api.get(`/artisans/${uid}/dossier/`),
  save:         (uid, data) => api.put(`/artisans/${uid}/dossier/`, data),
  addDocument:  (uid, formData) => api.post(`/artisans/${uid}/dossier/documents/`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' }
  }),
  removeDocument: (uid, docUid) => api.delete(`/artisans/${uid}/dossier/documents/${docUid}/`),
}

// ── Partenaires ───────────────────────────────────────
export const partenaireService = {
  // Multipart : la candidature artisan joint sa pièce d'identité (2e étape).
  candidater: (data, onProgression) =>
    api.post('/partenaires/candidatures/', enFormData(data), { ...multipart, ...suiviEnvoi(onProgression) }),
  // Zones d'intervention (plan de recrutement) : zone secondaire de l'ouvrier.
  zones: () => api.get('/partenaires/zones/'),
}

// ── Contacts ──────────────────────────────────────────
export const contactService = {
  create: (data) => api.post('/contacts/', data),
}

// ── Questions fréquentes ──────────────────────────────
export const faqService = {
  list: () => api.get('/faq/'),
}

// ── Catégories / Prestations ──────────────────────────
export const categorieService = {
  list:          ()      => api.get('/categories/'),
  detail:        (uid)   => api.get(`/categories/${uid}/`),
}

// ── Commissions / Paiements ──────────────────────────
export const commissionService = {
  list:          ()      => api.get('/commissions/'),
  detail:        (uid)   => api.get(`/commissions/${uid}/`),
}

export const paiementService = {
  list:          ()      => api.get('/commissions/paiements/'),
  create:        (data)  => api.post('/commissions/paiements/creer/', data),
}

// ── PayTech ──────────────────────────────────────────
export const paytechService = {
  init:   (data) => api.post('/commissions/paiements/paytech/init/', data),
  verify: (token) => api.post('/commissions/paiements/paytech/verify/', { token }),
  cancel: (token) => api.post('/commissions/paiements/paytech/cancel/', { token }),
}

export const zoneService = {
  list:   () => api.get('/artisans/zones/'),
  proche: (lat, lng, noms = [], communes = []) => {
    // Paramètres répétés (?nom=…&nom=…) : le backend les lit avec getlist.
    const params = new URLSearchParams({ lat, lng })
    for (const nom of [].concat(noms).filter(Boolean)) params.append('nom', nom)
    for (const commune of [].concat(communes).filter(Boolean)) params.append('commune', commune)
    return api.get('/artisans/zones/proche/', { params })
  },
}

export const signalementService = {
  create: (data) => api.post('/signalements/', data),
}

export const abonnementService = {
  get:                () => api.get('/commissions/abonnements/'),
  activerBoostOffert: () => api.post('/commissions/abonnements/boost-offert/'),
}

// ── Reversements (gain artisan) ───────────────────────
export const reversementService = {
  list:   () => api.get('/commissions/reversements/'),
  detail: (uid) => api.get(`/commissions/reversements/${uid}/`),
}

// ── FCM Push Notifications ─────────────────────────────
export const fcmTokenService = {
  check:     () => api.get('/fcm-tokens/'),
  register:  (data) => api.post('/fcm-tokens/', data),
  unregister: (id) => api.delete(`/fcm-tokens/${id}/`),
  // Déconnexion : ce navigateur ne doit plus recevoir les push du compte.
  retirer: (token) => api.delete('/fcm-tokens/', { data: { token } }),
}

// Cloche du site : notifications reçues (gardées 90 jours).
export const clocheService = {
  liste:    () => api.get('/notifications/'),
  lue:      (uid) => api.post(`/notifications/${uid}/lue/`),
  toutLire: () => api.post('/notifications/tout-lire/'),
}

// ── Marketplace (artistes et œuvres) ──────────────
export const marketplaceService = {
  catalogue:   (params) => api.get('/marketplace/oeuvres/', { params }),
  oeuvre:      (segment) => api.get(`/marketplace/oeuvres/${segment}/`),
  artiste:     (segment) => api.get(`/marketplace/artistes/${segment}/`),
  contact:     (segment, canal) => api.post(`/marketplace/oeuvres/${segment}/contact/`, { canal }),
  signaler:    (segment, data) => api.post(`/marketplace/oeuvres/${segment}/signaler/`, data),
  regles:      () => api.get('/marketplace/regles/'),
  categories:  () => api.get('/marketplace/categories/'),
  monProfil:   () => api.get('/marketplace/mon-profil/'),
  creerProfil: (data) => api.post('/marketplace/mon-profil/', data),
  // Avec une photo de profil, la modification part en multipart.
  modifierProfil: (data) => (data.photo instanceof File
    ? api.patch('/marketplace/mon-profil/', enFormData(data), multipart)
    : api.patch('/marketplace/mon-profil/', data)),
  mesOeuvres:  () => api.get('/marketplace/mes-oeuvres/'),
  monOeuvre:   (uid) => api.get(`/marketplace/mes-oeuvres/${uid}/`),
  creerOeuvre: ({ photos = [], video = null, ...data }) =>
    api.post('/marketplace/mes-oeuvres/', enFormData(data, photos, video), multipart),
  modifierOeuvre: (uid, { photos = [], video = null, ...data }) =>
    api.patch(`/marketplace/mes-oeuvres/${uid}/`, enFormData(data, photos, video), multipart),
  supprimerOeuvre: (uid) => api.delete(`/marketplace/mes-oeuvres/${uid}/`),
  supprimerPhotoOeuvre: (uid, photoId) => api.delete(`/marketplace/mes-oeuvres/${uid}/photos/${photoId}/`),
  definirPromo: (uid, prix_promo) => api.patch(`/marketplace/mes-oeuvres/${uid}/`, { prix_promo }),
  actionOeuvre: (uid, action, data = {}) => api.post(`/marketplace/mes-oeuvres/${uid}/${action}/`, data),
  mesCredits:  () => api.get('/marketplace/mes-credits/'),
  acheterCredits: (data) => api.post('/marketplace/acheter-credits/', data),
  statistiques: (uid) => api.get(`/marketplace/mes-oeuvres/${uid}/statistiques/`),
  artistesADecouvrir: () => api.get('/marketplace/artistes-a-decouvrir/'),
  accueil: () => api.get('/marketplace/accueil/'),
  suggestions: (q) => api.get('/marketplace/suggestions/', { params: { q } }),
  envoyerPiece: ({ type_piece, recto, verso }) =>
    api.put('/marketplace/mon-profil/piece-identite/', enFormData({ type_piece, recto, verso }), multipart),
  ajouterRealisations: (photos) => api.post('/marketplace/mon-profil/realisations/', enFormData({}, photos), multipart),
  supprimerRealisation: (id) => api.delete(`/marketplace/mon-profil/realisations/${id}/`),
  envoyerVideo: (video, onProgression) =>
    api.put('/marketplace/mon-profil/video/', enFormData({ video }), { ...multipart, ...suiviEnvoi(onProgression) }),
  supprimerVideo: () => api.delete('/marketplace/mon-profil/video/'),
  renvoyerEmail: () => api.post('/marketplace/mon-profil/renvoyer-email/'),
  confirmerEmail: (jeton) => api.post('/marketplace/confirmer-email/', { jeton }),
}

export default api
