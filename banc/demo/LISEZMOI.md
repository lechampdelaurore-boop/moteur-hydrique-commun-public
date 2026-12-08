# Données de la démo de Tlaloc pour le banc d'essai (MC-36)

Fournies par Nicolas (Tlaloc / Opuntia v764 ; v723 jusqu'au 7 décembre 2026), pour les 3 années retenues (2009, 2013, 2019). **Ferme de démonstration, assolement fictif : aucune donnée de ferme réelle.**

Fabriquées par les scripts de `outils/banc/` du dépôt de Tlaloc (mode d'emploi : `outils/banc/LISEZMOI.md`), avec la météo rangée ici (`banc/meteo/<année>/open-meteo-<année>.json`, pluie heure par heure). Passe 1 : prévisions parfaites, débit sans limite, pas de relevé ni de tensiomètre.

| Fichier | Contenu |
|---|---|
| `<année>/export-demo-<année>.json` | la démo : parcelles, sol, vannes (débit en mm/h), assolement aux dates de l'année, Kc et durées de stade par culture, réglages du plan du jour |
| `<année>/plan-tlaloc-<année>.csv` | le plan de Tlaloc rejoué : mm par parcelle et par jour (colonnes de `banc/src/plan-tlaloc.ts`) |
| `<année>/plan-tlaloc-<année>-arrosages.csv` | les arrosages un par un, bassinages compris : `date, parcelle, vanne, debut, fin, mm, mm_sol, origine` (heures HH:MM de Paris, mm sur la surface de la parcelle) |
| `<année>/plan-tlaloc-<année>.json` | règles du rejeu, parcelles, vannes, totaux (mm et m³), événements de chaque jour, dont l'eau sans créneau libre par parcelle (`evenements[].sans_creneau_par_parcelle`) |

Par jour et par parcelle, la somme des arrosages un par un redonne `mm` et `mm_sol` du plan (vérifié : 0 écart).

| Année | m³ arrosés (ferme entière) | Plans du jour appliqués | Eau sans créneau |
|---|---|---|---|
| 2009 | 2 246 (v723 : 2 628) | 226 | 0 mm |
| 2013 | 1 858 (v723 : 2 163) | 217 | 0 mm |
| 2019 | 2 302 (v723 : 2 681) | 241 | 1,8 mm (pj4, le 23 juin) |
| 2025 (année en plus, passe 1) | 2 282 | 238 | 0,9 mm (pj1, le 15 août) |

**v764 (7 décembre 2026)** : Tlaloc garde la réserve du sol d'un jour sur l'autre. Avant, son bilan des 14 jours repartait chaque jour d'une réserve facile à moitié pleine ; sous serre, ce départ ne s'effaçait jamais, et un complément de trop revenait tous les 15 jours (l'eau perdue d'été notée « conduite du plan », PR n° 18). Plans des 3 années rejoués avec v764 ; rapports refaits.

**2025 (8 décembre 2026)** : année en plus, hors classement (contrat du banc § 3 et § 6). Export de la démo et plan de Tlaloc v764 en **passe 1** (prévisions parfaites), avec la météo `banc/meteo/2025/open-meteo-2025.json`, comme les 3 autres années. Le plan en passe 2 (Tlaloc qui lit `previsions-2025.csv`) viendra dans une autre PR.
