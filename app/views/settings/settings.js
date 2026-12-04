import {ApiDataService} from "../../modules/api.data.service.js";
import {StorageService} from "../../modules/storage.service.js";
import {StorageConstants} from "../../modules/storage.constants.js";
import {ChromeService} from "../../modules/chrome.service.js";
import {SiteRulesService} from "../../modules/site.rules.service.js";
import {AdapterRegistry} from "../../modules/adapter.registry.js";
import {AdapterSettingsService} from "../../modules/adapter.settings.service.js";
import {LinksIgnoreService} from "../../modules/links.ignore.service.js";


$('#version').text(ChromeService.getVersionName());

// The open tab is kept in the URL, so a reload stays on it
$('a[data-toggle="tab"]').on("shown.bs.tab", e => history.replaceState(null, "", e.target.getAttribute("href")))
    .filter((i, tab) => tab.getAttribute("href") === location.hash).tab("show");

$('#proj-select').on('change', function () {
  hideProjectRequired();
});

$('#submit').on('click', function () {
  const serializedArray = $('#settings-form').serializeArray();
  console.log(serializedArray);
  console.log(ApiDataService.saveProjectAndOrganizationFromSelectMenuAsDefaultIds);
  ApiDataService.saveProjectAndOrganizationFromSelectMenuAsDefaultIds(serializedArray,
      function () {
    showProjectRequired(true);
  }, function () {
    showSuccessAlert();
    validateDefaultProjectSelect();
  });

});

// load organizations
ApiDataService.getAllOrganizations(async function(orgs) {
  let allOrgs = {};
  for (let i in orgs) {
    allOrgs[orgs[i].oid] = orgs[i];
  }
  await StorageService.saveLocal(StorageConstants.QUIRE.ALL_ORGANIZATIONS, JSON.stringify(allOrgs));
});

// load projects
ApiDataService.getAllProjects(async function (projects) {
  await ApiDataService.fillSelectMenu(projects, $("#proj-select"));
  await initialize();
});

async function initialize() {


  const defaultProjId = await StorageService.readLocal(StorageConstants.SETTINGS.DEFAULT_PROJ_ID);
  const defaultOrgId = await StorageService.readLocal(StorageConstants.SETTINGS.DEFAULT_ORG_ID);

  if (defaultOrgId && defaultProjId) {
    $("#proj-select").val(`${defaultOrgId}/${defaultProjId}`);
  }
  // Nothing saved, or the saved project is no longer available
  const missing = !$("#proj-select").val();
  if (missing) {
    $("#proj-option-default").prop("selected", true);
    $('a[href="#tab-global"]').tab("show");  // where the "select a project" warning is
  }
  showDefaultProjectSelect();
  await initializeSiteRules();
  await renderAdapters();
  validateDefaultProjectSelect(missing);
}

function showDefaultProjectSelect() {
  $("#loading-container").addClass("d-none");
  $("#project-settings-options-container").removeClass("d-none");
}

function validateDefaultProjectSelect(firstTime) {
  let isDefaultOptionSelected = $("#project-settings-options-container select option:selected")[0].disabled;
  if (firstTime || isDefaultOptionSelected) {
    showProjectRequired();
    return false;
  } else {
    hideProjectRequired();
    return true;
  }
}

function showProjectRequired(buttonClicked) {
  $("#project-description").addClass('d-none');
  $("#project-required").removeClass('d-none');
  if (buttonClicked) {
    markButtonAsError();
  } else {
    markButtonAsInvalid();
  }
}

function hideProjectRequired() {
  $("#project-description").removeClass('d-none');
  $("#project-required").addClass('d-none');
  markButtonAsPrimary();
}

function markButtonAsError() {
  $("#submit")
      .addClass("btn-outline-danger")
      .removeClass("btn-outline-secondary")
      .removeClass("btn-outline-primary");
}

function markButtonAsInvalid() {
  $("#submit")
      .removeClass("btn-outline-danger")
      .addClass("btn-outline-secondary")
      .removeClass("btn-outline-primary");
}

function markButtonAsPrimary() {
  $("#submit")
      .removeClass("btn-outline-danger")
      .removeClass("btn-outline-secondary")
      .addClass("btn-outline-primary");
}

function showSuccessAlert() {
  const successAlert = $("#success-alert");
  successAlert.removeClass('d-none');
  successAlert.fadeTo(2000, 500).slideUp(500, function() {
    successAlert.slideUp(500);
  });
}

ChromeService.registerStorageListener(quireLoggedInHandler, StorageConstants.QUIRE.LOGGED_IN);
function quireLoggedInHandler(loggedIn) {
  if (loggedIn === StorageConstants.FALSE) {
    window.close();
  }
}

// SITE RULES
async function initializeSiteRules() {
  const ruleProjectSelect = $("#rule-proj");
  $("#proj-select option").not(":disabled").each(function () {
    ruleProjectSelect.append(new Option($(this).text(), $(this).val().split("/")[1]));
  });
  $("#site-rules-container").removeClass("d-none");
  await renderSiteRules();
}

async function renderSiteRules() {
  const list = $("#site-rules-list").empty();
  for (const rule of await SiteRulesService.getRules()) {
    const projName = $(`#rule-proj option[value="${CSS.escape(rule.projId)}"]`).text() || "(project unavailable)";
    const removeButton = $('<button type="button" class="btn btn-sm btn-outline-secondary">Remove</button>')
        .on("click", () => removeSiteRule(rule.host));
    list.append($("<tr>")
        .append($("<td>").text(rule.host))
        .append($("<td>").text(projName))
        .append($('<td class="text-right">').append(removeButton)));
  }
}

$("#rule-add").on("click", async function () {
  const host = SiteRulesService.normalizeHost($("#rule-host").val());
  const projId = $("#rule-proj").val();
  if (!host || !projId) {
    $("#rule-invalid").removeClass("d-none");
    return;
  }
  $("#rule-invalid").addClass("d-none");
  const rules = (await SiteRulesService.getRules()).filter(rule => rule.host !== host);
  rules.push({host, projId});
  await SiteRulesService.saveRules(rules);
  $("#rule-host").val("");
  await renderSiteRules();
});

async function removeSiteRule(host) {
  await SiteRulesService.saveRules((await SiteRulesService.getRules()).filter(rule => rule.host !== host));
  await renderSiteRules();
}

// ADD LINKS: what the Add Links dialog sets aside. Fields save when they change; hosts are cleaned (normalized, deduped) on save.
const hostList = value => value.split(/[,\n]/).map(host => host.trim()).filter(Boolean);

async function initializeLinksIgnore() {
  const render = settings => {
    $("#links-same-site").prop("checked", settings.sameSite);
    $("#links-global").val(settings.global.join("\n"));
    $("#links-by-source").val(Object.entries(settings.bySource).map(([source, hosts]) => `${source}: ${hosts.join(", ")}`).join("\n"));
  };
  render(await LinksIgnoreService.get());
  // Only the changed field is written, so hosts added from the dialog meanwhile aren't overwritten by the other fields
  $("#links-same-site, #links-global, #links-by-source").on("change", async e => {
    await LinksIgnoreService.update(settings => {  // rejects if Chrome refuses the write, which the catch below reports
      if (e.target.id === "links-same-site") {
        settings.sameSite = e.target.checked;
      } else if (e.target.id === "links-global") {
        settings.global = hostList(e.target.value);
      } else {
        settings.bySource = {};
        for (const line of e.target.value.split("\n")) {
          const [, source, hosts = ""] = line.match(/^(.*?)(?::\s+(.*))?$/);  // "source: hosts"; a colon inside a URL isn't the separator
          const key = SiteRulesService.normalizeHost(source);
          if (key) {
            settings.bySource[key] = [...(settings.bySource[key] ?? []), ...hostList(hosts)];
          }
        }
      }
    }).catch(err => alert(`Could not save the Add Links settings: ${err.message}`));
    render(await LinksIgnoreService.get());
  });
}
initializeLinksIgnore();

// SITE ADAPTERS
async function renderAdapters() {
  const list = $("#adapters-list").empty();
  const categories = new Map();
  for (const adapter of AdapterRegistry.adapters) {
    const category = adapter.category ?? "Other";
    categories.set(category, [...(categories.get(category) ?? []), adapter]);
  }
  let index = 0;
  for (const [category, adapters] of categories) {
    list.append(await buildCategorySection(category, adapters, index++));
  }
  $("#adapters-container").removeClass("d-none");
}

// A collapsible group of adapter cards, collapsed at first. The cards are indented under a left rule so they read as part of the group.
async function buildCategorySection(category, adapters, index) {
  const inner = $('<div class="border-left ml-3 pl-3 pt-3">');
  for (const adapter of adapters) {
    inner.append(await buildAdapterCard(adapter));
  }
  const header = $(`<button type="button" class="btn btn-light btn-block text-left font-weight-bold" data-toggle="collapse" ` +
      `data-target="#adapter-category-${index}" aria-expanded="false">`)
      .text(`${category} (${adapters.length})`);
  return $('<div class="mb-2">')
      .append(header)
      .append($(`<div class="collapse" id="adapter-category-${index}">`).append(inner));
}

async function updateAdapterSettings(adapter, change) {
  const settings = await AdapterSettingsService.get(adapter);
  change(settings);
  await AdapterSettingsService.save(adapter, settings);
}

// Everything but the on/off switch stays hidden until the adapter is enabled, and a caret collapses or expands it (collapsed at first).
async function buildAdapterCard(adapter) {
  const settings = await AdapterSettingsService.get(adapter);
  let enabled = settings.enabled;
  let expanded = false;
  const body = $('<div class="card-body border-top d-none">');
  const caret = $('<button type="button" class="btn btn-sm btn-link text-muted ml-auto mr-2" aria-label="Expand or collapse">');
  const refresh = () => {
    body.toggleClass("d-none", !(enabled && expanded));
    caret.toggleClass("d-none", !enabled).text(expanded ? "▲" : "▼");
  };
  caret.on("click", () => {
    expanded = !expanded;
    refresh();
  });
  refresh();
  const toggle = $(`<input type="checkbox" class="custom-control-input" id="adapter-${adapter.id}">`).prop("checked", settings.enabled);
  toggle.on("change", async function () {
    enabled = this.checked;
    expanded = enabled;
    refresh();
    await updateAdapterSettings(adapter, s => s.enabled = enabled);
  });
  body.append(buildSitesEditor(adapter));
  body.append(buildTitleEditor(adapter, settings));
  body.append(buildFieldsEditor(adapter));
  for (const option of adapter.options ?? []) {
    body.append(buildAdapterOption(adapter, option, settings.options[option.key]));
  }
  if (adapter.tags) {
    body.append($('<p class="small text-muted">').text(`All tasks are tagged ${adapter.tags.join(", ")}, if the task's project has a tag with that name.`));
  }
  if (adapter.tagCandidates) {
    body.append(buildIgnoredTagsEditor(adapter, settings));
    body.append(await buildAliasEditor(adapter));
  }
  return $('<div class="card mb-3">')
      .append($('<div class="card-header d-flex align-items-center border-0 bg-transparent">')
          .append($('<div class="custom-control custom-switch ml-3">')
              .append(toggle)
              .append($(`<label class="custom-control-label font-weight-bold" for="adapter-${adapter.id}">`).text(adapter.name)))
          .append(caret))
      .append(body);
}

// A project <select> with "Default" first, using the same projects as the Site Rules form.
function buildProjectSelect(projId) {
  const select = $('<select class="custom-select custom-select-sm">').append(new Option("Default", ""));
  $("#rule-proj option").each(function () {
    select.append(new Option($(this).text(), $(this).val()));
  });
  return select.val(projId);
}

// The adapter's own sites (locked) and user-added ones, each with a project that starts as "Default".
function buildSitesEditor(adapter) {
  const rows = $("<tbody>");
  const hostInput = $('<input type="text" class="form-control" placeholder="e.g. example.com">');
  const invalid = $('<div class="alert alert-danger small d-none" role="alert">Enter a site like example.com.</div>');

  async function render() {
    rows.empty();
    for (const site of (await AdapterSettingsService.get(adapter)).sites) {
      const select = buildProjectSelect(site.projId).on("change", () => updateAdapterSettings(adapter, s => {
        s.sites.find(other => other.host === site.host).projId = select.val();
      }));
      const locked = adapter.hosts.includes(site.host);
      const removeButton = locked ? "" : $('<button type="button" class="btn btn-sm btn-outline-secondary">Remove</button>')
          .on("click", async () => {
            await updateAdapterSettings(adapter, s => s.sites = s.sites.filter(other => other.host !== site.host));
            await render();
          });
      rows.append($("<tr>")
          .append($("<td>").text(site.host))
          .append($("<td>").append(select))
          .append($('<td class="text-right">').append(removeButton)));
    }
  }

  const addButton = $('<button type="button" class="btn btn-outline-primary">Add</button>').on("click", async () => {
    const host = SiteRulesService.normalizeHost(hostInput.val());
    invalid.toggleClass("d-none", !!host);
    if (!host) {
      return;
    }
    await updateAdapterSettings(adapter, s => {
      if (!s.sites.some(site => site.host === host)) {
        s.sites.push({host, projId: ""});
      }
    });
    hostInput.val("");
    await render();
  });

  render();
  return $('<div class="mb-3">')
      .append($("<h6>Sites</h6>"))
      .append(buildHelp("Sites", "Tasks from these sites go to the chosen project.",
          '"Default" uses a matching Site Rule, or else the default project, so none of these need to be added to Site Rules.'))
      .append($('<table class="table table-sm">').append(rows))
      .append($('<div class="input-group">').append(hostInput).append($('<div class="input-group-append">').append(addButton)))
      .append(invalid);
}

// One line of help; the longer explanation stays behind a "?" button.
function buildHelp(topic, summary, details) {
  const more = $('<p class="small text-muted collapse">').text(details);
  const button = $('<button type="button" class="badge badge-pill badge-light border ml-1" aria-expanded="false">?</button>')
      .attr("aria-label", `More about ${topic}`)
      .on("click", () => more.collapse("toggle"));
  more.on("show.bs.collapse hide.bs.collapse", e => button.attr("aria-expanded", e.type === "show"));
  return $("<div>").append($('<p class="small text-muted mb-2">').text(summary).append(button)).append(more);
}

// A part of an adapter card that starts collapsed; its header shows how many entries it holds.
function buildSection(title) {
  const header = $('<button type="button" class="btn btn-sm btn-light btn-block text-left" aria-expanded="false">');
  const content = $('<div class="pt-2">');
  const wrapper = $('<div class="collapse">').append(content);
  let open = false;
  let count = 0;
  const label = () => header.text(`${open ? "▾" : "▸"} ${title} (${count})`).attr("aria-expanded", open);
  header.on("click", () => wrapper.collapse("toggle"));
  // The events of collapses inside (the help text) and around (the category) bubble, so only the section's own count
  wrapper.on("show.bs.collapse hide.bs.collapse", e => {
    if (e.target === wrapper[0]) {
      open = e.type === "show";
      label();
    }
  });
  label();
  return {
    element: $('<div class="mb-2">').append(header).append(wrapper),
    content,
    setCount(value) {
      count = value;
      label();
    },
  };
}

function placeholderHint(adapter) {
  return `Available: ${adapter.variables.map(name => `{${name}}`).join(" ")}. ${adapter.keepEmptyBrackets ? "A placeholder with no value is left empty, keeping its brackets." : "A placeholder with no value is left out, with its brackets."}`;
}

function buildTitleEditor(adapter, settings) {
  const input = $('<input type="text" class="form-control">').val(settings.titleTemplate)
      .on("change", () => updateAdapterSettings(adapter, s => s.titleTemplate = input.val().trim() || adapter.defaultTitle));
  return $('<div class="form-group">')
      .append($("<label>Task title</label>"))
      .append(input)
      .append($('<small class="form-text text-muted">').text(placeholderHint(adapter)));
}

// Text custom fields: the field's name in the project and a template for its value. Projects without that field fall back to no fields.
function buildFieldsEditor(adapter) {
  const rows = $("<tbody>");
  const nameInput = $('<input type="text" class="form-control" placeholder="Field name, e.g. Year">');
  const templateInput = $('<input type="text" class="form-control" placeholder="Value, e.g. {year}">');

  const section = buildSection("Custom Fields");

  async function render() {
    rows.empty();
    const {fields} = await AdapterSettingsService.get(adapter);
    section.setCount(fields.length);
    for (const field of fields) {
      const removeButton = $('<button type="button" class="btn btn-sm btn-outline-secondary">Remove</button>').on("click", async () => {
        await updateAdapterSettings(adapter, s => s.fields = s.fields.filter(other => other.name !== field.name));
        await render();
      });
      rows.append($("<tr>")
          .append($("<td>").text(field.name))
          .append($("<td>").text(field.template))
          .append($('<td class="text-right">').append(removeButton)));
    }
  }

  const addButton = $('<button type="button" class="btn btn-outline-primary">Add</button>').on("click", async () => {
    const name = nameInput.val().trim();
    const template = templateInput.val().trim();
    if (!name || !template) {
      return;
    }
    await updateAdapterSettings(adapter, s => {
      s.fields = s.fields.filter(field => field.name !== name);
      s.fields.push({name, template});
    });
    nameInput.val("");
    templateInput.val("");
    await render();
  });

  render();
  section.content
      .append(buildHelp("Custom Fields", "Single-line text fields to fill in.",
          "Matched by the field's name in the task's project. " + placeholderHint(adapter)))
      .append($('<table class="table table-sm">').append(rows))
      .append($('<div class="input-group">').append(nameInput).append(templateInput)
          .append($('<div class="input-group-append">').append(addButton)));
  return section.element;
}

function buildAdapterOption(adapter, option, value) {
  if (!option.choices) {
    // A free text option; empty goes back to the default
    const input = $('<input type="text" class="form-control">').val(value).attr("placeholder", option.default)
        .on("change", () => updateAdapterSettings(adapter, s => s.options[option.key] = input.val().trim() || option.default));
    return $('<div class="form-group">').append($("<label>").text(option.label)).append(input);
  }
  const select = $('<select class="custom-select">');
  for (const choice of option.choices) {
    select.append(new Option(choice.label, choice.value));
  }
  select.val(value).on("change", () => updateAdapterSettings(adapter, s => s.options[option.key] = select.val()));
  return $('<div class="form-group">').append($("<label>").text(option.label)).append(select);
}

const byText = (a, b) => a.localeCompare(b, undefined, {sensitivity: "base"});

// Ignored tags as removable chips, kept sorted alphabetically; the input adds one or several (comma separated).
function buildIgnoredTagsEditor(adapter, settings) {
  const section = buildSection("Ignored Tags");
  const chips = $('<div class="d-flex flex-wrap mb-2" style="max-height: 12rem; overflow-y: auto;">');
  const input = $('<input type="text" class="form-control" placeholder="e.g. music, album">');

  function render(tags) {
    section.setCount(tags.length);
    chips.empty();
    for (const tag of tags) {
      const label = '<button type="button" class="close float-none ml-2 text-white" aria-label="Remove">&times;</button>';
      const remove = $(label).on("click", async () => {
        await updateAdapterSettings(adapter, s => s.ignoredTags = s.ignoredTags.filter(other => other !== tag));
        render(tags.filter(other => other !== tag));
      });
      chips.append($('<span class="badge badge-pill badge-secondary mr-1 mb-1 p-2 font-weight-normal">').text(tag).append(remove));
    }
  }

  async function add() {
    const added = input.val().split(",").map(tag => tag.trim()).filter(Boolean);
    if (!added.length) {
      return;
    }
    let tags;
    await updateAdapterSettings(adapter, s => {
      const known = new Set(s.ignoredTags.map(tag => tag.toLowerCase()));
      const fresh = added.filter(tag => !known.has(tag.toLowerCase()) && known.add(tag.toLowerCase()));
      s.ignoredTags = [...s.ignoredTags, ...fresh].sort(byText);
      tags = s.ignoredTags;
    });
    input.val("");
    render(tags);
  }

  input.on("keydown", event => {
    if (event.key === "Enter") {
      event.preventDefault();
      add();
    }
  });
  render([...settings.ignoredTags].sort(byText));
  section.content
      .append(buildHelp("Ignored Tags", "Page tags to skip entirely.",
          "Not case sensitive. They are neither applied nor listed under \"Tags:\" in the description."))
      .append(chips)
      .append($('<div class="input-group">').append(input)
          .append($('<div class="input-group-append">')
              .append($('<button type="button" class="btn btn-outline-primary">Add</button>').on("click", add))));
  return section.element;
}

// Your tag first, then the page texts that map to it ("; " separated, since locations like "Los Angeles, California" contain commas).
// Stored as one {text, tag} per page text; tags and texts are matched ignoring case, so a tag has one row however it is spelled.
const splitTexts = value => value.split(";").map(text => text.trim()).filter(Boolean);

// Sets the page texts for a tag (replacing its earlier ones; none removes the tag) and takes them off any other tag.
function setAliasTexts(aliases, tag, texts) {
  const lower = text => text.toLowerCase();
  const claimed = new Set(texts.map(lower));
  const kept = aliases.filter(alias => lower(alias.tag) !== lower(tag) && !claimed.has(lower(alias.text)));
  const unique = texts.filter((text, i) => texts.findIndex(other => lower(other) === lower(text)) === i);
  return [...kept, ...unique.map(text => ({text, tag}))];
}

async function buildAliasEditor(adapter) {
  const rows = $("<tbody>");
  const tagInput = $('<input type="text" class="form-control" placeholder="Your tag(s), e.g. L.A. or Indie, rock">');
  const textInput = $('<input type="text" class="form-control" placeholder="Page texts, e.g. Los Angeles, California; LA">');
  const invalid = $('<div class="alert alert-danger small d-none" role="alert">Enter your tag and at least one page text.</div>');
  const filter = $('<input type="search" class="form-control form-control-sm mb-2" placeholder="Filter aliases">')
      .on("input", () => render());

  const section = buildSection("Tag Aliases");

  // Matching is by exact text, so the order never changes behavior: list by tag A-Z and let the filter narrow a long list.
  async function render() {
    rows.empty();
    const needle = filter.val().trim().toLowerCase();
    const groups = new Map();
    for (const alias of (await AdapterSettingsService.get(adapter)).aliases) {
      const key = alias.tag.toLowerCase();
      groups.set(key, {tag: groups.get(key)?.tag ?? alias.tag, texts: [...(groups.get(key)?.texts ?? []), alias.text]});
    }
    section.setCount(groups.size);
    const shown = [...groups.values()].sort((a, b) => byText(a.tag, b.tag))
        .filter(group => !needle || `${group.tag} ${group.texts.join(" ")}`.toLowerCase().includes(needle));
    for (const group of shown) {
      const texts = $('<input type="text" class="form-control form-control-sm">').val(group.texts.sort(byText).join("; "))
          .on("change", async () => {
            await updateAdapterSettings(adapter, s => s.aliases = setAliasTexts(s.aliases, group.tag, splitTexts(texts.val())));
            await render();
          });
      const removeButton = $('<button type="button" class="btn btn-sm btn-outline-secondary">Remove</button>').on("click", async () => {
        await updateAdapterSettings(adapter, s => s.aliases = setAliasTexts(s.aliases, group.tag, []));
        await render();
      });
      rows.append($("<tr>")
          .append($("<td>").text(group.tag))
          .append($("<td>").append(texts))
          .append($('<td class="text-right">').append(removeButton)));
    }
  }

  const addButton = $('<button type="button" class="btn btn-outline-primary">Add</button>').on("click", async () => {
    const tag = tagInput.val().split(",").map(name => name.trim()).filter(Boolean).join(", ");
    const texts = splitTexts(textInput.val());
    invalid.toggleClass("d-none", !!(tag && texts.length));
    if (!tag || !texts.length) {
      return;
    }
    await updateAdapterSettings(adapter, s => {
      const existing = s.aliases.filter(alias => alias.tag.toLowerCase() === tag.toLowerCase());
      s.aliases = setAliasTexts(s.aliases, existing[0]?.tag ?? tag, [...existing.map(alias => alias.text), ...texts]);
    });
    tagInput.val("");
    textInput.val("");
    await render();
  });

  await render();
  section.content
      .append(buildHelp("Tag Aliases", "Page texts that are replaced by your tag.",
          "When a page's tag or location matches one of the page texts (not case sensitive; separate several with \";\"), " +
          "your tag is used instead; list several tags separated by \",\" to apply them all. " +
          "A multi-word page tag with no match is split into known tags " +
          "or aliases (\"psychedelic indie rock\") only if every part matches. A matching whole location line like " +
          "\"Los Angeles, California\" is used before its parts, so it never falls back to just \"California\"."))
      .append(filter)
      .append($('<div style="max-height: 20rem; overflow-y: auto;">').append($('<table class="table table-sm">').append(rows)))
      .append($('<div class="input-group mb-3">').append(tagInput).append(textInput)
          .append($('<div class="input-group-append">').append(addButton)))
      .append(invalid);
  return section.element;
}
