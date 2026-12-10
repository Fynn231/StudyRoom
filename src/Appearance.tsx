import { useCopy } from "./lockInCopy.js";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { customGradient } from "./appearanceColors.js";
import { useOptionalAuth } from "./auth.js";
import type { SceneName } from "./ThemeScene.js";
import { PRESETS, useSavedAppearance } from "./appearancePreference.js";
export { PRESETS } from "./appearancePreference.js";

const SCENE_HINTS: Partial<Record<SceneName, string>> = {
  seeds: "More seeds take flight as you focus.",
  sunset: "The sun sets over the length of your session.",
  mist: "The mist clears and the lavender blooms as you focus.",
  tide: "The tide comes in as your timer runs down.",
  fireflies: "More fireflies light up the longer you focus.",
  embers: "The hearth burns warmer as you focus.",
  snow: "Snow settles deeper the longer you focus.",
  blossom: "The branches fill with blossom as you focus.",
  meadow: "The sunflowers stand taller as you focus.",
};
export type FlowerEffect =
  | "none"
  | "static"
  | "falling"
  | "moon-static"
  | "moon-falling"
  | "leaves-static"
  | "leaves-falling"
  | "water-static"
  | "water-ripples"
  | `scene-${SceneName}-${"static" | "moving"}`;
const scene = (name: SceneName, label: string) => ({
  still: `scene-${name}-static` as FlowerEffect,
  moving: `scene-${name}-moving` as FlowerEffect,
  label,
  hint: SCENE_HINTS[name],
});
const EFFECT_THEMES: Record<
  string,
  { still: FlowerEffect; moving: FlowerEffect; label: string; hint?: string }
> = {
  Sage: scene("seeds", "Drifting dandelion seeds"),
  "Peach Glow": scene("sunset", "Moving sunlight"),
  "Lavender Mist": scene("mist", "Rolling mist"),
  "Ocean Haze": scene("tide", "Rolling tide"),
  "Forest Study": scene("fireflies", "Fireflies"),
  Rosewood: scene("embers", "Glowing embers"),
  "Blue Hour": { still: "water-static", moving: "water-ripples", label: "Water ripples" },
  Juliette: {
    still: "static",
    moving: "falling",
    label: "Falling flowers",
    hint: "Dahlias open along the edges as you focus.",
  },
  "Moon Garden": {
    still: "moon-static",
    moving: "moon-falling",
    label: "Drifting moonlight",
    hint: "The moon rises and fills while moonflowers open.",
  },
  "Autumn Letters": {
    still: "leaves-static",
    moving: "leaves-falling",
    label: "Falling leaves",
    hint: "The boughs let go and the leaf pile grows as you focus.",
  },
  "Winter Window": scene("snow", "Falling snow"),
  "Spring Blossom": scene("blossom", "Drifting petals"),
  "Summer Meadow": scene("meadow", "Summer breeze"),
};

export function Appearance({
  onChange,
  onEffectChange,
  onMotionChange,
  lockedPicker,
  onThemeChange,
}: {
  onThemeChange?: (name: string) => void;
  onChange: (background: string | undefined) => void;
  onEffectChange: (effect: FlowerEffect) => void;
  onMotionChange?: (colors: readonly string[] | null) => void;
  lockedPicker?: ReactNode;
}) {
  const c = useCopy();
  const auth = useOptionalAuth();
  const account =
    auth?.isAuthorized && auth.session && auth.config
      ? {
          owner: auth.session.user.id,
          token: auth.session.access_token,
          url: auth.config.url,
          anonKey: auth.config.anonKey,
        }
      : null;
  const { draft, edit, save, message, loading, saving, retryLoad } = useSavedAppearance(account);
  const { falling, motionOn, selected, colors } = draft;
  const setFalling = (value: boolean) => edit((p) => ({ ...p, falling: value }));
  const setMotionOn = (value: boolean) => edit((p) => ({ ...p, motionOn: value }));
  const setSelected = (value: string) => edit((p) => ({ ...p, selected: value }));
  const setColors = (value: string[]) => edit((p) => ({ ...p, colors: value }));

  function clearEffects() {
    setFalling(false);
    onEffectChange("none");
  }
  useEffect(() => {
    onMotionChange?.(motionOn ? colors : null);
    onThemeChange?.(selected);
    onChange(selected === "default" ? undefined : customGradient(colors[0], colors[1])!);
    const theme = EFFECT_THEMES[selected];
    onEffectChange(theme ? (falling ? theme.moving : theme.still) : "none");
  }, [
    motionOn,
    colors,
    selected,
    falling,
    onMotionChange,
    onChange,
    onEffectChange,
    onThemeChange,
  ]);
  const [text, setText] = useState(colors);
  useEffect(() => {
    setText(colors);
    setErrors([false, false]);
  }, [colors]);
  const [errors, setErrors] = useState([false, false]);
  const uid = useId();
  const disclosure = useRef<HTMLDetailsElement>(null);
  // The header panel behaves like the Profile panel: outside clicks and Escape close it.
  useEffect(() => {
    const close = (event: Event) => {
      const el = disclosure.current;
      if (!el?.open) return;
      // Check the event type, not `instanceof KeyboardEvent`: that global is missing outside a browser
      // (the jsdom unit tests) and differs across realms, so the old check threw a ReferenceError there.
      if (event.type === "keydown") {
        if ((event as KeyboardEvent).key !== "Escape") return;
        event.stopPropagation();
        el.open = false;
        el.querySelector("summary")?.focus();
      } else if (!el.contains(event.target as Node)) el.open = false;
    };
    document.addEventListener("pointerdown", close, true);
    document.addEventListener("keydown", close, true);
    return () => {
      document.removeEventListener("pointerdown", close, true);
      document.removeEventListener("keydown", close, true);
    };
  }, []);

  // Each mode has its own picker; never carry an open panel across a mode switch.
  const locked = !!lockedPicker;
  useEffect(() => {
    if (disclosure.current) disclosure.current.open = false;
  }, [locked]);

  function chooseColor(index: number, value: string) {
    setText((previous) => previous.map((color, i) => (i === index ? value : color)));
    const next = colors.map((color, i) => (i === index ? value : color));
    const background = customGradient(next[0], next[1]);
    setErrors((previous) => previous.map((error, i) => (i === index ? !background : error)));
    if (!background) return;
    clearEffects();
    setColors(next);
    setSelected("custom");
    onChange(background);
  }

  function syncColors(next: string[]) {
    setColors(next);
    setText(next);
    setErrors([false, false]);
  }

  return (
    <details ref={disclosure} className="appearance">
      <summary>
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
          <path
            d="M12 3a9 9 0 1 0 0 18c1.1 0 1.8-.8 1.8-1.7 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-.9.8-1.7 1.7-1.7H16a5 5 0 0 0 5-5c0-4-4-7.2-9-7.2Z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          />
          <circle cx="7.5" cy="11" r="1.2" fill="currentColor" />
          <circle cx="10.5" cy="7.2" r="1.2" fill="currentColor" />
          <circle cx="15" cy="7.6" r="1.2" fill="currentColor" />
        </svg>
        {c("appearanceSummary", "Appearance")}
      </summary>
      <div className="appearance-panel">
        <div hidden={!!lockedPicker}>
          <p className="quiet-note">
            Only you see your theme. Changes stay in this tab until you save them.
            {!account && " Sign in to keep a theme across devices."}
          </p>
          <div className="appearance-save">
            <button
              disabled={!account || loading || saving || errors.some(Boolean)}
              onClick={() => void save()}
            >
              {saving ? "Saving appearance…" : "Save appearance to my account"}
            </button>
            {account && (
              <button disabled={loading || saving} onClick={retryLoad}>
                Reload saved appearance
              </button>
            )}
            <p role="status" className="quiet-note">
              {loading ? "Loading saved appearance…" : message}
            </p>
          </div>
          <div className="appearance-presets" role="group" aria-label="Color presets">
            {PRESETS.map((preset) => (
              <button
                key={preset.name}
                aria-pressed={selected === preset.name}
                onClick={() => {
                  setFalling(true);
                  onEffectChange(EFFECT_THEMES[preset.name]?.moving ?? "none");
                  setSelected(preset.name);
                  syncColors([...preset.colors]);
                  onChange(customGradient(preset.colors[0], preset.colors[1])!);
                }}
              >
                <span
                  aria-hidden="true"
                  className="preset-swatch"
                  style={{ background: customGradient(preset.colors[0], preset.colors[1])! }}
                />
                {preset.name}
              </button>
            ))}
          </div>
          {EFFECT_THEMES[selected] && (
            <div className="flower-option">
              <label className="storage-option">
                <input
                  type="checkbox"
                  checked={falling}
                  onChange={(e) => {
                    setFalling(e.target.checked);
                    onEffectChange(
                      e.target.checked
                        ? EFFECT_THEMES[selected].moving
                        : EFFECT_THEMES[selected].still,
                    );
                  }}
                />
                {EFFECT_THEMES[selected].label}
              </label>
              <p className="quiet-note">
                {EFFECT_THEMES[selected].hint ??
                  "Motion pauses when the tab is hidden or your device asks for reduced motion."}
              </p>
            </div>
          )}
          <label className="storage-option motion-option">
            <input
              type="checkbox"
              checked={motionOn}
              onChange={(e) => setMotionOn(e.target.checked)}
            />
            Gentle warm/sage gradient motion
          </label>
          <fieldset className="appearance-custom" aria-describedby={`${uid}-contract`}>
            <legend>Custom two-color gradient · #RRGGBB</legend>
            {colors.map((color, index) => (
              <div className="appearance-color" key={index}>
                <label htmlFor={`${uid}-color-${index}`}>
                  {index === 0 ? "First custom color" : "Second custom color"}
                </label>
                <div className="color-pair">
                  <input
                    id={`${uid}-color-${index}`}
                    type="color"
                    value={color}
                    onChange={(e) => chooseColor(index, e.target.value)}
                    onInput={(e) => chooseColor(index, e.currentTarget.value)}
                  />
                  <div>
                    <label htmlFor={`${uid}-hex-${index}`}>
                      {index === 0 ? "First custom HEX" : "Second custom HEX"}
                    </label>
                    <input
                      id={`${uid}-hex-${index}`}
                      type="text"
                      value={text[index]}
                      spellCheck={false}
                      autoComplete="off"
                      aria-invalid={errors[index]}
                      aria-describedby={errors[index] ? `${uid}-error-${index}` : `${uid}-contract`}
                      onChange={(e) => chooseColor(index, e.target.value)}
                    />
                  </div>
                </div>
                {errors[index] && (
                  <p id={`${uid}-error-${index}`} role="alert" className="hex-error">
                    Use #RRGGBB (six hex digits). Last valid theme is still applied.
                  </p>
                )}
              </div>
            ))}
          </fieldset>
          <button
            className="appearance-reset"
            aria-pressed={selected === "default"}
            onClick={() => {
              clearEffects();
              setMotionOn(false);
              setSelected("default");
              syncColors(["#ffffff", "#80a879"]);
              onChange(undefined);
            }}
          >
            Reset appearance to white and sage
          </button>
          <p id={`${uid}-contract`} className="quiet-note">
            Colors run from top left to bottom right, exactly as entered.
          </p>
        </div>
        {lockedPicker}
      </div>
    </details>
  );
}
