// Vidéos envoyées depuis le navigateur : réduites avant l'envoi, comme les photos.
// Une vidéo de téléphone pèse 15 à 40 Mo la minute (1080p ou 4K) ; ré-encodée en 720p
// à ~1,5 Mbit/s elle tombe vers 10 Mo la minute : moins de data mobile, et l'envoi
// reste sous la limite serveur (20 Mo).
//
// Le ré-encodage passe par un <canvas> et MediaRecorder : la vidéo est lue une fois,
// donc il dure aussi longtemps qu'elle (30 s pour une vidéo de 30 s). Navigateur trop
// ancien ou erreur : le fichier d'origine est renvoyé tel quel, le serveur bornant le poids.

const COTE_MAX = 720 // plus petit côté (portrait comme paysage)
const DEBIT_VIDEO = 1_500_000
const DEBIT_AUDIO = 96_000
const IMAGES_PAR_SECONDE = 30
// En dessous de ce poids, le gain ne vaut pas l'attente : la vidéo part telle quelle.
export const SEUIL_COMPRESSION = 6 * 1024 * 1024

// MP4 d'abord (lu partout, y compris sur iPhone), WEBM sinon.
const FORMATS = [
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
]

export function compressionVideoPossible() {
  return typeof window !== 'undefined'
    && typeof window.MediaRecorder !== 'undefined'
    && typeof HTMLCanvasElement !== 'undefined'
    && typeof HTMLCanvasElement.prototype.captureStream === 'function'
    && FORMATS.some((f) => window.MediaRecorder.isTypeSupported(f))
}

const attendre = (cible, evenement) => new Promise((resolve, reject) => {
  cible.addEventListener(evenement, resolve, { once: true })
  cible.addEventListener('error', () => reject(new Error('illisible')), { once: true })
})

// Piste son de la vidéo, sans la jouer dans les haut-parleurs. null si le navigateur refuse.
async function pisteSon(video) {
  const Contexte = window.AudioContext || window.webkitAudioContext
  if (!Contexte) return null
  const contexte = new Contexte()
  try {
    const source = contexte.createMediaElementSource(video)
    const destination = contexte.createMediaStreamDestination()
    source.connect(destination)
    if (contexte.state === 'suspended') {
      await Promise.race([contexte.resume(), new Promise((r) => setTimeout(r, 1000))])
    }
    if (contexte.state !== 'running') throw new Error('son indisponible')
    return { contexte, pistes: destination.stream.getAudioTracks() }
  } catch {
    contexte.close().catch(() => {})
    return null
  }
}

/**
 * Réduit une vidéo (720p, ~1,5 Mbit/s). `onProgression(pourcentage)` suit l'avancement.
 * Renvoie un File plus léger, ou le fichier d'origine si la compression est impossible
 * ou n'apporte rien.
 */
export async function compresserVideo(file, { onProgression } = {}) {
  if (file.size <= SEUIL_COMPRESSION || !compressionVideoPossible()) return file

  const url = URL.createObjectURL(file)
  const video = document.createElement('video')
  video.playsInline = true
  video.preload = 'auto'
  video.src = url
  let son = null
  const pistes = []
  try {
    await attendre(video, 'loadedmetadata')
    const { videoWidth: l, videoHeight: h } = video
    if (!l || !h) return file
    const echelle = Math.min(1, COTE_MAX / Math.min(l, h))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round((l * echelle) / 2) * 2
    canvas.height = Math.round((h * echelle) / 2) * 2
    const ctx = canvas.getContext('2d')

    const flux = canvas.captureStream(IMAGES_PAR_SECONDE)
    pistes.push(...flux.getTracks())
    son = await pisteSon(video)
    if (son) son.pistes.forEach((p) => { flux.addTrack(p); pistes.push(p) })
    else video.muted = true // vidéo sans le son : seulement si elle est trop lourde pour partir telle quelle
    if (!son && file.size <= 20 * 1024 * 1024) return file

    const format = FORMATS.find((f) => window.MediaRecorder.isTypeSupported(f))
    const enregistreur = new window.MediaRecorder(flux, {
      mimeType: format, videoBitsPerSecond: DEBIT_VIDEO, audioBitsPerSecond: DEBIT_AUDIO,
    })
    const morceaux = []
    enregistreur.ondataavailable = (e) => { if (e.data?.size) morceaux.push(e.data) }
    const fin = new Promise((resolve, reject) => {
      enregistreur.onstop = resolve
      enregistreur.onerror = () => reject(new Error('échec de l’enregistrement'))
    })

    // Copie chaque image de la vidéo dans le canvas tant qu'elle joue.
    const dessiner = () => {
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
      if (video.ended || video.paused) return
      if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(dessiner)
      else requestAnimationFrame(dessiner)
    }
    video.addEventListener('timeupdate', () => {
      if (video.duration && Number.isFinite(video.duration)) {
        onProgression?.(Math.min(99, Math.round((video.currentTime / video.duration) * 100)))
      }
    })
    video.addEventListener('ended', () => { if (enregistreur.state !== 'inactive') enregistreur.stop() }, { once: true })

    enregistreur.start(1000)
    await video.play()
    dessiner()
    await fin

    const type = format.split(';')[0]
    const blob = new Blob(morceaux, { type })
    if (!blob.size || blob.size >= file.size) return file
    onProgression?.(100)
    const nom = `${file.name.replace(/\.[^.]+$/, '') || 'video'}.${type === 'video/mp4' ? 'mp4' : 'webm'}`
    return new File([blob], nom, { type })
  } catch {
    return file
  } finally {
    video.pause()
    pistes.forEach((p) => p.stop())
    son?.contexte.close().catch(() => {})
    video.removeAttribute('src')
    URL.revokeObjectURL(url)
  }
}
