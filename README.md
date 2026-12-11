<div align="center">

# SNCF Analytics

**Observatoire sémantique de la fréquentation des gares françaises (2015 - 2024).**

[![GitHub Pages](https://img.shields.io/badge/en%20ligne-GitHub%20Pages-222222?logo=github)](https://lenular91.github.io/sncf-data-viz/)
![RDF / SPARQL](https://img.shields.io/badge/RDF-SPARQL-0C479D)
![Leaflet](https://img.shields.io/badge/Leaflet-1.9-199900?logo=leaflet&logoColor=white)
![Chart.js](https://img.shields.io/badge/Chart.js-4-FF6384?logo=chartdotjs&logoColor=white)

[Voir le site](https://lenular91.github.io/sncf-data-viz/)

<img src="docs/images/carte.webp" alt="Carte des gares et tableau de bord" width="900">

</div>

SNCF Analytics permet d'explorer la fréquentation de 2916 gares françaises sur une
carte interactive et un tableau de bord. Les données ouvertes de la SNCF ont été
converties en graphe RDF, nettoyées puis enrichies avec Wikidata (départements,
régions, photos des gares) grâce à des requêtes SPARQL fédérées.

L'application fonctionne de deux façons : à partir d'un export JSON statique, ce qui
permet de l'héberger sur GitHub Pages, ou en interrogeant en direct une base GraphDB.

## Fonctionnalités

| Fonctionnalité | Ce qu'elle fait |
|---|---|
| **Carte interactive** | Toutes les gares sur une carte Leaflet, avec regroupement automatique des marqueurs. |
| **Tableau de bord** | Nombre de gares affichées et répartition par région, mis à jour selon les filtres. |
| **Classements** | Gares les plus et les moins fréquentées, par année et sur un nombre choisi (1 à 10). |
| **Fiche gare** | Évolution du trafic année par année, photo issue de Wikidata, département et région. |
| **Recherche et filtres** | Recherche instantanée par nom, filtre par région, zoom automatique sur la gare choisie. |
| **Deux sources de données** | Bascule entre le fichier JSON et GraphDB en direct, sans recharger la page. |
| **Thème clair et sombre** | Choix mémorisé dans le navigateur. |

## Pipeline de données

Les données sont transformées avec des requêtes SPARQL `INSERT` et `CONSTRUCT` :

1. **Import** des données brutes de fréquentation SNCF au format Turtle.
2. **Nettoyage** et typage des valeurs (`xsd:integer`, `xsd:float`).
3. **Enrichissement des départements** à partir du code postal, par requête fédérée vers Wikidata.
4. **Enrichissement des régions** déduites du département, en ne gardant que les régions actuelles (après 2016).
5. **Export** d'un graphe RDF propre, puis du fichier `gares.json` utilisé par le site.

## Lancer le projet

### Mode statique (JSON)

Le site doit être servi par un serveur local, pas ouvert directement depuis le disque :

```bash
python -m http.server
```

Puis ouvrez http://localhost:8000. L'extension Live Server de VS Code fonctionne aussi.

### Mode GraphDB (SPARQL en direct)

1. Installez [GraphDB](https://graphdb.ontotext.com) et créez un dépôt nommé `Gares_Frequentation_RCW`.
2. Importez le fichier [`data/gares.ttl`](data/gares.ttl).
3. Autorisez les requêtes cross-origin en lançant GraphDB avec `-Dgraphdb.workbench.cors.enable=true`.
4. Dans l'application, passez de « Fichier JSON » à « SPARQL Live ».

## Structure

```
├── data/gares.ttl     Graphe RDF enrichi (import GraphDB)
├── gares.json         Export JSON utilisé en mode statique
├── index.html         Page et chargement des bibliothèques
├── script.js          Carte, graphiques, filtres, requêtes SPARQL
└── style.css          Mise en page et thèmes
```

**Stack :** HTML, CSS, JavaScript, Leaflet et Leaflet.markercluster, Chart.js,
RDF (Turtle), SPARQL, GraphDB, Wikidata.

## Sources

- Fréquentation des gares : données ouvertes de la [SNCF](https://ressources.data.sncf.com).
- Enrichissement géographique et photos : [Wikidata](https://www.wikidata.org).
- Fond de carte : © contributeurs [OpenStreetMap](https://www.openstreetmap.org/copyright).

## Licence

© 2025 Antoine Benjamin Pierrot. Tous droits réservés.
