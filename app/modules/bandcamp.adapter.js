import {US_STATE_ABBREVIATIONS} from "./us.states.js";

// Bandcamp adapter: extract() runs in the page and returns plain data; enrich() turns it into Quire task fields in the background.

const URGENT_PRIORITY = 2;
const URGENT_UNDER_SECONDS = 10 * 60;

// Injected into the page with chrome.scripting, so it must stay self-contained (no references outside this function).
function extractBandcampData() {
  const element = document.querySelector("[data-tralbum]");
  if (!element) {
    return null;
  }
  const tralbum = JSON.parse(element.getAttribute("data-tralbum"));
  return {
    itemType: tralbum.item_type,
    artist: tralbum.artist ?? null,
    // On a track page this is the track's name
    album: tralbum.current?.title ?? null,
    releaseDate: tralbum.current?.release_date ?? tralbum.album_release_date ?? null,
    durations: (tralbum.trackinfo ?? []).map(track => track.duration),
    // Bandcamp lists the artist's location as the last tag
    tags: Array.from(document.querySelectorAll(".tralbum-tags a.tag"), tag => tag.textContent.replace(/[​-‏⁠﻿]/g, "").trim()),
    location: document.querySelector(".location")?.textContent.trim() ?? null,
  };
}

// Due = release date. Once released, Estimate (`etc`, seconds) = total length and Urgent if under 10 minutes. A future release date
// gets the due date only: pre-orders can list durations that aren't real. Tracks with no duration (0, e.g. not streamable on the
// album) are left out of the sum; with none at all there is no estimate.
function enrichBandcampData(data, options, now = new Date()) {
  const fields = {};
  const release = data.releaseDate ? new Date(data.releaseDate) : null;
  if (release && !isNaN(release)) {
    fields.due = release.toISOString().slice(0, 10);
    if (release > now) {
      return fields;
    }
  }
  const known = data.durations.filter(duration => duration > 0);
  if (known.length > 0) {
    fields.etc = Math.round(known.reduce((total, duration) => total + duration, 0));
    if (fields.etc < URGENT_UNDER_SECONDS) {
      fields.priority = URGENT_PRIORITY;
    }
  }
  return fields;
}

// The page's tags in order, minus the trailing location tag, plus location candidates, best first: the whole "City, Region" line
// (for aliases), then its parts, then the state abbreviation.
function bandcampTagCandidates(data) {
  const parts = (data.location ?? "").split(",").map(part => part.trim()).filter(Boolean);
  // Some pages show tags as hashtags ("#noise")
  const tags = data.tags.map(tag => tag.trim().replace(/^#+/, "").trim()).filter(Boolean);
  const last = tags[tags.length - 1];
  if (last && parts.some(part => part.toLowerCase() === last.toLowerCase())) {
    tags.pop();
  }
  // "City, State", or just "State"
  const stateName = (parts.length > 1 ? parts[1] : parts[0])?.toLowerCase();
  const stateAbbreviation = Object.hasOwn(US_STATE_ABBREVIATIONS, stateName) ? US_STATE_ABBREVIATIONS[stateName] : null;
  const location = [...(parts.length > 1 ? [data.location] : []), ...parts, ...(stateAbbreviation ? [stateAbbreviation] : [])];
  return {location, tags};
}

// Values for the title and custom field templates.
function bandcampValues(data) {
  const release = data.releaseDate ? new Date(data.releaseDate) : null;
  return {artist: data.artist, album: data.album, year: release && !isNaN(release) ? release.getUTCFullYear() : null};
}

// Referral and campaign tracking only; anything else in the query is left alone in case a page needs it.
function cleanBandcampUrl(url) {
  try {
    const parsed = new URL(url);
    for (const key of [...parsed.searchParams.keys()]) {
      if (key === "ref" || key.startsWith("utm_")) {
        parsed.searchParams.delete(key);
      }
    }
    return parsed.href;
  } catch (e) {
    return url;
  }
}

export const BandcampAdapter = {
  id: "bandcamp",
  category: "Music",
  name: "Bandcamp",
  hosts: ["bandcamp.com"],
  itemPath: /^\/(album|track)\//,  // the Add Links dialog ignores this site's other links (merch, help, ...), and only these pages enrich
  matchesPage: url => BandcampAdapter.itemPath.test(new URL(url).pathname),
  cleanUrl: cleanBandcampUrl,
  extract: extractBandcampData,
  enrich: enrichBandcampData,
  values: bandcampValues,
  variables: ["title", "artist", "album", "year"],
  defaultTitle: "{artist} - {album}",
  defaultIgnoredTags: ["bandcamp", "music"],
  tagCandidates: bandcampTagCandidates,
};
