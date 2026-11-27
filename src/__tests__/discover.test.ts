import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { z } from "zod";
import { registerDiscoverTools } from "../tools/discover.js";
import { collectTools, mockJson, mockError, stubFetch, callAt, payload } from "./helpers.js";

const { tools, schemas, annotations, descriptions } = collectTools(registerDiscoverTools);

const BASE = "http://holyarrs:6262";
const LONG = "x".repeat(500);

const ITEM = {
  tmdb_id: "603",
  kind: "movie",
  name: "The Matrix",
  year: 1999,
  poster: "https://image.example/poster.jpg",
  backdrop: "https://image.example/backdrop.jpg",
  overview: LONG,
  genres: ["Action", "Science Fiction"],
  in_library: false,
  ask: { id: 4, state: "waiting", state_label: "Waiting", mine: true, people: 2 },
  fresh: { kind: "top10", text: "Top 10 today", rank: 3 },
  trailer_key: "abcdef",
  card_art: "https://image.example/art.jpg",
};

const DETAILS = {
  tmdb_id: "1396",
  kind: "show",
  name: "Breaking Bad",
  year: 2008,
  poster: "https://image.example/p.jpg",
  overview: "A teacher turns to crime.",
  genres: ["Drama"],
  runtime_minutes: 47,
  rating: "TV-MA",
  score: 8.9,
  votes: 14000,
  status: "Ended",
  people: Array.from({ length: 14 }, (_, i) => ({
    name: `Person ${i}`,
    role: "actor",
    character: `Role ${i}`,
    profile: "https://image.example/face.jpg",
    id: String(100 + i),
  })),
  moods: ["gritty"],
  seasons: [{ number: 1, episode_count: 7, year: 2008 }],
  videos: [{ key: "yt", type: "Trailer", official: true }],
  backdrops: ["https://image.example/b1.jpg"],
  similar: [ITEM],
  streaming: [{ id: 8, name: "Netflix", logo: "l", priority: 1 }],
  in_library: true,
  title_id: 12,
  ask: null,
  never_add: false,
};

describe("discover tools", () => {
  let mockFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockFetch = stubFetch();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("every tool is read only", () => {
    expect(tools.size).toBe(10);
    for (const name of tools.keys()) {
      expect(annotations.get(name), name).toEqual({ readOnlyHint: true });
    }
  });

  it("find_titles reads the plain-words search and summarizes both lists", async () => {
    mockFetch.mockResolvedValueOnce(
      mockJson({
        query: { text: "space movie", plain: false, kind: "movie", genres: ["Science Fiction"] },
        titles: [
          {
            id: 7,
            kind: "movie",
            name: "Alien",
            year: 1979,
            overview: LONG,
            genres: ["Horror"],
            ids: { tmdb: "348" },
            stage: "released",
            people: ["Sigourney Weaver"],
            artwork: ["a"],
            size_bytes: 123,
          },
        ],
        more: [ITEM],
        note: "careful",
      }),
    );
    const body = payload(await tools.get("find_titles")!({ q: "space movie from 1979" }));
    expect(callAt(mockFetch).url).toBe(`${BASE}/api/v1/search?q=space+movie+from+1979`);
    expect(body.query.kind).toBe("movie");
    expect(body.note).toBe("careful");
    expect(body.titles[0]).toMatchObject({ id: 7, name: "Alien", ids: { tmdb: "348" } });
    expect(body.titles[0].overview.length).toBe(200);
    expect(body.titles[0].people).toBeUndefined();
    expect(body.titles[0].size_bytes).toBeUndefined();
    expect(body.more[0]).toEqual({
      tmdb_id: "603",
      kind: "movie",
      name: "The Matrix",
      year: 1999,
      genres: ["Action", "Science Fiction"],
      in_library: false,
      overview: `${"x".repeat(197)}...`,
      ask: { id: 4, state: "waiting", mine: true, people: 2 },
      fresh: "Top 10 today",
    });
  });

  it("find_titles detailed returns the raw payload and an off source passes through", async () => {
    const raw = { query: {}, titles: [{ id: 7, people: ["x"] }], more: [ITEM] };
    mockFetch.mockResolvedValueOnce(mockJson(raw));
    expect(payload(await tools.get("find_titles")!({ q: "alien", detailed: true }))).toEqual(raw);

    const off = { note: "Some rows are off on this install.", source_off: true };
    mockFetch.mockResolvedValueOnce(mockJson(off));
    expect(payload(await tools.get("find_titles")!({ q: "alien" }))).toEqual(off);
    expect(descriptions.get("find_titles")).toContain("source_off");
  });

  it("get_search_suggestions sends q and kind and drops the pictures", async () => {
    mockFetch.mockResolvedValueOnce(
      mockJson({
        q: "mat",
        completions: ["matrix"],
        items: [
          {
            kind: "movie",
            name: "The Matrix",
            sub: "1999",
            art: "https://image.example/a.jpg",
            state: "missing",
            tmdb: "603",
          },
        ],
      }),
    );
    const body = payload(await tools.get("get_search_suggestions")!({ q: "mat", kind: "movie" }));
    expect(callAt(mockFetch).url).toBe(`${BASE}/api/v1/search/suggest?q=mat&kind=movie`);
    expect(body.completions).toEqual(["matrix"]);
    expect(body.items[0]).toEqual({
      kind: "movie",
      name: "The Matrix",
      sub: "1999",
      state: "missing",
      tmdb: "603",
    });
  });

  it("get_search_suggestions validates the query and kind", () => {
    const schema = z.object(schemas.get("get_search_suggestions") as z.ZodRawShape);
    expect(schema.safeParse({ q: "ma", kind: "people" }).success).toBe(true);
    expect(schema.safeParse({ q: "m" }).success).toBe(false);
    expect(schema.safeParse({ q: "x".repeat(101) }).success).toBe(false);
    expect(schema.safeParse({ q: "ma", kind: "tv" }).success).toBe(false);
  });

  it("get_title_details builds the path and uppercases the region", async () => {
    mockFetch.mockResolvedValueOnce(mockJson(DETAILS));
    await tools.get("get_title_details")!({ kind: "show", tmdb_id: 1396, region: "ch" });
    expect(callAt(mockFetch).url).toBe(`${BASE}/api/v1/metadata/show/1396?region=CH`);

    mockFetch.mockResolvedValueOnce(mockJson(DETAILS));
    await tools.get("get_title_details")!({ kind: "movie", tmdb_id: 603 });
    expect(callAt(mockFetch, 1).url).toBe(`${BASE}/api/v1/metadata/movie/603`);
  });

  it("get_title_details summarizes the page", async () => {
    mockFetch.mockResolvedValueOnce(mockJson(DETAILS));
    const body = payload(await tools.get("get_title_details")!({ kind: "show", tmdb_id: 1396 }));
    expect(body).toMatchObject({
      tmdb_id: "1396",
      name: "Breaking Bad",
      status: "Ended",
      in_library: true,
      title_id: 12,
      seasons: [{ number: 1, episode_count: 7, year: 2008 }],
      streaming: ["Netflix"],
    });
    expect(body.people).toHaveLength(10);
    expect(body.people[0]).toEqual({
      id: "100",
      name: "Person 0",
      role: "actor",
      character: "Role 0",
    });
    expect(body.similar[0].name).toBe("The Matrix");
    expect(body.similar[0].poster).toBeUndefined();
    expect(body.videos).toBeUndefined();
    expect(body.backdrops).toBeUndefined();
    expect(body.poster).toBeUndefined();
  });

  it("get_title_details summarizes a collection and keeps an open ask", async () => {
    mockFetch.mockResolvedValueOnce(
      mockJson({
        ...DETAILS,
        kind: "movie",
        collection: { id: "2344", name: "The Matrix Collection", parts: [ITEM, ITEM] },
        ask: { id: 4, state: "waiting", state_label: "Waiting", mine: true, people: 1 },
      }),
    );
    const body = payload(await tools.get("get_title_details")!({ kind: "movie", tmdb_id: 603 }));
    expect(body.collection.name).toBe("The Matrix Collection");
    expect(body.collection.parts).toHaveLength(2);
    expect(body.collection.parts[0].tmdb_id).toBe("603");
    expect(body.ask).toEqual({ id: 4, state: "waiting", mine: true, people: 1 });
  });

  it("get_title_details detailed and off-source answers pass through", async () => {
    mockFetch.mockResolvedValueOnce(mockJson(DETAILS));
    const raw = payload(
      await tools.get("get_title_details")!({ kind: "show", tmdb_id: 1396, detailed: true }),
    );
    expect(raw.videos).toHaveLength(1);

    const off = { note: "Some rows are off on this install.", source_off: true };
    mockFetch.mockResolvedValueOnce(mockJson(off));
    expect(payload(await tools.get("get_title_details")!({ kind: "movie", tmdb_id: 603 }))).toEqual(
      off,
    );
  });

  it("get_title_details only accepts movie or show and a positive TMDB id", () => {
    const schema = z.object(schemas.get("get_title_details") as z.ZodRawShape);
    expect(schema.safeParse({ kind: "show", tmdb_id: 1 }).success).toBe(true);
    for (const kind of ["tv", "../metadata", "movie/1", "", "anime"]) {
      expect(schema.safeParse({ kind, tmdb_id: 1 }).success, kind).toBe(false);
    }
    for (const tmdb_id of [0, -1, 1.5, "603", "../1"]) {
      expect(schema.safeParse({ kind: "movie", tmdb_id }).success, String(tmdb_id)).toBe(false);
    }
    expect(schema.safeParse({ kind: "movie", tmdb_id: 1, region: "CHE" }).success).toBe(false);
  });

  it("get_title_details surfaces a lookup error", async () => {
    mockFetch.mockResolvedValueOnce(mockError(404, '{"error":"not found"}'));
    const res = await tools.get("get_title_details")!({ kind: "movie", tmdb_id: 1 });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("404");
  });

  it("get_season_details reads one season and trims the episodes", async () => {
    mockFetch.mockResolvedValueOnce(
      mockJson({
        tmdb_id: "1396",
        season: 1,
        episodes: [
          {
            number: 1,
            name: "Pilot",
            overview: LONG,
            runtime: 58,
            still: "https://image.example/s.jpg",
            air_day: "2008-01-20",
          },
        ],
      }),
    );
    const body = payload(await tools.get("get_season_details")!({ tmdb_id: 1396, season: 1 }));
    expect(callAt(mockFetch).url).toBe(`${BASE}/api/v1/metadata/show/1396/seasons/1`);
    expect(body.season).toBe(1);
    expect(body.episodes[0]).toMatchObject({ number: 1, name: "Pilot", runtime: 58 });
    expect(body.episodes[0].overview.length).toBe(200);
    expect(body.episodes[0].still).toBeUndefined();

    mockFetch.mockResolvedValueOnce(mockJson({ tmdb_id: "1396", season: 0, episodes: [] }));
    await tools.get("get_season_details")!({ tmdb_id: 1396, season: 0 });
    expect(callAt(mockFetch, 1).url).toBe(`${BASE}/api/v1/metadata/show/1396/seasons/0`);
  });

  it("get_season_details validates the season number", () => {
    const schema = z.object(schemas.get("get_season_details") as z.ZodRawShape);
    expect(schema.safeParse({ tmdb_id: 1, season: 999 }).success).toBe(true);
    for (const season of [-1, 1000, 1.5, "1", "../2"]) {
      expect(schema.safeParse({ tmdb_id: 1, season }).success, String(season)).toBe(false);
    }
  });

  it("find_people searches by name and trims people to what identifies them", async () => {
    mockFetch.mockResolvedValueOnce(
      mockJson({
        people: [
          {
            id: "6384",
            name: "Keanu Reeves",
            department: "Acting",
            biography: LONG + LONG,
            profile: "https://image.example/k.jpg",
            known_for: [
              { name: "The Matrix", year: 1999, ids: { tmdb: "603" }, poster: "p", overview: "o" },
            ],
          },
        ],
        page: 1,
        total_pages: 2,
        total_results: 30,
        attribution: "TMDB",
      }),
    );
    const body = payload(await tools.get("find_people")!({ q: "keanu reeves", page: 2 }));
    expect(callAt(mockFetch).url).toBe(`${BASE}/api/v1/people/search?q=keanu+reeves&page=2`);
    expect(body.total_pages).toBe(2);
    const { biography, ...person } = body.people[0];
    expect(biography).toHaveLength(600);
    expect(biography.endsWith("...")).toBe(true);
    expect(person).toEqual({
      id: "6384",
      name: "Keanu Reeves",
      department: "Acting",
      known_for: [{ tmdb_id: "603", name: "The Matrix", year: 1999 }],
    });
  });

  it("find_people detailed keeps the pictures", async () => {
    mockFetch.mockResolvedValueOnce(
      mockJson({ people: [{ id: "1", name: "A", profile: "p", known_for: [] }] }),
    );
    const body = payload(await tools.get("find_people")!({ q: "a", detailed: true }));
    expect(callAt(mockFetch).url).toBe(`${BASE}/api/v1/people/search?q=a`);
    expect(body.people[0].profile).toBe("p");
  });

  it("get_person sends the filters and summarizes the filmography", async () => {
    mockFetch.mockResolvedValueOnce(
      mockJson({
        person: {
          id: "6384",
          name: "Keanu Reeves",
          department: "Acting",
          biography: "Canadian",
          known_for: [],
        },
        movies: [
          {
            name: "The Matrix",
            year: 1999,
            ids: { tmdb: "603", imdb: "tt0133093" },
            overview: LONG,
            poster: "p",
            roles: ["actor"],
            characters: ["Neo"],
            popularity: 90,
            title_id: 12,
            never_add: false,
            ask: null,
          },
          {
            name: "Speed",
            year: 1994,
            ids: { tmdb: "1637" },
            roles: ["actor"],
            characters: ["Jack"],
            never_add: false,
            ask: { id: 9, state: "waiting", mine: false, people: 1 },
          },
        ],
        page: 2,
        page_size: 2,
        total_pages: 5,
        total_results: 10,
        complete: true,
        library: [{ name: "The Matrix" }],
        known_for: [{ name: "The Matrix" }],
        often_with: [],
        stats: { films: 10, active: true },
        attribution: "TMDB",
      }),
    );
    const body = payload(
      await tools.get("get_person")!({
        id: 6384,
        role: "actor",
        sort: "newest",
        page: 2,
        page_size: 2,
      }),
    );
    expect(callAt(mockFetch).url).toBe(
      `${BASE}/api/v1/people/6384?role=actor&sort=newest&page=2&page_size=2`,
    );
    expect(body.person).toMatchObject({ id: "6384", name: "Keanu Reeves", department: "Acting" });
    expect(body.stats).toEqual({ films: 10, active: true });
    expect(body.total_results).toBe(10);
    expect(body.library).toBeUndefined();
    expect(body.movies[0]).toEqual({
      tmdb_id: "603",
      name: "The Matrix",
      year: 1999,
      roles: ["actor"],
      characters: ["Neo"],
      title_id: 12,
      never_add: false,
      in_library: true,
    });
    expect(body.movies[1]).toMatchObject({
      tmdb_id: "1637",
      in_library: false,
      ask: { id: 9, state: "waiting" },
    });
  });

  it("get_person detailed and off-source answers pass through", async () => {
    const raw = { person: { id: "1" }, movies: [], library: [{ name: "x" }] };
    mockFetch.mockResolvedValueOnce(mockJson(raw));
    expect(payload(await tools.get("get_person")!({ id: 1, detailed: true }))).toEqual(raw);
    expect(callAt(mockFetch).url).toBe(`${BASE}/api/v1/people/1`);

    const off = { note: "Some rows are off on this install.", source_off: true };
    mockFetch.mockResolvedValueOnce(mockJson(off));
    expect(payload(await tools.get("get_person")!({ id: 1 }))).toEqual(off);
  });

  it("get_person validates paging, role and sort", () => {
    const schema = z.object(schemas.get("get_person") as z.ZodRawShape);
    expect(
      schema.safeParse({ id: 1, role: "director", sort: "popular", page_size: 100 }).success,
    ).toBe(true);
    for (const bad of [
      { id: "../1" },
      { id: 0 },
      { id: 1, role: "writer" },
      { id: 1, sort: "random" },
      { id: 1, page_size: 101 },
      { id: 1, page: 501 },
    ]) {
      expect(schema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });

  it("list_watch_services needs a region and returns id and name", async () => {
    mockFetch.mockResolvedValueOnce(
      mockJson({
        region: "CH",
        services: [{ id: 8, name: "Netflix", logo: "https://image.example/n.png", priority: 1 }],
      }),
    );
    const body = payload(await tools.get("list_watch_services")!({ region: "ch" }));
    expect(callAt(mockFetch).url).toBe(`${BASE}/api/v1/watch-services?region=CH`);
    expect(body).toEqual({ region: "CH", services: [{ id: 8, name: "Netflix", priority: 1 }] });

    const schema = z.object(schemas.get("list_watch_services") as z.ZodRawShape);
    expect(schema.safeParse({}).success).toBe(false);
    expect(schema.safeParse({ region: "CHE" }).success).toBe(false);
    expect(schema.safeParse({ region: "C1" }).success).toBe(false);
  });

  it("get_trending asks the trending row by default and can ask for popular shows", async () => {
    mockFetch.mockResolvedValueOnce(
      mockJson({ row: "trending", title: "Trending this week", items: [ITEM] }),
    );
    const body = payload(await tools.get("get_trending")!({}));
    expect(callAt(mockFetch).url).toBe(`${BASE}/api/v1/discover?row=trending`);
    expect(body.title).toBe("Trending this week");
    expect(body.items[0].tmdb_id).toBe("603");
    expect(body.items[0].poster).toBeUndefined();
    expect(body.items[0].trailer_key).toBeUndefined();

    mockFetch.mockResolvedValueOnce(mockJson({ row: "popular", title: "Popular", items: [] }));
    await tools.get("get_trending")!({ row: "popular", kind: "show" });
    expect(callAt(mockFetch, 1).url).toBe(`${BASE}/api/v1/discover?row=popular&kind=show`);
  });

  it("get_new_releases asks the best row by default and can ask for upcoming", async () => {
    mockFetch.mockResolvedValueOnce(
      mockJson({ row: "best", title: "Best new releases", items: [ITEM] }),
    );
    await tools.get("get_new_releases")!({ detailed: true });
    expect(callAt(mockFetch).url).toBe(`${BASE}/api/v1/discover?row=best`);

    mockFetch.mockResolvedValueOnce(mockJson({ row: "upcoming", title: "Coming soon", items: [] }));
    await tools.get("get_new_releases")!({ row: "upcoming", kind: "movie" });
    expect(callAt(mockFetch, 1).url).toBe(`${BASE}/api/v1/discover?row=upcoming&kind=movie`);
  });

  it("the discover rows only accept the rows their tool covers", () => {
    const trending = z.object(schemas.get("get_trending") as z.ZodRawShape);
    const fresh = z.object(schemas.get("get_new_releases") as z.ZodRawShape);
    expect(trending.safeParse({ row: "best" }).success).toBe(false);
    expect(trending.safeParse({ row: "services" }).success).toBe(false);
    expect(fresh.safeParse({ row: "trending" }).success).toBe(false);
    expect(fresh.safeParse({ row: "upcoming" }).success).toBe(true);
    expect(trending.safeParse({ kind: "music" }).success).toBe(false);
  });

  it("get_similar_titles asks the similar row for a library title", async () => {
    mockFetch.mockResolvedValueOnce(
      mockJson({ row: "similar", title: "Because you have it", items: [ITEM] }),
    );
    const body = payload(await tools.get("get_similar_titles")!({ id: 12 }));
    expect(callAt(mockFetch).url).toBe(`${BASE}/api/v1/discover?row=similar&id=12`);
    expect(body.items[0].name).toBe("The Matrix");

    mockFetch.mockResolvedValueOnce(mockError(404, '{"error":"no such Title"}'));
    const res = await tools.get("get_similar_titles")!({ id: 99 });
    expect(res.isError).toBe(true);
  });

  it("an off metadata source passes through the row tools untouched", async () => {
    const off = { note: "Some rows are off on this install.", source_off: true };
    for (const [name, args] of [
      ["get_trending", {}],
      ["get_new_releases", {}],
      ["get_similar_titles", { id: 1 }],
      ["find_people", { q: "keanu" }],
      ["list_watch_services", { region: "CH" }],
      ["get_season_details", { tmdb_id: 1, season: 1 }],
    ] as const) {
      mockFetch.mockResolvedValueOnce(mockJson(off));
      expect(payload(await tools.get(name)!(args)), name).toEqual(off);
    }
  });

  it("path ids reject anything but positive integers", () => {
    for (const name of ["get_person", "get_similar_titles"]) {
      const schema = z.object(schemas.get(name) as z.ZodRawShape).pick({ id: true });
      for (const bad of ["../1", "1/2", 0, -1, 1.5]) {
        expect(schema.safeParse({ id: bad }).success, name).toBe(false);
      }
    }
  });
});
