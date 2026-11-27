// Font files imported by fonts.ts resolve to a URL string in the Remotion bundle.
declare module "*.woff2" {
  const url: string;
  export default url;
}

declare module "*.ttf" {
  const url: string;
  export default url;
}
