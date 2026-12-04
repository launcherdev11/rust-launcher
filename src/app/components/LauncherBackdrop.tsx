import { useEffect, useState } from "react";
import { HalloweenDecorations } from "../../components/HalloweenDecorations";
import { LauncherBackgroundImage } from "../../components/LauncherBackgroundImage";
import { LauncherGradientBackground } from "../../components/LauncherGradientBackground";
import { WinterSnow } from "../../components/WinterSnow";
import { isWinterSnowSeason, shouldShowThematicDecorations } from "../../lib/seasonalTheme";
import type { Settings } from "../types";

type Props = {
  settings: Settings | null;
  backgroundImageUrl: string;
  backgroundIsAnimated: boolean;
};

export function LauncherBackdrop({ settings, backgroundImageUrl, backgroundIsAnimated }: Props) {
  const [winter, setWinter] = useState(() => isWinterSnowSeason());
  useEffect(() => {
    const timer = window.setInterval(() => setWinter(isWinterSnowSeason()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const snowMode = settings?.winter_snow_mode ?? "falling";
  return (
    <>
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        {settings?.background_image_url?.trim() ? (
          <LauncherBackgroundImage
            imageUrl={backgroundImageUrl}
            blurEnabled={settings?.background_blur_enabled ?? true}
            animated={backgroundIsAnimated}
          />
        ) : (
          <LauncherGradientBackground animated={!(settings?.background_animation_disabled ?? false)} />
        )}
      </div>
      <div
        className={`pointer-events-none absolute inset-0 ${
          settings?.background_image_url?.trim()
            ? "bg-gradient-to-b from-black/50 via-black/60 to-black/75"
            : "bg-transparent"
        }`}
      />
      {shouldShowThematicDecorations(settings?.thematic_decorations_disabled) && (
        <HalloweenDecorations />
      )}
      {winter && settings && snowMode !== "off" && !settings.animations_disabled && (
        <WinterSnow accumulating={snowMode === "accumulating"} />
      )}
    </>
  );
}
