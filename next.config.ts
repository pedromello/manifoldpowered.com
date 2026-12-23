import { defaultLocale, locales } from "./lib/locale";

module.exports = {
  distDir: process.env.NEXT_DIST_DIR || ".next",
  typescript: { tsconfigPath: "tsconfig.build.json" },
  async rewrites() {
    return [
      {
        source: "/.well-known/oauth-protected-resource/api/v1/mcp",
        destination: "/api/v1/mcp/metadata",
      },
    ];
  },
  async redirects() {
    return [
      {
        source: "/backoffice/itch-imports",
        destination: "/backoffice/games",
        permanent: false,
      },
      {
        source: "/favicon.ico",
        destination: "/images/brand/manifold-ico.ico",
        permanent: true,
        locale: false,
      },
    ];
  },
  i18n: {
    locales: [...locales],
    defaultLocale,
    // Country-aware routing lives in proxy.ts. Disabling the built-in
    // Accept-Language redirect prevents it from racing with geolocation.
    localeDetection: false,
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "image.api.playstation.com",
        port: "",
        pathname: "/vulcan/**",
      },
      {
        protocol: "https",
        hostname: "assets.nintendo.com",
        port: "",
        pathname: "/image/upload/**",
      },
      {
        protocol: "https",
        hostname: "images.unsplash.com",
        port: "",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "shared.fastly.steamstatic.com",
        port: "",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "shared.akamai.steamstatic.com",
        port: "",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "cdn.akamai.steamstatic.com",
        port: "",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "img.youtube.com",
        port: "",
        pathname: "/**",
      },
    ],
  },
};
