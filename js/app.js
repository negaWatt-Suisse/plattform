/* =========================================================
   1. CONFIGURATION ET ÉTAT DE L'APPLICATION
   ========================================================= */

const params = new URLSearchParams(window.location.search);

const site = params.get("site") || "default";

const DB_PATH = site === "default"
    ? "03_db_public/"
    : `db/${site}/`;

const DEFAULT_ORGANIZATION =
    "Netzwerk Suffizenz Schweiz; Ressourcen, Austauch, Umsetzung";

const LANGUAGES = ["de", "fr", "it", "en"];

// Familles autorisées dans l'URL.
const ROUTE_FAMILIES = ["Akteur", "Projekttype", "Sektor"];

const state = {
    language: "de",
    privacy: "private",
    organization: DEFAULT_ORGANIZATION,
    route: {
        family: "Organisme",
        token: "",
        slug: ""
    },
    projectId: null,
    tables: {}
};


/* =========================================================
   2. OUTILS GÉNÉRAUX
   ========================================================= */

function value(row, column) {
    if (!row || row[column] === undefined || row[column] === null) {
        return "";
    }

    return String(row[column]).trim();
}


function unique(values) {
    return [...new Set(values.filter(Boolean))];
}


function slugify(text) {
    return String(text || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/ß/g, "ss")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
}


function escapeHTML(text) {
    return String(text ?? "").replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[char]);
}


function isPublic() {
    return state.privacy === "public";
}


function currentLanguage() {
    return state.language;
}


function getTable(name) {
    return state.tables[name] || [];
}


/* =========================================================
   3. CHARGEMENT DES DONNÉES JSON
   ========================================================= */

async function loadTables() {

    const tableNames = [
        "lien",
        "tag",
        "documentation",
        "traduction",
        "fichier"
    ];

    const results = await Promise.all(
        tableNames.map(async name => {

            const response = await fetch(
                `${DB_PATH}${name}.json`
            );

            if (!response.ok) {
                throw new Error(
                    `Impossible de charger ${name}.json`
                );
            }

            return await response.json();
        })
    );

    tableNames.forEach((name, index) => {
        state.tables[name] = results[index];
    });

}


/* =========================================================
   4. FILTRAGE PUBLIC / PRIVÉ
   ========================================================= */

function filterPublication(table) {

    if (!isPublic()) {
        return table;
    }

    return table.filter(row => {

        const publication =
            value(row, "publication.value") ||
            value(row, "publication");

        return publication === "Öffentlich";

    });

}


function visibleLinks() {
    return filterPublication(getTable("lien"));
}


function visibleDocumentation() {
    return filterPublication(getTable("documentation"));
}


/* =========================================================
   5. TRADUCTIONS ET FORMATTAGE
   ========================================================= */


function cleanMenuLabel(label) {

    return String(label)
        .replace(/\\_/g, "_")
        .split("___")[0]
        .trim();

}

function getTranslatedMenuLabel(token) {

    const normalized = String(token).replace(/^[^%]*%%%/, "");
    const lang = currentLanguage();

    const translation = getTable("traduction").find(row =>
        value(row, "idtag") === normalized &&
        value(row, "langue") === lang
    );

    if (translation) {
        return cleanMenuLabel(value(translation, "trad"));
    }

    const tag = getTable("tag").find(row =>
        value(row, "idtag") === normalized &&
        value(row, "langue") === lang
    );

    if (tag) {
        return cleanMenuLabel(value(tag, "tag"));
    }

    const fallback = getTable("tag").find(row =>
        value(row, "idtag") === normalized
    );

    return fallback
        ? cleanMenuLabel(value(fallback, "tag"))
        : normalized.split("___")[0];
}


function isTitelType(type) {
    return String(type).includes("112%%%Titel___Dokumentation");
}


function formatLink(title, id, showId = true) {

    if (!showId) {
        return title;
    }

    const number = String(id).split("%%%")[0];

    return `${title} --- idlien: ${number}`;
}


function formatDocumentationType(type) {

    const rows = getTable("tag").filter(row =>
        value(row, "idtag") === String(type) &&
        value(row, "langue") === currentLanguage()
    );

    let label = rows.length
        ? value(rows[0], "tag")
        : String(type);

    label = label.replace(/\\_/g, "_");
    label = label.replace(/___.*$/, "");
    label = label.replace(/^[^%]*%%%/, "");

    return label;
}


function formatLevel(idtag) {

    if (!idtag) {
        return "niveau: (non renseigné)";
    }

    let label = "";

    const translations = getTable("traduction").filter(row =>
        value(row, "idtag") === String(idtag) &&
        (
            value(row, "langue.value") === currentLanguage() ||
            value(row, "langue") === currentLanguage()
        )
    );

    if (translations.length) {
        label = value(translations[0], "trad");
    }

    if (!label) {

        const tags = getTable("tag").filter(row =>
            value(row, "idtag") === String(idtag) &&
            value(row, "langue") === currentLanguage()
        );

        if (tags.length) {
            label = value(tags[0], "tag");
        }
    }

    if (!label) {
        label = String(idtag);
    }

    label = label.replace(/\\_/g, "_");

    const parts = label.split("___");

    if (parts.length >= 2) {

        const valueLabel =
            parts[0].replace(/^[^%]*%%%/, "");

        const categoryLabel =
            parts[1].replace(/^[^%]*%%%/, "");

        return `${categoryLabel}: ${valueLabel}`;
    }

    return `niveau: ${label.replace(/^[^%]*%%%/, "")}`;
}


/* =========================================================
   6. NAVIGATION ET CATÉGORIES
   ========================================================= */

function renderEinleitungNavigation() {

    const container = document.getElementById("einleitung-navigation");

    if (!container) {
        return;
    }

    const organizationToken = getOrganizationToken();

    // Documentations de CET organisme portant un menu de famille
    // Web ou Projekttype (Ziel, Einleitung, ...), hors Blog.
    const orgBare = organizationToken.replace(/^[^%]*%%%/, "");

    const menuDocs = visibleDocumentation()
        .filter(row =>
            value(row, "idlien").replace(/^LLL/, "").replace(/^[^%]*%%%/, "") === orgBare &&
            value(row, "menu") &&
            (
                value(row, "menu").includes("___Web") ||
                value(row, "menu").includes("___Projekttype")
            ) &&
            !value(row, "type").replace(/^[^%]*%%%/, "").includes("Blog___Web")
        )
        .flatMap(row =>
            value(row, "menu").split(",").map(token => ({
                token: token.trim(),
                ordre: value(row, "ordremenu")
            }))
        )
        .filter(item => item.token);

    // Dédoublonnage en conservant le premier ordremenu rencontré.
    const seenTokens = new Set();

    const uniqueItems = menuDocs.filter(item => {

        if (seenTokens.has(item.token)) {
            return false;
        }

        seenTokens.add(item.token);

        return true;

    });

    // Tri par ordremenu (numérique si possible, sinon alphabétique).
    uniqueItems.sort((a, b) => {

        if (!a.ordre && !b.ordre) {
            return 0;
        }

        if (!a.ordre) {
            return 1;
        }

        if (!b.ordre) {
            return -1;
        }

        const numA = parseFloat(a.ordre);
        const numB = parseFloat(b.ordre);

        if (!isNaN(numA) && !isNaN(numB)) {
            return numA - numB;
        }

        return String(a.ordre).localeCompare(String(b.ordre));

    });

    // 3-5. Libellés traduits.
    const items = uniqueItems.map(item => {

        const parts = item.token.split("___");

        return {
            token: item.token,
            label: getTranslatedMenuLabel(item.token),
            family: parts.length === 2 ? parts[1] : "",
            slug: slugify(parts[0])
        };

    }).filter(item => item.family);

    container.innerHTML = `
        <div class="einleitung-bar">

            <div class="einleitung-menu">

                <a href="#"
                   class="einleitung-home ${state.route.family === "Organisme" ? "active" : ""}"
                   data-route-family="Organisme"
                   data-route-token=""
                   data-route-slug="home"
                   aria-label="Accueil">

                    ⌂

                </a>

                ${items.map(item => `
                    <a href="#"
                       class="einleitung-item ${item.token === state.route.token ? "active" : ""}"
                       data-route-family="${escapeHTML(item.family)}"
                       data-route-token="${escapeHTML(item.token)}"
                       data-route-slug="${escapeHTML(item.slug)}">

                        ${escapeHTML(item.label)}

                    </a>
                `).join("")}

            </div>

            <div class="einleitung-languages">

                ${LANGUAGES.map(language => `
                    <button data-language="${language}"
                            class="${language === state.language ? "active" : ""}">

                        ${language.toUpperCase()}

                    </button>
                `).join("")}

            </div>

        </div>
    `;
}

function getMenuEntries() {

    const rows = visibleDocumentation().filter(row =>
        value(row, "langue") === currentLanguage() &&
        value(row, "menu")
    );

    const tokens = unique(
        rows.flatMap(row =>
            value(row, "menu").split(",").map(token => token.trim())
        )
    );

    return tokens
        .map(token => {

            const parts = token.split("___");

            if (parts.length !== 2) {
                return null;
            }

            return {
                token,
                tag: parts[0],
                family: parts[1]
            };

        })
        .filter(entry =>
            entry &&
            ["Akteur", "Projekttype", "Sektor"].includes(entry.family)
        );
}




/* =========================================================
   7. NAVIGATION LANGUES / ORGANISATION / PRIVACITÉ
   ========================================================= */

function renderControls() {

    document.querySelectorAll("[data-language]").forEach(button => {

        const language = button.dataset.language;

        button.style.display =
            isPublic() && ["it", "en"].includes(language)
                ? "none"
                : "";

        button.classList.toggle(
            "active",
            language === state.language
        );

    });


    document.querySelectorAll("[data-privacy]").forEach(button => {

        button.classList.toggle(
            "active",
            button.dataset.privacy === state.privacy
        );

    });


    document.querySelectorAll("[data-organization]").forEach(button => {

        button.classList.toggle(
            "active",
            button.dataset.organization === state.organization
        );

    });

}

function renderOrganizationFilter() {

    const container = document.getElementById("organization-filter");

    if (!container) {
        return;
    }

    const organizations = getOrganizations();

    const activeToken = getOrganizationToken();

    container.innerHTML = `

        <div class="control-group organization-control">

            <button type="button" class="organization-toggle">
                ${escapeHTML(
                    organizations.find(org => org.token === activeToken)?.name
                    || "Organisme"
                )}
                ▾
            </button>

            <div class="organization-menu">

                ${organizations.map(org => `

                    <button type="button"
                            data-organization="${escapeHTML(org.token)}"
                            class="${org.token === activeToken ? "active" : ""}">

                        ${escapeHTML(org.name)}

                    </button>

                `).join("")}

            </div>

        </div>

    `;

}


/* =========================================================
   8. ORGANISATION ET LOGO
   ========================================================= */

function getOrganismLevelId() {

    // Trouve l'idtag du niveau « Organisme » dans la table tag.
    const tagRows = getTable("tag").filter(row =>
        value(row, "tag").replace(/\\_/g, "_")
            .includes("Organisme___Ebene")
    );

    return tagRows.length
        ? value(tagRows[0], "idtag")
        : "Organisme___Ebene";

}


function getOrganizations() {

    const levelId = getOrganismLevelId();

    const rows = visibleLinks().filter(row =>
        value(row, "ebene").includes(levelId) &&
        value(row, "langue") === currentLanguage()
    );

    const seen = new Set();

    return rows
        .map(row => {

            const token = value(row, "idlien");

            const name = String(token).split("%%%").pop()
                || value(row, "lien")
                || token;

            return { token, name };

        })
        .filter(org => {

            if (seen.has(org.token)) {
                return false;
            }

            seen.add(org.token);

            return true;

        });

}


function getOrganizationToken() {

    const organizations = getOrganizations();

    if (!organizations.length) {
        return DEFAULT_ORGANIZATION;
    }

    const found = organizations.find(org =>
        org.token === state.organization
    );

    return found
        ? found.token
        : organizations[0].token;

}


function renderOrganization() {

    const token = getOrganizationToken();

    const rows = getTable("lien").filter(row =>
        value(row, "idlien") === token &&
        value(row, "ebene").includes("Organisme")
    );

    const localized = rows.filter(row =>
        value(row, "langue") === currentLanguage()
    );

    const title = localized.length
        ? value(localized[0], "lien")
        : rows.length
            ? value(rows[0], "lien")
            : token;

    let logo = "";

    if (rows.length) {

        const organizationId = value(rows[0], "idlien");

        const files = getTable("fichier").filter(row => {

            const id = value(row, "idlien") ||
                       value(row, "lien");

            return id.replace(/^LLL/, "") === organizationId;

        });

        const preferred = files.find(row =>
            value(row, "langue") === currentLanguage()
        );

        const file = preferred || files[0];

        if (file) {

            const url = value(file, "data")
                .split(",")[0]
                .trim();

            if (/^https?:\/\//.test(url)) {
                logo = `<img class="organization-brand-logo"
                             src="${escapeHTML(url)}"
                             alt="${escapeHTML(title)}">`;
            }
        }
    }

    document.getElementById("organization-logo").innerHTML = logo;

}


/* =========================================================
   9. DOCUMENTATION ET MARKDOWN
   ========================================================= */

function renderMarkdown(text) {

    if (!text) {
        return "";
    }

    const html = marked.parse(String(text));

    return DOMPurify.sanitize(html);
}


function renderExpandableDocumentation(text) {

    const labels = {
        de: ["Alles lesen", "Weniger anzeigen"],
        fr: ["Tout lire", "Réduire"],
        it: ["Leggi tutto", "Mostra meno"],
        en: ["Read all", "Show less"]
    };

    const label = labels[currentLanguage()] || labels.de;

    return `
        <div class="expandable-text">

            <div class="expandable-preview markdown-content">
                ${renderMarkdown(text)}
            </div>

            <a href="#"
               class="expand-toggle"
               data-expand-label="${label[0]}"
               data-collapse-label="${label[1]}"
               aria-expanded="false">

                ${label[0]}

            </a>

        </div>
    `;
}


/* =========================================================
   10. PROJETS ET FILTRES
   ========================================================= */

function getProjects() {

    const links = visibleLinks();
    const docs = visibleDocumentation();

    let projects = links.filter(row =>
        value(row, "ebene").includes("Projekt") &&
        value(row, "langue") === currentLanguage()
    );

    const route = state.route;

    // Filtre par organisme actif : s'applique sur TOUTES les pages.
    const organizationToken = getOrganizationToken();

    const organizationIds = unique(
        links
            .filter(row =>
                value(row, "elementparent").includes(organizationToken)
            )
            .map(row => value(row, "idlien"))
    );

    projects = projects.filter(row =>
        organizationIds.includes(value(row, "idlien"))
    );


    if (route.family === "Organisme" && route.token) {

        const matchingIds = unique(
            links
                .filter(row =>
                    value(row, "elementparent").includes(route.token)
                )
                .map(row => value(row, "idlien"))
        );

        projects = projects.filter(row =>
            matchingIds.includes(value(row, "idlien"))
        );

    }


    if (["Akteur", "Projekttype", "Sektor"].includes(route.family)) {

        let tokens = getMenuEntries()
            .filter(entry => entry.family === route.family)
            .map(entry => entry.token);

        if (route.token) {
            tokens = [route.token];
        }

        const matchingIds = docs
            .filter(row =>
                value(row, "langue") === currentLanguage() &&
                tokens.some(token =>
                    value(row, "menu").split(",").map(t => t.trim()).includes(token)
                )
            )
            .map(row => value(row, "idlien"));

        projects = projects.filter(row =>
            matchingIds.includes(value(row, "idlien"))
        );

    }


    // Conserver une seule ligne par projet.
    const seen = new Set();

    return projects.filter(row => {

        const id = value(row, "idlien");

        if (seen.has(id)) {
            return false;
        }

        seen.add(id);

        return true;

    });

}


/* =========================================================
   11. APERÇU D'UNE ORGANISATION OU D'UN PROJET
   ========================================================= */

function parseStructuredDoc(markdown) {

    const lines = String(markdown || "").split("\n");

    const doc = {
        eyebrow: "",
        title: "",
        intro: "",
        cards: []
    };

    let currentCard = null;
    let currentTarget = null;

    lines.forEach(line => {

        const trimmed = line.trim();

        if (!trimmed) {
            return;
        }

        if (trimmed.startsWith("### ")) {

            currentCard = {
                title: trimmed.slice(4),
                text: ""
            };

            doc.cards.push(currentCard);
            currentTarget = "card";

        } else if (trimmed.startsWith("## ")) {

            doc.title = trimmed.slice(3);
            currentTarget = "title";

        } else if (trimmed.startsWith("# ")) {

            doc.eyebrow = trimmed.slice(2);
            currentTarget = "eyebrow";

        } else {

            if (currentTarget === "card" && currentCard) {
                currentCard.text += (currentCard.text ? " " : "") + trimmed;
            } else {
                doc.intro += (doc.intro ? " " : "") + trimmed;
            }

        }

    });

    return doc;

}


function renderCategorySection(title, text) {

    return `

        <section class="category-section">

            <h2 class="category-title">
                ${escapeHTML(title)}
            </h2>

            <div class="category-text markdown-content">
                ${renderMarkdown(text)}
            </div>

        </section>

    `;

}


function renderMenuCard(row) {

    const doc = parseStructuredDoc(value(row, "documentation"));

    const text = doc.intro || doc.cards
        .map(card => card.text)
        .join(" ");

    const menu = value(row, "menu");

    const parts = menu.split("___");

    const moreLabels = {
        de: "Mehr erfahren",
        fr: "En savoir plus",
        it: "Per saperne di più",
        en: "Read more"
    };

    return `

        <a href="#"
           class="overview-card overview-card-link"
           data-route-family="${escapeHTML(parts[1])}"
           data-route-token="${escapeHTML(menu)}"
           data-route-slug="${escapeHTML(slugify(parts[0]))}">

            <h3>${escapeHTML(doc.eyebrow || doc.title)}</h3>

            <p>${escapeHTML(text)}</p>

            <span class="overview-card-more">
                ${escapeHTML(moreLabels[currentLanguage()] || moreLabels.de)}
            </span>

        </a>

    `;

}


    // A
function getNewsDocs(projectIds) {

    const lang = currentLanguage();

    // Documentations Blog, éventuellement restreintes à des projets.
    const docs = visibleDocumentation().filter(row => {

        const docId = value(row, "idlien").replace(/^[^%]*%%%/, "");

        return (
            value(row, "type").replace(/^[^%]*%%%/, "") === "Blog___Web" &&
            value(row, "documentation") &&
            (projectIds
                ? projectIds.some(pid =>
                      pid.replace(/^[^%]*%%%/, "") === docId ||
                      pid === docId
                  )
                : true)
        );

    });

    // Une ligne par contenu : langue courante, sinon de.
    const docMap = new Map();

    docs.forEach(row => {

        const key = [
            value(row, "idlien"),
            value(row, "type"),
            value(row, "date")
        ].join("|");

        const rowLang = value(row, "langue");

        const priority = rowLang === lang ? 0 : rowLang === "de" ? 1 : 2;

        const existing = docMap.get(key);

        if (!existing || priority < existing.priority) {
            docMap.set(key, { row, priority });
        }

    });

    return sortByOrdre([...docMap.values()].map(entry => entry.row));

}




function renderStructuredOverview(markdown) {

    const doc = parseStructuredDoc(markdown);

    return `
        <section class="entity-overview">

            ${doc.eyebrow
                ? `<p class="overview-eyebrow">
                       ${escapeHTML(doc.eyebrow)}
                   </p>`
                : ""
            }

            <div class="overview-hero">

                <h1 class="overview-title">
                    ${escapeHTML(doc.title)}
                </h1>

                <p class="overview-intro">
                    ${escapeHTML(doc.intro)}
                </p>

            </div>

            <div class="overview-cards">

                    ${doc.cards.map(card => `

                        <div class="overview-card">

                            <h3>${escapeHTML(card.title)}</h3>

                            <p>${escapeHTML(card.text)}</p>

                        </div>

                    `).join("")}

                </div>

        </section>
    `;

}

function getAxesLabel() {

    const labels = {
        de: "Aktion",
        fr: "Action",
        it: "Azione",
        en: "Action"
    };

    return labels[currentLanguage()] || labels.de;

}

function sortByOrdre(rows, column = "ordrerubrique") {

    return [...rows].sort((a, b) => {

        const ordreA = value(a, column);
        const ordreB = value(b, column);

        if (!ordreA && !ordreB) {
            return 0;
        }

        if (!ordreA) {
            return 1;
        }

        if (!ordreB) {
            return -1;
        }

        const numA = parseFloat(ordreA);
        const numB = parseFloat(ordreB);

        if (!isNaN(numA) && !isNaN(numB)) {
            return numA - numB;
        }

        return ordreA.localeCompare(ordreB);

    });

}

function getNetworkLabel() {

    const labels = {
        de: "Das Netzwerk",
        fr: "Le réseau",
        it: "La rete",
        en: "The network"
    };

    return labels[currentLanguage()] || labels.de;

}

function getNewsLabel() {

    const labels = {
        de: "Aktualität",
        fr: "Actualité",
        it: "Attualità",
        en: "News"
    };

    return labels[currentLanguage()] || labels.de;

}




function renderNewsSection(docs) {

    if (!docs.length) {
        return "";
    }

    return `
        <h2 class="overview-axes-title">
            ${escapeHTML(getNewsLabel())}
        </h2>

        <div class="overview-cards overview-cards-menu">

            ${docs.map(row => {

                const parsed = parseStructuredDoc(value(row, "documentation"));

                const text = parsed.intro || parsed.cards
                    .map(card => card.text).join(" ");

                return `
                    <div class="overview-card news-card">

                        <h3>${escapeHTML(parsed.eyebrow || parsed.title)}</h3>

                        ${value(row, "date")
                            ? `<p class="news-date">
                                   ${escapeHTML(value(row, "date"))}
                               </p>`
                            : ""
                        }

                        <p>${escapeHTML(text)}</p>

                    </div>
                `;

            }).join("")}

        </div>
    `;

}


function getActionsLabel() {

    const labels = {
        de: "Unsere Aktionen",
        fr: "Nos actions",
        it: "Le nostre azioni",
        en: "Our actions"
    };

    return labels[currentLanguage()] || labels.de;

}


function renderEntityOverview(entityId, newsHTML = "") {

    const lang = currentLanguage();

    const orgDocs = visibleDocumentation().filter(row =>
        value(row, "idlien") === entityId &&
        value(row, "documentation")
    );

    // ------------------------------------------------------------------
    // Blocs de rendu, chacun avec son ordrerubrique, triés ensuite.
    // ------------------------------------------------------------------
    const blocks = [];

    // 1. Rubriques structurées : tout ce qui n'est PAS de type Einleitung
    //    (Ziel, Titel, ...), avec ou sans menu, triées par ordrerubrique.
    const plainDocs = sortByOrdre(orgDocs.filter(row =>
        (
            !value(row, "type").includes("Einleitung___Dokumentation") ||
            !value(row, "menu")
        ) &&
        !value(row, "menu").includes("___Projekttype") &&
        value(row, "langue") === lang
    ));

    // Dédoublonnage et construction des blocs.
    const seenDocs = new Set();

    plainDocs.forEach(row => {

        const key = [
            value(row, "menu"),
            value(row, "type"),
            value(row, "date"),
            value(row, "documentation")
        ].join("|");

        if (seenDocs.has(key)) {
            return;
        }

        seenDocs.add(key);

        const rowType = value(row, "type");
        const rowMenu = value(row, "menu").replace(/^[^%]*%%%/, "");

        let html;

        if (isTitelType(rowType)) {

            // Titre géant, inchangé.
            html = `<div class="display-title">
                        ${escapeHTML(value(row, "documentation"))}
                    </div>`;

        } else if (rowMenu.includes("___Web")) {

            // Rubrique pointant vers une page ___Web :
            // rendu hero + bouton « En savoir plus » dessous.
            const parts = rowMenu.split("___");

            const moreLabels = {
                de: "Mehr erfahren",
                fr: "En savoir plus",
                it: "Per saperne di più",
                en: "Read more"
            };

            html = `
                <div class="entity-overview overview-with-more">

                    ${renderStructuredOverview(value(row, "documentation"))}

                    <a href="#"
                       class="btn btn-more overview-hero-more"
                       data-route-family="${escapeHTML(parts[1])}"
                       data-route-token="${escapeHTML(rowMenu)}"
                       data-route-slug="${escapeHTML(slugify(parts[0]))}">

                        ${escapeHTML(
                            moreLabels[currentLanguage()] || moreLabels.de
                        )}

                    </a>

                </div>
            `;

        } else {

            // Rubrique sans page cible : rendu hero habituel.
            html = renderStructuredOverview(value(row, "documentation"));

        }

        blocks.push({
            ordre: value(row, "ordrerubrique"),
            type: rowType,
            html: html
        });

    });

    // 2. Cartes « Das Netzwerk » : construites depuis les TAGS ___Web.
    const webTags = getTable("tag").filter(row =>
        value(row, "idtag").includes("___Web") &&
        value(row, "langue") === lang
    );

    const seenWeb = new Set();

    webTags.forEach(tagRow => {

        const idtag = value(tagRow, "idtag");

        if (seenWeb.has(idtag)) {
            return;
        }

        seenWeb.add(idtag);

        // Texte : l'Einleitung de l'organisme dont le menu correspond
        // au tag (avec ou sans préfixe numérique).
        const bareId = idtag.replace(/^[^%]*%%%/, "");

        const doc = orgDocs.find(row =>
            value(row, "type").includes("Einleitung___Dokumentation") &&
            (
                value(row, "menu") === idtag ||
                value(row, "menu") === bareId
            )
        );

        if (!doc) {
            return;
        }

        const parsed = parseStructuredDoc(value(doc, "documentation"));

        const text = parsed.intro || parsed.cards
            .map(card => card.text)
            .join(" ");

        const parts = bareId.split("___");

        const moreLabels = {
            de: "Mehr erfahren",
            fr: "En savoir plus",
            it: "Per saperne di più",
            en: "Read more"
        };

        blocks.push({
            ordre: value(tagRow, "ordre") || value(doc, "ordrerubrique"),
            type: "webcard",
            html: `

                <a href="#"
                   class="overview-card overview-card-link"
                   data-route-family="${escapeHTML(parts[1])}"
                   data-route-token="${escapeHTML(bareId)}"
                   data-route-slug="${escapeHTML(slugify(parts[0]))}">

                    <h3>${escapeHTML(getTranslatedMenuLabel(bareId))}</h3>

                    <p>${escapeHTML(text)}</p>

                    <span class="overview-card-more">
                        ${escapeHTML(moreLabels[currentLanguage()] || moreLabels.de)}
                    </span>

                </a>

            `
        });

    });

    // 3. Cartes « Nos actions » : tags ___Projekttype (comme avant,
    //    via les documentations Einleitung).
    const menuDocs = orgDocs.filter(row =>
        value(row, "langue") === lang &&
        value(row, "menu") &&
        value(row, "type").includes("Einleitung___Dokumentation") &&
        value(row, "menu").includes("___Projekttype")
    );

    const seenMenus = new Set();

    const actionDocs = sortByOrdre(menuDocs.filter(row => {

        const key = [
            value(row, "menu"),
            value(row, "type"),
            value(row, "date"),
            value(row, "documentation")
        ].join("|");

        if (seenMenus.has(key)) {
            return false;
        }

        seenMenus.add(key);

        return true;

    }));

    // ------------------------------------------------------------------
    // Tri global des blocs par ordrerubrique, puis rendu.
    // ------------------------------------------------------------------
    blocks.sort((a, b) => {

        const ordreA = String(a.ordre || "");
        const ordreB = String(b.ordre || "");

        if (!ordreA && !ordreB) {
            return 0;
        }

        if (!ordreA) {
            return 1;
        }

        if (!ordreB) {
            return -1;
        }

        const numA = parseFloat(ordreA);
        const numB = parseFloat(ordreB);

        if (!isNaN(numA) && !isNaN(numB)) {
            return numA - numB;
        }

        return ordreA.localeCompare(ordreB);

    });

    const titelBlocks = blocks.filter(block =>
        isTitelType(block.type)
    );

    const contentBlocks = blocks.filter(block =>
        !isTitelType(block.type) && block.type !== "webcard"
    );

    const webCardsHTML = blocks
        .filter(block => block.type === "webcard")
        .map(block => block.html)
        .join("");

    return `
        ${titelBlocks.map(block => block.html).join("")}

        ${newsHTML}

        ${contentBlocks.map(block => block.html).join("")}

        ${webCardsHTML
            ? `
                <h2 class="overview-axes-title">
                    ${escapeHTML(getNetworkLabel())}
                </h2>

                <div class="overview-cards overview-cards-menu">

                    ${webCardsHTML}

                </div>
            `
            : ""
        }

        ${actionDocs.length
            ? `
                <h2 class="overview-axes-title">
                    ${escapeHTML(getActionsLabel())}
                </h2>

                <div class="overview-cards overview-cards-menu">

                    ${actionDocs.map(renderMenuCard).join("")}

                </div>
            `
            : ""
        }
    `;
}

    


/* =========================================================
   12. AFFICHAGE DES CARTES PROJETS
   ========================================================= */

function renderProjectCard(project) {

    const id = value(project, "idlien");

    const title = value(project, "lien");

    const docs = visibleDocumentation().filter(row => {

        const menu = value(row, "menu");

        return (
            value(row, "idlien") === id &&
            value(row, "langue") === currentLanguage() &&
            (
                value(row, "type").includes("40%%%Einleitung___Dokumentation") ||
                !menu ||
                ["0000", "00000"].includes(menu)
            ) &&
            value(row, "documentation")
        );

    });


    const uniqueDocs = [];

    const seen = new Set();

    docs.forEach(row => {

        const key = [
            value(row, "menu"),
            value(row, "date"),
            value(row, "documentation")
        ].join("|");

        if (!seen.has(key)) {
            seen.add(key);
            uniqueDocs.push(row);
        }

    });


    const tags = unique(
        visibleDocumentation()
            .filter(row =>
                value(row, "idlien") === id &&
                value(row, "langue") === currentLanguage()
            )
            .flatMap(row =>
                value(row, "menu").split(",").map(token => {
                    const parts = token.trim().split("___");
                    return parts.length === 2 ? parts[0] : "";
                })
            )
            .filter(tag => tag !== "0000")
    );


    const parents = visibleLinks()
        .filter(row =>
            value(row, "idlien") === id &&
            value(row, "langue") === currentLanguage()
        )
        .map(row => value(row, "elementparent"));


    const parentOrganizations = [];

    if (parents.some(parent =>
        parent.includes("Netzwerk Suffizenz Schweiz")
    )) {
        parentOrganizations.push("Netzwerk Suffizenz Schweiz");
    }

    if (parents.some(parent =>
        parent.includes("négaWatt-CH")
    )) {
        parentOrganizations.push("négaWatt-CH");
    }


    return `
        <section class="project-card">

            <div class="project-header">

                <button type="button"
                        class="project-toggle"
                        aria-expanded="false"
                        aria-label="Projekt öffnen">
                    +
                </button>

                <h2>
                    ${escapeHTML(
                        formatLink(title, id, !isPublic()).toUpperCase()
                    )}
                </h2>

            </div>

            <div class="project-body">

                ${!isPublic()
                    ? `<p class="level-label">
                           ${escapeHTML(formatLevel(value(project, "ebene")))}
                       </p>`
                    : ""
                }

                <button type="button"
                        class="btn btn-more"
                        data-project-id="${escapeHTML(id)}">

                    En savoir plus

                </button>

                ${parentOrganizations.length
                    ? `<p><strong>Organisme:</strong>
                           ${escapeHTML(parentOrganizations.join(", "))}
                       </p>`
                    : ""
                }

                ${tags.length
                    ? `<p><strong>Tag:</strong>
                           ${escapeHTML(tags.join(", "))}
                       </p>`
                    : ""
                }

                ${uniqueDocs.map(doc => `

                    <div class="project-documentation">

                        <h3>
                            ${escapeHTML(
                                formatDocumentationType(value(doc, "type"))
                            )}
                        </h3>

                        ${value(doc, "date")
                            ? `<p>${escapeHTML(value(doc, "date"))}</p>`
                            : ""
                        }

                        <div class="markdown-content">
                            ${renderMarkdown(value(doc, "documentation"))}
                        </div>

                    </div>

                `).join("")}

            </div>

        </section>
    `;
}


/* =========================================================
   13. DÉTAIL D'UN PROJET ET ARBORESCENCE
   ========================================================= */

function getParentAncestors(parentId) {

    // Remonte d'un parent vers le haut, sans inclure le niveau organisme.
    const chain = [];

    let currentId = parentId;

    const guard = new Set();

    while (currentId && !guard.has(currentId)) {

        guard.add(currentId);

        const row = visibleLinks().find(link =>
            value(link, "idlien") === currentId &&
            value(link, "langue") === currentLanguage()
        );

        if (!row) {
            break;
        }

        // Ne jamais afficher le lien de l'organisme lui-même.
        if (value(row, "ebene").includes("Organisme")) {
            break;
        }

        chain.unshift(
            formatLink(value(row, "lien"), currentId, !isPublic())
        );

        currentId = value(row, "elementparent");

    }

    return chain;

}


function renderOtherParents(childId, currentParentId) {

    // Toutes les occurrences de ce lien sous d'autres parents.
    const otherParents = unique(
        visibleLinks()
            .filter(row =>
                value(row, "idlien") === childId &&
                value(row, "langue") === currentLanguage() &&
                value(row, "elementparent") &&
                value(row, "elementparent") !== currentParentId
            )
            .map(row => value(row, "elementparent"))
    );

    if (!otherParents.length) {
        return "";
    }

    // Une ligne par autre parent : parent --> grand-parent --> ...
    const paths = otherParents.map(parent =>
        getParentAncestors(parent).reverse().join(" --> ")
    );

    return `
        <p class="sub-level-parents">
            <strong>Autres projets:</strong><br>
            ${paths.map(path => escapeHTML(path)).join("<br>")}
        </p>
    `;

}


function renderLinkTree(parentId, level = 1, path = []) {

    const links = visibleLinks().filter(row =>
        value(row, "elementparent") === parentId &&
        value(row, "langue") === currentLanguage() &&
        value(row, "idlien") &&
        value(row, "lien")
    );

    const seen = new Set();

    const children = links.filter(row => {

        const id = value(row, "idlien");

        if (seen.has(id)) {
            return false;
        }

        seen.add(id);

        return true;

    });


    if (!children.length) {
        return "";
    }


    return children.map(child => {

        const id = value(child, "idlien");

        const docs = visibleDocumentation().filter(row =>
            value(row, "idlien") === id &&
            value(row, "langue") === currentLanguage() &&
            value(row, "type") &&
            value(row, "documentation")
        );

        const uniqueDocs = [];

        const docSeen = new Set();

        docs.forEach(row => {

            const key = [
                value(row, "type"),
                value(row, "date"),
                value(row, "documentation")
            ].join("|");

            if (!docSeen.has(key)) {
                docSeen.add(key);
                uniqueDocs.push(row);
            }

        });


        const descendants = path.includes(id)
            ? ""
            : renderLinkTree(id, level + 1, [...path, id]);


        // Une sous-boîte : titrée, fermée par défaut, avec son « + ».
        return `
            <section class="project-card sub-level sub-level-${level}">

                <div class="project-header">

                    <button type="button"
                            class="project-toggle"
                            aria-expanded="false"
                            aria-label="Abschnitt öffnen">
                        +
                    </button>

                    <h3>
                        ${escapeHTML(
                            formatLink(value(child, "lien"), id, !isPublic())
                        )}
                    </h3>

                </div>

                ${renderOtherParents(id, parentId)}

                <div class="project-body">

                    ${!isPublic()
                        ? `<p class="level-label">
                               ${escapeHTML(formatLevel(value(child, "ebene")))}
                           </p>`
                        : ""
                    }

                    ${uniqueDocs.map(doc => `

                        <div class="documentation-card">

                            <h4>
                                ${escapeHTML(
                                    formatDocumentationType(value(doc, "type"))
                                )}
                            </h4>

                            ${value(doc, "date")
                                ? `<p class="documentation-date">
                                       Date: ${escapeHTML(value(doc, "date"))}
                                   </p>`
                                : ""
                            }

                            <div class="markdown-content">
                                ${renderMarkdown(value(doc, "documentation"))}
                            </div>

                        </div>

                    `).join("")}

                    ${descendants}

                </div>

            </section>
        `;

    }).join("");

}

function renderPlainOverview(entityId) {

    const lang = currentLanguage();

    const docs = visibleDocumentation().filter(row =>
        value(row, "idlien") === entityId &&
        value(row, "langue") === lang &&
        value(row, "documentation")
    );

    const uniqueDocs = [];

    const seen = new Set();

    docs.forEach(row => {

        const key = [
            value(row, "menu"),
            value(row, "type"),
            value(row, "date"),
            value(row, "documentation")
        ].join("|");

        if (!seen.has(key)) {
            seen.add(key);
            uniqueDocs.push(row);
        }

    });

    const titelDocs = uniqueDocs.filter(row =>
        isTitelType(value(row, "type"))
    );

    const otherDocs = uniqueDocs.filter(row =>
        !isTitelType(value(row, "type"))
    );

    if (!uniqueDocs.length) {
        return "";
    }

    return `
        <section class="entity-overview">

            ${titelDocs.map(row => `

                <div class="display-title">
                    ${escapeHTML(value(row, "documentation"))}
                </div>

            `).join("")}

            ${otherDocs.map(row => `

                <div class="project-documentation">

                    <h5 class="doc-type-label">
                        ${escapeHTML(
                            formatDocumentationType(value(row, "type"))
                        )}
                    </h5>

                    ${value(row, "date")
                        ? `<p class="documentation-date">
                               Date: ${escapeHTML(value(row, "date"))}
                           </p>`
                        : ""
                    }

                    <div class="markdown-content">

                        ${renderMarkdown(value(row, "documentation"))}

                    </div>

                </div>

            `).join("")}

        </section>
    `;
}


function renderProjectDetail(projectId) {

    const project = visibleLinks().find(row =>
        value(row, "idlien") === projectId &&
        value(row, "langue") === currentLanguage() &&
        value(row, "ebene").includes("Projekt")
    );

    if (!project) {

        return `
            <div class="message message-warning">
                Dieses Projekt ist nicht öffentlich verfügbar.
            </div>
        `;

    }


    const overview = renderPlainOverview(projectId);

    const tree = renderLinkTree(projectId, 1, [projectId]);

    const news = renderNewsSection(getNewsDocs([projectId]));

    return `
        <div class="detail-shell">

            <header class="detail-title">

                <h1>
                    ${escapeHTML(
                        formatLink(
                            value(project, "lien"),
                            projectId,
                            !isPublic()
                        ).toUpperCase()
                    )}
                </h1>

                ${!isPublic()
                    ? `<p class="level-label">
                           ${escapeHTML(formatLevel(value(project, "ebene")))}
                       </p>`
                    : ""
                }

            </header>

            <p class="page-heading">
                <a href="#"
                   class="home-link"
                   data-route-family="Organisme"
                   data-route-token=""
                   data-route-slug="home">
                    ← Retour
                </a>
            </p>

            ${overview}

            ${news}

            <hr>

            ${tree || "<p>Aucun lien correspondant à ce projet.</p>"}

        </div>
    `;

}


/* =========================================================
   14. AFFICHAGE DU CONTENU PRINCIPAL
   ========================================================= */

function getParentTitle(entityId) {

    const bareId = String(entityId).replace(/^[^%]*%%%/, "");

    const row = visibleLinks().find(link =>
        value(link, "idlien").replace(/^[^%]*%%%/, "") === bareId
    );

    return row ? value(row, "lien") : "";

}

function renderTypeDocs(family) {

    const lang = currentLanguage();

    // Documentations dont le type se termine par ___famille,
    // rattachées à n'importe quel lien (projet, étape, ...).
    const docs = visibleDocumentation().filter(row =>
        value(row, "type").replace(/^[^%]*%%%/, "").endsWith("___" + family) &&
        value(row, "documentation")
    );

    // Une ligne par contenu : langue courante, sinon de.
    const docMap = new Map();

    docs.forEach(row => {

        const key = [
            value(row, "idlien"),
            value(row, "type"),
            value(row, "date")
        ].join("|");

        const rowLang = value(row, "langue");

        const priority = rowLang === lang ? 0 : rowLang === "de" ? 1 : 2;

        const existing = docMap.get(key);

        if (!existing || priority < existing.priority) {
            docMap.set(key, { row, priority });
        }

    });

    const uniqueDocs = sortByOrdre([...docMap.values()].map(e => e.row));

    if (!uniqueDocs.length) {
        return "";
    }

    return `
        <section class="entity-overview">

            ${uniqueDocs.map(row => `

                <div class="type-doc-card">

                    <h3 class="type-doc-title">
                        ${escapeHTML(
                            formatLink(
                                getParentTitle(value(row, "idlien")) ||
                                formatDocumentationType(value(row, "type")),
                                value(row, "idlien"),
                                !isPublic()
                            )
                        )}
                    </h3>

                    ${value(row, "date")
                        ? `<p class="news-date">
                               ${escapeHTML(value(row, "date"))}
                           </p>`
                        : ""
                    }

                    <div class="markdown-content">
                        ${renderMarkdown(value(row, "documentation"))}
                    </div>

                </div>

            `).join("")}

        </section>
    `;

}

function getTypeFamilyPage(token) {

    // Renvoie la famille si le tag de la page correspond à une famille
    // de types (Agenda, Publikationen), sinon "".
    // Ex. : token "Agenda___Web" -> tag "Agenda" -> famille "Agenda".
    const bare = String(token).replace(/^[^%]*%%%/, "");

    const tag = bare.split("___")[0];

    for (const family of ["Agenda", "Publikationen"]) {

        if (tag === family) {
            return family;
        }

    }

    return "";

}

function renderCategoryDocs(token) {

    const lang = currentLanguage();

    const organizationToken = getOrganizationToken();

    // Toutes les documentations de l'organisme dont le menu
    // contient le token de la page (Ziel, Einleitung, Titel, ...).
    const docs = visibleDocumentation().filter(row => {

        const menus = value(row, "menu").split(",").map(t => t.trim());

        return (
            value(row, "idlien") === organizationToken &&
            value(row, "documentation") &&
            menus.some(menu =>
                menu === token ||
                menu.replace(/^[^%]*%%%/, "") === token.replace(/^[^%]*%%%/, "")
            )
        );

    });

    // Une seule ligne par contenu : langue courante, sinon de,
    // sinon la première rencontrée.
    const docMap = new Map();

    docs.forEach(row => {

        const key = [
            value(row, "type"),
            value(row, "menu"),
            value(row, "date")
        ].join("|");

        const rowLang = value(row, "langue");

        const priority = rowLang === lang ? 0 : rowLang === "de" ? 1 : 2;

        const existing = docMap.get(key);

        if (!existing || priority < existing.priority) {
            docMap.set(key, { row, priority });
        }

    });

    const uniqueDocs = [...docMap.values()].map(entry => entry.row);

    return `
        <section class="entity-overview">

            ${uniqueDocs.map(row => {

                if (isTitelType(value(row, "type"))) {
                    return `<div class="display-title">
                                ${escapeHTML(value(row, "documentation"))}
                            </div>`;
                }

                // Einleitung : titre contour + texte SANS son H1.
                if (value(row, "type").includes("Einleitung___Dokumentation")) {

                    const parsed = parseStructuredDoc(value(row, "documentation"));

                    // Retire le H1 (et le H2 éventuel) du Markdown
                    // pour éviter la répétition du titre.
                    const text = String(value(row, "documentation"))
                        .split("\n")
                        .filter(line => {
                            const trimmed = line.trim();
                            return !trimmed.startsWith("# ");
                        })
                        .join("\n")
                        .trim();

                    return renderCategorySection(
                        parsed.eyebrow || parsed.title,
                        text
                    );

                }

                // Autres types (Ziel, ...) : rendu hero habituel.
                return renderStructuredOverview(value(row, "documentation"));

            }).join("")}

        </section>
    `;

}


function renderContent() {

    const container = document.getElementById("main-content");

    if (state.projectId) {

        container.innerHTML = renderProjectDetail(state.projectId);

        return;
    }


    const route = state.route;

    // Bloc Actualité selon la page :
    //   - Accueil : blogs de tous les projets de l'organisme.
    //   - Page catégorie : blogs des projets de cette catégorie.
    const newsHTML = route.family === "Organisme"
        ? renderNewsSection(getNewsDocs(null))
        : renderNewsSection(
              getNewsDocs(getProjects().map(p => value(p, "idlien")))
          );

    // Sur l'accueil, l'actualité est insérée dans l'aperçu (sous le titre).
    const standaloneNewsHTML = route.family === "Organisme"
        ? ""
        : newsHTML;

    // Aperçu accueil (titre géant, rubriques, ...) : seulement sur
    // la page d'accueil, avec le bloc Actualité passé en paramètre.
    let overview = "";

    if (route.family === "Organisme") {

        const token = getOrganizationToken();

        const organization = getTable("lien").find(row =>
            value(row, "idlien") === token &&
            value(row, "ebene").includes("Organisme")
        );

        if (organization) {
            overview = renderEntityOverview(
                value(organization, "idlien"),
                newsHTML
            );
        }

    }

    const PROJECT_FAMILIES = ["Akteur", "Projekttype", "Sektor"];

    // Pages Web (Warum, Über uns, Agenda, Publikationen, ...) :
    // documentation + actualité.
    if (route.family !== "Organisme" &&
        !PROJECT_FAMILIES.includes(route.family)) {

        const typeFamily = getTypeFamilyPage(route.token);

        const categoryDocs = typeFamily
            ? renderTypeDocs(typeFamily)
            : renderCategoryDocs(route.token);

        container.innerHTML = `
            ${categoryDocs}
            ${standaloneNewsHTML}
        `;

        return;
    }

    // Pages Organisme et catégories à projets.
    const projects = getProjects();

    const categoryDocs = route.family !== "Organisme"
        ? renderCategoryDocs(route.token)
        : "";

    if (!projects.length) {

        container.innerHTML = `
            ${categoryDocs}
            ${overview}
            ${standaloneNewsHTML}
            <div class="message message-info">
                Aucun projet / Nessun progetto / No projects / Keine Projekte
            </div>
        `;

        return;
    }


    container.innerHTML = `
        ${categoryDocs}
        ${overview}
        ${standaloneNewsHTML}
        ${projects.map(renderProjectCard).join("")}
    `;

}

/* =========================================================
   15. URL EN CHEMINS : /{organisation}/{langue}/{filtre}
   ========================================================= */

function parseURLPath() {

    const path = window.location.pathname
        .replace(/^\/+|\/+$/g, "");

    if (!path) {
        return; // Valeurs par défaut : organisme, allemand.
    }

    const segments = path.split("/");

    // 1er segment : organisation (slug).
    if (segments[0]) {
        state.organization = segments[0];
    }

    // 2e segment : langue.
    if (segments[1] && LANGUAGES.includes(segments[1])) {
        state.language = segments[1];
    }

    // 3e segment : famille (akteur, projekttype, sektor).
    if (segments[2]) {

        const family = ROUTE_FAMILIES.find(f =>
            slugify(f) === slugify(segments[2])
        );

        if (family) {

            state.route = {
                family: family,
                token: "",
                slug: slugify(family)
            };

            // 4e segment : filtre sélectionné (slug du tag).
            if (segments[3]) {
                state.route.slug = segments[3];
            }

        }

    }

}


function buildURLPath() {

    const segments = [
        slugify(state.organization),
        state.language
    ];

    // Page d'accueil (Organisme) : pas de segment filtre.
    if (state.route.family !== "Organisme" && state.route.family) {

        segments.push(slugify(state.route.family));

        if (state.route.slug) {
            segments.push(state.route.slug);
        }

    }

    return "/" + segments.join("/") + "/";

}


function updateURL() {

    const url = new URL(buildURLPath(), window.location.origin);

    if (state.projectId) {
        url.searchParams.set("project", state.projectId);
    }

    history.pushState(
        JSON.parse(JSON.stringify(state)),
        "",
        url
    );

}


function navigate(route) {

    state.route = route;
    state.projectId = null;

    updateURL();

    renderAll();

}


/* =========================================================
   16. INTERACTIONS UTILISATEUR
   ========================================================= */

document.addEventListener("click", event => {

    const languageButton = event.target.closest("[data-language]");

    if (languageButton) {

        const language = languageButton.dataset.language;

        if (isPublic() && ["it", "en"].includes(language)) {
            return;
        }

        state.language = language;

        updateURL();
        renderAll();

        return;
    }


    const privacyButton = event.target.closest("[data-privacy]");

    if (privacyButton) {

        state.privacy = privacyButton.dataset.privacy;

        if (isPublic() && ["it", "en"].includes(state.language)) {
            state.language = "de";
        }

        updateURL();
        renderAll();

        return;
    }

    const projectHeader = event.target.closest(".project-header");

    if (projectHeader) {

        const card = projectHeader.closest(".project-card");

        card.classList.toggle("open");

        const toggle = projectHeader.querySelector(".project-toggle");

        toggle.setAttribute(
            "aria-expanded",
            String(card.classList.contains("open"))
        );

        return;
    }


    const organizationButton = event.target.closest("[data-organization]");

    if (organizationButton) {

        state.organization = organizationButton.dataset.organization;

        // Conserver la page courante, mais re-ancre le token si on
        // était sur la vue « Organisme ».
        if (state.route.family === "Organisme") {
            state.route.token = getOrganizationToken();
        }

        state.projectId = null;

        updateURL();
        renderAll();

        return;
    }


    const categoryLink = event.target.closest(".nav-category");

    if (categoryLink) {
        event.preventDefault();
        return;
    }


    const routeLink = event.target.closest("[data-route-slug]");

    if (routeLink) {

        event.preventDefault();

        navigate({
            family: routeLink.dataset.routeFamily,
            token: routeLink.dataset.routeToken,
            slug: routeLink.dataset.routeSlug
        });

        return;
    }

    const projectButton = event.target.closest("[data-project-id]");

    if (projectButton) {

        state.projectId = projectButton.dataset.projectId;

        updateURL();

        renderAll();

        return;
    }

});


/* =========================================================
   17. HISTORIQUE NAVIGATEUR
   ========================================================= */

window.addEventListener("popstate", event => {

    if (event.state && event.state.tables) {

        Object.assign(state, event.state);

    } else {

        state.language = "de";
        state.privacy = "private";
        state.organization = DEFAULT_ORGANIZATION;
        state.projectId = null;
        state.route = {
            family: "Organisme",
            token: "",
            slug: ""
        };

        parseURLPath();

    }

    renderAll();

});


/* =========================================================
   18. RAFRAÎCHISSEMENT DE L'APPLICATION
   ========================================================= */

function renderAll() {

    renderControls();
    renderOrganizationFilter();
    renderEinleitungNavigation();
    renderOrganization();
    renderContent();

}


/* =========================================================
   19. INITIALISATION
   ========================================================= */

async function init() {

    try {

        document.getElementById("main-content").innerHTML = `
            <div class="loading">
                Daten werden geladen ...
            </div>
        `;

        await loadTables();

        // Lecture de l'URL : /{organisation}/{langue}/{famille}/{filtre}
        parseURLPath();

        // Projet ouvert via ?project=... dans l'URL.
        const projectParam = params.get("project");

        if (projectParam) {
            state.projectId = projectParam;
        }

        // Contrôle des langues et de la confidentialité.
        if (!LANGUAGES.includes(state.language)) {
            state.language = "de";
        }

        if (isPublic() && ["it", "en"].includes(state.language)) {
            state.language = "de";
        }

        // Initialisation de l'organisation depuis la table lien.
        // Correspondance sur le slug de l'URL.
        const organizations = getOrganizations();

        const matched = organizations.find(org =>
            slugify(org.token) === slugify(state.organization) ||
            org.token === state.organization
        );

        state.organization = matched
            ? matched.token
            : organizations[0]
                ? organizations[0].token
                : DEFAULT_ORGANIZATION;

        // Résolution du filtre depuis l'URL :
        // slug (verwaltung-gemeinde) -> token de menu.
        if (
            ROUTE_FAMILIES.includes(state.route.family) &&
            state.route.slug
        ) {

            const entry = getMenuEntries().find(e =>
                slugify(e.tag) === state.route.slug &&
                e.family === state.route.family
            );

            if (entry) {
                state.route.token = entry.token;
            } else {
                // Filtre inconnu : retour à la famille sans filtre.
                state.route.slug = "";
            }

        }

        state.route = {
            family: state.route.family,
            token: state.route.family === "Organisme"
                ? getOrganizationToken()
                : state.route.token,
            slug: state.route.slug
        };

        renderAll();

    } catch (error) {

        console.error(error);

        document.getElementById("main-content").innerHTML = `
            <div class="message message-error">

                <strong>Fehler beim Laden der Daten.</strong>

                <p>${escapeHTML(error.message)}</p>

                Vérifie que les cinq fichiers JSON sont présents
                dans le dossier ${escapeHTML(DB_PATH)}.

            </div>
        `;

    }

}


document.addEventListener("DOMContentLoaded", init);