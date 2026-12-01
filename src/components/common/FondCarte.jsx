import { TileLayer } from "react-leaflet";

/** Fond de carte OpenStreetMap. OSM bloque les demandes sans provenance (« Access blocked ») :
 * l'origine du site est envoyée même si la page a une Referrer-Policy plus stricte. */
export default function FondCarte() {
  return (
    <TileLayer
      attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
      url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
      maxZoom={19}
      referrerPolicy="strict-origin-when-cross-origin"
    />
  );
}
