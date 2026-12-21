// Fiche d'une parcelle en HTML, pour la barre de gauche. Textes de la légende du PSMV et
// tournures reprises de Parcelle Claire (poc/js/agent.js : LEGENDE_PSMV, planchePsmvTexte,
// ficheComplete), sans IA : on affiche les faits et leur source.

import { PSMV_COULEURS } from "./carte-calques.js";
import { CONFIG } from "./config.js";

export const LEGENDE_PSMV = {
  "3": "Immeuble protégé au titre des monuments historiques",
  "4": "Façade ou fragment protégé au titre des monuments historiques",
  "5": "Immeuble dont la démolition, l'enlèvement ou l'altération sont interdits et dont la modification est soumise à des conditions spéciales",
  "5bis": "Immeuble constitutif de l'ensemble urbain, dont la démolition est interdite",
  "6": "Immeuble pouvant être conservé, amélioré ou remplacé",
  "7": "Immeuble dont la démolition ou la modification pourra être imposée",
  "8": "Emprise de construction imposée",
  "9": "Superposition des dispositions 7 et 8",
  "11m": "Espace soumis à protection particulière, dominante minérale",
  "11v": "Espace soumis à protection particulière, dominante végétale",
  "14": "Emplacement réservé",
  "20": "Passage piétonnier existant ou à créer",
  "4bis": "Vestiges de l'enceinte antique",
  M: "M : modification", E: "E : écrêtement", S: "S : surélévation", "numéro MH": "Numéro de monument historique",
  "numéro d'îlot": "Numéro d'îlot",
};
const NUMERO_LEGENDE = { blanc: "blanc", "5bis": "5 bis", "11m": "11", "11v": "11", "4bis": "4 bis" };
const COULEURS_ESPACES = { "11m": "#e8a65b", "11v": "#7cb342", "14": "#9e9e9e" };

const e = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const dateFr = (iso) => (iso ? iso.split("-").reverse().join("/") : "?");
const nombre = (n) => String(n).replace(".", ",");
/** Lien vers une page du règlement officiel (PDF de nimes.fr, même fichier que celui découpé). */
const lienPage = (p) => (p ? ` <a class="lien-page" href="${CONFIG.lienReglement}#page=${p}" target="_blank" rel="noopener" title="Ouvrir le règlement officiel à la page ${p}">p. ${p} ↗</a>` : "");

function section(titre, corps, source, { ouverte = true } = {}) {
  return `<details class="bloc"${ouverte ? " open" : ""}><summary>${e(titre)}</summary><div class="bloc-corps">${corps}${source ? `<p class="source">${source}</p>` : ""}</div></details>`;
}

/** Couleur foncée (texte blanc dessus) ? « #222 » ou « #c0392b ». */
function sombre(hex) {
  const h = hex.replace("#", "");
  const [r, g, b] = (h.length === 3 ? [...h].map((c) => c + c) : h.match(/../g)).map((x) => parseInt(x, 16));
  return 0.299 * r + 0.587 * g + 0.114 * b < 130;
}

function barres(parts, couleur) {
  const lignes = Object.entries(parts ?? {}).sort((a, b) => b[1] - a[1]);
  if (!lignes.length) return "";
  return `<ul class="barres">${lignes.map(([k, v]) => `<li>
    <span class="pastille-legende${sombre(couleur(k)) ? " sombre" : ""}" style="background:${couleur(k)}">${e(NUMERO_LEGENDE[k] ?? k)}</span>
    <span class="barre-texte"><span>${e(LEGENDE_PSMV[k] ?? k)}</span>
    <span class="barre"><i style="width:${Math.min(100, v)}%;background:${couleur(k)}"></i></span></span>
    <b class="part">${v} %</b></li>`).join("")}</ul>`;
}

function blocPlanche(f) {
  const l = f.lecture;
  const source = `${e(f.planche.source ?? "Planche graphique du PSMV")}, lue automatiquement le ${dateFr(f.planche.date_lecture)}. ${e(f.planche.avertissement ?? "Le plan officiel fait foi.")}`;
  if (!l) return section("Plan du PSMV", `<p class="vide">Parcelle non lue sur la planche (absente ou renumérotée depuis 2016).</p>`, source);
  let html = `<h4>Immeubles <small>part de la surface de la parcelle</small></h4>`;
  html += barres(l.i, (k) => PSMV_COULEURS[k]?.[0] ?? "#ccc") || `<p class="vide">Aucun immeuble lu (espace libre sur la planche).</p>`;
  if (l.e) html += `<h4>Espaces</h4>` + barres(l.e, (k) => COULEURS_ESPACES[k] ?? "#bbb");
  const symboles = l.s ?? [];
  const mes = symboles.filter((x) => ["M", "E", "S"].includes(x));
  html += `<h4>Symboles</h4>`;
  if (symboles.length) {
    const n = {};
    for (const x of symboles) n[x] = (n[x] ?? 0) + 1;
    html += `<ul class="puces">${Object.entries(n).map(([x, k]) => `<li><span class="rond">${e(["M", "E", "S"].includes(x) ? x : "#")}</span>${e(LEGENDE_PSMV[x] ?? x)}${k > 1 ? ` <small>(${k} fois)</small>` : ""}</li>`).join("")}</ul>`;
  }
  if (!mes.length) html += `<p class="vide">Aucun symbole M (modification), E (écrêtement) ou S (surélévation) sur la parcelle.</p>`;
  if (l.t?.length) html += `<h4>Tracés qui touchent la parcelle</h4><ul class="puces">${l.t.map((x) => `<li>${e(LEGENDE_PSMV[x] ?? x)} <small>(légende ${e(NUMERO_LEGENDE[x] ?? x)})</small></li>`).join("")}</ul>`;
  return section("Plan du PSMV", html, source);
}

function blocAnnexe4(f) {
  const a4 = f.lecture?.a4;
  const source = `Annexe 4 du règlement du PSMV (modification n°3). L'annexe numérote les parcelles sans section : rattachement par l'îlot, contrôlé.`;
  if (!a4?.passages?.length) return section("Prescriptions particulières (annexe 4)", `<p class="vide">Aucune prescription de l'annexe 4 rattachée à cette parcelle.</p>`, source);
  const ilot = a4.ilot?.length ? `<p>Îlot n° ${e(a4.ilot.join(" ou "))}</p>` : "";
  const passages = `<ul class="citations">${a4.passages.map((p) => `<li><blockquote>${e(p.texte)}${lienPage(p.page)}</blockquote></li>`).join("")}</ul>`;
  const controles = `<p class="source">Rattachement vérifié : ${e(a4.controles.join(", "))}.</p>`;
  return section("Prescriptions particulières (annexe 4)", ilot + passages + controles, source);
}

const SAUT = String.fromCharCode(10);
const TITRE_PARAGRAPHE =/^\d+(?:\.\d+)+\.?\s*[–-]/;

function blocReglement(f) {
  if (!f.reglement.length) return "";
  const intitule = (cat) => (cat === "blanc" ? "Espace sans légende (blanc)" : `Légende ${NUMERO_LEGENDE[cat] ?? cat} · ${LEGENDE_PSMV[cat] ?? ""}`);
  const html = f.reglement.map(({ categorie, blocs }) => `<details class="replie regle"><summary>${e(intitule(categorie))}</summary>${blocs.map((b) => b.renvoi
    ? `<p class="renvoi">${e(b.titre)} : voir plus haut.</p>`
    : `<h5>${e(b.titre)}${lienPage(b.extraits[0]?.page)}</h5>${b.extraits.filter((x) => !TITRE_PARAGRAPHE.test(x.texte)).map((x) => `<blockquote>${e(x.texte).replaceAll(SAUT, "<br>")}</blockquote>`).join("")}`).join("")}</details>`).join("");
  return section("Ce que dit le règlement", `<p class="aide-bloc">Passages du règlement du PSMV pour chaque légende lue sur la parcelle, cités mot pour mot.</p>${html}`,
    `Règlement du PSMV de Nîmes, modification n°3 (14/12/2015). Rattachement des articles aux légendes fait à la main ; le texte complet fait foi.`);
}

function liste(valeurs, vide = "aucune") {
  return valeurs.length ? `<ul class="puces">${valeurs.map((v) => `<li>${e(v)}</li>`).join("")}</ul>` : `<span class="vide">${vide}</span>`;
}

/** Type de prescription et ses libellés de Nîmes, sans répéter le libellé égal au type. */
function typeValeurs([type, valeurs]) {
  const autres = [...new Set(valeurs)].filter((v) => v !== type);
  return `<dt>${e(type)}</dt>${autres.length ? `<dd>${liste(autres)}</dd>` : ""}`;
}

function zones(z) {
  return z.map(([code, part]) => `<b>${e(code)}</b>${part < 0.98 ? ` <small>(${Math.round(part * 100)} % de la parcelle)</small>` : ""}`).join(", ");
}

function blocPlu(f) {
  let html = `<dl class="faits">`;
  const spr = f.plu.some(([c]) => c === "SPR");
  html += `<dt>Zone du PLU</dt><dd>${f.plu.length ? zones(f.plu) : "inconnue"}${spr ? `<br><small>Secteur sauvegardé : le règlement applicable est celui du PSMV.</small>` : ""}</dd>`;
  html += `<dt>Zone du PPRI</dt><dd>${f.ppri.length ? zones(f.ppri) : "hors zone réglementée"}</dd>`;
  html += `</dl>`;
  const presentes = f.prescriptions.filter(([, v]) => v.length);
  html += `<h4>Prescriptions graphiques du PLU</h4>` + (presentes.length
    ? `<dl class="faits">${presentes.map(typeValeurs).join("")}</dl>`
    : `<p class="vide">Aucune prescription graphique sur cette parcelle.</p>`);
  const infos = f.informations.filter(([, v]) => v.length);
  if (infos.length) html += `<h4>Informations du PLU</h4><dl class="faits">${infos.map(typeValeurs).join("")}</dl>`;
  return section("PLU et PPRI", html, "Plan local d'urbanisme de Nîmes, Géoportail de l'urbanisme (version du 16/04/2024) ; une zone compte à partir de 2 % de la parcelle.");
}

function blocServitudes(f) {
  let html = `<dl class="faits">`;
  html += `<dt>PM1 · plan de prévention des risques</dt><dd>${liste(f.pm1)}</dd>`;
  html += `<dt>AC1 · abords de monuments historiques</dt><dd>${f.ac1.length
    ? `<details class="replie"><summary>${f.ac1.length} monument${f.ac1.length > 1 ? "s" : ""} à moins de 500 m</summary>${liste(f.ac1)}</details>`
    : `<span class="vide">aucune</span>`}</dd>`;
  html += `</dl>`;
  if (f.supAbsentes.length) html += `<p class="vide">Non vérifiées (absentes des données) : ${e(f.supAbsentes.join(", "))}.</p>`;
  return section("Servitudes d'utilité publique", html, "Servitudes AC1 (15/12/2026) et PM1 (11/03/2026), Géoportail de l'urbanisme. Les assiettes AC1 sont des rayons de 500 m.", { ouverte: false });
}

function blocVoies(f) {
  if (!f.voies.length) return section("Voies bordantes", `<p class="vide">Aucune façade sur voie détectée (second rang ou voie privée cadastrée).</p>`, "Estimé d'après le cadastre et la Base Adresse Nationale.", { ouverte: false });
  const html = `<ul class="puces">${f.voies.map(({ nom, largeur }) => {
    const l = largeur >= f.largeurMax ? `≥ ${f.largeurMax} m` : `≈ ${nombre(largeur)} m`;
    return `<li>${e(nom ?? "voie non identifiée")} <small>largeur estimée ${l}</small></li>`;
  }).join("")}</ul>`;
  return section("Voies bordantes", html, "Estimé d'après le cadastre et la Base Adresse Nationale (largeur d'alignement à alignement).", { ouverte: false });
}

/** Fiche complète en HTML. */
export function ficheHtml(f) {
  const adresses = f.adresses.length ? `<p class="adresses">${f.adresses.map(e).join("<br>")}</p>` : `<p class="adresses vide">Pas d'adresse dans la Base Adresse Nationale</p>`;
  const tete = `<header class="tete-fiche">
    <p class="surtitre">Parcelle cadastrale</p>
    <h2>${e(f.libelle)}${f.surface ? ` <small>${nombre(f.surface)} m²</small>` : ""}</h2>
    ${adresses}
    <p class="etiquette">Secteur sauvegardé · PSMV</p>
  </header>`;
  return tete + blocPlanche(f) + blocReglement(f) + blocAnnexe4(f) + blocPlu(f) + blocServitudes(f) + blocVoies(f);
}
