import { useState, useEffect } from 'react'
import { motion } from 'framer-motion'
import { Link } from 'react-router-dom'
import { toast } from 'react-toastify'
import {
  IdCard,
  Upload,
  CheckCircle,
  XCircle,
  Clock,
  ArrowLeft,
  FileImage,
  Camera,
} from 'lucide-react'
import BackLink from '@/components/common/BackLink'
import { useAuth } from '@/context/AuthContext'
import { useIdentite, useUploadIdentite } from '@/hooks/useArtisans'
import { IDENTITE_OBLIGATOIRE, STATUTS_IDENTITE } from '@/utils/constants'
import {
  TYPE_PIECES,
  resolveImageUrl,
} from '@/utils/helpers'
import { preparerPhotoIdentite } from '@/utils/images'
import Spinner from '@/components/common/Spinner'
import CameraCapture from '@/components/common/CameraCapture'
import TexteMisEnForme from '@/components/common/TexteMisEnForme'

export default function IdentitePiecePage() {
  const { user } = useAuth()
  const uid = user?.artisan_uid
  const { data: identite, isLoading, isError, error } = useIdentite(uid)
  const uploadIdentite = useUploadIdentite()

  const [typePiece, setTypePiece] = useState('cni')
  const [rectoFile, setRectoFile] = useState(null)
  const [versoFile, setVersoFile] = useState(null)
  const [rectoPreview, setRectoPreview] = useState(null)
  const [versoPreview, setVersoPreview] = useState(null)
  const [selfieFile, setSelfieFile] = useState(null)
  const [selfiePreview, setSelfiePreview] = useState(null)
  const [showCamera, setShowCamera] = useState(false)
  const [preparations, setPreparations] = useState(0)
  const [progression, setProgression] = useState(0)

  useEffect(() => {
    if (identite) {
      setTypePiece(identite.type_piece || 'cni')
    }
  }, [identite])

  const statut = identite?.statut || 'EN_ATTENTE'
  const statutConfig = STATUTS_IDENTITE[statut] || STATUTS_IDENTITE.EN_ATTENTE
  const isVerified = statut === 'VERIFIEE'
  const hasIdentity = !!identite
  // Un nouvel envoi n'est possible que sans pièce ou après un refus : en
  // attente ou vérifiée, la pièce ne peut plus être remplacée (le serveur refuse aussi).
  const peutEnvoyer = !hasIdentity || !identite.recto || statut === 'REJETEE'
  const versoRequis = typePiece !== 'passeport'

  // Photo réduite dès sa sélection ; l'envoi attend la fin de la préparation.
  const preparer = async (file, setFichier, setApercu) => {
    if (!file) return
    setPreparations((n) => n + 1)
    try {
      const photo = await preparerPhotoIdentite(file)
      setFichier(photo)
      setApercu(URL.createObjectURL(photo))
    } catch (err) {
      toast.error(err.message)
    } finally {
      setPreparations((n) => n - 1)
    }
  }

  const choisir = (setFichier, setApercu) => (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    preparer(file, setFichier, setApercu)
  }

  const removeRecto = () => {
    setRectoFile(null)
    setRectoPreview(null)
  }

  const removeVerso = () => {
    setVersoFile(null)
    setVersoPreview(null)
  }

  const removeSelfie = () => {
    setSelfieFile(null)
    setSelfiePreview(null)
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    const manquantes = [
      !rectoFile && !identite?.recto && 'le recto',
      versoRequis && !versoFile && !identite?.verso && 'le verso',
      !selfieFile && !identite?.selfie && 'le selfie avec la pièce',
    ].filter(Boolean)
    if (manquantes.length) {
      toast.error(`Photo manquante : ${manquantes.join(', ')}.`)
      return
    }

    const formData = new FormData()
    formData.append('type_piece', typePiece)
    if (rectoFile) formData.append('recto', rectoFile)
    if (selfieFile) formData.append('selfie', selfieFile)
    if (versoRequis && versoFile) formData.append('verso', versoFile)

    setProgression(0)
    try {
      await uploadIdentite.mutateAsync({ uid, formData, onProgression: setProgression })
      setRectoFile(null)
      setVersoFile(null)
      setSelfieFile(null)
      setRectoPreview(null)
      setVersoPreview(null)
      setSelfiePreview(null)
    } catch {
      // handled by mutation onError
    }
  }

  const containerVariants = {
    hidden: { opacity: 0 },
    visible: { opacity: 1, transition: { staggerChildren: 0.1 } },
  }
  const itemVariants = {
    hidden: { opacity: 0, y: 20 },
    visible: { opacity: 1, y: 0 },
  }

  if (isLoading) {
    return (
      <main className="min-h-screen bg-gradient-to-br from-indigo-50/30 via-white to-indigo-50/30 flex items-center justify-center">
        <Spinner size="lg" />
      </main>
    )
  }

  if (isError && error?.response?.status === 404 && !identite) {
    // 404 means no identity document yet — that's ok, show the form
  }

  return (
    <main className="min-h-screen bg-gradient-to-br from-indigo-50/30 via-white to-indigo-50/30 py-8 px-4">
      <div className="max-w-3xl mx-auto space-y-8">
        {/* Header */}
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex items-center justify-between"
        >
          <div className="flex items-center gap-4">
            <BackLink
              fallback="/mon-profil"
              className="w-10 h-10 rounded-full bg-white border border-line flex items-center justify-center text-muted hover:text-indigo-700 hover:border-indigo-300 transition-colors duration-150"
            >
              <ArrowLeft className="w-5 h-5" />
            </BackLink>
            <div>
              <p className="text-sm font-semibold text-indigo-700 mb-0.5 uppercase tracking-wider">
                Espace Artisan
              </p>
              <h1 className="font-display text-2xl md:text-3xl font-bold text-ink">
                Ma pièce d'identité
              </h1>
            </div>
          </div>
        </motion.div>

        {/* Status Banner */}
        {hasIdentity && (
          <motion.div
            variants={itemVariants}
            className={`rounded-xl border p-5 flex items-center gap-4 ${
              isVerified
                ? 'bg-emerald-50 border-emerald-200'
                : statut === 'REJETEE'
                ? 'bg-red-50 border-red-200'
                : 'bg-amber-50 border-amber-200'
            }`}
          >
            <div className={`w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0 ${
              isVerified
                ? 'bg-emerald-100 text-emerald-600'
                : statut === 'REJETEE'
                ? 'bg-red-100 text-red-600'
                : 'bg-amber-100 text-amber-600'
            }`}>
              {isVerified ? <CheckCircle className="w-6 h-6" /> : statut === 'REJETEE' ? <XCircle className="w-6 h-6" /> : <Clock className="w-6 h-6" />}
            </div>
            <div className="flex-1">
              <span className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-bold ${statutConfig.color}`}>
                {statutConfig.label}
              </span>
              {statut === 'REJETEE' && identite?.motif_rejet && (
                <div className="mt-2 text-sm text-red-700">
                  <p className="font-semibold">Motif :</p>
                  <TexteMisEnForme texte={identite.motif_rejet} />
                </div>
              )}
              {statut === 'EN_ATTENTE' && (
                <p className="mt-1 text-sm text-amber-700">
                  Votre pièce d'identité est en cours de vérification.{IDENTITE_OBLIGATOIRE && ' Votre profil apparaîtra dans la recherche dès sa validation.'}
                </p>
              )}
              {isVerified && (
                <p className="mt-1 text-sm text-emerald-700">
                  Identité vérifiée{IDENTITE_OBLIGATOIRE && ' : votre profil est visible dans la recherche'}. Pour obtenir le badge « Vérifié », complétez votre{' '}
                  <Link to="/mon-profil/dossier" className="underline font-semibold">dossier professionnel</Link>.
                </p>
              )}
            </div>
          </motion.div>
        )}

        <motion.div
          variants={containerVariants}
          initial="hidden"
          animate="visible"
          className="space-y-6"
        >
          {/* Current Documents Preview */}
          {hasIdentity && (identite.recto || identite.verso || identite.selfie) && (
            <motion.div variants={itemVariants} className="bg-white rounded-xl border border-line p-6 md:p-8">
              <div className="flex items-center gap-3 mb-5">
                <div className="w-8 h-8 rounded-lg bg-indigo-50 flex items-center justify-center text-indigo-700">
                  <FileImage className="w-4 h-4" />
                </div>
                <h2 className="text-lg font-bold text-ink">
                  Documents actuels
                </h2>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {identite.recto && (
                  <div>
                    <p className="text-xs font-semibold text-muted mb-2">Recto</p>
                    <img
                      src={rectoPreview || resolveImageUrl(identite.recto)}
                      alt="Recto pièce d'identité"
                      className="w-full rounded-lg border border-line object-cover max-h-64"
                    />
                  </div>
                )}
                {identite.verso && (
                  <div>
                    <p className="text-xs font-semibold text-muted mb-2">Verso</p>
                    <img
                      src={versoPreview || resolveImageUrl(identite.verso)}
                      alt="Verso pièce d'identité"
                      className="w-full rounded-lg border border-line object-cover max-h-64"
                    />
                  </div>
                )}
                {identite.selfie && (
                  <div>
                    <p className="text-xs font-semibold text-muted mb-2">Selfie</p>
                    <img
                      src={selfiePreview || resolveImageUrl(identite.selfie)}
                      alt="Selfie avec pièce d'identité"
                      className="w-full rounded-lg border border-line object-cover max-h-64"
                    />
                  </div>
                )}
              </div>
            </motion.div>
          )}

          {/* Formulaire : seulement sans pièce envoyée ou après un refus */}
          {peutEnvoyer && (
            <motion.div variants={itemVariants} className="bg-white rounded-xl border border-line p-6 md:p-8">
              <div className="flex items-center gap-3 mb-6">
                <div className="w-8 h-8 rounded-lg bg-indigo-50 flex items-center justify-center text-indigo-700">
                  <Upload className="w-4 h-4" />
                </div>
                <h2 className="text-lg font-bold text-ink">
                  {statut === 'REJETEE' ? 'Envoyer une nouvelle' : 'Ajouter ma'} pièce d'identité
                </h2>
              </div>

              <form onSubmit={handleSubmit} className="space-y-6">
                {/* Type de pièce */}
                <div>
                  <label className="block text-sm font-semibold text-ink mb-2">
                    Type de pièce
                  </label>
                  <select
                    value={typePiece}
                    onChange={(e) => setTypePiece(e.target.value)}
                    className="w-full px-4 py-3 rounded-lg border border-line bg-canvas-soft focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 transition-colors duration-150 text-sm text-ink outline-none"
                  >
                    {TYPE_PIECES.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Recto */}
                <div>
                  <label className="block text-sm font-semibold text-ink mb-2">
                    {versoRequis ? 'Recto' : "Page d'identité (avec la photo)"} <span className="text-red-500">*</span>
                  </label>
                  <div className="flex items-start gap-4">
                    <label className="flex-1 flex flex-col items-center justify-center h-40 rounded-lg border-2 border-dashed border-line bg-canvas-soft hover:bg-indigo-50 hover:border-indigo-300 cursor-pointer transition-colors duration-150 group">
                      <Upload className="w-8 h-8 text-muted group-hover:text-indigo-700 transition-colors mb-2" />
                      <span className="text-sm font-medium text-muted group-hover:text-indigo-700">
                        {rectoFile ? rectoFile.name : 'Cliquez pour sélectionner'}
                      </span>
                      <span className="text-xs text-muted mt-1">JPG, PNG</span>
                      <input
                        type="file"
                        accept="image/jpeg,image/jpg,image/png"
                        onChange={choisir(setRectoFile, setRectoPreview)}
                        className="hidden"
                      />
                    </label>
                    {rectoPreview && (
                      <div className="relative flex-shrink-0">
                        <img
                          src={rectoPreview}
                          alt="Aperçu recto"
                          className="h-40 w-32 rounded-lg border border-line object-cover"
                        />
                        <button
                          type="button"
                          onClick={removeRecto}
                          className="absolute -top-2 -right-2 w-6 h-6 bg-red-500 text-white rounded-full flex items-center justify-center text-xs hover:bg-red-600 transition-colors"
                        >
                          ✕
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Verso : un passeport n'en a pas */}
                {versoRequis && (
                <div>
                  <label className="block text-sm font-semibold text-ink mb-2">
                    Verso <span className="text-red-500">*</span>
                  </label>
                  <div className="flex items-start gap-4">
                    <label className="flex-1 flex flex-col items-center justify-center h-40 rounded-lg border-2 border-dashed border-line bg-canvas-soft hover:bg-indigo-50 hover:border-indigo-300 cursor-pointer transition-colors duration-150 group">
                      <Upload className="w-8 h-8 text-muted group-hover:text-indigo-700 transition-colors mb-2" />
                      <span className="text-sm font-medium text-muted group-hover:text-indigo-700">
                        {versoFile ? versoFile.name : 'Cliquez pour sélectionner'}
                      </span>
                      <span className="text-xs text-muted mt-1">JPG, PNG</span>
                      <input
                        type="file"
                        accept="image/jpeg,image/jpg,image/png"
                        onChange={choisir(setVersoFile, setVersoPreview)}
                        className="hidden"
                      />
                    </label>
                    {versoPreview && (
                      <div className="relative flex-shrink-0">
                        <img
                          src={versoPreview}
                          alt="Aperçu verso"
                          className="h-40 w-32 rounded-lg border border-line object-cover"
                        />
                        <button
                          type="button"
                          onClick={removeVerso}
                          className="absolute -top-2 -right-2 w-6 h-6 bg-red-500 text-white rounded-full flex items-center justify-center text-xs hover:bg-red-600 transition-colors"
                        >
                          ✕
                        </button>
                      </div>
                    )}
                  </div>
                </div>
                )}

                {/* Selfie */}
                <div>
                  <label className="block text-sm font-semibold text-ink mb-2">
                    Selfie avec la pièce à côté du visage <span className="text-red-500">*</span>
                  </label>
                  <p className="text-xs text-muted mb-3 ml-1">
                    Prenez une photo de vous avec votre pièce d'identité visible à côté de votre visage
                  </p>
                  <div className="flex items-start gap-4">
                    <div
                      onClick={() => setShowCamera(true)}
                      className="flex-1 flex flex-col items-center justify-center h-40 rounded-lg border-2 border-dashed border-line bg-canvas-soft hover:bg-indigo-50 hover:border-indigo-300 cursor-pointer transition-colors duration-150 group"
                    >
                      <Camera className="w-8 h-8 text-muted group-hover:text-indigo-700 transition-colors mb-2" />
                      <span className="text-sm font-medium text-muted group-hover:text-indigo-700">
                        {selfieFile ? selfieFile.name : 'Prendre une photo avec la caméra'}
                      </span>
                    </div>
                    {selfiePreview && (
                      <div className="relative flex-shrink-0">
                        <img
                          src={selfiePreview}
                          alt="Aperçu selfie"
                          className="h-40 w-32 rounded-lg border border-line object-cover"
                        />
                        <button
                          type="button"
                          onClick={removeSelfie}
                          className="absolute -top-2 -right-2 w-6 h-6 bg-red-500 text-white rounded-full flex items-center justify-center text-xs hover:bg-red-600 transition-colors"
                        >
                          ✕
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Submit */}
                <div className="flex justify-end pt-2">
                  <button
                    type="submit"
                    disabled={uploadIdentite.isLoading || preparations > 0}
                    className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold px-6 py-3 transition-colors duration-150 disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {uploadIdentite.isLoading ? (
                      <span className="flex items-center gap-2">
                        <Spinner size="sm" color="white" />
                        {progression < 100 ? `Envoi en cours… ${progression} %` : 'Enregistrement…'}
                      </span>
                    ) : preparations > 0 ? (
                      <span className="flex items-center gap-2">
                        <Spinner size="sm" color="white" /> Préparation de la photo…
                      </span>
                    ) : (
                      <>
                        <Upload className="w-4 h-4" /> Envoyer
                      </>
                    )}
                  </button>
                </div>
              </form>
            </motion.div>
          )}
        </motion.div>
      </div>

      {showCamera && (
        <CameraCapture
          onCapture={(file) => {
            setShowCamera(false)
            preparer(file, setSelfieFile, setSelfiePreview)
          }}
          onClose={() => setShowCamera(false)}
        />
      )}
    </main>
  )
}
