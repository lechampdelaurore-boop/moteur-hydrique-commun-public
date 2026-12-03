/**
 * Étape 4 du banc (réseau) : les prévisions archivées J+1 à J+4 de l'année en
 * plus (2025), pour la passe 2 (contrat, § 6 ; format convenu avec Nicolas sur
 * la PR n° 23, règle des modèles sur la PR n° 24). Écrit :
 *   banc/meteo/<année>/previsions-<année>.csv           heure par heure, en UTC, avec le jour de Paris
 *   banc/meteo/<année>/previsions-<année>-source.json   origine de chaque colonne, valeurs négatives, unités, lecture
 *
 * Modèles, comme Tlaloc : chaque case prend `meteofrance_seamless` et, à l'heure
 * où il est inconnu (absent ou négatif), `best_match` ; une colonne où
 * Météo-France est inconnu sur plus de 10 % des heures prend `best_match` seul.
 * Pluie et ET0 doivent être complètes au bout du compte, sinon tout s'arrête ;
 * les variables brutes ne sont rangées que complètes.
 *
 *   npm run banc:previsions
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { obtenir, urlPrevisionsHoraires, URL_PREVISIONS_PRECEDENTES } from '../src/open-meteo.ts';
import {
  ANNEES_EN_PLUS, GRANDEURS_BRUTES, GRANDEURS_EAU, MODELE_PRINCIPAL, MODELE_SECOURS, SEUIL_SECOURS_SEUL,
  colonnesPrevisions, combinaisonComplete, combiner, ecrirePrevisions, joursPrevisions, joursUtcADemander, variablesOpenMeteo, verifierReponse,
} from '../src/previsions.ts';
import type { Combinaison, Completude, ReponseHoraire } from '../src/previsions.ts';

const BANC = new URL('../', import.meta.url);
const PAUSE_MS = 4_000;

const resume = (c: Completude) => ({ complete: c.complete, valeurs_inconnues: c.manques, dont_negatives: c.negatives.length, premiere_inconnue: c.premier_manque, erreur: c.erreur });
const dire = (c: Completude) => (c.erreur ?? (c.complete ? 'complètes' : `${c.manques} valeurs inconnues dont ${c.negatives.length} négatives, la première : ${c.premier_manque?.variable} à ${c.premier_manque?.heure_utc} UTC`));

for (const annee of ANNEES_EN_PLUS) {
  const { debut, fin } = joursUtcADemander(annee);
  const essais: Record<string, Record<string, ReturnType<typeof resume>>> = {};
  const negatives: Record<string, Completude['negatives']> = {};

  /** Les deux modèles pour un groupe de grandeurs, combinés ; `null` si `best_match` lui-même est inutilisable. */
  async function groupe(nom: 'pluie_et0' | 'brutes', grandeurs: typeof GRANDEURS_EAU): Promise<Combinaison | null> {
    const rep: Record<string, ReponseHoraire> = {};
    const verif: Record<string, Completude> = {};
    for (const modele of [MODELE_PRINCIPAL, MODELE_SECOURS]) {
      rep[modele] = (await obtenir(urlPrevisionsHoraires(debut, fin, modele, variablesOpenMeteo(grandeurs)), PAUSE_MS)).json as ReponseHoraire;
      verif[modele] = verifierReponse(rep[modele], grandeurs, annee);
      console.log(`${annee}, ${modele}, ${nom} : ${dire(verif[modele])}`);
      (essais[modele] ??= {})[nom] = resume(verif[modele]);
      (negatives[modele] ??= []).push(...verif[modele].negatives);
    }
    if (verif[MODELE_SECOURS].erreur) return null;
    return combiner(annee, grandeurs, verif[MODELE_PRINCIPAL].erreur ? null : rep[MODELE_PRINCIPAL], rep[MODELE_SECOURS]);
  }

  const eau = await groupe('pluie_et0', GRANDEURS_EAU);
  if (!eau || !combinaisonComplete(eau)) throw new Error(`${annee} : pluie et ET0 incomplètes même en combinant ${MODELE_PRINCIPAL} et ${MODELE_SECOURS}`);
  const brutesLues = await groupe('brutes', GRANDEURS_BRUTES);
  const brutes = brutesLues && combinaisonComplete(brutesLues) ? brutesLues : null;

  const csv = ecrirePrevisions(eau, brutes);
  const dossier = new URL(`meteo/${annee}/`, BANC);
  mkdirSync(dossier, { recursive: true });
  writeFileSync(new URL(`previsions-${annee}.csv`, dossier), csv);

  const origine = { ...eau.origine, ...(brutes?.origine ?? {}) };
  const deMeteoFrance = Object.values(origine).reduce((s, o) => s + eau.heures.length - o.heures_best_match, 0);
  const cases = Object.keys(origine).length * eau.heures.length;
  writeFileSync(
    new URL(`previsions-${annee}-source.json`, dossier),
    JSON.stringify({
      source: 'Open-Meteo, Previous Runs API (prévisions archivées)',
      url: URL_PREVISIONS_PRECEDENTES,
      lieu_et_parametres: 'latitude 45.5, longitude 5.75, timezone=GMT, wind_speed_unit=ms',
      modeles: [MODELE_PRINCIPAL, MODELE_SECOURS],
      regle_modeles: `Comme Tlaloc : chaque case prend ${MODELE_PRINCIPAL} et, à l'heure où il est inconnu (absent, ou négatif pour toute grandeur sauf la température : inconnu selon MC-09), ${MODELE_SECOURS}. Une colonne où ${MODELE_PRINCIPAL} est inconnu sur plus de ${SEUIL_SECOURS_SEUL * 100} % des heures prend ${MODELE_SECOURS} seul.`,
      part_meteofrance: `${deMeteoFrance} cases sur ${cases} (${(100 * deMeteoFrance / cases).toFixed(2)} %)`,
      variables_brutes: brutes
        ? 'rangées (t, hr, vent, ray) : complètes après combinaison'
        : 'non rangées : incomplètes même en combinant les deux modèles ; et0_jk_mm reste seul (écart de méthode côté Tlaloc, à dire dans le rapport)',
      colonnes: colonnesPrevisions(brutes !== null),
      par_colonne: origine,
      valeurs_negatives: negatives,
      essais,
      lecture: 'jk = valeur prévue pour cette heure-là par le calcul lancé environ 24 h (j1) à 96 h (j4) plus tôt (Open-Meteo `_previous_day1` à `_previous_day4`). Pour le jour D+k vu le jour D, sommer la colonne jk sur les heures où date_paris = D+k.',
      unites: { pluie: 'mm par heure', et0: 'mm par heure (FAO-56 d\'Open-Meteo)', t: '°C à 2 m', hr: '% à 2 m', vent: 'm/s à 10 m', ray: 'W/m², rayonnement global moyen de l\'heure écoulée' },
      case_vide: 'valeur inconnue (MC-09), jamais 0',
      jours_de_paris: joursPrevisions(annee),
      premiere_heure_utc: eau.heures[0],
      derniere_heure_utc: eau.heures.at(-1),
      nombre_heures: eau.heures.length,
      telecharge_le: new Date().toISOString().slice(0, 10),
    }, null, 2) + '\n',
  );
  const seuls = Object.entries(origine).filter(([, o]) => o.source === 'best_match seul').map(([c]) => c);
  console.log(`${annee} : ${eau.heures.length} heures ; Météo-France pour ${(100 * deMeteoFrance / cases).toFixed(2)} % des cases ; best_match seul : ${seuls.join(', ') || 'aucune colonne'} ; variables brutes ${brutes ? 'rangées' : 'non rangées'}`);
}
