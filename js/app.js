// PSMV Nîmes : carte du secteur sauvegardé et fiche de la parcelle choisie. Page statique,
// sans IA : tout vient de donnees/ (fichiers locaux) et des fonds IGN de la Géoplateforme.

import { CONFIG } from "./config.js";
import * as T from "./terrain.js";
import { ficheHtml } from "./fiche.js";
import { installerCalques } from "./carte-calques.js";
import * as Planche from "./planche.js";

// Leaflet 1.9.4 copié dans lib/ (21/12/2026) : aucun script ni style ne vient d'un service externe.
const LEAFLET = "../lib/leaflet/"; // relatif à js/ pour import(), voir chargerLeaflet
const WMTS = "https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&TILEMATRIXSET=PM_0_19&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&STYLE=normal";
const WFS = "https://data.geopf.fr/wfs/ows?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&outputFormat=application/json";
const ATTRIBUTION = '<a href="https://www.ign.fr/" target="_blank" rel="noopener">IGN</a> · Géoplateforme';
const CENTRE_VILLE = [[43.8325, 4.3500], [43.8435, 4.3680]]; // avant le chargement du contour du secteur

const $ = (id) => document.getElementById(id);
let L, carte, tables, parcellesCarte = new Map(), selection = null, contourHors = null;

// ---------- en-tête et pied ----------

/** Fenêtres « Méthode et limites » et « Mentions légales » : fermeture par ×, Échap ou clic à côté. */
function dialogues() {
  for (const b of document.querySelectorAll("[data-dialogue]")) b.addEventListener("click", () => $(b.dataset.dialogue).showModal());
  for (const d of document.querySelectorAll("dialog.dialogue")) {
    d.querySelector(".dialogue-fermer").addEventListener("click", () => d.close());
    d.addEventListener("click", (ev) => { if (ev.target === d) d.close(); });
  }
}

function textes() {
  document.title = `${CONFIG.titre} · en date du ${CONFIG.date}`;
  $("titre-date").textContent = `(en date du ${CONFIG.date})`;
  $("titre-app").title = CONFIG.dateDetail;
  $("avertissement").textContent = CONFIG.avertissement;
  $("source").textContent = `Source : ${CONFIG.source}`;
  $("lien-officiel").href = CONFIG.lienOfficiel;
  $("lien-officiel").textContent = CONFIG.lienOfficielTexte + " ↗";
  $("lien-reglement").href = CONFIG.lienReglement;
  $("lien-reglement").textContent = CONFIG.lienReglementTexte + " ↗";
  $("cabinet").textContent = CONFIG.cabinet;
  $("site").href = $("logo-entete").href = CONFIG.site;
  $("site").textContent = CONFIG.site.replace(/^https?:\/\//, "");
}

// ---------- carte ----------

function chargerLeaflet() {
  const css = document.createElement("link");
  css.rel = "stylesheet";
  css.href = "lib/leaflet/leaflet.css";
  document.head.append(css);
  return import(LEAFLET + "leaflet-src.esm.js");
}

const wmts = (couche, format, options = {}) => L.tileLayer(`${WMTS}&LAYER=${couche}&FORMAT=${format}`, { maxZoom: 21, maxNativeZoom: 19, attribution: ATTRIBUTION, ...options });

const STYLE_REPOS = { stroke: false, fill: true, fillOpacity: 0 };
const STYLE_SURVOL = { stroke: true, color: "#0c2c54", weight: 2, fill: true, fillOpacity: 0 };
const STYLE_CHOIX = { stroke: true, color: "#e11d48", weight: 3, fill: true, fillColor: "#e11d48", fillOpacity: 0.12 };

async function creerCarte() {
  L = await chargerLeaflet();
  carte = L.map($("carte"), { zoomControl: true, preferCanvas: true, minZoom: 12 });
  carte.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noopener">Leaflet</a>');
  carte.fitBounds(CENTRE_VILLE);
  const plan = wmts("GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2", "image/png").addTo(carte);
  const photo = wmts("ORTHOIMAGERY.ORTHOPHOTOS", "image/jpeg");
  const cadastre = wmts("CADASTRALPARCELS.PARCELLAIRE_EXPRESS", "image/png", { minZoom: 16, opacity: 0.8 }).addTo(carte);
  // Contrôles à gauche : l'angle haut droit est pris par l'extrait de la planche.
  L.control.layers({ "Plan IGN": plan, "Photographies aériennes": photo }, { "Cadastre": cadastre }, { position: "topleft" }).addTo(carte);
  installerCalques(L, carte, { initial: "psmv", position: "topleft", positionLegende: "bottomleft" });
  Planche.installer(L);
  L.control.scale({ imperial: false, position: "bottomleft" }).addTo(carte);

  // Couche invisible des parcelles du secteur : survol et clic, quel que soit le calque affiché.
  const geo = await fetch("donnees/psmv-planche-carte.geojson", { cache: "no-cache" }).then((r) => r.json());
  const couche = L.geoJSON(geo, {
    style: () => STYLE_REPOS,
    onEachFeature: (f, l) => {
      parcellesCarte.set(f.properties.id, l);
      l.bindTooltip(() => T.libelleParcelle(f.properties.id), { sticky: true, direction: "top", offset: [0, -6] });
      l.on("mouseover", () => { if (l !== selection) l.setStyle(STYLE_SURVOL); });
      l.on("mouseout", () => { if (l !== selection) l.setStyle(STYLE_REPOS); });
      l.on("click", (ev) => { L.DomEvent.stopPropagation(ev); choisir(f.properties.id, { centrer: false }); });
    },
  }).addTo(carte);
  carte.fitBounds(couche.getBounds(), { padding: [10, 10] });
  carte.on("click", (ev) => {
    L.popup({ closeButton: false, autoClose: true }).setLatLng(ev.latlng)
      .setContent("Hors du secteur sauvegardé : pas de fiche.").openOn(carte);
  });
}

/** Marges du cadrage : à droite, la place de l'extrait de la planche (affiché en haut à droite). */
function cadrage() {
  const extrait = Math.min(380, 0.4 * $("carte").clientWidth) + 24;
  return { maxZoom: 18, paddingTopLeft: [60, 60], paddingBottomRight: [extrait + 40, 60] };
}

async function montrerSurCarte(id, centrer) {
  if (!carte) return;
  if (selection) selection.setStyle(STYLE_REPOS);
  if (contourHors) { contourHors.remove(); contourHors = null; }
  selection = parcellesCarte.get(id) ?? null;
  if (selection) {
    selection.setStyle(STYLE_CHOIX);
    selection.bringToFront();
    if (centrer) carte.fitBounds(selection.getBounds(), cadrage());
    return;
  }
  // Parcelle du secteur absente du calque (non lue sur la planche) : contour IGN.
  try {
    const filtre = encodeURIComponent(`idu='30189${id}'`);
    const geo = await fetch(`${WFS}&TYPENAMES=CADASTRALPARCELS.PARCELLAIRE_EXPRESS:parcelle&CQL_FILTER=${filtre}`).then((r) => r.json());
    if (!geo.features?.length) return;
    contourHors = L.geoJSON(geo, { style: STYLE_CHOIX, interactive: false }).addTo(carte);
    if (centrer) carte.fitBounds(contourHors.getBounds(), cadrage());
  } catch (e) { console.warn("contour :", e); }
}

// ---------- fiche ----------

function choisir(id, { centrer = true, adresse = null } = {}) {
  const f = T.fiche(tables, id);
  if (!f) return;
  $("fiche").innerHTML = ficheHtml(f);
  $("fiche").scrollTop = 0;
  $("champ-parcelle").value = f.libelle;
  $("champ-adresse").value = adresse ?? "";
  if (location.hash !== "#" + id) history.replaceState(null, "", "#" + id);
  montrerSurCarte(id, centrer);
  Planche.montrer(id);
}

// ---------- recherche (adresse ou parcelle, limitée au secteur) ----------

function installerChamp(champ, liste, proposer, message) {
  let propositions = [], rang = -1;
  const afficher = () => {
    liste.innerHTML = propositions.map((p, i) => `<li role="option" data-i="${i}"${i === rang ? ' aria-selected="true"' : ""}>${p.texte.replace(/[&<]/g, (c) => (c === "&" ? "&amp;" : "&lt;"))}</li>`).join("");
    liste.hidden = !propositions.length;
  };
  const valider = (p) => {
    if (!p) return;
    propositions = []; afficher();
    choisir(p.id, { adresse: champ.id === "champ-adresse" ? p.texte : null });
    $("message-recherche").textContent = "";
  };
  champ.addEventListener("input", () => {
    propositions = champ.value.trim().length >= 2 ? proposer(tables, champ.value) : [];
    rang = propositions.length ? 0 : -1;
    afficher();
    $("message-recherche").textContent = champ.value.trim().length >= 3 && !propositions.length ? message : "";
  });
  champ.addEventListener("keydown", (ev) => {
    if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
      if (!propositions.length) return;
      ev.preventDefault();
      rang = (rang + (ev.key === "ArrowDown" ? 1 : -1) + propositions.length) % propositions.length;
      afficher();
    } else if (ev.key === "Enter") {
      ev.preventDefault();
      valider(propositions[rang] ?? propositions[0]);
    } else if (ev.key === "Escape") {
      propositions = []; afficher();
    }
  });
  liste.addEventListener("mousedown", (ev) => {
    const li = ev.target.closest("li");
    if (li) { ev.preventDefault(); valider(propositions[+li.dataset.i]); }
  });
  champ.addEventListener("blur", () => setTimeout(() => { propositions = []; afficher(); }, 100));
}

// ---------- démarrage ----------

async function demarrer() {
  textes();
  dialogues();
  $("replier").addEventListener("click", () => document.body.classList.add("menu-replie"));
  $("deplier").addEventListener("click", () => document.body.classList.remove("menu-replie"));
  try {
    tables = await T.charger();
  } catch (e) {
    $("fiche").innerHTML = `<p class="vide">Données introuvables (${e.message}). Lancez le serveur depuis la racine du projet.</p>`;
    return;
  }
  installerChamp($("champ-adresse"), $("liste-adresse"), T.proposerAdresses, "Aucune adresse du secteur sauvegardé ne correspond.");
  installerChamp($("champ-parcelle"), $("liste-parcelle"), T.proposerParcelles, "Aucune parcelle du secteur sauvegardé ne correspond (sections DO, EY, EZ).");
  try {
    await creerCarte();
  } catch (e) {
    $("carte").textContent = "Carte indisponible (pas d'accès au CDN ou à l'IGN).";
    console.warn("carte :", e);
  }
  const depart = location.hash.slice(1);
  if (depart && tables.parcelles[depart]) choisir(depart);
  window.psmv = { tables: () => tables, choisir, carte: () => carte, couche: () => parcellesCarte };
}

demarrer();
