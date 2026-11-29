/**
 * Lecture du plan de Tlaloc rejoué (contrat du banc, § 4 point 4 ; format donné
 * par Nicolas le 22/11) : une ligne par jour et par parcelle, en mm sur la
 * surface de la parcelle. Le juge lit les arrosages un par un (plus bas) ; le
 * plan par jour sert à les vérifier.
 */
import { estDate } from './dates.ts';

export const COLONNES_PLAN = [
  'date', 'parcelle', 'mm', 'mm_sol', 'mm_fond', 'mm_complement', 'mm_bassinage', 'mm_autre',
  'reserve_facile_pct_opuntia', 'rfu_mm_opuntia', 'kc_opuntia',
] as const;

export type LignePlan = {
  date: string;
  parcelle: string;
  /** Toute l'eau apportée. */
  mm: number;
  /** La part que Tlaloc compte dans la réserve du sol. */
  mm_sol: number;
  mm_fond: number;
  mm_complement: number;
  mm_bassinage: number;
  mm_autre: number;
  /** Ce que Tlaloc voit le matin : pour comparer, pas pour juger. */
  reserve_facile_pct_opuntia: number | null;
  rfu_mm_opuntia: number | null;
  kc_opuntia: number | null;
};

/** Écart admis entre `mm` et la somme des quatre origines : cinq nombres arrondis au centième dans le fichier. */
const ECART_ORIGINES_MM = 0.03;

export function lirePlanTlaloc(texte: string): LignePlan[] {
  const lignes = texte.replace(/\r\n/g, '\n').split('\n').filter((l) => l !== '');
  if (lignes[0] !== COLONNES_PLAN.join(',')) throw new Error(`en-tête du plan inattendu : « ${lignes[0]} »`);
  const vues = new Set<string>();
  return lignes.slice(1).map((l, i) => {
    const c = l.split(',');
    const ou = `ligne ${i + 2}`;
    if (c.length !== COLONNES_PLAN.length) throw new Error(`${ou} : ${c.length} colonnes au lieu de ${COLONNES_PLAN.length}`);
    if (!estDate(c[0])) throw new Error(`${ou} : date illisible « ${c[0]} »`);
    if (c[1] === '') throw new Error(`${ou} : parcelle vide`);
    const cle = `${c[0]} ${c[1]}`;
    if (vues.has(cle)) throw new Error(`${ou} : le ${c[0]} est en double pour la parcelle ${c[1]}`);
    vues.add(cle);
    const mm = (k: number) => {
      const v = Number(c[k]);
      if (c[k] === '' || !Number.isFinite(v) || v < 0) throw new Error(`${ou} : ${COLONNES_PLAN[k]} illisible « ${c[k]} »`);
      return v;
    };
    const facultatif = (k: number) => {
      if (c[k] === '') return null;
      const v = Number(c[k]);
      if (!Number.isFinite(v)) throw new Error(`${ou} : ${COLONNES_PLAN[k]} illisible « ${c[k]} »`);
      return v;
    };
    const ligne: LignePlan = {
      date: c[0], parcelle: c[1], mm: mm(2), mm_sol: mm(3), mm_fond: mm(4), mm_complement: mm(5), mm_bassinage: mm(6), mm_autre: mm(7),
      reserve_facile_pct_opuntia: facultatif(8), rfu_mm_opuntia: facultatif(9), kc_opuntia: facultatif(10),
    };
    const origines = ligne.mm_fond + ligne.mm_complement + ligne.mm_bassinage + ligne.mm_autre;
    if (Math.abs(origines - ligne.mm) > ECART_ORIGINES_MM) throw new Error(`${ou} : mm (${ligne.mm}) ≠ somme des origines (${origines.toFixed(2)})`);
    if (ligne.mm_sol > ligne.mm + ECART_ORIGINES_MM) throw new Error(`${ou} : mm_sol (${ligne.mm_sol}) dépasse mm (${ligne.mm})`);
    return ligne;
  });
}

/**
 * Les arrosages un par un du plan de Tlaloc (contrat du banc, § 10 ; reçus de
 * Nicolas le 26/11, PR n° 19) : une ligne par passage d'une vanne, bassinages
 * compris, aux heures de Paris, en mm sur la surface de la parcelle. C'est ce
 * que lit le juge ; le plan par jour sert à vérifier qu'ils redonnent ses totaux.
 */
export const COLONNES_ARROSAGES = ['date', 'parcelle', 'vanne', 'debut', 'fin', 'mm', 'mm_sol', 'origine'] as const;
export const ORIGINES = ['fond', 'complement', 'bassinage', 'autre'] as const;
export type Origine = (typeof ORIGINES)[number];

export type PassagePlan = {
  date: string;
  parcelle: string;
  vanne: string;
  /** Heure de début, « HH:MM » de Paris. */
  debut: string;
  /** Heure de fin, « HH:MM » de Paris, le même jour, après le début. */
  fin: string;
  /** Toute l'eau du passage. */
  mm: number;
  /** La part que Tlaloc compte dans la réserve du sol (un bassinage court n'y compte qu'en partie). */
  mm_sol: number;
  origine: Origine;
};

const minutes = (h: string): number | null => {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(h);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

export function lireArrosagesTlaloc(texte: string): PassagePlan[] {
  const lignes = texte.replace(/\r\n/g, '\n').split('\n').filter((l) => l !== '');
  if (lignes[0] !== COLONNES_ARROSAGES.join(',')) throw new Error(`en-tête des arrosages inattendu : « ${lignes[0]} »`);
  return lignes.slice(1).map((l, i) => {
    const c = l.split(',');
    const ou = `ligne ${i + 2}`;
    if (c.length !== COLONNES_ARROSAGES.length) throw new Error(`${ou} : ${c.length} colonnes au lieu de ${COLONNES_ARROSAGES.length}`);
    const [date, parcelle, vanne, debut, fin, mm, mmSol, origine] = c;
    if (!estDate(date)) throw new Error(`${ou} : date illisible « ${date} »`);
    if (parcelle === '') throw new Error(`${ou} : parcelle vide`);
    if (vanne === '') throw new Error(`${ou} : vanne vide`);
    const t0 = minutes(debut);
    const t1 = minutes(fin);
    if (t0 === null) throw new Error(`${ou} : heure de début illisible « ${debut} »`);
    if (t1 === null) throw new Error(`${ou} : heure de fin illisible « ${fin} »`);
    // Aucun passage des 3 années ne passe minuit ; s'il en venait un, il faudrait décider de quel jour il est.
    if (t1 <= t0) throw new Error(`${ou} : fin (${fin}) pas après le début (${debut})`);
    const nombre = (x: string, nom: string) => {
      const v = Number(x);
      if (x === '' || !Number.isFinite(v) || v < 0) throw new Error(`${ou} : ${nom} illisible « ${x} »`);
      return v;
    };
    const p: PassagePlan = { date, parcelle, vanne, debut, fin, mm: nombre(mm, 'mm'), mm_sol: nombre(mmSol, 'mm_sol'), origine: origine as Origine };
    if (!(ORIGINES as readonly string[]).includes(origine)) throw new Error(`${ou} : origine inconnue « ${origine} »`);
    if (p.mm_sol > p.mm) throw new Error(`${ou} : mm_sol (${p.mm_sol}) dépasse mm (${p.mm})`);
    return p;
  });
}

/**
 * Vérifie que les passages redonnent le plan, jour par jour et parcelle par
 * parcelle : `mm`, `mm_sol` et chacune des quatre origines, à l'écart
 * d'arrondi près (le plan est au centième, les passages au millième). Un
 * passage hors du plan, ou un jour du plan arrosé sans passage, est une erreur.
 */
export function verifierPassages(passages: readonly PassagePlan[], plan: readonly LignePlan[]): void {
  const cle = (date: string, parcelle: string) => `${date} ${parcelle}`;
  const sommes = new Map<string, { mm: number; mm_sol: number } & Record<Origine, number>>();
  for (const p of passages) {
    const k = cle(p.date, p.parcelle);
    const s = sommes.get(k) ?? { mm: 0, mm_sol: 0, fond: 0, complement: 0, bassinage: 0, autre: 0 };
    s.mm += p.mm;
    s.mm_sol += p.mm_sol;
    s[p.origine] += p.mm;
    sommes.set(k, s);
  }
  for (const l of plan) {
    const k = cle(l.date, l.parcelle);
    const s = sommes.get(k) ?? { mm: 0, mm_sol: 0, fond: 0, complement: 0, bassinage: 0, autre: 0 };
    sommes.delete(k);
    const comparer: [string, number, number][] = [
      ['mm', s.mm, l.mm], ['mm_sol', s.mm_sol, l.mm_sol], ['mm_fond', s.fond, l.mm_fond],
      ['mm_complement', s.complement, l.mm_complement], ['mm_bassinage', s.bassinage, l.mm_bassinage], ['mm_autre', s.autre, l.mm_autre],
    ];
    for (const [nom, passes, attendu] of comparer) {
      if (Math.abs(passes - attendu) > ECART_ORIGINES_MM) throw new Error(`${k} : les passages font ${nom} = ${passes.toFixed(3)}, le plan ${attendu}`);
    }
  }
  const reste = [...sommes.keys()];
  if (reste.length > 0) throw new Error(`passages hors du plan : ${reste.slice(0, 3).join(', ')}${reste.length > 3 ? '…' : ''}`);
}

/**
 * L'« eau sans créneau » de Tlaloc (contrat du banc, § 7 bis, eau non placée ;
 * accord du 27/11) : le complément que le plan du jour voulait ajouter sans
 * trouver de créneau libre, non arrosé et absent de `mm`. Elle est dans le JSON
 * du plan, `evenements[].sans_creneau_par_parcelle`, en mm sur la surface de la
 * parcelle ; un jour sans eau sans créneau n'a pas la clé.
 */
export type SansCreneau = { date: string; parcelle: string; mm: number };

type JourPlanJson = { date?: unknown; sans_creneau?: unknown; sans_creneau_mm?: unknown; sans_creneau_par_parcelle?: unknown };

export function lireSansCreneau(json: unknown, annee: number): SansCreneau[] {
  const d = json as { format?: unknown; annee?: unknown; evenements?: unknown };
  if (d?.format !== 'banc-opuntia-plan') throw new Error(`format du plan inattendu : « ${String(d?.format)} »`);
  if (d.annee !== annee) throw new Error(`le plan est de ${String(d.annee)}, pas de ${annee}`);
  if (!Array.isArray(d.evenements)) throw new Error('plan sans evenements[]');
  const sortie: SansCreneau[] = [];
  const vus = new Set<string>();
  for (const e of d.evenements as JourPlanJson[]) {
    const date = e?.date;
    if (typeof date !== 'string' || !estDate(date) || !date.startsWith(`${annee}-`)) throw new Error(`événement à la date illisible ou hors de ${annee} : ${String(date)}`);
    if (vus.has(date)) throw new Error(`${date} : deux événements le même jour`);
    vus.add(date);
    const total = e.sans_creneau_mm;
    if (typeof total !== 'number' || !Number.isFinite(total) || total < 0) throw new Error(`${date} : sans_creneau_mm illisible`);
    const parParcelle = e.sans_creneau_par_parcelle ?? {};
    if (typeof parParcelle !== 'object' || parParcelle === null || Array.isArray(parParcelle)) throw new Error(`${date} : sans_creneau_par_parcelle illisible`);
    const entrees = Object.entries(parParcelle as Record<string, unknown>);
    // Le total du jour et le détail par parcelle se correspondent : l'un n'existe pas sans l'autre.
    if ((total > 0) !== (entrees.length > 0)) throw new Error(`${date} : sans_creneau_mm (${total}) et sans_creneau_par_parcelle (${entrees.length} parcelles) ne se correspondent pas`);
    for (const [parcelle, mm] of entrees) {
      if (typeof mm !== 'number' || !Number.isFinite(mm) || mm < 0) throw new Error(`${date} : eau sans créneau illisible pour ${parcelle}`);
      sortie.push({ date, parcelle, mm });
    }
    // Le total du jour est la somme simple des parcelles, sans pondération par la surface (Nicolas, PR n° 21) ; chaque valeur
    // est arrondie au centième de son côté, d'où l'écart admis de 0,005 mm par parcelle, plus 0,005 mm pour le total.
    const somme = entrees.reduce((s, [, mm]) => s + (mm as number), 0);
    if (Math.abs(somme - total) > 0.005 * (entrees.length + 1) + 1e-9) throw new Error(`${date} : les parcelles font ${somme.toFixed(2)} mm d'eau sans créneau, le total du jour ${total} mm`);
  }
  return sortie;
}
