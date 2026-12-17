#!/usr/bin/env python3
"""
Exporte les tables Baserow vers des fichiers JSON et TXT.

Organisation attendue :
plattform/
├── 03_db_public/       <- fichiers JSON et TXT générés ici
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


try:
    from dotenv import load_dotenv
    load_dotenv(Path(__file__).resolve().parent / ".env")
except ImportError:
    pass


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
        if "value" in value:
            return baserow_value(value["value"])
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

        if not payload.get("next"):
            break

        params["page"] += 1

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

    grouped = {}
    for row in translated_rows:
        source_index = rows.index(next(
            source for source in rows
            if source.get(join_key) == row.get(join_key)
        )) if rows else 0
        grouped.setdefault(source_index, {}).update(row)

    wide_rows = list(grouped.values())

    for row in wide_rows:
        german = row.get(f"{table_name}___de")
        for language in LANGUES:
            col = f"{table_name}___{language}"
            if row.get(col) in (None, "") and german not in (None, ""):
                row[col] = german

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

def strip_id_prefix(text):
    """Retire le préfixe numérique avant %%% (ex. 44%%%Umsetzung -> Umsetzung)."""
    return re.sub(r"^\d+%%%", "", text) if isinstance(text, str) else text

def clean_special_tables(tables):
    """Normalise les identifiants et éclate les liens multi-parents."""

    cleaned_lien = []
    for row in tables["lien"]:
        item = dict(row)

        # Identifiant propre (LLL retiré).
        idlien_value = item.get("idlien")
        if isinstance(idlien_value, str):
            item["idlien"] = idlien_value.replace("LLL", "")

        # Découpage AVANT de retirer les LLL : c'est le préfixe LLL
        # qui marque la frontière entre deux parents, ce qui préserve
        # les virgules à l'intérieur des titres.
        parents = item.get("elementparent")
        if isinstance(parents, str):
            parts = re.split(r",\s*(?=LLL)", parents)

            parent_list = [
                part.strip().strip('"').strip("'").replace("LLL", "")
                for part in parts
                if part.strip().strip('"').strip("'")
            ]

            if not parent_list:
                item["elementparent"] = None
                cleaned_lien.append(item)
            else:
                for parent in parent_list:
                    new_item = dict(item)
                    new_item["elementparent"] = parent
                    cleaned_lien.append(new_item)
        else:
            cleaned_lien.append(item)

    tables["lien"] = cleaned_lien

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


    cleaned_tags = []
    for row in tables["tag"]:
        item = dict(row)
        item["idtag"] = strip_id_prefix(item.get("idtag"))
        cleaned_tags.append(item)
    tables["tag"] = cleaned_tags

    cleaned_trads = []
    for row in tables["traduction"]:
        item = dict(row)
        item["idtag"] = strip_id_prefix(item.get("idtag"))
        cleaned_trads.append(item)
    tables["traduction"] = cleaned_trads


    return tables

# ---------------------------------------------------------------------
# NETTOYAGE
# ---------------------------------------------------------------------

def clean_labels(tables):
    """Remplace tous les \\_ par _ dans toutes les valeurs de toutes les tables."""
    for rows in tables.values():
        for row in rows:
            for key in row:
                if isinstance(row[key], str):
                    row[key] = row[key].replace("\\_", "_")
    return tables



# ---------------------------------------------------------------------
# EXPORT JSON + TXT
# ---------------------------------------------------------------------

def write_table(name, rows):
    """Écrit la table en JSON (complet) et en TXT (10 premières lignes pour inspection)."""

    # JSON : données complètes pour l'application
    content_full = json.dumps(
        rows,
        ensure_ascii=False,
        indent=2,
        allow_nan=False,
        default=str,
    )
    output_json = OUTPUT_DIR / f"{name}.json"
    output_json.open("w", encoding="utf-8").write(content_full)

    # TXT : échantillon réduit pour inspection
    sample = rows[:10]
    content_sample = json.dumps(
        sample,
        ensure_ascii=False,
        indent=2,
        allow_nan=False,
        default=str,
    )
    output_txt = OUTPUT_DIR / f"{name}.txt"
    output_txt.open("w", encoding="utf-8").write(content_sample)

    print(f"  - {name}.json : {len(rows)} lignes | {name}.txt : {len(sample)} lignes")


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

    tables = clean_labels(tables)

    print(f"Écriture des fichiers dans : {OUTPUT_DIR}")
    for name, rows in tables.items():
        write_table(name, rows)

    print("Export terminé.")


if __name__ == "__main__":
    main()