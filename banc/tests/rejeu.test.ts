// Tests du rejeu d'une année (banc/src/rejeu.ts), sur la météo rangée de 2019 et une démo réduite à deux parcelles.
// Le côté OTF appelle le module (voir cote-otf.test.ts) ; sans son clone, ces tests-là sont sautés.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JEU_OTF, JEU_TLALOC } from '../../src/moteur.ts';
import { chargerModuleOtf, type MaterielOtf } from '../src/cote-otf.ts';
import { joursEntre } from '../src/dates.ts';
import { etmSerie } from '../src/etm.ts';
import { lireExportDemo } from '../src/export-demo.ts';
import { juger, pluieHoraire } from '../src/juge.ts';
import { lireTableKc } from '../src/kc.ts';
import { lireCsv } from '../src/meteo.ts';
import type { LignePlan, PassagePlan } from '../src/plan-tlaloc.ts';
import { arrosagesTlaloc, estAnneeEnPlus, etatPasse2, instantParis, rapportAnnee, rattrapageDuLundi, rejouerAnnee, verifierPasse2 } from '../src/rejeu.ts';
import { lireTableSol } from '../src/sol.ts';

const ICI = path.dirname(fileURLToPath(import.meta.url));
const RACINE = process.env.MODULE_OTF ?? path.resolve(ICI, '../../../module-irrigation-otf-public');
const ABSENT = !existsSync(path.join(RACINE, 'lib/domain/planning/engine.ts'));
const lire = (f: string) => readFileSync(path.join(ICI, '..', f), 'utf8');

const OMISE = { possible: false, raison: 'essai' };

test('passe 2 : possible si l\'archive couvre l\'année, sinon omise avec sa raison (§ 6)', () => {
  const c = { sonde_le: '2026-11-24', annees: [{ annee: 2025, couverte: true, modele: 'best_match' }, { annee: 2024, couverte: false }] };
  assert.deepEqual(etatPasse2(2025, c), { possible: true, raison: 'l\'archive des prévisions couvre 2025 (modèle best_match, sondage du 2026-11-24)' });
  assert.deepEqual(etatPasse2(2024, c), { possible: false, raison: 'l\'archive des prévisions d\'Open-Meteo ne couvre pas 2024 (sondage du 2026-11-24)' });
  assert.equal(etatPasse2(2019, c).possible, false);
  assert.match(etatPasse2(2019, c).raison, /^2019 n'est pas dans l'archive .* que pour 2025, et les années plus anciennes comptent comme non couvertes$/);
  // Les 3 années retenues : aucune n'est couverte (sondage rangé du 24/11).
  const range = JSON.parse(lire('donnees/couverture-previsions.json'));
  for (const annee of [2009, 2013, 2019]) assert.equal(etatPasse2(annee, range).possible, false);
});

test('passe 2 : une année retenue couverte arrête le rejeu ; l\'année en plus (2025) est rejouée en passe 1, sa passe 2 à part (§ 6, v0.10)', () => {
  assert.equal(estAnneeEnPlus(2025), true);
  for (const annee of [2009, 2013, 2019, 2024]) assert.equal(estAnneeEnPlus(annee), false);
  const couverte = { possible: true, raison: 'couverte' };
  assert.doesNotThrow(() => verifierPasse2(2025, couverte));
  assert.doesNotThrow(() => verifierPasse2(2019, OMISE));
  assert.doesNotThrow(() => verifierPasse2(2025, OMISE));
  assert.throws(() => verifierPasse2(2019, couverte), /^Error: 2019 : passe 2 possible \(couverte\), mais elle n'est pas codée : à décider avant de rejouer$/);
  // Le sondage rangé du 24/11 : 2025 est couverte, son rejeu de la passe 1 passe.
  const range = JSON.parse(lire('donnees/couverture-previsions.json'));
  assert.equal(etatPasse2(2025, range).possible, true);
  assert.doesNotThrow(() => verifierPasse2(2025, etatPasse2(2025, range)));
});

test('heure de Paris en instant', () => {
  assert.equal(instantParis('2019-07-01', '06:00'), '2019-07-01T04:00:00.000Z'); // heure d'été
  assert.equal(instantParis('2019-01-15', '06:00'), '2019-01-15T05:00:00.000Z'); // heure d'hiver
  assert.throws(() => instantParis('2019-01-15', '6h'), /heure illisible/);
});

const ligne = (date: string, parcelle: string, mm: number, bassinage = 0): LignePlan => ({
  date, parcelle, mm, mm_sol: mm, mm_fond: mm - bassinage, mm_complement: 0, mm_bassinage: bassinage, mm_autre: 0,
  reserve_facile_pct_opuntia: null, rfu_mm_opuntia: null, kc_opuntia: null,
});

const passage = (date: string, parcelle: string, debut: string, fin: string, mm: number, mm_sol: number, origine: PassagePlan['origine']): PassagePlan => ({
  date, parcelle, vanne: 'v1', debut, fin, mm, mm_sol, origine,
});
/** Les passages d'un plan imaginaire : un seul passage de fond par jour arrosé, de 6 h à 6 h 30. */
const passagesDu = (plan: readonly LignePlan[]) => plan.filter((l) => l.mm > 0).map((l) => passage(l.date, l.parcelle, '06:00', '06:30', l.mm, l.mm_sol, 'fond'));

test('arrosages de Tlaloc un par un : chacun à ses heures, au sol pour sa part `mm_sol`, entier dans l\'eau apportée', () => {
  const { arrosages, apports } = arrosagesTlaloc([
    passage('2019-07-01', 'pa1', '04:00', '04:15', 2.5, 2.5, 'fond'), // heure d'été : UTC + 2
    passage('2019-07-01', 'pa2', '05:00', '05:10', 4, 4, 'fond'),
    passage('2019-07-01', 'pa1', '07:50', '08:42', 7.5, 7.5, 'complement'),
    passage('2019-07-01', 'pa1', '11:00', '11:03', 0.171, 0.043, 'bassinage'),
    passage('2019-01-15', 'pa1', '13:00', '13:03', 0.2, 0, 'bassinage'), // heure d'hiver : UTC + 1 ; rien au sol
  ], 'pa1');
  assert.deepEqual(arrosages, [
    { debut: '2019-07-01T02:00:00.000Z', fin: '2019-07-01T02:15:00.000Z', mm: 2.5, type: 'arrosage', nature: 'banc-tlaloc-fond' },
    { debut: '2019-07-01T05:50:00.000Z', fin: '2019-07-01T06:42:00.000Z', mm: 7.5, type: 'arrosage', nature: 'banc-tlaloc-complement' },
    // Le bassinage entre comme un arrosage pour sa part au sol : le jeu Tlaloc ne la réduit pas une seconde fois.
    { debut: '2019-07-01T09:00:00.000Z', fin: '2019-07-01T09:03:00.000Z', mm: 0.043, type: 'arrosage', nature: 'banc-tlaloc-bassinage' },
  ]);
  assert.deepEqual(apports, [
    { date: '2019-07-01', mm: 2.5, bassinage: false }, { date: '2019-07-01', mm: 7.5, bassinage: false },
    { date: '2019-07-01', mm: 0.171, bassinage: true }, { date: '2019-01-15', mm: 0.2, bassinage: true },
  ]);
});

test('le juge horaire lit l\'heure de l\'arrosage ; le juge journalier ne compte que le jour', () => {
  // Une culture au Kc de 1 et aux racines de 10 cm (RU 16 mm), en plein champ ; le 1er juillet, 20 mm de pluie à 15 h.
  const tableSol = lireTableSol({
    source: 'test', theta_u_mm_m: 160, racines_depart_m: { semis: 0.1, plant: 0.15 }, racines_borne_m: 0.6,
    sans_culture: { zr_m: 0.3, p: 0.4 }, cultures: [{ culture: 'X', p: 0.5, racines_max_m: 0.1 }],
  });
  const tableKc = { source: 'test', regle: { facteur_serre: 0.7, kc_sol_nu: 0.4 }, cultures: [{ culture: 'X', kc_ini: 1, kc_mid: 1, source: 'test', implantation_a_debut_recolte_j: [17], recolte_j: [425] }] };
  const cultures = [{ culture: 'X', implantation: '2018-10-15', debut_recolte: '2018-11-01', fin_recolte: '2019-12-31', surface_m2: 100, plant: false }];
  const jours = joursEntre('2018-10-15', '2019-12-31');
  const J = '2019-07-01';
  const meteo = jours.map((date) => ({ date, et0_mm: 4, pluie_mm: date === J ? 20 : 0 }));
  const heures = pluieHoraire({
    hourly_units: { precipitation: 'mm' },
    hourly: {
      time: jours.flatMap((d) => Array.from({ length: 24 }, (_, i) => `${d}T${String(i).padStart(2, '0')}:00`)),
      precipitation: jours.flatMap((d) => Array.from({ length: 24 }, (_, i) => (d === J && i === 15 ? 20 : 0))),
    },
  });
  const jugeA = (debut: string, fin: string, jeu: typeof JEU_OTF) => {
    const { arrosages } = arrosagesTlaloc([passage(J, 'pa1', debut, fin, 10, 10, 'fond')], 'pa1');
    return juger({ annee: 2019, serre: false, cultures, meteo, heures, tableKc, tableSol, arrosages }, jeu).find((j) => j.date === J)!;
  };
  // Jeu Tlaloc : arrosé à 2 h, l'eau est bue avant l'averse et rien ne draine à cause de l'arrosage ; arrosé à 20 h, après
  // l'averse qui a rempli le sol, une bonne part de l'arrosage draine.
  const matin = jugeA('02:00', '02:30', JEU_TLALOC);
  const soir = jugeA('20:00', '20:30', JEU_TLALOC);
  assert.equal(matin.arrosage_mm, 10);
  assert.equal(soir.arrosage_mm, 10);
  assert.ok(Math.abs(matin.eau_perdue_mm!) < 1e-9, `matin : ${matin.eau_perdue_mm}`);
  assert.ok(soir.eau_perdue_mm! > 5, `soir : ${soir.eau_perdue_mm}`);
  // Jeu OTF (journalier) : la même chose aux deux heures.
  assert.deepEqual(jugeA('02:00', '02:30', JEU_OTF), jugeA('20:00', '20:30', JEU_OTF));
});

test('une année rejouée de bout en bout : deux côtés, deux juges, la ferme et le rapport', { skip: ABSENT && 'clone du module absent' }, async () => {
  const tableKc = lireTableKc(JSON.parse(lire('donnees/kc-stades-tlaloc.json')));
  const tableSol = lireTableSol({
    source: 'test', theta_u_mm_m: 160, racines_depart_m: { semis: 0.1, plant: 0.15 }, racines_borne_m: 0.6,
    sans_culture: { zr_m: 0.3, p: 0.4 },
    cultures: [{ culture: 'Tomate', p: 0.4, racines_max_m: 0.6 }, { culture: 'Laitue', p: 0.3, racines_max_m: 0.2 }],
  });
  const meteo = lireCsv(lire('meteo/2019/meteo-2019.csv'));
  const heures = pluieHoraire(JSON.parse(lire('meteo/2019/open-meteo-2019.json')));
  const { parcelles } = lireExportDemo({
    format: 'banc-opuntia-demo', version: 1, annee: 2019,
    parcelles: [
      { id: 'pa1', categorie: 'serre', surface_m2: 200, planches: null, cultures: [
        { cycle: 2019, culture: 'Tomate', ou: { surface_m2: 200 }, implantation: '2019-04-20', debut_recolte: '2019-06-25', fin: '2019-10-15', plant: true },
      ] },
      { id: 'pa2', categorie: 'jardin', surface_m2: 100, planches: null, cultures: [
        { cycle: 2019, culture: 'Laitue', ou: { surface_m2: 100 }, implantation: '2019-04-01', debut_recolte: '2019-05-15', fin: '2019-06-15', plant: true },
      ] },
    ],
  }, tableKc);
  // Plan de Tlaloc imaginaire : 3 mm chaque jour de 2019 sur pa1, 2 mm sur pa2.
  const planTlaloc = joursEntre('2019-01-01', '2019-12-31').flatMap((d) => [ligne(d, 'pa1', 3), ligne(d, 'pa2', 2)]);
  const materiels = new Map<string, MaterielOtf>([['pa1', { kind: 'drip', debit_mm_h: 5 }], ['pa2', { kind: 'sprinkler', debit_mm_h: 8 }]]);
  const r = rejouerAnnee({
    annee: 2019, parcelles, planTlaloc, meteo, heures, tableKc, tableSol, materiels,
    passagesTlaloc: passagesDu(planTlaloc), sansCreneauTlaloc: [], passe2: OMISE,
    module: await chargerModuleOtf(RACINE),
  });

  const pa1 = r.parcelles.find((p) => p.id === 'pa1')!;
  assert.equal(pa1.tlaloc.juge_otf.eau_apportee_mm, 1095); // 365 × 3
  assert.equal(pa1.tlaloc.juge_tlaloc.eau_apportee_mm, 1095);
  assert.equal(pa1.tlaloc.juge_otf.nombre_arrosages, 365);
  assert.equal(pa1.tlaloc.juge_otf.nombre_bassinages, 0);
  // Sous serre, OTF apporte l'ETM de chaque semaine où la tomate est en place (0 sans culture, D-045), sauf les restes
  // sous la dose minimale (3 mm au goutte-à-goutte), comptés en eau non placée ; sur l'année, à une semaine près.
  const et0 = new Map(meteo.map((m) => [m.date, m.et0_mm]));
  const etmCulture = etmSerie(parcelles[0].cultures, true, et0, '2019-01-01', '2019-12-31', tableKc).filter((j) => j.cultures.length > 0).reduce((s, j) => s + j.etm_mm!, 0);
  const otfTotal = pa1.otf.juge_otf.eau_apportee_mm + pa1.otf.eau_non_placee_mm!;
  assert.ok(Math.abs(otfTotal - etmCulture) < 25, `${otfTotal} contre ${etmCulture}`);
  assert.ok(pa1.otf.eau_non_placee_mm! > 0 && pa1.otf.eau_non_placee_mm! < 20);
  assert.equal(pa1.tlaloc.eau_non_placee_mm, 0);
  // Les deux juges voient les mêmes jours ; les jours sans culture sont hors des comptes.
  for (const p of r.parcelles) for (const c of [p.otf, p.tlaloc]) {
    assert.equal(c.juge_otf.jours_comptes + c.juge_otf.jours_sans_culture + c.juge_otf.jours_etat_inconnu, 365);
    assert.equal(c.juge_otf.jours_sans_culture, c.juge_tlaloc.jours_sans_culture);
  }
  assert.equal(r.ferme.otf.juge_otf.surface_m2, 300);
  assert.equal(r.ferme.tlaloc.juge_otf.mm.eau_apportee_mm, Math.round(((1095 * 200 + 730 * 100) / 300) * 100) / 100);
  assert.deepEqual(r.hors_comparaison, []);
  // Les passages doivent redonner le plan jour par jour.
  const module = await chargerModuleOtf(RACINE);
  assert.throws(() => rejouerAnnee({ annee: 2019, parcelles, planTlaloc, meteo, heures, tableKc, tableSol, materiels, module, sansCreneauTlaloc: [], passe2: OMISE, passagesTlaloc: passagesDu(planTlaloc).slice(1) }), /2019-01-01 pa1 : les passages font mm = 0\.000, le plan 3/);
  // Rattrapage du lundi (§ 7 ter) : sans culture en place, rien à rattraper ; sous serre sans eau, la tomate a un manque à rattraper.
  const entree = {
    annee: 2019, parcelles, planTlaloc, meteo, heures, tableKc, tableSol, materiels,
    passagesTlaloc: passagesDu(planTlaloc), sansCreneauTlaloc: [], passe2: OMISE,
    module: await chargerModuleOtf(RACINE),
  };
  assert.equal(rattrapageDuLundi(entree, 'pa1', '2019-03-04', []), 0);
  const manque = rattrapageDuLundi(entree, 'pa1', '2019-07-01', []);
  assert.ok(manque > 0, `manque ${manque}`);
  // Un arrosage copieux avant le lundi supprime le manque.
  const gros = [{ debut: '2019-06-29T04:00:00.000Z', fin: null, mm: 300, type: 'arrosage' as const, nature: 'banc-otf' }];
  assert.ok(rattrapageDuLundi(entree, 'pa1', '2019-07-01', gros) < manque);
  // Une parcelle sans débit chez Tlaloc sort des indicateurs de la ferme, mais reste rapportée à part.
  const r2 = rejouerAnnee({
    annee: 2019, parcelles: parcelles.map((p) => ({ ...p, sans_debit: p.id === 'pa2' })), planTlaloc, meteo, heures, tableKc, tableSol, materiels,
    detail: ['pa1'],
    passagesTlaloc: passagesDu(planTlaloc),
    passe2: OMISE,
    sansCreneauTlaloc: [{ date: '2019-06-23', parcelle: 'pa1', mm: 1.5 }, { date: '2019-07-01', parcelle: 'pa1', mm: 0.5 }, { date: '2019-07-01', parcelle: 'pa2', mm: 4 }],
    module: await chargerModuleOtf(RACINE),
  });
  assert.deepEqual(r2.hors_comparaison, ['pa2']);
  // L'eau sans créneau de Tlaloc : par parcelle, et pour la ferme sans les parcelles hors comparaison (§ 7 bis).
  assert.equal(r2.parcelles.find((p) => p.id === 'pa1')!.tlaloc.eau_non_placee_mm, 2);
  assert.equal(r2.parcelles.find((p) => p.id === 'pa2')!.tlaloc.eau_non_placee_mm, 4);
  assert.equal(r2.eau_non_placee_ferme_mm.tlaloc, 2);
  assert.equal(r.eau_non_placee_ferme_mm.tlaloc, 0);
  assert.equal(r.eau_non_placee_ferme_mm.otf, Math.round(r.parcelles.reduce((s, p) => s + p.otf.eau_non_placee_mm * p.surface_m2, 0) / 300 * 100) / 100);
  assert.match(rapportAnnee(r2), /\| Eau non placée \(mm, la même pour les deux juges\) \| [\d,]+ \| 2 \|/);
  assert.throws(() => rejouerAnnee({ ...entree, passagesTlaloc: passagesDu(planTlaloc), sansCreneauTlaloc: [{ date: '2019-07-01', parcelle: 'pa9', mm: 1 }] }), /parcelle inconnue \(pa9\)/);
  // Le sol du juge jour par jour, à la demande : RU, RAW et profondeur des racines pour chaque côté et chaque juge.
  assert.equal(r.detail, undefined);
  assert.deepEqual(Object.keys(r2.detail!), ['pa1']);
  const jours = r2.detail!.pa1.otf.juge_otf;
  assert.equal(jours.length, 365);
  const juillet = jours.find((j) => j.date === '2019-07-01')!;
  assert.equal(juillet.decisive, 'Tomate');
  assert.equal(juillet.zr_m, 0.6);
  assert.equal(juillet.ru_mm, 96); // 160 mm/m × 0,6 m
  assert.ok(juillet.raw_mm! > 0 && juillet.raw_mm! < juillet.ru_mm!);
  assert.equal(r2.detail!.pa1.tlaloc.juge_tlaloc.length, 365);
  assert.equal(r2.ferme.tlaloc.juge_otf.surface_m2, 200);
  assert.equal(r2.ferme.tlaloc.juge_otf.mm.eau_apportee_mm, 1095);
  assert.match(rapportAnnee(r2), /Hors des comparaisons de la ferme .* : pa2\./);
  assert.match(rapportAnnee(r2), /\| pa2 \(hors comparaison\) \| 100 \|/);
  const md = rapportAnnee(r);
  // L'eau perdue de Tlaloc sous serre et son plus gros apport d'un jour : tirés du rapport, plus écrits en dur (relecture de Nicolas, PR n° 27).
  // 3 mm chaque jour : le premier jour le plus gros est gardé ; pa2 n'est pas une serre.
  assert.deepEqual(r.apport_max_jour_serre_tlaloc, { parcelle: 'pa1', date: '2019-01-01', mm: 3 });
  const perduePa1 = pa1.tlaloc.juge_otf.eau_perdue_mm.toLocaleString('fr-FR', { maximumFractionDigits: 2 });
  assert.ok(md.includes(`Eau perdue de Tlaloc sous serre sur l'année (juge OTF) : pa1 ${perduePa1} mm. Son plus gros apport d'un jour sous serre, bassinages compris : 3 mm (pa1, le 2019-01-01). Le juge compte l'eau que le plan apporte : ce n'est pas un écart de calcul.`));
  assert.doesNotMatch(md, /17-18 mm/);
  // Sans serre comparée, la phrase le dit.
  assert.match(rapportAnnee({ ...r, parcelles: r.parcelles.filter((p) => !p.serre), apport_max_jour_serre_tlaloc: null }), /Aucune serre comparée : pas d'eau perdue de Tlaloc sous serre à rapporter\./);
  assert.match(md, /^# Banc d'essai, passe 1 : 2019/);
  assert.match(md, /\*\*Passe 2 \(prévisions archivées\) : omise\*\* : essai \(contrat, § 6\)/);
  assert.deepEqual(r.passe_2, OMISE);
  // La passe 2 n'est pas codée : une année couverte arrête le rejeu au lieu d'être dite omise.
  assert.throws(() => rejouerAnnee({ ...entree, passe2: { possible: true, raison: 'couverte' } }), /passe 2 possible \(couverte\), mais elle n'est pas codée/);
  // L'année en plus : son rapport de passe 1 dit que la passe 2 sera rejouée à part.
  const enPlus = rapportAnnee({ ...r, annee: 2025, passe_2: { possible: true, raison: 'couverte' } });
  assert.match(enPlus, /^# Banc d'essai, passe 1 : 2025/);
  assert.match(enPlus, /\*\*Année en plus, hors classement ; passe 2 \(prévisions archivées\) : rejouée à part\*\* : couverte\. Elle aura son propre rapport, quand le plan de Tlaloc en passe 2 sera reçu \(contrat, § 6\)\. Ce rapport est celui de la passe 1/);
  assert.doesNotMatch(enPlus, /omise/);
  assert.match(md, /## Ferme, juge OTF/);
  assert.match(md, /## Ferme, juge Tlaloc/);
  assert.match(md, /\| pa2 \| 100 \| non \|/);
});
