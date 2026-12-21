// Extrait de la planche graphique officielle autour de la parcelle choisie : petite carte en
// haut à droite, par-dessus la carte principale. Les tuiles sont celles du document, telles
// quelles (pas reprojetées) : seule la position de la parcelle vient du calage sur le cadastre.
//
// Repère des tuiles (outil psmv-planche de Parcelle Claire) : planche tournée de 90° vers la
// gauche, lat = x PDF, lng = hauteur PDF - y ; au zoom z, 2^z pixels par point PDF.

import { CONFIG } from "./config.js";

const BASE = "donnees/";
let L, vue, contour, info, contours, ecart;
let pret = null;
const $ = (id) => document.getElementById(id);

async function preparer(leaflet) {
  L = leaflet;
  const [i, c] = await Promise.all(["planche/info.json", "planche-contours.json"].map((f) => fetch(BASE + f, { cache: "no-cache" }).then((r) => r.json())));
  info = i;
  contours = c.contours;
  ecart = c.ecart_rms_m;
  const haut = info.hauteur, larg = info.largeur;
  const crs = L.Util.extend({}, L.CRS.Simple, { transformation: new L.Transformation(1, 0, -1, haut) });
  vue = L.map($("planche-vue"), { crs, minZoom: -1, maxZoom: 4, zoomSnap: 0.5, attributionControl: false, preferCanvas: true });
  const limites = L.latLngBounds([0, 0], [haut, larg]);
  L.tileLayer(BASE + "planche/{z}/{x}_{y}.png", {
    tileSize: info.tuile, bounds: limites, minZoom: -1, maxZoom: 4, minNativeZoom: info.z_min, maxNativeZoom: info.z_max,
  }).addTo(vue);
  vue.setMaxBounds(limites.pad(0.05));
  $("planche-legende").innerHTML = `Extrait de la <a href="${CONFIG.lienOfficiel}" target="_blank" rel="noopener">planche graphique officielle du PSMV</a> (modification n°3, 8/01/2016, nimes.fr), dessin d'origine. `
    + `Contour rouge : la parcelle, placée par calage sur le cadastre (écart moyen ${String(ecart).replace(".", ",")} m).`;
  $("planche-fermer").addEventListener("click", fermer);
  $("planche-taille").addEventListener("click", () => {
    const grande = $("planche").classList.toggle("grande");
    $("planche-taille").title = grande ? "Réduire l'extrait" : "Agrandir l'extrait";
    setTimeout(() => { vue.invalidateSize(); if (contour) vue.fitBounds(contour.getBounds(), { padding: [30, 30], maxZoom: 3 }); }, 0);
  });
}

/** Installe l'extrait (une fois Leaflet chargé). */
export function installer(leaflet) {
  pret ??= preparer(leaflet).catch((e) => { console.warn("planche :", e); pret = null; throw e; });
  return pret;
}

/** La parcelle (identifiant court) a-t-elle un contour sur la planche ? */
export async function existe(id) {
  try { await pret; } catch { return false; }
  return Boolean(contours?.[id]);
}

/** Centre l'extrait sur la parcelle (identifiant court), ou le masque si elle n'est pas sur la planche.
 *  afficher = false (téléphone) : prépare l'extrait sans l'ouvrir ; ouvrir() l'affiche en plein écran. */
export async function montrer(id, { afficher = true } = {}) {
  try { await pret; } catch { return; }
  if (!vue) return;
  if (contour) { contour.remove(); contour = null; }
  const anneaux = contours[id];
  if (!anneaux) { fermer(); return; }
  contour = L.polygon(anneaux, { color: "#e11d48", weight: 3, fill: false, interactive: false }).addTo(vue);
  if (afficher) ouvrir(); else fermer();
}

function fermer() {
  $("planche").hidden = true;
  document.body.classList.remove("planche-ouverte");
}

/** Affiche l'extrait, cadré sur la parcelle choisie. */
export function ouvrir() {
  if (!vue || !contour) return;
  $("planche").hidden = false;
  document.body.classList.add("planche-ouverte"); // téléphone : la planche passe devant la fiche et la recherche
  vue.invalidateSize();
  vue.fitBounds(contour.getBounds(), { padding: [30, 30], maxZoom: 3 });
}
