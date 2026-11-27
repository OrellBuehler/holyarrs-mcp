import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  buildQS,
  ok,
  err,
  pick,
  pruneUndefined,
  summarizeIn,
  id,
  READ,
} from "../holyarrs/format.js";
import type { HolyArrsClient } from "../holyarrs/client.js";

type Obj = Record<string, unknown>;

const detailedParam = z
  .boolean()
  .optional()
  .describe("Return the full server payload instead of the summary (default false)");

const kindParam = z
  .enum(["movie", "show"])
  .optional()
  .describe("Only movies or only shows (default: both, interleaved)");

const sourceOff =
  "If the instance has metadata lookups switched off, the answer is {source_off: true, note} instead.";

function clip(value: unknown, max = 200) {
  return typeof value === "string" && value.length > max ? `${value.slice(0, max - 3)}...` : value;
}

function isSourceOff(data: unknown) {
  return !data || typeof data !== "object" || (data as Obj).source_off === true;
}

function summarizeItem(it: Obj) {
  const ask = it.ask as Obj | null | undefined;
  const fresh = it.fresh as Obj | undefined;
  const streaming = it.streaming as Obj | undefined;
  return pruneUndefined({
    ...pick(it, ["tmdb_id", "kind", "name", "year", "genres", "in_library", "title_id"]),
    overview: clip(it.overview),
    ask: ask ? pick(ask, ["id", "state", "mine", "people"]) : undefined,
    fresh: fresh?.text,
    streaming: streaming?.name,
  });
}

function summarizeLibraryTitle(t: Obj) {
  return pruneUndefined({
    ...pick(t, ["id", "kind", "name", "year", "genres", "ids", "stage"]),
    overview: clip(t.overview),
  });
}

function summarizeMovie(m: Obj) {
  const ids = m.ids as Obj | undefined;
  return pruneUndefined({ tmdb_id: ids?.tmdb, ...pick(m, ["name", "year"]) });
}

function summarizePerson(p: Obj) {
  const known = Array.isArray(p.known_for) ? p.known_for : [];
  return pruneUndefined({
    ...pick(p, ["id", "name", "department", "birthday", "deathday", "birthplace"]),
    biography: clip(p.biography, 600),
    known_for: known.map((m) => summarizeMovie(m as Obj)),
  });
}

function summarizeCredit(c: Obj) {
  const ids = c.ids as Obj | undefined;
  const ask = c.ask as Obj | null | undefined;
  const titleId = c.title_id as number | undefined;
  return pruneUndefined({
    tmdb_id: ids?.tmdb,
    ...pick(c, ["name", "year", "roles", "characters", "title_id", "never_add"]),
    in_library: Boolean(titleId),
    ask: ask ? pick(ask, ["id", "state", "mine", "people"]) : undefined,
  });
}

function summarizeDetails(d: Obj) {
  const people = Array.isArray(d.people) ? d.people.slice(0, 10) : undefined;
  const streaming = Array.isArray(d.streaming) ? d.streaming : undefined;
  const similar = Array.isArray(d.similar) ? d.similar : undefined;
  const ask = d.ask as Obj | null | undefined;
  const collection = d.collection as Obj | undefined;
  const parts = Array.isArray(collection?.parts) ? (collection.parts as Obj[]) : [];
  return pruneUndefined({
    ...pick(d, [
      "tmdb_id",
      "kind",
      "name",
      "year",
      "original_title",
      "tagline",
      "genres",
      "moods",
      "runtime_minutes",
      "episode_runtime",
      "rating",
      "score",
      "votes",
      "status",
      "show_type",
      "original_language",
      "spoken_languages",
      "studios",
      "dates",
      "next_episode",
      "seasons",
      "content_notes",
      "in_library",
      "title_id",
      "never_add",
      "hidden",
      "quality",
    ]),
    overview: clip(d.overview, 800),
    people: people?.map((p) => pick(p as Obj, ["id", "name", "role", "character"])),
    streaming: streaming?.map((s) => (s as Obj).name),
    ask: ask ? pick(ask, ["id", "state", "mine", "people"]) : undefined,
    collection: collection
      ? { ...pick(collection, ["id", "name"]), parts: parts.map(summarizeItem) }
      : undefined,
    similar: similar?.map((s) => summarizeItem(s as Obj)),
  });
}

function summarizeRow(data: unknown, detailed?: boolean) {
  return summarizeIn(data, "items", summarizeItem, detailed);
}

export function registerDiscoverTools(server: McpServer, client: HolyArrsClient) {
  server.tool(
    "find_titles",
    `Search in plain words. Understands descriptions such as "space movie with a robot from 2014", "scary movies from the 90s", "movie with Tom Hanks" or "western films before 1970" (kind, years, genres, people and other words) as well as plain names. Each list holds at most 24 titles. Returns how the words were understood (query), the matching titles already in the library (id, kind, name, year, genres) and titles you could add that are not in the library yet (more: tmdb_id, kind, name, year, whether already asked for). To add one, use its tmdb_id; to inspect a library title use its id. ${sourceOff}`,
    {
      q: z
        .string()
        .min(1)
        .max(300)
        .describe("What to look for: a name or a description (cut at 300 characters)"),
      detailed: detailedParam,
    },
    READ,
    async ({ q, detailed }) => {
      try {
        const data = await client.get(`/api/v1/search${buildQS({ q })}`);
        const titles = summarizeIn(data, "titles", summarizeLibraryTitle, detailed);
        return ok(summarizeIn(titles, "more", summarizeItem, detailed));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "get_search_suggestions",
    "Get the live search dropdown for a few typed letters: up to 8 ranked suggestions from the library, TMDB (movies, shows, people) and the music suggest index, plus up to 3 word completions. Each item has a kind (movie, show, person, artist, album, song), a name, a subtitle, whether it is in the library (have), missing or already asked for, and its ids (title_id, tmdb, person_id, mbid). Needs at least 2 characters. Quicker than find_titles for resolving a name to an id.",
    {
      q: z
        .string()
        .min(2)
        .max(100)
        .describe("The letters or words typed so far (2 to 100 characters)"),
      kind: z
        .enum(["all", "movie", "show", "music", "people"])
        .optional()
        .describe("Limit suggestions to one kind (default all)"),
      detailed: detailedParam,
    },
    READ,
    async ({ q, kind, detailed }) => {
      try {
        const data = await client.get(`/api/v1/search/suggest${buildQS({ q, kind })}`);
        return ok(
          summarizeIn(
            data,
            "items",
            (i) =>
              pick(i, [
                "kind",
                "name",
                "sub",
                "state",
                "title_id",
                "tmdb",
                "person_id",
                "mbid",
                "artist_mbid",
              ]),
            detailed,
          ),
        );
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "get_title_details",
    `Get the TMDB page of a movie or show whether or not it is in the library: overview, genres, runtime, rating, score, cast and directors (first 10), seasons for shows, release dates, the services it streams on in a region, similar titles, its collection, and whether it is already in the library (in_library, title_id) or asked for (ask). Use the tmdb_id from find_titles, get_search_suggestions or the discover tools. ${sourceOff}`,
    {
      kind: z.enum(["movie", "show"]).describe("movie or show"),
      tmdb_id: id.describe("TMDB id of the movie or show"),
      region: z
        .string()
        .regex(/^[A-Za-z]{2}$/)
        .optional()
        .describe("Two-letter country code for the streaming services, such as CH (default US)"),
      detailed: detailedParam,
    },
    READ,
    async ({ kind, tmdb_id, region, detailed }) => {
      try {
        const qs = buildQS({ region: region?.toUpperCase() });
        const data = await client.get(
          `/api/v1/metadata/${encodeURIComponent(kind)}/${tmdb_id}${qs}`,
        );
        if (detailed || isSourceOff(data)) return ok(data);
        return ok(summarizeDetails(data as Obj));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "get_season_details",
    `Get the episode list of one season of a show from TMDB, in the library or not: episode number, name, overview, runtime and air day. Season 0 holds the specials. ${sourceOff}`,
    {
      tmdb_id: id.describe("TMDB id of the show"),
      season: z.number().int().min(0).max(999).describe("Season number (0 for specials)"),
      detailed: detailedParam,
    },
    READ,
    async ({ tmdb_id, season, detailed }) => {
      try {
        const data = await client.get(`/api/v1/metadata/show/${tmdb_id}/seasons/${season}`);
        return ok(
          summarizeIn(
            data,
            "episodes",
            (e) => ({
              ...pick(e, ["number", "name", "runtime", "air_day"]),
              overview: clip(e.overview),
            }),
            detailed,
          ),
        );
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "find_people",
    `Search TMDB for actors, directors and other people by name. Each match has an id (use it with get_person), name, department and the titles they are known for. Paged by TMDB. ${sourceOff}`,
    {
      q: z.string().min(1).max(200).describe("Name of the person"),
      page: z.number().int().min(1).max(500).optional().describe("Result page (default 1)"),
      detailed: detailedParam,
    },
    READ,
    async ({ q, page, detailed }) => {
      try {
        const data = await client.get(`/api/v1/people/search${buildQS({ q, page })}`);
        return ok(summarizeIn(data, "people", summarizePerson, detailed));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "get_person",
    `Get one person from TMDB with their movie filmography: biography, stats (years active, film count, average score) and one page of credits, each with the roles played, whether the movie is in the library (title_id) and whether it is already asked for. Defaults to oldest first, 24 credits a page. Use the id from find_people. ${sourceOff}`,
    {
      id: id.describe("TMDB person id (the id from find_people)"),
      role: z
        .enum(["all", "actor", "director"])
        .optional()
        .describe("Only credits as this role (default all)"),
      sort: z
        .enum(["oldest", "newest", "popular"])
        .optional()
        .describe("Order of the credits (default oldest first)"),
      page: z.number().int().min(1).max(500).optional().describe("Credits page (default 1)"),
      page_size: z
        .number()
        .int()
        .min(1)
        .max(100)
        .optional()
        .describe("Credits per page (1 to 100, default 24)"),
      detailed: detailedParam,
    },
    READ,
    async ({ id, role, sort, page, page_size, detailed }) => {
      try {
        const qs = buildQS({ role, sort, page, page_size });
        const data = await client.get(`/api/v1/people/${id}${qs}`);
        if (detailed || isSourceOff(data)) return ok(data);
        const body = data as Obj;
        return ok(
          pruneUndefined({
            person: body.person ? summarizePerson(body.person as Obj) : undefined,
            stats: body.stats,
            movies: Array.isArray(body.movies)
              ? body.movies.map((m) => summarizeCredit(m as Obj))
              : undefined,
            ...pick(body, ["page", "page_size", "total_pages", "total_results", "complete"]),
          }),
        );
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "list_watch_services",
    `List the streaming services TMDB knows in one region for movies and shows together, best known first, each with an id and name. ${sourceOff}`,
    {
      region: z
        .string()
        .regex(/^[A-Za-z]{2}$/)
        .describe("Two-letter country code, such as CH or US"),
      detailed: detailedParam,
    },
    READ,
    async ({ region, detailed }) => {
      try {
        const data = await client.get(
          `/api/v1/watch-services${buildQS({ region: region.toUpperCase() })}`,
        );
        return ok(
          summarizeIn(data, "services", (s) => pick(s, ["id", "name", "priority"]), detailed),
        );
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "get_trending",
    `Get what is trending this week or popular right now on TMDB, up to 20 movies and shows with their tmdb_id, year, genres, whether they are already in the library (in_library, title_id) and whether someone asked for them (ask). Add the ones you want with their tmdb_id. ${sourceOff}`,
    {
      row: z
        .enum(["trending", "popular"])
        .optional()
        .describe("trending: this week's trending titles (default); popular: most popular now"),
      kind: kindParam,
      detailed: detailedParam,
    },
    READ,
    async ({ row, kind, detailed }) => {
      try {
        const qs = buildQS({ row: row ?? "trending", kind });
        return ok(summarizeRow(await client.get(`/api/v1/discover${qs}`), detailed));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "get_new_releases",
    `Get new and upcoming titles from TMDB, up to 20 movies and shows with their tmdb_id, year, genres, whether they are already in the library (in_library, title_id) and whether someone asked for them (ask). best: the best new releases (out in the last 24 months, rated 7.5 or more by at least 300 people, best rated first); upcoming: coming soon (movies not out yet, shows currently on the air). ${sourceOff}`,
    {
      row: z
        .enum(["best", "upcoming"])
        .optional()
        .describe("best: best new releases (default); upcoming: coming soon"),
      kind: kindParam,
      detailed: detailedParam,
    },
    READ,
    async ({ row, kind, detailed }) => {
      try {
        const qs = buildQS({ row: row ?? "best", kind });
        return ok(summarizeRow(await client.get(`/api/v1/discover${qs}`), detailed));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "get_similar_titles",
    `Get up to 20 titles TMDB recommends because you have one library movie or show ("Because you have it"), each with its tmdb_id, year, genres and whether it is already in the library or asked for. Good for finding what to add next. Fails with 404 when the library title does not exist. ${sourceOff}`,
    {
      id: id.describe("Library title id of the movie or show (see list_titles)"),
      detailed: detailedParam,
    },
    READ,
    async ({ id, detailed }) => {
      try {
        const qs = buildQS({ row: "similar", id });
        return ok(summarizeRow(await client.get(`/api/v1/discover${qs}`), detailed));
      } catch (e) {
        return err(e);
      }
    },
  );
}
