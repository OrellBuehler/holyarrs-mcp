import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { z } from "zod";
import { registerTitleTools } from "../tools/titles.js";
import { collectTools, mockJson, mockError, stubFetch, callAt, payload } from "./helpers.js";

const { tools, schemas, descriptions, annotations } = collectTools(registerTitleTools);

const BASE = "http://holyarrs:6262/api/v1";

const MOVIE = {
  id: 1,
  kind: "movie",
  name: "Dune: Part Two",
  year: 2024,
  overview: "Paul Atreides unites with the Fremen.",
  ids: { tmdb: "693134", imdb: "tt15239678" },
  keep_up_to_date: true,
  why_added: "by_hand",
  release_gate: "released",
  gate_delay_days: 0,
  gate_driver: "digital",
  stage: "released",
  gate_open: true,
  gate_reason: "Released",
  library_folder_id: 1,
  folder_path: "/media/movies",
  pick_rules_id: 2,
  pick_rules_name: "HD",
  artwork: ["/api/v1/artwork/abc.jpg"],
  genres: ["Science Fiction"],
  people: ["Timothée Chalamet"],
  tags: ["4k-box"],
  added_at: "2026-05-01T10:00:00Z",
  size_bytes: 12000000000,
  versions: [
    {
      id: 10,
      label: "Main",
      main: true,
      keep_up_to_date: true,
      library_folder_id: 1,
      folder_path: "/media/movies/Dune Part Two (2024)",
      pick_rules_id: 2,
      pick_rules_name: "HD",
    },
    {
      id: 11,
      label: "4K",
      main: false,
      keep_up_to_date: true,
      library_folder_id: 1,
      pick_rules_id: 3,
      pick_rules_name: "4K",
    },
  ],
  slots: [
    {
      id: 100,
      version: "Main",
      version_id: 10,
      state: "in_library",
      state_label: "In library",
      file: { ID: 7, RelativePath: "Dune.mkv", Size: 12000000000 },
    },
    { id: 101, version: "4K", version_id: 11, state: "wanted", state_label: "Missing" },
  ],
  asks: [],
};

const SHOW = {
  id: 2,
  kind: "show",
  name: "Severance",
  year: 2022,
  ids: { tmdb: "95396", tvdb: "371980" },
  keep_up_to_date: true,
  stage: "released",
  gate_open: true,
  gate_reason: "",
  pick_rules_id: 2,
  pick_rules_name: "HD",
  library_folder_id: 4,
  folder_path: "/media/shows",
  tags: [],
  size_bytes: 0,
  artwork: [],
  versions: [{ id: 20, label: "Main", main: true, keep_up_to_date: true, pick_rules_name: "HD" }],
  slots: [],
  show: {
    details_source: "tmdb",
    episode_order: "aired",
    season_choice: "all",
    new_seasons: "all",
    pack_window: 0,
    status: "running",
    network: "Apple TV+",
    seasons: [{ number: 1, episodes: 9, in_library: 9, keep_up_to_date: true }],
    episodes: 19,
    missing: 3,
    not_out_yet: 7,
    in_library: 9,
    better_wanted: 0,
    downloading: 0,
    failed: 0,
    season_count: 2,
    episode_group: null,
  },
};

const ARTIST = {
  id: 3,
  kind: "artist",
  name: "Boards of Canada",
  ids: { mbid: "69158f97-4c07-4c4e-baf8-4e4ab1ed666e" },
  keep_up_to_date: true,
  stage: "",
  gate_open: false,
  gate_reason: "",
  library_folder_id: 6,
  folder_path: "/media/music",
  tags: [],
  versions: [{ id: 30, label: "Main", main: true }],
  slots: [],
  artist: {
    mbid: "69158f97-4c07-4c4e-baf8-4e4ab1ed666e",
    album_choice: "all",
    album_types: ["album", "ep"],
    secondary_types: ["studio"],
    release_statuses: ["official"],
    new_albums: "new",
    albums: 14,
    included: 6,
    tracks: 80,
    in_library: 40,
    missing: 40,
    not_out_yet: 0,
    better_wanted: 0,
    status: "running",
    bio: "Scottish duo",
  },
};

describe("title tools", () => {
  let mockFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockFetch = stubFetch();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("list_titles summarizes movies, shows and artists", async () => {
    mockFetch.mockResolvedValueOnce(mockJson({ titles: [MOVIE, SHOW, ARTIST] }));
    const res = await tools.get("list_titles")!({});
    const call = callAt(mockFetch);
    expect(call.url).toBe(`${BASE}/titles`);
    expect(call.method).toBe("GET");
    const body = payload(res);
    expect(body.count).toBe(3);
    const [movie, show, artist] = body.titles;
    expect(movie).toMatchObject({
      id: 1,
      kind: "movie",
      name: "Dune: Part Two",
      year: 2024,
      stage: "released",
      keep_up_to_date: true,
      pick_rules_name: "HD",
      library_folder_id: 1,
      folder_path: "/media/movies",
      gate_open: true,
      gate_reason: "Released",
      tags: ["4k-box"],
      ids: { tmdb: "693134", imdb: "tt15239678" },
    });
    expect(movie.versions).toEqual([
      {
        id: 10,
        label: "Main",
        main: true,
        keep_up_to_date: true,
        pick_rules_name: "HD",
        slot_states: { in_library: 1 },
      },
      {
        id: 11,
        label: "4K",
        main: false,
        keep_up_to_date: true,
        pick_rules_name: "4K",
        slot_states: { wanted: 1 },
      },
    ]);
    for (const key of ["overview", "artwork", "slots", "asks", "people", "genres", "show"]) {
      expect(movie[key], key).toBeUndefined();
    }
    expect(show.show).toMatchObject({
      status: "running",
      season_count: 2,
      episodes: 19,
      in_library: 9,
      missing: 3,
      not_out_yet: 7,
      episode_order: "aired",
    });
    expect(show.show.seasons).toBeUndefined();
    expect(show.versions[0].slot_states).toBeUndefined();
    expect(artist.artist).toMatchObject({
      status: "running",
      albums: 14,
      included: 6,
      in_library: 40,
      album_types: ["album", "ep"],
    });
    expect(artist.artist.bio).toBeUndefined();
  });

  it("list_titles passes q and filters by kind client-side", async () => {
    mockFetch.mockResolvedValueOnce(mockJson({ titles: [MOVIE, SHOW, ARTIST] }));
    const res = await tools.get("list_titles")!({ q: "sever cé", kind: "show" });
    expect(callAt(mockFetch).url).toBe(`${BASE}/titles?q=sever+c%C3%A9`);
    const body = payload(res);
    expect(body.count).toBe(1);
    expect(body.titles.map((t: { id: number }) => t.id)).toEqual([2]);
  });

  it("list_titles returns the raw views when detailed", async () => {
    mockFetch.mockResolvedValueOnce(mockJson({ titles: [MOVIE, ARTIST] }));
    const body = payload(await tools.get("list_titles")!({ kind: "movie", detailed: true }));
    expect(body.count).toBe(1);
    expect(body.titles).toEqual([MOVIE]);
  });

  it("list_titles on an empty Library answers an empty list", async () => {
    mockFetch.mockResolvedValueOnce(mockJson({ titles: [] }));
    expect(payload(await tools.get("list_titles")!({}))).toEqual({ count: 0, titles: [] });
  });

  it("get_title returns the full view", async () => {
    mockFetch.mockResolvedValueOnce(mockJson(MOVIE));
    const res = await tools.get("get_title")!({ id: 1 });
    expect(callAt(mockFetch).url).toBe(`${BASE}/titles/1`);
    expect(payload(res)).toEqual(MOVIE);
  });

  it("lookup_movie sends the term and summarizes the candidates", async () => {
    const entry = {
      name: "Dune: Part Two",
      year: 2024,
      overview: "Paul Atreides unites with the Fremen.",
      original_language: "en",
      runtime: 167,
      ids: { tmdb: "693134", imdb: "tt15239678" },
      poster: "https://image.tmdb.org/t/p/w500/poster.jpg",
      backdrop: "https://image.tmdb.org/t/p/w1280/back.jpg",
      genres: ["Science Fiction"],
      people: ["Timothée Chalamet", "Denis Villeneuve"],
      directors: ["Denis Villeneuve"],
      score: 8.2,
      title_id: 1,
      never_add: false,
      has_4k: true,
    };
    mockFetch.mockResolvedValueOnce(mockJson({ movies: [entry], attribution: "TMDB" }));
    const res = await tools.get("lookup_movie")!({ term: "dune" });
    expect(callAt(mockFetch).url).toBe(`${BASE}/titles/lookup?term=dune`);
    const body = payload(res);
    expect(body.attribution).toBe("TMDB");
    expect(body.movies[0]).toMatchObject({
      name: "Dune: Part Two",
      ids: { tmdb: "693134", imdb: "tt15239678" },
      title_id: 1,
      never_add: false,
      has_4k: true,
    });
    expect(body.movies[0].poster).toBeUndefined();
    expect(body.movies[0].people).toBeUndefined();

    mockFetch.mockResolvedValueOnce(mockJson({ movies: [entry] }));
    const raw = payload(await tools.get("lookup_movie")!({ term: "tmdb:693134", detailed: true }));
    expect(callAt(mockFetch, 1).url).toBe(`${BASE}/titles/lookup?term=tmdb%3A693134`);
    expect(raw.movies[0].poster).toBe(entry.poster);
  });

  it("lookup tools pass through the answer when metadata lookups are off", async () => {
    const off = { note: "Some rows are off on this install.", source_off: true };
    for (const name of ["lookup_movie", "lookup_show", "lookup_artist"]) {
      mockFetch.mockResolvedValueOnce(mockJson(off));
      expect(payload(await tools.get(name)!({ term: "x" })), name).toEqual(off);
    }
  });

  it("lookup_show sends the term and summarizes the candidates", async () => {
    mockFetch.mockResolvedValueOnce(
      mockJson({
        shows: [
          {
            source: "tmdb",
            name: "Severance",
            year: 2022,
            status: "running",
            network: "Apple TV+",
            ids: { tmdb: "95396", tvdb: "371980" },
            poster: "https://image.tmdb.org/t/p/w500/p.jpg",
            seasons: [{ number: 1 }, { number: 2 }],
            people: ["Adam Scott"],
            title_id: 2,
          },
        ],
        source: "tmdb",
        attribution: "TMDB",
      }),
    );
    const res = await tools.get("lookup_show")!({ term: "severance" });
    expect(callAt(mockFetch).url).toBe(`${BASE}/shows/lookup?term=severance`);
    const body = payload(res);
    expect(body.source).toBe("tmdb");
    expect(body.shows[0]).toMatchObject({
      name: "Severance",
      status: "running",
      network: "Apple TV+",
      title_id: 2,
      season_count: 2,
    });
    expect(body.shows[0].poster).toBeUndefined();
    expect(body.shows[0].seasons).toBeUndefined();

    mockFetch.mockResolvedValueOnce(mockJson({ shows: [], source: "tvmaze" }));
    await tools.get("lookup_show")!({ term: "tvmaze:82" });
    expect(callAt(mockFetch, 1).url).toBe(`${BASE}/shows/lookup?term=tvmaze%3A82`);
  });

  it("lookup_artist sends the term and summarizes the candidates", async () => {
    const artist = {
      mbid: "69158f97-4c07-4c4e-baf8-4e4ab1ed666e",
      name: "Boards of Canada",
      type: "group",
      country: "GB",
      status: "running",
      score: 100,
      image: "/api/v1/artwork/x",
      popularity: { listeners: 1000 },
      title_id: 3,
    };
    mockFetch.mockResolvedValueOnce(mockJson({ artists: [artist], source: "musicbrainz" }));
    const res = await tools.get("lookup_artist")!({
      term: "mbid:69158f97-4c07-4c4e-baf8-4e4ab1ed666e",
    });
    expect(callAt(mockFetch).url).toBe(
      `${BASE}/artists/lookup?term=mbid%3A69158f97-4c07-4c4e-baf8-4e4ab1ed666e`,
    );
    const body = payload(res);
    expect(body.artists[0]).toMatchObject({
      mbid: artist.mbid,
      name: "Boards of Canada",
      title_id: 3,
    });
    expect(body.artists[0].popularity).toBeUndefined();
    expect(body.artists[0].image).toBeUndefined();

    mockFetch.mockResolvedValueOnce(
      mockJson({ artists: [], source: "musicbrainz", pending: true }),
    );
    const pending = await tools.get("lookup_artist")!({ term: "boards" });
    expect(callAt(mockFetch, 1).url).toBe(`${BASE}/artists/lookup?term=boards`);
    expect(payload(pending).pending).toBe(true);

    mockFetch.mockResolvedValueOnce(mockJson({ artists: [artist] }));
    const raw = payload(await tools.get("lookup_artist")!({ term: "boards", detailed: true }));
    expect(raw.artists[0].popularity).toEqual({ listeners: 1000 });
  });

  it("add_movie posts only the given fields under the id key and summarizes the title", async () => {
    mockFetch.mockResolvedValueOnce(mockJson({ title: MOVIE, job_id: 42 }, 201));
    const res = await tools.get("add_movie")!({
      external_id: "tmdb:693134",
      library_folder_id: 1,
      pick_rules_id: 2,
      search_on_add: true,
    });
    const call = callAt(mockFetch);
    expect(call.url).toBe(`${BASE}/titles`);
    expect(call.method).toBe("POST");
    expect(call.body).toEqual({
      id: "tmdb:693134",
      library_folder_id: 1,
      pick_rules_id: 2,
      search_on_add: true,
    });
    const body = payload(res);
    expect(body.job_id).toBe(42);
    expect(body.title).toMatchObject({ id: 1, name: "Dune: Part Two" });
    expect(body.title.slots).toBeUndefined();

    mockFetch.mockResolvedValueOnce(mockJson({ title: MOVIE, job_id: 43 }, 201));
    await tools.get("add_movie")!({ external_id: "imdb:tt15239678" });
    expect(callAt(mockFetch, 1).body).toEqual({ id: "imdb:tt15239678" });
  });

  it("add_movie passes the metadata-off note through untouched", async () => {
    const off = { note: "Some rows are off on this install.", source_off: true };
    mockFetch.mockResolvedValueOnce(mockJson(off));
    expect(payload(await tools.get("add_movie")!({ external_id: "tmdb:1" }))).toEqual(off);
  });

  it("add_show posts the season choice", async () => {
    mockFetch.mockResolvedValueOnce(mockJson({ title: SHOW, job_id: 7 }, 201));
    const res = await tools.get("add_show")!({
      external_id: "tmdb:95396",
      library_folder_id: 4,
      pick_rules_id: 2,
      seasons: "latest",
      search_on_add: false,
    });
    const call = callAt(mockFetch);
    expect(call.url).toBe(`${BASE}/shows`);
    expect(call.method).toBe("POST");
    expect(call.body).toEqual({
      id: "tmdb:95396",
      library_folder_id: 4,
      pick_rules_id: 2,
      seasons: "latest",
      search_on_add: false,
    });
    const body = payload(res);
    expect(body.job_id).toBe(7);
    expect(body.title.show.season_count).toBe(2);
  });

  it("add_artist posts the album choice", async () => {
    mockFetch.mockResolvedValueOnce(mockJson({ title: ARTIST, job_id: 9 }, 201));
    const res = await tools.get("add_artist")!({
      external_id: "mbid:69158f97-4c07-4c4e-baf8-4e4ab1ed666e",
      library_folder_id: 6,
      albums: "latest",
    });
    const call = callAt(mockFetch);
    expect(call.url).toBe(`${BASE}/artists`);
    expect(call.method).toBe("POST");
    expect(call.body).toEqual({
      id: "mbid:69158f97-4c07-4c4e-baf8-4e4ab1ed666e",
      library_folder_id: 6,
      albums: "latest",
    });
    expect(payload(res).title.artist.included).toBe(6);
  });

  it("add tools surface conflicts as tool errors", async () => {
    mockFetch.mockResolvedValueOnce(
      mockError(
        409,
        JSON.stringify({ error: "this artist is already in the Library", title_id: 3 }),
      ),
    );
    const res = await tools.get("add_artist")!({ external_id: "mbid:x" });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("409");
    expect(res.content[0].text).toContain("already in the Library");
    expect(res.content[0].text).toContain('"title_id":3');
  });

  it("update_title is partial: it sends only the given fields", async () => {
    mockFetch.mockResolvedValueOnce(
      mockJson({
        title: { ...MOVIE, keep_up_to_date: false },
        changes: {
          dry_run: false,
          slot_changes: [],
          good_enough_changes: 0,
          gate_driver: "digital",
        },
      }),
    );
    const res = await tools.get("update_title")!({ id: 1, keep_up_to_date: false });
    const call = callAt(mockFetch);
    expect(call.url).toBe(`${BASE}/titles/1`);
    expect(call.method).toBe("PUT");
    expect(call.body).toEqual({ keep_up_to_date: false });
    const body = payload(res);
    expect(body.title.keep_up_to_date).toBe(false);
    expect(body.title.slots).toBeUndefined();
    expect(body.changes.gate_driver).toBe("digital");
  });

  it("update_title passes the movie gate and the show season choices", async () => {
    mockFetch.mockResolvedValue(mockJson({ title: SHOW }));
    await tools.get("update_title")!({ id: 1, release_gate: "in_cinemas" });
    expect(callAt(mockFetch, 0).body).toEqual({ release_gate: "in_cinemas" });
    await tools.get("update_title")!({ id: 2, new_seasons: "none", season_choice: "future" });
    expect(callAt(mockFetch, 1).body).toEqual({ new_seasons: "none", season_choice: "future" });
  });

  it("update_title keeps empty strings and empty lists", async () => {
    mockFetch.mockResolvedValueOnce(
      mockJson({ title: SHOW, changes: { dry_run: false }, rename_suggested: true }),
    );
    const res = await tools.get("update_title")!({
      id: 2,
      episode_group_id: "",
      tags: [],
      pick_rules_id: 3,
      library_folder_id: 4,
    });
    const call = callAt(mockFetch);
    expect(call.url).toBe(`${BASE}/titles/2`);
    expect(call.body).toEqual({
      episode_group_id: "",
      tags: [],
      pick_rules_id: 3,
      library_folder_id: 4,
    });
    expect(payload(res).rename_suggested).toBe(true);
  });

  it("delete_title defaults to the preview with files kept", async () => {
    const plan = { title_id: 1, name: "Dune: Part Two", scope: "title", applied: false, held: [] };
    mockFetch.mockResolvedValueOnce(mockJson(plan));
    const res = await tools.get("delete_title")!({ id: 1 });
    const call = callAt(mockFetch);
    expect(call.url).toBe(`${BASE}/titles/1/delete`);
    expect(call.method).toBe("POST");
    expect(call.body).toEqual({ apply: false, delete_files: false });
    expect(payload(res)).toEqual(plan);
  });

  it("delete_title applies only when asked and passes the scope", async () => {
    mockFetch.mockResolvedValue(mockJson({ applied: true }));
    await tools.get("delete_title")!({ id: 2, apply: true, delete_files: true, season: 0 });
    expect(callAt(mockFetch, 0).body).toEqual({
      apply: true,
      delete_files: true,
      season: 0,
    });

    await tools.get("delete_title")!({ id: 2, episode_ids: [5, 6] });
    expect(callAt(mockFetch, 1).body).toEqual({
      apply: false,
      delete_files: false,
      episode_ids: [5, 6],
    });

    await tools.get("delete_title")!({ id: 1, file_id: 7 });
    expect(callAt(mockFetch, 2).body).toEqual({
      apply: false,
      delete_files: false,
      file_id: 7,
    });

    await tools.get("delete_title")!({ id: 3, album_id: 8 });
    expect(callAt(mockFetch, 3).body).toEqual({ apply: false, delete_files: false, album_id: 8 });

    await tools.get("delete_title")!({ id: 3, apply: true, never_add: true });
    expect(callAt(mockFetch, 4).body).toEqual({
      apply: true,
      delete_files: false,
      never_add: true,
    });
  });

  it("delete_title refuses several scopes without calling the API", async () => {
    const res = await tools.get("delete_title")!({ id: 2, season: 1, episode_ids: [5] });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("at most one of");
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("delete_title shows the plan the API sends with a conflict", async () => {
    mockFetch.mockResolvedValueOnce(
      mockError(
        409,
        JSON.stringify({
          error: "a protected copy is retained; the whole title stays in the Library",
          plan: { title_id: 1, skipped: true },
        }),
      ),
    );
    const res = await tools.get("delete_title")!({ id: 1, apply: true });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("protected copy");
    expect(res.content[0].text).toContain('"skipped":true');
  });

  it("move_title plans by default and moves only with apply", async () => {
    mockFetch.mockResolvedValue(mockJson({ job_id: 5, dry_run: true }, 202));
    const res = await tools.get("move_title")!({ id: 1, library_folder_id: 9 });
    const call = callAt(mockFetch, 0);
    expect(call.url).toBe(`${BASE}/titles/1/move`);
    expect(call.method).toBe("POST");
    expect(call.body).toEqual({ library_folder_id: 9, apply: false });
    expect(payload(res)).toEqual({ job_id: 5, dry_run: true });

    await tools.get("move_title")!({ id: 1, library_folder_id: 9, apply: true });
    expect(callAt(mockFetch, 1).body).toEqual({ library_folder_id: 9, apply: true });
  });

  it("refresh_title, refresh_titles and rescan_title queue jobs", async () => {
    mockFetch.mockResolvedValueOnce(mockJson({ job_ids: [1] }, 202));
    expect(payload(await tools.get("refresh_title")!({ id: 4 }))).toEqual({ job_ids: [1] });
    const refresh = callAt(mockFetch, 0);
    expect(refresh.url).toBe(`${BASE}/titles/4/refresh`);
    expect(refresh.method).toBe("POST");
    expect(refresh.body).toBeUndefined();

    mockFetch.mockResolvedValueOnce(mockJson({ job_ids: [2, 3] }, 202));
    await tools.get("refresh_titles")!({ title_ids: [4, 5] });
    const many = callAt(mockFetch, 1);
    expect(many.url).toBe(`${BASE}/titles/refresh`);
    expect(many.method).toBe("POST");
    expect(many.body).toEqual({ title_ids: [4, 5] });

    mockFetch.mockResolvedValueOnce(mockJson({ job_id: 6 }, 202));
    expect(payload(await tools.get("rescan_title")!({ id: 4 }))).toEqual({ job_id: 6 });
    const rescan = callAt(mockFetch, 2);
    expect(rescan.url).toBe(`${BASE}/titles/4/rescan`);
    expect(rescan.method).toBe("POST");
  });

  it("refresh_titles cannot refresh the whole Library", () => {
    const schema = z.object(schemas.get("refresh_titles") as z.ZodRawShape);
    expect(schema.safeParse({ title_ids: [] }).success).toBe(false);
    expect(schema.safeParse({}).success).toBe(false);
    expect(
      schema.safeParse({ title_ids: Array.from({ length: 501 }, (_, i) => i + 1) }).success,
    ).toBe(false);
    expect(schema.safeParse({ title_ids: [1, 2] }).success).toBe(true);
  });

  it("add_version posts the Version fields", async () => {
    mockFetch.mockResolvedValueOnce(mockJson({ id: 12, label: "4K", main: false }, 201));
    const res = await tools.get("add_version")!({
      id: 1,
      label: "4K",
      pick_rules_id: 3,
      library_folder_id: 2,
    });
    const call = callAt(mockFetch);
    expect(call.url).toBe(`${BASE}/titles/1/versions`);
    expect(call.method).toBe("POST");
    expect(call.body).toEqual({ label: "4K", pick_rules_id: 3, library_folder_id: 2 });
    expect(payload(res).id).toBe(12);

    mockFetch.mockResolvedValueOnce(mockJson({ id: 13, label: "HD", main: false }, 201));
    await tools.get("add_version")!({ id: 1, label: "HD" });
    expect(callAt(mockFetch, 1).body).toEqual({ label: "HD" });
  });

  it("update_version is partial and addresses the Version", async () => {
    mockFetch.mockResolvedValueOnce(mockJson({ id: 11, label: "4K" }));
    await tools.get("update_version")!({
      id: 1,
      version_id: 11,
      pick_rules_id: 4,
      edition: "",
      audio_languages: [],
    });
    const call = callAt(mockFetch);
    expect(call.url).toBe(`${BASE}/titles/1/versions/11`);
    expect(call.method).toBe("PUT");
    expect(call.body).toEqual({ pick_rules_id: 4, edition: "", audio_languages: [] });
  });

  it("remove_version deletes the Version and answers success on 204", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 204,
      statusText: "No Content",
      headers: new Headers(),
      text: () => Promise.resolve(""),
    });
    const res = await tools.get("remove_version")!({ id: 1, version_id: 11 });
    const call = callAt(mockFetch);
    expect(call.url).toBe(`${BASE}/titles/1/versions/11`);
    expect(call.method).toBe("DELETE");
    expect(call.body).toBeUndefined();
    expect(payload(res)).toEqual({ success: true });
  });

  it("remove_version reports the conflict for a Version that still holds files", async () => {
    mockFetch.mockResolvedValueOnce(
      mockError(409, JSON.stringify({ error: "this Version still holds files" })),
    );
    const res = await tools.get("remove_version")!({ id: 1, version_id: 10 });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("409");
  });

  it("list_title_copies summarizes the PascalCase file records", async () => {
    const data = {
      files: [
        {
          ID: 7,
          VersionID: 10,
          RelativePath: "Dune Part Two (2024)/Dune.mkv",
          Size: 12000000000,
          State: "present",
          Origin: "imported",
          Protected: true,
          Quality: { resolution: 1080, source: "bluray", codec: "x264" },
          ReleaseName: "Dune.Part.Two.2024.1080p.BluRay.x264-GRP",
          Fingerprint: "abc",
          MediaInfo: { edition: "IMAX", audio_languages: ["en", "fr"], streams: [{}, {}] },
          Role: "main",
        },
      ],
      versions: [{ id: 10, label: "Main", edition: "", audio_languages: [] }],
    };
    mockFetch.mockResolvedValueOnce(mockJson(data));
    const body = payload(await tools.get("list_title_copies")!({ id: 1 }));
    expect(callAt(mockFetch).url).toBe(`${BASE}/titles/1/copies`);
    expect(body.files).toEqual([
      {
        id: 7,
        version_id: 10,
        relative_path: "Dune Part Two (2024)/Dune.mkv",
        size: 12000000000,
        state: "present",
        origin: "imported",
        protected: true,
        quality: { resolution: 1080, source: "bluray", codec: "x264" },
        release_name: "Dune.Part.Two.2024.1080p.BluRay.x264-GRP",
        edition: "IMAX",
        audio_languages: ["en", "fr"],
      },
    ]);
    expect(body.versions).toEqual(data.versions);

    mockFetch.mockResolvedValueOnce(mockJson(data));
    const raw = payload(await tools.get("list_title_copies")!({ id: 1, detailed: true }));
    expect(raw.files[0].Fingerprint).toBe("abc");
  });

  it("get_title_points passes the slot as the slot query parameter", async () => {
    const points = {
      step: "1080p_bluray",
      good_enough_at: "1080p_web",
      step_reached: true,
      points: 40,
      good_enough_points: 30,
      traits: [{ trait: "hdr", points: 10 }],
      good_enough: true,
      meets_version: true,
      names: {},
    };
    mockFetch.mockResolvedValueOnce(mockJson(points));
    const res = await tools.get("get_title_points")!({ id: 1, slot_id: 100 });
    expect(callAt(mockFetch).url).toBe(`${BASE}/titles/1/points?slot=100`);
    expect(payload(res)).toEqual(points);
  });

  it("collection and tag tools read their routes", async () => {
    const collections = {
      collections: [
        { id: 1, source_id: "tmdb:726871", name: "Dune", owned_titles: 2, title_ids: [1, 8] },
      ],
    };
    mockFetch.mockResolvedValueOnce(mockJson(collections));
    expect(payload(await tools.get("list_collections")!({}))).toEqual(collections);
    expect(callAt(mockFetch, 0).url).toBe(`${BASE}/collections`);

    const detail = {
      ...collections.collections[0],
      titles: [
        {
          id: 1,
          name: "Dune: Part Two",
          year: 2024,
          state: "active",
          version_ids: [10],
          files: [
            {
              id: 7,
              version_id: 10,
              path: "Dune.mkv",
              origin: "imported",
              state: "present",
              protected: false,
            },
          ],
          protected: false,
        },
      ],
    };
    mockFetch.mockResolvedValueOnce(mockJson(detail));
    expect(payload(await tools.get("get_collection")!({ id: 1 }))).toEqual(detail);
    expect(callAt(mockFetch, 1).url).toBe(`${BASE}/collections/1`);

    const tags = { tags: [{ label: "4k-box", titles: 1, downloaders: 1, sources: 0, folders: 0 }] };
    mockFetch.mockResolvedValueOnce(mockJson(tags));
    expect(payload(await tools.get("list_tags")!({}))).toEqual(tags);
    expect(callAt(mockFetch, 2).url).toBe(`${BASE}/tags`);
  });

  it("surfaces API errors as tool errors", async () => {
    mockFetch.mockResolvedValueOnce(mockError(404, JSON.stringify({ error: "no such Title" })));
    const res = await tools.get("get_title")!({ id: 99 });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("404");
    expect(res.content[0].text).toContain("no such Title");
  });

  it("validates ids, enums and lengths in the schemas", () => {
    const parse = (name: string, input: unknown) =>
      z.object(schemas.get(name) as z.ZodRawShape).safeParse(input).success;
    expect(parse("get_title", { id: 0 })).toBe(false);
    expect(parse("get_title", { id: "1" })).toBe(false);
    expect(parse("list_titles", { kind: "album" })).toBe(false);
    expect(parse("delete_title", { id: 1, episode_ids: [] })).toBe(false);
    expect(parse("delete_title", { id: 1, episode_ids: [5, 6] })).toBe(true);
    expect(parse("update_title", { id: 1, tags: "a" })).toBe(false);
    expect(parse("add_show", { external_id: "tmdb:1", seasons: "some" })).toBe(false);
    expect(parse("add_artist", { external_id: "mbid:x", albums: "lp" })).toBe(false);
    expect(parse("add_movie", { library_folder_id: 1 })).toBe(false);
    expect(parse("move_title", { id: 1 })).toBe(false);
    expect(parse("get_title_points", { id: 1 })).toBe(false);
  });

  it("declares annotations that match what each tool does", () => {
    for (const name of [
      "list_titles",
      "get_title",
      "lookup_movie",
      "lookup_show",
      "lookup_artist",
      "list_title_copies",
      "get_title_points",
      "list_collections",
      "get_collection",
      "list_tags",
    ]) {
      expect(annotations.get(name)!.readOnlyHint, name).toBe(true);
    }
    expect(annotations.get("delete_title")).toMatchObject({
      readOnlyHint: false,
      destructiveHint: true,
    });
    expect(annotations.get("remove_version")).toMatchObject({
      readOnlyHint: false,
      destructiveHint: true,
    });
    expect(descriptions.get("delete_title")).toContain("apply");
    expect(descriptions.get("delete_title")).toContain("delete_files");
    expect(descriptions.get("move_title")).toContain("apply");
  });

  it("add_movie and add_show pass tags and season numbers through", async () => {
    mockFetch.mockResolvedValue(mockJson({ title: { id: 9, kind: "show", name: "Severance" } }));
    await tools.get("add_movie")!({ external_id: "tmdb:693134", tags: ["4k"] });
    expect(callAt(mockFetch, 0).body).toEqual({ id: "tmdb:693134", tags: ["4k"] });
    await tools.get("add_show")!({ external_id: "tmdb:95396", season_numbers: [0, 2] });
    expect(callAt(mockFetch, 1).url).toBe(`${BASE}/shows`);
    expect(callAt(mockFetch, 1).body).toEqual({ id: "tmdb:95396", season_numbers: [0, 2] });
    const schema = z.object(schemas.get("add_show") as z.ZodRawShape);
    expect(schema.safeParse({ external_id: "tmdb:1", season_numbers: [-1] }).success).toBe(false);
  });

  it("lookup_show keeps where a show is owned and which copies it has", async () => {
    mockFetch.mockResolvedValueOnce(
      mockJson({
        shows: [{ name: "Severance", title_id: 9, owned_on: ["Plex"], copies: ["main", "4k"] }],
      }),
    );
    const body = payload(await tools.get("lookup_show")!({ term: "severance" }));
    expect(body.shows[0]).toMatchObject({ owned_on: ["Plex"], copies: ["main", "4k"] });
  });

  it("list_version_folders and set_version_folder use the relink route", async () => {
    const found = { folders: [{ folder: "Dune (2021)", found: 1 }], missing: 1 };
    mockFetch.mockResolvedValueOnce(mockJson(found));
    const res = await tools.get("list_version_folders")!({ id: 7, version_id: 20 });
    expect(callAt(mockFetch).url).toBe(`${BASE}/titles/7/versions/20/relink`);
    expect(callAt(mockFetch).method).toBe("GET");
    expect(payload(res)).toEqual(found);

    mockFetch.mockResolvedValueOnce(mockJson({ job_id: 4 }));
    await tools.get("set_version_folder")!({ id: 7, version_id: 20, folder: "Dune (2021)" });
    expect(callAt(mockFetch, 1).method).toBe("POST");
    expect(callAt(mockFetch, 1).url).toBe(`${BASE}/titles/7/versions/20/relink`);
    expect(callAt(mockFetch, 1).body).toEqual({ folder: "Dune (2021)" });
    const schema = z.object(schemas.get("set_version_folder") as z.ZodRawShape);
    expect(schema.safeParse({ id: 7, version_id: "../1", folder: "x" }).success).toBe(false);
  });
});
