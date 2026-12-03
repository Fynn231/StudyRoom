import { useCopy } from "./lockInCopy.js";
import { useEffect, useId, useState, type ReactNode } from "react";
import { customGradient } from "./appearanceColors.js";
import { useOptionalAuth } from "./auth.js";
import { PRESETS, useSavedAppearance } from "./appearancePreference.js";
export { PRESETS } from "./appearancePreference.js";

export type FlowerEffect =
  | "none"
  | "static"
  | "falling"
  | "moon-static"
  | "moon-falling"
  | "leaves-static"
  | "leaves-falling"
  | "water-static"
  | "water-ripples";
const EFFECT_THEMES: Record<string, { still: FlowerEffect; moving: FlowerEffect; label: string }> =
  {
    "Blue Hour": { still: "water-static", moving: "water-ripples", label: "Water ripples" },
    Juliette: { still: "static", moving: "falling", label: "Falling flowers" },
    "Moon Garden": { still: "moon-static", moving: "moon-falling", label: "Drifting moonlight" },
    "Autumn Letters": { still: "leaves-static", moving: "leaves-falling", label: "Falling leaves" },
  };

export function Appearance({
  onChange,
  onEffectChange,
  onMotionChange,
  lockedPicker,
}: {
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
    onChange(selected === "default" ? undefined : customGradient(colors[0], colors[1])!);
    const theme = EFFECT_THEMES[selected];
    onEffectChange(theme ? (falling ? theme.moving : theme.still) : "none");
  }, [motionOn, colors, selected, falling, onMotionChange, onChange, onEffectChange]);
  const [text, setText] = useState(colors);
  useEffect(() => {
    setText(colors);
    setErrors([false, false]);
  }, [colors]);
  const [errors, setErrors] = useState([false, false]);
  const uid = useId();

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
    <details className="appearance">
      <summary>{c("appearanceSummary", "Appearance")}</summary>

      <div hidden={!!lockedPicker}>
        <p className="quiet-note">
          Only your view, in Solo or Party. Unsaved changes stay in this tab; never sent to the
          room.
          {account
            ? " Save explicitly to restore this appearance on your signed-in devices."
            : " Sign in to save appearance to your account."}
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
              Balanced background accents. Motion starts automatically. You can pause it here.
              Reduced motion keeps them still; hidden tabs pause. Only in your view.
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
          Exact HEX stops, top left → bottom right. No whitening or color adjustment. Opaque paper
          reading surfaces protect text; the surrounding gradient keeps your colors.
        </p>
      </div>
      {lockedPicker}
    </details>
  );
}
