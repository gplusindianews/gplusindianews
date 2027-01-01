import { newsSitemap, publicPage, publicStories, sitemap } from "../connector/pages.js";

// /sitemap.xml and /news-sitemap.xml, see the rewrites in vercel.json.
export default publicPage("application/xml; charset=utf-8", async (params, query) => {
  const news = (params.get("news") ?? query.news) === "1";
  return { text: news ? newsSitemap(await publicStories(200)) : sitemap(await publicStories(1000)) };
});
