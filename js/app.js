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


function renderNavigation() {

    const container = document.getElementById("main-navigation");

    const entries = getMenuEntries();

    const families = ["Akteur", "Projekttype", "Sektor"];

    container.innerHTML = families.map(family => {

        const options = entries.filter(
            entry => entry.family === family
        );

        return `
            <div class="nav-group nav-group-${slugify(family)}">

                <a href="#"
                   class="nav-category"
                   data-route-family="${family}"
                   data-route-token=""
                   data-route-slug="${slugify(family)}">

                    ${escapeHTML(family)}

                </a>

                <div class="nav-dropdown">

                    ${options.map(option => `

                        <a href="#"
                           class="nav-option"
                           data-route-family="${family}"
                           data-route-token="${escapeHTML(option.token)}"
                           data-route-slug="${slugify(option.tag)}">

                            ${escapeHTML(option.tag)}

                        </a>

                    `).join("")}

                </div>

            </div>
        `;

    }).join("");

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

    document.getElementById("organization-title").textContent = title;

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
                // Paragraphe d'intro : après le H1 ou le H2.
                doc.intro += (doc.intro ? " " : "") + trimmed;
            }

        }

    });

    return doc;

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


function renderEntityOverview(entityId) {

    const lang = currentLanguage();

    // 1. Documentations SANS menu : rendu structuré (hero + cartes).
    const docs = visibleDocumentation().filter(row =>
        value(row, "idlien") === entityId &&
        value(row, "langue") === lang &&
        !value(row, "menu") &&
        value(row, "documentation")
    );

    // 2. Documentations AVEC menu (type Beschreibung) :
    //    affichées côte à côte sous forme de cartes-liens.
    const menuDocs = visibleDocumentation().filter(row =>
        value(row, "idlien") === entityId &&
        value(row, "langue") === lang &&
        value(row, "menu") &&
        value(row, "type").includes("40%%%Beschreibung___Dokumentation") &&
        value(row, "documentation")
    );

    const uniqueMenuDocs = [];

    const seen = new Set();

    menuDocs.forEach(row => {

        const key = [
            value(row, "menu"),
            value(row, "type"),
            value(row, "date"),
            value(row, "documentation")
        ].join("|");

        if (!seen.has(key)) {
            seen.add(key);
            uniqueMenuDocs.push(row);
        }

    });

    return `
        ${docs.map(row =>
            renderStructuredOverview(value(row, "documentation"))
        ).join("")}

        ${uniqueMenuDocs.length
            ? `
                <h2 class="overview-axes-title">
                    ${escapeHTML(getAxesLabel())}
                </h2>

                <div class="overview-cards overview-cards-menu">

                    ${uniqueMenuDocs.map(row => {

                        const doc =
                            parseStructuredDoc(value(row, "documentation"));

                        const text = doc.intro || doc.cards
                            .map(card => card.text)
                            .join(" ");

                        const menu = value(row, "menu");

                        const parts = menu.split("___");

                        const tag = parts[0];
                        const family = parts[1];

                        return `

                            <a href="#"
                               class="overview-card overview-card-link"
                               data-route-family="${escapeHTML(family)}"
                               data-route-token="${escapeHTML(menu)}"
                               data-route-slug="${slugify(tag)}">

                                <h3>${escapeHTML(doc.eyebrow || doc.title)}</h3>

                                <p>${escapeHTML(text)}</p>

                            </a>

                        `;

                    }).join("")}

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
                value(row, "type").includes("40%%%Beschreibung___Dokumentation") ||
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

    if (!uniqueDocs.length) {
        return "";
    }

    return `
        <section class="entity-overview">

            ${uniqueDocs.map(row => `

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

            <hr>

            ${tree || "<p>Aucun lien correspondant à ce projet.</p>"}

        </div>
    `;

}


/* =========================================================
   14. AFFICHAGE DU CONTENU PRINCIPAL
   ========================================================= */

function renderContent() {

    const container = document.getElementById("main-content");

    if (state.projectId) {

        container.innerHTML = renderProjectDetail(state.projectId);

        return;
    }


    const route = state.route;

    let overview = "";

    if (route.family === "Organisme") {

        const token = getOrganizationToken();

        const organization = getTable("lien").find(row =>
            value(row, "idlien") === token &&
            value(row, "ebene").includes("Organisme")
        );

        if (organization) {
            overview = renderEntityOverview(
                value(organization, "idlien")
            );
        }

    }


    const projects = getProjects();

    const heading = route.family !== "Organisme"
        ? `<p class="page-heading">
               <a href="#"
                  class="home-link"
                  data-route-family="Organisme"
                  data-route-token=""
                  data-route-slug="home">home</a>
               &gt; ${escapeHTML(
                   route.token
                       ? `${route.family} - ${route.token.split("___")[0]}`
                       : route.family
               )}
           </p>`
        : "";


    if (!projects.length) {

        container.innerHTML = `
            ${heading}
            ${overview}
            <div class="message message-info">
                Aucun projet / Nessun progetto / No projects / Keine Projekte
            </div>
        `;

        return;
    }


    container.innerHTML = `
        ${heading}
        ${overview}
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
    renderNavigation();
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