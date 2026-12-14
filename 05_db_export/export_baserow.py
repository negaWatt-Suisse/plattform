#!/usr/bin/env python3
"""
Exporte les tables Baserow vers des fichiers JSON.

Organisation attendue :
plattform/
├── 03_db_public/       <- fichiers JSON générés ici
└── 05_db_export/
    └── export_baserow.py

Le jeton Baserow doit être défini dans la variable d'environnement
BASEROW_TOKEN (ne pas l'écrire directement dans ce fichier).
"""

import json
import os
import re
import sys
from pathlib import Path

import requests


# ---------------------------------------------------------------------
# CONFIGURATION
# ---------------------------------------------------------------------

TABLES = {
    "lien": 1273159,
    "tag": 1273198,
    "documentation": 1273261,
    "fichier": 1274291,
    "traduction": 1273316,
}

LANGUES = ["en", "it", "fr"]
LANGUES_PIVOT = {"en", "fr", "it", "de"}

BASE_URL = "https://api.baserow.io/api/database/rows/table"
PAGE_SIZE = 200

# Le script est prévu pour être placé dans plattform/05_db_export/.
PROJECT_DIR = Path(__file__).resolve().parent.parent
OUTPUT_DIR = PROJECT_DIR / "03_db_public"


# ---------------------------------------------------------------------
# CONVERSION DES VALEURS BASEROW
# ---------------------------------------------------------------------

def baserow_value(value):
    """Aplatissement des champs liés, sélections et listes Baserow."""
    if value is None:
        return None

    if isinstance(value, dict):
        # Les champs Baserow de type sélection contiennent souvent {"value": ...}.
        if "value" in value:
            return baserow_value(value["value"])
        # Pour les autres objets, conserver une représentation lisible.
        return ", ".join(
            str(baserow_value(v)) for v in value.values() if v is not None
        )

    if isinstance(value, list):
        values = [baserow_value(item) for item in value]
        values = [str(item) for item in values if item not in (None, "")]
        return ", ".join(values) if values else None

    return value


def flatten_row(row):
    """
    Reproduit l'aplatissement des champs imbriqués utilisé dans le code R
    avec fromJSON(flatten = TRUE), notamment langue.value.
    """
    result = {}
    for key, value in row.items():
        if isinstance(value, dict) and "value" not in value:
            for subkey, subvalue in value.items():
                result[f"{key}.{subkey}"] = baserow_value(subvalue)
        else:
            result[key] = baserow_value(value)
    return result


# ---------------------------------------------------------------------
# EXTRACTION PAGINÉE DES TABLES
# ---------------------------------------------------------------------

def get_baserow_table(table_id, token):
    url = f"{BASE_URL}/{table_id}/"
    headers = {"Authorization": f"Token {token}"}
    params = {
        "user_field_names": "true",
        "size": PAGE_SIZE,
        "page": 1,
    }

    rows = []

    while True:
        response = requests.get(
            url, headers=headers, params=params, timeout=60
        )
        response.raise_for_status()
        payload = response.json()

        page_rows = payload.get("results", [])
        rows.extend(flatten_row(row) for row in page_rows)

        # Baserow fournit normalement next = null à la dernière page.
        if not payload.get("next"):
            break

        params["page"] += 1

    # Comme dans le code R : retirer les colonnes techniques order et id.
    for row in rows:
        row.pop("order", None)
        row.pop("id", None)

    return rows


# ---------------------------------------------------------------------
# TRAITEMENT DES TRADUCTIONS
# ---------------------------------------------------------------------

def add_translations(table_name, rows, translation_rows):
    """
    Reproduit la logique R :
    - jointure sur id<table_name>
    - création des colonnes table___langue
    - fallback vers l'allemand si en/it/fr est vide
    - passage au format long avec les colonnes langue et <table_name>.
    """
    join_key = f"id{table_name}"
    translations_by_key = {}

    for translation in translation_rows:
        key = translation.get(join_key)
        if key is None:
            continue
        translations_by_key.setdefault(str(key), []).append(translation)

    translated_rows = []

    for row in rows:
        key = row.get(join_key)
        matches = translations_by_key.get(str(key), []) if key is not None else []

        # Une jointure gauche conserve aussi les lignes sans traduction.
        if not matches:
            matches = [None]

        for translation in matches:
            item = dict(row)

            if translation:
                language = translation.get("langue.value")
                if language is None:
                    language = translation.get("langue")
                trad = translation.get("trad")
                if language:
                    item[f"{table_name}___{language}"] = trad

            translated_rows.append(item)

    # pivot_wider : regrouper les traductions d'une même ligne.
    # Plusieurs traductions pour une même langue suivent la logique de
    # pivot_wider de R et sont normalement à éviter dans Baserow.
    grouped = {}
    for row in translated_rows:
        # Identifiant technique interne pour regrouper les traductions.
        # On utilise l'ordre de la ligne source plutôt que les valeurs,
        # afin de ne pas fusionner deux lignes identiques.
        source_index = rows.index(next(
            source for source in rows
            if source.get(join_key) == row.get(join_key)
        )) if rows else 0
        grouped.setdefault(source_index, {}).update(row)

    wide_rows = list(grouped.values())

    # Fallback vers l'allemand pour en, it et fr.
    for row in wide_rows:
        german = row.get(f"{table_name}___de")
        for language in LANGUES:
            col = f"{table_name}___{language}"
            if row.get(col) in (None, "") and german not in (None, ""):
                row[col] = german

    # Colonnes qui correspondent au pivot_longer R.
    translation_columns = sorted(
        {
            key
            for row in wide_rows
            for key in row
            if re.search(r"___(en|fr|it|de)$", key)
        }
    )

    if not translation_columns:
        return wide_rows

    long_rows = []
    for row in wide_rows:
        base = {
            key: value
            for key, value in row.items()
            if key not in translation_columns
        }
        for column in translation_columns:
            language = column.rsplit("___", 1)[1]
            value = row.get(column)
            if value is not None:
                item = dict(base)
                item["langue"] = language
                item[table_name] = value
                long_rows.append(item)

    return long_rows


# ---------------------------------------------------------------------
# AJUSTEMENTS SPÉCIFIQUES REPRIS DU CODE R
# ---------------------------------------------------------------------

def clean_special_tables(tables):
    # Traitement de la table lien.
    cleaned_lien = []
    for row in tables["lien"]:
        item = dict(row)

        for column in ("elementparent", "idlien"):
            value = item.get(column)
            if isinstance(value, str):
                item[column] = value.replace("LLL", "")

        # Équivalent pratique de separate_longer_delim pour elementparent.
        parents = item.get("elementparent")
        if isinstance(parents, str) and ", LLL" in parents:
            for parent in parents.split(", LLL"):
                new_item = dict(item)
                new_item["elementparent"] = parent
                cleaned_lien.append(new_item)
        else:
            cleaned_lien.append(item)

    tables["lien"] = cleaned_lien

    # Traitement de la table documentation.
    cleaned_docs = []
    for row in tables["documentation"]:
        item = dict(row)

        value = item.get("idlien")
        if isinstance(value, str):
            item["idlien"] = value.replace("LLL", "")

        menu = item.get("menu")
        if menu == "":
            menu = "00000"
        if isinstance(menu, str):
            menu = re.sub(r"\d+%%%", "", menu)
        item["menu"] = menu

        cleaned_docs.append(item)

    tables["documentation"] = cleaned_docs
    return tables


# ---------------------------------------------------------------------
# EXPORT JSON
# ---------------------------------------------------------------------

def main():
    token = os.environ.get("BASEROW_TOKEN")
    if not token:
        sys.exit(
            "Erreur : la variable d'environnement BASEROW_TOKEN n'est pas définie."
        )

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

    print("Lecture des tables Baserow...")
    tables = {
        name: get_baserow_table(table_id, token)
        for name, table_id in TABLES.items()
    }

    translation_rows = tables["traduction"]

    print("Traitement des traductions...")
    for name in ("lien", "tag", "documentation", "fichier"):
        tables[name] = add_translations(
            name, tables[name], translation_rows
        )

    print("Application des ajustements...")
    tables = clean_special_tables(tables)

    print(f"Écriture des fichiers JSON dans : {OUTPUT_DIR}")
    for name, rows in tables.items():
        output_file = OUTPUT_DIR / f"{name}.json"
        with output_file.open("w", encoding="utf-8") as file:
            json.dump(
                rows,
                file,
                ensure_ascii=False,
                indent=2,
                allow_nan=False,
                default=str,
            )
        print(f"  - {output_file.name} : {len(rows)} lignes")


    print("Export terminé.")


if __name__ == "__main__":
    main()
