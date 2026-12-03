// Les fichiers rangés dans banc/ se recalculent à l'identique, sans réseau :
// le classement depuis la réanalyse journalière, le CSV de chaque année retenue
// et de l'année en plus (2025), et les valeurs journalières de la réponse horaire
// d'Open-Meteo ; les prévisions archivées de l'année en plus sont complètes.
// Lancer : node --test --experimental-strip-types banc/tests/fichiers.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { anneesEligibles, classer, totauxAnnuels } from '../src/classement.ts';
import type { Classement } from '../src/classement.ts';
import { fenetreMeteo } from '../src/dates.ts';
import { ecrireCsv, extraire, lireCsv, lireJournalier } from '../src/meteo.ts';
import type { ReponseJournaliere } from '../src/meteo.ts';
import { rapportClassement } from '../src/rapport.ts';
import { ANNEES_EN_PLUS, colonnesPrevisions, joursPrevisions, lirePrevisions } from '../src/previsions.ts';
import { joursEntre } from '../src/dates.ts';

const BANC = new URL('../', import.meta.url);
const lire = (chemin: string) => readFileSync(new URL(chemin, BANC), 'utf8');
const presents = existsSync(new URL('donnees/reanalyse-journaliere.csv', BANC));

test('classement et météo des années retenues : recalculés à l\'identique', { skip: presents ? false : 'données pas encore téléchargées' }, () => {
  const jours = lireCsv(lire('donnees/reanalyse-journaliere.csv'));
  const source = JSON.parse(lire('donnees/reanalyse-source.json'));
  const couverture = JSON.parse(lire('donnees/couverture-previsions.json')) as { sondage: string; annees: { annee: number; couverte: boolean }[] };
  assert.equal(jours[0].date, source.premier_jour);
  assert.equal(jours.at(-1)!.date, source.dernier_jour);

  const totaux = totauxAnnuels(jours);
  const couvertes = new Set(couverture.annees.filter((a) => a.couverte).map((a) => a.annee));
  const recalcule = classer(totaux, anneesEligibles(jours, totaux.map((t) => t.annee)), couvertes);
  const range = JSON.parse(lire('rapport/classement-annees.json')) as Classement;
  assert.deepEqual(recalcule, range);
  assert.equal(rapportClassement(recalcule, source, couverture.sondage), lire('rapport/classement-annees.md'));
  // Toutes les années entières de la réanalyse sont classées (aucune écartée faute de données).
  assert.equal(range.nombre_annees, range.derniere_annee - range.premiere_annee + 1);

  for (const annee of [...Object.values(range.choix).map((c) => c.annee), ...ANNEES_EN_PLUS]) {
    const { debut, fin } = fenetreMeteo(annee);
    const csv = lire(`meteo/${annee}/meteo-${annee}.csv`);
    assert.equal(csv, ecrireCsv(extraire(jours, debut, fin), true), `CSV de ${annee}`);
    const brut = JSON.parse(lire(`meteo/${annee}/open-meteo-${annee}.json`)) as ReponseJournaliere & { hourly: { time: string[]; precipitation: number[] }; timezone: string };
    assert.equal(brut.timezone, 'Europe/Paris');
    assert.deepEqual(lireJournalier(brut), lireCsv(csv), `réponse d'Open-Meteo de ${annee}`);
    assert.equal(brut.hourly.precipitation.length, brut.hourly.time.length);
    assert.ok(brut.hourly.precipitation.every((x) => typeof x === 'number' && x >= 0), `pluie horaire de ${annee}`);
  }
});

for (const annee of ANNEES_EN_PLUS) {
  const chemin = `meteo/${annee}/previsions-${annee}.csv`;
  test(`prévisions archivées de ${annee} : complètes, une ligne par heure, conformes à leur fichier source`, { skip: existsSync(new URL(chemin, BANC)) ? false : 'prévisions pas encore téléchargées' }, () => {
    const source = JSON.parse(lire(`meteo/${annee}/previsions-${annee}-source.json`));
    const { colonnes, avecBrutes, heures } = lirePrevisions(lire(chemin));
    assert.deepEqual(colonnes, source.colonnes);
    assert.deepEqual(colonnes, colonnesPrevisions(avecBrutes));
    // Chaque colonne dit d'où viennent ses valeurs (règle de Tlaloc, PR n° 24).
    assert.deepEqual(Object.keys(source.par_colonne), colonnes.slice(2));
    for (const [colonne, o] of Object.entries(source.par_colonne) as [string, { source: string; heures_best_match: number; plages_best_match: [string, string][] }][]) {
      assert.ok(['meteofrance_seamless puis best_match', 'best_match seul'].includes(o.source), colonne);
      const dansPlages = o.plages_best_match.reduce((n, [a, b]) => n + (Date.parse(`${b}:00Z`) - Date.parse(`${a}:00Z`)) / 3_600_000 + 1, 0);
      assert.equal(dansPlages, o.heures_best_match, colonne);
      assert.ok(o.heures_best_match <= heures.length, colonne);
    }
    const { debut, fin } = joursPrevisions(annee);
    assert.deepEqual(source.jours_de_paris, { debut, fin });
    assert.equal(heures[0].date_paris, debut);
    assert.equal(heures.at(-1)!.date_paris, fin);
    assert.equal(heures.length, joursEntre(debut, fin).length * 24);
    assert.equal(heures.length, source.nombre_heures);
    assert.equal(heures[0].heure_utc, source.premiere_heure_utc);
    assert.equal(heures.at(-1)!.heure_utc, source.derniere_heure_utc);
    // Pluie et ET0 complètes (règle de couverture, § 6) ; les brutes ne sont rangées que complètes.
    const vides = heures.flatMap((h) => Object.entries(h.valeurs).filter(([, v]) => v === null).map(([c]) => `${c} à ${h.heure_utc}`));
    assert.deepEqual(vides, []);
  });
}
