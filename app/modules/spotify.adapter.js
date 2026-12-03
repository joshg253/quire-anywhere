// Spotify adapter: album and playlist pages (/album/<id>, /playlist/<id>) in the web player. The page has no usable meta tags, so
// extract() reads the header text, which looks like "Album\n<name>\n<artist>\n•\n<artist>\n•\n2016\n•\n18 songs\n, \n1 hr 36 min".
// A playlist has no artist or year (the playlistArtist setting stands in); its length follows "<n> songs" the same way.

// Injected into the page with chrome.scripting, so it must stay self-contained (no references outside this function).
function extractSpotifyData() {
  const lines = (document.querySelector("main")?.innerText ?? "").split("\n").map(line => line.trim()).filter(Boolean);
  const isPlaylist = location.pathname.startsWith("/playlist/");
  const dot = lines.indexOf("•");
  if (lines.length < 2 || (!isPlaylist && dot < 2)) {
    return null;
  }
  // First line: the type (Album, Single, EP, Playlist), then the name. On albums the artists follow, up to the dot before the year (without a year,
  // up to the song count). Several artists are separated by dots or commas of their own.
  const songs = lines.findIndex((line, i) => i > 1 && /^\d[\d,]* songs?\b/.test(line));  // the header ends here
  const yearLine = lines.findIndex((line, i) => i > 2 && (songs < 0 || i < songs) && lines[i - 1] === "•" && /^(19|20)\d\d$/.test(line));
  const artistsEnd = yearLine > 0 ? yearLine - 1 : songs > 0 ? songs : dot;
  const artists = isPlaylist ? [] : [...new Set(lines.slice(2, artistsEnd).filter(line => line !== "•" && line !== ","))];
  // The total length follows "<n> songs", e.g. "18 songs , 1 hr 36 min" ("about 1 hr 45 min" on playlists)
  const length = lines.slice(0, 30).join(" ").match(/\d[\d,]* songs?\W+(?:about\s+)?((?:\d+ (?:hr|min|sec)\s*)+)/)?.[1] ?? "";
  const hours = length.match(/(\d+) hr/)?.[1];
  const minutes = length.match(/(\d+) min/)?.[1];
  const seconds = length.match(/(\d+) sec/)?.[1];
  // The full release date ("October 28, 2016") is only printed under an album's tracklist, before the copyright lines
  const fullDate = isPlaylist ? null : lines.map(line => line.match(/^([A-Z][a-z]+) (\d{1,2}), (\d{4})$/)).find(Boolean);
  const month = fullDate ? new Date(`${fullDate[1]} 1, 2000 UTC`).getUTCMonth() : NaN;
  return {
    name: lines[1],
    isPlaylist,
    artist: artists.join(", ") || null,
    year: isPlaylist || yearLine < 0 ? null : Number(lines[yearLine]),
    releaseDate: isNaN(month) ? null : new Date(Date.UTC(Number(fullDate[3]), month, Number(fullDate[2]))).toISOString().slice(0, 10),
    hours: hours ? Number(hours) : 0,
    minutes: minutes ? Number(minutes) : 0,
    seconds: seconds ? Number(seconds) : 0,
  };
}

// The total length the way Spotify shows track times: "1:36" for 1 hr 36 min, "42:10" for 42 min 10 sec
function formatDuration({hours, minutes, seconds}) {
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}`;
  }
  return minutes > 0 || seconds > 0 ? `${minutes}:${String(seconds).padStart(2, "0")}` : null;
}

// Due = release date (when the page shows it). Once released, Estimate (`etc`, seconds) = the total length. A future release date gets
// the due date only, as for Bandcamp: pre-release lengths can be incomplete.
function enrichSpotifyData(data, options, now = new Date()) {
  const fields = {};
  if (data.releaseDate) {
    fields.due = data.releaseDate;
    if (new Date(data.releaseDate) > now) {
      return fields;
    }
  }
  const seconds = data.hours * 3600 + data.minutes * 60 + data.seconds;
  if (seconds > 0) {
    fields.etc = seconds;
  }
  return fields;
}

// Values for the title and custom field templates; a playlist's "artist" is the playlistArtist setting.
function spotifyValues(data, options) {
  const artist = data.isPlaylist ? options.playlistArtist : data.artist;
  return {name: data.name, album: data.name, artist, year: data.year, duration: formatDuration(data)};
}

// Spotify content pages don't need a query, and share links add tracking (si, autoplay_ok, utm_*, context, nd), so all of it goes.
function cleanSpotifyUrl(url) {
  try {
    const parsed = new URL(url);
    parsed.search = "";
    return parsed.href;
  } catch (e) {
    return url;
  }
}

export const SpotifyAdapter = {
  id: "spotify",
  category: "Music",
  name: "Spotify",
  hosts: ["open.spotify.com"],
  cleanUrl: cleanSpotifyUrl,
  matchesPage(url) {
    try {
      return /^\/(album|playlist)\/\w+/.test(new URL(url).pathname);
    } catch (e) {
      return false;
    }
  },
  options: [{key: "playlistArtist", label: "Artist for playlists", default: "Playlist"}],
  extract: extractSpotifyData,
  values: spotifyValues,
  variables: ["title", "name", "album", "artist", "year", "duration"],
  defaultTitle: "{duration} {artist} – {name} [{year}]",
  enrich: enrichSpotifyData,
};
