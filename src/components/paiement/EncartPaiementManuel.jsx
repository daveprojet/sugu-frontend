import { Phone, Smartphone } from 'lucide-react'
import IconeWhatsapp from '@/components/common/IconeWhatsapp'
import { NUMERO_PAIEMENT } from '@/utils/constants'

/**
 * Règlement d'une commission sans PayTech (paiement en ligne coupé) : l'artisan
 * envoie le montant sur le Wave ou l'Orange Money de Bricolibe, et peut nous
 * joindre sur ce même numéro en cas de souci.
 */
export default function EncartPaiementManuel({ montant }) {
  return (
    <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-4 text-sm text-indigo-900">
      <p className="flex items-center gap-2 font-bold">
        <Smartphone className="w-4 h-4 flex-shrink-0" /> Comment régler votre commission
      </p>
      <p className="mt-2 leading-relaxed">
        Le paiement en ligne est momentanément indisponible. Envoyez
        {montant ? <> <strong>{montant.toLocaleString('fr-FR')} FCFA</strong></> : ' le montant dû'} par{' '}
        <strong>Wave</strong> ou <strong>Orange Money</strong> au{' '}
        <strong className="whitespace-nowrap">{NUMERO_PAIEMENT.affichage}</strong>, depuis votre propre compte.
        Votre commission est validée dès réception.
      </p>
      <p className="mt-2 leading-relaxed">
        Un souci ? Contactez-nous sur ce même numéro.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <a
          href={`tel:${NUMERO_PAIEMENT.tel}`}
          className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
        >
          <Phone className="w-3.5 h-3.5" /> Appeler
        </a>
        <a
          href={NUMERO_PAIEMENT.whatsapp}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-50"
        >
          <IconeWhatsapp className="w-3.5 h-3.5" /> WhatsApp
        </a>
      </div>
    </div>
  )
}
