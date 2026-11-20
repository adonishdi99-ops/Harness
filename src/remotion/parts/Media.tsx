/** Media — video or image from public/, trimmed, filling its container. */
import React from "react";
import { Img, OffthreadVideo, staticFile } from "remotion";

const IMAGE_RE = /\.(png|jpe?g|webp)$/i;

export const Media: React.FC<{
  path: string;
  trimStartFrames?: number;
  muted?: boolean;
  fit?: "cover" | "contain";
  style?: React.CSSProperties;
}> = ({ path, trimStartFrames = 0, muted = true, fit = "cover", style }) => {
  const common: React.CSSProperties = { width: "100%", height: "100%", objectFit: fit, ...style };
  if (IMAGE_RE.test(path)) return <Img src={staticFile(path)} style={common} />;
  return <OffthreadVideo src={staticFile(path)} trimBefore={trimStartFrames} muted={muted} style={common} />;
};
