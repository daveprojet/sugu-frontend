import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from 'react-query'
import { toast } from 'react-toastify'
import { useAuth } from '@/context/AuthContext'
import { artisanService } from '@/services/api'
import { extractApiError, getUploadErrorMessage } from '@/utils/errors'
import { compresserImage } from '@/utils/images'

export const MAX_VIDEO = 30 * 1024 * 1024
export const ACCEPT_PHOTO = 'image/jpeg,image/png,image/webp'
export const ACCEPT_VIDEO = 'video/*,.mp4,.mov,.webm,.3gp,.m4v'

// Certains téléphones ne donnent pas le type du fichier : l'extension sert alors.
const genre = (fichier) => {
  if (fichier.type) return fichier.type.split('/')[0]
  const ext = fichier.name.split('.').pop().toLowerCase()
  if (['jpg', 'jpeg', 'png', 'webp'].includes(ext)) return 'image'
  return ['mp4', 'mov', 'webm', '3gp', 'm4v'].includes(ext) ? 'video' : ''
}

/** Contrôle avant l'envoi (le serveur vérifie aussi) : évite un long téléversement refusé.
 *  attendu : 'photo' ou 'video'. */
export function erreurFichier(fichier, attendu) {
  const g = genre(fichier)
  if (attendu === 'photo' && g !== 'image') return `« ${fichier.name} » n'est pas une photo.`
  if (attendu === 'video' && g !== 'video') return `« ${fichier.name} » n'est pas une vidéo.`
  if (g === 'image') return null // réduite avant l'envoi
  if (g === 'video') return fichier.size > MAX_VIDEO ? `La vidéo « ${fichier.name} » dépasse 30 Mo (1 minute environ).` : null
  return `« ${fichier.name} » n'est ni une photo ni une vidéo.`
}

const preparer = (fichier) => {
  if (genre(fichier) !== 'image') return fichier
  return compresserImage(fichier.type ? fichier : new File([fichier], fichier.name, { type: 'image/jpeg' }))
}

/** Galerie (photos et vidéos) de l'artisan connecté : liste, ajout et retrait. */
export function useMediasArtisan() {
  const { user } = useAuth()
  const uid = user?.artisan_uid
  const queryClient = useQueryClient()
  const cle = ['artisan-medias', uid]

  const requete = useQuery(cle, () => artisanService.medias(uid).then((r) => r.data), { enabled: !!uid })

  const apresChangement = (donnees) => {
    queryClient.setQueryData(cle, donnees)
    queryClient.invalidateQueries(['artisan-portfolio', uid])
  }
  // Un fichier à la fois : requêtes courtes, et les fichiers déjà passés restent si la connexion coupe.
  const [progression, setProgression] = useState(0)
  const ajout = useMutation(async (fichiers) => {
    setProgression(0)
    let faits = 0
    try {
      for (const fichier of fichiers) {
        const base = faits
        const pret = await preparer(fichier)
        const { data } = await artisanService.ajouterMedias(
          uid, [pret], (p) => setProgression(Math.round(((base + p / 100) / fichiers.length) * 100)),
        )
        apresChangement(data)
        faits += 1
      }
    } catch (err) {
      err.bilan = faits ? `${faits} fichier${faits > 1 ? 's' : ''} sur ${fichiers.length} ajouté${faits > 1 ? 's' : ''}. ` : ''
      throw err
    }
  }, {
    onSuccess: () => toast.success('Ajouté à votre profil.'),
    onError: (err) => toast.error(
      (err.bilan || '') + (getUploadErrorMessage(err) || (err.isAxiosError ? extractApiError(err, "L'envoi n'a pas abouti.") : err.message)),
    ),
  })
  const retrait = useMutation((mediaUid) => artisanService.supprimerMedia(uid, mediaUid).then((r) => r.data), {
    onSuccess: apresChangement,
    onError: (err) => toast.error(extractApiError(err, 'Impossible de retirer ce fichier.')),
  })

  const medias = requete.data?.medias || []
  const nbPhotos = medias.filter((m) => m.type === 'PHOTO').length
  return {
    uid,
    isLoading: requete.isLoading,
    medias,
    nbPhotos,
    nbVideos: medias.length - nbPhotos,
    maxPhotos: requete.data?.max_photos ?? 20,
    maxVideos: requete.data?.max_videos ?? 3,
    ajout,
    progression,
    retrait,
  }
}
