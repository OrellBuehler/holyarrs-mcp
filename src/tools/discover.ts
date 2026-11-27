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

const detailedParam = z.boolean().optional().describe("Raw payload");

const kindParam = z.enum(["movie", "show"]).optional().describe("Only this kind (default both)");

const sourceOff = "Answers {source_off: true} if metadata lookups are off.";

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

function summarizeRow(data: unknown) {
  return summarizeIn(data, "items", summarizeItem);
}

export function registerDiscoverTools(server: McpServer, client: HolyArrsClient) {
  server.tool(
    "find_titles",
    `Search by name or plain-word description ("scary movies from the 90s", "movie with Tom Hanks"). Returns library titles (id) and addable ones (more, with tmdb_id).`,
    {
      q: z.string().min(1).max(300).describe("Name or description"),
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
    "Live search dropdown for typed letters: up to 8 ranked suggestions from the library, TMDB and the music index, with kind, state and ids. Quicker than find_titles for resolving a name to an id.",
    {
      q: z.string().min(2).max(100).describe("Letters typed so far"),
      kind: z
        .enum(["all", "movie", "show", "music", "people"])
        .optional()
        .describe("One kind only (default all)"),
    },
    READ,
    async ({ q, kind }) => {
      try {
        const data = await client.get(`/api/v1/search/suggest${buildQS({ q, kind })}`);
        return ok(
          summarizeIn(data, "items", (i) =>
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
          ),
        );
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "get_title_details",
    `Get the TMDB page of a movie or show, in the library or not: overview, genres, rating, cast, seasons, release dates, streaming in a region, similar titles, and library (title_id) and ask state. tmdb_id comes from find_titles or the discover tools. ${sourceOff}`,
    {
      kind: z.enum(["movie", "show"]).describe("Title kind"),
      tmdb_id: id.describe("TMDB id"),
      region: z
        .string()
        .regex(/^[A-Za-z]{2}$/)
        .optional()
        .describe("Country code, such as CH (default US)"),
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
    `Get one season's episode list from TMDB, in the library or not. Season 0 is specials.`,
    {
      tmdb_id: id.describe("TMDB show id"),
      season: z.number().int().min(0).max(999).describe("Season number"),
    },
    READ,
    async ({ tmdb_id, season }) => {
      try {
        const data = await client.get(`/api/v1/metadata/show/${tmdb_id}/seasons/${season}`);
        return ok(
          summarizeIn(data, "episodes", (e) => ({
            ...pick(e, ["number", "name", "runtime", "air_day"]),
            overview: clip(e.overview),
          })),
        );
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "find_people",
    `Search TMDB for actors, directors and other people by name; the id goes to get_person.`,
    {
      q: z.string().min(1).max(200).describe("Person name"),
      page: z.number().int().min(1).max(500).optional().describe("Result page"),
    },
    READ,
    async ({ q, page }) => {
      try {
        const data = await client.get(`/api/v1/people/search${buildQS({ q, page })}`);
        return ok(summarizeIn(data, "people", summarizePerson));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "get_person",
    `Get one person from TMDB: biography, stats and one page of movie credits (roles, in_library with title_id, ask), oldest first, 24 a page.`,
    {
      id: id.describe("TMDB person id from find_people"),
      role: z.enum(["all", "actor", "director"]).optional().describe("Credit role (default all)"),
      sort: z
        .enum(["oldest", "newest", "popular"])
        .optional()
        .describe("Credit order (default oldest)"),
      page: z.number().int().min(1).max(500).optional().describe("Credits page"),
      detailed: detailedParam,
    },
    READ,
    async ({ id, role, sort, page, detailed }) => {
      try {
        const qs = buildQS({ role, sort, page });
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
    `List the streaming services TMDB knows in a region, best known first.`,
    {
      region: z
        .string()
        .regex(/^[A-Za-z]{2}$/)
        .describe("Country code, such as CH"),
    },
    READ,
    async ({ region }) => {
      try {
        const data = await client.get(
          `/api/v1/watch-services${buildQS({ region: region.toUpperCase() })}`,
        );
        return ok(summarizeIn(data, "services", (s) => pick(s, ["id", "name", "priority"])));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "get_trending",
    `Get up to 20 movies and shows trending this week or popular now on TMDB, with tmdb_id, in_library/title_id and ask state.`,
    {
      row: z.enum(["trending", "popular"]).optional().describe("Default trending"),
      kind: kindParam,
    },
    READ,
    async ({ row, kind }) => {
      try {
        const qs = buildQS({ row: row ?? "trending", kind });
        return ok(summarizeRow(await client.get(`/api/v1/discover${qs}`)));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "get_new_releases",
    `Get up to 20 new or upcoming movies and shows from TMDB, with tmdb_id, in_library and ask state. best: out in the last 24 months, rated 7.5+ by 300+ people; upcoming: not out yet or on the air.`,
    {
      row: z.enum(["best", "upcoming"]).optional().describe("Default best"),
      kind: kindParam,
    },
    READ,
    async ({ row, kind }) => {
      try {
        const qs = buildQS({ row: row ?? "best", kind });
        return ok(summarizeRow(await client.get(`/api/v1/discover${qs}`)));
      } catch (e) {
        return err(e);
      }
    },
  );

  server.tool(
    "get_similar_titles",
    `Get up to 20 titles TMDB recommends because you have one library movie or show, with tmdb_id and in_library/ask state. 404 when the library title does not exist.`,
    {
      id: id.describe("Library title id (see list_titles)"),
    },
    READ,
    async ({ id }) => {
      try {
        const qs = buildQS({ row: "similar", id });
        return ok(summarizeRow(await client.get(`/api/v1/discover${qs}`)));
      } catch (e) {
        return err(e);
      }
    },
  );
}
