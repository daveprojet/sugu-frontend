import { Link } from 'react-router-dom'
import { useQuery } from 'react-query'
import { ArrowRight } from 'lucide-react'
import { marketplaceService } from '@/services/api'
import OeuvreCard from '@/components/marketplace/OeuvreCard'

/** Œuvres de la Marketplace sur l'accueil : « À la une », complétées par les packs Pro et Galerie.
 *  Rien ne s'affiche tant qu'aucune œuvre n'est éligible (ni pendant le chargement). */
export default function OeuvresAccueil() {
  const { data: oeuvres = [] } = useQuery(
    'marketplace-accueil',
    () => marketplaceService.accueil().then((r) => r.data),
    { staleTime: 5 * 60 * 1000 },
  )
  if (!oeuvres.length) return null
  // Des rangées complètes de 4 sur grand écran (4 ou 8 œuvres) dès qu'il y en a assez.
  const affichees = oeuvres.length >= 4 ? oeuvres.slice(0, oeuvres.length - (oeuvres.length % 4)) : oeuvres

  return (
    <section className="bg-white border-t border-line py-16 md:py-20 px-4">
      <div className="max-w-7xl mx-auto">
        <div className="mb-10 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div className="text-center md:text-left">
            <p className="text-sm font-semibold text-primary-600 mb-1">Marketplace Bricolibe</p>
            <h2 className="font-display text-3xl md:text-4xl font-bold text-ink mb-3">Œuvres à la une</h2>
            <p className="text-muted text-lg">Des pièces uniques d’artistes du Sénégal, achetées directement auprès de leurs créateurs.</p>
          </div>
          <Link to="/marketplace" className="inline-flex items-center justify-center gap-2 self-center rounded-lg bg-indigo-600 px-5 py-3 text-sm font-semibold text-white hover:bg-indigo-700 md:self-auto">
            Voir toutes les œuvres <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4">
          {affichees.map((o) => <OeuvreCard key={o.uid} oeuvre={o} />)}
        </div>
      </div>
    </section>
  )
}
