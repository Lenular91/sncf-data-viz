"""Génère data/gares.min.json, le fichier utilisé par le site, à partir de data/gares.ttl.

data/gares.ttl est le graphe RDF produit par le pipeline sémantique (import des données
SNCF, nettoyage, enrichissement Wikidata). Ce script en extrait, pour chaque gare, son
nom, sa région, son département, ses coordonnées et son nombre de voyageurs par année,
dans un format compact (environ 0,3 Mo) :

    {
      "years":    ["2015", ..., "2024"],
      "regions":  ["Auvergne-Rhône-Alpes", ...],
      "stations": [[nom, indice_region, departement, lat, long, [voyageurs par année]], ...]
    }

Il corrige deux limites de l'enrichissement Wikidata :
- les gares dont le code postal est celui d'un arrondissement (Paris, Lyon, Marseille)
  n'ont reçu ni département ni région : on les déduit du code postal ;
- certaines gares ont, en plus de leur département actuel, un département disparu
  (Seine-et-Oise, Rhône-et-Loire...) : on ne garde que les départements actuels.

La région est toujours déduite du département, pour rester cohérente.

Seules les gares sans coordonnées sont écartées, faute de pouvoir les placer sur la carte.

Utilisation, depuis la racine du dépôt :
    python scripts/build_data.py
"""

import json
import re
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "data" / "gares.ttl"
TARGET = ROOT / "data" / "gares.min.json"

ARA, BFC, BRE, CVL, COR, GES = (
    "Auvergne-Rhône-Alpes", "Bourgogne-Franche-Comté", "Bretagne", "Centre-Val de Loire", "Corse", "Grand Est",
)
HDF, IDF, NOR, NAQ, OCC, PDL, PAC = (
    "Hauts-de-France", "Île-de-France", "Normandie", "Nouvelle-Aquitaine", "Occitanie", "Pays de la Loire",
    "Provence-Alpes-Côte d'Azur",
)

# Code départemental (deux premiers chiffres du code postal) -> (département, région).
DEPARTMENTS = {
    "01": ("Ain", ARA), "02": ("Aisne", HDF), "03": ("Allier", ARA), "04": ("Alpes-de-Haute-Provence", PAC),
    "05": ("Hautes-Alpes", PAC), "06": ("Alpes-Maritimes", PAC), "07": ("Ardèche", ARA), "08": ("Ardennes", GES),
    "09": ("Ariège", OCC), "10": ("Aube", GES), "11": ("Aude", OCC), "12": ("Aveyron", OCC),
    "13": ("Bouches-du-Rhône", PAC), "14": ("Calvados", NOR), "15": ("Cantal", ARA), "16": ("Charente", NAQ),
    "17": ("Charente-Maritime", NAQ), "18": ("Cher", CVL), "19": ("Corrèze", NAQ), "21": ("Côte-d'Or", BFC),
    "22": ("Côtes-d'Armor", BRE), "23": ("Creuse", NAQ), "24": ("Dordogne", NAQ), "25": ("Doubs", BFC),
    "26": ("Drôme", ARA), "27": ("Eure", NOR), "28": ("Eure-et-Loir", CVL), "29": ("Finistère", BRE),
    "30": ("Gard", OCC), "31": ("Haute-Garonne", OCC), "32": ("Gers", OCC), "33": ("Gironde", NAQ),
    "34": ("Hérault", OCC), "35": ("Ille-et-Vilaine", BRE), "36": ("Indre", CVL), "37": ("Indre-et-Loire", CVL),
    "38": ("Isère", ARA), "39": ("Jura", BFC), "40": ("Landes", NAQ), "41": ("Loir-et-Cher", CVL),
    "42": ("Loire", ARA), "43": ("Haute-Loire", ARA), "44": ("Loire-Atlantique", PDL), "45": ("Loiret", CVL),
    "46": ("Lot", OCC), "47": ("Lot-et-Garonne", NAQ), "48": ("Lozère", OCC), "49": ("Maine-et-Loire", PDL),
    "50": ("Manche", NOR), "51": ("Marne", GES), "52": ("Haute-Marne", GES), "53": ("Mayenne", PDL),
    "54": ("Meurthe-et-Moselle", GES), "55": ("Meuse", GES), "56": ("Morbihan", BRE), "57": ("Moselle", GES),
    "58": ("Nièvre", BFC), "59": ("Nord", HDF), "60": ("Oise", HDF), "61": ("Orne", NOR),
    "62": ("Pas-de-Calais", HDF), "63": ("Puy-de-Dôme", ARA), "64": ("Pyrénées-Atlantiques", NAQ),
    "65": ("Hautes-Pyrénées", OCC), "66": ("Pyrénées-Orientales", OCC), "67": ("Bas-Rhin", GES),
    "68": ("Haut-Rhin", GES), "69": ("Rhône", ARA), "70": ("Haute-Saône", BFC), "71": ("Saône-et-Loire", BFC),
    "72": ("Sarthe", PDL), "73": ("Savoie", ARA), "74": ("Haute-Savoie", ARA), "75": ("Paris", IDF),
    "76": ("Seine-Maritime", NOR), "77": ("Seine-et-Marne", IDF), "78": ("Yvelines", IDF),
    "79": ("Deux-Sèvres", NAQ), "80": ("Somme", HDF), "81": ("Tarn", OCC), "82": ("Tarn-et-Garonne", OCC),
    "83": ("Var", PAC), "84": ("Vaucluse", PAC), "85": ("Vendée", PDL), "86": ("Vienne", NAQ),
    "87": ("Haute-Vienne", NAQ), "88": ("Vosges", GES), "89": ("Yonne", BFC), "90": ("Territoire de Belfort", BFC),
    "91": ("Essonne", IDF), "92": ("Hauts-de-Seine", IDF), "93": ("Seine-Saint-Denis", IDF),
    "94": ("Val-de-Marne", IDF), "95": ("Val-d'Oise", IDF),
}

# Département actuel -> région.
REGION_OF = {name: region for name, region in DEPARTMENTS.values()}
REGION_OF.update({"Corse-du-Sud": COR, "Haute-Corse": COR})

TRIPLE = re.compile(r"^sncf:(\S+) (sncf|schema1):(\S+) (.+) \.$")
LITERAL = re.compile(r'"((?:[^"\\]|\\.)*)"')


def department_from_postcode(postcode: str):
    postcode = postcode.zfill(5)
    if postcode.startswith("20"):
        return ("Corse-du-Sud", COR) if postcode < "20200" else ("Haute-Corse", COR)
    return DEPARTMENTS.get(postcode[:2])


def parse_number(raw: str) -> float:
    """Lit un nombre RDF (12, 1.5E0 ou "45.7"^^xsd:float) ; si plusieurs valeurs, garde la première."""
    first = raw.split(", ")[0]
    return float(LITERAL.search(first).group(1) if first.startswith('"') else first)


def main() -> None:
    stations = defaultdict(lambda: {"history": {}, "depts": []})

    for line in SOURCE.read_text(encoding="utf-8").splitlines():
        match = TRIPLE.match(line)
        if not match:
            continue
        subject, _, prop, value = match.groups()
        station = stations[subject]
        if prop == "Nom_de_la_gare":
            station["name"] = LITERAL.search(value).group(1)
        elif prop == "Code_postal":
            station["postcode"] = str(int(parse_number(value)))
        elif prop == "latitude":
            station["lat"] = round(parse_number(value), 5)
        elif prop == "longitude":
            station["lng"] = round(parse_number(value), 5)
        elif prop == "departement":
            station["depts"] = LITERAL.findall(value)
        elif re.fullmatch(r"Total_Voyageurs_\d{4}", prop):
            station["history"][prop[-4:]] = int(parse_number(value))

    kept, inferred, skipped = [], 0, 0
    for station in stations.values():
        if "name" not in station or not station["history"]:
            continue
        if "lat" not in station or "lng" not in station:
            skipped += 1
            continue

        current = [d for d in station["depts"] if d in REGION_OF]
        from_postcode = department_from_postcode(station.get("postcode", ""))
        if current:
            station["dept"] = current[0]
            station["region"] = REGION_OF[current[0]]
        elif from_postcode:
            station["dept"], station["region"] = from_postcode
            inferred += 1
        else:
            skipped += 1
            continue
        kept.append(station)

    # Noms en double : on précise le département pour les distinguer.
    by_name = defaultdict(list)
    for station in kept:
        by_name[station["name"]].append(station)
    for homonyms in by_name.values():
        if len(homonyms) > 1:
            for station in homonyms:
                station["name"] = f"{station['name']} ({station['dept']})"

    years = sorted({year for s in kept for year in s["history"]})
    regions = sorted({s["region"] for s in kept})
    region_index = {region: i for i, region in enumerate(regions)}

    output = {
        "years": years,
        "regions": regions,
        "stations": [
            [s["name"], region_index[s["region"]], s["dept"], s["lat"], s["lng"],
             [s["history"].get(year) for year in years]]
            for s in sorted(kept, key=lambda s: s["name"])
        ],
    }
    TARGET.write_text(json.dumps(output, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    print(f"{len(kept)} gares, {len(regions)} régions, années {years[0]} - {years[-1]}")
    print(f"{inferred} départements déduits du code postal, {skipped} gares sans coordonnées écartées")
    print(f"{TARGET.relative_to(ROOT)} : {TARGET.stat().st_size // 1024} Ko")


if __name__ == "__main__":
    main()
