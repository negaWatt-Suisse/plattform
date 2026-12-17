#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Copie le contenu de index.html, js/app.js et css/style.css
dans trois fichiers .txt (indexhtml.txt, appjs.txt, stylecss.txt)
situés au même niveau que ce script.
"""

import os
import shutil

BASE = os.path.dirname(os.path.abspath(__file__))

FICHIERS = [
    (os.path.join(BASE, "index.html"), os.path.join(BASE, "indexhtml.txt")),
    (os.path.join(BASE, "js", "app.js"), os.path.join(BASE, "appjs.txt")),
    (os.path.join(BASE, "css", "style.css"), os.path.join(BASE, "stylecss.txt")),
]

def main():
    ok = True
    for source, cible in FICHIERS:
        try:
            shutil.copyfile(source, cible)
            print(f"OK   : {source} -> {cible}")
        except FileNotFoundError:
            ok = False
            print(f"MANQUANT : {source}")
        except PermissionError as e:
            ok = False
            print(f"ERREUR : accès refusé pour {source} ({e})")
    if not ok:
        raise SystemExit(1)

if __name__ == "__main__":
    main()