import { describe, it, expect } from "vitest";
import { loadChannels, type Channel } from "../src/delivery/heartbeat.js";

describe("delivery heartbeat: an empty --channel value", () => {
  const explicit: Channel[] = [
    { name: "pager", type: "mock" },
    { name: "backup", type: "mock" },
  ];

  it("selects no channel instead of every channel", () => {
    expect(loadChannels({ explicit, channelFilter: "" })).toEqual([]);
  });

  it("still selects every channel when no filter is given", () => {
    expect(loadChannels({ explicit })).toHaveLength(2);
  });
});
