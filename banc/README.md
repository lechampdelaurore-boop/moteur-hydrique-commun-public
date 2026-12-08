# Banc d'essai du moteur commun (MC-36)

Contrat : `docs/contrat-banc-essai.md`. Le banc rejoue 3 années entières (une sèche, une humide, une moyenne) dans les deux manières de décider d'arroser, OTF et Tlaloc, avec le moteur commun comme juge. Il ne change aucun réglage ni le moteur (§ 9).

## Où en est le banc

- PR 1 : chargement des données et classement des années. Kc et durées de stade de Nicolas, lecture du plan de Tlaloc, réanalyse d'Open-Meteo, classement, météo des 3 années retenues.
- PR 2 (n° 18, fusionnée le 28/11) : rejeu et indicateurs, passe 1 (prévisions parfaites). ETM (`etm.ts`), lecture de l'export de la démo (`export-demo.ts`), sol du juge (`sol.ts`), juge (`juge.ts`), côté OTF (`cote-otf.ts`), indicateurs (`indicateurs.ts`).
- Suite de la PR 2 (n° 20, fusionnée le 29/11) : le juge lit les arrosages de Tlaloc un par un, à leurs heures (`plan-tlaloc.ts`, `rejeu.ts` ; contrat § 7 bis et § 10).
- Suite (n° 21 et 22, 29/11) : l'« eau sans créneau » de Tlaloc dans l'eau non placée, parcelle par parcelle, et son total du jour vérifié (`plan-tlaloc.ts`, `rejeu.ts` ; contrat § 7 bis et § 10).
- PR 3 : passe 2 (prévisions archivées) et rapport. **Passe 2 omise** pour 2009, 2013 et 2019 (aucune n'est dans l'archive des prévisions, contrat § 6) ; chaque rapport le dit en tête.
- PR 4 : **2025, année en plus**, hors classement, pour la passe 2 (contrat v0.9, § 6) : sa météo (réanalyse) et ses prévisions archivées J+1 à J+4, heure par heure. Export de la démo et plan de Tlaloc 2025 en passe 1 reçus de Nicolas le 8/12 (PR n° 26).
- PR 5 a : **2025 rejouée en passe 1** (contrat v0.10, § 6), rapport `rapport/rejeu-2025.md` ; `npm run banc:rejouer` rejoue désormais les 3 années et 2025. Sa passe 2 sera rejouée à part (PR 5 b), une fois le plan de Tlaloc en passe 2 reçu.

## Contenu

| Chemin | Rôle |
|---|---|
| `donnees/kc-stades-tlaloc.json` | Kc et durées de stade des 28 cultures, recopiés du commentaire de Nicolas du 22/11 (PR n° 15) |
| `donnees/reanalyse-journaliere.csv` | Réanalyse `era5_seamless` d'Open-Meteo, `date,et0_mm,pluie_mm`, jours de Paris, de 1950 au 12 janvier après la dernière année entière |
| `donnees/reanalyse-source.json` | D'où vient cette réanalyse (modèle, lieu, date du téléchargement) |
| `donnees/couverture-previsions.json` | Pour chaque année sondée : l'archive des prévisions J+1 à J+4 la couvre-t-elle (passe 2 possible) |
| `rapport/classement-annees.md` et `.json` | Le tableau du classement et les 3 années retenues, avec leurs raisons |
| `meteo/<année>/meteo-<année>.csv` | Météo de l'année retenue, du 15 octobre d'avant au 12 janvier d'après |
| `meteo/<année>/open-meteo-<année>.json` | La même, réponse d'Open-Meteo telle quelle, avec la pluie heure par heure |
| `meteo/2025/` | L'année en plus (hors classement) : les deux mêmes fichiers, plus `previsions-2025.csv` (prévisions archivées J+1 à J+4, une ligne par heure UTC avec le jour de Paris, contrat § 6) et `previsions-2025-source.json` (origine de chaque colonne : Météo-France puis `best_match`, valeurs négatives, unités) |
| `src/` | Lecture et vérification des données ; `classement.ts` porte la règle du classement, commentée en tête |
| `scripts/` | Les étapes ci-dessous |
| `tests/` | Règles du classement (valeurs calculées à la main), lecture des données, fichiers rangés recalculés à l'identique |

## Refaire les fichiers

Open-Meteo n'est pas joignable de toutes les machines : le job « Banc » de GitHub Actions (`.github/workflows/banc.yml`) fait ces étapes à chaque PR qui touche `banc/src/` ou `banc/scripts/`, et joint les fichiers produits (« banc-donnees »). Quand les fichiers sont versionnés, il garde leur dernière année (`derniere_annee_entiere` de `donnees/reanalyse-source.json`), pour que le classement ne bouge pas avec la date du jour, et il échoue si le choix des années change ; les petites retouches d'ERA5 ne le font pas échouer.

```text
npm run banc:telecharger   # réseau : réanalyse de toutes les années, couverture de l'archive des prévisions (une dizaine de minutes, appels espacés)
npm run banc:classer       # sans réseau : classement, rapport, CSV des 3 années et de 2025
npm run banc:annees        # réseau : réponse d'Open-Meteo avec la pluie horaire des 3 années et de 2025
npm run banc:previsions    # réseau : prévisions archivées J+1 à J+4 de 2025, heure par heure (passe 2)
```

Le côté OTF appelle la logique du module (besoin et placement) depuis un clone de son dépôt public : `MODULE_OTF=<chemin>`, sinon `../module-irrigation-otf-public` à côté de ce dépôt. Sans clone, ses tests sont sautés ; le job « Banc côté OTF » (`.github/workflows/banc-otf.yml`) les passe avec le module au commit qu'il fixe.

`npm test` vérifie sans réseau que le classement et les CSV se recalculent à l'identique depuis les fichiers rangés, et que les prévisions de 2025 sont complètes, heure par heure.
