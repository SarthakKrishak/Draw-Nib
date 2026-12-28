import { beforeEach, describe, expect, it, vi } from "vitest";

const native = {
  native: true,
  version: vi.fn(async () => "1.0.1"),
  checkUpdate: vi.fn(async (): Promise<{ version: string; notes: string | null } | null> => null),
  installUpdate: vi.fn(async () => {}),
  on: vi.fn((_event: string, _handler: (n: number) => void) => () => {}),
};
vi.mock("../src/native", () => native);
Object.assign(globalThis, { localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } });

const NEXT = { version: "1.1.0", notes: "A new pen." };
const HOUR = 3_600_000;

let store: typeof import("../src/state/store");
let updates: typeof import("../src/updates");
const toasts = () => store.useNib.getState().toasts;
const titles = () => toasts().map((t) => t.title);

beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers({ now: 0 });
  vi.clearAllMocks();
  native.checkUpdate.mockResolvedValue(NEXT);
  native.installUpdate.mockResolvedValue(undefined);
  vi.spyOn(console, "error").mockImplementation(() => {});
  store = await import("../src/state/store");
  updates = await import("../src/updates");
  const box = { x: 0, y: 0, w: 1, h: 1 };
  store.useNib.setState({ monitors: [{ bounds: box, work: box, scale: 1, primary: true }] });
});

describe("a new version", () => {
  it("is announced, and stays until it is answered", async () => {
    await updates.checkForUpdates(false);
    expect(titles()).toEqual(["Nib 1.1.0 is here"]);
    expect(toasts()[0].body).toContain("A new pen.");
    vi.advanceTimersByTime(100 * HOUR);
    expect(titles()).toEqual(["Nib 1.1.0 is here"]);
  });

  it("is noticed on its own shortly after starting, then every few hours", async () => {
    native.checkUpdate.mockResolvedValue(null);
    const stop = updates.watchForUpdates();
    expect(native.checkUpdate).toHaveBeenCalledTimes(0);
    await vi.advanceTimersByTimeAsync(11_000);
    expect(native.checkUpdate).toHaveBeenCalledTimes(1);
    expect(toasts()).toEqual([]);
    native.checkUpdate.mockResolvedValue(NEXT);
    await vi.advanceTimersByTimeAsync(4 * HOUR);
    expect(titles()).toEqual(["Nib 1.1.0 is here"]);
    stop();
  });

  it("is not looked for when that is turned off", async () => {
    store.setPrefs({ updates: false });
    const stop = updates.watchForUpdates();
    await vi.advanceTimersByTimeAsync(9 * HOUR);
    expect(native.checkUpdate).not.toHaveBeenCalled();
    stop();
  });

  it("waits until you have finished drawing", async () => {
    const stop = updates.watchForUpdates();
    store.setDrawing(true);
    await vi.advanceTimersByTimeAsync(11_000);
    expect(titles()).toEqual([]);
    store.setDrawing(false);
    expect(titles()).toEqual(["Nib 1.1.0 is here"]);
    stop();
  });

  it("can be put off for a day, but found again in the menu", async () => {
    await updates.checkForUpdates(false);
    store.dismiss(toasts()[0].id);
    await updates.checkForUpdates(false);
    expect(titles()).toEqual([]);
    expect(store.useNib.getState().update).toEqual(NEXT);
    await updates.checkForUpdates(true);
    expect(titles()).toEqual(["Nib 1.1.0 is here"]);
    store.dismiss(toasts()[0].id);
    vi.advanceTimersByTime(25 * HOUR);
    await updates.checkForUpdates(false);
    expect(titles()).toEqual(["Nib 1.1.0 is here"]);
  });

  it("is not asked about twice at once, and other messages do not push it out", async () => {
    await updates.checkForUpdates(false);
    await updates.checkForUpdates(false);
    for (const title of ["a", "b", "c", "d"]) store.toast({ title });
    expect(titles()).toEqual(["Nib 1.1.0 is here", "c", "d"]);
  });
});

describe("installing", () => {
  it("shows how far it has got", async () => {
    let finish = () => {};
    let progress = (_: number) => {};
    native.installUpdate.mockReturnValue(new Promise<void>((r) => (finish = r)));
    native.on.mockImplementation((_e, handler) => ((progress = handler), () => {}));
    await updates.checkForUpdates(false);
    const { id, action } = toasts()[0];
    store.dismiss(id);
    action!.run();
    await vi.advanceTimersByTimeAsync(0);
    expect(titles()).toEqual(["Downloading Nib 1.1.0"]);
    progress(40);
    expect(toasts()[0].progress).toBe(40);
    await updates.checkForUpdates(true);
    expect(titles()).toEqual(["Downloading Nib 1.1.0"]);
    progress(100);
    expect(titles()).toEqual(["Installing Nib 1.1.0"]);
    finish();
  });

  it("says when it failed, and can be tried again", async () => {
    native.installUpdate.mockRejectedValueOnce("bad signature");
    await updates.checkForUpdates(false);
    toasts()[0].action!.run();
    await vi.advanceTimersByTimeAsync(0);
    expect(titles()).toContain("The update did not finish");
    toasts().find((t) => t.title === "The update did not finish")!.action!.run();
    await vi.advanceTimersByTimeAsync(0);
    expect(native.installUpdate).toHaveBeenCalledTimes(2);
  });
});

describe("a version that comes out while the message is still up", () => {
  const LATER = { version: "1.2.0", notes: null };

  it("takes its place in the message", async () => {
    await updates.checkForUpdates(false);
    native.checkUpdate.mockResolvedValue(LATER);
    await updates.checkForUpdates(false);
    expect(titles()).toEqual(["Nib 1.2.0 is here"]);
    expect(toasts()[0].body).not.toContain("A new pen.");
    store.dismiss(toasts()[0].id);
    await updates.checkForUpdates(false);
    expect(titles()).toEqual([]);
  });

  it("is the one that gets installed", async () => {
    native.installUpdate.mockReturnValue(new Promise<void>(() => {}));
    await updates.checkForUpdates(false);
    native.checkUpdate.mockResolvedValue(LATER);
    const { id, action } = toasts()[0];
    store.dismiss(id);
    action!.run();
    await vi.advanceTimersByTimeAsync(0);
    expect(titles()).toEqual(["Downloading Nib 1.2.0"]);
  });
});

describe("asking for updates", () => {
  it("says so when there is none, or no connection", async () => {
    native.checkUpdate.mockResolvedValue(null);
    await updates.checkForUpdates(true);
    expect(toasts()[0]).toMatchObject({ title: "You have the latest version", body: "This is Nib 1.0.1." });
    native.checkUpdate.mockRejectedValue("offline");
    await updates.checkForUpdates(true);
    expect(titles()).toContain("Could not check for updates");
  });

  it("keeps quiet about a failed check nobody asked for", async () => {
    native.checkUpdate.mockRejectedValue("offline");
    await updates.checkForUpdates(false);
    expect(titles()).toEqual([]);
  });
});

describe("after an update", () => {
  it("says so once", async () => {
    store.setPrefs({ welcomed: true, version: "1.0.0" });
    await updates.greetNewVersion();
    await updates.greetNewVersion();
    expect(titles()).toEqual(["Nib is now version 1.0.1"]);
  });
  it("says nothing on a first run", async () => {
    await updates.greetNewVersion();
    expect(titles()).toEqual([]);
    expect(store.useNib.getState().prefs.version).toBe("1.0.1");
  });
});
