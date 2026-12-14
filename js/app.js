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

const state = {
    language: params.get("language") || "de",
    privacy: params.get("privacy") || "private",
    organization: params.get("organization") || "netzwerk",
    route: {
        family: "Organisme",
        token: DEFAULT_ORGANIZATION,
        slug: ""
    },
    projectId: params.get("project") || null,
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


/* =========================================================
   8. ORGANISATION ET LOGO
   ========================================================= */

function getOrganizationToken() {

    return state.organization === "negawatt-ch"
        ? "négaWatt-CH"
        : DEFAULT_ORGANIZATION;

}


function renderOrganization() {

    const token = getOrganizationToken();

    const rows = getTable("lien").filter(row =>
        value(row, "idlien").includes(token) &&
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

function renderEntityOverview(entityId) {

    const docs = visibleDocumentation().filter(row =>
        value(row, "idlien") === entityId &&
        value(row, "langue") === currentLanguage()
    );

    const summaryDocs = docs.filter(row => {

        const type = value(row, "type");
        const menu = value(row, "menu");

        return (
            type.includes("40%%%Beschreibung___Dokumentation") ||
            !menu ||
            ["0000", "00000"].includes(menu)
        ) && value(row, "documentation");

    });

    const uniqueDocs = [];

    const seen = new Set();

    summaryDocs.forEach(row => {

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

                <div class="entity-overview-doc markdown-content">

                    ${renderMarkdown(value(row, "documentation"))}

                </div>

            `).join("")}

        </section>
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

            <h2>
                ${escapeHTML(
                    formatLink(title, id, !isPublic()).toUpperCase()
                )}
            </h2>

            ${!isPublic()
                ? `<p class="level-label">
                       ${escapeHTML(formatLevel(value(project, "ebene")))}
                   </p>`
                : ""
            }

            <hr>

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

                    ${renderExpandableDocumentation(
                        value(doc, "documentation")
                    )}

                </div>

            `).join("")}

            <hr>

        </section>
    `;

}


/* =========================================================
   13. DÉTAIL D'UN PROJET ET ARBORESCENCE
   ========================================================= */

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


        const headingLevel = Math.min(level, 6);

        const heading = `h${headingLevel}`;

        const descendants = path.includes(id)
            ? ""
            : renderLinkTree(id, level + 1, [...path, id]);


        return `
            <div class="hierarchy-level tree-level-${headingLevel}">

                <${heading}>
                    ${escapeHTML(
                        formatLink(value(child, "lien"), id, !isPublic())
                    )}
                </${heading}>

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

                        ${renderExpandableDocumentation(
                            value(doc, "documentation")
                        )}

                    </div>

                `).join("")}

                ${descendants}

            </div>
        `;

    }).join("");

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


    const overview = renderEntityOverview(projectId);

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

    let title = "Projekte";

    if (route.family) {

        title = route.token
            ? `${route.family} · ${route.token}`
            : route.family;

    }


    let overview = "";

    if (route.family === "Organisme") {

        const token = getOrganizationToken();

        const organization = getTable("lien").find(row =>
            value(row, "idlien").includes(token) &&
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
        ? `<h2 class="page-heading">${escapeHTML(title)}</h2>`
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
   15. URL ET HISTORIQUE DE NAVIGATION
   ========================================================= */

function updateURL() {

    const url = new URL(window.location.href);

    url.searchParams.set("site", site);
    url.searchParams.set("language", state.language);
    url.searchParams.set("privacy", state.privacy);
    url.searchParams.set("organization", state.organization);

    if (state.projectId) {
        url.searchParams.set("project", state.projectId);
    } else {
        url.searchParams.delete("project");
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


    const organizationButton = event.target.closest("[data-organization]");

    if (organizationButton) {

        state.organization = organizationButton.dataset.organization;

        state.route = {
            family: "Organisme",
            token: getOrganizationToken(),
            slug: state.organization
        };

        state.projectId = null;

        updateURL();
        renderAll();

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

        const id = projectButton.dataset.projectId;

        // Le détail du projet s'ouvre dans un nouvel onglet.
        const url = new URL(window.location.href);

        url.searchParams.set("project", id);
        url.searchParams.set("privacy", state.privacy);
        url.searchParams.set("language", state.language);
        url.searchParams.set("organization", state.organization);

        window.open(url.toString(), "_blank");

        return;
    }


    const expandButton = event.target.closest(".expand-toggle");

    if (expandButton) {

        event.preventDefault();

        const container = expandButton.previousElementSibling;

        const expanded =
            expandButton.getAttribute("aria-expanded") === "true";

        expandButton.setAttribute(
            "aria-expanded",
            String(!expanded)
        );

        expandButton.textContent = expanded
            ? expandButton.dataset.expandLabel
            : expandButton.dataset.collapseLabel;

        container.classList.toggle("expanded", !expanded);

    }

});


/* =========================================================
   17. HISTORIQUE NAVIGATEUR
   ========================================================= */

window.addEventListener("popstate", event => {

    if (event.state && event.state.tables) {

        Object.assign(state, event.state);

    } else {

        const url = new URL(window.location.href);

        state.language = url.searchParams.get("language") || "de";
        state.privacy = url.searchParams.get("privacy") || "private";
        state.organization = url.searchParams.get("organization") || "netzwerk";
        state.projectId = url.searchParams.get("project") || null;

    }

    renderAll();

});


/* =========================================================
   18. RAFRAÎCHISSEMENT DE L'APPLICATION
   ========================================================= */

function renderAll() {

    renderControls();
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

        // Contrôle des langues et de la confidentialité.
        if (!LANGUAGES.includes(state.language)) {
            state.language = "de";
        }

        if (isPublic() && ["it", "en"].includes(state.language)) {
            state.language = "de";
        }

        // Initialisation de l'organisation.
        if (!["netzwerk", "negawatt-ch"].includes(state.organization)) {
            state.organization = "netzwerk";
        }

        // Si un projet est demandé directement par URL.
        if (state.projectId) {

            state.route = {
                family: "Organisme",
                token: getOrganizationToken(),
                slug: state.organization
            };

        } else {

            state.route = {
                family: "Organisme",
                token: getOrganizationToken(),
                slug: state.organization
            };

        }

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