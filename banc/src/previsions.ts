/**
 * Prévisions archivées de la passe 2 (contrat du banc, § 6) pour l'année en plus,
 * 2025, hors classement : la seule que couvre l'archive des prévisions
 * d'Open-Meteo (`banc/donnees/couverture-previsions.json`). Format convenu avec
 * Nicolas sur la PR n° 23 (3/12) :
 *
 *   banc/meteo/2025/previsions-2025.csv
 *   heure_utc,date_paris,pluie_j1_mm,et0_j1_mm,…,pluie_j4_mm,et0_j4_mm[,t_j1_c,hr_j1_pct,vent_j1_ms,ray_j1_wm2,…]
 *   2025-03-14T06:00,2025-03-14,0,0.05,…
 *
 * - Une ligne par heure UTC (pas de doublon ni de trou aux changements d'heure) ;
 *   `date_paris` est le jour de Paris de cette heure, pour sommer par jour.
 * - « jk » : la valeur prévue pour cette heure-là par le calcul lancé environ
 *   24 h (j1) … 96 h (j4) plus tôt (variables `_previous_day1` … `_previous_day4`).
 *   Pour le jour D+k vu le jour D, on somme `pluie_jk_mm` sur les heures où
 *   `date_paris` = D+k.
 * - mm par heure pour la pluie et l'ET0 ; °C, %, m/s et W/m² (moyenne de l'heure
 *   écoulée) pour les variables brutes. Une case vide = valeur inconnue (MC-09),
 *   jamais 0.
 * - Un seul modèle pour tout le fichier, dit dans `previsions-<année>-source.json` :
 *   `meteofrance_seamless` (celui de Tlaloc) s'il est complet, sinon `best_match`.
 * - Les 4 variables brutes (température, humidité, vent, rayonnement), avec
 *   lesquelles Tlaloc recalcule l'ET0 heure par heure, ne sont rangées que si
 *   elles sont complètes pour ce modèle ; sinon le fichier source le dit et
 *   `et0_jk_mm` reste seul.
 */
import { estDate, jourSuivant, joursEntre } from './dates.ts';
import { ECHEANCES_JOURS } from './open-meteo.ts';

/** Années jouées en plus du classement, pour la passe 2 (décision de François du 3/12, accord de Nicolas). */
export const ANNEES_EN_PLUS = [2025] as const;

/** Modèles essayés, dans l'ordre : celui de Tlaloc, puis le choix automatique d'Open-Meteo. */
export const MODELES_PASSE_2 = ['meteofrance_seamless', 'best_match'] as const;

export const FUSEAU_PARIS = 'Europe/Paris';

type Grandeur = { cle: string; variable: string; unite: string; colonne: (k: number) => string; signe: 'positif' | 'libre' };

/** Pluie et ET0 : toujours rangées. */
export const GRANDEURS_EAU: readonly Grandeur[] = [
  { cle: 'pluie', variable: 'precipitation', unite: 'mm', colonne: (k) => `pluie_j${k}_mm`, signe: 'positif' },
  { cle: 'et0', variable: 'et0_fao_evapotranspiration', unite: 'mm', colonne: (k) => `et0_j${k}_mm`, signe: 'positif' },
];

/** Variables brutes de Tlaloc (`src/js/etp-bilan.js`) : rangées seulement si elles sont complètes. */
export const GRANDEURS_BRUTES: readonly Grandeur[] = [
  { cle: 't', variable: 'temperature_2m', unite: '°C', colonne: (k) => `t_j${k}_c`, signe: 'libre' },
  { cle: 'hr', variable: 'relative_humidity_2m', unite: '%', colonne: (k) => `hr_j${k}_pct`, signe: 'positif' },
  { cle: 'vent', variable: 'wind_speed_10m', unite: 'm/s', colonne: (k) => `vent_j${k}_ms`, signe: 'positif' },
  { cle: 'ray', variable: 'shortwave_radiation', unite: 'W/m²', colonne: (k) => `ray_j${k}_wm2`, signe: 'positif' },
];

/** Les variables d'Open-Meteo d'un groupe de grandeurs, échéance par échéance. */
export function variablesOpenMeteo(grandeurs: readonly Grandeur[]): string[] {
  return ECHEANCES_JOURS.flatMap((k) => grandeurs.map((g) => `${g.variable}_previous_day${k}`));
}

/** Les colonnes du CSV, dans l'ordre : heure, jour, puis pluie et ET0 par échéance, puis les brutes par échéance. */
export function colonnesPrevisions(avecBrutes: boolean): string[] {
  const eau = ECHEANCES_JOURS.flatMap((k) => GRANDEURS_EAU.map((g) => g.colonne(k)));
  const brutes = avecBrutes ? ECHEANCES_JOURS.flatMap((k) => GRANDEURS_BRUTES.map((g) => g.colonne(k))) : [];
  return ['heure_utc', 'date_paris', ...eau, ...brutes];
}

/**
 * Jours de Paris couverts (règle du sondage de couverture, § 6) : du 1er janvier
 * au 4 janvier de l'année d'après, J+4 du 31 décembre. La mise en route de
 * Tlaloc avant le 1er janvier se fait sur la réanalyse.
 */
export function joursPrevisions(annee: number): { debut: string; fin: string } {
  return { debut: `${annee}-01-01`, fin: `${annee + 1}-01-04` };
}

/** Dates UTC à demander à Open-Meteo : la veille du premier jour de Paris (Paris a 1 ou 2 h d'avance) jusqu'au dernier. */
export function joursUtcADemander(annee: number): { debut: string; fin: string } {
  const { debut, fin } = joursPrevisions(annee);
  return { debut: jourSuivant(debut, -1), fin };
}

const formatParis = new Intl.DateTimeFormat('en-CA', { timeZone: FUSEAU_PARIS, year: 'numeric', month: '2-digit', day: '2-digit' });

/** Le jour de Paris d'une heure UTC écrite « AAAA-MM-JJTHH:MM ». */
export function jourParisDeHeureUtc(heure: string): string {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:00$/.test(heure)) throw new Error(`heure UTC illisible : « ${heure} »`);
  return formatParis.format(new Date(`${heure}:00Z`));
}

/** L'heure UTC suivante, même écriture. */
export function heureSuivante(heure: string): string {
  return new Date(Date.parse(`${heure}:00Z`) + 3_600_000).toISOString().slice(0, 16);
}

export type ReponseHoraire = {
  error?: boolean;
  reason?: string;
  utc_offset_seconds?: number;
  hourly_units?: Record<string, string>;
  hourly?: Record<string, unknown>;
};

export type Completude = {
  complete: boolean;
  /** Première valeur absente sur la fenêtre, s'il y en a une. */
  premier_manque: { variable: string; heure_utc: string } | null;
  /** Nombre de valeurs absentes sur la fenêtre, toutes variables comprises. */
  manques: number;
  erreur: string | null;
};

/** Les indices des heures de la réponse dont le jour de Paris est dans la fenêtre de l'année. */
function indicesFenetre(heures: readonly string[], annee: number): number[] {
  const { debut, fin } = joursPrevisions(annee);
  const indices: number[] = [];
  heures.forEach((h, i) => {
    const jour = jourParisDeHeureUtc(h);
    if (jour >= debut && jour <= fin) indices.push(i);
  });
  return indices;
}

/**
 * Vérifie une réponse d'Open-Meteo demandée en UTC (`timezone=GMT`) : heures qui
 * se suivent, unités attendues, et valeurs présentes pour chaque heure de la
 * fenêtre de l'année et chaque variable du groupe.
 */
export function verifierReponse(reponse: ReponseHoraire, grandeurs: readonly Grandeur[], annee: number): Completude {
  const vide = { complete: false, premier_manque: null, manques: 0 };
  if (reponse.error === true) return { ...vide, erreur: String(reponse.reason ?? 'erreur sans raison') };
  if (reponse.utc_offset_seconds !== 0) return { ...vide, erreur: `réponse pas en UTC (utc_offset_seconds = ${String(reponse.utc_offset_seconds)})` };
  const h = reponse.hourly;
  if (!h || !Array.isArray(h.time) || h.time.length === 0) return { ...vide, erreur: 'réponse sans hourly.time' };
  const heures = h.time as string[];
  for (let i = 1; i < heures.length; i++) {
    if (heures[i] !== heureSuivante(heures[i - 1])) return { ...vide, erreur: `heures discontinues entre ${heures[i - 1]} et ${heures[i]}` };
  }
  const indices = indicesFenetre(heures, annee);
  const { debut, fin } = joursPrevisions(annee);
  // La fenêtre contient les deux changements d'heure : 23 h un jour, 25 h l'autre, 24 h par jour en tout.
  if (indices.length === 0 || jourParisDeHeureUtc(heures[indices[0]]) !== debut || jourParisDeHeureUtc(heures[indices.at(-1)!]) !== fin
    || indices.length !== joursEntre(debut, fin).length * 24) {
    return { ...vide, erreur: `la réponse ne couvre pas toutes les heures des jours de Paris du ${debut} au ${fin}` };
  }
  let premier: Completude['premier_manque'] = null;
  let manques = 0;
  for (const k of ECHEANCES_JOURS) {
    for (const g of grandeurs) {
      const variable = `${g.variable}_previous_day${k}`;
      const unite = reponse.hourly_units?.[variable];
      if (unite !== g.unite) return { ...vide, erreur: `unité de ${variable} : « ${String(unite)} » au lieu de « ${g.unite} »` };
      const serie = h[variable];
      if (!Array.isArray(serie) || serie.length !== heures.length) return { ...vide, erreur: `variable absente de la réponse : ${variable}` };
      for (const i of indices) {
        const v = serie[i];
        if (v === null) {
          manques++;
          premier ??= { variable, heure_utc: heures[i] };
          continue;
        }
        if (typeof v !== 'number' || !Number.isFinite(v)) return { ...vide, erreur: `${variable} à ${heures[i]} : valeur illisible (${String(v)})` };
        if (g.signe === 'positif' && v < 0) return { ...vide, erreur: `${variable} à ${heures[i]} : valeur négative (${v})` };
      }
    }
  }
  return { complete: manques === 0, premier_manque: premier, manques, erreur: null };
}

const cellule = (v: unknown) => (v === null || v === undefined ? '' : String(v));

/**
 * Écrit le CSV des prévisions de l'année à partir des réponses d'Open-Meteo
 * (déjà vérifiées par `verifierReponse`) : la réponse « eau » (pluie et ET0) et,
 * si elle est donnée, la réponse « brutes » sur les mêmes heures. Les valeurs
 * sont recopiées telles quelles ; une valeur absente s'écrit en case vide.
 */
export function ecrirePrevisions(annee: number, eau: ReponseHoraire, brutes: ReponseHoraire | null): string {
  const heures = eau.hourly!.time as string[];
  if (brutes && JSON.stringify(brutes.hourly!.time) !== JSON.stringify(heures)) throw new Error('les réponses « eau » et « brutes » n\'ont pas les mêmes heures');
  const series = (r: ReponseHoraire, grandeurs: readonly Grandeur[]) =>
    ECHEANCES_JOURS.flatMap((k) => grandeurs.map((g) => r.hourly![`${g.variable}_previous_day${k}`] as unknown[]));
  const colonnes = [...series(eau, GRANDEURS_EAU), ...(brutes ? series(brutes, GRANDEURS_BRUTES) : [])];
  const lignes = indicesFenetre(heures, annee).map((i) =>
    [heures[i], jourParisDeHeureUtc(heures[i]), ...colonnes.map((s) => cellule(s[i]))].join(','));
  return [colonnesPrevisions(brutes !== null).join(','), ...lignes].join('\n') + '\n';
}

export type HeurePrevue = { heure_utc: string; date_paris: string; valeurs: Record<string, number | null> };

/**
 * Relit le CSV des prévisions et le vérifie : en-tête connu (avec ou sans les
 * brutes), heures UTC qui se suivent sans trou ni doublon, `date_paris` juste,
 * nombres lisibles et positifs sauf la température. Une case vide redevient `null`.
 */
export function lirePrevisions(texte: string): { colonnes: string[]; avecBrutes: boolean; heures: HeurePrevue[] } {
  const lignes = texte.replace(/\r\n/g, '\n').split('\n').filter((l) => l !== '');
  const entete = lignes[0] ?? '';
  const avecBrutes = entete === colonnesPrevisions(true).join(',');
  if (!avecBrutes && entete !== colonnesPrevisions(false).join(',')) throw new Error(`en-tête des prévisions inconnu : « ${entete} »`);
  const colonnes = entete.split(',');
  const libres = new Set(ECHEANCES_JOURS.map((k) => GRANDEURS_BRUTES[0].colonne(k)));
  const heures = lignes.slice(1).map((l, n) => {
    const c = l.split(',');
    if (c.length !== colonnes.length) throw new Error(`ligne ${n + 2} : ${c.length} cases au lieu de ${colonnes.length}`);
    const [heure_utc, date_paris] = c;
    if (!estDate(date_paris) || jourParisDeHeureUtc(heure_utc) !== date_paris) throw new Error(`ligne ${n + 2} : ${heure_utc} n'est pas le ${date_paris} à Paris`);
    const valeurs: Record<string, number | null> = {};
    colonnes.slice(2).forEach((nom, j) => {
      const brut = c[j + 2];
      if (brut === '') { valeurs[nom] = null; return; }
      const v = Number(brut);
      if (!Number.isFinite(v) || (!libres.has(nom) && v < 0)) throw new Error(`ligne ${n + 2}, ${nom} : valeur illisible (« ${brut} »)`);
      valeurs[nom] = v;
    });
    return { heure_utc, date_paris, valeurs };
  });
  for (let i = 1; i < heures.length; i++) {
    if (heures[i].heure_utc !== heureSuivante(heures[i - 1].heure_utc)) throw new Error(`heures discontinues entre ${heures[i - 1].heure_utc} et ${heures[i].heure_utc}`);
  }
  return { colonnes, avecBrutes, heures };
}

/**
 * Le total prévu le jour `vuLe` pour le jour `vuLe + k` (k = 1 à 4), règle de
 * lecture du § 6 : somme de `<grandeur>_jk_mm` sur les heures dont `date_paris`
 * est le jour visé. `null` si une heure de ce jour est inconnue ou si le jour
 * n'est pas dans le fichier.
 */
export function totalPrevu(heures: readonly HeurePrevue[], grandeur: 'pluie' | 'et0', vuLe: string, k: number): number | null {
  if (!(ECHEANCES_JOURS as readonly number[]).includes(k)) throw new Error(`échéance hors de J+1 à J+4 : ${k}`);
  const vise = jourSuivant(vuLe, k);
  const colonne = `${grandeur}_j${k}_mm`;
  const du = heures.filter((h) => h.date_paris === vise);
  if (du.length === 0 || du.some((h) => h.valeurs[colonne] === null)) return null;
  return du.reduce((s, h) => s + (h.valeurs[colonne] as number), 0);
}
