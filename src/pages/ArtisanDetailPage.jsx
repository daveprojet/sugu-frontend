import { useState, useEffect, useRef } from "react";
import { useParams, Link, useNavigate, useSearchParams } from "react-router-dom";
import { motion } from "framer-motion";
import { MapContainer, Marker, Popup, Circle, useMap } from "react-leaflet";
import FondCarte from "@/components/common/FondCarte";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import BackLink from "@/components/common/BackLink";
import { useSeo } from "@/hooks/useSeo";
import { extraireUid } from "@/utils/liensArtisan";
import { useArtisan, useArtisanAvis } from "@/hooks/useArtisans";
import { useCreateDemande } from "@/hooks/useDemandes";
import { useCategorie } from "@/hooks/useCategories";
import { useAuth } from "@/context/AuthContext";
import { getServerErrorMessage } from "@/utils/errors";
import { nomComplet } from "@/utils/helpers";
import { normalizeCoord } from "@/utils/geo";
import { PAIEMENT_EN_LIGNE_ACTIF } from "@/utils/constants";
import { toast } from "react-toastify";
import StarRating from "@/components/common/StarRating";
import Spinner from "@/components/common/Spinner";
import PhotosPicker from "@/components/demande/PhotosPicker";
import PortfolioArtisan from "@/components/artisan/PortfolioArtisan";
import ChoisirPhotoProfil from "@/components/artisan/ChoisirPhotoProfil";
import PartagerProfil from "@/components/artisan/PartagerProfil";
import VideoPicker from "@/components/demande/VideoPicker";
import ChoixMoment, { MOMENT_INITIAL, momentPourApi } from "@/components/demande/ChoixMoment";
import {
  MapPin,
  Phone,
  MessageCircle,
  ArrowLeft,
  Send,
  X,
  BadgeCheck,
  Copy,
  Check,
  Tag,
  Navigation,
  AlertTriangle,
  LocateFixed,
  List,
  Maximize2,
  LogIn,
  Briefcase,
  Camera,
  Sparkles,
  Star,
} from "lucide-react";

// Sans position exacte, la carte montre le centre du quartier : le cercle signale
// que l'artisan se trouve quelque part dans cette zone, pas à ce point précis.
const RAYON_APPROXIMATIF_M = 600;
const CERCLE_APPROXIMATIF = { color: "#1257cc", fillColor: "#2f6be3", fillOpacity: 0.12, weight: 1 };

delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png",
  iconUrl: "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png",
  shadowUrl: "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png",
});

const makePinIcon = (color) => L.divIcon({
  className: "",
  html: `<svg width="28" height="40" viewBox="0 0 28 40" xmlns="http://www.w3.org/2000/svg">
    <path d="M14 0C6.268 0 0 6.268 0 14c0 10.5 14 26 14 26s14-15.5 14-26C28 6.268 21.732 0 14 0z"
      fill="${color}" stroke="white" stroke-width="2"/>
    <circle cx="14" cy="13" r="5.5" fill="white"/>
  </svg>`,
  iconSize: [28, 40],
  iconAnchor: [14, 40],
  popupAnchor: [0, -36],
});

const artisanIcon = makePinIcon("#1257cc");
const clientIcon = makePinIcon("#10b981");

function FitBounds({ artisanPos, clientPos }) {
  const map = useMap();
  useEffect(() => {
    if (artisanPos && clientPos) {
      map.fitBounds([artisanPos, clientPos], { padding: [40, 40], maxZoom: 15 });
    }
  }, [map, artisanPos, clientPos]);
  return null;
}

const CLE_DEROULE_MASQUE = "bricolibe_deroule_intervention_masque";

// Titre et description du profil pour les moteurs et les aperçus de partage (WhatsApp, Facebook).
function seoArtisan(artisan) {
  const nom = nomComplet(artisan);
  const metiers = (artisan.categories || []).map((c) => c.nom).slice(0, 3).join(", ");
  const lieu = [artisan.quartier, artisan.ville].filter(Boolean).join(", ");
  const note = artisan.nb_avis > 0 ? ` Note ${Number(artisan.note_moyenne).toFixed(1)}/5 (${artisan.nb_avis} avis).` : "";
  const bio = (artisan.bio || "").replace(/\s+/g, " ").trim();
  const resume = `${nom}${metiers ? `, ${metiers}` : ""}${lieu ? ` à ${lieu}` : ""}.${note}`;
  return {
    titre: `${nom}${metiers ? ` — ${metiers}` : ""}${artisan.ville ? ` à ${artisan.ville}` : ""} | Bricolibe`,
    description: (bio ? `${resume} ${bio}` : `${resume} Demandez une intervention sur Bricolibe.`).slice(0, 160),
    image: artisan.photo || undefined,
    type: "profile",
    noindex: Boolean(artisan.suspendu),
    // Adresse canonique lisible, même si la page a été ouverte par /artisans/<uid>.
    chemin: artisan.chemin,
  };
}

export default function ArtisanDetailPage() {
  // Segment « prenom-nom-<uid> » ou « <uid> » (voir utils/liensArtisan).
  const uid = extraireUid(useParams().uid);
  const navigate = useNavigate();
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const { data: artisan, isLoading, error: artisanError } = useArtisan(uid);
  const { data: avisPage, isLoading: avisLoading } = useArtisanAvis(uid, { page: 1 });
  const avis = avisPage?.results || [];
  const totalAvis = avisPage?.count || 0;
  // Sans métier actif, aucune demande n'est possible (elle porte sur une catégorie).
  const sansMetier = artisan?.categories?.length === 0;
  useSeo(artisan ? seoArtisan(artisan) : null);
  const createDemande = useCreateDemande();
  const [showDemandeForm, setShowDemandeForm] = useState(false);
  // Encadré « Comment se passe une intervention ? » : fermé une fois, il ne revient plus dans ce navigateur.
  const [derouleMasque, setDerouleMasque] = useState(() => {
    try { return localStorage.getItem(CLE_DEROULE_MASQUE) === "1"; } catch { return false; }
  });
  const masquerDeroule = () => {
    try { localStorage.setItem(CLE_DEROULE_MASQUE, "1"); } catch { /* stockage indisponible */ }
    setDerouleMasque(true);
  };
  const demandeFormRef = useRef(null);
  const [authModal, setAuthModal] = useState(null);
  const [selectedCategorie, setSelectedCategorie] = useState(null);
  const [selectedServiceUid, setSelectedServiceUid] = useState(null);
  const [description, setDescription] = useState("");
  const [momentChoisi, setMomentChoisi] = useState(MOMENT_INITIAL);
  const [photosPanne, setPhotosPanne] = useState([]);
  const [videoPanne, setVideoPanne] = useState(null);
  const [copied, setCopied] = useState(null);
  const [clientCoords, setClientCoords] = useState(null);
  const [geoLoading, setGeoLoading] = useState(false);
  const [mapFullscreen, setMapFullscreen] = useState(false);
  const [photoAgrandie, setPhotoAgrandie] = useState(false);
  const [modePaiement, setModePaiement] = useState(PAIEMENT_EN_LIGNE_ACTIF ? "en_ligne" : "especes");

  // Retour de connexion ou d'inscription (?demande=1) : le formulaire se rouvre tout seul.
  useEffect(() => {
    if (searchParams.get("demande") !== "1" || !user || !artisan) return;
    setSearchParams((params) => {
      params.delete("demande");
      return params;
    }, { replace: true });
    if (user.role === "artisan") setAuthModal("artisan");
    else if (!sansMetier) setShowDemandeForm(true);
  }, [searchParams, setSearchParams, user, artisan, sansMetier]);

  // Un seul métier : il est déjà choisi.
  useEffect(() => {
    if (showDemandeForm && !selectedCategorie && artisan?.categories?.length === 1) {
      setSelectedCategorie(artisan.categories[0].uid);
    }
  }, [showDemandeForm, selectedCategorie, artisan]);

  const { data: categorieDetail } = useCategorie(selectedCategorie);
  const servicesList = categorieDetail?.services || [];

  useEffect(() => {
    if (artisan?.latitude && artisan?.longitude && !clientCoords && navigator.geolocation) {
      setGeoLoading(true);
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setClientCoords({ latitude: normalizeCoord(pos.coords.latitude), longitude: normalizeCoord(pos.coords.longitude) });
          setGeoLoading(false);
        },
        () => setGeoLoading(false),
        { enableHighAccuracy: true, timeout: 10000 }
      );
    }
  }, [artisan?.latitude, artisan?.longitude, clientCoords]);

  // Sur téléphone, le formulaire s'ouvre sous la carte de profil, hors de l'écran :
  // on descend jusqu'à lui. Sur grand écran il est souvent déjà visible : rien ne bouge.
  useEffect(() => {
    if (!showDemandeForm) return undefined;
    // Deux frames d'attente : appelé au montage, le défilement était annulé par le
    // démarrage de l'animation d'ouverture du formulaire (framer-motion).
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        const formulaire = demandeFormRef.current;
        if (!formulaire) return;
        const { top } = formulaire.getBoundingClientRect();
        if (top >= 80 && top <= window.innerHeight * 0.4) return;
        const sansAnimation = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        formulaire.scrollIntoView({ behavior: sansAnimation ? "auto" : "smooth", block: "start" });
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [showDemandeForm]);

  useEffect(() => {
    if (!photoAgrandie) return undefined;
    const fermerSurEchap = (e) => {
      if (e.key === "Escape") setPhotoAgrandie(false);
    };
    document.addEventListener("keydown", fermerSurEchap);
    return () => document.removeEventListener("keydown", fermerSurEchap);
  }, [photoAgrandie]);

  const retryGeo = () => {
    if (!navigator.geolocation) return;
    setGeoLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setClientCoords({ latitude: pos.coords.latitude, longitude: pos.coords.longitude });
        setGeoLoading(false);
      },
      () => setGeoLoading(false),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleCopy = async (text, type) => {
    await navigator.clipboard.writeText(text);
    setCopied(type);
    setTimeout(() => setCopied(null), 2000);
  };

  const containerVariants = {
    hidden: { opacity: 0 },
    visible: {
      opacity: 1,
      transition: { staggerChildren: 0.1 },
    },
  };

  const itemVariants = {
    hidden: { opacity: 0, y: 20 },
    visible: { opacity: 1, y: 0 },
  };

  if (isLoading)
    return (
      <div className="flex justify-center py-24">
        <Spinner size="lg" />
      </div>
    );
  if (!artisan)
    return (
      <div className="text-center py-24 text-gray-500">
        {getServerErrorMessage(artisanError) ? "Impossible de charger ce profil pour le moment." : "Artisan introuvable."}
      </div>
    );

  const handleDemande = async (e) => {
    e.preventDefault();
    if (!selectedCategorie) {
      toast.error("Veuillez choisir une catégorie.", { position: "top-right" });
      return;
    }
    if (!selectedServiceUid) {
      toast.error("Veuillez choisir une prestation ou \"Autre\".", { position: "top-right" });
      return;
    }
    const moment = momentPourApi(momentChoisi);
    if (moment.erreur) {
      toast.error(moment.erreur, { position: "top-right" });
      return;
    }
    const payload = {
      ...moment,
      artisan: artisan.id,
      description,
      mode_paiement: modePaiement,
      photos: photosPanne,
      video: videoPanne,
    };
    if (selectedServiceUid !== "autre") {
      payload.service_element = selectedServiceUid;
    }
    if (clientCoords) {
      payload.latitude_client = clientCoords.latitude;
      payload.longitude_client = clientCoords.longitude;
    }
    const { data: creee } = await createDemande.mutateAsync(payload);
    // Suite du parcours : « Mes demandes », la nouvelle demande en évidence.
    navigate(creee?.id ? `/dashboard-client?nouvelle=${creee.id}` : "/dashboard-client");
  };

  const resetForm = () => {
    setShowDemandeForm(false);
    setSelectedCategorie(null);
    setSelectedServiceUid(null);
    setDescription("");
    setMomentChoisi(MOMENT_INITIAL);
    setPhotosPanne([]);
    setVideoPanne(null);
  };

  const openDemandeOrAuth = () => {
    if (!user) {
      setAuthModal("login");
    } else if (user.role === "artisan") {
      setAuthModal("artisan");
    } else {
      setShowDemandeForm(true);
    }
  };

  // Après connexion ou inscription, retour sur cette fiche, formulaire ouvert.
  const retourFiche = encodeURIComponent(`/artisans/${uid}?demande=1`);
  const goToLogin = () => {
    setAuthModal(null);
    navigate(`/connexion?redirect=${retourFiche}`);
  };

  return (
    <main className="min-h-screen bg-gradient-to-br from-indigo-50/30 via-white to-indigo-50/30 py-8 px-4">
      <div className="max-w-5xl mx-auto">
        <motion.div
          initial={{ opacity: 0, x: -10 }}
          animate={{ opacity: 1, x: 0 }}
        >
          <BackLink
            fallback="/artisans"
            className="inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-indigo-600 hover:gap-2 transition-all duration-200 mb-6 font-medium"
          >
            <ArrowLeft className="w-4 h-4" />
            Retour
          </BackLink>
        </motion.div>

        <motion.div
          variants={containerVariants}
          initial="hidden"
          animate="visible"
          className="grid md:grid-cols-3 gap-8 items-start"
        >
          {/* Profil card */}
          <motion.div variants={itemVariants} className="md:col-span-1">
            <div className="bg-white rounded-xl border border-line p-6 text-center">
              {artisan.photo ? (
                <button
                  type="button"
                  onClick={() => setPhotoAgrandie(true)}
                  aria-label={`Agrandir la photo de ${artisan.prenom}`}
                  className="block w-28 h-28 mx-auto mb-5 rounded-full cursor-zoom-in hover:opacity-90 transition-opacity focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                >
                  <img
                    src={artisan.photo}
                    alt={artisan.prenom}
                    className="w-28 h-28 rounded-full object-cover border border-line"
                  />
                </button>
              ) : (
                <div className="w-28 h-28 rounded-full bg-indigo-50 text-indigo-700 flex items-center justify-center font-extrabold text-4xl uppercase mx-auto mb-5">
                  {artisan.prenom?.[0]}
                  {artisan.nom?.[0]}
                </div>
              )}
              {/* Visible seulement par l'artisan sur sa propre fiche */}
              {!artisan.photo && user?.artisan_uid === uid && (
                <ChoisirPhotoProfil className="-mt-2 mb-4 inline-flex items-center gap-1.5 text-sm font-semibold text-indigo-700 underline underline-offset-2 hover:text-indigo-800">
                  {({ enCours }) => (
                    <>
                      <Camera className="w-4 h-4" aria-hidden="true" />
                      {enCours ? "Envoi…" : "Ajouter ma photo"}
                    </>
                  )}
                </ChoisirPhotoProfil>
              )}

              <h1 className="text-2xl font-bold text-ink">
                {nomComplet(artisan)}
              </h1>
              {artisan.est_verifie && (
                <span className="inline-flex items-center mt-2 rounded-full px-2.5 py-1 text-xs font-bold bg-[#dff3e8] text-[#1f6b45]">
                  <BadgeCheck className="w-3.5 h-3.5 mr-1" /> Vérifié
                </span>
              )}

              <div className="flex flex-wrap justify-center gap-1.5 mt-2">
                {artisan.categories?.map((cat) => (
                  <span
                    key={cat.uid}
                    className="inline-flex items-center rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700"
                  >
                    {cat.nom}
                  </span>
                ))}
                {sansMetier && (
                  <span className="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700">
                    {artisan.metier_en_attente ? "Métier en cours de validation" : "Métier à préciser"}
                  </span>
                )}
              </div>

              <div className="flex items-center justify-center gap-2 mt-3 bg-canvas-soft border border-line-soft rounded-lg px-2.5 py-2">
                {totalAvis > 0 ? (
                  <>
                    <StarRating note={artisan.note_moyenne || 0} size="md" />
                    <span className="text-sm font-bold text-ink">({totalAvis})</span>
                  </>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-amber-600">
                    <Sparkles className="w-4 h-4" aria-hidden="true" />
                    Nouveau sur Bricolibe
                  </span>
                )}
              </div>

              <div className="flex items-center justify-center gap-1.5 mt-4 text-sm text-muted bg-canvas-soft border border-line-soft rounded-lg px-4 py-1.5">
                <MapPin className="w-4 h-4" />
                {[artisan.quartier, artisan.ville].filter(Boolean).join(", ")}
              </div>

              {artisan.distance_km != null && (
                <div className="flex items-center justify-center gap-1.5 mt-2 text-sm text-indigo-700">
                  <Navigation className="w-4 h-4" />
                  <span className="font-semibold">{artisan.position_approximative ? 'environ ' : ''}{artisan.distance_km} km</span>
                  <span className="text-muted">de vous</span>
                </div>
              )}

              {/* Map */}
              {artisan.latitude && artisan.longitude && (
                <div className="mt-5 rounded-lg overflow-hidden border border-line relative isolate" style={{ height: 180 }}>
                  <button
                    onClick={() => setMapFullscreen(true)}
                    className="absolute top-2 right-2 z-[1000] bg-white/80 hover:bg-white rounded-full p-1.5 shadow-md transition-colors"
                  >
                    <Maximize2 className="w-4 h-4 text-gray-600" />
                  </button>
                  <MapContainer
                    center={[artisan.latitude, artisan.longitude]}
                    zoom={14}
                    scrollWheelZoom={false}
                    dragging={false}
                    doubleClickZoom={false}
                    zoomControl={true}
                    style={{ height: "100%", width: "100%" }}
                  >
                    <FondCarte />
                    <Marker position={[artisan.latitude, artisan.longitude]} icon={artisanIcon}>
                      <Popup>{nomComplet(artisan)}</Popup>
                    </Marker>
                    {artisan.position_approximative && (
                      <Circle center={[artisan.latitude, artisan.longitude]} radius={RAYON_APPROXIMATIF_M} pathOptions={CERCLE_APPROXIMATIF} />
                    )}
                  </MapContainer>
                </div>
              )}
              {artisan.latitude && artisan.longitude && artisan.position_approximative && (
                <p className="mt-2 text-xs text-muted text-center">
                  Position approximative : quartier {artisan.quartier}
                </p>
              )}

              <div className="mt-4">
                {artisan.bloque || artisan.bloque_refus || artisan.suspendu ? (
                  <span className="inline-flex items-center rounded-full px-2.5 py-1 text-xs font-bold bg-canvas text-muted">
                    <AlertTriangle className="w-3.5 h-3.5 mr-1" /> Temporairement indisponible
                  </span>
                ) : artisan.disponible ? (
                  <span className="inline-flex items-center rounded-full px-2.5 py-1 text-xs font-bold bg-[#dff3e8] text-[#1f6b45]">
                    Disponible maintenant
                  </span>
                ) : (
                  <span className="inline-flex items-center rounded-full px-2.5 py-1 text-xs font-bold bg-canvas text-muted">
                    Pas disponible
                  </span>
                )}
              </div>

              {/* Contact buttons */}
              {!sansMetier && !artisan.bloque && !artisan.bloque_refus && !artisan.suspendu && (
                <div className="mt-6 flex flex-col gap-3">
                  <button
                    onClick={openDemandeOrAuth}
                    className="flex items-center justify-center gap-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold px-4 py-3 transition-colors duration-150"
                  >
                    Demander une intervention
                  </button>
                </div>
              )}

              {!artisan.suspendu && (
                <div className={sansMetier || artisan.bloque || artisan.bloque_refus ? "mt-6" : "mt-3"}>
                  <PartagerProfil artisan={artisan} soi={user?.artisan_uid === uid} pleineLargeur />
                </div>
              )}
            </div>
          </motion.div>

          {/* Détails + avis */}
          <div className="md:col-span-2 flex flex-col gap-6">
            {artisan.bio && (
              <motion.div variants={itemVariants} className="bg-white rounded-xl border border-line p-6">
                <h2 className="text-lg font-bold text-ink mb-3">
                  À propos
                </h2>
                <p className="text-muted leading-relaxed">{artisan.bio}</p>
              </motion.div>
            )}

            {/* Déroulé d'une intervention : rassure le client, remplit la colonne quand il n'y a ni bio ni avis */}
            {!showDemandeForm && !derouleMasque && user?.artisan_uid !== uid && (
              <motion.div variants={itemVariants} className="relative bg-white rounded-xl border border-line p-6">
                <button
                  type="button"
                  onClick={masquerDeroule}
                  aria-label="Fermer"
                  className="absolute top-3 right-3 rounded-full p-1.5 text-muted hover:bg-canvas-soft hover:text-ink transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
                <h2 className="text-lg font-bold text-ink mb-4 pr-8">Comment se passe une intervention ?</h2>
                <ol className="flex flex-col gap-4">
                  {[
                    { icon: Send, titre: "Vous envoyez votre demande", texte: "Décrivez votre besoin, ajoutez des photos si vous le souhaitez." },
                    { icon: Phone, titre: "L’artisan vous appelle", texte: `${nomComplet(artisan).split(" ")[0] || "L’artisan"} vous contacte pour comprendre le problème et convenir du rendez-vous.` },
                    { icon: Star, titre: "Vous donnez votre avis", texte: "Après l’intervention, votre note aide les autres clients à choisir." },
                  ].map(({ icon: Icon, titre, texte }, i) => (
                    <li key={titre} className="flex gap-3">
                      <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-indigo-700">
                        <Icon className="w-4 h-4" aria-hidden="true" />
                        <span className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-indigo-600 text-[10px] font-bold text-white">{i + 1}</span>
                      </span>
                      <div>
                        <p className="text-sm font-semibold text-ink">{titre}</p>
                        <p className="text-sm text-muted">{texte}</p>
                      </div>
                    </li>
                  ))}
                </ol>
                {artisan.est_verifie && (
                  <p className="mt-5 flex items-start gap-2 rounded-lg bg-[#eef8f2] px-3 py-2.5 text-sm text-[#1f6b45]">
                    <BadgeCheck className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                    Profil vérifié : l’équipe Bricolibe a contrôlé le dossier professionnel de cet artisan.
                  </p>
                )}
              </motion.div>
            )}

            {/* Formulaire demande */}
            {showDemandeForm && (
              <motion.div
                ref={demandeFormRef}
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                className="bg-white rounded-xl border border-indigo-300 p-6 scroll-mt-20"
              >
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-lg font-bold text-ink">
                    Décrivez votre besoin
                  </h2>
                  <button
                    type="button"
                    onClick={resetForm}
                    className="p-2 rounded-full hover:bg-gray-100 text-gray-400 hover:text-gray-700 transition-colors"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
                <form onSubmit={handleDemande} className="flex flex-col gap-4">

                  {/* 1. Select catégorie */}
                  <div>
                    <label className="block text-xs font-semibold text-muted mb-1.5">
                      Type de dépannage
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-muted">
                        <List className="w-4 h-4" />
                      </div>
                      <select
                        value={selectedCategorie || ""}
                        onChange={(e) => {
                          const val = e.target.value || null;
                          setSelectedCategorie(val);
                          setSelectedServiceUid(null);
                        }}
                        className="w-full pl-10 pr-4 py-3 bg-canvas-soft border border-line rounded-lg text-ink text-sm focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 transition-colors duration-150 appearance-none"
                      >
                        <option value="">-- Choisir une catégorie --</option>
                        {artisan.categories?.map((cat) => (
                          <option key={cat.uid} value={cat.uid}>{cat.nom}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* 2. Select service (affiché si catégorie réelle choisie) */}
                  {selectedCategorie && (
                    <div>
                      <label className="block text-xs font-semibold text-muted mb-1.5">
                        Prestation
                      </label>
                      <div className="relative">
                        <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-muted">
                          <Tag className="w-4 h-4" />
                        </div>
                        <select
                          value={selectedServiceUid || ""}
                          onChange={(e) => setSelectedServiceUid(e.target.value || null)}
                          className="w-full pl-10 pr-4 py-3 bg-canvas-soft border border-line rounded-lg text-ink text-sm focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 transition-colors duration-150 appearance-none"
                        >
                          <option value="">-- Choisir une prestation --</option>
                          {servicesList.map((svc) => (
                            <option key={svc.uid} value={svc.uid}>
                              {svc.nom}
                            </option>
                          ))}
                          <option value="autre">Autre</option>
                        </select>
                      </div>
                    </div>
                  )}

                  {/* Note pour la prestation "Autre" */}
                  {selectedServiceUid === "autre" && (
                    <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-4 py-3">
                      Vous pouvez décrire votre besoin dans la section ci-dessous. L'artisan fixera le prix après discussion avec vous.
                    </p>
                  )}

                  {/* 3. Textarea description */}
                  <div>
                    <label className="block text-xs font-semibold text-muted mb-1.5">
                      Description de votre besoin
                    </label>
                    <textarea
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Décrivez votre problème en détail (ex: Fuite sous l'évier, besoin d'intervention rapide...). L'artisan fixera le prix après discussion."
                      rows={4}
                      required
                      className="w-full px-4 py-3 bg-canvas-soft border border-line rounded-lg text-ink placeholder:text-muted focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 transition-colors duration-150 resize-none"
                    />
                  </div>

                  {/* Moment souhaité : dès que possible, aujourd'hui à une heure, un autre jour */}
                  <ChoixMoment valeur={momentChoisi} onChange={setMomentChoisi} />

                  {/* 4. Photos de la panne (facultatives) */}
                  <PhotosPicker
                    photos={photosPanne}
                    onChange={setPhotosPanne}
                    label="Photos de la panne (facultatif)"
                    aide="Jusqu'à 5 photos : elles aident l'artisan à voir le travail à faire et à fixer un prix juste."
                  />
                  <VideoPicker video={videoPanne} onChange={setVideoPanne} />

                  {/* Geolocation status */}
                  <div className="flex items-center justify-between rounded-lg bg-canvas-soft border border-line-soft px-4 py-3">
                    <div className="flex items-center gap-2 text-sm">
                      <LocateFixed className={`w-4 h-4 ${clientCoords ? 'text-emerald-600' : 'text-muted'}`} />
                      {clientCoords ? (
                        <span className="text-emerald-700 font-medium">
                          Position captée
                        </span>
                      ) : geoLoading ? (
                        <span className="text-muted">Détection de votre position...</span>
                      ) : (
                        <span className="text-muted">Position non disponible</span>
                      )}
                    </div>
                    {!clientCoords && !geoLoading && (
                      <button type="button" onClick={retryGeo} className="text-xs text-indigo-700 hover:text-indigo-800 font-semibold">
                        Activer
                      </button>
                    )}
                  </div>

                  {/* Mode de paiement */}
                  <div>
                    <label className="block text-xs font-semibold text-muted mb-1.5">
                      Moyen de paiement
                    </label>
                    <div className="grid grid-cols-2 gap-3">
                      <label
                        aria-disabled={!PAIEMENT_EN_LIGNE_ACTIF}
                        className={`flex items-start gap-2 px-4 py-3 rounded-lg border transition-colors duration-150 ${
                          !PAIEMENT_EN_LIGNE_ACTIF
                            ? "border-line bg-canvas-soft opacity-50 cursor-not-allowed"
                            : modePaiement === "en_ligne" ? "border-indigo-500 bg-indigo-50 cursor-pointer" : "border-line bg-canvas-soft cursor-pointer"
                        }`}
                      >
                        <input
                          type="radio"
                          name="mode_paiement"
                          value="en_ligne"
                          checked={modePaiement === "en_ligne"}
                          onChange={() => setModePaiement("en_ligne")}
                          disabled={!PAIEMENT_EN_LIGNE_ACTIF}
                          className="mt-1"
                        />
                        <span>
                          <span className="block text-sm font-bold text-ink">En ligne</span>
                          <span className="block text-xs text-muted">
                            {PAIEMENT_EN_LIGNE_ACTIF
                              ? "Wave, Orange Money, Free Money ou carte — paiement recommandé, sécurisé."
                              : "Momentanément indisponible."}
                          </span>
                        </span>
                      </label>
                      <label className={`flex items-start gap-2 px-4 py-3 rounded-lg border cursor-pointer transition-colors duration-150 ${modePaiement === "especes" ? "border-indigo-500 bg-indigo-50" : "border-line bg-canvas-soft"}`}>
                        <input
                          type="radio"
                          name="mode_paiement"
                          value="especes"
                          checked={modePaiement === "especes"}
                          onChange={() => setModePaiement("especes")}
                          className="mt-1"
                        />
                        <span>
                          <span className="block text-sm font-bold text-ink">En espèces</span>
                          <span className="block text-xs text-muted">Paiement comptant à l'artisan, à confirmer sur la plateforme.</span>
                        </span>
                      </label>
                    </div>
                  </div>

                  <div className="flex gap-3">
                    <button
                      type="submit"
                      className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold px-6 py-2.5 transition-colors duration-150 disabled:opacity-70"
                      disabled={createDemande.isLoading}
                    >
                      {createDemande.isLoading ? "Envoi..." : (
                        <>
                          Envoyer <Send className="w-4 h-4" />
                        </>
                      )}
                    </button>
                  </div>
                </form>
              </motion.div>
            )}

            {/* Réalisations : avant / après (accord du client) et travaux réalisés (badge) */}
            <PortfolioArtisan uid={uid} />

            {/* Avis */}
            <motion.div variants={itemVariants} className="bg-white rounded-xl border border-line p-6">
              <h2 className="text-lg font-bold text-ink mb-4 flex items-center gap-2">
                Avis clients <span className="text-xs font-semibold text-muted bg-canvas px-2 py-0.5 rounded-full">{totalAvis}</span>
              </h2>

              {totalAvis === 0 ? (
                <p className="text-sm text-muted">
                  Pas encore d’avis : faites partie des premiers clients à noter cet artisan après une intervention.
                </p>
              ) : (
                <>
                  <div className="flex flex-col gap-5">
                    {avis.slice(0, 5).map((a) => (
                      <div
                        key={a.id}
                        className="border-b border-line-soft pb-5 last:border-0 last:pb-0"
                      >
                        <div className="flex items-center justify-between mb-2">
                          <span className="text-sm font-bold text-ink">
                            {a.client_nom}
                          </span>
                          <span className="text-xs text-muted">
                            {new Date(a.created_at).toLocaleDateString("fr-FR")}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 mb-1.5">
                          <StarRating note={a.note} size="sm" showNote={false} />
                        </div>
                        {a.commentaire && (
                          <p className="text-sm text-muted leading-relaxed">
                            {a.commentaire}
                          </p>
                        )}
                        {a.reponse_artisan && (
                          <div className="mt-3 bg-canvas-soft border border-line-soft rounded-lg p-4">
                            <div className="flex items-center justify-between gap-3 mb-1">
                              <p className="text-xs font-semibold text-indigo-700">
                                Réponse de l'artisan
                              </p>
                              {a.reponse_artisan_at && (
                                <span className="text-xs text-muted">
                                  {new Date(a.reponse_artisan_at).toLocaleDateString("fr-FR")}
                                </span>
                              )}
                            </div>
                            <p className="text-sm text-ink">
                              {a.reponse_artisan}
                            </p>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                  {totalAvis > 5 && (
                    <Link
                      to={`${artisan.chemin || `/artisans/${uid}`}/avis`}
                      className="mt-5 inline-flex items-center gap-2 text-sm font-bold text-indigo-700 hover:text-indigo-800 transition-colors duration-150"
                    >
                      Voir les {totalAvis} avis →
                    </Link>
                  )}
                </>
              )}
            </motion.div>
          </div>
        </motion.div>
      </div>

      {/* Photo agrandie */}
      {photoAgrandie && artisan.photo && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Photo de ${artisan.prenom} ${artisan.nom}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 cursor-zoom-out"
          onClick={() => setPhotoAgrandie(false)}
        >
          <button
            type="button"
            autoFocus
            aria-label="Fermer"
            onClick={() => setPhotoAgrandie(false)}
            className="absolute top-4 right-4 bg-white/90 hover:bg-white rounded-full p-2 transition-colors"
          >
            <X className="w-5 h-5 text-ink" />
          </button>
          <motion.img
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.15 }}
            src={artisan.photo}
            alt={`${artisan.prenom} ${artisan.nom}`}
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-full rounded-xl object-contain cursor-default"
          />
        </div>
      )}

      {/* Fullscreen map modal */}
      {mapFullscreen && artisan.latitude && artisan.longitude && (
        <div className="fixed inset-0 z-50">
          <div className="absolute inset-0 bg-black/40" onClick={() => setMapFullscreen(false)} />
          <div className="absolute inset-0 m-4 md:m-8 rounded-2xl overflow-hidden shadow-2xl">
            <button
              onClick={() => setMapFullscreen(false)}
              className="absolute top-3 right-3 z-[1000] bg-white/90 hover:bg-white rounded-full p-2 shadow-lg transition-colors"
            >
              <X className="w-5 h-5 text-gray-700" />
            </button>
            <MapContainer
              center={[artisan.latitude, artisan.longitude]}
              zoom={14}
              scrollWheelZoom={true}
              dragging={true}
              doubleClickZoom={true}
              zoomControl={true}
              style={{ height: "100%", width: "100%" }}
            >
              <FondCarte />
              <Marker position={[artisan.latitude, artisan.longitude]} icon={artisanIcon}>
                <Popup>
                  {nomComplet(artisan)}
                  {artisan.position_approximative && <><br />Position approximative : quartier {artisan.quartier}</>}
                </Popup>
              </Marker>
              {artisan.position_approximative && (
                <Circle center={[artisan.latitude, artisan.longitude]} radius={RAYON_APPROXIMATIF_M} pathOptions={CERCLE_APPROXIMATIF} />
              )}
              {clientCoords && (
                <Marker position={[clientCoords.latitude, clientCoords.longitude]} icon={clientIcon}>
                  <Popup>Ma position</Popup>
                </Marker>
              )}
              {clientCoords && (
                <FitBounds
                  artisanPos={[artisan.latitude, artisan.longitude]}
                  clientPos={[clientCoords.latitude, clientCoords.longitude]}
                />
              )}
            </MapContainer>
            {clientCoords && (
              <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-[1000] bg-white/90 backdrop-blur-sm rounded-full px-4 py-2 shadow-xl border border-gray-200 flex items-center gap-4 text-sm">
                <span className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-full bg-indigo-600 inline-block"></span> Artisan
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-full bg-emerald-500 inline-block"></span> Vous
                </span>
              </div>
            )}
          </div>
        </div>
      )}
      {/* Auth modal (visitor / artisan) */}
      {authModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4"
          onClick={() => setAuthModal(null)}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-xl border border-line w-full max-w-md p-6"
          >
            <div className="flex items-start justify-between mb-4">
              <div className="w-12 h-12 rounded-full bg-indigo-50 text-indigo-700 flex items-center justify-center">
                {authModal === "artisan" ? (
                  <Briefcase className="w-6 h-6" />
                ) : (
                  <LogIn className="w-6 h-6" />
                )}
              </div>
              <button
                type="button"
                onClick={() => setAuthModal(null)}
                className="p-2 rounded-full hover:bg-gray-100 text-gray-400 hover:text-gray-700 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <h3 className="text-lg font-bold text-ink mb-2">
              {authModal === "artisan"
                ? "Connexion client requise"
                : "Connectez-vous pour envoyer votre demande"}
            </h3>

            <p className="text-sm text-muted leading-relaxed">
              {authModal === "artisan"
                ? "Les demandes d’intervention sont réservées aux comptes clients. Connectez-vous avec un compte client pour envoyer une demande à cet artisan."
                : "Pour envoyer une demande à cet artisan, vous devez être connecté : cela lui permet de vous recontacter, de suivre le statut de votre demande et de confirmer le prix depuis votre tableau de bord."}
            </p>

            <div className="mt-6 flex flex-col gap-3">
              <button
                type="button"
                onClick={goToLogin}
                className="flex items-center justify-center gap-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold px-4 py-3 transition-colors duration-150"
              >
                <LogIn className="w-4 h-4" /> Se connecter
              </button>
              {authModal === "login" && (
                <Link
                  to={`/inscription?redirect=${retourFiche}`}
                  className="inline-flex items-center justify-center text-sm font-semibold text-indigo-700 hover:text-indigo-800 transition-colors"
                >
                  Créer un compte
                </Link>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </main>
  );
}
