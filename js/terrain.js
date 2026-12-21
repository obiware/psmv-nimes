// Données du secteur sauvegardé (donnees/, extraites de Parcelle Claire par outils/extraire.py) :
// recherche d'adresse ou de parcelle, limitée aux 937 parcelles du PSMV, et fiche d'une parcelle.
// Aucun appel réseau hors des fichiers locaux.
//
// Comme dans Parcelle Claire, on va de l'adresse ou de la parcelle vers ce qu'on en sait,
// jamais l'inverse : aucune fonction ne liste des parcelles d'après leur catégorie ou leurs zones.

const BASE = "donnees/";
const INSEE = "30189";
let tables = null;

const json = (f) => fetch(BASE + f, { cache: "no-cache" }).then((r) => {
  if (!r.ok) throw new Error(`${f} : HTTP ${r.status}`);
  return r.json();
});

/** Charge toutes les tables (≈ 0,8 Mo) ; à appeler une fois. */
export function charger() {
  tables ??= Promise.all(["meta.json", "libelles.json", "adresses.json", "parcelles.json", "psmv-planche.json", "reglement.json"].map(json))
    .then(([meta, libelles, adresses, parcelles, planche, reglement]) => {
      // Index inverse parcelle → adresses (pour la fiche).
      const adressesDe = new Map();
      for (const v of Object.values(adresses)) {
        for (const [num, id] of Object.entries(v.n)) {
          if (!adressesDe.has(id)) adressesDe.set(id, []);
          adressesDe.get(id).push(`${num.replace(/(\d)([a-z])/, "$1 $2")} ${v.nom}`);
        }
      }
      return { meta, libelles, adresses, parcelles, planche, reglement, adressesDe };
    });
  return tables;
}

// ---------- lecture de la saisie ----------

/** Minuscules sans accents ni ponctuation, mots vides retirés, abréviations développées. */
export function simplifierVoie(texte) {
  const ABREV = { av: "avenue", ave: "avenue", bd: "boulevard", bld: "boulevard", r: "rue", pl: "place", ch: "chemin", imp: "impasse", all: "allee", sq: "square", qu: "quai", crs: "cours", fg: "faubourg", st: "saint", ste: "sainte" };
  const VIDES = new Set(["de", "du", "des", "la", "le", "les", "l", "d", "a", "au", "aux", "et"]);
  return texte.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ").trim().split(" ")
    .map((m) => ABREV[m] ?? m).filter((m) => m && !VIDES.has(m)).join(" ");
}

/** « 12 bis rue X, Nîmes » → { numero: "12bis", voie: "rue x" }. */
export function lireAdresse(texte) {
  const sansVille = texte.replace(/\b(30\d{3}|n[iî]mes)\b/gi, " ");
  const m = sansVille.match(/^\s*(\d{1,5})\s*(bis|ter|quater|[a-h](?![a-z]))?[\s,]*(.*)$/i);
  if (!m) return { numero: null, voie: simplifierVoie(sansVille) };
  return { numero: m[1] + (m[2] ?? "").toLowerCase(), voie: simplifierVoie(m[3]) };
}

/** « EY 281 », « EY0281 », « 30189000EY0281 » → « 000EY0281 », ou null. Sans numéro : { section, debut }. */
export function lireReference(texte) {
  const t = texte.toUpperCase().replace(/\s+/g, " ").trim();
  let m = t.match(/^(?:30189)?(\d{3})([A-Z0-9]{2})(\d{4})$/);
  if (m) return { id: `${m[1]}${m[2]}${m[3]}` };
  m = t.match(/^(?:(\d{3})\s*)?([A-Z]{1,2})\s*(?:N°\s*)?(\d{0,4})$/);
  if (!m) return null;
  const prefixe = `${m[1] ?? "000"}${m[2].padStart(2, "0")}`;
  return m[3] ? { prefixe, numero: m[3] } : { prefixe, numero: "" };
}

export function libelleParcelle(id) {
  const prefixe = id.slice(0, 3);
  return `${prefixe !== "000" ? prefixe + " " : ""}${id.slice(3, 5).replace(/^0/, "")} ${parseInt(id.slice(5), 10)}`;
}

function distance(a, b) {
  let prec = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cour = [i];
    for (let j = 1; j <= b.length; j++) cour[j] = Math.min(prec[j] + 1, cour[j - 1] + 1, prec[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prec = cour;
  }
  return prec[b.length];
}
const ressemblance = (a, b) => (a === b ? 1 : b.startsWith(a) && a.length >= 2 ? 0.95 : 1 - distance(a, b) / Math.max(a.length, b.length));
const TYPES_VOIE = new Set(["rue", "avenue", "boulevard", "chemin", "impasse", "place", "allee", "square", "quai", "cours", "faubourg", "passage", "plan", "montee", "traverse", "esplanade", "grand"]);

/** Voies du secteur qui ressemblent à la saisie (fautes tolérées, début de mot accepté). */
function voiesProches(voie, adresses) {
  const mots = voie.split(" ").filter(Boolean);
  if (!mots.length) return [];
  const res = [];
  for (const cle of Object.keys(adresses)) {
    const autres = cle.split(" ");
    let total = 0, propre = 0;
    for (const m of mots) {
      const meilleur = Math.max(...autres.map((o) => ressemblance(m, o)));
      if (meilleur >= 0.7) { total += meilleur; if (!TYPES_VOIE.has(m)) propre += meilleur; }
    }
    const score = total / mots.length - 0.02 * Math.max(0, autres.length - mots.length);
    if ((propre > 0 || mots.every((m) => TYPES_VOIE.has(m))) && score >= 0.6) res.push({ cle, score });
  }
  return res.sort((a, b) => b.score - a.score);
}

const triNumero = (a, b) => parseInt(a, 10) - parseInt(b, 10) || a.localeCompare(b);

/** Propositions d'adresses du secteur pour la saisie : [{ texte, id }]. */
export function proposerAdresses(t, texte, max = 8) {
  const { numero, voie } = lireAdresse(texte);
  if (!voie) return [];
  const out = [];
  for (const { cle } of voiesProches(voie, t.adresses)) {
    const v = t.adresses[cle];
    const nums = Object.keys(v.n).sort(triNumero);
    const choisis = numero ? nums.filter((n) => n === numero || n.startsWith(numero)) : nums;
    for (const n of choisis) {
      out.push({ texte: `${n.replace(/(\d)([a-z])/, "$1 $2")} ${v.nom}`, id: v.n[n] });
      if (out.length >= max) return out;
    }
  }
  return out;
}

/** Propositions de parcelles du secteur : [{ texte, id }]. */
export function proposerParcelles(t, texte, max = 8) {
  const r = lireReference(texte);
  if (!r) return [];
  if (r.id) return t.parcelles[r.id] ? [{ texte: libelleParcelle(r.id), id: r.id }] : [];
  const ids = Object.keys(t.parcelles).filter((id) => id.startsWith(r.prefixe) && (!r.numero || String(parseInt(id.slice(5), 10)).startsWith(String(parseInt(r.numero, 10)))));
  ids.sort((a, b) => a.length - b.length || a.localeCompare(b));
  // Le numéro exact d'abord.
  if (r.numero) ids.sort((a, b) => (parseInt(b.slice(5), 10) === parseInt(r.numero, 10)) - (parseInt(a.slice(5), 10) === parseInt(r.numero, 10)));
  return ids.slice(0, max).map((id) => ({ texte: libelleParcelle(id), id }));
}

// ---------- fiche ----------

/** Passages du règlement pour les légendes lues sur la parcelle, de la plus étendue à la moins
 * étendue ; un même passage n'est donné qu'une fois (à sa première légende). */
function reglementDe(R, lecture) {
  if (!lecture) return [];
  const parts = (o) => Object.entries(o ?? {}).sort((a, b) => b[1] - a[1]).map(([k]) => k);
  const cats = [...parts(lecture.i), ...parts(lecture.e), ...(lecture.t ?? [])];
  if (!Object.keys(lecture.i ?? {}).length) cats.push("blanc");
  const vus = new Set();
  const sortie = [];
  for (const cat of [...new Set(cats)]) {
    const blocs = [];
    for (const b of R.categories[cat] ?? []) {
      if (vus.has(b.titre)) { blocs.push({ titre: b.titre, renvoi: true }); continue; }
      vus.add(b.titre);
      blocs.push({ titre: b.titre, extraits: b.extraits.map((id) => ({ id, texte: R.extraits[id].t, page: R.extraits[id].p })) });
    }
    if (blocs.length) sortie.push({ categorie: cat, blocs });
  }
  return sortie;
}

/** Tout ce qu'on sait de la parcelle (identifiant court), ou null si elle n'est pas dans le secteur. */
export function fiche(t, id) {
  const p = t.parcelles[id];
  if (!p) return null;
  const lib = (liste) => (liste ?? []).map((i) => t.libelles[i] ?? String(i));
  const { parcelles: lectures, annexe4, ...entete } = t.planche;
  let lecture = lectures[id] ?? null;
  if (lecture?.a4) lecture = { ...lecture, a4: { ...lecture.a4, passages: lecture.a4.passages.map((pid) => ({ id: pid, texte: annexe4?.[pid] ?? "", page: t.reglement.pages_annexe4[pid] ?? null })) } };
  const types = t.meta.types_libelles ?? {};
  const parType = (valeurs, typesDe, couverture) => {
    const groupes = new Map(Object.keys(couverture ?? {}).map((k) => [k, []]));
    for (const v of valeurs) {
      const ty = typesDe?.[v] ?? "Autre";
      if (!groupes.has(ty)) groupes.set(ty, []);
      groupes.get(ty).push(v);
    }
    return [...groupes.entries()];
  };
  const presc = lib(p.presc), info = lib(p.info);
  return {
    id,
    idu: INSEE + id,
    libelle: libelleParcelle(id),
    surface: p.s,
    adresses: (t.adressesDe.get(id) ?? []).sort(),
    plu: (p.plu ?? []).filter(([, part]) => part >= 0.02),
    ppri: (p.ppri ?? []).filter(([, part]) => part >= 0.02),
    ac1: lib(p.ac1),
    pm1: lib(p.pm1),
    prescriptions: parType(presc, types.prescriptions, t.meta.couverture?.prescriptions),
    informations: parType(info, types.informations, t.meta.couverture?.informations),
    voies: (p.v ?? []).map(([i, largeur]) => ({ nom: i == null ? null : t.libelles[i] ?? null, largeur })),
    largeurMax: t.meta.voies_bordantes?.largeur_max_m ?? 40,
    supAbsentes: (t.meta.sup_absentes ?? []).filter((c) => c !== "AC4"),
    planche: entete,
    lecture,
    reglement: reglementDe(t.reglement, lecture),
  };
}
