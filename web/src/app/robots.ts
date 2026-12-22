import type { MetadataRoute } from "next";

/** Everything is behind sign-in, so search engines are asked to stay away. */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", disallow: "/" } };
}
