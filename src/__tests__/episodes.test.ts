import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { z } from "zod";
import { registerEpisodeTools } from "../tools/episodes.js";
import { collectTools, mockJson, mockError, stubFetch, callAt, payload } from "./helpers.js";

const { tools, schemas, annotations } = collectTools(registerEpisodeTools);

const BASE = "http://holyarrs:6262/api/v1";

const SEASONS = {
  seasons: [
    {
      number: 0,
      name: "Specials",
      episodes: 2,
      aired: 2,
      in_library: 0,
      missing: 2,
      not_out_yet: 0,
      better_wanted: 0,
      keep_up_to_date: false,
    },
    {
      number: 1,
      name: "Season 1",
      episodes: 9,
      aired: 9,
      in_library: 8,
      missing: 1,
      not_out_yet: 0,
      better_wanted: 1,
      keep_up_to_date: true,
      next_air_date: "2026-03-01",
    },
  ],
};

const EPISODES = {
  episode_order: "aired",
  episodes: [
    {
      id: 501,
      season: 1,
      episode: 1,
      absolute: 1,
      name: "Good News About Hell",
      air_date: "2022-02-18T05:00:00Z",
      air_day: "2022-02-18",
      runtime: 57,
      runtime_minutes: 57,
      still: "https://image.tmdb.org/t/p/w780/still.jpg",
      keep_up_to_date: true,
      ids: { tmdb: "1" },
      slots: [
        {
          id: 9001,
          version: "Main",
          version_id: 20,
          state: "in_library",
          state_label: "In library",
          file_id: 77,
          good_enough: true,
          points: 35,
          good_enough_points: 30,
          file: {
            ID: 77,
            RelativePath: "Severance/Season 01/S01E01.mkv",
            Size: 2500000000,
            Quality: { resolution: 1080, source: "web" },
            MediaInfo: { streams: [{}] },
          },
        },
        {
          id: 9002,
          version: "4K",
          version_id: 21,
          state: "wanted",
          state_label: "Missing",
          reason: "no release found yet",
          good_enough: false,
        },
      ],
    },
    {
      id: 502,
      season: 1,
      episode: 2,
      name: "Half Loop",
      air_day: "2022-02-18",
      keep_up_to_date: false,
      dropped: true,
      ids: {},
      slots: [],
    },
  ],
};

const ALBUMS = {
  albums: [
    {
      id: 31,
      mbid: "a1",
      name: "Tomorrow's Harvest",
      type: "album",
      secondary_types: [],
      release_date: "2013-06-04T00:00:00Z",
      included: true,
      keep_up_to_date: true,
      pressings: 4,
      pressing: "2013 GB CD, 17 tracks",
      pressing_id: 301,
      tracks: 17,
      in_library: 10,
      missing: 7,
      better_wanted: 0,
      not_out_yet: 0,
      state: "partial",
    },
    {
      id: 32,
      mbid: "a2",
      name: "Peel Session",
      type: "ep",
      secondary_types: ["live"],
      disambiguation: "BBC",
      included: false,
      keep_up_to_date: false,
      pressings: 1,
      tracks: 4,
      in_library: 0,
      missing: 0,
      better_wanted: 0,
      not_out_yet: 0,
      state: "not_included",
    },
  ],
};

const ALBUM = {
  album: ALBUMS.albums[0],
  title_id: 3,
  pressings: [
    {
      id: 301,
      mbid: "p1",
      name: "Tomorrow's Harvest",
      status: "official",
      country: "GB",
      date: "2013-06-04",
      formats: ["CD"],
      track_count: 17,
      chosen: true,
      chosen_by: "auto",
      tracks: [{ id: "t1", disc: 1, number: 1, name: "Gemini", length_ms: 100000, position: 1 }],
    },
    {
      id: 302,
      mbid: "p2",
      name: "Tomorrow's Harvest",
      status: "official",
      formats: ["Digital Media"],
      track_count: 17,
      chosen: false,
      tracks: [{ id: "t2", disc: 1, number: 1, name: "Gemini", length_ms: 100000, position: 1 }],
    },
  ],
};

const TRACKS = {
  album_id: 31,
  tracks: [
    {
      id: 801,
      disc: 1,
      number: 1,
      name: "Gemini",
      length_ms: 245000,
      recording_id: "r1",
      keep_up_to_date: true,
      ids: { mbid: "t1" },
      slots: [
        {
          id: 9501,
          version: "Main",
          version_id: 30,
          state: "in_library",
          state_label: "In library",
          file_id: 88,
          good_enough: true,
        },
      ],
    },
    {
      id: 802,
      disc: 1,
      number: 2,
      name: "Reach for the Dead",
      keep_up_to_date: true,
      ids: {},
      slots: [
        { id: 9502, version: "Main", version_id: 30, state: "wanted", state_label: "Missing" },
      ],
    },
  ],
};

describe("episode and album tools", () => {
  let mockFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockFetch = stubFetch();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("list_seasons returns the season summaries", async () => {
    mockFetch.mockResolvedValueOnce(mockJson(SEASONS));
    const res = await tools.get("list_seasons")!({ id: 2 });
    expect(callAt(mockFetch).url).toBe(`${BASE}/titles/2/seasons`);
    expect(payload(res)).toEqual(SEASONS);
  });

  it("list_episodes summarizes episodes with compact slots", async () => {
    mockFetch.mockResolvedValueOnce(mockJson(EPISODES));
    const res = await tools.get("list_episodes")!({ id: 2 });
    expect(callAt(mockFetch).url).toBe(`${BASE}/titles/2/episodes`);
    const body = payload(res);
    expect(body.count).toBe(2);
    expect(body.episode_order).toBe("aired");
    expect(body.episodes[0]).toEqual({
      id: 501,
      season: 1,
      episode: 1,
      absolute: 1,
      name: "Good News About Hell",
      air_day: "2022-02-18",
      keep_up_to_date: true,
      slots: [
        {
          id: 9001,
          version: "Main",
          version_id: 20,
          state: "in_library",
          good_enough: true,
          points: 35,
          good_enough_points: 30,
          file_id: 77,
        },
        {
          id: 9002,
          version: "4K",
          version_id: 21,
          state: "wanted",
          reason: "no release found yet",
          good_enough: false,
        },
      ],
    });
    expect(body.episodes[0].still).toBeUndefined();
    expect(body.episodes[0].ids).toBeUndefined();
    expect(body.episodes[1]).toMatchObject({ id: 502, dropped: true, slots: [] });
  });

  it("list_episodes passes the season", async () => {
    mockFetch.mockResolvedValueOnce(mockJson(EPISODES));
    const res = await tools.get("list_episodes")!({ id: 2, season: 0 });
    expect(callAt(mockFetch).url).toBe(`${BASE}/titles/2/episodes?season=0`);
    expect(payload(res).count).toBe(2);
  });

  it("set_season_kept_up_to_date puts the flag to the season route", async () => {
    mockFetch.mockResolvedValueOnce(mockJson(SEASONS.seasons[0]));
    const res = await tools.get("set_season_kept_up_to_date")!({
      id: 2,
      season: 0,
      keep_up_to_date: true,
    });
    const call = callAt(mockFetch);
    expect(call.url).toBe(`${BASE}/titles/2/seasons/0`);
    expect(call.method).toBe("PUT");
    expect(call.body).toEqual({ keep_up_to_date: true });
    expect(payload(res).number).toBe(0);
  });

  it("set_episode_kept_up_to_date puts the flag to the episode route", async () => {
    mockFetch.mockResolvedValueOnce(
      mockJson({ id: 502, season: 1, episode: 2, keep_up_to_date: true }),
    );
    const res = await tools.get("set_episode_kept_up_to_date")!({ id: 502, keep_up_to_date: true });
    const call = callAt(mockFetch);
    expect(call.url).toBe(`${BASE}/episodes/502`);
    expect(call.method).toBe("PUT");
    expect(call.body).toEqual({ keep_up_to_date: true });
    expect(payload(res).keep_up_to_date).toBe(true);

    mockFetch.mockResolvedValueOnce(mockJson({ id: 502, keep_up_to_date: false }));
    await tools.get("set_episode_kept_up_to_date")!({ id: 502, keep_up_to_date: false });
    expect(callAt(mockFetch, 1).body).toEqual({ keep_up_to_date: false });
  });

  it("set_episode_kept_up_to_date can choose for one Version, or let it follow again", async () => {
    mockFetch.mockResolvedValue(mockJson({ id: 502, slots: [{ id: 9002, version_id: 21 }] }));
    const tool = tools.get("set_episode_kept_up_to_date")!;
    await tool({ id: 502, keep_up_to_date: false, version_id: 21 });
    expect(callAt(mockFetch, 0).body).toEqual({ keep_up_to_date: false, version_id: 21 });
    await tool({ id: 502, keep_up_to_date: null, version_id: 21 });
    expect(callAt(mockFetch, 1).body).toEqual({ keep_up_to_date: null, version_id: 21 });

    const res = await tool({ id: 502, keep_up_to_date: null });
    expect(res.isError).toBe(true);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it("list_episode_groups returns the orders and the chosen one", async () => {
    const groups = {
      groups: [{ id: "g1", name: "Production order", type: 6, seasons: 2, episodes: 19 }],
      chosen: null,
    };
    mockFetch.mockResolvedValueOnce(mockJson(groups));
    const res = await tools.get("list_episode_groups")!({ id: 2 });
    expect(callAt(mockFetch).url).toBe(`${BASE}/titles/2/episode-groups`);
    expect(payload(res)).toEqual(groups);
  });

  it("list_artist_albums summarizes albums and can limit to included ones", async () => {
    mockFetch.mockResolvedValueOnce(mockJson(ALBUMS));
    const res = await tools.get("list_artist_albums")!({ id: 3, included: true });
    expect(callAt(mockFetch).url).toBe(`${BASE}/titles/3/albums?included=true`);
    const body = payload(res);
    expect(body.count).toBe(2);
    expect(body.albums[0]).toEqual({
      id: 31,
      mbid: "a1",
      name: "Tomorrow's Harvest",
      type: "album",
      secondary_types: [],
      release_date: "2013-06-04T00:00:00Z",
      state: "partial",
      included: true,
      keep_up_to_date: true,
      pressing: "2013 GB CD, 17 tracks",
      pressing_id: 301,
      tracks: 17,
      in_library: 10,
      missing: 7,
      better_wanted: 0,
      not_out_yet: 0,
    });
    expect(body.albums[1].disambiguation).toBeUndefined();

    mockFetch.mockResolvedValueOnce(mockJson(ALBUMS));
    await tools.get("list_artist_albums")!({ id: 3 });
    expect(callAt(mockFetch, 1).url).toBe(`${BASE}/titles/3/albums`);
  });

  it("get_album drops the Pressing track lists", async () => {
    mockFetch.mockResolvedValueOnce(mockJson(ALBUM));
    const res = await tools.get("get_album")!({ id: 31 });
    expect(callAt(mockFetch).url).toBe(`${BASE}/albums/31`);
    const body = payload(res);
    expect(body.title_id).toBe(3);
    expect(body.album.name).toBe("Tomorrow's Harvest");
    expect(body.pressings).toHaveLength(2);
    expect(body.pressings[0]).toMatchObject({
      id: 301,
      chosen: true,
      track_count: 17,
      formats: ["CD"],
    });
    expect(body.pressings[0].tracks).toBeUndefined();
  });

  it("list_album_tracks summarizes tracks with compact slots", async () => {
    mockFetch.mockResolvedValueOnce(mockJson(TRACKS));
    const res = await tools.get("list_album_tracks")!({ id: 31 });
    expect(callAt(mockFetch).url).toBe(`${BASE}/albums/31/tracks`);
    const body = payload(res);
    expect(body.count).toBe(2);
    expect(body.album_id).toBe(31);
    expect(body.tracks[0]).toEqual({
      id: 801,
      disc: 1,
      number: 1,
      name: "Gemini",
      length_ms: 245000,
      keep_up_to_date: true,
      slots: [
        {
          id: 9501,
          version: "Main",
          version_id: 30,
          state: "in_library",
          good_enough: true,
          file_id: 88,
        },
      ],
    });
    expect(body.tracks[1].slots[0].state).toBe("wanted");
    expect(body.tracks[0].recording_id).toBeUndefined();
  });

  it("update_album sends only the fields given", async () => {
    mockFetch.mockResolvedValue(mockJson(ALBUMS.albums[0]));
    await tools.get("update_album")!({ id: 31, keep_up_to_date: false });
    const first = callAt(mockFetch, 0);
    expect(first.url).toBe(`${BASE}/albums/31`);
    expect(first.method).toBe("PUT");
    expect(first.body).toEqual({ keep_up_to_date: false });

    await tools.get("update_album")!({ id: 31, pressing_id: 302 });
    expect(callAt(mockFetch, 1).body).toEqual({ pressing_id: 302 });

    await tools.get("update_album")!({ id: 31, keep_up_to_date: true, pressing_id: 302 });
    expect(callAt(mockFetch, 2).body).toEqual({ keep_up_to_date: true, pressing_id: 302 });
  });

  it("update_album refuses an empty change without calling the API", async () => {
    const res = await tools.get("update_album")!({ id: 31 });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("keep_up_to_date");
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("update_album includes, keeps an edition and links a folder", async () => {
    mockFetch.mockResolvedValue(mockJson(ALBUMS.albums[0]));
    const tool = tools.get("update_album")!;
    await tool({ id: 31, include: true });
    expect(callAt(mockFetch, 0).body).toEqual({ include: true });
    await tool({ id: 31, keep_edition: 303 });
    expect(callAt(mockFetch, 1).body).toEqual({ keep_edition: 303 });
    await tool({ id: 31, folder: "Geogaddi (2002)", dry_run: true });
    expect(callAt(mockFetch, 2).body).toEqual({ folder: "Geogaddi (2002)", dry_run: true });
    await tool({ id: 31, folder: "", dry_run: true });
    expect(callAt(mockFetch, 3).body).toEqual({ folder: "", dry_run: true });
  });

  it("update_album refuses mixes the server would refuse", async () => {
    const tool = tools.get("update_album")!;
    for (const args of [
      { id: 31, include: false },
      { id: 31, dry_run: true },
      { id: 31, keep_edition: 303, keep_up_to_date: true },
      { id: 31, folder: "x", dry_run: true, pressing_id: 302 },
    ]) {
      expect((await tool(args)).isError, JSON.stringify(args)).toBe(true);
    }
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("update_artist_choices sends the given choices and summarizes the title", async () => {
    mockFetch.mockResolvedValueOnce(
      mockJson({
        title: {
          id: 3,
          kind: "artist",
          name: "Boards of Canada",
          slots: [],
          versions: [],
          artwork: ["/x"],
          artist: { albums: 14, included: 8, album_types: ["album"], bio: "long" },
        },
        job_id: 12,
      }),
    );
    const res = await tools.get("update_artist_choices")!({
      id: 3,
      new_albums: "none",
      album_types: ["album"],
    });
    const call = callAt(mockFetch);
    expect(call.url).toBe(`${BASE}/titles/3/artist`);
    expect(call.method).toBe("PUT");
    expect(call.body).toEqual({ new_albums: "none", album_types: ["album"] });
    const body = payload(res);
    expect(body.job_id).toBe(12);
    expect(body.title.artist).toEqual({ albums: 14, included: 8, album_types: ["album"] });
    expect(body.title.artwork).toBeUndefined();
  });

  it("update_artist_choices refuses an empty change without calling the API", async () => {
    const res = await tools.get("update_artist_choices")!({ id: 3 });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("at least one");
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("surfaces API errors as tool errors", async () => {
    mockFetch.mockResolvedValueOnce(
      mockError(404, JSON.stringify({ error: "that Title is not a show" })),
    );
    const res = await tools.get("list_seasons")!({ id: 1 });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("404");
    expect(res.content[0].text).toContain("not a show");

    mockFetch.mockResolvedValueOnce(
      mockError(409, JSON.stringify({ error: "this album is not included" })),
    );
    const conflict = await tools.get("update_album")!({ id: 32, keep_up_to_date: true });
    expect(conflict.isError).toBe(true);
    expect(conflict.content[0].text).toContain("409");
  });

  it("validates ids, season numbers and album kinds in the schemas", () => {
    const parse = (name: string, input: unknown) =>
      z.object(schemas.get(name) as z.ZodRawShape).safeParse(input).success;
    expect(parse("list_seasons", { id: 0 })).toBe(false);
    expect(parse("list_episodes", { id: 1, season: -1 })).toBe(false);
    expect(parse("list_episodes", { id: 1, season: 1.5 })).toBe(false);
    expect(parse("set_season_kept_up_to_date", { id: 1, season: 1 })).toBe(false);
    expect(
      parse("set_season_kept_up_to_date", { id: 1, season: "../1", keep_up_to_date: true }),
    ).toBe(false);
    expect(parse("set_episode_kept_up_to_date", { id: 5 })).toBe(false);
    expect(parse("update_album", { id: 1, pressing_id: 0 })).toBe(false);
    expect(parse("update_artist_choices", { id: 1, album_types: [] })).toBe(false);
    expect(parse("update_artist_choices", { id: 1, secondary_types: ["leaked"] })).toBe(false);
    expect(
      parse("update_artist_choices", { id: 1, secondary_types: ["live", "mixtape/street"] }),
    ).toBe(true);
  });

  it("declares annotations that match what each tool does", () => {
    for (const name of [
      "list_seasons",
      "list_episodes",
      "list_episode_groups",
      "list_artist_albums",
      "get_album",
      "list_album_tracks",
    ]) {
      expect(annotations.get(name)!.readOnlyHint, name).toBe(true);
    }
    for (const name of [
      "set_season_kept_up_to_date",
      "set_episode_kept_up_to_date",
      "update_album",
      "update_artist_choices",
    ]) {
      expect(annotations.get(name), name).toMatchObject({
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
      });
    }
  });
});
