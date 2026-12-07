import { useEffect, useRef, useState } from "react";
import { customGradient } from "./appearanceColors.js";

export const PRESETS = [
  { name: "Sage", colors: ["#f0f6e6", "#557b53"] },
  { name: "Peach Glow", colors: ["#ffdfb6", "#bd665e"] },
  { name: "Lavender Mist", colors: ["#e4d7f2", "#766192"] },
  { name: "Ocean Haze", colors: ["#c4e5de", "#316d7b"] },
  { name: "Forest Study", colors: ["#8ba884", "#243e36"] },
  { name: "Rosewood", colors: ["#edc8b9", "#7e3e50"] },
  { name: "Blue Hour", colors: ["#abbfce", "#293c60"] },
  { name: "Juliette", colors: ["#ffe6a3", "#8faa78"] },
  { name: "Moon Garden", colors: ["#b9c8da", "#283e50"] },
  { name: "Autumn Letters", colors: ["#f3d5a3", "#925743"] },
  { name: "Winter Window", colors: ["#e8f1fa", "#6c87a8"] },
  { name: "Spring Blossom", colors: ["#fde4ec", "#8fb996"] },
  { name: "Summer Meadow", colors: ["#c9ecff", "#e9d46a"] },
] as const;

export type AppearancePreference = {
  version: 1;
  selected: string;
  colors: string[];
  falling: boolean;
  motionOn: boolean;
};
export const DEFAULT_APPEARANCE: AppearancePreference = {
  version: 1,
  selected: "default",
  colors: ["#ffffff", "#80a879"],
  falling: false,
  motionOn: false,
};
export const APPEARANCE_METADATA_KEY = "studyroom_appearance_v1";
export type AppearanceAccount = { owner: string; url: string; anonKey: string; token: string };

export function validateAppearance(value: unknown): AppearancePreference | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const p = value as Record<string, unknown>;
  if (
    Object.keys(p).sort().join("|") !== "colors|falling|motionOn|selected|version" ||
    p.version !== 1 ||
    typeof p.selected !== "string" ||
    typeof p.falling !== "boolean" ||
    typeof p.motionOn !== "boolean" ||
    !Array.isArray(p.colors) ||
    p.colors.length !== 2 ||
    !customGradient(p.colors[0], p.colors[1])
  )
    return null;
  const preset = PRESETS.find((preset) => preset.name === p.selected);
  if (p.selected !== "custom") {
    const expected = p.selected === "default" ? DEFAULT_APPEARANCE.colors : preset?.colors;
    if (
      !expected ||
      expected.some((c, i) => c.toLowerCase() !== (p.colors as string[])[i].toLowerCase())
    )
      return null;
  }
  return {
    version: 1,
    selected: p.selected,
    colors: [...p.colors],
    falling: p.falling,
    motionOn: p.motionOn,
  };
}

// Bind each request to the captured signed-in token, never a later account's SDK session.
// Only appearance metadata is sent; Supabase merges the data keys on update.
async function accountUser(
  account: AppearanceAccount,
  signal: AbortSignal,
  preference?: AppearancePreference,
) {
  const base = new URL(account.url);
  if (base.protocol !== "https:" || base.username || base.password)
    throw Error("Invalid account endpoint");
  const response = await fetch(new URL("/auth/v1/user", base), {
    method: preference ? "PUT" : "GET",
    signal,
    credentials: "omit",
    redirect: "error",
    headers: {
      apikey: account.anonKey,
      Authorization: `Bearer ${account.token}`,
      "Content-Type": "application/json",
    },
    ...(preference
      ? { body: JSON.stringify({ data: { [APPEARANCE_METADATA_KEY]: preference } }) }
      : {}),
  });
  if (!response.ok) throw Error("Account settings unavailable");
  const user = await response.json();
  if (user?.id !== account.owner) throw Error("Account changed");
  return user;
}
export async function loadAccountAppearance(account: AppearanceAccount, signal: AbortSignal) {
  const user = await accountUser(account, signal);
  const raw = user.user_metadata?.[APPEARANCE_METADATA_KEY];
  if (raw === undefined || raw === null) return null;
  const preference = validateAppearance(raw);
  if (!preference) throw Error("Invalid saved appearance");
  return preference;
}
export async function saveAccountAppearance(
  account: AppearanceAccount,
  value: AppearancePreference,
  signal: AbortSignal,
) {
  const preference = validateAppearance(value);
  if (!preference) throw Error("Invalid appearance");
  await accountUser(account, signal, preference);
  const confirmed = await loadAccountAppearance(account, signal);
  if (JSON.stringify(confirmed) !== JSON.stringify(preference)) throw Error("Save not confirmed");
}

export function useSavedAppearance(account: AppearanceAccount | null) {
  const [draft, setDraft] = useState(DEFAULT_APPEARANCE);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(!!account);
  const [saving, setSaving] = useState(false);
  const [retry, setRetry] = useState(0);
  const revision = useRef(0),
    generation = useRef(0),
    active = useRef(true);
  const accountRef = useRef(account);
  accountRef.current = account;
  const scope = useRef(account?.owner ?? null);
  const saveAbort = useRef<AbortController | null>(null);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      saveAbort.current?.abort();
    };
  }, []);
  useEffect(() => {
    const next = accountRef.current;
    const epoch = ++generation.current;
    saveAbort.current?.abort();
    setSaving(false);
    if (scope.current !== (next?.owner ?? null)) {
      scope.current = next?.owner ?? null;
      revision.current = 0;
      setDraft(DEFAULT_APPEARANCE);
    }
    if (!next) {
      setLoading(false);
      setMessage("");
      return;
    }
    setLoading(true);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const unchanged = revision.current;
    void loadAccountAppearance(next, controller.signal)
      .then((value) => {
        if (epoch !== generation.current || !active.current) return;
        if (unchanged === revision.current) {
          if (value) setDraft(value);
          setMessage(
            value
              ? "Saved appearance restored from your account."
              : "No saved appearance yet. Choose a theme, then save it to your account.",
          );
        } else setMessage("Kept your current changes. Save to replace your account preference.");
      })
      .catch(() => {
        if (epoch === generation.current && active.current)
          setMessage(
            "Could not load account appearance. Your current theme is unchanged. Retry loading or explicitly save your selection.",
          );
      })
      .finally(() => {
        clearTimeout(timeout);
        if (epoch === generation.current && active.current) setLoading(false);
      });
    return () => {
      generation.current++;
      controller.abort();
      clearTimeout(timeout);
    };
  }, [account?.owner, account?.url, retry]);
  function edit(update: (previous: AppearancePreference) => AppearancePreference) {
    revision.current++;
    setDraft(update);
    setMessage(accountRef.current ? "Unsaved appearance changes." : "");
  }
  async function save() {
    const current = accountRef.current;
    if (!current || loading || saveAbort.current) return;
    const controller = new AbortController();
    saveAbort.current = controller;
    const epoch = generation.current,
      rev = revision.current;
    const timeout = setTimeout(() => controller.abort(), 8000);
    setSaving(true);
    try {
      await saveAccountAppearance(current, draft, controller.signal);
      if (active.current && epoch === generation.current)
        setMessage(
          rev === revision.current
            ? "Appearance saved to your account. It will follow you when you sign in on another device."
            : "Earlier selection saved. Your newer appearance changes are not saved yet.",
        );
    } catch {
      if (active.current && epoch === generation.current)
        setMessage(
          "Appearance save could not be confirmed. Your current theme is unchanged; try again when connected.",
        );
    } finally {
      clearTimeout(timeout);
      if (saveAbort.current === controller) saveAbort.current = null;
      if (active.current && epoch === generation.current) setSaving(false);
    }
  }
  return { draft, edit, save, message, loading, saving, retryLoad: () => setRetry((n) => n + 1) };
}
