/**
 * Étape 4 du banc (réseau) : les prévisions archivées J+1 à J+4 de l'année en
 * plus (2025), pour la passe 2 (contrat, § 6 ; format convenu avec Nicolas sur
 * la PR n° 23). Écrit :
 *   banc/meteo/<année>/previsions-<année>.csv           heure par heure, en UTC, avec le jour de Paris
 *   banc/meteo/<année>/previsions-<année>-source.json   modèle retenu, essais, colonnes, règle de lecture
 *
 * Modèle : `meteofrance_seamless` (celui de Tlaloc) si sa pluie et son ET0 sont
 * complètes, sinon `best_match` ; aucun des deux complet arrête tout. Les
 * variables brutes ne sont rangées que si elles sont complètes pour ce modèle.
 *
 *   npm run banc:previsions
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { obtenir, urlPrevisionsHoraires, URL_PREVISIONS_PRECEDENTES } from '../src/open-meteo.ts';
import {
  ANNEES_EN_PLUS, GRANDEURS_BRUTES, GRANDEURS_EAU, MODELES_PASSE_2,
  colonnesPrevisions, ecrirePrevisions, joursPrevisions, joursUtcADemander, variablesOpenMeteo, verifierReponse,
} from '../src/previsions.ts';
import type { Completude, ReponseHoraire } from '../src/previsions.ts';

const BANC = new URL('../', import.meta.url);
const PAUSE_MS = 4_000;

for (const annee of ANNEES_EN_PLUS) {
  const { debut, fin } = joursUtcADemander(annee);
  const demander = async (modele: string, groupe: typeof GRANDEURS_EAU) =>
    (await obtenir(urlPrevisionsHoraires(debut, fin, modele, variablesOpenMeteo(groupe)), PAUSE_MS)).json as ReponseHoraire;
  const dire = (c: Completude) => (c.complete ? 'complètes' : c.erreur ?? `${c.manques} valeurs absentes, la première : ${c.premier_manque?.variable} à ${c.premier_manque?.heure_utc} UTC`);

  const essais: Record<string, { pluie_et0: Completude; brutes?: Completude }> = {};
  let retenu: { modele: string; eau: ReponseHoraire; brutes: ReponseHoraire; completudeBrutes: Completude } | null = null;
  for (const modele of MODELES_PASSE_2) {
    const eau = await demander(modele, GRANDEURS_EAU);
    const pluieEt0 = verifierReponse(eau, GRANDEURS_EAU, annee);
    essais[modele] = { pluie_et0: pluieEt0 };
    console.log(`${annee}, ${modele} : pluie et ET0 ${dire(pluieEt0)}`);
    if (!pluieEt0.complete) continue;
    const brutes = await demander(modele, GRANDEURS_BRUTES);
    const completudeBrutes = verifierReponse(brutes, GRANDEURS_BRUTES, annee);
    essais[modele].brutes = completudeBrutes;
    console.log(`${annee}, ${modele} : variables brutes ${dire(completudeBrutes)}`);
    retenu = { modele, eau, brutes, completudeBrutes };
    break;
  }
  if (!retenu) throw new Error(`${annee} : aucun modèle n'a sa pluie et son ET0 complètes (${MODELES_PASSE_2.join(', ')})`);

  const avecBrutes = retenu.completudeBrutes.complete;
  const csv = ecrirePrevisions(annee, retenu.eau, avecBrutes ? retenu.brutes : null);
  const nbHeures = csv.trimEnd().split('\n').length - 1;
  const dossier = new URL(`meteo/${annee}/`, BANC);
  mkdirSync(dossier, { recursive: true });
  writeFileSync(new URL(`previsions-${annee}.csv`, dossier), csv);
  const jours = joursPrevisions(annee);
  writeFileSync(
    new URL(`previsions-${annee}-source.json`, dossier),
    JSON.stringify({
      source: 'Open-Meteo, Previous Runs API (prévisions archivées)',
      url: URL_PREVISIONS_PRECEDENTES,
      lieu_et_parametres: 'latitude 45.5, longitude 5.75, timezone=GMT, wind_speed_unit=ms',
      modele: retenu.modele,
      modeles_essayes: MODELES_PASSE_2,
      regle_modele: 'meteofrance_seamless (le modèle de Tlaloc) si sa pluie et son ET0 sont complètes, sinon best_match.',
      essais,
      variables_brutes: avecBrutes
        ? 'rangées (t, hr, vent, ray) : complètes pour ce modèle'
        : `non rangées : ${dire(retenu.completudeBrutes)} ; et0_jk_mm reste seul (écart de méthode côté Tlaloc, à dire dans le rapport)`,
      colonnes: colonnesPrevisions(avecBrutes),
      lecture: 'jk = valeur prévue pour cette heure-là par le calcul lancé environ 24 h (j1) à 96 h (j4) plus tôt (Open-Meteo `_previous_day1` à `_previous_day4`). Pour le jour D+k vu le jour D, sommer la colonne jk sur les heures où date_paris = D+k.',
      unites: { pluie: 'mm par heure', et0: 'mm par heure (FAO-56 d\'Open-Meteo)', t: '°C à 2 m', hr: '% à 2 m', vent: 'm/s à 10 m', ray: 'W/m², rayonnement global moyen de l\'heure écoulée' },
      case_vide: 'valeur inconnue (MC-09), jamais 0',
      jours_de_paris: jours,
      premiere_heure_utc: csv.split('\n')[1].split(',')[0],
      derniere_heure_utc: csv.trimEnd().split('\n').at(-1)!.split(',')[0],
      nombre_heures: nbHeures,
      telecharge_le: new Date().toISOString().slice(0, 10),
    }, null, 2) + '\n',
  );
  console.log(`${annee} : ${nbHeures} heures, modèle ${retenu.modele}, variables brutes ${avecBrutes ? 'rangées' : 'non rangées'}`);
}
