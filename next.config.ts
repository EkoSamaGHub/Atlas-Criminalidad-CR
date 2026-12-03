import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async redirects() {
    return [
      { source: "/atlas", destination: "/mapa", permanent: true },
      { source: "/dashboard", destination: "/tendencias", permanent: true },
      { source: "/cantones", destination: "/mi-zona", permanent: true },
      { source: "/provincias", destination: "/mapa", permanent: true },
    ];
  },
};

export default nextConfig;
