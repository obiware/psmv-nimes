// Copié de Parcelle Claire (faisabilite_nimes/poc/js/carte-calques.js, 21/12/2026), adapté :
// calque SPR par défaut, données dans donnees/, survol et clic des parcelles gérés par app.js.
//
// Calques du Géoportail de l'urbanisme sur la carte du terrain (17/12/2026, choix
// d'Alexandre) : zonage du PLU ou prescriptions du PLU, jamais les deux ensemble.
// Rien ici n'entre dans le contexte du modèle, et rien n'est stocké chez nous : tout
// vient du WMS / WFS de data.geopf.fr, sans clé.
//
// Légende des prescriptions : la légende nationale du GPU compte 131 entrées. On ne
// montre que celles des prescriptions présentes dans la vue :
// - les entrées (titre, filtre sur typepsc/stypepsc) viennent de GetLegendGraphic en
//   JSON ;
// - les pictogrammes viennent de la même légende en image, sans texte : une bande de
//   20 px par entrée, dans le même ordre, affichée en sprite CSS ;
// - les prescriptions de la vue viennent du WFS (typepsc, stypepsc, libellé de Nîmes),
//   sans géométrie.

const WMS = "https://data.geopf.fr/wms-v/wms";
const WFS = "https://data.geopf.fr/wfs/ows?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&outputFormat=application/json";
const LEGENDE = `${WMS}?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetLegendGraphic&LAYER=prescription`;
const PICTOS = `${LEGENDE}&FORMAT=image/png&WIDTH=20&HEIGHT=20&TRANSPARENT=true&LEGEND_OPTIONS=forceLabels:off;forceTitles:off`;
const PAS = 20; // hauteur d'une entrée dans l'image des pictogrammes
const ZOOM_PRESCRIPTIONS = 16; // en deçà, le WMS du GPU ne dessine pas les prescriptions
const PARTITION = "DU_30189";
const ATTRIBUTION = '<a href="https://www.geoportail-urbanisme.gouv.fr/" target="_blank" rel="noopener">Géoportail de l\'urbanisme</a>';
const SOUS_COUCHES = [["surf", "prescription_surf"], ["lin", "prescription_lin"], ["pct", "prescription_pct"]];

const echapper = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// ---------- filtres des règles de style (sous-ensemble de CQL) ----------

/** Filtre « [typepsc = '07' AND (stypepsc IS NULL OR stypepsc <> '53')] » → fonction(propriétés). */
export function compilerFiltre(texte) {
  if (!texte) return () => true; // règle « sinon »
  const jetons = [];
  const re = /\s*(\(|\)|,|<>|=|'[^']*'|[A-Za-z_]+)/y;
  const source = texte.trim().replace(/^\[|\]$/g, "");
  let m;
  while (re.lastIndex < source.length && (m = re.exec(source))) jetons.push(m[1]);
  if (re.lastIndex < source.trim().length) throw new Error("filtre non lu : " + texte);
  let i = 0;
  const voir = () => jetons[i];
  const prendre = (attendu) => {
    const j = jetons[i++];
    if (attendu && j?.toUpperCase() !== attendu) throw new Error(`attendu ${attendu} : ${texte}`);
    return j;
  };
  const valeur = () => { const j = prendre(); if (!/^'/.test(j)) throw new Error("valeur : " + texte); return j.slice(1, -1); };
  function facteur() {
    if (voir() === "(") { prendre(); const e = ou(); prendre(")"); return e; }
    const champ = prendre().toLowerCase();
    const op = prendre().toUpperCase();
    if (op === "=") { const v = valeur(); return (p) => p[champ] === v; }
    if (op === "<>") { const v = valeur(); return (p) => p[champ] != null && p[champ] !== v; }
    if (op === "IN") {
      prendre("(");
      const vs = [valeur()];
      while (voir() === ",") { prendre(); vs.push(valeur()); }
      prendre(")");
      return (p) => vs.includes(p[champ]);
    }
    if (op === "IS") {
      const non = voir()?.toUpperCase() === "NOT" && prendre();
      prendre("NULL");
      return non ? (p) => p[champ] != null : (p) => p[champ] == null;
    }
    throw new Error("opérateur : " + texte);
  }
  function et() { let a = facteur(); while (voir()?.toUpperCase() === "AND") { prendre(); const g = a, d = facteur(); a = (p) => g(p) && d(p); } return a; }
  function ou() { let a = et(); while (voir()?.toUpperCase() === "OR") { prendre(); const g = a, d = et(); a = (p) => g(p) || d(p); } return a; }
  const f = ou();
  if (i !== jetons.length) throw new Error("filtre non lu : " + texte);
  return f;
}

/** Libellé de Nîmes sans son numéro ni son code de fin (« Emplacement réservé A64 » → « Emplacement réservé »). */
export function libelleCourt(l) {
  let s = (l ?? "").replace(/\s+/g, " ").trim();
  for (;;) {
    const t = s.replace(/\s*(?:-|:)?\s*(?:N°\s*\d+|[A-Z]*\d[\w,.]*m?|[A-Z]{1,4}(?:-[A-Z]{1,8})+)$/u, "").trim();
    // Garder « Alignement à 4,00m » entier : le nombre y fait partie de la phrase.
    if (t === s || !t || /\s(?:à|de|du|des|d')$/u.test(t)) break;
    s = t;
  }
  return s;
}

// ---------- légende ----------

let regles = null; // { surf: [{ titre, test, rang }], lin: […], pct: […] }, ou null si indisponible
let pictosOk = false;

async function chargerRegles() {
  if (regles) return regles;
  const [json, hauteur] = await Promise.all([
    fetch(`${LEGENDE}&FORMAT=application/json`).then((r) => r.json()),
    new Promise((ok) => { const img = new Image(); img.onload = () => ok(img.naturalHeight); img.onerror = () => ok(0); img.src = PICTOS; }),
  ]);
  const r = { surf: [], lin: [], pct: [] };
  let rang = 0;
  for (const couche of json.Legend ?? []) {
    const genre = SOUS_COUCHES.find(([, nom]) => couche.layerName?.startsWith(nom + "_"))?.[0];
    for (const regle of couche.rules ?? []) {
      let test = null;
      try { test = compilerFiltre(regle.filter); } catch (e) { console.warn("carte, légende :", e.message); }
      if (genre && test) r[genre].push({ titre: regle.title, test, rang });
      rang++;
    }
  }
  // Les pictogrammes ne sont utilisables que si l'image a bien une bande par entrée.
  pictosOk = hauteur === rang * PAS;
  regles = r;
  return r;
}

async function prescriptionsDansLaVue(carte, signal) {
  const b = carte.getBounds();
  // INTERSECTS plutôt que BBOX : BBOX ne teste que l'emprise des objets, et une longue
  // bande (zone non aedificandi le long de l'A9) « toucherait » tout le centre-ville.
  // EPSG:4326, latitude puis longitude (vérifié le 17/12/2026).
  const [s, w, n, e] = [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()];
  const filtre = `partition='${PARTITION}' AND INTERSECTS(the_geom,POLYGON((${s} ${w},${s} ${e},${n} ${e},${n} ${w},${s} ${w})))`;
  const lots = await Promise.all(SOUS_COUCHES.map(async ([genre, nom]) => {
    const r = await fetch(`${WFS}&TYPENAMES=wfs_du:${nom}&PROPERTYNAME=typepsc,stypepsc,libelle&COUNT=3000&CQL_FILTER=${encodeURIComponent(filtre)}`, { signal });
    if (!r.ok) throw new Error(`WFS : HTTP ${r.status}`);
    return (await r.json()).features.map((f) => ({ genre, ...f.properties }));
  }));
  return lots.flat();
}

function entreesLegende(prescriptions, r) {
  const parRang = new Map();
  for (const p of prescriptions) {
    const regle = r[p.genre].find((x) => x.test(p));
    if (!regle) continue;
    const e = parRang.get(regle.rang) ?? { ...regle, nombre: 0, libelles: new Map() };
    e.nombre++;
    const court = libelleCourt(p.libelle);
    if (court) e.libelles.set(court, (e.libelles.get(court) ?? 0) + 1);
    parRang.set(regle.rang, e);
  }
  return [...parRang.values()].sort((a, b) => b.nombre - a.nombre);
}

function htmlEntree(e) {
  const locaux = [...e.libelles.entries()].sort((a, b) => b[1] - a[1]).map(([l]) => l);
  // Le libellé de Nîmes est plus parlant que le titre national quand il n'y en a qu'un.
  const titre = locaux.length === 1 ? locaux[0] : e.titre;
  const detail = locaux.length > 1 ? locaux.slice(0, 3).join(" · ") + (locaux.length > 3 ? " …" : "") : locaux.length === 1 && locaux[0] !== e.titre ? e.titre : "";
  const picto = pictosOk ? `<span class="picto" style="background-image:url('${PICTOS}');background-position:0 -${e.rang * PAS}px"></span>` : `<span class="picto"></span>`;
  return `<li>${picto}<span class="texte"><span class="titre">${echapper(titre)}</span>${detail ? `<span class="detail">${echapper(detail)}</span>` : ""}</span></li>`;
}

// ---------- calque PSMV (lecture de la planche graphique de 2016) ----------

const PSMV_CARTE = "donnees/psmv-planche-carte.geojson";
export const PSMV_COULEURS = {
  "3": ["#222", "3 immeuble protégé MH"], "4": ["#777", "4 façade, fragments MH"],
  "5": ["#c0392b", "5 démolition interdite"], "5bis": ["#e67e22", "5 bis ensemble urbain"],
  "6": ["#f1c40f", "6 peut être remplacé"], "7": ["#fff176", "7 modification imposable"],
  "9": ["#ff7043", "9 (7 + 8)"], "8": ["#d50000", "8 emprise imposée"],
};

/** Parcelles du PSMV colorées par la catégorie d'immeuble qui en couvre la plus grande part. */
function calquePsmv(L) {
  const groupe = L.layerGroup();
  fetch(PSMV_CARTE, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`)))).then((geo) => {
    L.geoJSON(geo, {
      style: (f) => ({ color: "#444", weight: 0.5, fillColor: PSMV_COULEURS[f.properties.c]?.[0] ?? "#ccc", fillOpacity: 0.55 }),
      interactive: false,
    }).addTo(groupe);
  }).catch((e) => console.warn("carte, calque PSMV :", e));
  return groupe;
}

function legendePsmv() {
  return `<ul>${Object.values(PSMV_COULEURS).map(([c, t]) => `<li><span class="picto" style="background:${c};opacity:.75;border:1px solid #444"></span><span class="texte">${t}</span></li>`).join("")}`
    + `<li><span class="picto" style="background:#ccc;border:1px solid #444"></span><span class="texte">aucun immeuble lu</span></li></ul>`
    + `<p class="note">Catégorie dominante de chaque parcelle, lue sur la planche graphique du PSMV (modification n°3, 8/01/2016). Le plan officiel fait foi.</p>`;
}

// ---------- contrôles ----------

/** Ajoute à la carte le choix exclusif du calque et la légende des prescriptions. */
export function installerCalques(L, carte, { initial = "aucun", position = "topright", positionLegende = "bottomright" } = {}) {
  const wms = (couche, options) => L.tileLayer.wms(WMS, {
    layers: couche, format: "image/png", transparent: true, version: "1.3.0", tileSize: 512,
    maxZoom: 21, attribution: ATTRIBUTION, ...options,
  });
  const calques = {
    aucun: null,
    zonage: wms("du", { opacity: 0.5 }),
    prescriptions: wms("prescription", { opacity: 0.9 }),
    psmv: null, // chargé au premier choix
  };
  let actif = "aucun";

  // Choix du calque : boutons radio, un seul calque à la fois. Replié par défaut (un
  // bouton qui donne le calque courant) pour ne pas encombrer la petite carte.
  const NOMS = { aucun: "Aucun", zonage: "Zonage PLU", prescriptions: "Prescriptions PLU", psmv: "SPR (PSMV planche 2016)" };
  let choixDiv = null;
  const Choix = L.Control.extend({
    options: { position },
    onAdd() {
      choixDiv = L.DomUtil.create("div", "leaflet-bar carte-calques");
      choixDiv.innerHTML = `<button type="button" class="carte-calques-bouton" aria-expanded="false">Calque : <b>${NOMS[actif]}</b> ▾</button>`
        + `<div class="carte-calques-liste" hidden>`
        + Object.entries(NOMS).map(([v, t]) => `<label><input type="radio" name="carte-calque" value="${v}"${v === actif ? " checked" : ""}> ${t}</label>`).join("")
        + `</div>`;
      L.DomEvent.disableClickPropagation(choixDiv);
      L.DomEvent.disableScrollPropagation(choixDiv);
      const bouton = choixDiv.querySelector("button"), liste = choixDiv.querySelector(".carte-calques-liste");
      const deplier = (oui) => { liste.hidden = !oui; bouton.setAttribute("aria-expanded", String(oui)); };
      bouton.addEventListener("click", () => deplier(liste.hidden));
      choixDiv.addEventListener("change", (ev) => {
        choisir(ev.target.value);
        bouton.querySelector("b").textContent = NOMS[actif];
        deplier(false);
      });
      return choixDiv;
    },
  });

  // Légende repliable, seulement avec les prescriptions.
  let boite = null, ouverte = false, demande = null, minuterie = null;
  const Legende = L.Control.extend({
    options: { position: positionLegende },
    onAdd() {
      boite = L.DomUtil.create("div", "carte-legende");
      boite.hidden = true;
      boite.innerHTML = `<button type="button" class="carte-legende-bouton" aria-expanded="false">Légende des prescriptions <span class="fleche-legende">▸</span></button><div class="carte-legende-corps" hidden></div>`;
      L.DomEvent.disableClickPropagation(boite);
      L.DomEvent.disableScrollPropagation(boite);
      boite.querySelector("button").addEventListener("click", () => {
        ouverte = !ouverte;
        boite.querySelector("button").setAttribute("aria-expanded", String(ouverte));
        boite.querySelector(".fleche-legende").textContent = ouverte ? "▾" : "▸";
        boite.querySelector(".carte-legende-corps").hidden = !ouverte;
        if (ouverte) majLegende();
      });
      return boite;
    },
  });

  async function majLegende() {
    if (boite) boite.querySelector(".carte-legende-bouton").firstChild.textContent = actif === "psmv" ? "Légende du PSMV " : "Légende des prescriptions ";
    if (boite && actif === "psmv" && ouverte) { boite.querySelector(".carte-legende-corps").innerHTML = legendePsmv(); return; }
    if (!boite || actif !== "prescriptions" || !ouverte) return;
    const corps = boite.querySelector(".carte-legende-corps");
    demande?.abort();
    if (carte.getZoom() < ZOOM_PRESCRIPTIONS) { corps.innerHTML = `<p class="note">Zoomez pour voir les prescriptions.</p>`; return; }
    demande = new AbortController();
    const signal = demande.signal;
    corps.innerHTML = `<p class="note">Chargement…</p>`;
    try {
      const [r, prescriptions] = await Promise.all([chargerRegles(), prescriptionsDansLaVue(carte, signal)]);
      if (signal.aborted) return;
      const entrees = entreesLegende(prescriptions, r);
      corps.innerHTML = entrees.length
        ? `<ul>${entrees.map(htmlEntree).join("")}</ul>`
        : `<p class="note">Aucune prescription dans cette vue.</p>`;
    } catch (e) {
      if (signal.aborted) return;
      console.warn("carte, légende :", e);
      corps.innerHTML = `<p class="note">Légende indisponible.</p>`;
    }
  }

  function choisir(v) {
    if (calques[actif]) calques[actif].remove();
    actif = v in calques ? v : "aucun";
    if (actif === "psmv" && !calques.psmv) calques.psmv = calquePsmv(L);
    if (calques[actif]) calques[actif].addTo(carte);
    if (boite) boite.hidden = !["prescriptions", "psmv"].includes(actif);
    majLegende();
  }

  new Choix().addTo(carte);
  new Legende().addTo(carte);
  if (initial !== "aucun") {
    choisir(initial);
    choixDiv.querySelector("b").textContent = NOMS[actif];
    choixDiv.querySelector(`input[value="${actif}"]`).checked = true;
    // Légende ouverte d'emblée sur grand écran ; repliée sur tablette et téléphone (place de la carte).
    if (!matchMedia("(max-width: 1024px)").matches) boite.querySelector("button").click();
  }
  carte.on("moveend", () => { clearTimeout(minuterie); minuterie = setTimeout(majLegende, 300); });
}
