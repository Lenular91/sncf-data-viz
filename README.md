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

SNCF Analytics permet d'explorer la fréquentation de 2991 gares françaises sur une
carte interactive et un tableau de bord. Les données ouvertes de la SNCF ont été
converties en graphe RDF, nettoyées puis enrichies avec Wikidata (départements,
régions, photos des gares) grâce à des requêtes SPARQL fédérées.

Le site est entièrement statique : il charge un fichier JSON compact (environ 330 Ko)
généré à partir du graphe RDF, ce qui permet de l'héberger sur GitHub Pages. En local,
il peut aussi interroger en direct une base GraphDB.

## Fonctionnalités

| Fonctionnalité | Ce qu'elle fait |
|---|---|
| **Carte interactive** | Toutes les gares sur une carte Leaflet, colorées et dimensionnées selon leur trafic, avec regroupement des marqueurs. |
| **Indicateurs clés** | Voyageurs totaux, évolution sur un an, nombre de gares et gare la plus fréquentée, selon les filtres. |
| **Tendance nationale** | Courbe 2015 - 2024 qui met en évidence la chute de 2020 et l'année record. |
| **Répartition** | Voyageurs par région, ou par département quand une région est sélectionnée. |
| **Classements** | Gares les plus et les moins fréquentées de l'année choisie. |
| **Fiche gare** | Trafic année par année, évolution depuis 2015, rang national et photo issue de Wikidata. |
| **Comparaison** | Jusqu'à trois gares sur un même graphique. |
| **Lien partageable** | Chaque fiche a sa propre adresse (`?gare=...`), copiable en un clic. |
| **Recherche et filtres** | Recherche instantanée par nom, filtres par région et par année. |
| **Thème clair et sombre** | Carte comprise, choix mémorisé dans le navigateur. |
| **Responsive** | Mise en page adaptée au mobile. |

## Pipeline de données

Les données sont transformées avec des requêtes SPARQL `INSERT` et `CONSTRUCT` :

1. **Import** des données brutes de fréquentation SNCF au format Turtle.
2. **Nettoyage** et typage des valeurs (`xsd:integer`, `xsd:float`).
3. **Enrichissement des départements** à partir du code postal, par requête fédérée vers Wikidata.
4. **Enrichissement des régions** déduites du département, en ne gardant que les régions actuelles (après 2016).
5. **Export** d'un graphe RDF propre : [`data/gares.ttl`](data/gares.ttl).
6. **Génération du JSON** avec [`scripts/build_data.py`](scripts/build_data.py), qui complète les
   départements manquants (arrondissements de Paris, Lyon et Marseille notamment), écarte les
   anciens départements et produit [`data/gares.min.json`](data/gares.min.json).

Pour régénérer le fichier JSON après une modification du graphe :

```bash
python scripts/build_data.py
```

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
4. Ouvrez le site en local et cliquez sur le bouton « JSON » pour passer en mode « GraphDB ».
   Ce bouton n'apparaît qu'en local.

## Structure

```
├── data/
│   ├── gares.ttl         Graphe RDF enrichi (import GraphDB)
│   └── gares.min.json    Export compact utilisé par le site
├── scripts/
│   └── build_data.py     Génération du JSON à partir du graphe
├── index.html            Structure de la page
├── script.js             Carte, graphiques, filtres, requêtes SPARQL
└── style.css             Mise en page et thèmes
```

**Stack :** HTML, CSS, JavaScript, Leaflet et Leaflet.markercluster, Chart.js,
RDF (Turtle), SPARQL, GraphDB, Wikidata.

## Sources

- Fréquentation des gares : données ouvertes de la [SNCF](https://ressources.data.sncf.com).
- Enrichissement géographique et photos : [Wikidata](https://www.wikidata.org).
- Fond de carte : © contributeurs [OpenStreetMap](https://www.openstreetmap.org/copyright).

## Licence

© 2025 Antoine Benjamin Pierrot. Tous droits réservés.
