// Prévisions archivées de l'année en plus (passe 2, contrat § 6) : fenêtre, jour de Paris d'une heure UTC,
// vérification d'une réponse d'Open-Meteo, CSV écrit puis relu, règle de lecture « jk ».
// Lancer : node --test --experimental-strip-types banc/tests/previsions.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { joursEntre } from '../src/dates.ts';
import { urlPrevisionsHoraires } from '../src/open-meteo.ts';
import {
  ANNEES_EN_PLUS, GRANDEURS_BRUTES, GRANDEURS_EAU, MODELES_PASSE_2, SEUIL_SECOURS_SEUL,
  colonnesPrevisions, combinaisonComplete, combiner, ecrirePrevisions, heureSuivante, jourParisDeHeureUtc, joursPrevisions, joursUtcADemander,
  lirePrevisions, totalPrevu, variablesOpenMeteo, verifierReponse,
} from '../src/previsions.ts';
import type { ReponseHoraire } from '../src/previsions.ts';

test('année en plus, modèles et fenêtre', () => {
  assert.deepEqual([...ANNEES_EN_PLUS], [2025]);
  assert.deepEqual([...MODELES_PASSE_2], ['meteofrance_seamless', 'best_match']);
  assert.equal(SEUIL_SECOURS_SEUL, 0.1);
  assert.deepEqual(joursPrevisions(2025), { debut: '2025-01-01', fin: '2026-01-04' });
  assert.deepEqual(joursUtcADemander(2025), { debut: '2024-12-31', fin: '2026-01-04' });
});

test('jour de Paris d\'une heure UTC, changements d\'heure compris', () => {
  assert.equal(jourParisDeHeureUtc('2024-12-31T22:00'), '2024-12-31');
  assert.equal(jourParisDeHeureUtc('2024-12-31T23:00'), '2025-01-01'); // hiver : UTC+1
  assert.equal(jourParisDeHeureUtc('2025-07-14T21:00'), '2025-07-14');
  assert.equal(jourParisDeHeureUtc('2025-07-14T22:00'), '2025-07-15'); // été : UTC+2
  assert.equal(jourParisDeHeureUtc('2025-03-30T01:00'), '2025-03-30'); // passage à l'heure d'été
  assert.equal(jourParisDeHeureUtc('2025-10-25T22:00'), '2025-10-26'); // retour à l'heure d'hiver
  assert.equal(heureSuivante('2025-12-31T23:00'), '2026-01-01T00:00');
  assert.throws(() => jourParisDeHeureUtc('2025-07-14 06:00'), /illisible/);
});

test('variables et colonnes, dans l\'ordre convenu avec Nicolas', () => {
  assert.deepEqual(variablesOpenMeteo(GRANDEURS_EAU).slice(0, 3), ['precipitation_previous_day1', 'et0_fao_evapotranspiration_previous_day1', 'precipitation_previous_day2']);
  assert.equal(variablesOpenMeteo(GRANDEURS_BRUTES).length, 16);
  assert.equal(colonnesPrevisions(false).join(','),
    'heure_utc,date_paris,pluie_j1_mm,et0_j1_mm,pluie_j2_mm,et0_j2_mm,pluie_j3_mm,et0_j3_mm,pluie_j4_mm,et0_j4_mm');
  assert.deepEqual(colonnesPrevisions(true).slice(10, 15), ['t_j1_c', 'hr_j1_pct', 'vent_j1_ms', 'ray_j1_wm2', 't_j2_c']);
  assert.equal(colonnesPrevisions(true).length, 26);
  const url = new URL(urlPrevisionsHoraires('2024-12-31', '2026-01-04', 'meteofrance_seamless', ['precipitation_previous_day1']));
  assert.equal(url.searchParams.get('timezone'), 'GMT');
  assert.equal(url.searchParams.get('wind_speed_unit'), 'ms');
  assert.equal(url.searchParams.get('models'), 'meteofrance_seamless');
  assert.equal(new URL(urlPrevisionsHoraires('2024-12-31', '2026-01-04', 'best_match', ['x'])).searchParams.has('models'), false);
});

/** Une réponse d'Open-Meteo fabriquée, en UTC, du 31/12/2024 0 h au 4/01/2026 23 h : valeur(k, i) pour l'heure i et l'échéance k. */
function reponse(grandeurs: typeof GRANDEURS_EAU, valeur: (variable: string, k: number, i: number) => number | null): ReponseHoraire {
  const time: string[] = [];
  for (let h = '2024-12-31T00:00'; h <= '2026-01-04T23:00'; h = heureSuivante(h)) time.push(h);
  const hourly: Record<string, unknown> = { time };
  const hourly_units: Record<string, string> = { time: 'iso8601' };
  for (const k of [1, 2, 3, 4]) {
    for (const g of grandeurs) {
      const v = `${g.variable}_previous_day${k}`;
      hourly[v] = time.map((_, i) => valeur(g.variable, k, i));
      hourly_units[v] = g.unite;
    }
  }
  return { utc_offset_seconds: 0, hourly_units, hourly };
}

/** Un seul modèle (Météo-France absent) : les colonnes prennent best_match seul. */
const seul = (eau: ReponseHoraire, brutes: ReponseHoraire | null = null) =>
  ecrirePrevisions(combiner(2025, GRANDEURS_EAU, null, eau), brutes ? combiner(2025, GRANDEURS_BRUTES, null, brutes) : null);

const eauPleine = () => reponse(GRANDEURS_EAU, (v, k) => (v === 'precipitation' ? 0.1 * k : 0.01 * k));
const brutesPleines = () => reponse(GRANDEURS_BRUTES, (v, k) => (v === 'temperature_2m' ? -1.5 * k : 10 * k));

test('réponse vérifiée : complète, valeur absente, unité, UTC, heures', () => {
  const ok = verifierReponse(eauPleine(), GRANDEURS_EAU, 2025);
  assert.deepEqual(ok, { complete: true, premier_manque: null, manques: 0, negatives: [], erreur: null });
  assert.equal(verifierReponse(brutesPleines(), GRANDEURS_BRUTES, 2025).complete, true);

  // Une valeur absente dans la fenêtre : année incomplète ; hors fenêtre (veille à Paris) : sans effet.
  const trou = reponse(GRANDEURS_EAU, (v, k, i) => (v === 'et0_fao_evapotranspiration' && k === 3 && (i === 100 || i === 101) ? null : 0.2));
  assert.deepEqual(verifierReponse(trou, GRANDEURS_EAU, 2025), {
    complete: false, premier_manque: { variable: 'et0_fao_evapotranspiration_previous_day3', heure_utc: '2025-01-04T04:00' }, manques: 2, negatives: [], erreur: null,
  });
  const avant = reponse(GRANDEURS_EAU, (_v, _k, i) => (i < 23 ? null : 0)); // 31/12/2024 de 0 h à 22 h UTC : encore le 31 à Paris
  assert.equal(verifierReponse(avant, GRANDEURS_EAU, 2025).complete, true);

  const unite = eauPleine();
  unite.hourly_units!.precipitation_previous_day2 = 'inch';
  assert.match(verifierReponse(unite, GRANDEURS_EAU, 2025).erreur!, /au lieu de « mm »/);
  assert.match(verifierReponse({ ...eauPleine(), utc_offset_seconds: 3600 }, GRANDEURS_EAU, 2025).erreur!, /pas en UTC/);
  assert.match(verifierReponse({ error: true, reason: 'Cannot initialize' }, GRANDEURS_EAU, 2025).erreur!, /Cannot initialize/);
  const negatif = reponse(GRANDEURS_EAU, (_v, _k, i) => (i === 500 ? -0.1 : 0));
  // Une valeur négative est inconnue (MC-09) : comptée et listée, jamais corrigée ni refusée en bloc.
  assert.deepEqual(verifierReponse(negatif, GRANDEURS_EAU, 2025), {
    complete: false, premier_manque: { variable: 'precipitation_previous_day1', heure_utc: '2025-01-20T20:00' }, manques: 8,
    negatives: [1, 2, 3, 4].flatMap((k) => [
      { heure_utc: '2025-01-20T20:00', colonne: `pluie_j${k}_mm`, valeur: -0.1 },
      { heure_utc: '2025-01-20T20:00', colonne: `et0_j${k}_mm`, valeur: -0.1 },
    ]),
    erreur: null,
  });
  // La température peut être négative, pas l'humidité.
  assert.equal(verifierReponse(reponse(GRANDEURS_BRUTES, (v) => (v === 'temperature_2m' ? -8 : 50)), GRANDEURS_BRUTES, 2025).complete, true);
  const court = eauPleine();
  for (const [cle, serie] of Object.entries(court.hourly!)) court.hourly![cle] = (serie as unknown[]).slice(0, -30);
  assert.match(verifierReponse(court, GRANDEURS_EAU, 2025).erreur!, /ne couvre pas/);
});

test('CSV écrit puis relu : une ligne par heure UTC, jours de Paris, case vide pour l\'inconnu', () => {
  const csv = seul(eauPleine(), brutesPleines());
  const lu = lirePrevisions(csv);
  assert.equal(lu.avecBrutes, true);
  // 369 jours de Paris (1/01/2025 au 4/01/2026), 24 h par jour en tout (23 h le 30 mars, 25 h le 26 octobre).
  assert.equal(lu.heures.length, joursEntre('2025-01-01', '2026-01-04').length * 24);
  assert.equal(lu.heures[0].heure_utc, '2024-12-31T23:00');
  assert.equal(lu.heures[0].date_paris, '2025-01-01');
  assert.equal(lu.heures.at(-1)!.heure_utc, '2026-01-04T22:00');
  assert.equal(lu.heures.filter((h) => h.date_paris === '2025-03-30').length, 23);
  assert.equal(lu.heures.filter((h) => h.date_paris === '2025-10-26').length, 25);
  assert.equal(lu.heures[0].valeurs.pluie_j3_mm, 0.30000000000000004);
  assert.equal(csv.split('\n')[1], '2024-12-31T23:00,2025-01-01,0.1,0.01,0.2,0.02,0.30000000000000004,0.03,0.4,0.04,-1.5,10,10,10,-3,20,20,20,-4.5,30,30,30,-6,40,40,40');

  const sansBrutes = seul(reponse(GRANDEURS_EAU, (_v, k, i) => (k === 4 && i === 30 ? null : 0)));
  const relu = lirePrevisions(sansBrutes);
  assert.equal(relu.avecBrutes, false);
  assert.equal(sansBrutes.split('\n')[8], '2025-01-01T06:00,2025-01-01,0,0,0,0,0,0,,');
  assert.equal(relu.heures[7].valeurs.pluie_j4_mm, null);
});

test('CSV refusé : en-tête inconnu, jour de Paris faux, heure manquante, valeur négative', () => {
  const csv = seul(eauPleine());
  const lignes = csv.split('\n');
  assert.throws(() => lirePrevisions(csv.replace('pluie_j1_mm', 'pluie_mm')), /en-tête/);
  assert.throws(() => lirePrevisions([lignes[0], lignes[1].replace(',2025-01-01,', ',2024-12-31,'), ...lignes.slice(2)].join('\n')), /n'est pas le 2024-12-31/);
  assert.throws(() => lirePrevisions([lignes[0], lignes[1], ...lignes.slice(3)].join('\n')), /discontinues/);
  assert.throws(() => lirePrevisions([lignes[0], lignes[1].replace(',0.1,', ',-0.1,'), ...lignes.slice(2)].join('\n')), /illisible/);
});

test('règle de lecture : le jour D+k vu le jour D somme la colonne jk sur les heures de Paris de D+k', () => {
  // Pluie prévue à j2 = 0,5 mm à chaque heure, sauf une heure inconnue le 2 février.
  const r = reponse(GRANDEURS_EAU, (v, k, i) => (v === 'precipitation' && k === 2 ? (i === 24 * 33 + 5 ? null : 0.5) : 0.25));
  const { heures } = lirePrevisions(seul(r));
  assert.equal(totalPrevu(heures, 'pluie', '2025-07-13', 2), 12); // 24 h × 0,5 mm le 15 juillet
  assert.equal(totalPrevu(heures, 'pluie', '2025-03-28', 2), 11.5); // 30 mars : 23 h
  assert.equal(totalPrevu(heures, 'et0', '2025-10-25', 1), 6.25); // 26 octobre : 25 h × 0,25 mm
  assert.equal(totalPrevu(heures, 'pluie', '2025-01-31', 2), null); // 2 février : une heure inconnue (2/02 5 h UTC = 6 h à Paris)
  assert.equal(totalPrevu(heures, 'pluie', '2025-01-31', 1), 6);
  assert.equal(totalPrevu(heures, 'pluie', '2026-01-01', 4), null); // 5 janvier 2026 : hors du fichier
  assert.throws(() => totalPrevu(heures, 'pluie', '2025-07-13', 5), /J\+1 à J\+4/);
});

test('deux modèles, comme Tlaloc : Météo-France d\'abord, best_match à l\'heure où il est inconnu', () => {
  // Indice i dans la réponse : i = 23 est la première heure de la fenêtre (1er janvier 2025, minuit à Paris).
  const mf = reponse(GRANDEURS_EAU, (v, k, i) => {
    if (v === 'precipitation' && k === 1 && (i === 23 || i === 24)) return null; // absentes
    if (v === 'precipitation' && k === 1 && i === 30) return -0.1; // négative : inconnue
    if (v === 'et0_fao_evapotranspiration' && k === 2 && i >= 23 && i < 23 + 1000) return null; // 1 000 h sur 8 856 : plus de 10 %
    return 1;
  });
  const bm = reponse(GRANDEURS_EAU, () => 2);
  const c = combiner(2025, GRANDEURS_EAU, mf, bm);
  assert.equal(c.heures.length, 8856);
  assert.deepEqual(c.colonnes.pluie_j1_mm.slice(0, 9), [2, 2, 1, 1, 1, 1, 1, 2, 1]);
  assert.deepEqual(c.origine.pluie_j1_mm, {
    source: 'meteofrance_seamless puis best_match', heures_inconnues_meteofrance: 3, heures_best_match: 3,
    plages_best_match: [['2024-12-31T23:00', '2025-01-01T00:00'], ['2025-01-01T06:00', '2025-01-01T06:00']],
  });
  // Au-delà de 10 % d'heures inconnues chez Météo-France, la colonne prend best_match seul.
  assert.equal(c.origine.et0_j2_mm.source, 'best_match seul');
  assert.equal(c.origine.et0_j2_mm.heures_best_match, 8856);
  assert.ok(c.colonnes.et0_j2_mm.every((v) => v === 2));
  assert.deepEqual(c.origine.pluie_j3_mm, { source: 'meteofrance_seamless puis best_match', heures_inconnues_meteofrance: 0, heures_best_match: 0, plages_best_match: [] });
  assert.equal(combinaisonComplete(c), true);
  // Le seuil est strict : 10 % tout juste garde Météo-France.
  const juste = combiner(2025, GRANDEURS_EAU, reponse(GRANDEURS_EAU, (v, k, i) => (k === 1 && v === 'precipitation' && i >= 23 && i < 23 + 885 ? null : 1)), bm);
  assert.equal(juste.origine.pluie_j1_mm.source, 'meteofrance_seamless puis best_match');
  // Inconnue chez les deux : case vide, combinaison incomplète.
  const trouBm = reponse(GRANDEURS_EAU, (v, k, i) => (v === 'precipitation' && k === 1 && i === 23 ? null : 2));
  const deuxTrous = combiner(2025, GRANDEURS_EAU, mf, trouBm);
  assert.equal(deuxTrous.colonnes.pluie_j1_mm[0], null);
  assert.equal(combinaisonComplete(deuxTrous), false);
  assert.match(ecrirePrevisions(deuxTrous, null).split('\n')[1], /^2024-12-31T23:00,2025-01-01,,/);
  // Une température négative reste une valeur de Météo-France.
  const froid = combiner(2025, GRANDEURS_BRUTES, reponse(GRANDEURS_BRUTES, (v) => (v === 'temperature_2m' ? -4 : 1)), reponse(GRANDEURS_BRUTES, () => 3));
  assert.equal(froid.colonnes.t_j1_c[0], -4);
  assert.equal(froid.origine.t_j1_c.heures_best_match, 0);
  // Heures différentes entre les deux modèles : refus.
  const court = reponse(GRANDEURS_EAU, () => 1);
  (court.hourly!.time as string[])[0] = '2024-12-30T23:00';
  assert.throws(() => combiner(2025, GRANDEURS_EAU, court, bm), /mêmes heures/);
});
